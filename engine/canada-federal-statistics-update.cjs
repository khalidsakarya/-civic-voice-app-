/**
 * Refresh of Canadian Government Statistics (federal_departments/ca-federal-statistics) from Statistics Canada:
 * 14 national indicators from 13 tables. See engine/lib/canada-federal-statistics.cjs for the indicator list.
 * The national unemployment rate keeps its own record and updater (engine/canada-federal-unemployment-update.cjs).
 * Workflow: .github/workflows/canada-federal-statistics-update.yml (disabled until CA_STATISTICS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-statistics-update.cjs [--report-dir=<dir>]
 *       Two Statistics Canada requests; build, validate and compare with the stored document (one read). Nothing is written.
 *   node engine/canada-federal-statistics-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes the document only if its content changed. The FIRST import (no stored document) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Indicators are released monthly, quarterly, annually or occasionally; one run refreshes all of them together and
 * writes only when at least one published value, period or note changed. Safeguards: any indicator that cannot be
 * read, a changed table, series, unit or scale, or a value that fails validation -> nothing written (FAILED, no
 * partial update); the stored document is not managed by this script, or any indicator's latest reference period would
 * go backwards -> nothing written (BLOCKED). Writes only its own document id, after a local backup, in a transaction
 * that re-checks the stored document. Never deletes; never writes any other document (social_stats is not touched).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/canada-federal-statistics.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-statistics-update.cjs';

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

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-statistics-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => S.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = { mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, document: null, indicators: null, changed: null, blocked: [], backups: 0, written: 0, error: null };
  let db = null;
  let doc = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official source; a failure stops the run before Firestore is touched.
    const src = await fetchSources({ log });
    doc = S.buildDocument({ ...src, retrievedAt: startedAt });
    const { errors } = S.validateDocument(doc);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.plan_sha256 = S.planHash(doc);
    r.indicators = doc.indicators.map((x) => ({ key: x.key, table: x.source.table, frequency: x.frequency, period: x.latest.label, value: x.latest.value, status: x.latest.status, released: x.latest.released, observations: x.observations.length }));
    r.document = { id: S.DOC_ID, action: 'unknown', sha256: S.contentHash(doc), bytes: Buffer.byteLength(JSON.stringify(doc)) };

    // 2. The stored document (one read).
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (!db) { r.status = 'NOT_COMPARED'; return r; }
    r.firebase_project = await verifyProject();
    const ref = db.collection(S.COLLECTION).doc(S.DOC_ID);
    const snap = await ref.get();
    const stored = snap.exists ? snap.data() : null;
    r.document.action = S.decide(stored, doc);
    if (stored && Array.isArray(stored.indicators)) {
      const old = new Map(stored.indicators.map((x) => [x.key, JSON.stringify(x)]));
      r.changed = doc.indicators.filter((x) => old.get(x.key) !== JSON.stringify(x)).map((x) => x.key);
    }

    if (stored && !S.isManaged(stored, MANAGED_BY)) r.blocked.push(`${S.COLLECTION}/${S.DOC_ID} exists but is not managed by this script`);
    else r.blocked.push(...S.periodRegressions(stored, doc));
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
    fs.writeFileSync(path.join(reportDir, 'federal-statistics-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-statistics-summary.md'), renderSummary(r), 'utf8');
    if (doc) fs.writeFileSync(path.join(reportDir, 'federal-statistics-proposed.json'), `${JSON.stringify(doc, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Canadian Government Statistics (Statistics Canada): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.document) lines.push(`- Document \`${S.COLLECTION}/${r.document.id}\`: ${r.document.action}, ${r.document.bytes} bytes`);
  if (r.changed) lines.push(`- Indicators changed since the stored document: ${r.changed.length ? r.changed.join(', ') : 'none'}`);
  if (r.indicators) {
    lines.push('', '| Indicator | Table | Frequency | Latest period | Value | Status | Released |', '|---|---|---|---|---|---|---|');
    r.indicators.forEach((x) => lines.push(`| ${x.key} | ${x.table} | ${x.frequency} | ${x.period} | ${x.value} | ${x.status || 'final'} | ${x.released} |`));
  }
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-statistics] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-statistics] ${m}`) }).then((r) => {
    console.log(`[federal-statistics] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[federal-statistics] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, parseArgs, withProvenance, runUpdate, renderSummary };
