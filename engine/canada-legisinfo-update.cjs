/**
 * Automatic refresh of the official Canadian federal bills (LEGISinfo) in `bills/legisinfo-<parliament>-<session>-<c|s>-<n>`.
 * Same source, normalisation and validation as engine/canada-legisinfo-ingest.cjs (engine/lib/legisinfo.cjs); no AI.
 * Workflow: .github/workflows/canada-legisinfo-update.yml (disabled until CA_BILLS_AUTO_UPDATE_ENABLED=true).
 *
 * DRY RUN BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-legisinfo-update.cjs [--report-dir=<dir>] [--session=45-1]
 *       Fetch, validate and compare with Firestore (read-only Admin credentials). Nothing is written.
 *   node engine/canada-legisinfo-update.cjs --write [--report-dir=<dir>] [--session=45-1]
 *       Creates bills introduced since the last run and rewrites official records whose published data changed (status,
 *       stage, dates, sponsor, legislative history, bill-text versions).
 *
 * What it can write: only `bills/legisinfo-*` ids, only when the stored document is absent or is already a LEGISinfo
 * record (`officialSource: 'legisinfo'`). It never deletes, never touches seeded `ca-bill-*` or legacy documents, never
 * reads or writes `vote_counts` / `citizen_votes`, and keeps vote ids unchanged (they derive from the document id).
 *
 * When the official source fails, the last verified data stays:
 *   - the list feed cannot be read or fails validation  -> nothing is written (FAILED);
 *   - a bill's detail record is missing or disagrees     -> that bill is not written, its stored record stays (PARTIAL);
 *   - the feed lists far fewer bills than are stored     -> nothing is written (BLOCKED);
 *   - more creations or updates than a normal day brings -> nothing is written (BLOCKED); a large change such as a schema
 *     change goes through the reviewed, approval-gated writer (engine/canada-legisinfo-write.cjs) instead.
 * Each update is preceded by a local backup of the stored document and re-checked in a transaction.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib/legisinfo.cjs');
const ingest = require('./canada-legisinfo-ingest.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-legisinfo-update.cjs';
const COLLECTION = 'bills';
/** Above these a run writes nothing and asks for a reviewed plan (normal sitting days bring a handful of each). */
const LIMITS = { maxCreates: 60, maxUpdates: 80, minFeedShare: 0.9 };

function parseArgs(argv) {
  const out = { write: false, reportDir: null, session: '45-1' };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--session' && /^\d{1,3}-\d{1,2}$/.test(val)) out.session = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --report-dir=<dir>, --session=<parliament-session>)`);
  }
  return out;
}

/** create | update | skip_unchanged | refuse_not_official. Pure. */
function decide(stored, fresh) {
  if (!stored) return 'create';
  if (stored.officialSource !== L.OFFICIAL_SOURCE || !L.DOC_ID_RE.test(String(fresh.id))) return 'refuse_not_official';
  return L.changedFields(stored, fresh).length ? 'update' : 'skip_unchanged';
}

function withProvenance(doc, { startedAt, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', refreshed_at: startedAt };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, data_refresh: refresh };
  for (const [k, v] of Object.entries(out)) if (v === undefined) throw new Error(`refusing to write undefined field ${k}`);
  return out;
}

const tally = (list) => list.reduce((a, d) => { a[d] = (a[d] || 0) + 1; return a; }, {});

async function runUpdate({
  write = false,
  session = '45-1',
  reportDir = path.join(os.tmpdir(), 'cv-legisinfo-update'),
  now = new Date(),
  env = process.env,
  fetchOfficial = (args) => ingest.fetchOfficial(args),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
  limits = LIMITS,
  log = () => {},
} = {}) {
  const startedAt = now.toISOString();
  const r = {
    mode: write ? 'write' : 'check', session, started_at: startedAt, status: null, firebase_project: null,
    official_bills: null, stored_bills: null, rejected: [], warnings: [], decisions: {}, changes: [], refused: [], removed_from_source: [],
    backups: 0, error: null,
  };
  let db = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    L.parseSession(session);
    // 1. Official source. A feed that cannot be read or fails validation stops the run before Firestore is touched.
    const { rows, details, failures } = await fetchOfficial({ session, log });
    const { docs, rejected, warnings } = ingest.buildProposal({ rows, details, failures, session, retrievedAt: startedAt });
    r.official_bills = docs.length;
    r.rejected = rejected;
    r.warnings = warnings.slice(0, 50);

    // 2. Stored official records of this session (read-only query; one read per stored bill).
    db = getDb();
    if (!db) {
      if (write) throw new Error('no Firebase credentials; nothing written');
      r.status = 'NOT_COMPARED';
      return r;
    }
    r.firebase_project = await verifyProject();
    const snap = await db.collection(COLLECTION).where('parliamentSession', '==', session).where('officialSource', '==', L.OFFICIAL_SOURCE).get();
    const stored = new Map(snap.docs.map((d) => [d.id, d.data()]));
    r.stored_bills = stored.size;
    const freshIds = new Set(docs.map((d) => d.id));
    r.removed_from_source = [...stored.keys()].filter((id) => !freshIds.has(id)).sort(); // reported only, never deleted

    // Absent ids need their own read: a non-LEGISinfo document may sit at a legisinfo-* id.
    const plan = [];
    for (const doc of docs) {
      let prev = stored.has(doc.id) ? stored.get(doc.id) : undefined;
      if (prev === undefined) {
        const s = await db.collection(COLLECTION).doc(doc.id).get();
        prev = s.exists ? s.data() : null;
      }
      const decision = decide(prev, doc);
      plan.push({ doc, prev, decision });
      if (decision === 'refuse_not_official') r.refused.push(doc.id);
      if (decision === 'create' || decision === 'update') {
        const fields = decision === 'update' ? L.changedFields(prev, doc) : ['(new bill)'];
        r.changes.push({ id: doc.id, billNumber: doc.billNumber, action: decision, fields, ...(prev && prev.status !== doc.status ? { status: { from: prev.status || null, to: doc.status } } : {}) });
      }
    }
    const counts = tally(plan.map((p) => p.decision));
    r.decisions = { ...counts };

    // 3. Safety limits: a shrinking feed or an unusually large change writes nothing.
    const blocked = [];
    if (stored.size && docs.length < Math.floor(stored.size * limits.minFeedShare)) blocked.push(`the official feed lists ${docs.length} valid bills but ${stored.size} are stored; refusing to treat it as complete`);
    if ((counts.create || 0) > limits.maxCreates) blocked.push(`${counts.create} new bills exceed the limit of ${limits.maxCreates} per run`);
    if ((counts.update || 0) > limits.maxUpdates) blocked.push(`${counts.update} changed bills exceed the limit of ${limits.maxUpdates} per run`);
    if (blocked.length) {
      r.status = 'BLOCKED';
      r.error = `${blocked.join('; ')}. Nothing was written: review the run with engine/canada-legisinfo-ingest.cjs and apply an approved plan with engine/canada-legisinfo-write.cjs.`;
      return r;
    }
    if (!write) {
      r.status = rejected.length || r.refused.length ? 'PARTIAL' : 'DRY_RUN';
      return r;
    }

    // 4. Writes: create only if still absent; update only if the stored record did not change since it was compared.
    let failed = 0;
    for (const p of plan) {
      if (p.decision !== 'create' && p.decision !== 'update') continue;
      const ref = db.collection(COLLECTION).doc(p.doc.id);
      const fields = withProvenance(p.doc, { startedAt, env });
      try {
        if (p.decision === 'update') { await backupWriter({ collection: COLLECTION, docId: p.doc.id, data: p.prev, projectId: r.firebase_project }); r.backups += 1; }
        const before = p.prev ? L.fingerprint(p.prev) : null;
        await db.runTransaction(async (tx) => {
          const again = await tx.get(ref);
          if (p.decision === 'create') {
            if (again.exists) throw new Error(`${p.doc.id} appeared after it was compared; not written`);
            tx.create(ref, fields);
          } else {
            if (!again.exists || L.fingerprint(again.data()) !== before || again.data().officialSource !== L.OFFICIAL_SOURCE) throw new Error(`${p.doc.id} changed after it was compared; not written`);
            tx.set(ref, fields, { merge: true });
          }
        });
        r.decisions[p.decision === 'create' ? 'created' : 'updated'] = (r.decisions[p.decision === 'create' ? 'created' : 'updated'] || 0) + 1;
      } catch (err) {
        failed += 1;
        r.decisions.write_failed = (r.decisions.write_failed || 0) + 1;
        if (failed <= 5) r.warnings.push({ billNumber: p.doc.billNumber, message: `write failed: ${String(err.message).slice(0, 200)}` });
        if (/RESOURCE_EXHAUSTED|quota/i.test(String(err.message))) throw err;
      }
    }
    r.status = failed || rejected.length || r.refused.length ? 'PARTIAL' : 'DONE';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 500);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'legisinfo-update-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'legisinfo-update-summary.md'), renderSummary(r), 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  const dec = Object.entries(r.decisions || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  const lines = [
    `## Canadian federal bills (LEGISinfo ${r.session}): ${r.mode}`, '',
    `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, '',
    `- Official bills (valid): ${r.official_bills ?? 'n/a'} · stored official records: ${r.stored_bills ?? 'n/a'}${dec ? ` · ${dec}` : ''}`,
  ];
  if (r.rejected.length) { lines.push(`- Not written, previous record kept (${r.rejected.length}):`); r.rejected.slice(0, 20).forEach((x) => lines.push(`  - ${x.billNumber}: ${esc(x.reasons.join('; '))}`)); }
  if (r.refused.length) lines.push(`- Not touched (the id holds a non-LEGISinfo document): ${r.refused.slice(0, 20).map((x) => `\`${x}\``).join(', ')}`);
  if (r.removed_from_source.length) lines.push(`- Stored but no longer in the official feed (kept, never deleted): ${r.removed_from_source.slice(0, 20).join(', ')}`);
  if (r.changes.length) {
    lines.push('', '| Bill | Change | Fields |', '|---|---|---|');
    r.changes.slice(0, 80).forEach((c) => lines.push(`| ${c.billNumber} | ${c.action}${c.status ? `: ${esc(c.status.from)} → ${esc(c.status.to)}` : ''} | ${esc(c.fields.join(', '))} |`));
  }
  if (r.warnings.length) { lines.push('', 'Warnings:'); r.warnings.slice(0, 20).forEach((w) => lines.push(`- ${w.billNumber ? `${w.billNumber}: ` : ''}${esc(w.message || w)}`)); }
  if (r.error) lines.push('', `**${esc(r.error)}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[legisinfo-update] ${err.message}`);
    process.exit(2);
  }
  runUpdate({ ...args, log: (m) => console.log(`[legisinfo-update] ${m}`) }).then((r) => {
    console.log(`[legisinfo-update] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, official ${r.official_bills ?? 'n/a'}, stored ${r.stored_bills ?? 'n/a'}) ${JSON.stringify(r.decisions)}`);
    if (r.error) console.error(`[legisinfo-update] ${r.error}`);
    process.exit(['FAILED', 'PARTIAL', 'BLOCKED'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, COLLECTION, LIMITS, parseArgs, decide, withProvenance, runUpdate, renderSummary };
