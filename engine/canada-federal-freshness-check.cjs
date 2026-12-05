/**
 * READ-ONLY federal freshness check: official House of Commons roster and LEGISinfo bills.
 *
 *   node engine/canada-federal-freshness-check.cjs --report-dir=<dir> [--session=45-1]
 *
 * Runs the two existing read-only ingestions (engine/canada-mp-roster-ingest.cjs and engine/canada-legisinfo-ingest.cjs)
 * with read-only Admin credentials (the deployed rules refuse public queries for legacy Canadian bills), and writes one
 * concise change report: additions, removals, changed fields (old -> new) and bill status updates. Each source's full
 * review package, including the plan SHA-256 to approve, is kept in its own sub-folder.
 *
 * It NEVER writes to Firestore and never deletes anything. Applying a change stays a separate, approved step with the
 * existing guarded writers (engine/canada-mp-roster-write.cjs, engine/canada-legisinfo-write.cjs) and the exact plan hash.
 *
 * Exit code: 0 when both checks ran (with or without changes); 1 when a source could not be checked (download, validation
 * or read failure). The report says which.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const MAX_LISTED = 25;

/** Pure: builds the change report from the two run results (or their errors). */
function buildFreshnessReport({ mp, bills, checkedAt }) {
  const mpPart = mp && mp.ok ? (() => {
    const p = mp.result.comparison.proposed;
    return {
      ok: true,
      planSha256: mp.result.planSha,
      sitting: mp.result.docs.length,
      seats: mp.result.comparison.seats,
      additions: p.create.length,
      updates: p.update.map((u) => ({ id: u.id, name: u.name, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields })),
      removedFromRoster: p.removedFromRoster || [],
      conflicts: p.conflicts,
      rejected: mp.result.rejected.length,
      unmappedVoteIds: mp.result.comparison.voteIds.existingUnmapped.map((v) => v.voteId),
    };
  })() : { ok: false, error: mp ? mp.error : 'not run' };

  const billPart = bills && bills.ok ? (() => {
    const p = bills.result.comparison.proposed;
    const updates = p.update.map((u) => ({ id: u.id, billNumber: u.billNumber, fieldChanges: u.fieldChanges || {}, changedFields: u.changedFields }));
    return {
      ok: true,
      planSha256: bills.result.planSha,
      officialBills: bills.result.docs.length,
      additions: p.create,
      updates,
      statusUpdates: updates.filter((u) => u.fieldChanges.status).map((u) => ({ billNumber: u.billNumber, from: u.fieldChanges.status.from, to: u.fieldChanges.status.to })),
      removedFromSource: p.removedFromSource || [],
      conflicts: p.conflicts,
      rejected: bills.result.rejected.length,
    };
  })() : { ok: false, error: bills ? bills.error : 'not run' };

  const changes = (mpPart.ok ? mpPart.additions + mpPart.updates.length + mpPart.removedFromRoster.length : 0)
    + (billPart.ok ? billPart.additions.length + billPart.updates.length + billPart.removedFromSource.length : 0);
  const attention = (mpPart.ok ? mpPart.conflicts.length + mpPart.rejected + mpPart.unmappedVoteIds.length : 1)
    + (billPart.ok ? billPart.conflicts.length + billPart.rejected : 1);
  return { checkedAt, changes, needsAttention: attention > 0, mp: mpPart, bills: billPart };
}

const list = (items, fmt) => {
  if (!items.length) return ['  - none'];
  const shown = items.slice(0, MAX_LISTED).map((x) => `  - ${fmt(x)}`);
  return items.length > MAX_LISTED ? [...shown, `  - … and ${items.length - MAX_LISTED} more (see the JSON report)`] : shown;
};
const fieldText = (fc) => Object.entries(fc).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`).join('; ');

function summaryMarkdown(r) {
  const out = ['# Federal freshness check (read-only)', '', `Checked ${r.checkedAt}. Nothing was written to Firestore; nothing is ever deleted.`, ''];
  out.push(r.changes === 0 && !r.needsAttention ? '**No changes: Firestore matches the official sources.**' : `**${r.changes} change(s) found.${r.needsAttention ? ' Some items need attention (see below).' : ''}** Applying them requires approval of the plan hash with the guarded writer.`, '');
  out.push('## House of Commons roster');
  if (!r.mp.ok) out.push(`Could not be checked: ${r.mp.error}`);
  else {
    out.push(`Sitting MPs ${r.mp.sitting} of ${r.mp.seats.totalSeats} seats (${r.mp.seats.vacant} vacant). Plan SHA-256 \`${r.mp.planSha256}\`.`);
    out.push(`- New MPs (create): ${r.mp.additions}`, '- Changed records:', ...list(r.mp.updates, (u) => `${u.name} (${u.id}): ${fieldText(u.fieldChanges) || u.changedFields.join(', ')}`));
    out.push('- No longer on the roster (reported only, not deleted; votes kept):', ...list(r.mp.removedFromRoster, (m) => `${m.name} (${m.id}, ${m.riding}, voteId ${m.voteId})`));
    if (r.mp.conflicts.length || r.mp.rejected || r.mp.unmappedVoteIds.length) out.push(`- Attention: ${r.mp.conflicts.length} id conflict(s), ${r.mp.rejected} rejected record(s), unmapped vote ids: ${r.mp.unmappedVoteIds.join(', ') || 'none'}`);
  }
  out.push('', '## LEGISinfo bills');
  if (!r.bills.ok) out.push(`Could not be checked: ${r.bills.error}`);
  else {
    out.push(`Official bills in the source: ${r.bills.officialBills}. Plan SHA-256 \`${r.bills.planSha256}\`.`);
    out.push('- New bills (create):', ...list(r.bills.additions, (id) => id));
    out.push('- Status updates:', ...list(r.bills.statusUpdates, (u) => `${u.billNumber}: ${u.from} → ${u.to}`));
    out.push(`- Other changed records: ${r.bills.updates.filter((u) => !u.fieldChanges.status).length}`);
    out.push('- No longer in the source (reported only, not deleted):', ...list(r.bills.removedFromSource, (b) => `${b.billNumber || b.id}`));
    if (r.bills.conflicts.length || r.bills.rejected) out.push(`- Attention: ${r.bills.conflicts.length} id conflict(s), ${r.bills.rejected} rejected bill(s)`);
  }
  return out.join('\n') + '\n';
}

async function runCheck({ reportDir, session = '45-1', now = () => new Date(), runMp, runBills, log = console.log }) {
  const mpRun = runMp || ((dir) => require('./canada-mp-roster-ingest.cjs').run({ reportDir: dir, adminRead: true, log }));
  const billRun = runBills || ((dir) => require('./canada-legisinfo-ingest.cjs').run({ reportDir: dir, session, adminRead: true, log }));
  const settle = async (fn, dir) => { try { return { ok: true, result: await fn(dir) }; } catch (err) { return { ok: false, error: String(err && err.message ? err.message : err).slice(0, 300) }; } };
  fs.mkdirSync(reportDir, { recursive: true });
  const mp = await settle(mpRun, path.join(reportDir, 'mp-roster'));
  const bills = await settle(billRun, path.join(reportDir, 'legisinfo'));
  const report = buildFreshnessReport({ mp, bills, checkedAt: now().toISOString() });
  fs.writeFileSync(path.join(reportDir, 'federal-freshness-report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(reportDir, 'federal-freshness-summary.md'), summaryMarkdown(report));
  log(`freshness check: ${report.changes} change(s); roster ${mp.ok ? 'checked' : 'FAILED'}; bills ${bills.ok ? 'checked' : 'FAILED'}`);
  return report;
}

function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, { values: ['--report-dir', '--session'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required. Nothing was run.');
  return { reportDir: values['--report-dir'], session: values['--session'] || '45-1' };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[federal-freshness] ${err.message}`); process.exit(1); }
  runCheck(args).then((r) => process.exit(r.mp.ok && r.bills.ok ? 0 : 1)).catch((err) => { console.error('[federal-freshness] fatal:', err.message); process.exit(1); });
}

module.exports = { buildFreshnessReport, summaryMarkdown, runCheck, parseArgs };
