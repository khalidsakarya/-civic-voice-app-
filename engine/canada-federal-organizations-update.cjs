/**
 * Refresh of the Canadian federal organizations document (`federal_departments/ca-federal-organizations`) from the
 * Treasury Board of Canada Secretariat's GC InfoBase open data. See engine/lib/canada-federal-organizations.cjs.
 * Workflow: .github/workflows/canada-federal-organizations-update.yml (disabled until CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-organizations-update.cjs [--report-dir=<dir>]
 *       Download, build and validate; compare with the stored document (one read). Nothing is written.
 *   node engine/canada-federal-organizations-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes the document only if its content changed. The FIRST creation requires --approved-sha256 equal to the
 *       content hash in the reviewed check report; later scheduled refreshes do not.
 *
 * Safeguards:
 *   - any source that cannot be read, or a document that fails validation -> nothing written (FAILED), stored data kept;
 *   - the stored document is not one this script manages -> nothing written (BLOCKED);
 *   - organizations disappear in bulk, or the latest Public Accounts year goes backwards -> nothing written (BLOCKED);
 *   - writes only this one document id (full replacement of a document it manages), after a local backup, in a
 *     transaction that re-checks the stored content. Never deletes; reads and writes no other collection.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const O = require('./lib/canada-federal-organizations.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-organizations-update.cjs';
const LIMITS = { maxRemoved: 10, minShareOfStored: 0.9 };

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

const isManaged = (stored) => !!stored && stored.officialSource === O.OFFICIAL_SOURCE && stored.id === O.DOC_ID
  && !!stored.data_refresh && stored.data_refresh.managed_by === MANAGED_BY;

/** create | update | skip_unchanged | refuse_not_managed. Pure. */
function decide(stored, fresh) {
  if (!stored) return 'create';
  if (!isManaged(stored)) return 'refuse_not_managed';
  return O.contentHash(stored) === O.contentHash(fresh) ? 'skip_unchanged' : 'update';
}

/** Reasons a change must not be applied automatically. Pure. */
function safetyBlocks(stored, fresh, diff, limits = LIMITS) {
  const out = [];
  if (!stored || !Array.isArray(stored.organizations)) return out;
  const n = stored.organizations.length;
  if (fresh.organizations.length < Math.floor(n * limits.minShareOfStored)) out.push(`the source lists ${fresh.organizations.length} organizations but ${n} are stored`);
  if (diff.removed.length > limits.maxRemoved) out.push(`${diff.removed.length} organizations would be removed (limit ${limits.maxRemoved})`);
  if (stored.latestPublicAccountsYear && fresh.latestPublicAccountsYear < stored.latestPublicAccountsYear) out.push(`the latest Public Accounts year would go back from ${stored.latestPublicAccountsYear} to ${fresh.latestPublicAccountsYear}`);
  return out;
}

function withProvenance(doc, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, data_refresh: refresh };
  const undef = JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v));
  if (undef.includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-organizations-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => O.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  limits = LIMITS,
  docLimits = O.LIMITS,
  buildOptions = {},
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = {
    mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, content_sha256: null,
    organizations: null, counts: null, years: null, stored_organizations: null, decision: null, diff: null, blocked: [], backups: 0, error: null,
  };
  let db = null;
  let fresh = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official sources; a failure stops the run before Firestore is touched.
    const src = await fetchSources({ log });
    fresh = O.buildDocument({ ...src, retrievedAt: startedAt }, buildOptions);
    const { errors } = O.validateDocument(fresh, docLimits);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.content_sha256 = O.contentHash(fresh);
    r.organizations = fresh.organizations.length;
    r.counts = fresh.counts.byForm;
    r.years = { organizations: fresh.organizationsYear, publicAccounts: fresh.latestPublicAccountsYear, results: fresh.latestResultsYear, plan: fresh.latestPlanYear };

    // 2. The stored document (one read).
    db = getDb();
    if (!db) {
      if (write) throw new Error('no Firebase credentials; nothing written');
      r.status = 'NOT_COMPARED';
      return r;
    }
    r.firebase_project = await verifyProject();
    const ref = db.collection(O.COLLECTION).doc(O.DOC_ID);
    const snap = await ref.get();
    const stored = snap.exists ? snap.data() : null;
    r.stored_organizations = stored && Array.isArray(stored.organizations) ? stored.organizations.length : null;
    r.decision = decide(stored, fresh);
    const diff = O.diffDocuments(stored, fresh);
    r.diff = { added: diff.added, removed: diff.removed, changed: diff.changed.slice(0, 200), changed_count: diff.changed.length, topLevel: diff.topLevel };

    if (r.decision === 'refuse_not_managed') r.blocked.push(`${O.COLLECTION}/${O.DOC_ID} exists but is not managed by this script`);
    r.blocked.push(...safetyBlocks(stored, fresh, diff, limits));
    if (write && r.decision === 'create' && approvedSha256 !== r.content_sha256) r.blocked.push('the first creation needs --approved-sha256 equal to the reviewed content hash');
    if (write && approvedSha256 && approvedSha256 !== r.content_sha256) r.blocked.push(`--approved-sha256 does not equal the content hash ${r.content_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    if (r.decision === 'skip_unchanged') { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backup, then a transaction that re-checks the stored content.
    const beforeHash = stored ? O.contentHash(stored) : null;
    if (stored) { await backupWriter({ collection: O.COLLECTION, docId: O.DOC_ID, data: stored, projectId: r.firebase_project }); r.backups += 1; }
    const fields = withProvenance(fresh, { startedAt, env });
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (r.decision === 'create') {
        if (again.exists) throw new Error('the document appeared after it was compared; not written');
        tx.create(ref, fields);
      } else {
        if (!again.exists || !isManaged(again.data()) || O.contentHash(again.data()) !== beforeHash) throw new Error('the stored document changed after it was compared; not written');
        tx.set(ref, fields);
      }
    });
    r.status = r.decision === 'create' ? 'CREATED' : 'UPDATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 600);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'federal-organizations-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-organizations-summary.md'), renderSummary(r), 'utf8');
    if (fresh) fs.writeFileSync(path.join(reportDir, 'federal-organizations-proposed.json'), `${JSON.stringify(fresh, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  const lines = [
    `## Canadian federal organizations (GC InfoBase): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Content SHA-256 (approve this exact value for the first creation): \`${r.content_sha256 || 'n/a'}\``,
    `- Organizations: ${r.organizations ?? 'n/a'}${r.counts ? ` (${Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''} · stored: ${r.stored_organizations ?? 'none'}`,
    r.years ? `- Years: organizations ${r.years.organizations}; Public Accounts ${r.years.publicAccounts}; results ${r.years.results}; plans ${r.years.plan}` : '- Years: n/a',
    `- Decision: ${r.decision || 'n/a'}`,
  ];
  if (r.diff) {
    lines.push(`- Added ${r.diff.added.length}, removed ${r.diff.removed.length}, changed ${r.diff.changed_count}`);
    r.diff.topLevel.forEach((t) => lines.push(`  - ${t.field}: ${t.from} → ${t.to}`));
    r.diff.added.slice(0, 30).forEach((o) => lines.push(`  - added: ${esc(o.name)}`));
    r.diff.removed.slice(0, 30).forEach((o) => lines.push(`  - removed (kept in history only by the backup): ${esc(o.name)}`));
    r.diff.changed.slice(0, 40).forEach((o) => lines.push(`  - changed: ${esc(o.name)} (${o.fields.join(', ')})`));
  }
  if (r.error) lines.push('', `**${esc(r.error)}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-organizations] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-organizations] ${m}`) }).then((r) => {
    console.log(`[federal-organizations] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, organizations ${r.organizations ?? 'n/a'}, sha256 ${r.content_sha256 || 'n/a'})`);
    if (r.error) console.error(`[federal-organizations] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, LIMITS, parseArgs, isManaged, decide, safetyBlocks, withProvenance, runUpdate, renderSummary };
