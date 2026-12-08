/**
 * Refresh of the Canadian federal contracts documents (government_contracts: ca-fed-contracts-summary and
 * ca-fed-contracts-<FY>-<part>) from the Treasury Board of Canada Secretariat's "Proactive Publication - Contracts over
 * $10,000". See engine/lib/canada-federal-contracts-dataset.cjs.
 * Workflow: .github/workflows/canada-federal-contracts-update.yml (disabled until CA_CONTRACTS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-contracts-update.cjs [--report-dir=<dir>] [--source-dir=<dir>]
 *       Download (or, with --source-dir, read saved "<period>.ndjson" files), build and validate; compare with the stored
 *       documents (one read per document). Nothing is written.
 *   node engine/canada-federal-contracts-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes only the documents whose content changed. The FIRST import (no stored summary) requires
 *       --approved-sha256 equal to the plan hash in the reviewed check report; later refreshes do not.
 *
 * Safeguards:
 *   - any quarter that cannot be read completely, or documents that fail validation -> nothing written (FAILED);
 *   - a target document exists but is not managed by this script -> nothing written (BLOCKED);
 *   - a stored quarter disappears or loses more than 5 % of its rows, or a year's selection shrinks by more than 10 %
 *     -> nothing written (BLOCKED);
 *   - writes only its own document ids, after a local backup of each document it replaces, in one transaction that
 *     re-checks every stored document. Never deletes; reads and writes no other document (the 100 older
 *     ca-fed-contract-NNN documents and the jurisdiction 'CA' documents are not read or touched).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('./lib/canada-federal-contracts-dataset.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-contracts-update.cjs';
const LIMITS = { minQuarterRowShare: 0.95, minSelectionShare: 0.9 };

function parseArgs(argv) {
  const out = { write: false, reportDir: null, approvedSha256: null, sourceDir: null };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--source-dir' && val) out.sourceDir = path.resolve(val);
    else if (key === '--approved-sha256' && /^[0-9a-f]{64}$/.test(val)) out.approvedSha256 = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --approved-sha256=<64 hex>, --report-dir=<dir>, --source-dir=<dir>)`);
  }
  if (out.approvedSha256 && !out.write) throw new Error('--approved-sha256 is only meaningful with --write');
  if (out.sourceDir && out.write) throw new Error('--source-dir is for checks only; a write always downloads the official source');
  return out;
}

/** Saved "<period>.ndjson" files (one source row per line) for the covered quarters; used for offline checks. */
function sourcesFromDir(dir, now) {
  return D.coverage(now).map((y) => ({
    fy: y.fy,
    periods: y.periods.map((period) => {
      const f = path.join(dir, `${period}.ndjson`);
      if (!fs.existsSync(f)) throw new Error(`missing saved source file ${f}`);
      return { period, rows: fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
    }),
  }));
}

/** Reasons the refresh must not be applied automatically. Pure. */
function safetyBlocks(storedSummary, summary, limits = LIMITS) {
  const out = [];
  if (!storedSummary || !Array.isArray(storedSummary.fiscalYears)) return out;
  const fresh = new Map(summary.fiscalYears.map((e) => [e.fy, e]));
  for (const old of storedSummary.fiscalYears) {
    const now = fresh.get(old.fy);
    if (!now) { out.push(`fiscal year ${old.fy} would disappear`); continue; }
    if (summary.keptFromEarlierRuns.includes(old.fy)) continue;
    const q = new Map(now.quarters.map((x) => [x.period, x.rows]));
    for (const oq of old.quarters || []) {
      if (!q.has(oq.period)) out.push(`${oq.period} would disappear`);
      else if (q.get(oq.period) < Math.floor(oq.rows * limits.minQuarterRowShare)) out.push(`${oq.period} would drop from ${oq.rows} to ${q.get(oq.period)} rows`);
    }
    if (old.selection && now.selection.size < Math.floor(old.selection.size * limits.minSelectionShare)) out.push(`${old.fy} selection would shrink from ${old.selection.size} to ${now.selection.size}`);
  }
  return out;
}

function withProvenance(data, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: D.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-contracts-update'),
  sourceDir = null,
  now = new Date(),
  env = process.env,
  fetchSources = (args) => D.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  limits = LIMITS,
  docLimits = D.LIMITS,
  buildOptions = {},
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = {
    mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null,
    fiscal_years: null, documents: [], counts: null, blocked: [], backups: 0, written: 0, error: null,
  };
  let db = null;
  let docs = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official source; a failure stops the run before Firestore is touched.
    const years = sourceDir ? sourcesFromDir(sourceDir, now) : await fetchSources({ now, log });
    r.fiscal_years = years.map((y) => ({ fy: y.fy, quarters: y.periods.map((p) => ({ period: p.period, rows: p.rows.length })) }));

    // 2. Stored documents (one read each: the summary, then this run's selection parts).
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    let storedSummary = null;
    const col = db ? db.collection(D.COLLECTION) : null;
    if (db) {
      r.firebase_project = await verifyProject();
      const s = await col.doc(D.SUMMARY_ID).get();
      storedSummary = s.exists ? s.data() : null;
    }
    docs = D.buildDocuments({ years, retrievedAt: startedAt, storedSummary: storedSummary && D.isManaged(storedSummary, MANAGED_BY) ? storedSummary : null, options: buildOptions });
    const { errors } = D.validateDocuments(docs, docLimits);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    const all = [{ id: D.SUMMARY_ID, data: docs.summary }, ...docs.parts];
    r.plan_sha256 = D.planHash(all);
    r.counts = docs.summary.fiscalYears.map((e) => ({
      fy: e.fy, rows: e.rows.total, contractRows: e.rows.contracts, contracts: e.contracts.count, amendments: e.amendments.count, standingOffers: e.standingOffers.count,
      distinctContracts: e.distinctContracts, selection: e.selection.size, rejected: e.rows.rejected, kept: docs.summary.keptFromEarlierRuns.includes(e.fy),
    }));
    if (!db) { r.status = 'NOT_COMPARED'; r.documents = all.map((d) => ({ id: d.id, action: 'unknown', sha256: D.contentHash(d.data) })); return r; }

    const stored = new Map([[D.SUMMARY_ID, storedSummary]]);
    for (const p of docs.parts) { const s = await col.doc(p.id).get(); stored.set(p.id, s.exists ? s.data() : null); }
    r.documents = all.map((d) => ({ id: d.id, action: D.decide(stored.get(d.id), d.data), sha256: D.contentHash(d.data), bytes: Buffer.byteLength(JSON.stringify(d.data)) }));

    for (const d of all) { const s = stored.get(d.id); if (s && !D.isManaged(s, MANAGED_BY)) r.blocked.push(`${D.COLLECTION}/${d.id} exists but is not managed by this script`); }
    r.blocked.push(...safetyBlocks(storedSummary && D.isManaged(storedSummary, MANAGED_BY) ? storedSummary : null, docs.summary, limits));
    if (write && !storedSummary && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    const changed = all.filter((d) => r.documents.find((x) => x.id === d.id).action !== 'unchanged');
    if (!changed.length) { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backups, then one transaction that re-checks every stored document it replaces or creates.
    const before = new Map(changed.map((d) => [d.id, stored.get(d.id) ? D.contentHash(stored.get(d.id)) : null]));
    for (const d of changed) {
      const s = stored.get(d.id);
      if (s) { await backupWriter({ collection: D.COLLECTION, docId: d.id, data: s, projectId: r.firebase_project }); r.backups += 1; }
    }
    await db.runTransaction(async (tx) => {
      const again = [];
      for (const d of changed) again.push(await tx.get(col.doc(d.id)));
      changed.forEach((d, i) => {
        const snap = again[i];
        const was = before.get(d.id);
        if (was === null && snap.exists) throw new Error(`${d.id} appeared after it was compared; not written`);
        if (was !== null && (!snap.exists || !D.isManaged(snap.data(), MANAGED_BY) || D.contentHash(snap.data()) !== was)) throw new Error(`${d.id} changed after it was compared; not written`);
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
    fs.writeFileSync(path.join(reportDir, 'federal-contracts-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-contracts-summary.md'), renderSummary(r), 'utf8');
    if (docs) fs.writeFileSync(path.join(reportDir, 'federal-contracts-proposed.json'), `${JSON.stringify({ summary: docs.summary, parts: docs.parts }, null, 1)}\n`, 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const lines = [
    `## Canadian federal contracts (Proactive Publication - Contracts): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  (r.counts || []).forEach((c) => lines.push(`- FY ${c.fy}${c.kept ? ' (kept from an earlier run)' : ''}: ${c.rows} rows (${c.contractRows} contract, ${c.amendments} amendment and ${c.standingOffers} standing offer / supply arrangement rows), ${c.contracts} contracts counted (a contract disclosed again in a later quarter counts once), ${c.distinctContracts} distinct contracts, selection ${c.selection}, rejected ${JSON.stringify(c.rejected)}`));
  (r.fiscal_years || []).forEach((y) => lines.push(`  - ${y.fy} quarters read: ${y.quarters.map((q) => `${q.period} ${q.rows}`).join(', ')}`));
  if (r.documents.length) lines.push('', '| Document | Action | Bytes |', '|---|---|---|', ...r.documents.map((d) => `| ${d.id} | ${d.action} | ${d.bytes ?? ''} |`));
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-contracts] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-contracts] ${m}`) }).then((r) => {
    console.log(`[federal-contracts] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[federal-contracts] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, LIMITS, parseArgs, sourcesFromDir, safetyBlocks, withProvenance, runUpdate, renderSummary };
