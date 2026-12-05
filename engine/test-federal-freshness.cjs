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

const mpResult = (proposed, extra = {}) => ({ planSha: 'a'.repeat(64), docs: new Array(336), rejected: [], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], removedFromRoster: [], ...proposed }, seats: { totalSeats: 343, vacant: 7 }, voteIds: { existingUnmapped: [] } }, ...extra });
const billResult = (proposed) => ({ planSha: 'b'.repeat(64), docs: new Array(205), rejected: [], comparison: { proposed: { create: [], update: [], unchanged: [], conflicts: [], removedFromSource: [], ...proposed } } });

test('no changes: the report says Firestore matches the sources', () => {
  const r = F.buildFreshnessReport({ mp: { ok: true, result: mpResult({}) }, bills: { ok: true, result: billResult({}) }, checkedAt: 't' });
  assert.strictEqual(r.changes, 0);
  assert.strictEqual(r.needsAttention, false);
  assert.match(F.summaryMarkdown(r), /No changes: Firestore matches the official sources/);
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
  const r = F.buildFreshnessReport({ mp: { ok: true, result: mp }, bills: { ok: true, result: bills }, checkedAt: 't' });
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
  const r = F.buildFreshnessReport({ mp: { ok: false, error: 'HTTP 503' }, bills: { ok: true, result: billResult({}) }, checkedAt: 't' });
  assert.strictEqual(r.mp.ok, false);
  assert.strictEqual(r.needsAttention, true);
  assert.match(F.summaryMarkdown(r), /Could not be checked: HTTP 503/);
});

test('runCheck writes the report and both packages, and keeps running when one source fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-'));
  try {
    const r = await F.runCheck({ reportDir: dir, runMp: async () => { throw new Error('roster down'); }, runBills: async () => billResult({}), log: () => {} });
    assert.strictEqual(r.bills.ok, true);
    assert.strictEqual(r.mp.ok, false);
    for (const f of ['federal-freshness-report.json', 'federal-freshness-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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
  assert.ok(!/canada-(mp-roster|legisinfo)-write\.cjs|--apply|approved-plan-sha256/.test(wf), 'no writer and no apply in the workflow');
  assert.match(wf, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
  // job-level env must not use step-only contexts (GitHub rejects runner.* there)
  assert.ok(!/^\s{4}env:[\s\S]*?\$\{\{\s*runner\./m.test(wf.split('steps:')[0]));
});

test('the freshness check itself has no Firestore write calls', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-federal-freshness-check.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.(set|update|create|delete|add|commit)\(|\bbatch\(|firebase-admin|-write\.cjs/.test(src));
  assert.ok(/adminRead: true/.test(src), 'uses read-only Admin reads');
});

(async () => {
  let passed = 0; let failed = 0;
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + fakes; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
