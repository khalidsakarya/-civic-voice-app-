/**
 * Tests for the automatic LEGISinfo bills refresh (engine/canada-legisinfo-update.cjs). Hermetic: the official source is the
 * trimmed fixtures, Firestore is an in-memory fake that records every write.
 *
 * Usage: node engine/test-legisinfo-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib/legisinfo.cjs');
const ingest = require('./canada-legisinfo-ingest.cjs');
const U = require('./canada-legisinfo-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

const FIX = path.join(__dirname, 'fixtures', 'legisinfo');
const rows = JSON.parse(fs.readFileSync(path.join(FIX, 'list-45-1-sample.json'), 'utf8'));
const details = JSON.parse(fs.readFileSync(path.join(FIX, 'details-45-1-sample.json'), 'utf8'));
const SESSION = '45-1';
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-legis-upd-'));
const NOW = new Date('2026-12-07T10:00:00.000Z');

/** The official docs as the previous import stored them (built from the same fixtures one day earlier). */
function storedFromFixtures() {
  const { docs } = ingest.buildProposal({ rows, details: new Map(Object.entries(details)), session: SESSION, retrievedAt: '2026-12-06T10:00:00.000Z' });
  return new Map(docs.map((d) => [d.id, clone(d)]));
}

function fakeDb(initial) {
  const store = new Map([...initial].map(([id, d]) => [`bills/${id}`, clone(d)]));
  const log = { writes: [], reads: 0, queries: [] };
  const ref = (col, id) => ({
    col, id, key: `${col}/${id}`,
    get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; },
  });
  const db = {
    store, log,
    collection: (col) => {
      const filters = [];
      const q = {
        where: (f, op, v) => { filters.push([f, op, v]); return q; },
        get: async () => {
          log.queries.push({ col, filters: [...filters] });
          const docs = [...store.entries()].filter(([k]) => k.startsWith(`${col}/`)).filter(([, d]) => filters.every(([f, , v]) => d[f] === v))
            .map(([k, d]) => ({ id: k.slice(col.length + 1), data: () => clone(d) }));
          log.reads += docs.length;
          return { docs };
        },
        doc: (id) => ref(col, id),
      };
      return q;
    },
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      create: (r, data) => { if (store.has(r.key)) throw new Error('ALREADY_EXISTS'); store.set(r.key, clone(data)); log.writes.push(['create', r.key]); },
      set: (r, data, opts) => { store.set(r.key, opts && opts.merge ? { ...(store.get(r.key) || {}), ...clone(data) } : clone(data)); log.writes.push(['set', r.key, !!(opts && opts.merge)]); },
    }),
  };
  return db;
}

const official = (mutate) => async () => {
  const r = clone(rows); const d = clone(details);
  if (mutate) mutate(r, d);
  return { rows: r, details: new Map(Object.entries(d)), failures: new Map() };
};
const run = (db, opts = {}) => U.runUpdate({
  session: SESSION, reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94',
  backupWriter: async () => {}, fetchOfficial: official(), ...opts,
});

test('nothing changed: check and write both read only and write nothing', async () => {
  const db = fakeDb(storedFromFixtures());
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'DONE');
  assert.deepStrictEqual(r.decisions, { skip_unchanged: rows.length });
  assert.deepStrictEqual(db.log.writes, []);
  assert.deepStrictEqual(db.log.queries[0].filters, [['parliamentSession', '==', SESSION], ['officialSource', '==', 'legisinfo']]);
});

test('a status change updates that bill only (merge, with a backup first and provenance); a new bill is created', async () => {
  const stored = storedFromFixtures();
  stored.delete('legisinfo-45-1-c-219'); // "introduced since the last run"
  const db = fakeDb(stored);
  const backups = [];
  const r = await run(db, {
    write: true,
    backupWriter: async (a) => { backups.push(a.docId); },
    fetchOfficial: official((rs) => { const c2 = rs.find((x) => x.NumberCode === 'C-2'); c2.StatusNameEn = 'At consideration in committee in the House of Commons'; }),
  });
  assert.strictEqual(r.status, 'DONE');
  assert.deepStrictEqual(db.log.writes, [['set', 'bills/legisinfo-45-1-c-2', true], ['create', 'bills/legisinfo-45-1-c-219']]);
  assert.deepStrictEqual(backups, ['legisinfo-45-1-c-2']);
  const c2 = db.store.get('bills/legisinfo-45-1-c-2');
  assert.strictEqual(c2.status, 'At consideration in committee in the House of Commons');
  assert.strictEqual(c2.data_refresh.managed_by, U.MANAGED_BY);
  const change = r.changes.find((c) => c.billNumber === 'C-2');
  assert.deepStrictEqual(change.status, { from: 'At second reading in the House of Commons', to: 'At consideration in committee in the House of Commons' });
  assert.deepStrictEqual(change.fields, ['status']);
});

test('check mode reports the same decisions but writes nothing', async () => {
  const stored = storedFromFixtures(); stored.delete('legisinfo-45-1-c-219');
  const db = fakeDb(stored);
  const r = await run(db, { write: false });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.decisions.create, 1);
  assert.deepStrictEqual(db.log.writes, []);
});

test('the official source failing writes nothing and keeps the last verified data', async () => {
  const db = fakeDb(storedFromFixtures());
  const r = await run(db, { write: true, fetchOfficial: async () => { throw new Error('https://www.parl.ca/... failed: HTTP 503'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /503/);
  assert.deepStrictEqual(db.log.writes, []);
  assert.strictEqual(db.log.reads, 0); // Firestore is not even read
});

test('a bill whose detail record disagrees is not written; its stored record stays (PARTIAL)', async () => {
  const db = fakeDb(storedFromFixtures());
  const before = clone(db.store.get('bills/legisinfo-45-1-c-5'));
  const r = await run(db, {
    write: true,
    fetchOfficial: official((rs, d) => { rs.find((x) => x.NumberCode === 'C-5').StatusNameEn = 'Bill defeated'; d['C-5'].Id = 999; }),
  });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.deepStrictEqual(r.rejected.map((x) => x.billNumber), ['C-5']);
  assert.deepStrictEqual(db.store.get('bills/legisinfo-45-1-c-5'), before);
  assert.deepStrictEqual(db.log.writes, []);
});

test('a shrinking feed or an unusually large change is BLOCKED: nothing is written', async () => {
  const many = new Map([...storedFromFixtures()]);
  for (let i = 1; i <= 20; i++) many.set(`legisinfo-45-1-c-${900 + i}`, { ...clone(many.get('legisinfo-45-1-c-2')), id: `legisinfo-45-1-c-${900 + i}` });
  const db = fakeDb(many);
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /lists 6 valid bills but 26 are stored/);
  assert.deepStrictEqual(db.log.writes, []);
  assert.strictEqual(r.removed_from_source.length, 20); // reported, never deleted

  const db2 = fakeDb(new Map());
  const r2 = await run(db2, { write: true, limits: { ...U.LIMITS, maxCreates: 3 } });
  assert.strictEqual(r2.status, 'BLOCKED');
  assert.match(r2.error, /6 new bills exceed the limit of 3/);
  assert.deepStrictEqual(db2.log.writes, []);
});

test('an id holding a non-LEGISinfo document is never touched; other bills still refresh', async () => {
  const stored = storedFromFixtures();
  stored.delete('legisinfo-45-1-c-219');
  const db = fakeDb(stored);
  db.store.set('bills/legisinfo-45-1-c-219', { id: 'legisinfo-45-1-c-219', title: 'something else', officialSource: 'openparliament' });
  const r = await run(db, { write: true, fetchOfficial: official((rs) => { rs.find((x) => x.NumberCode === 'C-2').StatusNameEn = 'Bill defeated'; }) });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.deepStrictEqual(r.refused, ['legisinfo-45-1-c-219']);
  assert.strictEqual(db.store.get('bills/legisinfo-45-1-c-219').officialSource, 'openparliament');
  assert.deepStrictEqual(db.log.writes, [['set', 'bills/legisinfo-45-1-c-2', true]]);
});

test('a record changed by someone else between compare and write is not overwritten', async () => {
  const db = fakeDb(storedFromFixtures());
  const realTx = db.runTransaction;
  db.runTransaction = async (fn) => { db.store.get('bills/legisinfo-45-1-c-2').status = 'edited meanwhile'; return realTx(fn); };
  const r = await run(db, { write: true, fetchOfficial: official((rs) => { rs.find((x) => x.NumberCode === 'C-2').StatusNameEn = 'Bill defeated'; }) });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.strictEqual(r.decisions.write_failed, 1);
  assert.strictEqual(db.store.get('bills/legisinfo-45-1-c-2').status, 'edited meanwhile');
});

test('without credentials a write run fails before anything; a check run reports NOT_COMPARED', async () => {
  const w = await run(null, { write: true, getDb: () => null });
  assert.strictEqual(w.status, 'FAILED');
  const c = await run(null, { write: false, getDb: () => null });
  assert.strictEqual(c.status, 'NOT_COMPARED');
});

test('decide(): absent -> create, official+changed -> update, unchanged -> skip, foreign -> refuse', () => {
  const s = storedFromFixtures().get('legisinfo-45-1-c-2');
  assert.strictEqual(U.decide(null, s), 'create');
  assert.strictEqual(U.decide(s, { ...s, last_updated: 'later', data_source_retrieved_at: 'later' }), 'skip_unchanged');
  assert.strictEqual(U.decide(s, { ...s, status: 'Bill defeated' }), 'update');
  assert.strictEqual(U.decide({ ...s, officialSource: 'openparliament' }, s), 'refuse_not_official');
});

test('strict arguments, and the script source has no delete, no other collection and no vote collections', () => {
  assert.throws(() => U.parseArgs(['--wirte']), /unsupported/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /twice/);
  assert.throws(() => U.parseArgs(['--session=45']), /unsupported/);
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, session: '45-1' });
  const src = fs.readFileSync(path.join(__dirname, 'canada-legisinfo-update.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.delete\(|FieldValue\.delete|recursiveDelete|vote_counts'|citizen_votes'/.test(src));
  assert.deepStrictEqual([...new Set(src.match(/collection\(([A-Za-z_']+)\)/g) || [])], ['collection(COLLECTION)']);
  assert.strictEqual(U.COLLECTION, 'bills');
  assert.ok(src.indexOf('await verifyProject()') < src.indexOf('.where('), 'project guard before the first read');
  assert.ok(L.VOLATILE_FIELDS.includes('data_refresh'));
});

test('workflows: bills and Senate records are gated by their own variables, main only, manual runs default to check', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', f), 'utf8');
  for (const [file, variable, script] of [
    ['canada-legisinfo-update.yml', 'CA_BILLS_AUTO_UPDATE_ENABLED', 'engine/canada-legisinfo-update.cjs'],
    ['canada-senate-records-update.yml', 'CA_SENATE_RECORDS_AUTO_UPDATE_ENABLED', 'engine/canada-senate-records-update.cjs'],
  ]) {
    const wf = read(file);
    assert.ok(wf.includes(`vars.${variable} == 'true'`), `${file}: gated by ${variable}`);
    assert.match(wf, /github\.ref == 'refs\/heads\/main'/);
    assert.match(wf, /default: check/);
    assert.ok(wf.includes(`node ${script} --report-dir="$REPORT_DIR" $FLAGS`), `${file}: runs ${script}`);
    assert.ok(!/apply-plan|approve-plan|approved-plan-sha256|--apply\b/.test(wf), `${file}: no approval-gated write in CI`);
    assert.ok(!/(?<!\$)\{\{ secrets\.[A-Z_]+ \}\}.*echo|cat .*firebase-sa/.test(wf), `${file}: the credential is never printed`);
    assert.match(wf, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
  }
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.stack || err.message).split('\n').slice(0, 3).join('\n    ')}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + in-memory Firestore; no network)`);
  process.exit(failed ? 1 : 0);
})();
