/**
 * Refresh of the Canadian official news document (news_alerts/ca-official-news): Canada.ca news releases and
 * statements, Office of the Prime Minister news releases and statements, and Canada Gazette Part I and II issues. See
 * engine/lib/canada-official-news.cjs for sources, terms and what is (not) stored. Workflow:
 * .github/workflows/canada-official-news-update.yml (disabled until CA_NEWS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-official-news-update.cjs [--report-dir=<dir>]
 *       Download, build, validate and compare with the stored document (one read). Nothing is written. The report
 *       directory receives official-news-proposed.json and its plan hash.
 *   node engine/canada-official-news-update.cjs --write --plan=<official-news-proposed.json> --approved-sha256=<hash> [--report-dir=<dir>]
 *       FIRST IMPORT ONLY (no stored document): writes exactly the reviewed snapshot; nothing is downloaded (news changes
 *       every hour, so a new download could never match the reviewed hash). The snapshot must validate, have that plan
 *       hash, and be at most 72 hours old.
 *   node engine/canada-official-news-update.cjs --write [--report-dir=<dir>]
 *       Later refreshes of the managed document: download, validate, write only if the content changed.
 *
 * Safeguards: a feed that cannot be read, redirects off its official host or no longer has the expected structure, an
 * item with a bad link or date, too few or too many items, a stale source, or a document too large -> nothing written
 * (FAILED). The stored document is not managed by this script, or most items (or most of one source) would disappear ->
 * nothing written (BLOCKED). Writes only its own document id, after a local backup, in a transaction that re-checks the
 * stored document. Never deletes; the legacy AI-enriched news_alerts records are never read or written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const N = require('./lib/canada-official-news.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-official-news-update.cjs';
const REPORT = 'official-news';
const PLAN_MAX_AGE_MS = 72 * 60 * 60 * 1000;

function parseArgs(argv) {
  const out = { write: false, reportDir: null, approvedSha256: null, plan: null };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--plan' && val) out.plan = path.resolve(val);
    else if (key === '--approved-sha256' && /^[0-9a-f]{64}$/.test(val)) out.approvedSha256 = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --plan=<file>, --approved-sha256=<64 hex>, --report-dir=<dir>)`);
  }
  if ((out.approvedSha256 || out.plan) && !out.write) throw new Error('--plan and --approved-sha256 are only meaningful with --write');
  if (!!out.approvedSha256 !== !!out.plan) throw new Error('the first import needs both --plan and --approved-sha256');
  return out;
}

function withProvenance(data, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: N.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

/** The reviewed snapshot for the first import: the proposed document exactly as the check run saved it. */
function loadPlan(file, { now }) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!doc || typeof doc !== 'object' || doc.data_refresh || doc.kind !== N.KIND) throw new Error('--plan is not a proposed official news document');
  const at = Date.parse(doc.data_source_retrieved_at || '');
  if (!Number.isFinite(at) || now.getTime() - at > PLAN_MAX_AGE_MS || at > now.getTime() + 60000) throw new Error(`--plan was retrieved at ${doc.data_source_retrieved_at}; the first import needs a snapshot at most 72 hours old`);
  return doc;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  plan = null,
  reportDir = path.join(os.tmpdir(), 'cv-official-news-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => N.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = { mode: write ? (plan ? 'first-import' : 'write') : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, document: null, coverage: null, dropped: null, downloads: null, warnings: [], changed: null, blocked: [], backups: 0, written: 0, error: null };
  let db = null;
  let doc = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. The stored document (one read).
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    let stored = null;
    let ref = null;
    if (db) {
      r.firebase_project = await verifyProject();
      ref = db.collection(N.COLLECTION).doc(N.DOC_ID);
      const snap = await ref.get();
      stored = snap.exists ? snap.data() : null;
    }

    // 2. The document: the reviewed snapshot (first import) or a fresh download. A failure stops the run here.
    if (plan) {
      doc = loadPlan(plan, { now });
    } else {
      const src = await fetchSources({ now, log });
      const built = N.buildDocument({ items: src.items, retrievedAt: startedAt });
      doc = built.doc;
      r.dropped = { future: built.dropped.future.length, outside_window: built.dropped.outside_window, duplicate_url: built.dropped.duplicate_url, duplicate_title: built.dropped.duplicate_title };
      r.downloads = src.stats || null;
      if (built.dropped.future.length) r.warnings.push(`${built.dropped.future.length} item(s) dated after retrieval were left out: ${built.dropped.future.slice(0, 3).join(', ')}`);
      if (src.stats && src.stats.gazette_link_corrections && src.stats.gazette_link_corrections.length) r.warnings.push(...src.stats.gazette_link_corrections.map((n) => `Canada Gazette feed link corrected: ${n}`));
      if (src.stats && src.stats.pmo_path_date_mismatches) r.warnings.push(`${src.stats.pmo_path_date_mismatches} pm.gc.ca item(s) have a page-address date different from the release date (the release date is used)`);
    }
    const { errors, warnings } = N.validateDocument(doc);
    r.warnings.push(...warnings);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.plan_sha256 = N.planHash(doc);
    r.coverage = doc.coverage;
    r.document = { id: N.DOC_ID, action: 'unknown', sha256: N.contentHash(doc), bytes: Buffer.byteLength(JSON.stringify(doc)), retrieved_at: doc.data_source_retrieved_at };
    if (!db) { r.status = 'NOT_COMPARED'; return r; }

    r.document.action = N.decide(stored, doc);
    if (stored && Array.isArray(stored.items)) {
      const old = new Set(stored.items.map((i) => i.id));
      const fresh = new Set(doc.items.map((i) => i.id));
      r.changed = { new_items: [...fresh].filter((x) => !old.has(x)).length, left_window: [...old].filter((x) => !fresh.has(x)).length };
    }
    if (stored && !N.isManaged(stored, MANAGED_BY)) r.blocked.push(`${N.COLLECTION}/${N.DOC_ID} exists but is not managed by this script`);
    else r.blocked.push(...N.regressions(stored, doc));
    if (write && !stored && !plan) r.blocked.push('the first import needs --plan=<reviewed official-news-proposed.json> and --approved-sha256');
    if (write && plan && stored) r.blocked.push('--plan is only for the first import; the document already exists');
    if (write && plan && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    if (r.document.action === 'unchanged') { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backup, then one transaction that re-checks the stored document.
    const before = stored ? N.contentHash(stored) : null;
    if (stored) { await backupWriter({ collection: N.COLLECTION, docId: N.DOC_ID, data: stored, projectId: r.firebase_project }); r.backups = 1; }
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (before === null && again.exists) throw new Error(`${N.DOC_ID} appeared after it was compared; not written`);
      if (before !== null && (!again.exists || !N.isManaged(again.data(), MANAGED_BY) || N.contentHash(again.data()) !== before)) throw new Error(`${N.DOC_ID} changed after it was compared; not written`);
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
    if (doc && !plan) fs.writeFileSync(path.join(reportDir, `${REPORT}-proposed.json`), `${JSON.stringify(doc, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Canadian official news: ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (for the first import, approve this value together with official-news-proposed.json): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.document) lines.push(`- Document \`${N.COLLECTION}/${r.document.id}\`: ${r.document.action}, ${r.document.bytes} bytes, retrieved ${r.document.retrieved_at}`);
  if (r.coverage) {
    lines.push(`- ${r.coverage.total} items: ${Object.entries(r.coverage.counts).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    lines.push(`- Newest: ${Object.entries(r.coverage.newest).map(([k, d]) => `${k} ${d}`).join(', ')}; French links ${r.coverage.french_links}; excerpts ${r.coverage.excerpts}`);
  }
  if (r.dropped) lines.push(`- Left out: ${r.dropped.outside_window} outside the window, ${r.dropped.duplicate_url} duplicate links, ${r.dropped.duplicate_title} duplicate titles, ${r.dropped.future} dated after retrieval`);
  if (r.downloads) lines.push(`- Requests: ${r.downloads.requests}`);
  if (r.changed) lines.push(`- Since the stored document: ${r.changed.new_items} new, ${r.changed.left_window} left the window`);
  if (r.warnings && r.warnings.length) lines.push(`- Warnings: ${r.warnings.join('; ')}`);
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[official-news] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[official-news] ${m}`) }).then((r) => {
    console.log(`[official-news] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[official-news] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, PLAN_MAX_AGE_MS, parseArgs, withProvenance, loadPlan, runUpdate, renderSummary };
