/**
 * Refresh of the Grants & Contributions documents of Canadian federal organizations (federal_departments:
 * ca-fed-grants-summary, ca-fed-grants-<FY>-top-<n>, ca-fed-grants-org-<code>) from the Treasury Board of Canada
 * Secretariat's "Proactive Disclosure - Grants and Contributions". See engine/lib/canada-federal-grants.cjs.
 * Workflow: .github/workflows/canada-federal-grants-update.yml (disabled until CA_GRANTS_AUTO_UPDATE_ENABLED=true).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-federal-grants-update.cjs [--report-dir=<dir>]
 *       Download the full official CSV (about 2.5 GB, streamed, not saved), confirm its row count with the data API, build,
 *       validate; compare with the stored documents. Reads: the organization profiles document, the stored summary, and
 *       each document whose content the stored summary does not already list (all of them on the first run). No writes.
 *   node engine/canada-federal-grants-update.cjs --source-dir=<dir> [--report-dir=<dir>]
 *       Same, from saved files <dir>/grants.csv and <dir>/grants-nil.csv (check only; for offline review).
 *   node engine/canada-federal-grants-update.cjs --write [--approved-sha256=<hash>] [--report-dir=<dir>]
 *       Writes only the documents whose content changed. The FIRST import (no stored summary) requires --approved-sha256
 *       equal to the plan hash of the reviewed check report; later refreshes do not.
 *
 * Safeguards:
 *   - a source that cannot be read completely (row count differs from the data API, file cut short) or documents that
 *     fail validation -> nothing written (FAILED);
 *   - a target document exists but is not managed by this script -> nothing written (BLOCKED);
 *   - a stored fiscal year inside the window disappears, or loses more than 10 % of its agreements or organizations
 *     -> nothing written (BLOCKED);
 *   - writes only its own document ids, after a local backup of each document it replaces, in transactions of at most
 *     MAX_TX_BYTES that re-check every document; the summary is written LAST, so the app keeps reading the previous
 *     version until every document it lists is in place. Never deletes. The organization profiles, budget documents,
 *     ministry polls, legacy Canadian records and Government Contracts are never written.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('./lib/canada-federal-grants.cjs');
const O = require('./lib/canada-federal-organizations.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-federal-grants-update.cjs';
const PROFILES_MANAGED_BY = 'civic-voice-app engine/canada-federal-organizations-update.cjs';
const LIMITS = { minShare: 0.9 };
const MAX_TX_BYTES = 8 * 1024 * 1024;
const MAX_TX_DOCS = 100;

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
  if (out.sourceDir && out.write) throw new Error('--source-dir is for checks only; a write always reads the official source');
  return out;
}

/** Reasons a refresh must not be applied automatically. Pure. */
function safetyBlocks(storedSummary, summary, limits = LIMITS) {
  const out = [];
  if (!storedSummary || !Array.isArray(storedSummary.fiscalYears)) return out;
  const fresh = new Map(summary.fiscalYears.map((y) => [y.fy, y]));
  const oldest = summary.fiscalYears.map((y) => y.fy).sort()[0];
  for (const old of storedSummary.fiscalYears) {
    const now = fresh.get(old.fy);
    if (!now) { if (old.fy >= oldest) out.push(`fiscal year ${old.fy} would disappear`); continue; }
    if (now.agreements < Math.floor(old.agreements * limits.minShare)) out.push(`${old.fy}: agreements would drop from ${old.agreements} to ${now.agreements}`);
    const od = (old.byDepartment || []).length; const nd = (now.byDepartment || []).length;
    if (nd < Math.floor(od * limits.minShare)) out.push(`${old.fy}: organizations would drop from ${od} to ${nd}`);
  }
  return out;
}

function withProvenance(data, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt, content_sha256: G.contentHash(data) };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...data, data_refresh: refresh };
  if (JSON.stringify(out, (k, v) => (v === undefined ? '__UNDEFINED__' : v)).includes('__UNDEFINED__')) throw new Error('refusing to write a document with undefined values');
  return out;
}

/** Build from saved files (check only): the same row selection as a download, without the row-count confirmation. */
async function sourcesFromDir(dir, now) {
  const window = G.coverage(now);
  const c = G.collectRows({ window, today: now.toISOString().slice(0, 10) });
  await new Promise((resolve, reject) => {
    const s = fs.createReadStream(path.join(dir, 'grants.csv'), { encoding: 'utf8', highWaterMark: 1 << 20 });
    s.on('data', (t) => { try { c.push(t); } catch (e) { s.destroy(e); } });
    s.on('end', resolve); s.on('error', reject);
  });
  const { rows, stats } = c.end();
  const nilRows = []; const np = G.csvParser((r) => nilRows.push(r));
  np.push(fs.readFileSync(path.join(dir, 'grants-nil.csv'), 'utf8')); np.end();
  return { rows, nilRows, window, stats: { ...stats, apiTotal: null, fromDir: true } };
}

/** Group documents into transactions of at most maxBytes and maxDocs. Pure. */
function chunks(docs, maxBytes = MAX_TX_BYTES, maxDocs = MAX_TX_DOCS) {
  const out = []; let cur = []; let size = 0;
  for (const d of docs) {
    const b = Buffer.byteLength(JSON.stringify(d.data));
    if (cur.length && (size + b > maxBytes || cur.length >= maxDocs)) { out.push(cur); cur = []; size = 0; }
    cur.push(d); size += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function runUpdate({
  write = false,
  approvedSha256 = null,
  sourceDir = null,
  reportDir = path.join(os.tmpdir(), 'cv-federal-grants-update'),
  now = new Date(),
  env = process.env,
  fetchSources = (args) => G.fetchSources(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  limits = LIMITS,
  docLimits = G.LIMITS,
  maxTxBytes = MAX_TX_BYTES,
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = {
    mode: write ? 'write' : 'check', started_at: startedAt, status: null, firebase_project: null, plan_sha256: null,
    source: null, years: null, documents: [], counts: null, profiles: null, blocked: [], reads: 0, backups: 0, written: 0, transactions: 0, error: null,
  };
  let db = null;
  let docs = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    // 1. Official source; a failure stops the run before Firestore is touched.
    const src = sourceDir ? await sourcesFromDir(sourceDir, now) : await fetchSources({ now, log });
    r.source = { ...src.stats, window: src.window, nilRows: src.nilRows.length, windowRows: src.rows.length };
    docs = G.buildDocuments({ rows: src.rows, nilRows: src.nilRows, window: src.window, stats: src.stats, retrievedAt: startedAt });
    const { errors } = G.validateDocuments(docs, docLimits);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    const all = G.allDocs(docs);
    r.plan_sha256 = G.planHash(all);
    r.counts = { documents: all.length, topParts: docs.topDocs.length, organizations: docs.orgDocs.length, awards: docs.agreements, amendmentRecords: docs.amendmentRecords };
    r.years = docs.summary.fiscalYears.map((y) => ({
      fy: y.fy, complete: y.complete, quarters: y.quarters, rows: y.rows, agreements: y.agreements, amendmentRecords: y.amendmentRecords, value: y.value, byType: y.byType, amended: y.amended,
      batch: y.batch, individuals: y.individuals, withoutValue: y.withoutValue, zeroOrNegative: y.zeroOrNegative, organizations: y.byDepartment.length,
      agreementsWithoutPeriod: y.agreementsWithoutPeriod, recipients: y.recipients.distinct, largest: y.largest.size,
    }));
    r.rejected = docs.summary.rejected;

    // 2. Stored documents: the organization profiles (codes only), the summary, then each document it does not list.
    db = getDb();
    if (!db && write) throw new Error('no Firebase credentials; nothing written');
    if (!db) { r.status = 'NOT_COMPARED'; r.documents = all.map((d) => ({ id: d.id, action: 'unknown', sha256: G.contentHash(d.data), bytes: Buffer.byteLength(JSON.stringify(d.data)) })); return r; }
    r.firebase_project = await verifyProject();
    const col = db.collection(G.COLLECTION);
    const prof = await col.doc(O.DOC_ID).get(); r.reads += 1;
    const profiles = prof.exists ? prof.data() : null;
    const managedProfiles = profiles && profiles.data_refresh && profiles.data_refresh.managed_by === PROFILES_MANAGED_BY && Array.isArray(profiles.organizations);
    const codes = managedProfiles ? new Map(profiles.organizations.filter((o) => o.openGovOrg).map((o) => [o.openGovOrg, o.orgId])) : null;
    const grantOrgs = docs.orgDocs.map((d) => d.data.org);
    if (codes) {
      // A linked profile must exist and carry no code of its own (otherwise the link is not needed and may be wrong).
      const byId = new Map(profiles.organizations.map((o) => [o.orgId, o]));
      const links = Object.entries(G.PROFILE_LINKS).filter(([og]) => grantOrgs.includes(og));
      const badLinks = links.filter(([, id]) => !byId.has(id) || byId.get(id).openGovOrg).map(([og, id]) => `${og} -> ${id}`);
      r.profiles = {
        organizations: profiles.organizations.length, withCode: codes.size,
        withGrants: grantOrgs.filter((og) => codes.has(og) || (G.PROFILE_LINKS[og] && byId.has(G.PROFILE_LINKS[og]))).length,
        linkedById: links.map(([og, id]) => `${og} -> ${id} (${byId.has(id) ? byId.get(id).name : 'missing'})`),
        grantOrgsNotInProfiles: grantOrgs.filter((og) => !codes.has(og) && !G.PROFILE_LINKS[og]).map((og) => `${og} (${docs.summary.organizations[og].title})`),
      };
      if (badLinks.length) r.blocked.push(`profile links to check: ${badLinks.join(', ')}`);
    } else r.profiles = { organizations: null, note: 'the organization profiles document is missing or not managed; codes not cross-checked' };

    const s = await col.doc(G.SUMMARY_ID).get(); r.reads += 1;
    const storedSummary = s.exists ? s.data() : null;
    const listed = new Map();
    if (storedSummary && G.isManaged(storedSummary, MANAGED_BY)) {
      for (const y of storedSummary.fiscalYears || []) for (const p of (y.largest && y.largest.parts) || []) listed.set(p.id, p.sha256);
      for (const e of Object.values(storedSummary.organizations || {})) listed.set(e.id, e.sha256);
    }
    const stored = new Map([[G.SUMMARY_ID, storedSummary]]);
    for (const d of all) {
      if (d.id === G.SUMMARY_ID) continue;
      if (listed.get(d.id) === G.contentHash(d.data)) { stored.set(d.id, 'listed-unchanged'); continue; }
      const x = await col.doc(d.id).get(); r.reads += 1;
      stored.set(d.id, x.exists ? x.data() : null);
    }
    r.documents = all.map((d) => {
      const x = stored.get(d.id);
      const action = x === 'listed-unchanged' ? 'unchanged' : G.decide(x, d.data);
      return { id: d.id, action, sha256: G.contentHash(d.data), bytes: Buffer.byteLength(JSON.stringify(d.data)) };
    });
    for (const d of all) { const x = stored.get(d.id); if (x && x !== 'listed-unchanged' && !G.isManaged(x, MANAGED_BY)) r.blocked.push(`${G.COLLECTION}/${d.id} exists but is not managed by this script`); }
    r.blocked.push(...safetyBlocks(storedSummary && G.isManaged(storedSummary, MANAGED_BY) ? storedSummary : null, docs.summary, limits));
    if (write && !storedSummary && approvedSha256 !== r.plan_sha256) r.blocked.push('the first import needs --approved-sha256 equal to the reviewed plan hash');
    if (write && approvedSha256 && approvedSha256 !== r.plan_sha256) r.blocked.push(`--approved-sha256 does not equal the plan hash ${r.plan_sha256}`);
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (!write) { r.status = 'DRY_RUN'; return r; }
    const changed = all.filter((d) => r.documents.find((x) => x.id === d.id).action !== 'unchanged');
    if (!changed.length) { r.status = 'UNCHANGED'; return r; }

    // 3. Write: backups, then transactions that re-check every document they replace or create; the summary last.
    const before = new Map(changed.map((d) => { const x = stored.get(d.id); return [d.id, x ? G.contentHash(x) : null]; }));
    for (const d of changed) {
      const x = stored.get(d.id);
      if (x) { await backupWriter({ collection: G.COLLECTION, docId: d.id, data: x, projectId: r.firebase_project }); r.backups += 1; }
    }
    const summaryChange = changed.filter((d) => d.id === G.SUMMARY_ID);
    const batches = [...chunks(changed.filter((d) => d.id !== G.SUMMARY_ID), maxTxBytes), ...(summaryChange.length ? [summaryChange] : [])];
    for (const batch of batches) {
      await db.runTransaction(async (tx) => {
        const again = [];
        for (const d of batch) again.push(await tx.get(col.doc(d.id)));
        batch.forEach((d, i) => {
          const snap = again[i];
          const was = before.get(d.id);
          if (was === null && snap.exists) throw new Error(`${d.id} appeared after it was compared; not written`);
          if (was !== null && (!snap.exists || !G.isManaged(snap.data(), MANAGED_BY) || G.contentHash(snap.data()) !== was)) throw new Error(`${d.id} changed after it was compared; not written`);
        });
        batch.forEach((d) => {
          const fields = withProvenance(d.data, { startedAt, env });
          if (before.get(d.id) === null) tx.create(col.doc(d.id), fields); else tx.set(col.doc(d.id), fields);
        });
      });
      r.transactions += 1;
      r.written += batch.length;
      log(`written ${r.written} of ${changed.length} documents`);
    }
    r.status = storedSummary ? 'UPDATED' : 'CREATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 600);
    if (r.written) r.error += ` (${r.written} documents were written before the failure; the summary is written last, so the app keeps showing the previous version until a run completes)`;
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'federal-grants-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-grants-summary.md'), renderSummary(r), 'utf8');
    if (docs) fs.writeFileSync(path.join(reportDir, 'federal-grants-proposed.json'), `${JSON.stringify({ summary: docs.summary, topDocs: docs.topDocs, orgDocs: docs.orgDocs })}\n`, 'utf8');
  }
  return r;
}

const money = (n) => (typeof n === 'number' ? `$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'n/a');

function renderSummary(r) {
  const lines = [
    `## Canadian federal Grants & Contributions (proactive disclosure): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Plan SHA-256 (approve this exact value for the first import): \`${r.plan_sha256 || 'n/a'}\``,
  ];
  if (r.source) lines.push(`- Source: ${r.source.sourceRows ?? 'n/a'} rows${r.source.apiTotal != null ? ` (data API: ${r.source.apiTotal})` : ''}, ${r.source.windowRows} in the window; excluded ${JSON.stringify(r.source.excluded || {})}; nil reports ${r.source.nilRows}`);
  if (r.counts) lines.push(`- Documents: ${r.counts.documents} (${r.counts.topParts} largest-award parts, ${r.counts.organizations} organizations); awards ${r.counts.awards}; amendments disclosed under their own reference number ${r.counts.amendmentRecords} (listed, not added); rejected ${JSON.stringify(r.rejected || {})}`);
  if (r.profiles) lines.push(`- Organization profiles: ${r.profiles.organizations ?? 'not cross-checked'}${r.profiles.withCode != null ? `, ${r.profiles.withCode} with an Open Government code, ${r.profiles.withGrants} with grants (linked by id: ${r.profiles.linkedById.join(', ') || 'none'}); disclosing organizations without a profile: ${r.profiles.grantOrgsNotInProfiles.join(', ') || 'none'}` : ''}`);
  (r.years || []).forEach((y) => {
    lines.push(`- FY ${y.fy}${y.complete ? '' : ` (${y.quarters.length} quarters)`}: ${y.agreements} awards and ${y.amendmentRecords} separately disclosed amendments from ${y.rows} rows, ${y.organizations} organizations, value ${money(y.value)} (grants ${money(y.byType.G)}, contributions ${money(y.byType.C)}, other ${money(y.byType.O)}); amended ${y.amended}; batch reports ${y.batch.agreements}; individuals ${y.individuals.agreements}; without value ${y.withoutValue}; zero or negative ${y.zeroOrNegative}; without a disclosure period ${y.agreementsWithoutPeriod}; distinct recipients ${y.recipients}; largest listed ${y.largest}.`);
  });
  if (r.documents.length) {
    const by = {}; r.documents.forEach((d) => { by[d.action] = (by[d.action] || 0) + 1; });
    const maxB = Math.max(...r.documents.map((d) => d.bytes || 0));
    lines.push(`- Actions: ${JSON.stringify(by)}; largest document ${maxB} bytes; reads ${r.reads}; written ${r.written} in ${r.transactions} transactions; backups ${r.backups}`);
  }
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-grants] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[federal-grants] ${m}`) }).then((r) => {
    console.log(`[federal-grants] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[federal-grants] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, LIMITS, MAX_TX_BYTES, parseArgs, safetyBlocks, withProvenance, chunks, runUpdate, renderSummary };
