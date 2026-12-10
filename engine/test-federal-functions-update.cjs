/**
 * Tests for federal spending by purpose (engine/lib/canada-federal-functions.cjs and
 * engine/canada-federal-functions-update.cjs). Hermetic: the Statistics Canada answers are small in-memory objects shaped
 * like the Web Data Service responses (same field names); Firestore is an in-memory fake.
 *
 * Usage: node engine/test-federal-functions-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./lib/canada-federal-functions.cjs');
const U = require('./canada-federal-functions-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-functions-'));
const NOW = new Date('2026-12-09T12:30:00.000Z');
const KEY = `${F.COLLECTION}/${F.DOC_ID}`;

// A cube shaped like table 10-10-0024-01: the 60 functions and sub-functions of the classification.
function metadata() {
  const member = [];
  for (const [id, code, name] of F.FUNCTIONS) {
    member.push({ memberId: id, parentMemberId: null, classificationCode: code, memberNameEn: name, memberUomCode: 81 });
    F.SUBFUNCTIONS[id].forEach((sid, i) => member.push({ memberId: sid, parentMemberId: id, classificationCode: `${code}${i + 1}`, memberNameEn: `${name} part ${i + 1}`, memberUomCode: 81 }));
  }
  return {
    productId: '10100024', cubeTitleEn: F.TABLE.title, archiveStatusEn: 'CURRENT - a cube available to the public and that is current', frequencyCode: 12, releaseTime: '2026-11-26T08:30',
    dimension: [
      { dimensionPositionId: 1, dimensionNameEn: 'Geography', member: [{ memberId: 1, memberNameEn: 'Canada' }] },
      { dimensionPositionId: 2, dimensionNameEn: 'Public sector components', member: [{ memberId: 1, memberNameEn: 'Federal government' }, { memberId: 2, memberNameEn: 'Provincial and territorial governments' }] },
      { dimensionPositionId: 3, dimensionNameEn: 'Canadian Classification of Functions of Government (CCOFOG)', member },
    ],
    footnote: [1, 2, 3, 3, 4, 5, 6, 8, 9, 10, 11].map((id) => ({ footnoteId: id, footnotesEn: id === 1 ? 'End of fiscal year closest to December 31st.' : `Note ${id}.` })),
  };
}
// Sub-function value = 10 * member id + year offset; the function value is their sum, off by `drift` million.
function series({ years = [2021, 2022, 2023, 2024, 2025], drift = 0, symbol = (y) => (y === 2025 ? 1 : y === 2024 ? 3 : 0), mutate = null } = {}) {
  const pts = (v) => years.map((y) => ({ refPer: `${y}-01-01`, value: v(y), scalarFactorCode: 6, decimals: 0, symbolCode: symbol(y), statusCode: 0, releaseTime: `${y + 1}-11-26T08:30` }));
  const out = [];
  for (const [id] of F.FUNCTIONS) {
    const sub = (sid, y) => 10 * sid + (y - 2020);
    out.push({ coordinate: F.coordinate(id), vectorDataPoint: pts((y) => F.SUBFUNCTIONS[id].reduce((n, sid) => n + sub(sid, y), 0) + drift) });
    F.SUBFUNCTIONS[id].forEach((sid) => out.push({ coordinate: F.coordinate(sid), vectorDataPoint: pts((y) => sub(sid, y)) }));
  }
  if (mutate) mutate(out);
  return out;
}
const sources = (opts) => ({ meta: metadata(), series: series(opts) });

function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: (r) => r.get(), create: (r, data) => pending.push(['create', r.key, data]), set: (r, data) => pending.push(['set', r.key, data]) });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key]);
      }
    },
  };
}
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => sources(), ...opts,
});

test('reference years map to federal fiscal years (the fiscal year ending closest to December 31st)', () => {
  assert.strictEqual(F.referenceYearToFy(2025), '2025-26');
  assert.strictEqual(F.referenceYearToFy(1999), '1999-00');
  assert.strictEqual(F.referenceYearToFy(2025.5), null);
  assert.strictEqual(F.coordinate(57), '1.1.57.0.0.0.0.0.0.0');
});

test('the document keeps the published federal values, both year labels, status and notes; nothing is totalled', () => {
  const d = F.buildDocument({ ...sources(), retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(F.validateDocument(d).errors, []);
  assert.deepStrictEqual(d.years.map((y) => [y.referenceYear, y.fy, y.status]), [[2025, '2025-26', 'preliminary'], [2024, '2024-25', 'revised'], [2023, '2023-24', null], [2022, '2022-23', null], [2021, '2021-22', null]]);
  assert.strictEqual(d.latestReferenceYear, 2025);
  assert.strictEqual(d.component, 'Federal government');
  assert.strictEqual(d.unit, 'millions of dollars');
  const sp = d.years[0].functions.find((f) => f.code === '710');
  assert.strictEqual(sp.name, 'Social protection');
  assert.strictEqual(sp.subfunctions.length, 7);
  assert.strictEqual(sp.value, sp.subfunctions.reduce((n, s) => n + s.value, 0));
  assert.deepStrictEqual(d.notes.map((n) => n.id), [1, 2, 3, 5, 6, 8, 9, 10]); // duplicates removed; unrelated notes left out
  assert.ok(!/total/i.test(Object.keys(d).join(' ')) && !JSON.stringify(d.years).includes('"total'));
  assert.strictEqual(F.planHash(d), F.planHash(F.buildDocument({ ...sources(), retrievedAt: 'another time' }))); // deterministic
});

test('published rounding between a function and its sub-functions is accepted; a real gap is not', () => {
  assert.deepStrictEqual(F.validateDocument(F.buildDocument({ ...sources({ drift: 2 }), retrievedAt: 'x' })).errors, []);
  const off = F.validateDocument(F.buildDocument({ ...sources({ drift: 500 }), retrievedAt: 'x' })).errors;
  assert.ok(off.some((e) => /sub-functions add to/.test(e)), off.join('; '));
});

test('a changed table, unit, classification or missing value stops the build', () => {
  const m = metadata();
  m.dimension[2].member.find((x) => x.memberId === 7).memberNameEn = 'Health and wellness';
  assert.throws(() => F.buildDocument({ meta: m, series: series(), retrievedAt: 'x' }), /function 707 Health is not member 7/);
  const m2 = metadata();
  m2.dimension[1].member[0].memberNameEn = 'Provincial and territorial governments';
  assert.throws(() => F.buildDocument({ meta: m2, series: series(), retrievedAt: 'x' }), /not Federal government/);
  assert.throws(() => F.buildDocument({ meta: metadata(), series: series({ mutate: (s) => { s[0].vectorDataPoint[0].scalarFactorCode = 3; } }), retrievedAt: 'x' }), /not in millions/);
  assert.throws(() => F.buildDocument({ meta: metadata(), series: series({ mutate: (s) => { s[3].vectorDataPoint[2].statusCode = 1; s[3].vectorDataPoint[2].value = null; } }), retrievedAt: 'x' }), /value not available/);
  assert.throws(() => F.buildDocument({ meta: metadata(), series: series({ mutate: (s) => s.pop() }), retrievedAt: 'x' }), /is missing/);
  assert.throws(() => F.buildDocument({ meta: metadata(), series: series({ mutate: (s) => { s[1].coordinate = '1.2.29.0.0.0.0.0.0.0'; } }), retrievedAt: 'x' }), /unexpected series/);
});

test('check mode reads the one document and writes nothing; the first import needs the approved hash', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.document.action, 'create');
  assert.strictEqual(db.log.reads, 1);
  assert.deepStrictEqual(db.log.writes, []);
  const blocked = await run(fakeDb(), { write: true });
  assert.strictEqual(blocked.status, 'BLOCKED');
  assert.match(blocked.error, /first import needs --approved-sha256/);
  const wrong = await run(fakeDb(), { write: true, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  const db2 = fakeDb();
  const ok = await run(db2, { write: true, approvedSha256: r.plan_sha256 });
  assert.strictEqual(ok.status, 'CREATED');
  assert.deepStrictEqual(db2.log.writes, [['create', KEY]]);
  const stored = db2.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(stored.data_refresh.content_sha256, F.contentHash(stored));
  const again = await run(db2, { write: true });
  assert.strictEqual(again.status, 'UNCHANGED');
});

test('later refreshes write a changed document after a backup; foreign documents and older data are BLOCKED', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  let backups = 0;
  const upd = await run(db, { write: true, backupWriter: async () => { backups += 1; }, fetchSources: async () => sources({ symbol: () => 0 }) });
  assert.strictEqual(upd.status, 'UPDATED');
  assert.strictEqual(backups, 1);
  const back = await run(db, { write: true, fetchSources: async () => sources({ years: [2020, 2021, 2022, 2023, 2024] }) });
  assert.strictEqual(back.status, 'BLOCKED');
  assert.match(back.error, /would go back from 2025 to 2024/);
  const foreign = fakeDb({ [KEY]: { jurisdiction: 'CA', name: 'hand-entered' } });
  const f = await run(foreign, { write: true, approvedSha256: first.plan_sha256 });
  assert.strictEqual(f.status, 'BLOCKED');
  assert.deepStrictEqual(foreign.log.writes, []);
});

test('a source failure touches no database; arguments are strict; the WDS client retries only what can recover', async () => {
  let touched = false;
  const r = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); }, fetchSources: async () => { throw new Error('getCubeMetadata: HTTP 503 (attempt 3 of 3)'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.strictEqual(touched, false);
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--force']), /unsupported argument/);
  let calls = 0;
  const flaky = async () => { calls += 1; if (calls === 1) return { ok: false, status: 503 }; return { ok: true, text: async () => JSON.stringify([{ status: 'SUCCESS', object: { a: 1 } }]) }; };
  assert.deepStrictEqual(await F.wdsPost('getCubeMetadata', [], { fetchImpl: flaky, retryDelayMs: 1 }), [{ a: 1 }]);
  assert.strictEqual(calls, 2);
  calls = 0;
  const bad = async () => { calls += 1; return { ok: false, status: 404 }; };
  await assert.rejects(F.wdsPost('getCubeMetadata', [], { fetchImpl: bad, retryDelayMs: 1 }), /HTTP 404 \(attempt 1 of 3, not retried\)/);
  const failedEntry = async () => ({ ok: true, text: async () => JSON.stringify([{ status: 'FAILED', object: 'Invalid' }]) });
  await assert.rejects(F.wdsPost('x', [], { fetchImpl: failedEntry, retryDelayMs: 1 }), /without data/);
});

test('the workflow is disabled by default, checks unless asked, and never passes an approval hash', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-functions-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_FUNCTIONS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-functions-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
