/**
 * Essential tests for the read-only federal freshness check: the change report (additions, removals, field changes, bill
 * status updates, failures), the removal detection added to both comparisons, and the workflow's read-only guarantees.
 * Hermetic: fixtures and fakes only.
 *
 * Usage: node engine/test-federal-freshness.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./canada-federal-freshness-check.cjs');
const mpIngest = require('./canada-mp-roster-ingest.cjs');
const L = require('./lib/legisinfo.cjs');
const billIngest = require('./canada-legisinfo-ingest.cjs');

const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const senateIngest = require('./canada-senate-roster-ingest.cjs');
const ministryIngest = require('./canada-ministry-ingest.cjs');
const { createReadCache, isQuotaError, FirestoreQuotaError } = require('./lib/firestore-read-cache.cjs');

const mpResult = (proposed, extra = {}) => ({ planSha: 'a'.repeat(64), docs: new Array(336), rejected: [], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], removedFromRoster: [], ...proposed }, seats: { totalSeats: 343, vacant: 7 }, voteIds: { existingUnmapped: [] } }, ...extra });
const billResult = (proposed) => ({ planSha: 'b'.repeat(64), docs: new Array(205), rejected: [], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], removedFromSource: [], ...proposed } } });
const senateResult = (proposed, voteIds = {}) => ({ planSha: 'c'.repeat(64), docs: new Array(92), rejected: [], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], departures: [], alreadyFormer: [], ...proposed }, seats: { totalSeats: 105, vacant: 13, vacantByProvince: {} }, voteIds: { collisions: [], existingUnmapped: [], ...voteIds } } });
const ministryResult = (proposed, extra = {}) => ({ planSha: 'd'.repeat(64), docs: new Array(38), rejected: [], warnings: [{ personId: 1813, name: 'Dominic LeBlanc', message: 'House title not part of the pm.gc.ca title' }], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], departures: [], alreadyFormer: [], strays: [], ...proposed }, summary: { total: 38, cabinet: 28, primeMinister: 1, ministers: 27, secretariesOfState: 10 }, memberWarnings: [], voteIds: { proposedNew: 0, ministerLikeExisting: [] }, ...extra } });
const allOk = (over = {}) => ({ mp: { ok: true, result: mpResult({}) }, senate: { ok: true, result: senateResult({}) }, bills: { ok: true, result: billResult({}) }, ministry: { ok: true, result: ministryResult({}) }, checkedAt: 't', ...over });

/** Fake Admin Firestore: collections of plain objects; supports where('==')/select/get and counts the get() calls. */
function fakeDb(data, { failWith = null } = {}) {
  const calls = [];
  const q = (name, filters = []) => ({
    where: (f, op, v) => q(name, [...filters, [f, op, v]]),
    select: () => q(name, filters),
    get: async () => {
      calls.push({ name, filters });
      if (failWith) throw failWith;
      const docs = (data[name] || []).filter((d) => filters.every(([f, , v]) => d[f] === v)).map((d) => ({ id: d.id, data: () => ({ ...d }) }));
      return { size: docs.length, docs };
    },
  });
  return { collection: (name) => q(name), calls };
}

test('no changes: the report says Firestore matches the sources', () => {
  const r = F.buildFreshnessReport(allOk());
  assert.strictEqual(r.changes, 0);
  assert.strictEqual(r.needsAttention, false);
  assert.strictEqual(r.stoppedOnQuota, false);
  const md = F.summaryMarkdown(r);
  assert.match(md, /No changes: Firestore matches the official sources/);
  for (const h of ['## House of Commons roster', '## Senate of Canada roster', '## LEGISinfo bills', '## Federal ministry']) assert.ok(md.includes(h), h);
  // the documented LeBlanc title note is listed but is not an attention item
  assert.match(md, /Title notes[^\n]*\n {2}- Dominic LeBlanc/);
});

test('additions, removals, MP field changes and bill status updates are reported with old -> new values', () => {
  const mp = mpResult({
    create: ['ca-mp-999'],
    update: [{ id: 'ca-mp-1', name: 'A B', changedFields: ['party'], fieldChanges: { party: { from: 'Liberal', to: 'Independent' } } }],
    removedFromRoster: [{ id: 'ca-mp-2', name: 'C D', riding: 'R', voteId: 'ca-mp:c_d' }],
  });
  const bills = billResult({
    create: ['legisinfo-45-1-c-300'],
    update: [
      { id: 'legisinfo-45-1-c-5', billNumber: 'C-5', changedFields: ['status', 'statusCategory'], fieldChanges: { status: { from: 'At third reading in the Senate', to: 'Royal assent received' } } },
      { id: 'legisinfo-45-1-c-7', billNumber: 'C-7', changedFields: ['latestStageDate'], fieldChanges: { latestStageDate: { from: '2026-11-01', to: '2026-12-01' } } },
    ],
    removedFromSource: [{ id: 'legisinfo-45-1-c-8', billNumber: 'C-8' }],
  });
  const r = F.buildFreshnessReport(allOk({ mp: { ok: true, result: mp }, bills: { ok: true, result: bills } }));
  assert.strictEqual(r.changes, 1 + 1 + 1 + 1 + 2 + 1);
  assert.deepStrictEqual(r.bills.statusUpdates, [{ billNumber: 'C-5', from: 'At third reading in the Senate', to: 'Royal assent received' }]);
  const md = F.summaryMarkdown(r);
  assert.match(md, /C-5: At third reading in the Senate → Royal assent received/);
  assert.match(md, /party: "Liberal" → "Independent"/);
  assert.match(md, /C D \(ca-mp-2, R, voteId ca-mp:c_d\)/);
  assert.match(md, /reported only, not deleted/);
  assert.match(md, /requires approval of the plan hash/);
});

test('a source that could not be checked is reported and needs attention', () => {
  const r = F.buildFreshnessReport(allOk({ mp: { ok: false, error: 'HTTP 503' } }));
  assert.strictEqual(r.mp.ok, false);
  assert.strictEqual(r.needsAttention, true);
  assert.match(F.summaryMarkdown(r), /Could not be checked: HTTP 503/);
  assert.strictEqual(F.allChecked(r), false);
});

test('Senate and ministry changes are reported: additions, field changes, departures (never deletions), attention items', () => {
  const senate = senateResult({
    create: ['ca-sen-200'],
    update: [{ id: 'ca-sen-1', name: 'S One', changedFields: ['affiliation'], fieldChanges: { affiliation: { from: 'ISG', to: 'PSG' } } }],
    departures: [{ id: 'ca-sen-2', name: 'S Two', change: 'departure', status: 'former' }],
  }, { existingUnmapped: [{ voteId: 'ca-senator:old' }] });
  const ministry = ministryResult({
    update: [{ id: 'ca-min-1', name: 'M One', changedFields: ['title'], fieldChanges: { title: { from: 'Minister of A', to: 'Minister of B' } } }],
    departures: [{ id: 'ca-min-2', name: 'M Two', change: 'departure', status: 'former' }],
  });
  const r = F.buildFreshnessReport(allOk({ senate: { ok: true, result: senate }, ministry: { ok: true, result: ministry } }));
  assert.strictEqual(r.changes, 1 + 1 + 1 + 1 + 1);
  assert.strictEqual(r.needsAttention, true, 'an unmapped senator vote id needs attention');
  const md = F.summaryMarkdown(r);
  assert.match(md, /S One \(ca-sen-1\): affiliation: "ISG" → "PSG"/);
  assert.match(md, /S Two \(ca-sen-2\)/);
  assert.match(md, /M One \(ca-min-1\): title: "Minister of A" → "Minister of B"/);
  assert.match(md, /M Two \(ca-min-2\)/);
  assert.match(md, /never deleted/);
  assert.match(md, /unmapped vote ids: ca-senator:old/);
  const conflicted = F.buildFreshnessReport(allOk({ ministry: { ok: true, result: ministryResult({ conflicts: [{ id: 'ca-min-3', reason: 'x' }] }) } }));
  assert.strictEqual(conflicted.needsAttention, true);
});

test('runCheck writes the report, runs all four sources in order, and keeps running when one source fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-'));
  const order = [];
  try {
    const r = await F.runCheck({
      reportDir: dir,
      runMp: async () => { order.push('mp'); throw new Error('roster down'); },
      runSenate: async () => { order.push('senate'); return senateResult({}); },
      runBills: async () => { order.push('bills'); return billResult({}); },
      runMinistry: async () => { order.push('ministry'); return ministryResult({}); },
      log: () => {},
    });
    assert.deepStrictEqual(order, ['mp', 'senate', 'bills', 'ministry']);
    assert.strictEqual(r.mp.ok, false);
    assert.ok(r.senate.ok && r.bills.ok && r.ministry.ok);
    for (const f of ['federal-freshness-report.json', 'federal-freshness-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('quota: a RESOURCE_EXHAUSTED error stops the run at once; the remaining sources are not run and the run fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-'));
  const order = [];
  const quotaErr = Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
  try {
    const r = await F.runCheck({
      reportDir: dir,
      runMp: async () => { order.push('mp'); return mpResult({}); },
      runSenate: async () => { order.push('senate'); throw quotaErr; },
      runBills: async () => { order.push('bills'); return billResult({}); },
      runMinistry: async () => { order.push('ministry'); return ministryResult({}); },
      log: () => {},
    });
    assert.deepStrictEqual(order, ['mp', 'senate'], 'no source is tried after the quota error');
    assert.strictEqual(r.stoppedOnQuota, true);
    assert.strictEqual(r.senate.quota, true);
    assert.ok(r.bills.skipped && r.ministry.skipped);
    assert.strictEqual(F.allChecked(r), false);
    const md = fs.readFileSync(path.join(dir, 'federal-freshness-summary.md'), 'utf8');
    assert.match(md, /Stopped: the Firestore daily read quota is exhausted/);
    assert.match(md, /Not run: the check stopped after a Firestore quota error/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('read cache: identical queries are read once, different filters are not conflated, no write methods, quota rethrown', async () => {
  const db = fakeDb({ members: [{ id: 'a', jurisdiction: 'CA', officialSource: 'ourcommons' }, { id: 'b', jurisdiction: 'CA', officialSource: 'sencanada' }], vote_counts: [] });
  const { db: cached, stats } = createReadCache(db);
  assert.strictEqual((await cached.collection('members').where('jurisdiction', '==', 'CA').get()).size, 2);
  assert.strictEqual((await cached.collection('members').where('jurisdiction', '==', 'CA').get()).size, 2);
  assert.strictEqual((await cached.collection('members').where('officialSource', '==', 'ourcommons').get()).size, 1);
  assert.strictEqual((await cached.collection('vote_counts').get()).size, 0);
  assert.strictEqual(db.calls.length, 3, 'the repeated query was served from the cache');
  assert.deepStrictEqual(stats, { queries: 3, cacheHits: 1, documentsRead: 3, estimatedReads: 4 }, 'an empty result counts as one read');
  const col = cached.collection('members');
  for (const m of ['doc', 'add', 'set', 'update', 'delete', 'batch']) { assert.strictEqual(col[m], undefined, m); assert.strictEqual(cached[m], undefined, m); }
  const failing = createReadCache(fakeDb({}, { failWith: Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }) }));
  await assert.rejects(() => failing.db.collection('members').get(), (e) => e instanceof FirestoreQuotaError && isQuotaError(e));
  const other = createReadCache(fakeDb({}, { failWith: new Error('PERMISSION_DENIED') }));
  await assert.rejects(() => other.db.collection('members').get(), (e) => !isQuotaError(e));
});

test('shared deps: the four read-only ingestions share queries (one guard call) and cost far fewer reads', async () => {
  const members = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `ca-mp-${i}`, jurisdiction: 'CA', officialSource: 'ourcommons', name: `MP ${i}` })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `ca-sen-${i}`, jurisdiction: 'CA', officialSource: 'sencanada', name: `S ${i}` })),
  ];
  const db = fakeDb({ members, vote_counts: [{ id: 'ca-pm' }], citizen_votes: [{ id: 'v1', politicianId: 'ca-pm' }], bills: [{ id: 'b1', jurisdiction: 'CA' }], ministers: [], department_heads: [{ id: 'd1', jurisdiction: 'CA' }] });
  let guardCalls = 0;
  const { deps, stats } = F.sharedAdminDeps({ getDb: () => db, verifyProject: async () => { guardCalls += 1; return 'civic-voice-5ea94'; } });
  const mp = await mpIngest.readViaAdmin(deps);
  const sen = await senateIngest.readViaAdmin(deps);
  await billIngest.readViaAdmin(deps);
  await ministryIngest.readViaAdmin(deps);
  assert.strictEqual(guardCalls, 1, 'the project guard runs once, before the first read');
  assert.strictEqual(mp.members.length, 9);
  assert.deepStrictEqual(sen.members, mp.members, 'the Senate check reads the same members result');
  // distinct queries: members(CA), vote_counts, citizen_votes, bills(CA), ministers(CA), members(ourcommons), department_heads(CA)
  assert.strictEqual(db.calls.length, 7);
  // hits: Senate members/vote_counts/citizen_votes (3), LEGISinfo vote_counts (1), ministry vote_counts/citizen_votes (2)
  assert.strictEqual(stats.cacheHits, 6);
  // 9 + 1 + 1 + 1 (bills) + 1 (empty ministers) + 6 + 1 = 20 reads; four independent runs would cost 11 + 11 + 2 + 10 = 34
  assert.strictEqual(stats.estimatedReads, 20);
});

test('runCheck: the default runners all use the shared read-only deps (Admin reads, ministry included)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-federal-freshness-check.cjs'), 'utf8');
  for (const m of ['canada-mp-roster-ingest', 'canada-senate-roster-ingest', 'canada-legisinfo-ingest', 'canada-ministry-ingest']) {
    assert.match(src, new RegExp(`require\\('\\./${m}\\.cjs'\\)\\.run\\(\\{[^}]*adminDeps: adminDeps\\(\\)`), m);
  }
  assert.strictEqual((src.match(/adminRead: true/g) || []).length, 3, 'MP, Senate and LEGISinfo use Admin reads (the ministry ingest always does)');
});

test('MP comparison: an official record no longer on the roster is reported (with its voteId), legacy records are not', () => {
  const docs = [{ id: 'ca-mp-1', name: 'A B', riding: 'R1', officialSource: 'ourcommons', voteId: 'ca-mp:a_b' }];
  const members = [
    { id: 'ca-mp-1', name: 'A B', riding: 'R1', officialSource: 'ourcommons', voteId: 'ca-mp:a_b' },
    { id: 'ca-mp-2', name: 'Gone MP', riding: 'R2', officialSource: 'ourcommons', voteId: 'ca-mp:gone_mp' },
    { id: 'gone-mp', name: 'Gone MP', jurisdiction: 'CA' }, // legacy copy: not an official record
  ];
  const cmp = mpIngest.compare({ docs, members, voteCountIds: [], citizenVoteIds: null, legacy: new Map() });
  assert.deepStrictEqual(cmp.proposed.removedFromRoster, [{ id: 'ca-mp-2', name: 'Gone MP', riding: 'R2', voteId: 'ca-mp:gone_mp' }]);
});

test('bill comparison: a stored official bill missing from the feed is reported; a status change shows old and new', () => {
  const doc = { id: 'legisinfo-45-1-c-5', billNumber: 'C-5', officialSource: 'legisinfo', status: 'Royal assent received', statusCategory: 'royal_assent' };
  const stored = [{ ...doc, status: 'At third reading in the Senate', statusCategory: 'in_progress' }, { id: 'legisinfo-45-1-c-8', billNumber: 'C-8', officialSource: 'legisinfo', title: 'T' }, { id: 'ca-bill-c2-2025', jurisdiction: 'CA' }];
  const cmp = billIngest.compare({ docs: [doc], rows: [], storedBills: stored, voteCounts: [] });
  assert.deepStrictEqual(cmp.proposed.update[0].fieldChanges.status, { from: 'At third reading in the Senate', to: 'Royal assent received' });
  assert.deepStrictEqual(cmp.proposed.removedFromSource, [{ id: 'legisinfo-45-1-c-8', billNumber: 'C-8', title: 'T' }]);
  assert.ok(L.OFFICIAL_SOURCE === 'legisinfo');
});

test('the workflow is read-only: scheduled, main only, no writer, no --apply, credentials removed, contents:read', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'federal-freshness-check.yml'), 'utf8');
  assert.match(wf, /schedule:\s*\n\s*#[^\n]*\n\s*- cron: '0 13 \* \* 1'/);
  assert.match(wf, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(wf, /permissions:\s*\n\s*contents: read/);
  assert.match(wf, /node engine\/canada-federal-freshness-check\.cjs --report-dir="\$REPORT_DIR"/);
  assert.ok(!/-write\.cjs|--apply|approved-plan-sha256/.test(wf), 'no writer and no apply in the workflow');
  assert.match(wf, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
  // job-level env must not use step-only contexts (GitHub rejects runner.* there)
  assert.ok(!/^\s{4}env:[\s\S]*?\$\{\{\s*runner\./m.test(wf.split('steps:')[0]));
});

test('the freshness check and the read cache have no Firestore write calls', () => {
  const code = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  const src = code('canada-federal-freshness-check.cjs');
  // the only Firebase module used is the shared credentials helper (firebase-admin-init.cjs), for read-only Admin reads
  assert.ok(!/\.(set|update|create|delete|add|commit)\(|\bbatch\(|require\('firebase-admin'\)|-write\.cjs/.test(src));
  assert.ok(/adminRead: true/.test(src), 'uses read-only Admin reads');
  const cache = code('lib/firestore-read-cache.cjs').replace(/cache\.set\(/g, ''); // the in-memory Map, not Firestore
  assert.ok(!/\.(set|update|create|delete|add|commit|doc)\(|\bbatch\(|firebase-admin/.test(cache));
});

(async () => {
  let passed = 0; let failed = 0;
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + fakes; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
