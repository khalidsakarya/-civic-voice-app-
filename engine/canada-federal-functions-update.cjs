/**
 * Refresh of federal government spending by purpose (federal_departments/ca-federal-spending-by-function) from
 * Statistics Canada table 10-10-0024-01, federal government component. See engine/lib/canada-federal-functions.cjs.
 * Workflow: .github/workflows/canada-federal-functions-update.yml (disabled until CA_FUNCTIONS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-functions-update.cjs [--report-dir=<dir>]
 *       Two Statistics Canada requests; build, validate and compare with the stored document (one read). Nothing is written.
 *   node engine/canada-federal-functions-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes the document only if its content changed. The FIRST import (no stored document) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Safeguards: a source that cannot be read, a changed table, unit or classification, or a document that fails
 * validation -> nothing written (FAILED); the stored document is not managed by this script, or the latest reference
 * year would go backwards -> nothing written (BLOCKED). Writes only its own document id, after a local backup, in a
 * transaction that re-checks the stored document. Never deletes; never writes any other document.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./lib/canada-federal-functions.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-functions-update.cjs';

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

function withProvenance(data, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: F.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-functions-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => F.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = { mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, document: null, years: null, blocked: [], backups: 0, written: 0, error: null };
  let db = null;
  let doc = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official source; a failure stops the run before Firestore is touched.
    const src = await fetchSources({ log });
    doc = F.buildDocument({ ...src, retrievedAt: startedAt });
    const { errors } = F.validateDocument(doc);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.plan_sha256 = F.planHash(doc);
    r.years = doc.years.map((y) => ({ referenceYear: y.referenceYear, fy: y.fy, status: y.status, released: y.released, functions: Object.fromEntries(y.functions.map((f) => [f.name, f.value])) }));
    r.document = { id: F.DOC_ID, action: 'unknown', sha256: F.contentHash(doc), bytes: Buffer.byteLength(JSON.stringify(doc)) };

    // 2. The stored document (one read).
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (!db) { r.status = 'NOT_COMPARED'; return r; }
    r.firebase_project = await verifyProject();
    const ref = db.collection(F.COLLECTION).doc(F.DOC_ID);
    const snap = await ref.get();
    const stored = snap.exists ? snap.data() : null;
    r.document.action = F.decide(stored, doc);

    if (stored && !F.isManaged(stored, MANAGED_BY)) r.blocked.push(`${F.COLLECTION}/${F.DOC_ID} exists but is not managed by this script`);
    else if (stored && Number.isInteger(stored.latestReferenceYear) && doc.latestReferenceYear < stored.latestReferenceYear) r.blocked.push(`the latest reference year would go back from ${stored.latestReferenceYear} to ${doc.latestReferenceYear}`);
    if (write && !stored && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    if (r.document.action === 'unchanged') { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backup, then one transaction that re-checks the stored document.
    const before = stored ? F.contentHash(stored) : null;
    if (stored) { await backupWriter({ collection: F.COLLECTION, docId: F.DOC_ID, data: stored, projectId: r.firebase_project }); r.backups = 1; }
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (before === null && again.exists) throw new Error(`${F.DOC_ID} appeared after it was compared; not written`);
      if (before !== null && (!again.exists || !F.isManaged(again.data(), MANAGED_BY) || F.contentHash(again.data()) !== before)) throw new Error(`${F.DOC_ID} changed after it was compared; not written`);
      const fields = withProvenance(doc, { startedAt, env });
      if (before === null) tx.create(ref, fields); else tx.set(ref, fields);
    });
    r.written = 1;
    r.status = stored ? 'UPDATED' : 'CREATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 600);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'federal-functions-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-functions-summary.md'), renderSummary(r), 'utf8');
    if (doc) fs.writeFileSync(path.join(reportDir, 'federal-functions-proposed.json'), `${JSON.stringify(doc, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Federal spending by purpose (Statistics Canada 10-10-0024-01): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.document) lines.push(`- Document \`${F.COLLECTION}/${r.document.id}\`: ${r.document.action}, ${r.document.bytes} bytes`);
  (r.years || []).forEach((y) => lines.push(`- Reference year ${y.referenceYear} (fiscal year ${y.fy}${y.status ? `, ${y.status}` : ''}, released ${y.released}): ${Object.entries(y.functions).map(([k, v]) => `${k} ${v.toLocaleString('en-CA')}`).join('; ')} (millions of dollars)`));
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-functions] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-functions] ${m}`) }).then((r) => {
    console.log(`[federal-functions] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[federal-functions] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, parseArgs, withProvenance, runUpdate, renderSummary };
