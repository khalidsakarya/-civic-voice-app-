/**
 * Tests for the safeguards on the provincial / territorial write scripts:
 *   - engine/canada-yt-write-charities.cjs
 *   - engine/canada-unemployment-batch-write.cjs
 *   - engine/lib/subnational-write-safeguards.cjs and the opts added to mergeTransparencyDoc
 *
 * Stub databases and injected builders only: zero Firestore, zero network. The two command-line tests
 * run the real scripts with an unsupported argument and assert they stop before connecting to anything.
 *
 *   node engine/test-subnational-write-safeguards.cjs
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SG = require('./lib/subnational-write-safeguards.cjs');
const SHARED = require('./lib/subnational-transparency-shared.cjs');
const YT = require('./canada-yt-write-charities.cjs');
const BATCH = require('./canada-unemployment-batch-write.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
async function runQueue() {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.stack || err.message).split('\n').slice(0, 4).join('\n    ')}`); }
  }
}
console.log('engine/test-subnational-write-safeguards.cjs (stub databases; zero Firestore, zero network)\n');

// ─── helpers ────────────────────────────────────────────────────────────────
const quiet = (fn) => async (...a) => {
  const log = console.log; const warn = console.warn;
  console.log = () => {}; console.warn = () => {};
  try { return await fn(...a); } finally { console.log = log; console.warn = warn; }
};

/** In-memory Firestore that records every operation and implements merge semantics. `existing`: path -> data. */
function recordingDb(existing = {}) {
  const ops = [];
  const store = { ...Object.fromEntries(Object.entries(existing).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])) };
  const tripwire = (what) => () => { ops.push([`FORBIDDEN ${what}`]); throw new Error(`${what} is forbidden`); };
  return {
    ops, store,
    collection: (name) => ({
      doc: (id) => {
        const p = `${name}/${id}`;
        return {
          path: p,
          get: async () => { ops.push(['get', p]); return { exists: p in store, data: () => (p in store ? JSON.parse(JSON.stringify(store[p])) : undefined) }; },
          set: async (data, opts) => { ops.push(['set', p, opts]); store[p] = opts && opts.merge ? { ...(store[p] || {}), ...data } : { ...data }; },
          update: tripwire('update'), delete: tripwire('delete'),
        };
      },
      add: tripwire('add'), where: tripwire('where'), get: tripwire('collection get'), listDocuments: tripwire('listDocuments'),
    }),
    batch: tripwire('batch'),
    terminate: async () => { ops.push(['terminate']); },
  };
}
const kinds = (db) => db.ops.map((o) => o[0]);
const okProject = async () => 'civic-voice-5ea94';
const badProject = async () => { throw new Error('Refusing to touch Firestore: expected project "civic-voice-5ea94" but credential is bound to "other".'); };

const taxDoc = (id = 'CA-YT', extra = {}) => ({ jurisdiction_id: id, data_source: 'CRA', source_url: 'https://x', note: 'n', total_in_source: 111, records_stored: 3, records: [{ name: 'A', rawValue: 0 }, { name: 'B', rawValue: 0 }, { name: 'C', rawValue: 0 }], ...extra });
const econDoc = (id, extra = {}) => ({ jurisdiction_id: id, reporting_period: 'Sep 2026', unemployment_latest_rate: 4.6, unemployment_latest_period: 'Sep 2026', unemployment_series_rolling_3_month: [{ period: '2026-08', jurisdiction: 4.4 }, { period: '2026-09', jurisdiction: 4.6 }], unemployment_reporting_period: 'x', ...extra });
const fakeModules = (build) => (modPath) => {
  const code = /ca-([a-z]{2})\.cjs$/.exec(modPath)[1].toUpperCase();
  return { [`STATCAN_${code}_COORD`]: '1.1', SOURCES: { unemployment: 'https://statcan' }, buildEconomic: async () => build(`CA-${code}`) };
};
// the batch writes report files; capture them instead of touching engine/reports
async function withCapturedFs(fn) {
  const w = fs.writeFileSync; const m = fs.mkdirSync; const captured = [];
  fs.writeFileSync = (p, ...rest) => { captured.push(String(p)); };
  fs.mkdirSync = () => {};
  try { return { result: await fn(), captured }; } finally { fs.writeFileSync = w; fs.mkdirSync = m; }
}

// ─── 1. strict arguments ────────────────────────────────────────────────────
test('YT: only --dry-run (or nothing) is accepted; typos, values, repeats, positionals and other scripts\' flags all throw', () => {
  assert.deepStrictEqual(YT.parseArgs([]), { dryRun: false });
  assert.deepStrictEqual(YT.parseArgs(['--dry-run']), { dryRun: true });
  for (const bad of [['--dryrun'], ['--dry-run=true'], ['--dry-run', '--dry-run'], ['--write'], ['CA-YT'], ['--only=CA-YT'], ['-n'], ['--dry-run', '--force'], ['']]) {
    assert.throws(() => YT.parseArgs(bad), /Nothing was run/, JSON.stringify(bad));
  }
});

test('batch: --dry-run and --only=<known ids> are accepted; everything else throws', () => {
  assert.deepStrictEqual(BATCH.parseArgs([]), { dryRun: false, only: null });
  const a = BATCH.parseArgs(['--dry-run', '--only=CA-YT']);
  assert.strictEqual(a.dryRun, true);
  assert.deepStrictEqual([...a.only], ['CA-YT']);
  assert.deepStrictEqual([...BATCH.parseArgs(['--only=ca-nt, CA-NU']).only], ['CA-NT', 'CA-NU']);
  for (const bad of [['--dryrun'], ['--only'], ['--only='], ['--only=CA-XX'], ['--only=CA-ON'], ['--only=CA-YT,,CA-NT'], ['--only=CA-YT', '--only=CA-NT'], ['--dry-run', '--dry-run'], ['--write'], ['CA-YT'], ['--only=CA-YT,CA-BC']]) {
    assert.throws(() => BATCH.parseArgs(bad), /Nothing was run/, JSON.stringify(bad));
  }
});

/**
 * HERMETIC child-process runs. These tests start the REAL scripts, so every child is launched with a preload
 * that (a) replaces firebase-admin with a stub whose every call throws and (b) blocks all network, fetch and
 * child processes. Even if a safeguard were broken (or mutated away), the script cannot reach Firestore or any
 * other live service: it fails inside the stub instead. (The scripts' dotenv loading would otherwise re-load the
 * real service-account credentials from the sibling .env and a "rejected" argument could become a real write.)
 */
function hermeticPreload() {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cv-hermetic-'));
  const file = path.join(dir, 'block-live-access.cjs');
  fs.writeFileSync(file, `
    'use strict';
    const Module = require('module');
    const orig = Module._load;
    const blocked = (what) => { throw new Error('LIVE-ACCESS-BLOCKED: ' + what); };
    Module._load = function (request, ...rest) {
      if (request === 'firebase-admin') return new Proxy({}, { get: (_t, k) => (k === 'apps' ? [] : (typeof k === 'string' ? new Proxy(function () { blocked('firebase-admin.' + k); }, { get: () => () => blocked('firebase-admin.' + k) }) : undefined)) });
      if (/^@google-cloud\\//.test(request) || /^firebase-admin\\//.test(request) || /^firebase\\//.test(request)) blocked(request);
      return orig.call(this, request, ...rest);
    };
    require('net').Socket.prototype.connect = function () { blocked('network'); };
    globalThis.fetch = async () => blocked('fetch');
    for (const m of ['http', 'https']) { const x = require(m); x.request = () => blocked(m); x.get = () => blocked(m); }
    const cp = require('child_process');
    for (const f of ['exec', 'execFile', 'spawn', 'fork', 'execSync', 'execFileSync', 'spawnSync']) cp[f] = () => blocked('child_process.' + f);
  `);
  return { file, dir };
}

test('the real scripts stop on an unsupported argument before connecting to Firebase or fetching anything (hermetic)', () => {
  const { file, dir } = hermeticPreload();
  try {
    for (const [script, args] of [['canada-yt-write-charities.cjs', ['--dryrun']], ['canada-unemployment-batch-write.cjs', ['--only=CA-ZZ', '--dry-run']], ['canada-unemployment-batch-write.cjs', ['--dry-runn']]]) {
      const r = spawnSync(process.execPath, ['--require', file, path.join(__dirname, script), ...args], { encoding: 'utf8', cwd: dir, timeout: 60000 });
      const out = `${r.stdout}\n${r.stderr}`;
      assert.strictEqual(r.status, 1, `${script} ${args.join(' ')}\n${out}`);
      assert.match(out, /Nothing was run/, out);
      assert.ok(!/LIVE-ACCESS-BLOCKED|Firebase connected|writing to Firestore|DRY RUN|fetching/i.test(out), out);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('hermetic harness self-check: with a VALID argument the same real script is stopped by the tripwire, never reaching Firestore', () => {
  const { file, dir } = hermeticPreload();
  try {
    const r = spawnSync(process.execPath, ['--require', file, path.join(__dirname, 'canada-yt-write-charities.cjs'), '--dry-run'], { encoding: 'utf8', cwd: dir, timeout: 60000 });
    const out = `${r.stdout}\n${r.stderr}`;
    assert.notStrictEqual(r.status, 0, out);
    assert.ok(!/WRITTEN|Firebase connected/.test(out), out);
    assert.ok(!/Nothing was run/.test(out), 'a valid argument is accepted by the parser');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ─── 2. target validation ───────────────────────────────────────────────────
test('assertTarget: approved collection, a real CA-XX id and a builder that declares the same jurisdiction', () => {
  assert.doesNotThrow(() => SG.assertTarget({ collection: 'subnational_tax_exempt_entities', jurisdictionId: 'CA-YT', doc: taxDoc('CA-YT') }));
  assert.doesNotThrow(() => SG.assertTarget({ collection: 'subnational_economic_social_stats', jurisdictionId: 'CA-NU', doc: econDoc('CA-NU') }));
  assert.throws(() => SG.assertTarget({ collection: 'government_contracts', jurisdictionId: 'CA-YT', doc: taxDoc() }), /not an approved/);
  assert.throws(() => SG.assertTarget({ collection: 'social_stats', jurisdictionId: 'CA-YT', doc: taxDoc() }), /not an approved/);
  for (const id of ['CA-XX', 'ca-yt', 'CA-YT/x', '../CA-YT', 'US-CA', 'CA', '', undefined]) {
    assert.throws(() => SG.assertTarget({ collection: 'subnational_tax_exempt_entities', jurisdictionId: id, doc: taxDoc('CA-YT') }), /valid Canadian|not a valid/, String(id));
  }
  assert.throws(() => SG.assertTarget({ collection: 'subnational_tax_exempt_entities', jurisdictionId: 'CA-YT', doc: taxDoc('CA-NT') }), /declares jurisdiction "CA-NT"/);
  assert.throws(() => SG.assertTarget({ collection: 'subnational_tax_exempt_entities', jurisdictionId: 'CA-YT', doc: { records: [1] } }), /declares jurisdiction/);
  assert.throws(() => SG.assertTarget({ collection: 'subnational_tax_exempt_entities', jurisdictionId: 'CA-YT', doc: null }), /no document/);
});

test('every id the batch can target is a valid approved province/territory id', () => {
  assert.strictEqual(BATCH.JURISDICTIONS.length, 11);
  BATCH.JURISDICTIONS.forEach((j) => assert.match(j.id, SG.JURISDICTION_ID_RE));
  assert.strictEqual(BATCH.COLLECTION, 'subnational_economic_social_stats');
  assert.strictEqual(YT.COLLECTION, 'subnational_tax_exempt_entities');
  assert.strictEqual(YT.JURISDICTION_ID, 'CA-YT');
});

// ─── 3. Yukon charities script ──────────────────────────────────────────────
test('YT dry run: project verified, then exactly ONE get of the target and ZERO writes (tripwire db)', quiet(async () => {
  const db = recordingDb();
  const r = await YT.writeYtCharities(db, { dryRun: true, build: async () => taxDoc(), verifyProject: okProject });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.deepStrictEqual(db.ops, [['get', 'subnational_tax_exempt_entities/CA-YT']]);
  assert.strictEqual(r.firebase_project, 'civic-voice-5ea94');
  assert.strictEqual(r.existing_document.existed, false);
  assert.strictEqual(r.records_written, 0);
  assert.strictEqual(r.records_that_would_be_written, 3);
  assert.deepStrictEqual(db.store, {}, 'nothing stored');
}));

test('YT dry run reports how an EXISTING document would be merged (preserved vs replaced vs new fields)', quiet(async () => {
  const db = recordingDb({ 'subnational_tax_exempt_entities/CA-YT': { jurisdiction_id: 'CA-YT', records: [{ name: 'old' }], editor_note: 'keep me' } });
  const r = await YT.writeYtCharities(db, { dryRun: true, build: async () => taxDoc(), verifyProject: okProject });
  assert.strictEqual(r.existing_document.existed, true);
  assert.deepStrictEqual(r.existing_document.keysThatWouldBePreserved, ['editor_note']);
  assert.ok(r.existing_document.keysThatWouldBeReplaced.includes('records'));
  assert.ok(r.existing_document.newKeys.includes('verification_status'));
  assert.deepStrictEqual(kinds(db), ['get']);
  assert.strictEqual(db.store['subnational_tax_exempt_entities/CA-YT'].records.length, 1, 'untouched');
}));

test('YT dry run without credentials (db null) fetches and validates but reads nothing', quiet(async () => {
  const r = await YT.writeYtCharities(null, { dryRun: true, build: async () => taxDoc(), verifyProject: badProject });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.match(r.existing_document, /not checked/);
}));

test('YT real run: one get, then ONE set with { merge: true } on the one document; unrelated fields survive', quiet(async () => {
  const p = 'subnational_tax_exempt_entities/CA-YT';
  const db = recordingDb({ [p]: { jurisdiction_id: 'CA-YT', editor_note: 'keep me' } });
  const r = await YT.writeYtCharities(db, { build: async () => taxDoc(), verifyProject: okProject });
  assert.strictEqual(r.status, 'WRITTEN');
  assert.deepStrictEqual(db.ops, [['get', p], ['set', p, { merge: true }]]);
  assert.strictEqual(db.store[p].editor_note, 'keep me');
  assert.strictEqual(db.store[p].records.length, 3);
  assert.strictEqual(db.store[p].jurisdiction_id, 'CA-YT');
  assert.strictEqual(db.store[p].cv_data_id, 'CV-DATA-YT-002');
}));

test('YT: a wrong project aborts before the fetch, any read and any write', quiet(async () => {
  const db = recordingDb();
  let built = 0;
  for (const dryRun of [true, false]) {
    const r = await YT.writeYtCharities(db, { dryRun, build: async () => { built += 1; return taxDoc(); }, verifyProject: badProject });
    assert.strictEqual(r.status, 'FAILED');
    assert.match(r.error, /expected project "civic-voice-5ea94"/);
  }
  assert.strictEqual(built, 0);
  assert.deepStrictEqual(db.ops, []);
}));

test('YT: an existing document that belongs to ANOTHER jurisdiction (or country) is never written', quiet(async () => {
  const p = 'subnational_tax_exempt_entities/CA-YT';
  for (const stray of [{ jurisdiction_id: 'CA-NT' }, { jurisdiction_id: 'US-CA' }, { country: 'US' }]) {
    const db = recordingDb({ [p]: stray });
    for (const dryRun of [true, false]) {
      const r = await YT.writeYtCharities(db, { dryRun, build: async () => taxDoc(), verifyProject: okProject });
      assert.strictEqual(r.status, 'FAILED', JSON.stringify(stray));
      assert.match(r.error, /unrelated record/);
    }
    assert.ok(!kinds(db).includes('set'));
    assert.deepStrictEqual(db.store[p], stray);
  }
}));

test('YT: a builder that declares a different jurisdiction fails before the document is even read', quiet(async () => {
  const db = recordingDb();
  const r = await YT.writeYtCharities(db, { build: async () => taxDoc('CA-NT'), verifyProject: okProject });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /declares jurisdiction "CA-NT"/);
  assert.deepStrictEqual(db.ops, []);
}));

test('YT: empty records are refused and dollar values are still zeroed (existing behaviour kept)', quiet(async () => {
  const db = recordingDb();
  const empty = await YT.writeYtCharities(db, { build: async () => taxDoc('CA-YT', { records: [] }), verifyProject: okProject });
  assert.strictEqual(empty.status, 'FAILED');
  const priced = await YT.writeYtCharities(db, { build: async () => taxDoc('CA-YT', { records: [{ name: 'A', rawValue: 50 }] }), verifyProject: okProject });
  assert.strictEqual(priced.status, 'WRITTEN');
  assert.strictEqual(db.store['subnational_tax_exempt_entities/CA-YT'].records[0].rawValue, 0);
}));

// ─── 4. unemployment batch script ───────────────────────────────────────────
const only = (...ids) => new Set(ids);

test('batch dry run --only=CA-YT: project verified, ONE get, ZERO writes, no report files, other modules never loaded', quiet(async () => {
  const db = recordingDb();
  const loaded = [];
  const loadModule = (p) => { loaded.push(p); return fakeModules((id) => econDoc(id))(p); };
  const { result, captured } = await withCapturedFs(() => BATCH.runBatch(only('CA-YT'), { dryRun: true, getDb: () => db, verifyProject: okProject, loadModule }));
  assert.strictEqual(result.run_type, 'DRY_RUN');
  assert.strictEqual(result.summary.dry_run_ok, 1);
  assert.strictEqual(result.datasets[0].status, 'DRY_RUN');
  assert.strictEqual(result.datasets[0].firestore_path, 'subnational_economic_social_stats/CA-YT');
  assert.deepStrictEqual(db.ops, [['get', 'subnational_economic_social_stats/CA-YT'], ['terminate']]);
  assert.deepStrictEqual(captured, [], 'a dry run writes no report files');
  assert.deepStrictEqual(loaded, ['./lib/subnational-transparency-ca-yt.cjs']);
  assert.deepStrictEqual(db.store, {});
}));

test('batch real run for two jurisdictions: a get and a { merge: true } set for EACH, nothing else', quiet(async () => {
  const db = recordingDb();
  const { result, captured } = await withCapturedFs(() => BATCH.runBatch(only('CA-NT', 'CA-NU'), { getDb: () => db, verifyProject: okProject, loadModule: fakeModules((id) => econDoc(id)) }));
  assert.strictEqual(result.summary.written, 2);
  assert.deepStrictEqual(db.ops, [
    ['get', 'subnational_economic_social_stats/CA-NT'], ['set', 'subnational_economic_social_stats/CA-NT', { merge: true }],
    ['get', 'subnational_economic_social_stats/CA-NU'], ['set', 'subnational_economic_social_stats/CA-NU', { merge: true }],
    ['terminate'],
  ]);
  assert.ok(captured.some((p) => /canada-unemployment-batch-write-latest\.json$/.test(p)), 'the existing write report is still produced');
}));

test('batch: a wrong project aborts before any read or write, in a real run AND a dry run', quiet(async () => {
  for (const dryRun of [true, false]) {
    const db = recordingDb();
    await assert.rejects(() => withCapturedFs(() => BATCH.runBatch(only('CA-YT'), { dryRun, getDb: () => db, verifyProject: badProject, loadModule: fakeModules((id) => econDoc(id)) })), /expected project "civic-voice-5ea94"/);
    assert.deepStrictEqual(db.ops, []);
  }
}));

test('batch: a builder that declares the wrong jurisdiction fails ONLY that jurisdiction, before any read; the others still run', quiet(async () => {
  const db = recordingDb();
  const build = (id) => econDoc(id === 'CA-NT' ? 'CA-AB' : id);
  const { result } = await withCapturedFs(() => BATCH.runBatch(only('CA-NT', 'CA-NU'), { getDb: () => db, verifyProject: okProject, loadModule: fakeModules(build) }));
  const byId = Object.fromEntries(result.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.strictEqual(byId['CA-NT'].status, 'FAILED');
  assert.match(byId['CA-NT'].error, /declares jurisdiction "CA-AB"/);
  assert.strictEqual(byId['CA-NU'].status, 'WRITTEN');
  assert.ok(!db.ops.some((o) => /CA-NT/.test(String(o[1]))), 'the mismatching jurisdiction was never read or written');
}));

test('batch: an existing document that belongs to another jurisdiction is not written; other jurisdictions are unaffected', quiet(async () => {
  const stray = { jurisdiction_id: 'CA-QC', unemployment_latest_rate: 1 };
  const db = recordingDb({ 'subnational_economic_social_stats/CA-NT': stray });
  const { result } = await withCapturedFs(() => BATCH.runBatch(only('CA-NT', 'CA-NU'), { getDb: () => db, verifyProject: okProject, loadModule: fakeModules((id) => econDoc(id)) }));
  const byId = Object.fromEntries(result.datasets.map((d) => [d.jurisdiction_id, d.status]));
  assert.deepStrictEqual(byId, { 'CA-NT': 'FAILED', 'CA-NU': 'WRITTEN' });
  assert.deepStrictEqual(db.store['subnational_economic_social_stats/CA-NT'], stray);
  assert.strictEqual(db.ops.filter((o) => o[0] === 'set').length, 1);
}));

test('batch: existing fields on the target document (e.g. a budget breakdown) are preserved by the merge', quiet(async () => {
  const p = 'subnational_economic_social_stats/CA-YT';
  const db = recordingDb({ [p]: { jurisdiction_id: 'CA-YT', budget_distribution: [{ x: 1 }] } });
  await withCapturedFs(() => BATCH.runBatch(only('CA-YT'), { getDb: () => db, verifyProject: okProject, loadModule: fakeModules((id) => econDoc(id)) }));
  assert.deepStrictEqual(db.store[p].budget_distribution, [{ x: 1 }]);
  assert.strictEqual(db.store[p].unemployment_latest_rate, 4.6);
}));

test('batch: nothing but the approved collection is ever touched, and no delete/update/add/query exists', quiet(async () => {
  const db = recordingDb();
  await withCapturedFs(() => BATCH.runBatch(null, { getDb: () => db, verifyProject: okProject, loadModule: fakeModules((id) => econDoc(id)) }));
  const paths = db.ops.filter((o) => o[0] === 'get' || o[0] === 'set').map((o) => o[1]);
  assert.strictEqual(paths.length, 22); // 11 jurisdictions x (get + set)
  paths.forEach((p) => assert.match(p, /^subnational_economic_social_stats\/CA-(AB|QC|SK|MB|NS|NB|NL|PE|YT|NT|NU)$/));
  assert.ok(!kinds(db).some((k) => /FORBIDDEN/.test(k)));
}));

// ─── 5. the shared helper ───────────────────────────────────────────────────
test('mergeTransparencyDoc without opts behaves exactly as before: get, then set with { merge: true }', async () => {
  const db = recordingDb();
  const wr = await SHARED.mergeTransparencyDoc(db, 'subnational_tax_exempt_entities', 'CA-YT', taxDoc(), 'tax');
  assert.strictEqual(wr.written, true);
  assert.deepStrictEqual(db.ops, [['get', 'subnational_tax_exempt_entities/CA-YT'], ['set', 'subnational_tax_exempt_entities/CA-YT', { merge: true }]]);
});

test('static: neither script (nor the safeguards lib) can delete, update, add, query, batch or replace without merge', () => {
  const libSrc = fs.readFileSync(path.join(__dirname, 'lib/subnational-write-safeguards.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.collection\(|\.doc\(|firebase-admin|\.get\(\)|\.set\(/.test(libSrc), 'the safeguards lib has no database access at all');
  for (const f of ['canada-yt-write-charities.cjs', 'canada-unemployment-batch-write.cjs']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
    assert.ok(!/\.delete\(|\.update\(|\.add\(|\.where\(|\.listDocuments\(|\.batch\(|runTransaction|collectionGroup|recursiveDelete|\.set\(/.test(code), `${f} must only write through mergeTransparencyDoc`);
    assert.ok(!/\.collection\([^)]*\)\.get\(/.test(code), `${f} must never scan a collection`);
  }
  const shared = fs.readFileSync(path.join(__dirname, 'lib/subnational-transparency-shared.cjs'), 'utf8');
  const sets = shared.split('\n').filter((l) => /\bref\.set\(/.test(l)); // Firestore document writes (Map/URLSearchParams .set are unrelated)
  assert.ok(sets.length === 1 && /\{ merge: true \}/.test(sets[0]), `the only Firestore write in the shared helper is merge-only: ${sets.join(' | ')}`);
  assert.ok(!/\.delete\(|\.update\(|batch\(\)/.test(shared.replace(/byYear\.[a-z]+\(/g, '')), 'the shared helper has no delete/update/batch');
});

test('static: both scripts verify the Firebase project before the first read or write, and only execute when run directly', () => {
  const yt = fs.readFileSync(path.join(__dirname, 'canada-yt-write-charities.cjs'), 'utf8');
  assert.ok(yt.indexOf('await verifyProject()') > 0 && yt.indexOf('await verifyProject()') < yt.indexOf('await build()'));
  assert.ok(/require\.main === module/.test(yt));
  const b = fs.readFileSync(path.join(__dirname, 'canada-unemployment-batch-write.cjs'), 'utf8');
  assert.ok(b.indexOf('await verifyProject()') > 0 && b.indexOf('await verifyProject()') < b.indexOf('await runOne(db, entry'));
  assert.ok(/require\.main === module/.test(b));
});

// ─── NS / QC grants writers (engine/lib/subnational-grants-write.cjs, canada-ns-write-grants.cjs, canada-qc-write-grants.cjs)

const GW = require('./lib/subnational-grants-write.cjs');
const NSW = require('./canada-ns-write-grants.cjs');
const QCW = require('./canada-qc-write-grants.cjs');
const os = require('os');

const NS_TARGET = { ...NSW.TARGET, verificationId: 'CV-REC-001-2026-11-29-CV-DATA-NS-003' };
const goodRecord = (over = {}) => ({ recipientName: 'Jost Vineyards Ltd', typeLabel: 'Funding', typeColor: 'bg-green-100 text-green-700', purpose: 'Interim Farm Winery', dept: 'Agriculture', fmtAmount: '$1.44M', rawAmount: 1439436, date: '2025-2026', ...over });
const nsDoc = (over = {}) => ({
  jurisdiction_id: 'CA-NS', modal_label: 'Agriculture Funding', ui_modal_title: 'Agriculture Funding', ui_data_level: 'named_recipients', fiscal_year: '2025-2026',
  total_in_source: 593, records_stored: 1, reporting_period: 'p', data_source: 'd', source_url: 'u', licence_note: 'l',
  raw_first_rows: [{ client_name: 'Somebody Private' }], all_headers: ['a'], warnings: ['w'], records: [goodRecord()], ...over,
});
const fixedNow = new Date('2026-11-29T22:00:00.000Z');
const tmpReports = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-reports-'));
const grantsTarget = (build, over = {}) => ({ ...NSW.TARGET, build, ...over });

test('grants writers: the shared safeguards now allow subnational_grants, still refuse other collections and wrong ids', () => {
  assert.ok(SG.ALLOWED_COLLECTIONS.has('subnational_grants'));
  assert.doesNotThrow(() => SG.assertTarget({ collection: 'subnational_grants', jurisdictionId: 'CA-NS', doc: { jurisdiction_id: 'CA-NS' } }));
  assert.throws(() => SG.assertTarget({ collection: 'citizen_votes', jurisdictionId: 'CA-NS', doc: { jurisdiction_id: 'CA-NS' } }), /not an approved/);
  assert.throws(() => SG.assertTarget({ collection: 'subnational_grants', jurisdictionId: 'US-NS', doc: { jurisdiction_id: 'US-NS' } }), /not a valid Canadian/);
});

test('grants writers: the stored document drops the diagnostic fields (raw sample rows, headers, warnings) and carries the verification link', () => {
  const doc = GW.prepareStoredDoc(nsDoc(), NS_TARGET);
  for (const k of GW.STRIP_KEYS) assert.ok(!(k in doc), `${k} must not be stored`);
  assert.strictEqual(doc.verification_status, 'CV-REC-001-2026-11-29-CV-DATA-NS-003');
  assert.strictEqual(doc.cv_data_id, 'CV-DATA-NS-003');
  assert.strictEqual(doc.records.length, 1);
});

test('grants writers: refuse a wrong label, a wrong data level, empty records and a record with an unapproved field', () => {
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ modal_label: 'Grants' }), NS_TARGET), /approved label/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ ui_data_level: 'program_category' }), NS_TARGET), /ui_data_level/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ records: [] }), NS_TARGET), /No grants payload/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ records: [goodRecord({ address: '1 Main St' })] }), NS_TARGET), /unapproved field/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ jurisdiction_id: 'CA-QC' }), NS_TARGET), /declares jurisdiction/);
});

test('grants writers: refuse any record that looks like it carries contact details (email, phone, postal code)', () => {
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ records: [goodRecord({ recipientName: 'Jane Farmer jane@example.com' })] }), NS_TARGET), /email address/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ records: [goodRecord({ purpose: 'Call 902-555-0123' })] }), NS_TARGET), /phone number/);
  assert.throws(() => GW.prepareStoredDoc(nsDoc({ records: [goodRecord({ dept: 'B3H 1A1' })] }), NS_TARGET), /postal code/);
  assert.doesNotThrow(() => GW.prepareStoredDoc(nsDoc({ records: [goodRecord({ fmtAmount: '$1.44M', rawAmount: 1439436, date: '2025-2026' })] }), NS_TARGET));
});

test('grants writers: unsupported arguments stop the run before it connects to anything', async () => {
  let connected = false;
  await assert.rejects(() => GW.runGrantsWrite(grantsTarget(async () => nsDoc()), ['--dryrun'], { getDb: () => { connected = true; return null; } }), /unsupported argument "--dryrun"/);
  await assert.rejects(() => GW.runGrantsWrite(grantsTarget(async () => nsDoc()), ['--dry-run', '--dry-run'], { getDb: () => { connected = true; return null; } }), /repeated flag/);
  assert.strictEqual(connected, false);
});

test('grants writers: a dry run reads the target document once, performs NO write and leaves no report file', quiet(async () => {
  const db = recordingDb();
  db.terminate = async () => {};
  const dir = tmpReports();
  const r = await GW.runGrantsWrite(grantsTarget(async () => nsDoc()), ['--dry-run'], { getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', now: fixedNow, reportsDir: dir });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.deepStrictEqual(db.ops.map((o) => o[0]), ['get']);
  assert.strictEqual(db.ops[0][1], 'subnational_grants/CA-NS');
  assert.strictEqual(r.existing_document.existed, false);
  assert.strictEqual(r.verification_id, 'CV-REC-001-2026-11-29-CV-DATA-NS-003');
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'a dry run leaves no report files');
}));

test('grants writers: the write is ONE merge-only set after the project guard; nothing else is touched; the report omits the payload', quiet(async () => {
  const db = recordingDb();
  db.terminate = async () => {};
  const dir = tmpReports();
  const order = [];
  const r = await GW.runGrantsWrite(grantsTarget(async () => nsDoc()), [], { getDb: () => db, verifyProject: async () => { order.push(db.ops.length); return 'civic-voice-5ea94'; }, now: fixedNow, reportsDir: dir });
  assert.strictEqual(r.status, 'WRITTEN');
  assert.deepStrictEqual(order, [0], 'the project guard ran before the first read or write');
  assert.deepStrictEqual(db.ops.map((o) => o[0]), ['get', 'set']);
  assert.deepStrictEqual(db.ops[1][2], { merge: true });
  const stored = db.store['subnational_grants/CA-NS'];
  assert.ok(stored.fetched_at && stored.verification_status === 'CV-REC-001-2026-11-29-CV-DATA-NS-003');
  assert.ok(!('raw_first_rows' in stored) && !('warnings' in stored));
  const files = fs.readdirSync(dir).sort();
  assert.strictEqual(files.length, 2);
  const latest = JSON.parse(fs.readFileSync(path.join(dir, 'canada-ns-write-grants-latest.json'), 'utf8'));
  assert.ok(!('payload' in latest) && latest.status === 'WRITTEN');
}));

test('grants writers: a wrong Firebase project stops the run before any read or write; an unrelated existing record aborts without a write', quiet(async () => {
  const db1 = recordingDb();
  db1.terminate = async () => {};
  await assert.rejects(() => GW.runGrantsWrite(grantsTarget(async () => nsDoc()), [], { getDb: () => db1, verifyProject: async () => { throw new Error('wrong project'); }, now: fixedNow, reportsDir: tmpReports() }), /wrong project/);
  assert.strictEqual(db1.ops.length, 0);
  const db2 = recordingDb({ 'subnational_grants/CA-NS': { jurisdiction_id: 'CA-ON' } });
  db2.terminate = async () => {};
  const r = await GW.runGrantsWrite(grantsTarget(async () => nsDoc()), [], { getDb: () => db2, verifyProject: async () => 'civic-voice-5ea94', now: fixedNow, reportsDir: tmpReports() });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /unrelated record/);
  assert.ok(!db2.ops.some((o) => o[0] === 'set'));
  process.exitCode = 0;
}));

test('grants writers: the NS and QC scripts are bound to the approved labels, data levels and paths', () => {
  assert.deepStrictEqual([NSW.TARGET.jurisdictionId, NSW.TARGET.datasetId, NSW.TARGET.label, NSW.TARGET.level], ['CA-NS', 'CV-DATA-NS-003', 'Agriculture Funding', 'named_recipients']);
  assert.deepStrictEqual([QCW.TARGET.jurisdictionId, QCW.TARGET.datasetId, QCW.TARGET.label, QCW.TARGET.level], ['CA-QC', 'CV-DATA-QC-003', 'Government Transfer Spending by Program', 'program_category']);
});

test('grants writers (static): no direct writes, only run when executed directly, QC document is flagged program/category level', () => {
  for (const f of ['canada-ns-write-grants.cjs', 'canada-qc-write-grants.cjs', 'lib/subnational-grants-write.cjs']) {
    const code = fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
    assert.ok(!/\.delete\(|\.update\(|\.add\(|\.where\(|\.listDocuments\(|\.batch\(|runTransaction|collectionGroup|recursiveDelete|\.set\(/.test(code.replace(/writeFileSync/g, '')), `${f} writes only through mergeTransparencyDoc`);
  }
  for (const f of ['canada-ns-write-grants.cjs', 'canada-qc-write-grants.cjs']) {
    assert.ok(/require\.main === module/.test(fs.readFileSync(path.join(__dirname, f), 'utf8')));
  }
  const helper = fs.readFileSync(path.join(__dirname, 'lib/subnational-grants-write.cjs'), 'utf8');
  assert.ok(helper.indexOf('await verifyProject()') > 0 && helper.indexOf('await verifyProject()') < helper.indexOf('await t.build()'));
  const qc = fs.readFileSync(path.join(__dirname, 'lib/subnational-transparency-ca-qc.cjs'), 'utf8');
  assert.ok(/ui_data_level: 'program_category'/.test(qc) && /ui_tile_label: 'Transfer Spending'/.test(qc));
});

// ─── Scheduled unemployment refresh (engine/canada-unemployment-batch-write.cjs --scheduled, engine/lib/unemployment-update-checks.cjs)

const UC = require('./lib/unemployment-update-checks.cjs');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NOW_SCHED = new Date('2026-12-05T15:00:00.000Z');
const SCHED_ENV = { GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ID: '4242', GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'owner/repo', GITHUB_SERVER_URL: 'https://github.com' };
const ECON = 'subnational_economic_social_stats';

/** A valid builder document ending at endYM ("2026-10"). rate(i) gives the jurisdiction rate of point i. */
function mkUnempDoc(entry, endYM, rate = (i) => 5 + (i % 5) / 10) {
  const shape = UC.shapeFor(entry);
  const name = UC.NAMES[entry.id];
  const [ey, em] = endYM.split('-').map(Number);
  const pts = [];
  for (let i = 0; i < 24; i += 1) {
    const idx = ey * 12 + (em - 1) - (23 - i);
    const y = Math.floor(idx / 12); const m = (idx % 12) + 1;
    const j = rate(i);
    pts.push({ period: `${y}-${String(m).padStart(2, '0')}`, period_label: `${MON[m - 1]} ${y}`, jurisdiction: j, national_average: 6.5, [name]: j, 'CA Average': 6.5 });
  }
  const terr = shape.kind === 'territorial';
  const src = `https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=${shape.pid}`;
  const last = pts[pts.length - 1];
  return {
    jurisdiction_id: entry.id,
    reporting_period: 'built reporting period',
    unemployment_latest_rate: last.jurisdiction,
    unemployment_latest_period: last.period_label,
    unemployment_frequency: shape.frequency,
    [shape.seriesField]: pts,
    unemployment_source_url: src,
    unemployment_source: `Statistics Canada — Labour Force Survey (Table ${shape.table}, ${terr ? 'three-month moving average, ' : ''}seasonally adjusted)`,
    unemployment_url: src,
    unemployment_reporting_period: terr ? 'Seasonally adjusted three-month moving average of the territorial unemployment rate, published monthly' : 'Monthly provincial unemployment rate (seasonally adjusted)',
    unemployment_rate: [{ year: '2026', [name]: 5.1, 'CA Average': 6.6 }],
    data_status: { notes: [] },
    verification_status: 'BUILT-SHOULD-NOT-BE-WRITTEN',
    cv_data_id: 'BUILT-SHOULD-NOT-BE-WRITTEN',
    licence_note: 'built licence note',
  };
}
const ALL13 = BATCH.SCHEDULED_JURISDICTIONS;
const entryOf = (id) => ALL13.find((j) => j.id === id);
/** Stored baseline documents (all 13) ending Oct 2026, with the verification metadata of the ORIGINAL verified write. */
function baselineStore(extra = {}) {
  const store = {};
  for (const e of ALL13) {
    store[`${ECON}/${e.id}`] = { ...mkUnempDoc(e, '2026-10'), verification_status: 'CV-REC-ORIGINAL', cv_data_id: `ORIG-${e.code}`, licence_note: 'ORIGINAL LICENCE', reporting_period: 'ORIGINAL RP' };
  }
  store[`${ECON}/CA-ON`] = { ...store[`${ECON}/CA-ON`], budget_distribution: [{ a: 1 }], crime_rate: 4.2, cv_data_id: 'CV-DATA-013' };
  return { ...store, ...extra };
}
function fakeLoader(map) { // modPath -> doc or Error or function
  return (modPath) => ({ buildEconomic: async () => { const v = map[modPath]; if (v instanceof Error) throw v; return typeof v === 'function' ? v() : v; } });
}
const docsFor = (endYM, over = {}) => Object.fromEntries(ALL13.map((e) => [e.modPath, over[e.id] !== undefined ? over[e.id] : mkUnempDoc(e, endYM)]));
const schedDb = (store) => { const db = recordingDb(store); db.terminate = async () => {}; return db; };
async function schedRun(db, loadMap, { dryRun = false, only = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-unemp-run-'));
  const report = await quiet(BATCH.runScheduledUpdate)(only, { dryRun, reportDir: dir, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', loadModule: fakeLoader(loadMap), now: NOW_SCHED, env: SCHED_ENV });
  process.exitCode = 0;
  return { report, dir };
}

test('scheduled unemployment: 13 jurisdictions, provincial (monthly) and territorial (three-month) kept as separate shapes', () => {
  assert.strictEqual(ALL13.length, 13);
  assert.strictEqual(BATCH.JURISDICTIONS.length, 11, 'the manual full-document batch is unchanged');
  assert.deepStrictEqual(BATCH.REFRESH_ONLY_JURISDICTIONS.map((j) => j.id), ['CA-ON', 'CA-BC']);
  ALL13.forEach((j) => assert.match(j.id, SG.JURISDICTION_ID_RE));
  const kinds = Object.fromEntries(ALL13.map((j) => [j.id, UC.shapeFor(j).kind]));
  assert.deepStrictEqual(Object.keys(kinds).filter((k) => kinds[k] === 'territorial').sort(), ['CA-NT', 'CA-NU', 'CA-YT']);
  assert.strictEqual(UC.SHAPES.provincial.frequency, 'monthly');
  assert.strictEqual(UC.SHAPES.territorial.frequency, 'rolling_3_month');
  assert.notStrictEqual(UC.SHAPES.provincial.seriesField, UC.SHAPES.territorial.seriesField);
  assert.throws(() => UC.shapeFor({ id: 'CA-AB', table: '99-99-9999-01' }), /unsupported/);
});

test('scheduled unemployment: arguments (--scheduled needs --report-dir; --report-dir only with --scheduled; ON and BC only when scheduled)', () => {
  const a = BATCH.parseArgs(['--scheduled', '--report-dir=out', '--dry-run', '--only=ca-on,CA-BC']);
  assert.deepStrictEqual([a.scheduled, a.reportDir, a.dryRun, [...a.only]], [true, 'out', true, ['CA-ON', 'CA-BC']]);
  assert.throws(() => BATCH.parseArgs(['--scheduled']), /requires --report-dir/);
  assert.throws(() => BATCH.parseArgs(['--report-dir=out']), /only supported with --scheduled/);
  assert.throws(() => BATCH.parseArgs(['--only=CA-ON']), /unknown jurisdiction/);
  assert.throws(() => BATCH.parseArgs(['--scheduled', '--report-dir=out', '--force']), /Nothing was run/);
  assert.deepStrictEqual(BATCH.parseArgs([]), { dryRun: false, only: null });
});

test('scheduled unemployment: a good provincial and a good territorial document validate; mixing the shapes is an error', () => {
  const ab = entryOf('CA-AB'); const nt = entryOf('CA-NT');
  assert.deepStrictEqual(UC.validateUnemploymentDoc(ab, mkUnempDoc(ab, '2026-10'), { now: NOW_SCHED }).errors, []);
  assert.deepStrictEqual(UC.validateUnemploymentDoc(nt, mkUnempDoc(nt, '2026-10'), { now: NOW_SCHED }).errors, []);
  const mixed = mkUnempDoc(nt, '2026-10');
  mixed.unemployment_series_monthly = mixed.unemployment_series_rolling_3_month;
  assert.ok(UC.validateUnemploymentDoc(nt, mixed, { now: NOW_SCHED }).errors.some((e) => /must not carry unemployment_series_monthly/.test(e)));
  const wrongFreq = mkUnempDoc(nt, '2026-10'); wrongFreq.unemployment_frequency = 'monthly';
  assert.ok(UC.validateUnemploymentDoc(nt, wrongFreq, { now: NOW_SCHED }).errors.some((e) => /unemployment_frequency/.test(e)));
  const terrWording = mkUnempDoc(nt, '2026-10'); terrWording.unemployment_reporting_period = 'Monthly territorial unemployment rate';
  assert.ok(UC.validateUnemploymentDoc(nt, terrWording, { now: NOW_SCHED }).errors.some((e) => /three-month moving average/.test(e)));
  const provWording = mkUnempDoc(ab, '2026-10'); provWording.unemployment_reporting_period = 'Seasonally adjusted three-month moving average';
  assert.ok(UC.validateUnemploymentDoc(ab, provWording, { now: NOW_SCHED }).errors.some((e) => /must not describe a moving average/.test(e)));
  const wrongTable = mkUnempDoc(ab, '2026-10'); wrongTable.unemployment_source_url = 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410029201';
  assert.ok(UC.validateUnemploymentDoc(ab, wrongTable, { now: NOW_SCHED }).errors.some((e) => /table 1410028701/.test(e)));
});

test('scheduled unemployment: validation rejects a short series, a gap, a bad rate, a wrong latest value, a future period and a foreign jurisdiction', () => {
  const ab = entryOf('CA-AB');
  const errs = (mut) => { const d = mkUnempDoc(ab, '2026-10'); mut(d); return UC.validateUnemploymentDoc(ab, d, { now: NOW_SCHED }).errors.join(' | '); };
  assert.match(errs((d) => d.unemployment_series_monthly.pop()), /23 points, expected 24/);
  assert.match(errs((d) => d.unemployment_series_monthly.splice(5, 1)), /not consecutive/);
  assert.match(errs((d) => { d.unemployment_series_monthly[3].jurisdiction = 55; }), /not a rate between 0 and 40/);
  assert.match(errs((d) => { d.unemployment_series_monthly[3].jurisdiction = null; }), /not a rate between 0 and 40/);
  assert.match(errs((d) => { d.unemployment_latest_rate = 9.9; }), /latest_rate does not equal/);
  assert.match(errs((d) => { d.unemployment_latest_period = 'Sep 2026'; }), /latest_period does not equal/);
  assert.match(errs((d) => { d.unemployment_series_monthly[23].Alberta = 1; }), /does not equal the jurisdiction value/);
  assert.match(errs((d) => { d.jurisdiction_id = 'CA-ON'; }), /declares jurisdiction/);
  const future = mkUnempDoc(ab, '2027-03');
  assert.match(UC.validateUnemploymentDoc(ab, future, { now: NOW_SCHED }).errors.join(' | '), /in the future/);
  const jump = mkUnempDoc(ab, '2026-10', (i) => (i === 23 ? 9.5 : 6));
  const v = UC.validateUnemploymentDoc(ab, jump, { now: NOW_SCHED });
  assert.deepStrictEqual(v.errors, []);
  assert.ok(v.warnings.some((w) => /large one-period change/.test(w)), 'a big move is a warning, not a block');
  assert.ok(UC.validateUnemploymentDoc(ab, mkUnempDoc(ab, '2026-04'), { now: NOW_SCHED }).warnings.some((w) => /more than 4 months old/.test(w)));
});

test('scheduled unemployment: comparison decides newer / revised / unchanged / older, and refuses a mismatched or missing baseline', () => {
  const ab = entryOf('CA-AB'); const shape = UC.shapeFor(ab);
  const stored = mkUnempDoc(ab, '2026-10');
  assert.strictEqual(UC.compareWithExisting(stored, mkUnempDoc(ab, '2026-11'), shape).decision, 'write_newer');
  assert.strictEqual(UC.compareWithExisting(stored, mkUnempDoc(ab, '2026-10'), shape).decision, 'skip_unchanged');
  const revised = UC.compareWithExisting(stored, mkUnempDoc(ab, '2026-10', (i) => (i === 10 ? 7.7 : 5 + (i % 5) / 10)), shape);
  assert.deepStrictEqual([revised.decision, revised.changedPoints], ['write_revised', 1]);
  assert.strictEqual(UC.compareWithExisting(stored, mkUnempDoc(ab, '2026-09'), shape).decision, 'refuse_older');
  assert.strictEqual(UC.compareWithExisting({ ...stored, unemployment_frequency: 'rolling_3_month' }, mkUnempDoc(ab, '2026-11'), shape).decision, 'refuse_mismatch');
  assert.strictEqual(UC.compareWithExisting({ unemployment_frequency: 'monthly' }, mkUnempDoc(ab, '2026-11'), shape).decision, 'refuse_no_baseline');
});

test('scheduled unemployment: only unemployment_* fields are written; verification metadata and other datasets are preserved', () => {
  const picked = UC.unemploymentFieldsOnly(mkUnempDoc(entryOf('CA-AB'), '2026-10'));
  for (const k of ['cv_data_id', 'verification_status', 'licence_note', 'reporting_period', 'data_status']) assert.ok(!(k in picked), `${k} must not be written`);
  assert.ok(Object.keys(picked).every((k) => k === 'jurisdiction_id' || k.startsWith('unemployment_')));
  const dr = UC.buildDataRefresh({ decision: 'write_newer', previous: { label: 'Oct 2026' }, latestPeriod: 'Nov 2026', shape: UC.SHAPES.territorial, refreshedAt: '2026-12-05T15:00:00.000Z', env: SCHED_ENV });
  assert.deepStrictEqual([dr.mode, dr.workflow_run_id, dr.workflow_run_url, dr.previous_latest_period, dr.measure], ['scheduled', '4242', 'https://github.com/owner/repo/actions/runs/4242', 'Oct 2026', 'three-month moving average (seasonally adjusted)']);
  assert.ok(!/secret|token|key|password/i.test(JSON.stringify(dr)), 'provenance carries no credentials');
  assert.strictEqual(UC.buildDataRefresh({ decision: 'x', shape: UC.SHAPES.provincial, refreshedAt: 't', env: {} }).mode, 'script');
});

test('scheduled unemployment: newer data for all 13 is merge-written once each, after the project guard, with metadata preserved and a report in the report directory', async () => {
  const db = schedDb(baselineStore());
  const order = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-unemp-run-'));
  const report = await quiet(BATCH.runScheduledUpdate)(null, { reportDir: dir, getDb: () => db, verifyProject: async () => { order.push(db.ops.length); return 'civic-voice-5ea94'; }, loadModule: fakeLoader(docsFor('2026-11')), now: NOW_SCHED, env: SCHED_ENV });
  process.exitCode = 0;
  assert.deepStrictEqual(order, [0], 'project guard ran before the first read');
  assert.deepStrictEqual(report.summary, { total_attempted: 13, written: 13, would_write: 0, skipped_unchanged: 0, failed: 0, warnings_total: 0 });
  assert.strictEqual(db.ops.filter((o) => o[0] === 'set').length, 13);
  assert.ok(db.ops.filter((o) => o[0] === 'set').every((o) => o[2] && o[2].merge === true && o[1].startsWith(`${ECON}/CA-`)));
  for (const e of ALL13) {
    const s = db.store[`${ECON}/${e.id}`];
    const shape = UC.shapeFor(e);
    assert.strictEqual(s.unemployment_latest_period, 'Nov 2026', e.id);
    assert.strictEqual(s[shape.seriesField].length, 24);
    assert.strictEqual(s.verification_status, 'CV-REC-ORIGINAL', `${e.id} keeps the verified record reference`);
    assert.strictEqual(s.licence_note, 'ORIGINAL LICENCE');
    assert.strictEqual(s.reporting_period, 'ORIGINAL RP');
    assert.ok(s.cv_data_id === `ORIG-${e.code}` || e.id === 'CA-ON');
    assert.strictEqual(s.data_refresh.mode, 'scheduled');
    assert.strictEqual(s.data_refresh.previous_latest_period, 'Oct 2026');
    assert.strictEqual(s.data_refresh.workflow_run_id, '4242');
    assert.ok(s.fetched_at && s.data_refresh.refreshed_at === NOW_SCHED.toISOString());
    assert.ok(!(shape.otherSeriesField in s), `${e.id} has no series of the other shape`);
  }
  const on = db.store[`${ECON}/CA-ON`];
  assert.strictEqual(on.cv_data_id, 'CV-DATA-013', 'Ontario budget dataset id untouched');
  assert.deepStrictEqual(on.budget_distribution, [{ a: 1 }]);
  assert.strictEqual(on.crime_rate, 4.2);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['unemployment-run-report.json', 'unemployment-run-summary.md']);
  const md = fs.readFileSync(path.join(dir, 'unemployment-run-summary.md'), 'utf8');
  assert.match(md, /Written \*\*13\*\*/);
  assert.match(md, /\| CA-NT \| territorial \|/);
  assert.match(md, /\| CA-AB \| provincial \|/);
});

test('scheduled unemployment: unchanged data is skipped (no write at all), and a check run writes nothing', quiet(async () => {
  const db = schedDb(baselineStore());
  const same = await schedRun(db, docsFor('2026-10'));
  assert.deepStrictEqual([same.report.summary.skipped_unchanged, same.report.summary.written, same.report.summary.failed], [13, 0, 0]);
  assert.ok(!db.ops.some((o) => o[0] === 'set'), 'nothing written when nothing changed');
  const db2 = schedDb(baselineStore());
  const check = await schedRun(db2, docsFor('2026-11'), { dryRun: true });
  assert.strictEqual(check.report.run_type, 'SCHEDULED_CHECK');
  assert.deepStrictEqual([check.report.summary.would_write, check.report.summary.written], [13, 0]);
  assert.ok(!db2.ops.some((o) => o[0] === 'set'), 'a check run never writes');
  assert.ok(fs.existsSync(path.join(check.dir, 'unemployment-run-report.json')), 'a check run still produces the report');
}));

test('scheduled unemployment: a revision of an unchanged last month is written and labelled', quiet(async () => {
  const db = schedDb(baselineStore());
  const revisedAb = mkUnempDoc(entryOf('CA-AB'), '2026-10', (i) => (i === 7 ? 6.6 : 5 + (i % 5) / 10));
  const { report } = await schedRun(db, docsFor('2026-10', { 'CA-AB': revisedAb }), { only: new Set(['CA-AB']) });
  assert.strictEqual(report.datasets[0].decision, 'write_revised');
  assert.strictEqual(report.datasets[0].status, 'WRITTEN');
  assert.strictEqual(db.store[`${ECON}/CA-AB`].data_refresh.decision, 'write_revised');
}));

test('scheduled unemployment: a failure keeps the last good document, is reported, fails the run, and does not block the other jurisdictions', quiet(async () => {
  const db = schedDb(baselineStore());
  const before = JSON.stringify(db.store[`${ECON}/CA-QC`]);
  const bad = mkUnempDoc(entryOf('CA-QC'), '2026-11'); bad.unemployment_series_monthly.pop(); // 23 points
  const loadMap = docsFor('2026-11', { 'CA-QC': bad, 'CA-SK': new Error('StatCan timeout'), 'CA-MB': mkUnempDoc(entryOf('CA-MB'), '2026-09') });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-unemp-run-'));
  const report = await BATCH.runScheduledUpdate(null, { reportDir: dir, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', loadModule: fakeLoader(loadMap), now: NOW_SCHED, env: SCHED_ENV });
  const exit = process.exitCode;
  process.exitCode = 0;
  assert.strictEqual(exit, 1, 'the run fails so the workflow goes red');
  const by = Object.fromEntries(report.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.match(by['CA-QC'].error, /validation failed.*23 points/);
  assert.match(by['CA-SK'].error, /StatCan timeout/);
  assert.match(by['CA-MB'].error, /older than the stored/);
  assert.strictEqual(report.summary.failed, 3);
  assert.strictEqual(report.summary.written, 10, 'the other jurisdictions were still refreshed');
  assert.strictEqual(JSON.stringify(db.store[`${ECON}/CA-QC`]), before, 'the last good document is untouched');
  assert.ok(!db.ops.some((o) => o[0] === 'set' && /CA-(QC|SK|MB)$/.test(o[1])));
}));

test('scheduled unemployment: refuses a missing document, an unrelated record and a wrong Firebase project before any read', quiet(async () => {
  const store = baselineStore();
  delete store[`${ECON}/CA-PE`];
  store[`${ECON}/CA-NL`] = { ...store[`${ECON}/CA-NL`], jurisdiction_id: 'CA-ON' };
  const db = schedDb(store);
  const { report } = await schedRun(db, docsFor('2026-11'), { only: new Set(['CA-PE', 'CA-NL', 'CA-AB']) });
  const by = Object.fromEntries(report.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.match(by['CA-PE'].error, /does not exist; the first write for a jurisdiction is a manual/);
  assert.match(by['CA-NL'].error, /unrelated record/);
  assert.strictEqual(by['CA-AB'].status, 'WRITTEN');
  assert.ok(!db.store[`${ECON}/CA-PE`], 'no document was created');
  const db2 = schedDb(baselineStore());
  await assert.rejects(() => BATCH.runScheduledUpdate(null, { reportDir: tmpReports(), getDb: () => db2, verifyProject: async () => { throw new Error('wrong project'); }, loadModule: fakeLoader(docsFor('2026-11')), now: NOW_SCHED, env: SCHED_ENV }), /wrong project/);
  assert.strictEqual(db2.ops.length, 0);
  await assert.rejects(() => BATCH.runScheduledUpdate(null, { reportDir: tmpReports(), getDb: () => null, verifyProject: async () => 'x', loadModule: fakeLoader(docsFor('2026-11')), now: NOW_SCHED, env: SCHED_ENV }), /credentials not found/);
}));

test('scheduled unemployment (static): the workflow keeps credentials in secrets, reports as artifacts, schedules after the LFS release and can be dispatched', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'unemployment-update.yml'), 'utf8');
  const code = wf.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(code, /schedule:\s*\n\s*- cron: '0 15 5-14 \* \*'/);
  assert.match(code, /workflow_dispatch:/);
  assert.match(code, /github\.ref == 'refs\/heads\/main'/);
  assert.match(code, /vars\.UNEMPLOYMENT_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(code, /secrets\.FIREBASE_SERVICE_ACCOUNT_JSON/);
  assert.ok(!/private_key|BEGIN PRIVATE KEY/.test(wf), 'no key material in the workflow');
  assert.ok(!/echo[^\n]*\$\{?FIREBASE_SERVICE_ACCOUNT_JSON|cat[^\n]*firebase-sa/.test(code), 'the secret is never echoed');
  assert.match(code, /actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(code, /if: always\(\)/);
  assert.match(code, /--report-dir=/);
  // GitHub rejects the whole workflow file ("Invalid workflow file") if a job-level expression uses a context that is only
  // available to steps. The runner, steps and env contexts are NOT available before `steps:` (found in PR #12 review).
  const beforeSteps = code.slice(0, code.indexOf('    steps:'));
  assert.ok(beforeSteps.length > 200, 'the job header was found');
  assert.ok(!/\$\{\{[^}]*\b(runner|steps|env)\./.test(beforeSteps), 'job-level expressions must not use the runner, steps or env contexts');
  assert.ok(/echo "REPORT_DIR=\$RUNNER_TEMP\/unemployment-run" >> "\$GITHUB_ENV"/.test(code), 'the report directory is set in a step');
  assert.match(code, /permissions:\s*\n\s*contents: read/);
  assert.ok(!/git (commit|push)|contents: write/.test(code), 'scheduled runs never commit reports');
  for (const m of code.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `action pinned to a full SHA: ${m[1]}`);
});

// ─── Scheduled grants refresh (engine/canada-grants-scheduled-update.cjs, engine/lib/grants-update-checks.cjs, --scheduled)

const GU = require('./lib/grants-update-checks.cjs');
const GSCHED = require('./canada-grants-scheduled-update.cjs');
const GRANTS = 'subnational_grants';
const NOW_G = new Date('2026-12-10T14:00:00.000Z');
const ENV_G = { GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ID: '777', GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'owner/repo', GITHUB_SERVER_URL: 'https://github.com' };

/** A valid builder document for CA-NS (named recipients) or CA-QC (program level). */
function mkGrantsDoc(id, { fy = '2025-2026', n = id === 'CA-NS' ? 100 : 70, scale = 1, mutate } = {}) {
  const ns = id === 'CA-NS';
  const recs = [];
  for (let i = 0; i < n; i += 1) {
    const amt = Math.round((n - i) * (ns ? 10000 : 1e8) * scale);
    recs.push({ recipientName: ns ? `Recipient ${i}` : `Programme ${i}`, typeLabel: ns ? 'Funding' : 'Program', typeColor: 'bg-green-100 text-green-700', purpose: ns ? 'Interim Farm Winery' : 'Largest beneficiary category: Personnes (98%)', dept: ns ? 'Agriculture' : 'Santé et Services sociaux', fmtAmount: `$${amt}`, rawAmount: amt, date: fy });
  }
  const sum = recs.reduce((s, r) => s + r.rawAmount, 0);
  const common = {
    jurisdiction_id: id, fiscal_year: fy, records: recs, records_stored: n, total_raw_top100: sum, fmt_total_top100: `$${sum}`,
    reporting_period: ns ? `Nova Scotia Department of Agriculture — Agriculture Funding Programs, fiscal year ${fy}` : `Québec Public Accounts, Volume 2 — transfer expenses, fiscal year ${fy} (actual results), by program`,
    source_url: ns ? 'https://data.novascotia.ca/Business-and-Industry/Agriculture-Funding-Programs-Details/jv92-pedy' : 'https://www.donneesquebec.ca/recherche/dataset/comptes-publics-du-gouvernement-volume-2',
    resource_url: ns ? 'https://data.novascotia.ca/resource/jv92-pedy.csv' : 'https://www.donneesquebec.ca/recherche/dataset/x/resource/y/download/z.csv',
    licence: ns ? 'Nova Scotia Open Government Licence' : 'Attribution (CC-BY 4.0)', licence_note: 'Licence note', data_source: 'Official source',
    detected_columns: { a: 'b' }, note: 'note',
  };
  const doc = ns
    ? { ...common, modal_label: 'Agriculture Funding', ui_modal_title: 'Agriculture Funding', ui_recipient_column: 'Recipient', ui_data_level: 'named_recipients', ui_scope_note: 'Nova Scotia Department of Agriculture funding programs only. This is not a list of all provincial grants.', total_in_source: 593, rows_in_fiscal_year: 597, blank_recipient_rows_excluded: 0, non_positive_rows_excluded: 0, total_raw_fiscal_year: Math.round(sum * 1.4), fmt_total_fiscal_year: '$x' }
    : { ...common, modal_label: 'Government Transfer Spending by Program', ui_modal_title: 'Government Transfer Spending by Program', ui_tile_label: 'Transfer Spending', ui_recipient_column: 'Program', ui_data_level: 'program_category', ui_scope_note: 'Program-level spending from the Québec Public Accounts (Volume 2). It shows programs and categories of beneficiaries, not named recipients.', total_in_source: n, total_raw_actual_transfers: sum - 500000, total_raw_budget_transfers: Math.round(sum * 1.01), actual_result_rows: 809, budget_rows: 73 };
  if (mutate) mutate(doc);
  return doc;
}
const gRule = (id) => GU.RULES[id];
const gErrs = (id, mutate, opts = {}) => GU.validateGrantsDoc(gRule(id), mkGrantsDoc(id, { ...opts, mutate }), { now: NOW_G }).errors.join(' | ');
const baselineStoreGrants = () => ({
  [`${GRANTS}/CA-NS`]: { ...mkGrantsDoc('CA-NS'), verification_status: 'CV-REC-ORIGINAL-NS', cv_data_id: 'CV-DATA-NS-003', fetched_at: '2026-11-29T22:46:29.017Z' },
  [`${GRANTS}/CA-QC`]: { ...mkGrantsDoc('CA-QC'), verification_status: 'CV-REC-ORIGINAL-QC', cv_data_id: 'CV-DATA-QC-003', fetched_at: '2026-11-29T22:46:34.963Z' },
});
const gTargets = (docs) => [
  { ...NSW.TARGET, build: async () => { const v = docs['CA-NS']; if (v instanceof Error) throw v; return typeof v === 'function' ? v() : v; } },
  { ...QCW.TARGET, build: async () => { const v = docs['CA-QC']; if (v instanceof Error) throw v; return typeof v === 'function' ? v() : v; } },
];
async function gRun(db, docs, { dryRun = false, targets = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-run-'));
  const report = await quiet(GW.runGrantsScheduled)(targets || gTargets(docs), { dryRun, reportDir: dir, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', now: NOW_G, env: ENV_G });
  const exit = process.exitCode || 0;
  process.exitCode = 0;
  return { report, dir, exit };
}

test('scheduled grants: the two datasets keep their own labels, data levels and wording (rules)', () => {
  assert.deepStrictEqual(Object.keys(GU.RULES), ['CA-NS', 'CA-QC', 'CA-AB', 'CA-BC', 'CA-NB']);
  const ns = GU.RULES['CA-NS']; const qc = GU.RULES['CA-QC'];
  assert.deepStrictEqual([ns.label, ns.level, ns.recipientColumn, ns.tileLabel, ns.typeLabel, ns.dept], ['Agriculture Funding', 'named_recipients', 'Recipient', null, 'Funding', 'Agriculture']);
  assert.deepStrictEqual([qc.label, qc.level, qc.recipientColumn, qc.tileLabel, qc.typeLabel], ['Government Transfer Spending by Program', 'program_category', 'Program', 'Transfer Spending', 'Program']);
  assert.deepStrictEqual([NSW.TARGET.label, QCW.TARGET.label, NSW.TARGET.level, QCW.TARGET.level], [ns.label, qc.label, ns.level, qc.level], 'the scripts and the rules agree');
  assert.deepStrictEqual([GU.fyStart('2025-2026'), GU.fyStart('2025-2027'), GU.fyStart('2025'), GU.fyStart(null)], [2025, null, null, null]);
  assert.deepStrictEqual(GSCHED.TARGETS.map((t) => t.jurisdictionId), ['CA-NS', 'CA-QC']);
});

test('scheduled grants: good documents validate; wrong label, level, tile, host, licence and wording are refused', () => {
  for (const id of ['CA-NS', 'CA-QC']) assert.strictEqual(gErrs(id, null), '', id);
  assert.match(gErrs('CA-NS', (d) => { d.modal_label = 'Grants'; }), /label is "Grants"/);
  assert.match(gErrs('CA-NS', (d) => { d.ui_data_level = 'program_category'; }), /ui_data_level/);
  assert.match(gErrs('CA-NS', (d) => { d.ui_tile_label = 'Transfer Spending'; }), /ui_tile_label/);
  assert.match(gErrs('CA-QC', (d) => { delete d.ui_tile_label; }), /ui_tile_label/);
  assert.match(gErrs('CA-QC', (d) => { d.ui_data_level = 'named_recipients'; }), /ui_data_level/);
  assert.match(gErrs('CA-QC', (d) => { d.ui_scope_note = 'Government grants to recipients.'; }), /not named recipients/);
  assert.match(gErrs('CA-NS', (d) => { d.ui_scope_note = 'All provincial grants.'; }), /Department of Agriculture funding programs only/);
  assert.match(gErrs('CA-NS', (d) => { d.source_url = 'https://evil.example.com/x'; }), /source_url.*expected official host/);
  assert.match(gErrs('CA-QC', (d) => { d.resource_url = 'http://www.donneesquebec.ca/x.csv'; }), /resource_url/);
  assert.match(gErrs('CA-QC', (d) => { d.licence = 'Proprietary'; }), /licence/);
  assert.match(gErrs('CA-NS', (d) => { d.jurisdiction_id = 'CA-QC'; }), /declares jurisdiction/);
});

test('scheduled grants: fiscal year, record count, amounts, order, duplicates and totals are validated', () => {
  assert.match(gErrs('CA-NS', (d) => { d.fiscal_year = '2025'; }), /fiscal_year "2025"/);
  assert.match(gErrs('CA-NS', null, { fy: '2031-2032' }), /in the future/);
  assert.match(gErrs('CA-NS', (d) => { d.reporting_period = 'no year here'; }), /reporting_period does not state the fiscal year/);
  assert.match(gErrs('CA-NS', null, { n: 20 }), /20 records, expected 50 to 100/);
  assert.match(gErrs('CA-QC', null, { n: 10 }), /10 records, expected 40 to 100/);
  assert.match(gErrs('CA-NS', (d) => { d.total_in_source = 120; }), /total_in_source 120/);
  assert.match(gErrs('CA-NS', (d) => { d.records[5].rawAmount = -3; }), /not a positive number/);
  assert.match(gErrs('CA-NS', (d) => { d.records[5].rawAmount = null; }), /not a positive number/);
  assert.match(gErrs('CA-NS', (d) => { d.records.reverse(); }), /not sorted/);
  assert.match(gErrs('CA-NS', (d) => { d.records[3].recipientName = d.records[2].recipientName; }), /duplicate entry/);
  assert.match(gErrs('CA-NS', (d) => { d.records[3].dept = 'Finance'; }), /department/);
  assert.match(gErrs('CA-NS', (d) => { d.records[3].date = '2024-2025'; }), /not the fiscal year/);
  assert.match(gErrs('CA-QC', (d) => { d.records[3].typeLabel = 'Grant'; }), /type is not "Program"/);
  assert.match(gErrs('CA-QC', (d) => { d.records[3].purpose = 'Grant to Jane Doe'; }), /purpose is not in the expected form/);
  assert.match(gErrs('CA-NS', (d) => { d.total_raw_top100 += 5000; }), /does not match the records/);
  assert.match(gErrs('CA-NS', (d) => { d.total_raw_fiscal_year = 5; }), /outside the plausible range/);
  assert.match(gErrs('CA-QC', (d) => { d.total_raw_actual_transfers = 4e9; }), /outside the plausible range/);
  assert.match(gErrs('CA-NS', (d) => { d.blank_recipient_rows_excluded = 100; }), /unusable/);
  assert.match(gErrs('CA-QC', (d) => { d.total_raw_budget_transfers = Math.round(d.total_raw_actual_transfers * 1.3); }), /differ by .*% \(limit 15%\)/);
  assert.match(gErrs('CA-QC', (d) => { delete d.total_raw_budget_transfers; }), /budget total is missing/);
  assert.match(gErrs('CA-QC', (d) => { d.actual_result_rows = 0; }), /no actual-results rows/);
  const warn = GU.validateGrantsDoc(gRule('CA-QC'), mkGrantsDoc('CA-QC', { mutate: (d) => { d.total_raw_budget_transfers = Math.round(d.total_raw_actual_transfers * 1.08); } }), { now: NOW_G });
  assert.deepStrictEqual(warn.errors, []);
  assert.ok(warn.warnings.some((w) => /differ by/.test(w)), 'a 5-15% gap is a warning, not a block');
});

test('scheduled grants: comparison decides newer fiscal year / revised / unchanged and refuses suspicious, incomplete, older and mismatched data', () => {
  for (const id of ['CA-NS', 'CA-QC']) {
    const rule = gRule(id); const stored = mkGrantsDoc(id);
    const cmp = (doc, existing = stored) => GU.compareGrantsWithExisting(rule, existing, doc);
    assert.strictEqual(cmp(mkGrantsDoc(id)).decision, 'skip_unchanged', id);
    assert.strictEqual(cmp(mkGrantsDoc(id, { fy: '2026-2027', scale: 1.1 })).decision, 'write_newer_fiscal_year', id);
    assert.strictEqual(cmp(mkGrantsDoc(id, { fy: '2026-2027', scale: 1.1 })).previous.fiscal_year, '2025-2026');
    assert.strictEqual(cmp(mkGrantsDoc(id, { fy: '2026-2027', scale: 0.1 })).decision, 'refuse_suspicious', `${id}: a partial new year is refused`);
    assert.strictEqual(cmp(mkGrantsDoc(id, { fy: '2026-2027', scale: 20 })).decision, 'refuse_suspicious');
    assert.strictEqual(cmp(mkGrantsDoc(id, { fy: '2024-2025' })).decision, 'refuse_older');
    assert.strictEqual(cmp(mkGrantsDoc(id), null).decision, 'refuse_no_baseline');
    assert.strictEqual(cmp(mkGrantsDoc(id), { ...stored, modal_label: 'Transfer Payments' }).decision, 'refuse_mismatch');
    assert.strictEqual(cmp(mkGrantsDoc(id), { ...stored, ui_data_level: id === 'CA-NS' ? 'program_category' : 'named_recipients' }).decision, 'refuse_mismatch');
    assert.strictEqual(cmp(mkGrantsDoc(id), { ...stored, fiscal_year: undefined }).decision, 'refuse_no_baseline');
    assert.strictEqual(cmp(mkGrantsDoc(id, { scale: 1 + (id === 'CA-NS' ? 1.2 : 0.3) })).decision, 'refuse_suspicious', `${id}: a huge same-year change is refused`);
    const inc = cmp(mkGrantsDoc(id, { mutate: (d) => { d.total_in_source = Math.floor(stored.total_in_source * 0.4); if (d.total_in_source < d.records.length) d.total_in_source = d.records.length; } }), { ...stored, total_in_source: stored.total_in_source * 3 });
    assert.strictEqual(inc.decision, 'refuse_incomplete', id);
  }
  const rev = GU.compareGrantsWithExisting(gRule('CA-NS'), mkGrantsDoc('CA-NS'), mkGrantsDoc('CA-NS', { mutate: (d) => { d.records[10].rawAmount += 100; d.records[10].fmtAmount = '$x'; d.total_raw_top100 += 100; } }));
  assert.deepStrictEqual([rev.decision, rev.changedFields], ['write_revised', ['records', 'total_raw_top100']]);
});

test('scheduled grants: a refresh stores the data fields and a data_refresh block, never the verification metadata', () => {
  const doc = mkGrantsDoc('CA-NS');
  doc.verification_status = 'X'; doc.cv_data_id = 'Y';
  const kept = GU.grantsFieldsToStore(doc);
  assert.ok(!('verification_status' in kept) && !('cv_data_id' in kept));
  assert.strictEqual(kept.records.length, 100);
  const dr = GU.buildGrantsDataRefresh({ decision: 'write_newer_fiscal_year', previous: { fiscal_year: '2025-2026' }, doc: mkGrantsDoc('CA-NS', { fy: '2026-2027' }), changedFields: [], refreshedAt: '2026-12-10T14:00:00.000Z', env: ENV_G });
  assert.deepStrictEqual([dr.mode, dr.fiscal_year, dr.previous_fiscal_year, dr.workflow_run_id, dr.workflow_run_url, dr.records_stored, dr.total_in_source], ['scheduled', '2026-2027', '2025-2026', '777', 'https://github.com/owner/repo/actions/runs/777', 100, 593]);
  assert.ok(!/secret|token|key|password/i.test(JSON.stringify(dr)));
  assert.strictEqual(GU.buildGrantsDataRefresh({ decision: 'x', doc: mkGrantsDoc('CA-QC'), refreshedAt: 't', env: {} }).mode, 'script');
  assert.strictEqual(GU.buildGrantsDataRefresh({ decision: 'write_revised', doc: mkGrantsDoc('CA-QC'), changedFields: ['records'], refreshedAt: 't', env: {} }).changed_fields[0], 'records');
});

test('scheduled grants: arguments (the entry script needs --report-dir; --scheduled needs it too; --report-dir only with --scheduled)', async () => {
  const a = GSCHED.parseArgs(['--report-dir=out', '--dry-run', '--only=ca-qc']);
  assert.deepStrictEqual([a.dryRun, a.reportDir, [...a.only]], [true, 'out', ['CA-QC']]);
  assert.throws(() => GSCHED.parseArgs([]), /--report-dir/);
  assert.throws(() => GSCHED.parseArgs(['--report-dir=out', '--only=CA-ON']), /unknown dataset/);
  assert.throws(() => GSCHED.parseArgs(['--report-dir=out', '--force']), /Nothing was run/);
  let connected = false;
  await assert.rejects(() => GW.runGrantsWrite(NSW.TARGET, ['--scheduled'], { getDb: () => { connected = true; return null; } }), /requires --report-dir/);
  await assert.rejects(() => GW.runGrantsWrite(NSW.TARGET, ['--report-dir=out'], { getDb: () => { connected = true; return null; } }), /only supported with --scheduled/);
  assert.strictEqual(connected, false);
});

test('scheduled grants: a new fiscal year for both datasets is merge-written once each, with verification metadata preserved and reports in the report directory', async () => {
  const db = schedDb(baselineStoreGrants());
  const order = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-run-'));
  const docs = { 'CA-NS': mkGrantsDoc('CA-NS', { fy: '2026-2027', scale: 1.2 }), 'CA-QC': mkGrantsDoc('CA-QC', { fy: '2026-2027', scale: 1.04 }) };
  const report = await quiet(GW.runGrantsScheduled)(gTargets(docs), { reportDir: dir, getDb: () => db, verifyProject: async () => { order.push(db.ops.length); return 'civic-voice-5ea94'; }, now: NOW_G, env: ENV_G });
  process.exitCode = 0;
  assert.deepStrictEqual(order, [0], 'the project guard ran before the first read');
  assert.deepStrictEqual(report.summary, { total_attempted: 2, written: 2, would_write: 0, skipped_unchanged: 0, failed: 0, warnings_total: report.summary.warnings_total });
  assert.deepStrictEqual(db.ops.filter((o) => o[0] === 'set').map((o) => o[1]).sort(), [`${GRANTS}/CA-NS`, `${GRANTS}/CA-QC`]);
  assert.ok(db.ops.every((o) => o[1].startsWith(`${GRANTS}/CA-`)), 'only the two grants documents were touched');
  assert.ok(db.ops.filter((o) => o[0] === 'set').every((o) => o[2] && o[2].merge === true));
  const ns = db.store[`${GRANTS}/CA-NS`]; const qc = db.store[`${GRANTS}/CA-QC`];
  assert.strictEqual(ns.fiscal_year, '2026-2027');
  assert.strictEqual(ns.verification_status, 'CV-REC-ORIGINAL-NS');
  assert.strictEqual(ns.cv_data_id, 'CV-DATA-NS-003');
  assert.strictEqual(qc.verification_status, 'CV-REC-ORIGINAL-QC');
  assert.deepStrictEqual([ns.modal_label, ns.ui_data_level, ns.ui_recipient_column, qc.modal_label, qc.ui_tile_label, qc.ui_data_level, qc.ui_recipient_column], ['Agriculture Funding', 'named_recipients', 'Recipient', 'Government Transfer Spending by Program', 'Transfer Spending', 'program_category', 'Program']);
  assert.ok(qc.records.every((r) => r.typeLabel === 'Program') && ns.records.every((r) => r.typeLabel === 'Funding'));
  for (const d of [ns, qc]) {
    assert.deepStrictEqual([d.data_refresh.mode, d.data_refresh.decision, d.data_refresh.previous_fiscal_year, d.data_refresh.fiscal_year, d.data_refresh.workflow_run_id], ['scheduled', 'write_newer_fiscal_year', '2025-2026', '2026-2027', '777']);
    assert.strictEqual(d.data_refresh.refreshed_at, NOW_G.toISOString());
    assert.ok(d.fetched_at !== '2026-11-29T22:46:29.017Z' && d.fetched_at !== '2026-11-29T22:46:34.963Z');
  }
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['grants-run-report.json', 'grants-run-summary.md']);
  const md = fs.readFileSync(path.join(dir, 'grants-run-summary.md'), 'utf8');
  assert.match(md, /Written \*\*2\*\*/);
  assert.match(md, /\| CA-NS Agriculture Funding \| named_recipients \|/);
  assert.match(md, /\| CA-QC Government Transfer Spending by Program \| program_category \|/);
});

test('scheduled grants: unchanged data is skipped, a check run writes nothing, a same-year revision is written and labelled', quiet(async () => {
  const same = schedDb(baselineStoreGrants());
  const r1 = await gRun(same, { 'CA-NS': mkGrantsDoc('CA-NS'), 'CA-QC': mkGrantsDoc('CA-QC') });
  assert.deepStrictEqual([r1.report.summary.skipped_unchanged, r1.report.summary.written, r1.report.summary.failed, r1.exit], [2, 0, 0, 0]);
  assert.ok(!same.ops.some((o) => o[0] === 'set'), 'nothing written when nothing changed');
  const chk = schedDb(baselineStoreGrants());
  const r2 = await gRun(chk, { 'CA-NS': mkGrantsDoc('CA-NS', { fy: '2026-2027' }), 'CA-QC': mkGrantsDoc('CA-QC', { fy: '2026-2027' }) }, { dryRun: true });
  assert.deepStrictEqual([r2.report.run_type, r2.report.summary.would_write, r2.report.summary.written], ['SCHEDULED_CHECK', 2, 0]);
  assert.ok(!chk.ops.some((o) => o[0] === 'set'), 'a check run never writes');
  assert.ok(fs.existsSync(path.join(r2.dir, 'grants-run-report.json')));
  const rev = schedDb(baselineStoreGrants());
  const r3 = await gRun(rev, { 'CA-NS': mkGrantsDoc('CA-NS', { mutate: (d) => { d.records[10].rawAmount += 100; d.total_raw_top100 += 100; } }), 'CA-QC': mkGrantsDoc('CA-QC') });
  const ns = r3.report.datasets.find((d) => d.jurisdiction_id === 'CA-NS');
  assert.deepStrictEqual([ns.status, ns.decision, ns.changed_fields], ['WRITTEN', 'write_revised', ['records', 'total_raw_top100']]);
  assert.deepStrictEqual(rev.store[`${GRANTS}/CA-NS`].data_refresh.changed_fields, ['records', 'total_raw_top100']);
  assert.strictEqual(r3.report.datasets.find((d) => d.jurisdiction_id === 'CA-QC').status, 'SKIPPED');
}));

test('scheduled grants: suspicious, incomplete, invalid or failed sources are refused, the last good snapshot stays, the run fails and the other dataset still runs', quiet(async () => {
  const db = schedDb(baselineStoreGrants());
  const beforeNs = JSON.stringify(db.store[`${GRANTS}/CA-NS`]);
  const bad = await gRun(db, { 'CA-NS': mkGrantsDoc('CA-NS', { fy: '2026-2027', scale: 0.05 }), 'CA-QC': mkGrantsDoc('CA-QC', { fy: '2026-2027', scale: 1.02 }) });
  const by = Object.fromEntries(bad.report.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.strictEqual(bad.exit, 1, 'the run fails so the workflow goes red');
  assert.strictEqual(by['CA-NS'].status, 'FAILED');
  assert.match(by['CA-NS'].error, /looks incomplete or wrong/);
  assert.strictEqual(by['CA-QC'].status, 'WRITTEN', 'the other dataset was still refreshed');
  assert.strictEqual(JSON.stringify(db.store[`${GRANTS}/CA-NS`]), beforeNs, 'the last good snapshot is untouched');
  for (const [name, docs, re] of [
    ['source error', { 'CA-NS': new Error('source timeout'), 'CA-QC': mkGrantsDoc('CA-QC') }, /source timeout/],
    ['validation', { 'CA-NS': mkGrantsDoc('CA-NS', { mutate: (d) => { d.records[0].rawAmount = -1; } }), 'CA-QC': mkGrantsDoc('CA-QC') }, /validation failed/],
    ['wrong label', { 'CA-NS': mkGrantsDoc('CA-NS', { mutate: (d) => { d.modal_label = 'Grants'; } }), 'CA-QC': mkGrantsDoc('CA-QC') }, /approved label/],
    ['older year', { 'CA-NS': mkGrantsDoc('CA-NS', { fy: '2024-2025' }), 'CA-QC': mkGrantsDoc('CA-QC') }, /older than the stored/],
    ['contact detail', { 'CA-NS': mkGrantsDoc('CA-NS', { mutate: (d) => { d.records[2].recipientName = 'Jane jane@example.com'; } }), 'CA-QC': mkGrantsDoc('CA-QC') }, /email address/],
  ]) {
    const dbx = schedDb(baselineStoreGrants());
    const r = await gRun(dbx, docs);
    assert.strictEqual(r.exit, 1, name);
    assert.match(r.report.datasets[0].error, re, name);
    assert.ok(!dbx.ops.some((o) => o[0] === 'set' && o[1].endsWith('CA-NS')), `${name}: CA-NS untouched`);
  }
}));

test('scheduled grants: a missing document, an unrelated record, a wrong Firebase project and missing credentials are all refused', quiet(async () => {
  const store = baselineStoreGrants();
  delete store[`${GRANTS}/CA-QC`];
  store[`${GRANTS}/CA-NS`] = { ...store[`${GRANTS}/CA-NS`], jurisdiction_id: 'CA-ON' };
  const db = schedDb(store);
  const r = await gRun(db, { 'CA-NS': mkGrantsDoc('CA-NS', { fy: '2026-2027' }), 'CA-QC': mkGrantsDoc('CA-QC', { fy: '2026-2027' }) });
  const by = Object.fromEntries(r.report.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.match(by['CA-NS'].error, /unrelated record/);
  assert.match(by['CA-QC'].error, /does not exist; the first write for a dataset is a manual/);
  assert.ok(!db.ops.some((o) => o[0] === 'set') && !db.store[`${GRANTS}/CA-QC`], 'nothing written and no document created');
  const db2 = schedDb(baselineStoreGrants());
  await assert.rejects(() => GW.runGrantsScheduled(gTargets({}), { reportDir: tmpReports(), getDb: () => db2, verifyProject: async () => { throw new Error('wrong project'); }, now: NOW_G, env: ENV_G }), /wrong project/);
  assert.strictEqual(db2.ops.length, 0);
  await assert.rejects(() => GW.runGrantsScheduled(gTargets({}), { reportDir: tmpReports(), getDb: () => null, verifyProject: async () => 'x', now: NOW_G, env: ENV_G }), /credentials not found/);
  process.exitCode = 0;
}));

test('scheduled grants: manual writes keep their behaviour (new verification metadata) and the scripts still accept the scheduled flags', quiet(async () => {
  const db = recordingDb(); db.terminate = async () => {};
  const dir = tmpReports();
  const r = await GW.runGrantsWrite(grantsTarget(async () => nsDoc()), [], { getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', now: fixedNow, reportsDir: dir });
  assert.strictEqual(r.status, 'WRITTEN');
  assert.strictEqual(db.store['subnational_grants/CA-NS'].verification_status, 'CV-REC-001-2026-11-29-CV-DATA-NS-003');
  const db2 = schedDb(baselineStoreGrants());
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-run-'));
  const sched = await GW.runGrantsWrite({ ...NSW.TARGET, build: async () => mkGrantsDoc('CA-NS') }, ['--scheduled', '--dry-run', `--report-dir=${dir2}`], { getDb: () => db2, verifyProject: async () => 'civic-voice-5ea94', now: NOW_G, env: ENV_G });
  assert.strictEqual(sched.summary.skipped_unchanged, 1);
  process.exitCode = 0;
}));

test('scheduled grants (static): the workflow is gated by its own variable, keeps credentials in secrets, publishes artifacts and commits nothing', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'grants-update.yml'), 'utf8');
  const code = wf.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(code, /schedule:\s*\n\s*- cron: '0 14 10,11 \* \*'/);
  assert.match(code, /workflow_dispatch:/);
  assert.match(code, /github\.ref == 'refs\/heads\/main'/);
  assert.match(code, /vars\.GRANTS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.ok(!/UNEMPLOYMENT_AUTO_UPDATE_ENABLED/.test(code), 'independent of the unemployment gate');
  assert.match(code, /environment: unemployment-updates/);
  assert.match(code, /secrets\.FIREBASE_SERVICE_ACCOUNT_JSON/);
  assert.ok(!/private_key|BEGIN PRIVATE KEY/.test(wf));
  assert.ok(!/echo[^\n]*\$\{?FIREBASE_SERVICE_ACCOUNT_JSON|cat[^\n]*firebase-sa/.test(code), 'the secret is never echoed');
  assert.match(code, /node engine\/canada-grants-scheduled-update\.cjs --report-dir=/);
  assert.match(code, /actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(code, /if: always\(\)/);
  assert.match(code, /permissions:\s*\n\s*contents: read/);
  assert.ok(!/git (commit|push)|contents: write/.test(code));
  const beforeSteps = code.slice(0, code.indexOf('    steps:'));
  assert.ok(beforeSteps.length > 200);
  assert.ok(!/\$\{\{[^}]*\b(runner|steps|env)\./.test(beforeSteps), 'job-level expressions must not use step-only contexts');
  assert.match(code, /echo "REPORT_DIR=\$RUNNER_TEMP\/grants-run" >> "\$GITHUB_ENV"/);
  assert.match(code, /grep -Eq '\^CA-\(NS\|QC\)\(,CA-\(NS\|QC\)\)\*\$'/);
  for (const m of code.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `action pinned to a full SHA: ${m[1]}`);
  // the unemployment workflow is untouched by this feature
  const un = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'unemployment-update.yml'), 'utf8');
  assert.match(un, /vars\.UNEMPLOYMENT_AUTO_UPDATE_ENABLED == 'true'/);
  assert.ok(!/GRANTS_AUTO_UPDATE_ENABLED/.test(un));
});

// ─── Additional grants automation (AB, BC, NB) and the raw-field cleanup
//     engine/canada-grants-additional-update.cjs, engine/lib/grants-additional-targets.cjs, engine/canada-grants-raw-field-cleanup.cjs

const GADD = require('./canada-grants-additional-update.cjs');
const GT = require('./lib/grants-additional-targets.cjs');
const CLEAN = require('./canada-grants-raw-field-cleanup.cjs');
const PAYEE_IDS = ['CA-AB', 'CA-BC', 'CA-NB'];

/** A valid builder document for AB, BC or NB. fyIn: the fiscal year in that dataset's own format. */
function mkPayeeDoc(id, { fyIn, n = 100, scale = 1, mutate } = {}) {
  const cfg = {
    'CA-AB': { fy: '2025 - 2026', amt: 2e7, dept: (i) => `MINISTRY ${i % 5}`, label: 'Grants', date: () => '74 payments (2025-04-01 to 2025-12-13)', source_url: 'https://open.alberta.ca/publications/grant-disclosure', resource: (fy) => `https://open.alberta.ca/dataset/faef5592-9ea0-4b60-92db-79a8a9673fe5/resource/1e95ba75-b4b1-44df-9426-988d60b6cff7/download/tbf-grants-disclosure-${fy.slice(0, 4)}-${String(Number(fy.slice(0, 4)) + 1).slice(2)}.csv`, data_source: 'Government of Alberta — Grant payments disclosure. Open Government Licence - Alberta.', licence: 'Open Government Licence - Alberta', counts: { aggregated_group_count: 67607, raw_row_count: 180048, total_rows_in_source: 180468, blank_recipient_rows_excluded: 420 } },
    'CA-BC': { fy: 'FYE 2026 - Suppliers to BC Government', amt: 1e6, dept: () => 'Government of British Columbia', label: 'Public Payments', date: () => '', source_url: 'https://catalogue.data.gov.bc.ca/dataset/crf-detailed-schedules-of-payments-other-supplier-payments', resource: (fy) => `https://catalogue.data.gov.bc.ca/dataset/f6bad1d5-d1dc-4fdd-a076-650f55cc3fbc/resource/5345a4b9-a68c-4f80-b6f6-a6d01fe4db27/download/fye${fy.slice(4, 8).slice(2)}-other-suppliers.csv`, data_source: 'Government of British Columbia — CRF Detailed Schedules of Payments - Other Supplier Payments. Open Government Licence - British Columbia.', licence: 'Open Government Licence - British Columbia', counts: { total_after_filter: 4891, total_before_aggregate_filter: 4893, aggregate_rows_excluded_count: 2 } },
    'CA-NB': { fy: '2025', amt: 1e6, dept: () => 'Government of New Brunswick', label: 'Public Payments', date: (fy) => fy, source_url: 'https://gnb.socrata.com/d/edw7-9596', resource: () => 'https://gnb.socrata.com/resource/edw7-9596.csv', data_source: (fy) => `Government of New Brunswick — ${fy} - Combined Supplier and Grant Payments / Paiements aux fournisseurs et subventions combinés. New Brunswick Open Government Licence.`, licence: 'New Brunswick Open Government Licence', counts: { total_after_filter: 6012, total_rows_in_source: 6012, blank_recipient_rows_excluded: 0 } },
  }[id];
  const fy = fyIn || cfg.fy;
  const recs = [];
  for (let i = 0; i < n; i += 1) {
    const amt = Math.round((n - i) * cfg.amt * scale);
    const r = { recipientName: `Payee ${i}`, typeLabel: 'Grant', typeColor: 'bg-green-100 text-green-700', purpose: 'Programme A', dept: cfg.dept(i), fmtAmount: `$${amt}`, rawAmount: amt, date: cfg.date(fy) };
    if (id === 'CA-AB') r.installmentCount = 3;
    recs.push(r);
  }
  const sum = recs.reduce((s, r) => s + r.rawAmount, 0);
  const doc = {
    jurisdiction_id: id, fiscal_year: fy, reporting_period: `Official period — ${fy}`, source_url: cfg.source_url, resource_url: cfg.resource(fy),
    data_source: typeof cfg.data_source === 'function' ? cfg.data_source(fy) : cfg.data_source, licence: cfg.licence, licence_note: 'Licence note', modal_label: cfg.label,
    records: recs, records_stored: n, total_raw_top100: sum, fmt_total_top100: `$${sum}`, detected_columns: { a: 'b' }, ...cfg.counts,
  };
  if (mutate) mutate(doc);
  return doc;
}
const pErrs = (id, mutate, opts = {}) => GU.validateGrantsDoc(GU.RULES[id], mkPayeeDoc(id, { ...opts, mutate }), { now: NOW_G }).errors.join(' | ');
const gaBaseline = () => Object.fromEntries(PAYEE_IDS.map((id) => [`${GRANTS}/${id}`, { ...mkPayeeDoc(id), verification_status: `CV-REC-ORIGINAL-${id}`, cv_data_id: `CV-DATA-${id.slice(3)}-003`, fetched_at: '2026-09-01T00:00:00.000Z' }]));
const payeeTargets = (docs) => PAYEE_IDS.map((id) => {
  const base = GT.TARGETS.find((t) => t.jurisdictionId === id);
  return { ...base, build: async () => { const v = docs[id]; if (v instanceof Error) throw v; return v; } };
});
const NOW_NEXT = new Date('2027-09-10T15:00:00.000Z'); // BC's FYE 2027 file exists only from Aug 2027
const NEXT_FY = { 'CA-AB': '2026 - 2027', 'CA-BC': 'FYE 2027 - Suppliers to BC Government', 'CA-NB': '2026' };

test('additional grants: AB, BC and NB each keep their own label and are pinned to their official source (rules and targets)', () => {
  assert.deepStrictEqual(PAYEE_IDS.map((id) => GU.RULES[id].label), ['Grants', 'Public Payments', 'Public Payments']);
  assert.deepStrictEqual(GT.TARGETS.map((t) => [t.jurisdictionId, t.label, t.datasetId]), [['CA-AB', 'Grants', 'CV-DATA-AB-003'], ['CA-BC', 'Public Payments', 'CV-DATA-BC-003'], ['CA-NB', 'Public Payments', 'CV-DATA-NB-003']]);
  assert.ok(GT.TARGETS.every((t) => t.level === null), 'labelled through modal_label only, like the stored documents');
  assert.deepStrictEqual(GT.TARGETS[0].extraRecordKeys, ['installmentCount']);
  assert.deepStrictEqual([GU.fyStartSpaced('2025 - 2026'), GU.fyStartSpaced('2025 - 2027'), GU.fyEndBc('FYE 2026 - Suppliers to BC Government'), GU.fyEndBc('FYE 2026'), GU.fyYear('2025'), GU.fyYear('FY2025')], [2025, null, 2026, null, 2025, null]);
  assert.deepStrictEqual(GADD.TARGETS.map((t) => t.jurisdictionId), PAYEE_IDS);
});

test('additional grants: good AB, BC and NB documents validate; label, source identity, file/fiscal-year mismatch, host and licence are refused', () => {
  for (const id of PAYEE_IDS) assert.strictEqual(pErrs(id, null), '', id);
  for (const id of PAYEE_IDS) assert.match(pErrs(id, (d) => { d.modal_label = 'Transfer Payments'; }), /label is "Transfer Payments"/, id);
  assert.match(pErrs('CA-AB', (d) => { d.source_url = 'https://open.alberta.ca/publications/other-dataset'; }), /not the Alberta Grant Payments Disclosure page/);
  assert.match(pErrs('CA-AB', (d) => { d.resource_url = d.resource_url.replace('faef5592-9ea0-4b60-92db-79a8a9673fe5', '00000000-0000-0000-0000-000000000000'); }), /not a tbf-grants-disclosure CSV/);
  assert.match(pErrs('CA-AB', (d) => { d.resource_url = d.resource_url.replace('2025-26', '2024-25'); }), /file name's fiscal year 2024-25 does not match/);
  assert.match(pErrs('CA-AB', (d) => { d.resource_url = 'https://evil.example.com/tbf-grants-disclosure-2025-26.csv'; }), /expected official host/);
  assert.match(pErrs('CA-AB', (d) => { d.fiscal_year = '2025'; }), /not in the expected form/);
  assert.match(pErrs('CA-AB', (d) => { d.licence = 'Proprietary'; }), /licence/);
  assert.match(pErrs('CA-AB', (d) => { d.data_source = 'Some other publication'; }), /Grant payments disclosure/);
  assert.match(pErrs('CA-BC', (d) => { d.source_url = 'https://catalogue.data.gov.bc.ca/dataset/another-dataset'; }), /not the BC "CRF Detailed Schedules/);
  assert.match(pErrs('CA-BC', (d) => { d.resource_url = d.resource_url.replace('f6bad1d5-d1dc-4fdd-a076-650f55cc3fbc', '11111111-1111-1111-1111-111111111111'); }), /not an fyeNN-other-suppliers CSV/);
  assert.match(pErrs('CA-BC', (d) => { d.resource_url = d.resource_url.replace('fye26', 'fye25'); }), /file name's fiscal year fye25 does not match/);
  assert.match(pErrs('CA-BC', (d) => { d.fiscal_year = 'FYE 2026'; }), /not in the expected form/);
  assert.match(pErrs('CA-BC', null, { fyIn: 'FYE 2031 - Suppliers to BC Government' }), /in the future/);
  assert.match(pErrs('CA-NB', (d) => { d.resource_url = 'https://gnb.socrata.com/resource/zzzz-9999.csv'; }), /name different datasets/);
  assert.match(pErrs('CA-NB', (d) => { d.data_source = 'Government of New Brunswick — 2024 - Combined Supplier and Grant Payments'; }), /is not the "2025 - Combined Supplier and Grant Payments" dataset/);
  assert.match(pErrs('CA-NB', (d) => { d.source_url = 'https://data.gnb.ca/d/edw7-9596'; }), /gnb\.socrata\.com dataset page/);
});

test('additional grants: record counts, amounts, order, department, totals and counts are validated; messages never quote record contents', () => {
  for (const id of PAYEE_IDS) {
    assert.match(pErrs(id, null, { n: 20 }), /20 records, expected 50 to 100/, id);
    assert.match(pErrs(id, (d) => { d.records[4].rawAmount = -5; }), /not a positive number/, id);
    assert.match(pErrs(id, (d) => { d.records.reverse(); }), /not sorted/, id);
    assert.match(pErrs(id, (d) => { d.records[3].recipientName = d.records[2].recipientName; d.records[3].dept = d.records[2].dept; }), /duplicate entry/, id);
    assert.match(pErrs(id, (d) => { d.total_raw_top100 += 9999; }), /does not match the records/, id);
    assert.match(pErrs(id, (d) => { d.total_raw_top100 = 5; }), /outside the plausible range|does not match/, id);
  }
  assert.match(pErrs('CA-AB', (d) => { d.aggregated_group_count = 500; }), /aggregated_group_count 500 is below the minimum 10000/);
  assert.match(pErrs('CA-BC', (d) => { d.total_after_filter = 20; }), /total_after_filter 20 is below the minimum 1000/);
  assert.match(pErrs('CA-NB', (d) => { d.total_after_filter = 20; }), /total_after_filter 20 is below the minimum 1000/);
  assert.match(pErrs('CA-BC', (d) => { d.records[2].dept = 'Ministry of Finance'; }), /department/);
  assert.match(pErrs('CA-NB', (d) => { d.records[2].date = '2024'; }), /not the fiscal year/);
  assert.strictEqual(pErrs('CA-AB', (d) => { d.records[2].date = 'anything'; }), '', 'Alberta dates are payment ranges, not the fiscal year');
  const sentinel = 'Zed Q. Sentinel';
  for (const id of PAYEE_IDS) {
    const msg = pErrs(id, (d) => { d.records[1].recipientName = ''; d.records[2].typeLabel = sentinel; d.records[3].purpose = ''; });
    assert.ok(!msg.includes(sentinel), `${id}: a record's contents are not quoted in the messages`);
  }
});

test('additional grants: the contact-detail guard refuses a record but never quotes it (logs and artifacts stay clean)', () => {
  for (const [field, value, re] of [['recipientName', 'Jane Doe jane.doe@example.com', /email address/], ['purpose', 'Call 403-555-0123', /phone number/], ['dept', 'T2P 1J9', /postal code/]]) {
    let err = null;
    try { GW.prepareStoredDoc(mkPayeeDoc('CA-AB', { mutate: (d) => { d.records[5][field] = value; } }), { ...GT.TARGETS[0], verificationId: null }); } catch (e) { err = e; }
    assert.ok(err && re.test(err.message), field);
    assert.ok(!err.message.includes(value) && !err.message.includes('jane.doe') && !err.message.includes('555'), `${field}: the value is not in the message`);
  }
  assert.throws(() => GW.prepareStoredDoc(mkPayeeDoc('CA-BC', { mutate: (d) => { d.records[0].installmentCount = 2; } }), { ...GT.TARGETS[1], verificationId: null }), /unapproved field/, 'installmentCount is an Alberta-only record field');
  assert.doesNotThrow(() => GW.prepareStoredDoc(mkPayeeDoc('CA-AB'), { ...GT.TARGETS[0], verificationId: null }));
  assert.throws(() => GW.prepareStoredDoc(mkPayeeDoc('CA-AB', { mutate: (d) => { d.modal_label = 'Public Payments'; } }), { ...GT.TARGETS[0], verificationId: null }), /approved label/);
});

test('additional grants: comparison decides newer / revised / unchanged and refuses suspicious, incomplete, older and mismatched data', () => {
  for (const id of PAYEE_IDS) {
    const rule = GU.RULES[id]; const stored = mkPayeeDoc(id);
    const cmp = (doc, existing = stored) => GU.compareGrantsWithExisting(rule, existing, doc);
    assert.strictEqual(cmp(mkPayeeDoc(id)).decision, 'skip_unchanged', id);
    assert.strictEqual(cmp(mkPayeeDoc(id, { fyIn: NEXT_FY[id], scale: 1.1 })).decision, 'write_newer_fiscal_year', id);
    assert.strictEqual(cmp(mkPayeeDoc(id, { fyIn: NEXT_FY[id], scale: 0.1 })).decision, 'refuse_suspicious', `${id}: a partial new year`);
    assert.strictEqual(cmp(mkPayeeDoc(id, { scale: 1.6 })).decision, 'refuse_suspicious', `${id}: a huge same-year change`);
    assert.strictEqual(cmp(mkPayeeDoc(id, { fyIn: id === 'CA-AB' ? '2024 - 2025' : id === 'CA-BC' ? 'FYE 2025 - Suppliers to BC Government' : '2024' })).decision, 'refuse_older', id);
    assert.strictEqual(cmp(mkPayeeDoc(id), null).decision, 'refuse_no_baseline', id);
    assert.strictEqual(cmp(mkPayeeDoc(id), { ...stored, modal_label: 'Agriculture Funding' }).decision, 'refuse_mismatch', id);
    const cf = rule.countField;
    assert.strictEqual(cmp(mkPayeeDoc(id, { mutate: (d) => { d[cf] = Math.floor(stored[cf] * 0.4); } })).decision, 'refuse_incomplete', id);
  }
  const rev = GU.compareGrantsWithExisting(GU.RULES['CA-NB'], mkPayeeDoc('CA-NB'), mkPayeeDoc('CA-NB', { mutate: (d) => { d.records[10].rawAmount += 100; d.total_raw_top100 += 100; } }));
  assert.deepStrictEqual([rev.decision, rev.changedFields], ['write_revised', ['records', 'total_raw_top100']]);
});

test('additional grants: bounded retry for transient failures only (at most 3 attempts), never for validation or guard errors', async () => {
  const sleeps = []; const retries = [];
  const sleep = async (ms) => { sleeps.push(ms); };
  let calls = 0;
  const ok = await GT.retryTransient(async () => { calls += 1; if (calls < 3) throw new Error('terminated'); return 'done'; }, { sleep, onRetry: (i) => retries.push(i) });
  assert.deepStrictEqual([ok, calls, sleeps, retries], ['done', 3, [2000, 6000], [1, 2]]);
  calls = 0; sleeps.length = 0;
  await assert.rejects(() => GT.retryTransient(async () => { calls += 1; throw new Error('socket hang up'); }, { sleep }), /gave up after 3 attempts/);
  assert.strictEqual(calls, 3, 'bounded: exactly 3 attempts');
  calls = 0;
  await assert.rejects(() => GT.retryTransient(async () => { calls += 1; throw new Error('Refusing to write: 3 record(s) missing a recipient name'); }, { sleep }), /Refusing to write/);
  assert.strictEqual(calls, 1, 'a guard error is not retried');
  calls = 0;
  await assert.rejects(() => GT.retryTransient(async () => { calls += 1; throw new Error('HTTP 404 for https://x'); }, { sleep }), /HTTP 404/);
  assert.strictEqual(calls, 1, 'a 404 is not transient');
  for (const m of ['terminated', 'Timeout: https://x', 'HTTP 503 for https://x', 'HTTP 429 for https://x', 'read ECONNRESET', 'getaddrinfo EAI_AGAIN host']) assert.ok(GT.isTransientError(new Error(m)), m);
  for (const m of ['validation failed', 'HTTP 404 for https://x', 'expected columns not found']) assert.ok(!GT.isTransientError(new Error(m)), m);
  assert.ok(GT.isTransientError(Object.assign(new Error('x'), { code: 'ECONNRESET' })));
});

test('additional grants: the shared decoration reproduces the stored label, licence and filter wording, and the manual scripts use it', () => {
  const ab = GT.decorateAbDoc({ licence: 'Open Government Licence - Alberta', blank_recipient_rows_excluded: 420, total_rows_in_source: 180468 });
  assert.strictEqual(ab.licence_note, 'Open Government Licence - Alberta. Attribution: "Government of Alberta — Grant payments disclosure."');
  assert.strictEqual(ab.modal_label, 'Grants');
  assert.match(ab.filter_note, /420 of 180468 source rows excluded on this basis\.$/);
  const bc = GT.decorateBcDoc({ licence: 'Open Government Licence - British Columbia', data_source: 'Government of British Columbia — CRF Detailed Schedules of Payments - Other Supplier Payments. Open Government Licence - British Columbia.', aggregate_rows_excluded_count: 2, aggregate_rows_excluded: ['MISCELLANEOUS', 'REVENUE REFUNDS'] });
  assert.strictEqual(bc.licence_note, 'Open Government Licence - British Columbia. Attribution: "Government of British Columbia — Government of British Columbia."', 'the stored attribution text is preserved exactly');
  assert.strictEqual(bc.modal_label, 'Public Payments');
  assert.match(bc.filter_note, /2 row\(s\) excluded from this fetch: MISCELLANEOUS, REVENUE REFUNDS\.$/);
  const nb = GT.decorateNbDoc({});
  assert.deepStrictEqual([nb.modal_label, nb.licence_note], ['Public Payments', 'Government of New Brunswick Open Data Licence. Source: New Brunswick Combined Supplier and Grant Payments (gnb.socrata.com).']);
  for (const [file, fn, label] of [['canada-ab-write-grants.cjs', 'decorateAbDoc', 'Grants'], ['canada-bc-write-grants.cjs', 'decorateBcDoc', 'Public Payments'], ['canada-nb-write-grants.cjs', 'decorateNbDoc', 'Public Payments']]) {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    assert.ok(src.includes(`${fn}(doc);`) && src.includes(`const { ${fn} } = require('./lib/grants-additional-targets.cjs');`), `${file} uses the shared decoration`);
    assert.ok(!/doc\.licence_note =/.test(src) && !/doc\.filter_note =/.test(src), `${file} has no duplicate inline wording`);
    assert.ok(src.includes(`const MODAL_LABEL = '${label}';`), `${file} keeps its label`);
  }
  assert.throws(() => GT.assertAbAggregation({ records: [{ recipientName: 'X', installmentCount: 0 }] }), /1 record\(s\) missing/);
  assert.throws(() => GT.assertBcNoAggregates({ records: [{ recipientName: 'Public Debt Servicing Costs' }] }), /1 accounting-aggregate row/);
  assert.doesNotThrow(() => GT.assertBcNoAggregates({ records: [{ recipientName: 'Some Supplier Ltd' }] }));
});

test('additional grants: a new fiscal year is merge-written with the existing labels, verification metadata preserved and a separate data_refresh block', quiet(async () => {
  const db = schedDb(gaBaseline());
  const docs = Object.fromEntries(PAYEE_IDS.map((id) => [id, mkPayeeDoc(id, { fyIn: NEXT_FY[id], scale: 1.15 })]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-add-'));
  const report = await GW.runGrantsScheduled(payeeTargets(docs), { reportDir: dir, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', now: NOW_NEXT, env: ENV_G });
  assert.deepStrictEqual([report.summary.written, report.summary.failed, report.summary.skipped_unchanged], [3, 0, 0]);
  assert.ok(db.ops.every((o) => o[1].startsWith(`${GRANTS}/CA-`)) && db.ops.filter((o) => o[0] === 'set').length === 3);
  for (const id of PAYEE_IDS) {
    const s = db.store[`${GRANTS}/${id}`];
    assert.strictEqual(s.fiscal_year, NEXT_FY[id], id);
    assert.strictEqual(s.verification_status, `CV-REC-ORIGINAL-${id}`, `${id}: original verification metadata kept`);
    assert.strictEqual(s.cv_data_id, `CV-DATA-${id.slice(3)}-003`);
    assert.strictEqual(s.modal_label, GU.RULES[id].label);
    assert.ok(!Object.keys(s).some((k) => k.startsWith('ui_')), `${id}: no ui_* fields invented`);
    assert.deepStrictEqual([s.data_refresh.mode, s.data_refresh.decision, s.data_refresh.workflow_run_id, s.data_refresh.refreshed_at], ['scheduled', 'write_newer_fiscal_year', '777', NOW_NEXT.toISOString()]);
    assert.strictEqual(s.data_refresh.entries_in_source, mkPayeeDoc(id)[GU.RULES[id].countField], `${id}: data_refresh records the source entry count`);
    assert.ok(!('total_in_source' in s.data_refresh));
    assert.ok(!['raw_first_rows', 'all_headers', 'warnings'].some((k) => k in s), `${id}: raw/debug fields are never written`);
    assert.notStrictEqual(s.fetched_at, '2026-09-01T00:00:00.000Z');
  }
  assert.ok('installmentCount' in db.store[`${GRANTS}/CA-AB`].records[0]);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['grants-run-report.json', 'grants-run-summary.md']);
  const md = fs.readFileSync(path.join(dir, 'grants-run-summary.md'), 'utf8');
  assert.match(md, /\| CA-AB Grants \| payee-level \|/);
  assert.match(md, /\| CA-BC Public Payments \| payee-level \|/);
  assert.ok(!md.includes('Payee 1') && !JSON.stringify(report).includes('Payee 1'), 'reports hold counts and labels only, no record contents');
}));

test('additional grants: unchanged is skipped, a check run writes nothing, failures keep the last good snapshot and the others still run', quiet(async () => {
  const same = schedDb(gaBaseline());
  const r1 = await GW.runGrantsScheduled(payeeTargets(Object.fromEntries(PAYEE_IDS.map((id) => [id, mkPayeeDoc(id)]))), { reportDir: tmpReports(), getDb: () => same, verifyProject: async () => 'x', now: NOW_G, env: ENV_G });
  assert.deepStrictEqual([r1.summary.skipped_unchanged, r1.summary.written], [3, 0]);
  assert.ok(!same.ops.some((o) => o[0] === 'set'));
  const chk = schedDb(gaBaseline());
  const r2 = await GW.runGrantsScheduled(payeeTargets(Object.fromEntries(PAYEE_IDS.map((id) => [id, mkPayeeDoc(id, { fyIn: NEXT_FY[id] })]))), { dryRun: true, reportDir: tmpReports(), getDb: () => chk, verifyProject: async () => 'x', now: NOW_NEXT, env: ENV_G });
  assert.deepStrictEqual([r2.run_type, r2.summary.would_write], ['SCHEDULED_CHECK', 3]);
  assert.ok(!chk.ops.some((o) => o[0] === 'set'));
  const db = schedDb(gaBaseline());
  const before = JSON.stringify(db.store[`${GRANTS}/CA-AB`]);
  const docs = { 'CA-AB': new Error('Timeout: https://open.alberta.ca/x (transient failure, gave up after 3 attempts)'), 'CA-BC': mkPayeeDoc('CA-BC', { fyIn: NEXT_FY['CA-BC'], scale: 0.25 }), 'CA-NB': mkPayeeDoc('CA-NB', { fyIn: NEXT_FY['CA-NB'], scale: 1.1 }) };
  const r3 = await GW.runGrantsScheduled(payeeTargets(docs), { reportDir: tmpReports(), getDb: () => db, verifyProject: async () => 'x', now: NOW_NEXT, env: ENV_G });
  const exit = process.exitCode; process.exitCode = 0;
  const by = Object.fromEntries(r3.datasets.map((d) => [d.jurisdiction_id, d]));
  assert.strictEqual(exit, 1);
  assert.match(by['CA-AB'].error, /gave up after 3 attempts/);
  assert.match(by['CA-BC'].error, /looks incomplete or wrong/);
  assert.strictEqual(by['CA-NB'].status, 'WRITTEN');
  assert.strictEqual(JSON.stringify(db.store[`${GRANTS}/CA-AB`]), before, 'the last good Alberta snapshot is untouched');
  assert.ok(!db.ops.some((o) => o[0] === 'set' && /CA-(AB|BC)$/.test(o[1])));
}));

test('additional grants: arguments of the entry script', () => {
  const a = GADD.parseArgs(['--report-dir=out', '--dry-run', '--only=ca-ab,CA-NB']);
  assert.deepStrictEqual([a.dryRun, a.reportDir, [...a.only]], [true, 'out', ['CA-AB', 'CA-NB']]);
  assert.throws(() => GADD.parseArgs([]), /--report-dir/);
  assert.throws(() => GADD.parseArgs(['--report-dir=out', '--only=CA-NS']), /unknown dataset/);
  assert.throws(() => GADD.parseArgs(['--report-dir=out', '--force']), /Nothing was run/);
});

test('additional grants (static): own variable gate, NS/QC workflow untouched, credentials in secrets, artifacts, no commits', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'grants-additional-update.yml'), 'utf8');
  const code = wf.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(code, /schedule:\s*\n\s*- cron: '0 15 10,11 \* \*'/);
  assert.match(code, /workflow_dispatch:/);
  assert.match(code, /github\.ref == 'refs\/heads\/main'/);
  assert.match(code, /vars\.ADDITIONAL_GRANTS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.ok(!/vars\.GRANTS_AUTO_UPDATE_ENABLED|UNEMPLOYMENT_AUTO_UPDATE_ENABLED/.test(code), 'its gate is independent of the NS/QC and unemployment gates');
  assert.match(code, /group: grants-additional-update/);
  assert.match(code, /environment: unemployment-updates/);
  assert.match(code, /secrets\.FIREBASE_SERVICE_ACCOUNT_JSON/);
  assert.ok(!/private_key|BEGIN PRIVATE KEY/.test(wf));
  assert.ok(!/echo[^\n]*\$\{?FIREBASE_SERVICE_ACCOUNT_JSON|cat[^\n]*firebase-sa/.test(code));
  assert.match(code, /node engine\/canada-grants-additional-update\.cjs --report-dir=/);
  assert.match(code, /grep -Eq '\^CA-\(AB\|BC\|NB\)\(,CA-\(AB\|BC\|NB\)\)\*\$'/);
  assert.match(code, /actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(code, /permissions:\s*\n\s*contents: read/);
  assert.ok(!/git (commit|push)|contents: write/.test(code));
  const beforeSteps = code.slice(0, code.indexOf('    steps:'));
  assert.ok(beforeSteps.length > 200 && !/\$\{\{[^}]*\b(runner|steps|env)\./.test(beforeSteps));
  assert.match(code, /echo "REPORT_DIR=\$RUNNER_TEMP\/grants-additional-run" >> "\$GITHUB_ENV"/);
  for (const m of code.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
  const ns = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'grants-update.yml'), 'utf8');
  assert.match(ns, /vars\.GRANTS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.ok(!/ADDITIONAL_GRANTS_AUTO_UPDATE_ENABLED|canada-grants-additional-update/.test(ns), 'the NS/QC workflow is unchanged and does not run the additional datasets');
  assert.deepStrictEqual(GSCHED.TARGETS.map((t) => t.jurisdictionId), ['CA-NS', 'CA-QC'], 'the NS/QC entry still runs only NS and QC');
});

// ─── Raw-field cleanup

const DEL = { __delete__: true };
function cleanupDb(store) {
  const ops = []; let ut = 1;
  const times = {};
  const db = {
    ops, store,
    collection: (name) => ({
      doc: (id) => {
        const p = `${name}/${id}`;
        return {
          get: async () => { ops.push(['get', p]); return { exists: p in store, data: () => (p in store ? JSON.parse(JSON.stringify(store[p])) : undefined), updateTime: `T${times[p] || 0}` }; },
          update: async (data, pre) => {
            ops.push(['update', p, Object.keys(data).sort(), pre]);
            if (pre && pre.lastUpdateTime !== `T${times[p] || 0}`) throw new Error('precondition failed');
            for (const [k, v] of Object.entries(data)) { if (v === DEL) delete store[p][k]; else store[p][k] = v; }
            ut += 1; times[p] = ut;
          },
          set: async () => { ops.push(['FORBIDDEN set', p]); throw new Error('set is forbidden'); },
          delete: async () => { ops.push(['FORBIDDEN delete', p]); throw new Error('delete is forbidden'); },
        };
      },
    }),
    terminate: async () => {},
  };
  return db;
}
const cleanupStore = () => Object.fromEntries(['CA-AB', 'CA-BC', 'CA-NB'].map((id) => [`${GRANTS}/${id}`, { ...mkPayeeDoc(id), verification_status: `V-${id}`, cv_data_id: `C-${id}`, fetched_at: 'F', raw_first_rows: [{ Recipient: 'SENTINEL PERSON NAME', Amount: '-7000' }], all_headers: ['Ministry', 'Recipient'], ...(id === 'CA-BC' ? {} : { warnings: ['a note'] }) }]));
const cleanOpts = (db, extra = {}) => ({ getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', deleteField: () => DEL, now: NOW_G, ...extra });

test('raw-field cleanup: only the three raw/debug fields can be removed, and none of the displayed or verification fields is on the list', () => {
  assert.deepStrictEqual(CLEAN.DELETE_FIELDS, ['raw_first_rows', 'all_headers', 'warnings']);
  assert.deepStrictEqual(CLEAN.TARGET_IDS, ['CA-AB', 'CA-BC', 'CA-NB']);
  for (const f of ['records', 'recipientName', 'source_url', 'resource_url', 'data_source', 'licence_note', 'reporting_period', 'fiscal_year', 'modal_label', 'verification_status', 'cv_data_id', 'fetched_at']) assert.ok(!CLEAN.DELETE_FIELDS.includes(f), f);
  assert.ok(CLEAN.PROTECTED_FIELDS.includes('verification_status') && CLEAN.PROTECTED_FIELDS.includes('records'));
  assert.deepStrictEqual([...CLEAN.parseArgs(['--only=ca-bc']).only], ['CA-BC']);
  assert.throws(() => CLEAN.parseArgs(['--only=CA-NS']), /unsupported document/);
  assert.throws(() => CLEAN.parseArgs(['--force']), /Nothing was run/);
  const src = fs.readFileSync(path.join(__dirname, 'canada-grants-raw-field-cleanup.cjs'), 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.set\(|\.delete\(\)\s*;?\s*$|\.add\(|\.where\(|\.batch\(|recursiveDelete/.test(code.replace(/FieldValue\.delete\(\)/g, '')), 'field deletion through update() only; never set() or a document delete');
  assert.ok(/lastUpdateTime/.test(code) && /FieldValue\.delete\(\)/.test(code));
});

test('raw-field cleanup: the dry run reports field names, counts and sizes only and writes nothing', quiet(async () => {
  const db = cleanupDb(cleanupStore());
  const lines = []; const log = console.log;
  console.log = (...a) => { lines.push(a.join(' ')); };
  let report; try { report = await CLEAN.runCleanup(cleanOpts(db, { dryRun: true })); } finally { console.log = log; }
  assert.ok(!db.ops.some((o) => o[0] !== 'get'), 'only reads');
  assert.deepStrictEqual(report.results.map((r) => r.status), ['DRY_RUN', 'DRY_RUN', 'DRY_RUN']);
  const text = `${lines.join('\n')}\n${JSON.stringify(report)}`;
  assert.ok(!text.includes('SENTINEL PERSON NAME') && !text.includes('a note'), 'removed contents are never printed or reported');
  const ab = report.results[0].plan;
  assert.deepStrictEqual(ab.fields_to_remove.map((f) => f.field), ['raw_first_rows', 'all_headers', 'warnings']);
  assert.deepStrictEqual(report.results[1].plan.fields_to_remove.map((f) => f.field), ['raw_first_rows', 'all_headers'], 'BC has no warnings field');
  assert.deepStrictEqual(ab.protected_missing, []);
}));

test('raw-field cleanup: one field-deletion update per document with a precondition; everything else is verified unchanged by read-back', quiet(async () => {
  const store = cleanupStore();
  const before = JSON.parse(JSON.stringify(store));
  const db = cleanupDb(store);
  const report = await CLEAN.runCleanup(cleanOpts(db));
  assert.deepStrictEqual(report.results.map((r) => r.status), ['CLEANED', 'CLEANED', 'CLEANED']);
  const updates = db.ops.filter((o) => o[0] === 'update');
  assert.strictEqual(updates.length, 3, 'one update per document');
  assert.deepStrictEqual(updates[0][2], ['all_headers', 'raw_first_rows', 'warnings']);
  assert.deepStrictEqual(updates[1][2], ['all_headers', 'raw_first_rows']);
  assert.ok(updates.every((o) => o[3] && o[3].lastUpdateTime), 'each update carries a lastUpdateTime precondition');
  assert.ok(!db.ops.some((o) => /FORBIDDEN/.test(o[0])));
  for (const id of CLEAN.TARGET_IDS) {
    const p = `${GRANTS}/${id}`;
    const exp = { ...before[p] }; delete exp.raw_first_rows; delete exp.all_headers; delete exp.warnings;
    assert.deepStrictEqual(store[p], exp, `${id}: exactly the three fields are gone, every other field is identical`);
    assert.ok(report.results.find((r) => r.id === id).verified.other_fields_identical);
  }
}));

test('raw-field cleanup: a changed document, a read-back mismatch, a missing document and a wrong project are all refused', quiet(async () => {
  // a mismatch: the update also alters a displayed field -> reported as FAILED
  const store = cleanupStore();
  const db = cleanupDb(store);
  const orig = db.collection('subnational_grants').doc('CA-AB').update;
  const wrapped = db.collection;
  db.collection = (name) => ({ doc: (id) => { const d = wrapped(name).doc(id); return id === 'CA-AB' ? { ...d, update: async (data, pre) => { await d.update(data, pre); store[`${GRANTS}/CA-AB`].fiscal_year = 'TAMPERED'; } } : d; } });
  const rep = await CLEAN.runCleanup(cleanOpts(db, { only: new Set(['CA-AB']) }));
  process.exitCode = 0;
  assert.strictEqual(rep.results[0].status, 'FAILED');
  assert.match(rep.results[0].error, /read-back does not match the plan/);
  assert.ok(orig);
  // a missing document and a wrong jurisdiction id
  const s2 = cleanupStore(); delete s2[`${GRANTS}/CA-BC`]; s2[`${GRANTS}/CA-NB`].jurisdiction_id = 'CA-ON';
  const db2 = cleanupDb(s2);
  const r2 = await CLEAN.runCleanup(cleanOpts(db2));
  process.exitCode = 0;
  assert.deepStrictEqual(r2.results.map((r) => r.status), ['CLEANED', 'FAILED', 'FAILED']);
  assert.match(r2.results[1].error, /does not exist/);
  assert.match(r2.results[2].error, /declares jurisdiction/);
  assert.ok(!db2.ops.some((o) => o[0] === 'update' && /CA-(BC|NB)$/.test(o[1])));
  // a wrong Firebase project stops before any read
  const db3 = cleanupDb(cleanupStore());
  await assert.rejects(() => CLEAN.runCleanup(cleanOpts(db3, { verifyProject: async () => { throw new Error('wrong project'); } })), /wrong project/);
  assert.strictEqual(db3.ops.length, 0);
  // nothing to remove once cleaned
  const s4 = cleanupStore(); for (const k of Object.keys(s4)) { delete s4[k].raw_first_rows; delete s4[k].all_headers; delete s4[k].warnings; }
  const db4 = cleanupDb(s4);
  const r4 = await CLEAN.runCleanup(cleanOpts(db4));
  assert.deepStrictEqual(r4.results.map((r) => r.status), ['NOTHING_TO_REMOVE', 'NOTHING_TO_REMOVE', 'NOTHING_TO_REMOVE']);
  assert.ok(!db4.ops.some((o) => o[0] === 'update'));
}));

runQueue().then(() => {
  console.log(`\n${passed} passed, ${failed} failed (zero Firestore, zero network)`);
  // The batch script's main() is run in-process by the tests above and sets process.exitCode = 1 whenever one of the
  // deliberately failing jurisdictions fails. That leaked into this process and made an all-green run exit 1.
  // The exit status of THIS file must reflect only its own assertions (required for CI to be a trustworthy gate).
  process.exitCode = failed > 0 ? 1 : 0;
});
