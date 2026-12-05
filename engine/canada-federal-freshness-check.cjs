/**
 * READ-ONLY federal freshness check: House of Commons roster, Senate roster, LEGISinfo bills and the federal ministry.
 *
 *   node engine/canada-federal-freshness-check.cjs --report-dir=<dir> [--session=45-1]
 *
 * Runs the four existing read-only ingestions (engine/canada-mp-roster-ingest.cjs, engine/canada-senate-roster-ingest.cjs,
 * engine/canada-legisinfo-ingest.cjs, engine/canada-ministry-ingest.cjs) with read-only Admin credentials and writes one
 * concise change report: additions, removals/departures, changed fields (old -> new) and bill status updates. Each source's
 * full review package, including the plan SHA-256 to approve, is kept in its own sub-folder.
 *
 * Low read cost: the ingestions share one per-run query cache (engine/lib/firestore-read-cache.cjs), so a query they have
 * in common (members of Canada, vote_counts, citizen_votes ids) is read once. The report states the reads used.
 * Quota safe: on a Firestore quota error the run stops at once; the remaining sources are reported as not run.
 *
 * It NEVER writes to Firestore and never deletes anything. Applying a change stays a separate, approved step with the
 * existing guarded writers (canada-mp-roster-write.cjs, canada-senate-roster-write.cjs, canada-legisinfo-write.cjs,
 * canada-ministry-write.cjs) and the exact plan hash.
 *
 * Exit code: 0 when all four checks ran (with or without changes); 1 when a source could not be checked (download,
 * validation, read or quota failure). The report says which.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { createReadCache, isQuotaError } = require('./lib/firestore-read-cache.cjs');

const MAX_LISTED = 25;
/** Run order: the Senate check follows the MP check so the shared `members` query is served from the cache. */
const SOURCE_ORDER = ['mp', 'senate', 'bills', 'ministry'];
const SOURCE_DIRS = { mp: 'mp-roster', senate: 'senate-roster', bills: 'legisinfo', ministry: 'ministry' };
const QUOTA_SKIP = 'Not run: the check stopped after a Firestore quota error (nothing was written). Re-run after the daily quota resets.';

const failed = (run) => ({ ok: false, error: run ? run.error : 'not run', ...(run && run.quota ? { quota: true } : {}), ...(run && run.skipped ? { skipped: true } : {}) });

function mpPart(run) {
  if (!run || !run.ok) return failed(run);
  const p = run.result.comparison.proposed;
  return {
    ok: true,
    planSha256: run.result.planSha,
    sitting: run.result.docs.length,
    seats: run.result.comparison.seats,
    additions: p.create.length,
    updates: p.update.map((u) => ({ id: u.id, name: u.name, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields })),
    removedFromRoster: p.removedFromRoster || [],
    conflicts: p.conflicts,
    rejected: run.result.rejected.length,
    unmappedVoteIds: run.result.comparison.voteIds.existingUnmapped.map((v) => v.voteId),
  };
}

function billPart(run) {
  if (!run || !run.ok) return failed(run);
  const p = run.result.comparison.proposed;
  const updates = p.update.map((u) => ({ id: u.id, billNumber: u.billNumber, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields }));
  return {
    ok: true,
    planSha256: run.result.planSha,
    officialBills: run.result.docs.length,
    additions: p.create,
    updates,
    statusUpdates: updates.filter((u) => u.fieldChanges.status).map((u) => ({ billNumber: u.billNumber, from: u.fieldChanges.status.from, to: u.fieldChanges.status.to })),
    removedFromSource: p.removedFromSource || [],
    conflicts: p.conflicts,
    rejected: run.result.rejected.length,
  };
}

function senatePart(run) {
  if (!run || !run.ok) return failed(run);
  const c = run.result.comparison;
  const p = c.proposed;
  return {
    ok: true,
    planSha256: run.result.planSha,
    sitting: run.result.docs.length,
    seats: { totalSeats: c.seats.totalSeats, vacant: c.seats.vacant },
    additions: p.create.length,
    updates: p.update.map((u) => ({ id: u.id, name: u.name, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields })),
    departures: (p.departures || []).map((d) => ({ id: d.id, name: d.name })),
    conflicts: p.conflicts,
    rejected: run.result.rejected.length,
    unmappedVoteIds: c.voteIds.existingUnmapped.map((v) => v.voteId),
    voteIdCollisions: c.voteIds.collisions.length,
  };
}

function ministryPart(run) {
  if (!run || !run.ok) return failed(run);
  const c = run.result.comparison;
  const p = c.proposed;
  return {
    ok: true,
    planSha256: run.result.planSha,
    summary: c.summary,
    additions: p.create,
    updates: p.update.map((u) => ({ id: u.id, name: u.name, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields })),
    departures: (p.departures || []).map((d) => ({ id: d.id, name: d.name })),
    conflicts: p.conflicts,
    strays: p.strays || [],
    rejected: run.result.rejected.length,
    titleWarnings: (run.result.warnings || []).map((w) => ({ name: w.name, message: w.message })),
    memberWarnings: c.memberWarnings || [],
    ministerLikeVoteIds: (c.voteIds && c.voteIds.ministerLikeExisting) || [],
  };
}

/** Pure: builds the change report from the run results (or their errors). */
function buildFreshnessReport({ mp, bills, senate, ministry, checkedAt, reads = null }) {
  const r = { mp: mpPart(mp), senate: senatePart(senate), bills: billPart(bills), ministry: ministryPart(ministry) };
  const changes = (r.mp.ok ? r.mp.additions + r.mp.updates.length + r.mp.removedFromRoster.length : 0)
    + (r.senate.ok ? r.senate.additions + r.senate.updates.length + r.senate.departures.length : 0)
    + (r.bills.ok ? r.bills.additions.length + r.bills.updates.length + r.bills.removedFromSource.length : 0)
    + (r.ministry.ok ? r.ministry.additions.length + r.ministry.updates.length + r.ministry.departures.length : 0);
  const attention = (r.mp.ok ? r.mp.conflicts.length + r.mp.rejected + r.mp.unmappedVoteIds.length : 1)
    + (r.senate.ok ? r.senate.conflicts.length + r.senate.rejected + r.senate.unmappedVoteIds.length + r.senate.voteIdCollisions : 1)
    + (r.bills.ok ? r.bills.conflicts.length + r.bills.rejected : 1)
    + (r.ministry.ok ? r.ministry.conflicts.length + r.ministry.rejected + r.ministry.strays.length + r.ministry.memberWarnings.length + r.ministry.ministerLikeVoteIds.length : 1);
  const stoppedOnQuota = SOURCE_ORDER.some((k) => r[k].quota);
  return { checkedAt, changes, needsAttention: attention > 0, stoppedOnQuota, firestoreReads: reads, ...r };
}

const list = (items, fmt) => {
  if (!items.length) return ['  - none'];
  const shown = items.slice(0, MAX_LISTED).map((x) => `  - ${fmt(x)}`);
  return items.length > MAX_LISTED ? [...shown, `  - … and ${items.length - MAX_LISTED} more (see the JSON report)`] : shown;
};
const fieldText = (fc) => Object.entries(fc).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`).join('; ');
const notChecked = (part) => `${part.skipped ? '' : 'Could not be checked: '}${part.error}`;

function summaryMarkdown(r) {
  const out = ['# Federal freshness check (read-only)', '', `Checked ${r.checkedAt}. Nothing was written to Firestore; nothing is ever deleted.`, ''];
  if (r.stoppedOnQuota) out.push('**Stopped: the Firestore daily read quota is exhausted.** The remaining sources were not checked. Re-run after the quota resets (midnight Pacific).', '');
  out.push(r.changes === 0 && !r.needsAttention ? '**No changes: Firestore matches the official sources.**' : `**${r.changes} change(s) found.${r.needsAttention ? ' Some items need attention (see below).' : ''}** Applying them requires approval of the plan hash with the guarded writer.`, '');
  if (r.firestoreReads) out.push(`Firestore reads (estimate): ${r.firestoreReads.estimatedReads} (${r.firestoreReads.queries} queries; ${r.firestoreReads.cacheHits} repeated queries served from the run cache).`, '');

  out.push('## House of Commons roster');
  if (!r.mp.ok) out.push(notChecked(r.mp));
  else {
    out.push(`Sitting MPs ${r.mp.sitting} of ${r.mp.seats.totalSeats} seats (${r.mp.seats.vacant} vacant). Plan SHA-256 \`${r.mp.planSha256}\`.`);
    out.push(`- New MPs (create): ${r.mp.additions}`, '- Changed records:', ...list(r.mp.updates, (u) => `${u.name} (${u.id}): ${fieldText(u.fieldChanges) || u.changedFields.join(', ')}`));
    out.push('- No longer on the roster (reported only, not deleted; votes kept):', ...list(r.mp.removedFromRoster, (m) => `${m.name} (${m.id}, ${m.riding}, voteId ${m.voteId})`));
    if (r.mp.conflicts.length || r.mp.rejected || r.mp.unmappedVoteIds.length) out.push(`- Attention: ${r.mp.conflicts.length} id conflict(s), ${r.mp.rejected} rejected record(s), unmapped vote ids: ${r.mp.unmappedVoteIds.join(', ') || 'none'}`);
  }

  out.push('', '## Senate of Canada roster');
  if (!r.senate.ok) out.push(notChecked(r.senate));
  else {
    out.push(`Sitting senators ${r.senate.sitting} of ${r.senate.seats.totalSeats} seats (${r.senate.seats.vacant} vacant). Plan SHA-256 \`${r.senate.planSha256}\`.`);
    out.push(`- New senators (create): ${r.senate.additions}`, '- Changed records:', ...list(r.senate.updates, (u) => `${u.name} (${u.id}): ${fieldText(u.fieldChanges) || u.changedFields.join(', ')}`));
    out.push('- No longer on the list (would become status "former"; never deleted; votes kept):', ...list(r.senate.departures, (d) => `${d.name} (${d.id})`));
    if (r.senate.conflicts.length || r.senate.rejected || r.senate.unmappedVoteIds.length || r.senate.voteIdCollisions) out.push(`- Attention: ${r.senate.conflicts.length} id conflict(s), ${r.senate.rejected} rejected record(s), ${r.senate.voteIdCollisions} vote-id collision(s), unmapped vote ids: ${r.senate.unmappedVoteIds.join(', ') || 'none'}`);
  }

  out.push('', '## LEGISinfo bills');
  if (!r.bills.ok) out.push(notChecked(r.bills));
  else {
    out.push(`Official bills in the source: ${r.bills.officialBills}. Plan SHA-256 \`${r.bills.planSha256}\`.`);
    out.push('- New bills (create):', ...list(r.bills.additions, (id) => id));
    out.push('- Status updates:', ...list(r.bills.statusUpdates, (u) => `${u.billNumber}: ${u.from} → ${u.to}`));
    out.push(`- Other changed records: ${r.bills.updates.filter((u) => !u.fieldChanges.status).length}`);
    out.push('- No longer in the source (reported only, not deleted):', ...list(r.bills.removedFromSource, (b) => `${b.billNumber || b.id}`));
    if (r.bills.conflicts.length || r.bills.rejected) out.push(`- Attention: ${r.bills.conflicts.length} id conflict(s), ${r.bills.rejected} rejected bill(s)`);
  }

  out.push('', '## Federal ministry (Cabinet and Secretaries of State)');
  if (!r.ministry.ok) out.push(notChecked(r.ministry));
  else {
    const s = r.ministry.summary;
    out.push(`Ministry ${s.total} (Cabinet ${s.cabinet}, Secretaries of State ${s.secretariesOfState}). Plan SHA-256 \`${r.ministry.planSha256}\`.`);
    out.push('- New ministry members (create):', ...list(r.ministry.additions, (id) => id));
    out.push('- Changed records (titles, roles, order):', ...list(r.ministry.updates, (u) => `${u.name} (${u.id}): ${fieldText(u.fieldChanges) || u.changedFields.join(', ')}`));
    out.push('- No longer in the ministry (would become status "former"; never deleted):', ...list(r.ministry.departures, (d) => `${d.name} (${d.id})`));
    out.push('- Title notes (House title not part of the pm.gc.ca title; both stored):', ...list(r.ministry.titleWarnings, (w) => w.name));
    if (r.ministry.conflicts.length || r.ministry.rejected || r.ministry.strays.length || r.ministry.memberWarnings.length || r.ministry.ministerLikeVoteIds.length) out.push(`- Attention: ${r.ministry.conflicts.length} conflict(s), ${r.ministry.rejected} rejected, ${r.ministry.strays.length} stray document(s), ${r.ministry.memberWarnings.length} MP-record warning(s), minister-like vote ids: ${r.ministry.ministerLikeVoteIds.join(', ') || 'none'}`);
  }
  return out.join('\n') + '\n';
}

/** One shared, read-only Admin dependency set for all ingestions: cached queries and a project guard run once. */
function sharedAdminDeps({ getDb, verifyProject }) {
  const db = getDb();
  if (!db) throw new Error('Firebase credentials are needed for the read-only comparison.');
  const cached = createReadCache(db);
  let verified = null;
  return { stats: cached.stats, deps: { getDb: () => cached.db, verifyProject: () => (verified = verified || verifyProject()) } };
}

async function runCheck({ reportDir, session = '45-1', now = () => new Date(), runMp, runBills, runSenate, runMinistry, getDb, verifyProject, log = console.log }) {
  let shared = null;
  const adminDeps = () => {
    if (!shared) {
      shared = sharedAdminDeps({
        getDb: getDb || require('./firebase-admin-init.cjs').tryGetFirestore,
        verifyProject: verifyProject || require('./lib/firestore-project-guard.cjs').verifyFirestoreProject,
      });
    }
    return shared.deps;
  };
  const runners = {
    mp: runMp || ((dir) => require('./canada-mp-roster-ingest.cjs').run({ reportDir: dir, adminRead: true, adminDeps: adminDeps(), log })),
    senate: runSenate || ((dir) => require('./canada-senate-roster-ingest.cjs').run({ reportDir: dir, adminRead: true, adminDeps: adminDeps(), log })),
    bills: runBills || ((dir) => require('./canada-legisinfo-ingest.cjs').run({ reportDir: dir, session, adminRead: true, adminDeps: adminDeps(), log })),
    ministry: runMinistry || ((dir) => require('./canada-ministry-ingest.cjs').run({ reportDir: dir, adminDeps: adminDeps(), log })),
  };
  fs.mkdirSync(reportDir, { recursive: true });
  const results = {};
  let quotaStop = false;
  for (const key of SOURCE_ORDER) {
    if (quotaStop) { results[key] = { ok: false, skipped: true, error: QUOTA_SKIP }; continue; }
    try {
      results[key] = { ok: true, result: await runners[key](path.join(reportDir, SOURCE_DIRS[key])) };
    } catch (err) {
      const quota = isQuotaError(err);
      if (quota) quotaStop = true;
      results[key] = { ok: false, quota, error: String(err && err.message ? err.message : err).slice(0, 300) };
    }
  }
  const reads = shared ? { ...shared.stats } : null;
  const report = buildFreshnessReport({ ...results, checkedAt: now().toISOString(), reads });
  fs.writeFileSync(path.join(reportDir, 'federal-freshness-report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(reportDir, 'federal-freshness-summary.md'), summaryMarkdown(report));
  const state = SOURCE_ORDER.map((k) => `${k} ${report[k].ok ? 'checked' : report[k].skipped ? 'not run' : 'FAILED'}`).join('; ');
  log(`freshness check: ${report.changes} change(s); ${state}${reads ? `; Firestore reads ~${reads.estimatedReads}` : ''}${quotaStop ? '; STOPPED on Firestore quota' : ''}`);
  return report;
}

const allChecked = (r) => SOURCE_ORDER.every((k) => r[k].ok);

function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, { values: ['--report-dir', '--session'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required. Nothing was run.');
  return { reportDir: values['--report-dir'], session: values['--session'] || '45-1' };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[federal-freshness] ${err.message}`); process.exit(1); }
  runCheck(args).then((r) => process.exit(allChecked(r) ? 0 : 1)).catch((err) => { console.error('[federal-freshness] fatal:', err.message); process.exit(1); });
}

module.exports = { SOURCE_ORDER, buildFreshnessReport, summaryMarkdown, sharedAdminDeps, runCheck, allChecked, parseArgs };
