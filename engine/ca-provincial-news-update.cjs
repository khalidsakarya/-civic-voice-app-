/**
 * Refresh of Canadian provincial / territorial government news: one managed document per jurisdiction,
 * news_alerts/ca-provincial-news-{xx}. Sources and terms: engine/lib/ca-provincial-news-sources.cjs. Workflow:
 * .github/workflows/ca-provincial-news-update.yml (scheduled runs do nothing until CA_PROVINCIAL_NEWS_AUTO_UPDATE_ENABLED
 * is 'true').
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/ca-provincial-news-update.cjs [--only=CA-ON,CA-BC] [--report-dir=<dir>]
 *       Download, build, validate and compare with the stored documents (one read each). Nothing is written. The
 *       report directory receives provincial-news-proposed.json and its plan hash.
 *   node engine/ca-provincial-news-update.cjs --write --plan=<provincial-news-proposed.json> --approved-sha256=<hash>
 *       FIRST IMPORT ONLY: creates exactly the reviewed documents (none may exist yet); nothing is downloaded. The plan
 *       must validate, have that hash and be at most 72 hours old.
 *   node engine/ca-provincial-news-update.cjs --write [--only=...]
 *       Later refreshes of existing managed documents: download, merge, validate; write only if the content changed.
 *       When nothing changed, only data_refresh.checked_at is updated, at most every 12 hours.
 *
 * Jurisdictions run by default are those whose adapter has writes_approved (Ontario, Saskatchewan). Others (BC) can be
 * checked with --only, but are never written and never appear in a plan.
 *
 * Each jurisdiction is independent: one failing source writes nothing for that jurisdiction and does not stop the others;
 * the run then exits non-zero so the workflow reports the failure. Writes only its own document ids, after a local
 * backup, in a transaction that re-checks the stored document. Never deletes; the legacy member_recent_activity records
 * and every other news_alerts document are never read or written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./lib/ca-provincial-news.cjs');

const MANAGED_BY = 'civic-voice-app engine/ca-provincial-news-update.cjs';
const REPORT = 'provincial-news';
const PLAN_MAX_AGE_MS = 72 * 60 * 60 * 1000;
const HEARTBEAT_MS = 12 * 60 * 60 * 1000;

function parseArgs(argv) {
  const out = { write: false, reportDir: null, approvedSha256: null, plan: null, only: null };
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
    else if (key === '--only' && /^CA-[A-Z]{2}(,CA-[A-Z]{2})*$/.test(val)) {
      out.only = val.split(',');
      for (const j of out.only) if (!P.SOURCES[j]) throw new Error(`no news source adapter for ${j}`);
    } else throw new Error(`unsupported argument "${a}" (allowed: --write, --only=CA-XX[,CA-YY], --plan=<file>, --approved-sha256=<64 hex>, --report-dir=<dir>)`);
  }
  if ((out.approvedSha256 || out.plan) && !out.write) throw new Error('--plan and --approved-sha256 are only meaningful with --write');
  if (!!out.approvedSha256 !== !!out.plan) throw new Error('the first import needs both --plan and --approved-sha256');
  if (out.plan && out.only) throw new Error('--only is not used with --plan (the plan lists its jurisdictions)');
  return out;
}

/** Hash approving a whole plan file: every jurisdiction's document hash, in a fixed order. */
const combinedPlanHash = (docs) => require('crypto').createHash('sha256')
  .update(Object.keys(docs).sort().map((j) => `${j}:${P.planHash(j, docs[j])}`).join('\n')).digest('hex');

function withProvenance(doc, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, checked_at: startedAt, content_sha256: P.contentHash(doc) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

function loadPlan(file, { now }) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || plan.kind !== 'ca_provincial_news_plan' || !plan.docs || typeof plan.docs !== 'object') throw new Error('--plan is not a provincial news plan');
  for (const [j, doc] of Object.entries(plan.docs)) {
    if (!P.SOURCES[j]) throw new Error(`--plan has no adapter for ${j}`);
    if (!P.SOURCES[j].writes_approved) throw new Error(`--plan includes ${j}, whose writes are not approved`);
    const at = Date.parse(doc.data_source_retrieved_at || '');
    if (!Number.isFinite(at) || now.getTime() - at > PLAN_MAX_AGE_MS || at > now.getTime() + 60000) throw new Error(`--plan ${j} was retrieved at ${doc.data_source_retrieved_at}; the first import needs a snapshot at most 72 hours old`);
    if (doc.data_refresh) throw new Error(`--plan ${j} already has data_refresh`);
  }
  return plan.docs;
}

async function runUpdate({
  write = false, approvedSha256 = null, plan = null, only = null,
  reportDir = path.join(os.tmpdir(), 'cv-provincial-news-update'),
  now = new Date(), env = process.env,
  fetchSource = (j, args) => P.fetchSource(j, args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = { mode: write ? (plan ? 'first-import' : 'write') : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, jurisdictions: {}, written: 0, error: null };
  let db = null;
  const proposed = {};
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (db) r.firebase_project = await verifyProject();
    const planDocs = plan ? loadPlan(plan, { now }) : null;
    const ids = planDocs ? Object.keys(planDocs).sort() : (only || [...P.APPROVED]);
    if (planDocs) {
      r.plan_sha256 = combinedPlanHash(planDocs);
      if (approvedSha256 !== r.plan_sha256) throw new Error(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}; nothing written`);
    }

    for (const j of ids) {
      const src = P.sourceFor(j);
      const jr = { doc: `${P.COLLECTION}/${src.docId}`, status: null, action: null, items: null, newest: null, new_items: null, merged: null, rejected: null, withheld: null, warnings: [], error: null };
      r.jurisdictions[j] = jr;
      try {
        if (write && !src.writes_approved) throw Object.assign(new Error(`writes for ${j} are not approved (reproduction permission not confirmed); check mode only`), { blocked: true });
        const ref = db ? db.collection(P.COLLECTION).doc(src.docId) : null;
        const snap = ref ? await ref.get() : null;
        const stored = snap && snap.exists ? snap.data() : null;
        if (stored && !P.isManaged(j, stored, MANAGED_BY)) throw Object.assign(new Error(`${jr.doc} exists but is not managed by this script`), { blocked: true });

        let doc;
        if (planDocs) {
          doc = planDocs[j];
          if (stored) throw Object.assign(new Error('--plan is only for the first import; the document already exists'), { blocked: true });
        } else {
          const got = await fetchSource(j, { now, log });
          const norm = P.normalize(j, got.raw, { retrievedAt: startedAt });
          jr.rejected = norm.rejected.length;
          jr.withheld = norm.withheld;
          if (norm.rejected.length) throw new Error(`${norm.rejected.length} downloaded item(s) failed checks (${norm.rejected.slice(0, 3).join('; ')}); the source format may have changed`);
          if (norm.future) jr.warnings.push(`${norm.future} item(s) dated after retrieval were left out`);
          const built = P.buildDocument(j, { fresh: norm.items, stored, retrievedAt: startedAt });
          doc = built.doc;
          jr.merged = built.merged;
          if (stored && stored.coverage && stored.coverage.newest && norm.items.length) {
            const oldestFresh = norm.items.map((i) => i.published_date).sort()[0];
            if (oldestFresh > stored.coverage.newest) jr.warnings.push(`possible gap: every downloaded item is newer than the newest stored item (${stored.coverage.newest}); some releases may have been missed`);
          }
        }
        const { errors, warnings } = P.validateDocument(j, doc);
        jr.warnings.push(...warnings);
        if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 8).join('; ')}`);
        if (src.writes_approved) proposed[j] = doc;
        jr.items = doc.coverage.total;
        jr.newest = doc.coverage.newest;
        if (stored && Array.isArray(stored.items)) {
          const old = new Set(stored.items.map((i) => i.id));
          jr.new_items = doc.items.filter((i) => !old.has(i.id)).length;
        }
        if (!db) { jr.status = 'NOT_COMPARED'; continue; }
        jr.action = !stored ? 'create' : P.contentHash(stored) === P.contentHash(doc) ? 'unchanged' : 'update';
        if (!write) { jr.status = 'DRY_RUN'; continue; }
        if (!stored && !planDocs) throw Object.assign(new Error('the first import needs --plan=<reviewed provincial-news-proposed.json> and --approved-sha256'), { blocked: true });

        if (jr.action === 'unchanged') {
          const checked = Date.parse((stored.data_refresh && stored.data_refresh.checked_at) || '');
          if (Number.isFinite(checked) && now.getTime() - checked < HEARTBEAT_MS) { jr.status = 'UNCHANGED'; continue; }
          const before = P.contentHash(stored);
          await db.runTransaction(async (tx) => {
            const again = await tx.get(ref);
            if (!again.exists || !P.isManaged(j, again.data(), MANAGED_BY) || P.contentHash(again.data()) !== before) throw new Error('document changed after it was compared; not written');
            tx.update(ref, { 'data_refresh.checked_at': startedAt });
          });
          jr.status = 'CHECKED';
          r.written += 1;
          continue;
        }

        const before = stored ? P.contentHash(stored) : null;
        if (stored) await backupWriter({ collection: P.COLLECTION, docId: src.docId, data: stored, projectId: r.firebase_project });
        await db.runTransaction(async (tx) => {
          const again = await tx.get(ref);
          if (before === null && again.exists) throw new Error('document appeared after it was compared; not written');
          if (before !== null && (!again.exists || !P.isManaged(j, again.data(), MANAGED_BY) || P.contentHash(again.data()) !== before)) throw new Error('document changed after it was compared; not written');
          const fields = withProvenance(doc, { startedAt, env });
          if (before === null) tx.create(ref, fields); else tx.set(ref, fields);
        });
        r.written += 1;
        jr.status = stored ? 'UPDATED' : 'CREATED';
      } catch (err) {
        jr.status = err.blocked ? 'BLOCKED' : 'FAILED';
        jr.error = String((err && err.message) || err).slice(0, 600);
      }
    }
    if (!planDocs && Object.keys(proposed).length) r.plan_sha256 = combinedPlanHash(proposed);
    const statuses = Object.values(r.jurisdictions).map((x) => x.status);
    r.status = statuses.includes('FAILED') ? 'FAILED' : statuses.includes('BLOCKED') ? 'BLOCKED' : 'OK';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 900);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, `${REPORT}-report.json`), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, `${REPORT}-summary.md`), renderSummary(r), 'utf8');
    if (!plan && Object.keys(proposed).length) {
      fs.writeFileSync(path.join(reportDir, `${REPORT}-proposed.json`), `${JSON.stringify({ kind: 'ca_provincial_news_plan', plan_sha256: r.plan_sha256, docs: proposed }, null, 1)}\n`, 'utf8');
    }
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Canadian provincial government news: ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at} · documents written ${r.written}`, '',
    `- Plan SHA-256 (for the first import, approve this value together with provincial-news-proposed.json): \`${r.plan_sha256 || 'n/a'}\``, '',
    '| Jurisdiction | Result | Action | Items | Newest | New since stored | Notes |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const [j, x] of Object.entries(r.jurisdictions)) {
    const notes = [x.error, ...(x.warnings || [])].filter(Boolean).join('; ').replace(/\|/g, '/');
    lines.push(`| ${j} | ${x.status} | ${x.action || ''} | ${x.items ?? ''} | ${x.newest || ''} | ${x.new_items ?? ''} | ${notes} |`);
  }
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[provincial-news] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[provincial-news] ${m}`) }).then((r) => {
    for (const [j, x] of Object.entries(r.jurisdictions)) console.log(`[provincial-news] ${j}: ${x.status}${x.action ? ` (${x.action})` : ''}${x.items != null ? `, ${x.items} items, newest ${x.newest}` : ''}${x.error ? ` — ${x.error}` : ''}`);
    console.log(`[provincial-news] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[provincial-news] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, PLAN_MAX_AGE_MS, HEARTBEAT_MS, parseArgs, combinedPlanHash, withProvenance, loadPlan, runUpdate, renderSummary };
