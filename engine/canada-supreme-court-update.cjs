/**
 * Refresh of the Supreme Court of Canada document (supreme_court_cases/ca-scc-overview) from the Court's own site:
 * current judges, upcoming hearings and judgments since 2024 (citation, date, dockets, panel, the outcome recorded by the
 * Registry and official links). See engine/lib/canada-supreme-court.cjs for sources and the copyright safeguard.
 * Workflow: .github/workflows/canada-supreme-court-update.yml (disabled until CA_SUPREME_COURT_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-supreme-court-update.cjs [--report-dir=<dir>]
 *       Download, build, validate and compare with the stored document (one read). Nothing is written.
 *   node engine/canada-supreme-court-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes the document only if its content changed. The FIRST import (no stored document) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Safeguards: any page that cannot be read or no longer has the expected structure, an unknown panel abbreviation or a
 * failed validation -> nothing written (FAILED, no partial update). The stored document is not managed by this script,
 * or a judgment already listed would disappear -> nothing written (BLOCKED). Writes only its own document id, after a
 * local backup, in a transaction that re-checks the stored document. Never deletes; the 61 legacy court records
 * (jurisdiction 'CA') and every other document are never written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/canada-supreme-court.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-supreme-court-update.cjs';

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
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: S.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

/** Today's date in Ottawa (hearings that ended before it are left out). */
const ottawaDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-supreme-court-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => S.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = { mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, document: null, counts: null, coverage: null, downloads: null, warnings: [], changed: null, blocked: [], backups: 0, written: 0, error: null };
  let db = null;
  let doc = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. The stored document (one read), so unchanged judgments are not downloaded again.
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    let stored = null;
    let ref = null;
    if (db) {
      r.firebase_project = await verifyProject();
      ref = db.collection(S.COLLECTION).doc(S.DOC_ID);
      const snap = await ref.get();
      stored = snap.exists ? snap.data() : null;
    }
    const reuseFrom = stored && S.isManaged(stored, MANAGED_BY) ? stored : null;

    // 2. Official source; a failure stops the run before anything is written.
    const src = await fetchSources({ stored: reuseFrom, today: ottawaDate(now), log });
    doc = S.buildDocument({ ...src, retrievedAt: startedAt });
    const { errors, warnings } = S.validateDocument(doc);
    r.warnings = warnings;
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.plan_sha256 = S.planHash(doc);
    r.downloads = src.stats || null;
    r.counts = { justices: doc.justices.length, former_justices: doc.former_justices.length, judgments: doc.judgments.length, hearings: doc.hearings.length };
    r.coverage = doc.coverage;
    r.document = { id: S.DOC_ID, action: 'unknown', sha256: S.contentHash(doc), bytes: Buffer.byteLength(JSON.stringify(doc)) };
    if (!db) { r.status = 'NOT_COMPARED'; return r; }

    r.document.action = S.decide(stored, doc);
    if (stored && Array.isArray(stored.judgments)) {
      const old = new Set(stored.judgments.map((j) => j.citation));
      r.changed = { new_judgments: doc.judgments.filter((j) => !old.has(j.citation)).map((j) => j.citation) };
    }
    if (stored && !S.isManaged(stored, MANAGED_BY)) r.blocked.push(`${S.COLLECTION}/${S.DOC_ID} exists but is not managed by this script`);
    else r.blocked.push(...S.judgmentRegressions(stored, doc));
    if (write && !stored && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    if (r.document.action === 'unchanged') { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backup, then one transaction that re-checks the stored document.
    const before = stored ? S.contentHash(stored) : null;
    if (stored) { await backupWriter({ collection: S.COLLECTION, docId: S.DOC_ID, data: stored, projectId: r.firebase_project }); r.backups = 1; }
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (before === null && again.exists) throw new Error(`${S.DOC_ID} appeared after it was compared; not written`);
      if (before !== null && (!again.exists || !S.isManaged(again.data(), MANAGED_BY) || S.contentHash(again.data()) !== before)) throw new Error(`${S.DOC_ID} changed after it was compared; not written`);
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
    fs.writeFileSync(path.join(reportDir, 'supreme-court-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'supreme-court-summary.md'), renderSummary(r), 'utf8');
    if (doc) fs.writeFileSync(path.join(reportDir, 'supreme-court-proposed.json'), `${JSON.stringify(doc, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Supreme Court of Canada: ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.document) lines.push(`- Document \`${S.COLLECTION}/${r.document.id}\`: ${r.document.action}, ${r.document.bytes} bytes`);
  if (r.counts) lines.push(`- ${r.counts.justices} current judges, ${r.counts.former_justices} former judges since ${S.FIRST_YEAR - 1}, ${r.counts.judgments} judgments, ${r.counts.hearings} upcoming hearings`);
  if (r.downloads) lines.push(`- Case in Brief pages: ${r.downloads.pages} (${r.downloads.downloaded} downloaded, ${r.downloads.reused} reused)`);
  if (r.coverage) {
    lines.push(`- Judgments by year: ${Object.entries(r.coverage.judgments_by_year).map(([y, n]) => `${y}: ${n}`).join(', ')}; outcome stated: ${r.coverage.outcomes_stated}; panel recorded: ${r.coverage.panels_recorded}`);
    lines.push(`- Citations without a Case in Brief page: ${Object.entries(r.coverage.citation_gaps).map(([y, g]) => `${y}: ${g.length ? g.join(', ') : 'none'}`).join('; ')}`);
  }
  if (r.changed) lines.push(`- New judgments since the stored document: ${r.changed.new_judgments.length ? r.changed.new_judgments.join(', ') : 'none'}`);
  if (r.warnings && r.warnings.length) lines.push(`- Warnings: ${r.warnings.join('; ')}`);
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[supreme-court] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[supreme-court] ${m}`) }).then((r) => {
    console.log(`[supreme-court] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[supreme-court] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, parseArgs, withProvenance, ottawaDate, runUpdate, renderSummary };
