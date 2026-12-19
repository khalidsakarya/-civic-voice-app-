/**
 * Refresh of provincial / territorial bills from the official bill index: subnational_bills/{CA-XX}/bills/bill-<n>
 * (existing ids and the fields the app reads), plus one provenance document subnational_bills/{CA-XX}/bills/_source.
 * Source adapters: engine/lib/ca-provincial-bills.cjs (Nova Scotia; Northwest Territories with --jurisdiction=CA-NT,
 * whose index is paginated: about 16 requests, 5 seconds apart; Nunavut with --jurisdiction=CA-NU, one request; Newfoundland and Labrador with --jurisdiction=CA-NL, two requests; British Columbia with --jurisdiction=CA-BC, two JSON requests; Alberta with --jurisdiction=CA-AB, two requests (session list,
 * then the session's Assembly Dashboard); Quebec with --jurisdiction=CA-QC, two requests 10 seconds apart (the English bills list
 * for the session check and titles, then the French progress report for stage dates); Saskatchewan with --jurisdiction=CA-SK, two
 * requests 10 seconds apart (the Bills page, then the Progress of Bills PDF); New Brunswick with --jurisdiction=CA-NB, the session's
 * list pages and each bill's page, 10 seconds apart (about 23 requests); Ontario with --jurisdiction=CA-ON, never downloaded:
 * ola.org refuses automated requests, so it reads the official "Current bills" page saved from a browser, --from-file); Manitoba
 * with --jurisdiction=CA-MB, never downloaded either: --from-file twice, the session's bills page and the Status of Bills
 * PDF, both saved from a browser. Workflow:
 * .github/workflows/ca-provincial-bills-update.yml (scheduled runs do nothing until
 * CA_PROVINCIAL_BILLS_AUTO_UPDATE_ENABLED is 'true').
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/ca-provincial-bills-update.cjs [--report-dir=<dir>]
 *       Download the index (one request), validate, compare with the stored bills (one collection read). Nothing is
 *       written. The report directory receives provincial-bills-proposed.json and its plan hash.
 *   node engine/ca-provincial-bills-update.cjs --write --plan=<provincial-bills-proposed.json> --approved-sha256=<hash>
 *       FIRST IMPORT ONLY (no _source document yet): applies exactly the reviewed plan; nothing is downloaded. The
 *       plan must have that hash, be at most 72 hours old, and every bill it updates must be unchanged since.
 *   node engine/ca-provincial-bills-update.cjs --jurisdiction=CA-ON --from-file=<saved page.html> [--write]
 *   node engine/ca-provincial-bills-update.cjs --jurisdiction=CA-MB --from-file=<saved bills page.html> --from-file=<billstatus.pdf> [--write]
 *       Ontario only, in check or later-refresh mode: the saved official page replaces the download (no request is made).
 *   node engine/ca-provincial-bills-update.cjs --write
 *       Later refreshes (the _source document exists and is managed by this script): download, validate, write only
 *       bills whose title, stage, date or link changed, and record the check time on _source.
 *
 * Never deletes. A bill that disappears from the index, a bill losing Royal Assent, a new session, an unknown stage,
 * a bad date or an implausible count stops the run with nothing written. Bills are backed up locally before they are
 * changed; all bills and _source are re-checked and written in one transaction (all or nothing). Only the index
 * fields (number, title, stage, date, link) are written; other stored fields are kept.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('./lib/ca-provincial-bills.cjs');

const MANAGED_BY = 'civic-voice-app engine/ca-provincial-bills-update.cjs';
const REPORT = 'provincial-bills';
const PLAN_MAX_AGE_MS = 72 * 60 * 60 * 1000;
/** Firestore allows at most 500 writes in one transaction; the bills and _source must fit in one. */
const MAX_WRITES = 500;
const JURISDICTION = 'CA-NS';
const JURISDICTIONS = Object.keys(B.SOURCES);

function parseArgs(argv) {
  const out = { write: false, reportDir: null, approvedSha256: null, plan: null, fromFile: null, jurisdiction: JURISDICTION };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key) && key !== '--from-file') throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--plan' && val) out.plan = path.resolve(val);
    else if (key === '--from-file' && val) out.fromFile = out.fromFile ? [].concat(out.fromFile, path.resolve(val)) : path.resolve(val);
    else if (key === '--approved-sha256' && /^[0-9a-f]{64}$/.test(val)) out.approvedSha256 = val;
    else if (key === '--jurisdiction' && JURISDICTIONS.includes(val)) out.jurisdiction = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --plan=<file>, --approved-sha256=<64 hex>, --report-dir=<dir>, --from-file=<saved page>, --jurisdiction=${JURISDICTIONS.join('|')})`);
  }
  if ((out.approvedSha256 || out.plan) && !out.write) throw new Error('--plan and --approved-sha256 are only meaningful with --write');
  if (!!out.approvedSha256 !== !!out.plan) throw new Error('the first import needs both --plan and --approved-sha256');
  if (out.fromFile && out.plan) throw new Error('--from-file is not used with --plan (the plan already holds the reviewed changes)');
  if (!!out.fromFile !== !!B.SOURCES[out.jurisdiction].manual_file && !out.plan) throw new Error(B.SOURCES[out.jurisdiction].manual_file ? `${out.jurisdiction} is never downloaded; give --from-file=<official page saved from a browser>` : `--from-file is only for sources that are never downloaded (${out.jurisdiction} is read from its official source)`);
  const files = [].concat(out.fromFile || []).length;
  const need = B.SOURCES[out.jurisdiction].manual_file_count || 1;
  if (files && files !== need) throw new Error(`${out.jurisdiction} needs --from-file ${need === 1 ? 'once' : `${need} times`} (got ${files})`);
  return out;
}

async function fetchIndex(jId, { fetchImpl, log, sleep }) {
  const N = require('./lib/canada-official-news.cjs');
  const src = B.SOURCES[jId];
  // expect 'xml' only checks that the body starts with '<'.
  // Pages are HTML (expect '<'); British Columbia's source is JSON, with one POSTed query for its session list.
  const fetchText = (url, { expect = 'xml', body } = {}) => N.fetchText(url, { hosts: src.fetch_hosts, expect, body, fetchImpl, log });
  return B.fetchParsed(jId, { fetchText, ...(sleep ? { sleep } : {}) });
}

const isManagedSource = (jId, doc) => !!doc && doc.kind === B.KIND && doc.jurisdiction === jId
  && !!doc.data_refresh && doc.data_refresh.managed_by === MANAGED_BY;

function provenance({ startedAt, env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  return refresh;
}

function loadPlan(file, { now, jId = JURISDICTION }) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || plan.kind !== 'ca_provincial_bills_plan' || plan.jurisdiction !== jId || !Array.isArray(plan.ops) || !plan.source) throw new Error('--plan is not a provincial bills plan');
  const at = Date.parse(plan.retrieved_at || '');
  if (!Number.isFinite(at) || now.getTime() - at > PLAN_MAX_AGE_MS || at > now.getTime() + 60000) throw new Error(`--plan was retrieved at ${plan.retrieved_at}; the first import needs a snapshot at most 72 hours old`);
  if (plan.plan_sha256 !== B.planHash(plan)) throw new Error('--plan content does not match its own plan_sha256');
  return plan;
}

async function runUpdate({
  write = false, approvedSha256 = null, plan = null, fromFile = null, jurisdiction = JURISDICTION, sleep = null,
  reportDir = path.join(os.tmpdir(), 'cv-provincial-bills-update'),
  now = new Date(), env = process.env,
  fetchImpl = globalThis.fetch,
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  log = () => {},
} = {}) {
  const jId = jurisdiction;
  if (!B.SOURCES[jId]) throw new Error(`no bills source for ${jId}`);
  const fields = B.fieldsFor(jId);
  const startedAt = now.toISOString();
  const r = { mode: write ? (plan ? 'first-import' : 'write') : 'check', jurisdiction: jId, started_at: startedAt, status: null, firebase_project: null, plan_sha256: null, bills: null, royal_assent: null, creates: null, updates: null, written: 0, input_file_sha256: null, warnings: [], error: null };
  let db = null;
  let proposed = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (db) r.firebase_project = await verifyProject();
    const col = db ? db.collection(B.COLLECTION).doc(jId).collection('bills') : null;

    // Stored state: one read of the bills collection.
    const stored = {};
    let storedSource = null;
    if (col) {
      const snap = await col.get();
      for (const d of snap.docs) {
        if (d.id === B.SOURCE_DOC_ID) storedSource = d.data();
        else if (B.SOURCES[jId].id_pattern.test(d.id)) stored[d.id] = d.data();
        else throw Object.assign(new Error(`unexpected document ${d.id} in ${B.COLLECTION}/${jId}/bills`), { blocked: true });
      }
    }
    if (storedSource && !isManagedSource(jId, storedSource)) throw Object.assign(new Error('_source exists but is not managed by this script'), { blocked: true });

    let ops;
    let source;
    if (plan) {
      if (storedSource) throw Object.assign(new Error('--plan is only for the first import; _source already exists'), { blocked: true });
      const p = loadPlan(plan, { now, jId });
      if (approvedSha256 !== p.plan_sha256) throw new Error(`--approved-sha256 does not equal the plan hash ${p.plan_sha256}; nothing written`);
      r.plan_sha256 = p.plan_sha256;
      ops = p.ops;
      source = p.source;
      for (const op of ops) {
        if (op.action === 'create' && stored[op.id]) throw new Error(`${op.id} now exists; make a new plan`);
        if (op.action === 'update' && (!stored[op.id] || B.docHash(stored[op.id]) !== op.before_sha256)) throw new Error(`${op.id} changed since the plan was made; make a new plan`);
      }
    } else {
      let parsed;
      if (fromFile && Array.isArray(fromFile)) {
        // Several saved files (Manitoba): each one's SHA-256 is recorded.
        const files = fromFile.map((p) => ({ name: path.basename(p), buffer: fs.readFileSync(p) }));
        r.input_files = files.map((x) => ({ name: x.name, sha256: require('crypto').createHash('sha256').update(x.buffer).digest('hex') }));
        parsed = await B.parseFile(jId, files);
      } else if (fromFile) {
        const text = fs.readFileSync(fromFile, 'utf8');
        r.input_file_sha256 = require('crypto').createHash('sha256').update(text).digest('hex');
        parsed = B.parseFile(jId, text);
      } else parsed = await fetchIndex(jId, { fetchImpl, log, sleep });
      const { bills, rejected, warnings: parseWarnings = [] } = B.normalize(jId, parsed);
      r.warnings.push(...parseWarnings);
      if (rejected.length) throw new Error(`${rejected.length} problem(s) in the download (${rejected.slice(0, 3).join('; ')}); the source format may have changed`);
      const { errors, warnings } = B.validate(jId, bills, stored, { today: startedAt.slice(0, 10), refresh: !!storedSource });
      r.warnings.push(...warnings);
      if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 8).join('; ')}`);
      ops = B.diff(bills, stored, fields);
      source = B.sourceDoc(jId, bills, { checkedAt: startedAt });
      if (!storedSource) {
        proposed = { kind: 'ca_provincial_bills_plan', jurisdiction: jId, retrieved_at: startedAt, content_sha256: source.content_sha256, ops, source };
        if (r.input_file_sha256) proposed.input_file_sha256 = r.input_file_sha256;
        if (r.input_files) proposed.input_files = r.input_files;
        proposed.plan_sha256 = B.planHash(proposed);
        r.plan_sha256 = proposed.plan_sha256;
      }
    }
    r.bills = source.bill_count;
    r.royal_assent = source.royal_assent_count;
    r.creates = ops.filter((o) => o.action === 'create').length;
    r.updates = ops.filter((o) => o.action === 'update').length;

    if (!write || !db) { r.status = db ? 'DRY_RUN' : 'NOT_COMPARED'; return r; }
    if (!storedSource && !plan) throw Object.assign(new Error('the first import needs --plan=<reviewed provincial-bills-proposed.json> and --approved-sha256'), { blocked: true });

    if (ops.length + 1 > MAX_WRITES) throw Object.assign(new Error(`${ops.length} bill changes do not fit in one transaction (at most ${MAX_WRITES - 1}); nothing written, needs review`), { blocked: true });
    const changedBefore = ops.filter((o) => o.action === 'update').map((o) => [o.id, stored[o.id]]);
    if (changedBefore.length) {
      await backupWriter({ collection: `${B.COLLECTION}__${jId}__bills`, docId: `bills-before-change`, data: { source: storedSource, bills: Object.fromEntries(changedBefore) }, projectId: r.firebase_project });
    }

    // One transaction: every bill and _source are re-checked first, then all of them are written together, so a failed
    // check or a failed commit leaves nothing partly applied.
    const srcRef = col.doc(B.SOURCE_DOC_ID);
    await db.runTransaction(async (tx) => {
      const refs = ops.map((o) => col.doc(o.id));
      const [again, ...snaps] = await Promise.all([tx.get(srcRef), ...refs.map((ref) => tx.get(ref))]);
      if (!storedSource && again.exists) throw new Error('_source appeared after it was compared; nothing written');
      if (storedSource && (!again.exists || B.docHash(again.data()) !== B.docHash(storedSource))) throw new Error('_source changed after it was compared; nothing written');
      ops.forEach((o, k) => {
        const snap = snaps[k];
        if (o.action === 'create' && snap.exists) throw new Error(`${o.id} appeared after it was compared; nothing written`);
        if (o.action === 'update' && (!snap.exists || B.docHash(snap.data()) !== B.docHash(stored[o.id]))) throw new Error(`${o.id} changed after it was compared; nothing written`);
      });
      ops.forEach((o, k) => {
        if (o.action === 'create') tx.create(refs[k], { introduced_date: '', sponsor: '', ...o.fields, last_updated: startedAt });
        else tx.update(refs[k], { ...o.fields, last_updated: startedAt });
      });
      const srcFields = { ...source, checked_at: startedAt, data_refresh: provenance({ startedAt, env }) };
      if (storedSource) tx.set(srcRef, srcFields); else tx.create(srcRef, srcFields);
    });
    r.written = ops.length + 1;

    // Read back: every planned bill now carries the planned fields.
    const after = await col.get();
    const byId = Object.fromEntries(after.docs.map((d) => [d.id, d.data()]));
    const missing = ops.filter((o) => !byId[o.id] || Object.entries(o.fields).some(([k, v]) => JSON.stringify(byId[o.id][k]) !== JSON.stringify(v)));
    if (missing.length) throw new Error(`read-back found ${missing.length} bill(s) without the planned values (${missing.slice(0, 3).map((o) => o.id).join(', ')})`);
    r.status = storedSource ? (ops.length ? 'UPDATED' : 'CHECKED') : 'IMPORTED';
  } catch (err) {
    r.status = err.blocked ? 'BLOCKED' : 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 900);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, `${REPORT}-report.json`), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, `${REPORT}-summary.md`), renderSummary(r), 'utf8');
    if (proposed) fs.writeFileSync(path.join(reportDir, `${REPORT}-proposed.json`), `${JSON.stringify(proposed, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  return `${[
    `## Provincial bills (${r.jurisdiction}): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at} · documents written ${r.written}`, '',
    `- Bills in the index: ${r.bills ?? 'n/a'} (Royal Assent ${r.royal_assent ?? 'n/a'})`,
    `- New bills: ${r.creates ?? 'n/a'} · changed bills: ${r.updates ?? 'n/a'}`,
    `- Plan SHA-256 (first import only): \`${r.plan_sha256 || 'n/a'}\``,
    ...(r.input_file_sha256 ? [`- Saved page SHA-256: \`${r.input_file_sha256}\``] : []),
    ...(r.input_files || []).map((x) => `- Saved file ${x.name} SHA-256: \`${x.sha256}\``),
    ...r.warnings.map((w) => `- Warning: ${esc(w)}`),
    ...(r.error ? ['', `**${esc(r.error)}**`] : []),
  ].join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[provincial-bills] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[provincial-bills] ${m}`) }).then((r) => {
    console.log(`[provincial-bills] ${r.jurisdiction} ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, bills ${r.bills ?? 'n/a'}, Royal Assent ${r.royal_assent ?? 'n/a'}, new ${r.creates ?? 'n/a'}, changed ${r.updates ?? 'n/a'}, written ${r.written}, plan ${r.plan_sha256 || 'n/a'})`);
    for (const w of r.warnings) console.log(`[provincial-bills] warning: ${w}`);
    if (r.error) console.error(`[provincial-bills] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, PLAN_MAX_AGE_MS, JURISDICTION, JURISDICTIONS, parseArgs, isManagedSource, loadPlan, runUpdate, renderSummary };
