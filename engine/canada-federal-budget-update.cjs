/**
 * Refresh of the Budget Distribution documents of Canadian federal organizations (federal_departments:
 * ca-federal-budget-summary and ca-federal-budget-<fy>) from the Treasury Board of Canada Secretariat's GC InfoBase open
 * data. See engine/lib/canada-federal-budget.cjs.
 * Workflow: .github/workflows/canada-federal-budget-update.yml (disabled until CA_BUDGET_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-budget-update.cjs [--report-dir=<dir>]
 *       Download, build, validate and reconcile; compare with the stored documents (one read per document, plus one
 *       read of the organization profiles document to confirm the organization ids). Nothing is written.
 *   node engine/canada-federal-budget-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes only the documents whose content changed. The FIRST import (no stored summary) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Safeguards:
 *   - any source that cannot be read completely, or documents that fail validation -> nothing written (FAILED);
 *   - a target document exists but is not managed by this script -> nothing written (BLOCKED);
 *   - the latest Public Accounts year goes backwards, a stored year inside the window disappears, or a year loses more
 *     than 10 % of its organizations with figures -> nothing written (BLOCKED);
 *   - writes only its own document ids, after a local backup of each document it replaces, in one transaction that
 *     re-checks every stored document. Never deletes. The organization profiles document, ministry polls, legacy
 *     Canadian records and Government Contracts are never written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('./lib/canada-federal-budget.cjs');
const O = require('./lib/canada-federal-organizations.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-budget-update.cjs';
const PROFILES_MANAGED_BY = 'civic-voice-app engine/canada-federal-organizations-update.cjs';
const LIMITS = { minCoverageShare: 0.9 };

function parseArgs(argv) {
  const out = { write: false, reportDir: null, approvedSha256: null };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--approved-sha256' && /^[0-9a-f]{64}$/.test(val)) out.approvedSha256 = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --approved-sha256=<64 hex>, --report-dir=<dir>)`);
  }
  if (out.approvedSha256 && !out.write) throw new Error('--approved-sha256 is only meaningful with --write');
  return out;
}

/** Reasons a refresh must not be applied automatically. Pure. */
function safetyBlocks(storedSummary, summary, limits = LIMITS) {
  const out = [];
  if (!storedSummary || !Array.isArray(storedSummary.years)) return out;
  if (storedSummary.latestActualYear && summary.latestActualYear < storedSummary.latestActualYear) out.push(`the latest Public Accounts year would go back from ${storedSummary.latestActualYear} to ${summary.latestActualYear}`);
  const fresh = new Map(summary.years.map((y) => [y.fy, y]));
  const oldest = summary.years.map((y) => y.fy).sort()[0];
  for (const old of storedSummary.years) {
    const now = fresh.get(old.fy);
    if (!now) { if (old.fy >= oldest) out.push(`fiscal year ${old.fy} would disappear`); continue; }
    for (const f of ['withPublicAccounts', 'withStandardObjects', 'withProgramsActual', 'withProgramsPlanned']) {
      if (typeof old[f] === 'number' && now[f] < Math.floor(old[f] * limits.minCoverageShare)) out.push(`${old.fy}: ${f} would drop from ${old[f]} to ${now[f]}`);
    }
  }
  return out;
}

function withProvenance(data, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: B.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-budget-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => B.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  limits = LIMITS,
  docLimits = B.LIMITS,
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = {
    mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null,
    years: null, documents: [], profiles: null, build: null, blocked: [], backups: 0, written: 0, error: null,
  };
  let db = null;
  let docs = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official sources; a failure stops the run before Firestore is touched.
    const src = await fetchSources({ log });
    docs = B.buildDocuments({ ...src, retrievedAt: startedAt });
    r.build = docs.report;
    const { errors } = B.validateDocuments(docs, docLimits);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    const all = [{ id: B.SUMMARY_ID, data: docs.summary }, ...docs.years];
    r.plan_sha256 = B.planHash(all);
    r.years = docs.summary.years.map(({ sha256, ...y }) => y);

    // 2. Stored documents: the organization profiles (ids only), the summary, then each year document.
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (!db) { r.status = 'NOT_COMPARED'; r.documents = all.map((d) => ({ id: d.id, action: 'unknown', sha256: B.contentHash(d.data), bytes: Buffer.byteLength(JSON.stringify(d.data)) })); return r; }
    r.firebase_project = await verifyProject();
    const col = db.collection(B.COLLECTION);
    const prof = await col.doc(O.DOC_ID).get();
    const profiles = prof.exists ? prof.data() : null;
    const profileIds = profiles && profiles.data_refresh && profiles.data_refresh.managed_by === PROFILES_MANAGED_BY && Array.isArray(profiles.organizations)
      ? new Set(profiles.organizations.map((o) => o.orgId)) : null;
    const budgetIds = new Set(docs.years.flatMap((d) => d.data.organizations.map((o) => o.orgId)));
    r.profiles = profileIds
      ? { organizations: profileIds.size, withBudgetData: [...profileIds].filter((id) => budgetIds.has(id)).length, budgetIdsNotInProfiles: [...budgetIds].filter((id) => !profileIds.has(id)) }
      : { organizations: null, note: 'the organization profiles document is missing or not managed; ids not cross-checked' };

    const s = await col.doc(B.SUMMARY_ID).get();
    const storedSummary = s.exists ? s.data() : null;
    const stored = new Map([[B.SUMMARY_ID, storedSummary]]);
    for (const d of docs.years) { const x = await col.doc(d.id).get(); stored.set(d.id, x.exists ? x.data() : null); }
    r.documents = all.map((d) => ({ id: d.id, action: B.decide(stored.get(d.id), d.data), sha256: B.contentHash(d.data), bytes: Buffer.byteLength(JSON.stringify(d.data)) }));

    for (const d of all) { const x = stored.get(d.id); if (x && !B.isManaged(x, MANAGED_BY)) r.blocked.push(`${B.COLLECTION}/${d.id} exists but is not managed by this script`); }
    r.blocked.push(...safetyBlocks(storedSummary && B.isManaged(storedSummary, MANAGED_BY) ? storedSummary : null, docs.summary, limits));
    if (write && !storedSummary && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    const changed = all.filter((d) => r.documents.find((x) => x.id === d.id).action !== 'unchanged');
    if (!changed.length) { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backups, then one transaction that re-checks every stored document it replaces or creates.
    const before = new Map(changed.map((d) => [d.id, stored.get(d.id) ? B.contentHash(stored.get(d.id)) : null]));
    for (const d of changed) {
      const x = stored.get(d.id);
      if (x) { await backupWriter({ collection: B.COLLECTION, docId: d.id, data: x, projectId: r.firebase_project }); r.backups += 1; }
    }
    await db.runTransaction(async (tx) => {
      const again = [];
      for (const d of changed) again.push(await tx.get(col.doc(d.id)));
      changed.forEach((d, i) => {
        const snap = again[i];
        const was = before.get(d.id);
        if (was === null && snap.exists) throw new Error(`${d.id} appeared after it was compared; not written`);
        if (was !== null && (!snap.exists || !B.isManaged(snap.data(), MANAGED_BY) || B.contentHash(snap.data()) !== was)) throw new Error(`${d.id} changed after it was compared; not written`);
      });
      changed.forEach((d) => {
        const fields = withProvenance(d.data, { startedAt, env });
        if (before.get(d.id) === null) tx.create(col.doc(d.id), fields); else tx.set(col.doc(d.id), fields);
      });
    });
    r.written = changed.length;
    r.status = storedSummary ? 'UPDATED' : 'CREATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 600);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'federal-budget-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-budget-summary.md'), renderSummary(r), 'utf8');
    if (docs) fs.writeFileSync(path.join(reportDir, 'federal-budget-proposed.json'), `${JSON.stringify({ summary: docs.summary, years: docs.years }, null, 1)}\n`, 'utf8');
  }
  return r;
}

const money = (n) => (typeof n === 'number' ? `$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'n/a');

function renderSummary(r) {
  const lines = [
    `## Canadian federal Budget Distribution (GC InfoBase): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.profiles) lines.push(`- Organization profiles: ${r.profiles.organizations ?? 'not cross-checked'}${r.profiles.withBudgetData != null ? `, ${r.profiles.withBudgetData} with budget data, budget ids not in profiles: ${JSON.stringify(r.profiles.budgetIdsNotInProfiles)}` : ''}`);
  (r.years || []).forEach((y) => {
    const rc = y.reconciliation;
    lines.push(`- FY ${y.fy}: ${y.organizations} organizations (Public Accounts ${y.withPublicAccounts}, standard objects ${y.withStandardObjects}, program actuals ${y.withProgramsActual}, program plans ${y.withProgramsPlanned}). `
      + `Authorities ${money(y.totals.authorities)}; expenditures ${money(y.totals.expenditures)}; standard objects (net) ${money(y.totals.standardObjectsNet)}; program actuals ${money(y.totals.programsActual)}; program plans ${money(y.totals.programsPlanned)}.`
      + (y.withPublicAccounts ? ` Reconciled to Public Accounts: standard objects ${rc.standardObjects.reconciled}/${y.withPublicAccounts} (differing ${rc.standardObjects.differing.length}, no breakdown ${rc.standardObjects.withoutBreakdown.length}); program actuals ${rc.programsActual.reconciled}/${y.withPublicAccounts} (differing ${rc.programsActual.differing.length}, no breakdown ${rc.programsActual.withoutBreakdown.length}).` : ''));
  });
  if (r.documents.length) lines.push('', '| Document | Action | Bytes |', '|---|---|---|', ...r.documents.map((d) => `| ${d.id} | ${d.action} | ${d.bytes ?? ''} |`));
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-budget] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-budget] ${m}`) }).then((r) => {
    console.log(`[federal-budget] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[federal-budget] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, LIMITS, parseArgs, safetyBlocks, withProvenance, runUpdate, renderSummary };
