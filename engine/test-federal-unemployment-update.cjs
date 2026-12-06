/**
 * Offline tests for engine/canada-federal-unemployment-update.cjs and .github/workflows/federal-unemployment-update.yml.
 * Zero network (Statistics Canada responses are stubbed), zero Firestore (a recording stub database), no credentials.
 *
 *   node engine/test-federal-unemployment-update.cjs
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const F = require('./lib/canada-federal-unemployment.cjs');
const UP = require('./canada-federal-unemployment-update.cjs');
const { fingerprintExistingDocument } = require('./canada-federal-unemployment-write.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

console.log('engine/test-federal-unemployment-update.cjs (zero network, zero Firestore)\n');

// ─── fixtures ───────────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date('2026-12-08T15:30:00.000Z');
/** 24 consecutive months ending `end` (YYYY-MM). */
function series(end = '2026-11', base = 6.5) {
  const [y, m] = end.split('-').map(Number);
  const out = [];
  for (let i = 23; i >= 0; i -= 1) {
    const idx = y * 12 + (m - 1) - i;
    out.push({ period: `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`, value: Math.round((base + ((23 - i) % 5) / 10) * 10) / 10 });
  }
  return out;
}
function cubeMeta({ seasonal = 'Seasonally adjusted', end = '2026-11', releaseTime = '2026-12-04T08:30' } = {}) {
  const names = [['Canada'], ['x', 'x', 'x', 'x', 'x', 'x', 'Unemployment rate'], ['Total - Gender'], ['15 years and over'], ['Estimate'], [seasonal]];
  return { cubeTitleEn: 'Labour force characteristics, monthly, seasonally adjusted and trend-cycle', cubeEndDate: `${end}-01`, releaseTime, dimension: names.map((arr, i) => ({ dimensionPositionId: i + 1, member: arr.map((n, j) => ({ memberId: j + 1, memberNameEn: n })) })) };
}
/** A stubbed WDS `post` (the real fetchFederalUnemploymentDoc runs against it). */
function stubPost({ points = series(), meta = cubeMeta() } = {}) {
  const calls = [];
  const post = async (p, body) => {
    calls.push(p);
    if (p === 'getCubeMetadata') return [{ status: 'SUCCESS', object: meta }];
    if (p === 'getDataFromCubePidCoordAndLatestNPeriods') {
      assert.strictEqual(body[0].coordinate, F.COORDINATE);
      return [{ status: 'SUCCESS', object: { vectorDataPoint: points.map((x) => ({ refPer: `${x.period}-01`, value: x.value })) } }];
    }
    throw new Error(`unexpected WDS call ${p}`);
  };
  post.calls = calls;
  return post;
}
const fetchWith = (opts) => (args) => F.fetchFederalUnemploymentDoc({ ...args, post: stubPost(opts) });
const fetched = async (opts) => fetchWith(opts)({ nowIso: NOW.toISOString() });

/** The document the bootstrap writer stores (same builder), ending `end`. */
async function storedDoc(end = '2026-10', extra = {}) {
  const f = await fetched({ points: series(end), meta: cubeMeta({ end }) });
  return { ...f.data, last_updated: '2026-11-10T15:31:00.000Z', ...extra };
}
// The document observed in production on 2026-10-25 (legacy table, written by the engine's manual canonical upload).
const LEGACY_DOC = { country: 'CA', statName: 'unemploymentRate', value: 6.9, updated: '2026-02', source: 'Statistics Canada — Labour Force Survey, table 14-10-0017-01', sourceUrl: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410001701', last_updated: '2026-03-23T23:49:58.644Z' };

/** Recording stub Firestore. `changeBeforeTx` alters the target between the comparison read and the transaction. */
function stubDb({ target = null, others = [], changeBeforeTx = false } = {}) {
  const calls = [];
  let current = target;
  const docSnap = (data) => ({ exists: !!data, data: () => data });
  const db = {
    calls,
    collection(name) {
      calls.push(['collection', name]);
      const q = {
        where(f, op, v) { calls.push(['where', f, op, v]); return q; },
        async get() { calls.push(['query.get']); return { docs: [...others, ...(current ? [F.DOC_ID] : [])].map((id) => ({ id })) }; },
        doc(id) {
          return {
            id, path: `${name}/${id}`,
            async get() { calls.push(['doc.get', id]); return docSnap(id === F.DOC_ID ? current : null); },
            async set() { throw new Error('direct set must never be called (writes go through the transaction)'); },
            async update() { throw new Error('update must never be called'); },
            async delete() { throw new Error('delete must never be called'); },
          };
        },
        add() { throw new Error('add must never be called'); },
      };
      return q;
    },
    batch() { throw new Error('batch must never be called'); },
    async runTransaction(fn) {
      calls.push(['tx.begin']);
      if (changeBeforeTx) current = { ...current, value: '9.9%' };
      const tx = {
        async get(ref) { calls.push(['tx.get', ref.path]); return docSnap(ref.path === `social_stats/${F.DOC_ID}` ? current : null); },
        set(ref, data, opts) { calls.push(['tx.set', ref.path, data, opts]); current = opts && opts.merge ? { ...current, ...data } : data; },
        update() { throw new Error('tx.update must never be called'); },
        delete() { throw new Error('tx.delete must never be called'); },
      };
      await fn(tx);
      calls.push(['tx.commit']);
    },
    async terminate() { calls.push(['terminate']); },
    get current() { return current; },
  };
  return db;
}
const kinds = (db) => db.calls.map((c) => c[0]);
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-fedunemp-test-'));
function run(opts) {
  const backups = [];
  const order = [];
  const db = opts.db === undefined ? stubDb() : opts.db;
  const reportDir = tmpDir();
  return UP.runUpdate({
    now: NOW,
    env: {},
    reportDir,
    getDb: () => { order.push('getDb'); return db; },
    verifyProject: async () => { order.push('verifyProject'); if (opts.wrongProject) throw new Error('Refusing to touch Firestore: expected project "civic-voice-5ea94"'); return 'civic-voice-5ea94'; },
    backupWriter: async (a) => { order.push('backup'); if (opts.backupFails) throw new Error('backup refused'); backups.push(a); return { path: '/tmp/x.json' }; },
    fetchDoc: opts.fetchDoc || fetchWith({}),
    ...opts.overrides,
    write: !!opts.write,
  }).then((r) => ({ r, db, backups, order, reportDir }));
}

// ─── arguments ─────────────────────────────────────────────────────────────────────────────────────────────────────
test('arguments: dry run by default; only --write and --report-dir=<dir>; typos, repeats and values are refused', () => {
  assert.deepStrictEqual(UP.parseArgs([]), { write: false, reportDir: null });
  assert.strictEqual(UP.parseArgs(['--write']).write, true);
  assert.strictEqual(UP.parseArgs(['--report-dir=out']).reportDir, path.resolve('out'));
  for (const bad of [['--write=true'], ['--Write'], ['--dry-run'], ['--write', '--write'], ['--report-dir='], ['--report-dir'], ['write'], ['--approve-overwrite=0123456789abcdef'], ['--only=CA-ON']]) {
    assert.throws(() => UP.parseArgs(bad), /unsupported argument|given twice/, JSON.stringify(bad));
  }
});

test('script: an unsupported argument stops before any network or Firebase access; importing runs nothing', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'canada-federal-unemployment-update.cjs'), '--force'], { encoding: 'utf8', env: { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: '' } });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /unsupported argument "--force"/);
  assert.ok(!/dry run|WRITE mode/.test(r.stdout), 'it must stop before starting a run');
  const imp = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, 'canada-federal-unemployment-update.cjs'))}); console.log('imported')`], { encoding: 'utf8' });
  assert.strictEqual(imp.stdout.trim(), 'imported');
});

// ─── source fetch and validation ───────────────────────────────────────────────────────────────────────────────────
test('fetch (existing ingestion, stubbed WDS): identity verified, then 24 points; the document is the card shape', async () => {
  const post = stubPost();
  const f = await F.fetchFederalUnemploymentDoc({ nowIso: NOW.toISOString(), post });
  assert.deepStrictEqual(post.calls, ['getCubeMetadata', 'getDataFromCubePidCoordAndLatestNPeriods']);
  assert.strictEqual(f.id, 'CA_unemploymentRate');
  assert.strictEqual(f.points.length, 24);
  assert.strictEqual(f.data.latest_period, '2026-11');
  assert.deepStrictEqual(UP.validateFetched(f, { now: NOW }), { errors: [], warnings: [] });
});

test('fetch: a coordinate that resolves to another series (trend-cycle) is refused before any data is used', async () => {
  await assert.rejects(fetched({ meta: cubeMeta({ seasonal: 'Trend-cycle' }) }), /series identity check FAILED/);
});

test('validation: stale source (latest month 3+ months old) is refused; 1-2 months old is accepted', async () => {
  const old = await fetched({ points: series('2026-08'), meta: cubeMeta({ end: '2026-08', releaseTime: '2026-09-05T08:30' }) });
  assert.match(UP.validateFetched(old, { now: NOW }).errors.join(), /stale source: the latest period 2026-08 is 4 months old/);
  const twoBack = await fetched({ points: series('2026-10'), meta: cubeMeta({ end: '2026-10' }) });
  assert.deepStrictEqual(UP.validateFetched(twoBack, { now: NOW }).errors, []);
});

test('validation: future period, gaps, out-of-range or over-precise values, and a series that stops before the table end are refused', async () => {
  const errs = async (opts, now = NOW) => UP.validateFetched(await fetched(opts), { now }).errors.join(' | ');
  assert.match(await errs({}, new Date('2026-10-15T00:00:00Z')), /in the future/);
  const gap = series(); gap.splice(10, 1);
  assert.match(await errs({ points: gap }), /not consecutive/);
  const high = series(); high[23] = { ...high[23], value: 31.2 };
  assert.match(await errs({ points: high }), /outside 1-25/);
  const zero = series(); zero[5] = { ...zero[5], value: 0 };
  assert.match(await errs({ points: zero }), /outside 1-25/);
  const precise = series(); precise[23] = { ...precise[23], value: 6.54 };
  assert.match(await errs({ points: precise }), /more than one decimal/);
  assert.match(await errs({ meta: cubeMeta({ end: '2026-12' }) }), /the table's latest period is 2026-12/);
  assert.match(await errs({ points: series().slice(-10) }), /10 monthly points fetched, at least 13/);
  assert.match(await errs({ meta: cubeMeta({ releaseTime: '2027-01-09T08:30' }) }), /release time .* in the future/);
});

test('validation: a tampered document (wrong id, table, source URL, value or trend) is refused', async () => {
  const f = await fetched();
  const bad = (patch, top = {}) => UP.validateFetched({ ...f, ...top, data: { ...f.data, ...patch } }, { now: NOW }).errors.join(' | ');
  assert.match(bad({}, { id: 'CA_unemployment' }), /document id/);
  assert.match(bad({ table: '14-10-0017-01' }), /table is/);
  assert.match(bad({ sourceUrl: 'https://example.com' }), /sourceUrl is/);
  assert.match(bad({ value: '9.9%' }), /value "9.9%" does not match/);
  assert.match(bad({ trend: f.data.trend.slice(1) }), /trend must be/);
  assert.match(bad({ statName: 'unemployment' }), /statName is/);
  assert.match(UP.validateFetched({ ...f, identity: { ok: false } }, { now: NOW }).errors.join(), /identity was not verified/);
});

test('validation: a large one-month move is a warning, not a block', async () => {
  const pts = series(); pts[23] = { ...pts[23], value: Math.round((pts[22].value + 1.5) * 10) / 10 };
  const v = UP.validateFetched(await fetched({ points: pts }), { now: NOW });
  assert.deepStrictEqual(v.errors, []);
  assert.match(v.warnings.join(), /large one-month change/);
});

// ─── comparison with the stored document ───────────────────────────────────────────────────────────────────────────
test('compare: newer month -> write_newer; same month identical -> skip; same month revised -> write_revised; older -> refuse', async () => {
  const f = await fetched();
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-10'), f).decision, 'write_newer');
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-11'), f).decision, 'skip_unchanged');
  const revised = await storedDoc('2026-11'); revised.trend = [...revised.trend]; revised.trend[3] += 0.1;
  assert.strictEqual(UP.compareWithStored(revised, f).decision, 'write_revised');
  const older = UP.compareWithStored(await storedDoc('2026-12'), f);
  assert.strictEqual(older.decision, 'refuse_older');
  assert.match(older.reason, /older than the stored 2026-12/);
});

test('compare: missing, unrelated, legacy-table and other-owner documents are refused, pointing at the approval-gated bootstrap', async () => {
  const f = await fetched();
  const none = UP.compareWithStored(null, f);
  assert.strictEqual(none.decision, 'refuse_no_baseline');
  assert.match(none.reason, /canada-federal-unemployment-write\.cjs/);
  const legacy = UP.compareWithStored(LEGACY_DOC, f);
  assert.strictEqual(legacy.decision, 'refuse_legacy_baseline');
  assert.match(legacy.reason, /14-10-0017-01/);
  assert.match(legacy.reason, /--approve-overwrite=<fingerprint>/);
  // A valid-looking period does not make another table's (or coordinate's) series an acceptable baseline.
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-10', { table: '14-10-0017-01' }), f).decision, 'refuse_legacy_baseline');
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-10', { coordinate: '1.7.1.1.1.2.0.0.0.0' }), f).decision, 'refuse_legacy_baseline');
  assert.strictEqual(UP.compareWithStored({ ...LEGACY_DOC, statName: 'unemployment' }, f).decision, 'refuse_unrelated');
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-10', { data_refresh: { managed_by: 'civic-voice-engine scheduler' } }), f).decision, 'refuse_other_owner');
  assert.strictEqual(UP.compareWithStored(await storedDoc('2026-10', { data_refresh: { managed_by: UP.MANAGED_BY } }), f).decision, 'write_newer');
});

// ─── runs (stub database) ──────────────────────────────────────────────────────────────────────────────────────────
test('dry run (default): project verified before the first read; one query + one get; ZERO writes, no backup, no transaction', async () => {
  const { r, db, backups, order, reportDir } = await run({ db: stubDb({ target: await storedDoc('2026-10') }) });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.decision, 'write_newer');
  assert.deepStrictEqual(order, ['getDb', 'verifyProject']);
  assert.deepStrictEqual(kinds(db).filter((k) => /get|tx|set/.test(k)), ['query.get', 'doc.get']);
  assert.strictEqual(backups.length, 0);
  assert.deepStrictEqual(db.calls.filter((c) => c[0] === 'collection').map((c) => c[1]), ['social_stats', 'social_stats']);
  assert.deepStrictEqual(db.calls.filter((c) => c[0] === 'where').map((c) => c.slice(1)), [['country', '==', 'CA'], ['statName', '==', 'unemploymentRate']]);
  const rep = JSON.parse(fs.readFileSync(path.join(reportDir, 'federal-unemployment-report.json'), 'utf8'));
  assert.strictEqual(rep.status, 'DRY_RUN');
  assert.match(fs.readFileSync(path.join(reportDir, 'federal-unemployment-summary.md'), 'utf8'), /dry run \(nothing written\)/);
});

test('write, newer month: backup of the stored document, then ONE transaction that re-reads and merge-sets only the target', async () => {
  const before = await storedDoc('2026-10', { extra_field_kept: 'yes' });
  const { r, db, backups, order } = await run({ write: true, db: stubDb({ target: before }) });
  assert.strictEqual(r.status, 'WRITTEN', r.error);
  assert.deepStrictEqual(order, ['getDb', 'verifyProject', 'backup']);
  assert.strictEqual(backups.length, 1);
  assert.deepStrictEqual(backups[0], { collection: 'social_stats', docId: 'CA_unemploymentRate', data: before, projectId: 'civic-voice-5ea94' });
  const k = kinds(db);
  assert.deepStrictEqual(k.filter((x) => /get|tx/.test(x)), ['query.get', 'doc.get', 'tx.begin', 'tx.get', 'tx.set', 'tx.commit']);
  const sets = db.calls.filter((c) => c[0] === 'tx.set');
  assert.strictEqual(sets.length, 1);
  assert.strictEqual(sets[0][1], 'social_stats/CA_unemploymentRate');
  assert.deepStrictEqual(sets[0][3], { merge: true });
  assert.ok(Object.keys(sets[0][2]).every((x) => UP.WRITABLE_FIELDS.includes(x)));
  assert.strictEqual(sets[0][2].latest_period, '2026-11');
  assert.deepStrictEqual({ ...sets[0][2].data_refresh, refreshed_at: undefined }, { managed_by: UP.MANAGED_BY, mode: 'script', refreshed_at: undefined, decision: 'write_newer', latest_period: '2026-11', previous_latest_period: '2026-10' });
  assert.strictEqual(db.current.extra_field_kept, 'yes', 'merge keeps fields the updater does not define');
  assert.ok(k.includes('terminate'));
});

test('write: a Statistics Canada revision of the same month is written; an unchanged month writes nothing and takes no backup', async () => {
  const revised = await storedDoc('2026-11'); revised.trend = [...revised.trend]; revised.trend[0] += 0.2;
  const a = await run({ write: true, db: stubDb({ target: revised }) });
  assert.strictEqual(a.r.status, 'WRITTEN');
  assert.strictEqual(a.r.decision, 'write_revised');
  const b = await run({ write: true, db: stubDb({ target: await storedDoc('2026-11') }) });
  assert.strictEqual(b.r.status, 'SKIPPED');
  assert.strictEqual(b.backups.length, 0);
  assert.ok(!kinds(b.db).some((x) => x.startsWith('tx')));
});

test('write: the stored document changing between the comparison and the transaction aborts the write', async () => {
  const { r, db } = await run({ write: true, db: stubDb({ target: await storedDoc('2026-10'), changeBeforeTx: true }) });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /changed after it was compared/);
  assert.ok(!kinds(db).includes('tx.set'));
});

test('write: a failed backup means no write', async () => {
  const { r, db } = await run({ write: true, backupFails: true, db: stubDb({ target: await storedDoc('2026-10') }) });
  assert.strictEqual(r.status, 'FAILED');
  assert.ok(!kinds(db).some((x) => x.startsWith('tx')));
});

test('refusals write nothing: legacy-table document, missing document, duplicate statName document, older source', async () => {
  for (const [db, re] of [
    [stubDb({ target: LEGACY_DOC }), /not from Table 14-10-0287-01/],
    [stubDb({ target: null }), /does not exist/],
    [stubDb({ target: await storedDoc('2026-10'), others: ['CA_unemployment_legacy'] }), /same country\/statName: CA_unemployment_legacy/],
    [stubDb({ target: await storedDoc('2026-12') }), /older than the stored/],
  ]) {
    const { r, backups } = await run({ write: true, db });
    assert.strictEqual(r.status, 'REFUSED');
    assert.match(r.error, re);
    assert.strictEqual(backups.length, 0);
    assert.ok(!kinds(db).some((x) => x.startsWith('tx')));
  }
});

test('invalid or stale source data stops the run before Firestore is even opened', async () => {
  const stale = fetchWith({ points: series('2026-07'), meta: cubeMeta({ end: '2026-07' }) });
  const { r, order } = await run({ write: true, fetchDoc: stale });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /validation failed: stale source/);
  assert.deepStrictEqual(order, [], 'getDb must not be called');
  const down = await run({ write: true, fetchDoc: async () => { throw new Error('StatCan WDS unavailable'); } });
  assert.strictEqual(down.r.status, 'FAILED');
  assert.deepStrictEqual(down.order, []);
});

test('wrong Firebase project: refused before any read; no credentials: dry run validates only, write fails', async () => {
  const wrong = await run({ write: true, wrongProject: true, db: stubDb({ target: await storedDoc('2026-10') }) });
  assert.strictEqual(wrong.r.status, 'FAILED');
  assert.match(wrong.r.error, /Refusing to touch Firestore/);
  assert.ok(!kinds(wrong.db).some((x) => /get|tx/.test(x)));
  const dry = await run({ db: null });
  assert.strictEqual(dry.r.status, 'NOT_COMPARED');
  const w = await run({ write: true, db: null });
  assert.strictEqual(w.r.status, 'FAILED');
  assert.match(w.r.error, /no Firebase credentials/);
});

test('provenance: the workflow run is recorded; no credentials or user names', async () => {
  const f = await fetched();
  const out = UP.fieldsToWrite(f, { decision: 'write_newer', previous: { latest_period: '2026-10' } }, { startedAt: NOW.toISOString(), env: { GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ID: '42', GITHUB_REPOSITORY: 'owner/repo', GITHUB_ACTOR: 'someone' } });
  assert.strictEqual(out.data_refresh.mode, 'scheduled');
  assert.strictEqual(out.data_refresh.workflow_run_url, 'https://github.com/owner/repo/actions/runs/42');
  assert.ok(!JSON.stringify(out).includes('someone'));
  assert.throws(() => UP.fieldsToWrite({ ...f, data: { ...f.data, jurisdiction: 'CA' } }, { decision: 'write_newer' }, { startedAt: 'x', env: {} }), /unexpected field jurisdiction/);
});

test('fingerprint reuse: the transaction check uses the bootstrap writer\'s fingerprint of the stored state', async () => {
  const d = await storedDoc('2026-10');
  assert.notStrictEqual(fingerprintExistingDocument('CA_unemploymentRate', d), fingerprintExistingDocument('CA_unemploymentRate', { ...d, value: '9.9%' }));
});

// ─── static guardrails ─────────────────────────────────────────────────────────────────────────────────────────────
// Line endings normalised: a Windows checkout may have CRLF.
const readLf = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const SRC = readLf(path.join(__dirname, 'canada-federal-unemployment-update.cjs'));
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('static: one collection, one document; no delete/update/add/batch/bulk writes; set only with merge inside the transaction', () => {
  assert.deepStrictEqual([...new Set([...code.matchAll(/collection\(([^)]*)\)/g)].map((m) => m[1]))], ['COLLECTION']);
  assert.match(code, /const COLLECTION = 'social_stats';/);
  assert.ok(!/\.(delete|update|add|batch|bulkWriter|recursiveDelete|create)\(/.test(code), 'forbidden write method');
  const sets = [...code.matchAll(/\.set\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepStrictEqual(sets, ['ref, fields, { merge: true }']);
});

test('static: never uses the canonical social_stats uploader or the sibling engine', () => {
  assert.ok(!/civic-voice-engine|uploadSocialStats|upload:social-stats|uploader/.test(code));
});

// ─── workflow ──────────────────────────────────────────────────────────────────────────────────────────────────────
const WF_DIR = path.join(__dirname, '..', '.github', 'workflows');
const WF = readLf(path.join(WF_DIR, 'federal-unemployment-update.yml'));

test('workflow: monthly schedule DISABLED by default (repository variable), main only; manual runs default to check', () => {
  assert.match(WF, /cron: '30 15 5-14 \* \*'/);
  assert.match(WF, /if: github\.ref == 'refs\/heads\/main' && \(github\.event_name != 'schedule' \|\| vars\.FEDERAL_UNEMPLOYMENT_AUTO_UPDATE_ENABLED == 'true'\)/);
  assert.match(WF, /options:\n\s+- check\n\s+- write\n\s+default: check/);
  // --write only for schedule (already gated) or an explicit manual "write".
  assert.match(WF, /if \[ "\$EVENT" = "schedule" \] \|\| \{ \[ "\$EVENT" = "workflow_dispatch" \] && \[ "\$\{INPUT_MODE:-check\}" = "write" \]; \}; then flags="--write"; fi/);
  const writeLines = WF.split('\n').filter((l) => l.includes('--write') && !l.trim().startsWith('#'));
  assert.strictEqual(writeLines.length, 1, `--write may appear only on the gated decision line: ${writeLines.join(' / ')}`);
});

test('workflow: least privilege, pinned actions, credentials from the environment secret and removed at the end', () => {
  assert.match(WF, /permissions:\n\s+contents: read/);
  for (const m of WF.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
  assert.match(WF, /environment: unemployment-updates/);
  assert.match(WF, /if: always\(\)\n\s+run: rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
  assert.match(WF, /run: node engine\/canada-federal-unemployment-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
});

test('ownership: no other workflow runs a writer of social_stats/CA_unemploymentRate', () => {
  for (const f of fs.readdirSync(WF_DIR)) {
    if (f === 'federal-unemployment-update.yml') continue;
    const s = fs.readFileSync(path.join(WF_DIR, f), 'utf8');
    // CI may run this test file; nothing else may run a writer of (or name) the document.
    const named = s.split('\n').filter((l) => /canada-federal-unemployment|CA_unemploymentRate|social_stats/.test(l) && !l.includes('test-federal-unemployment-update.cjs'));
    assert.deepStrictEqual(named, [], `${f} touches the national unemployment document`);
  }
});

(async () => {
  for (const { name, fn } of queue) {
    try {
      await fn();
      passed += 1;
      console.log(`  ok - ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`  FAIL - ${name}\n    ${err.message}`);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
