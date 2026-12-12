/**
 * Refresh of the House of Commons Question Period document (member_recent_activity/ca-hoc-question-period) from the
 * official Debates (Hansard) XML: Question Period and Members' statements of the 50 most recent sittings, as metadata
 * and links only. See engine/lib/canada-hansard.cjs for sources, speaker matching and what is (not) stored.
 * Workflow: .github/workflows/canada-hansard-update.yml (disabled until CA_HANSARD_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-hansard-update.cjs [--report-dir=<dir>]
 *       Download, build, validate and compare with the stored document (one read). Nothing is written.
 *   node engine/canada-hansard-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes the document only if its content changed. The FIRST import (no stored document) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Safeguards: a page that cannot be read or no longer has the expected structure, a speaker that does not match exactly
 * one Member, or a failed validation -> nothing written (FAILED, no partial update). The stored document is not managed
 * by this script, or a sitting still inside the window would disappear or lose interventions -> nothing written
 * (BLOCKED). Writes only its own document id, after a local backup, in a transaction that re-checks the stored
 * document. Never deletes; the older member_recent_activity records and every other document are never written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./lib/canada-hansard.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-hansard-update.cjs';
const REPORT = 'hansard';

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
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: H.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-hansard-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => H.fetchSources(args),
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
    // 1. The stored document (one read), so older sittings are not downloaded again.
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    let stored = null;
    let ref = null;
    if (db) {
      r.firebase_project = await verifyProject();
      ref = db.collection(H.COLLECTION).doc(H.DOC_ID);
      const snap = await ref.get();
      stored = snap.exists ? snap.data() : null;
    }
    const reuseFrom = stored && H.isManaged(stored, MANAGED_BY) ? stored : null;

    // 2. Official source; a failure stops the run before anything is written.
    const src = await fetchSources({ stored: reuseFrom, log });
    doc = H.buildDocument({ ...src, retrievedAt: startedAt });
    const { errors, warnings } = H.validateDocument(doc);
    r.warnings = warnings;
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.plan_sha256 = H.planHash(doc);
    r.downloads = src.stats || null;
    r.counts = { sittings: doc.sittings.length, question_period_topics: doc.coverage.question_period_topics, statements: doc.coverage.statements, interventions: doc.coverage.interventions, members: doc.coverage.speakers };
    r.coverage = doc.coverage;
    r.document = { id: H.DOC_ID, action: 'unknown', sha256: H.contentHash(doc), bytes: Buffer.byteLength(JSON.stringify(doc)) };
    if (!db) { r.status = 'NOT_COMPARED'; return r; }

    r.document.action = H.decide(stored, doc);
    if (stored && Array.isArray(stored.sittings)) {
      const old = new Set(stored.sittings.map((s) => s.n));
      r.changed = { new_sittings: doc.sittings.filter((s) => !old.has(s.n)).map((s) => s.n) };
    }
    if (stored && !H.isManaged(stored, MANAGED_BY)) r.blocked.push(`${H.COLLECTION}/${H.DOC_ID} exists but is not managed by this script`);
    else r.blocked.push(...H.sittingRegressions(stored, doc));
    if (write && !stored && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    if (r.document.action === 'unchanged') { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backup, then one transaction that re-checks the stored document.
    const before = stored ? H.contentHash(stored) : null;
    if (stored) { await backupWriter({ collection: H.COLLECTION, docId: H.DOC_ID, data: stored, projectId: r.firebase_project }); r.backups = 1; }
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (before === null && again.exists) throw new Error(`${H.DOC_ID} appeared after it was compared; not written`);
      if (before !== null && (!again.exists || !H.isManaged(again.data(), MANAGED_BY) || H.contentHash(again.data()) !== before)) throw new Error(`${H.DOC_ID} changed after it was compared; not written`);
      const fields = withProvenance(doc, { startedAt, env });
      if (before === null) tx.create(ref, fields); else tx.set(ref, fields);
    });
    r.written = 1;
    r.status = stored ? 'UPDATED' : 'CREATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 900);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, `${REPORT}-report.json`), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, `${REPORT}-summary.md`), renderSummary(r), 'utf8');
    if (doc) fs.writeFileSync(path.join(reportDir, `${REPORT}-proposed.json`), `${JSON.stringify(doc, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## House of Commons Question Period: ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.document) lines.push(`- Document \`${H.COLLECTION}/${r.document.id}\`: ${r.document.action}, ${r.document.bytes} bytes`);
  if (r.coverage) {
    const c = r.coverage;
    lines.push(`- Sittings ${c.first ? `${c.first.n} (${c.first.date})` : '?'} to ${c.last ? `${c.last.n} (${c.last.date})` : '?'}: ${c.sittings}; without Question Period: ${c.sittings_without_question_period.length ? c.sittings_without_question_period.join(', ') : 'none'}`);
    lines.push(`- ${c.question_period_topics} Question Period topics, ${c.statements} Members' statements, ${c.interventions} interventions by ${c.speakers} Members`);
  }
  if (r.downloads) lines.push(`- Sittings downloaded: ${r.downloads.downloaded}, reused: ${r.downloads.reused}`);
  if (r.changed) lines.push(`- New sittings since the stored document: ${r.changed.new_sittings.length ? r.changed.new_sittings.join(', ') : 'none'}`);
  if (r.warnings && r.warnings.length) lines.push(`- Warnings: ${r.warnings.join('; ')}`);
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[hansard] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[hansard] ${m}`) }).then((r) => {
    console.log(`[hansard] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[hansard] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, parseArgs, withProvenance, runUpdate, renderSummary };
