/**
 * Prime Minister profile refresh: four documents of `leader_profile_data` (see engine/lib/canada-pm-profile.cjs), plus
 * read-only consistency checks of the term, mandate-priority and contact records (differences are reported, not written).
 * Workflow: .github/workflows/canada-pm-profile-update.yml (weekly, disabled until CA_PM_PROFILE_AUTO_UPDATE_ENABLED=true).
 *
 * DRY RUN BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-pm-profile-update.cjs [--report-dir=<dir>]
 *       Fetch, validate, compare with Firestore (3 document reads). Writes a plan file `pm-profile-plan.json` to the
 *       report directory and prints its SHA-256. Nothing is written to Firestore.
 *   node engine/canada-pm-profile-update.cjs --apply-plan=<file> --approve-plan=<sha256>
 *       FIRST WRITE (approval-gated): writes exactly the documents of a reviewed plan file whose SHA-256 matches, after
 *       re-checking in a transaction that each stored document is unchanged since the plan. Local backup first.
 *   node engine/canada-pm-profile-update.cjs --write [--report-dir=<dir>]
 *       Scheduled refresh: re-fetches and rewrites ONLY documents already managed by this script, and only when the
 *       published content changed. Documents not yet managed (first write) are never touched in this mode.
 *
 * Each source is independent: a source that fails to fetch or validate leaves its document unchanged and is reported.
 * Nothing is ever deleted. Document ids are fixed (DOC_IDS); the existing ca-carney-senior-advisors id is kept.
 * Importing this file never runs anything (main() is guarded).
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./lib/canada-pm-profile.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-pm-profile-update.cjs';
const PLAN_FILE = 'pm-profile-plan.json';
const SOURCES = ['advisors', 'ethics', 'activity', 'expenses'];
/** Stored records compared read-only with their official sources each run (drift is reported, never written here). */
const CHECKED_DOCS = { term_information: 'ca-carney-term-information', key_policy_areas: 'ca-carney-key-policy-areas', contact_information: 'ca-carney-contact-information' };

function parseArgs(argv) {
  const out = { write: false, reportDir: null, applyPlan: null, approvePlan: null };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--write') out.write = true;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else if (key === '--apply-plan' && val) out.applyPlan = path.resolve(val);
    else if (key === '--approve-plan' && /^[0-9a-f]{64}$/.test(val)) out.approvePlan = val;
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --report-dir=<dir>, --apply-plan=<file> --approve-plan=<sha256>)`);
  }
  if (!!out.applyPlan !== !!out.approvePlan) throw new Error('--apply-plan and --approve-plan must be given together');
  if (out.applyPlan && out.write) throw new Error('--apply-plan cannot be combined with --write');
  return out;
}

/** Default fetchers: each returns { doc, errors, warnings }. */
function defaultFetchers({ retrievedAt, today }) {
  return {
    advisors: async () => { const { doc, pmoAddress } = await P.fetchAdvisors({ retrievedAt }); return { doc, pmoAddress, errors: P.validateAdvisorsDoc(doc) }; },
    ethics: async () => {
      const r = await P.fetchEthics({ retrievedAt });
      return { doc: r.doc, errors: P.validateEthicsDoc(r.doc, { clientIds: r.clientIds, expectedTotal: r.total, today }) };
    },
    activity: async () => { const doc = await P.fetchActivity({ retrievedAt }); return { doc, errors: P.validateActivityDoc(doc, { today }) }; },
    expenses: async () => { const doc = await P.fetchExpenses({ retrievedAt }); return { doc, errors: P.validateExpensesDoc(doc, { today }) }; },
    checks: () => P.fetchChecks(),
  };
}

/**
 * Decision for one document. Pure.
 *  create_needs_approval | replace_needs_approval  (not managed yet: only --apply-plan may write it)
 *  update | skip_unchanged | refuse_other_owner
 */
function decide(stored, fresh) {
  if (!stored) return 'create_needs_approval';
  const owner = stored.data_refresh && stored.data_refresh.managed_by;
  if (!owner) return 'replace_needs_approval';
  if (owner !== MANAGED_BY) return 'refuse_other_owner';
  return P.contentFingerprint(stored) === P.contentFingerprint(fresh) ? 'skip_unchanged' : 'update';
}

function withProvenance(doc, { startedAt, mode, previousFingerprint, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode, refreshed_at: startedAt, previous_fingerprint: previousFingerprint || null };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, last_updated: startedAt, data_refresh: refresh };
  for (const [k, v] of Object.entries(out)) if (v === undefined) throw new Error(`refusing to write undefined field ${k}`);
  return out;
}

function renderSummary(r) {
  const lines = [`## Prime Minister profile refresh: ${r.mode}`, '', `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`, ''];
  for (const d of r.docs) lines.push(`- \`${P.COLLECTION}/${d.id}\` (${d.source}): **${d.decision || 'n/a'}**${d.count != null ? ` · ${d.count} entries` : ''}${d.error ? ` · ${String(d.error).replace(/\|/g, '/')}` : ''}`);
  if (r.plan_sha256) lines.push('', `Plan: \`${PLAN_FILE}\` · SHA-256 \`${r.plan_sha256}\``);
  if (r.drift && r.drift.length) lines.push('', '**Stored records that differ from the official source (correct them through an approved write):**', ...r.drift.map((x) => `- ${x.replace(/\|/g, '/')}`));
  if (r.check_error) lines.push('', `Consistency check could not run: ${String(r.check_error).replace(/\|/g, '/')}`);
  if (r.error) lines.push('', `**${String(r.error).replace(/\|/g, '/')}**`);
  return `${lines.join('\n')}\n`;
}

const countOf = (doc) => (doc ? (doc.advisors || doc.declarations || doc.items || doc.periods || []).length : null);

async function runUpdate({
  write = false,
  applyPlan = null,
  approvePlan = null,
  reportDir = path.join(os.tmpdir(), 'cv-pm-profile'),
  now = new Date(),
  env = process.env,
  fetchers = null,
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
} = {}) {
  const startedAt = now.toISOString();
  const today = startedAt.slice(0, 10);
  const mode = applyPlan ? 'apply_plan' : write ? 'scheduled_write' : 'dry_run';
  const r = { mode, started_at: startedAt, status: null, firebase_project: null, docs: [], plan_sha256: null, error: null, backups: [], drift: [], check_error: null };
  let db = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    if (applyPlan) {
      const text = fs.readFileSync(applyPlan, 'utf8');
      const sha = P.sha256(text);
      if (sha !== approvePlan) throw new Error(`plan SHA-256 is ${sha}, not the approved ${approvePlan}; nothing written`);
      const plan = JSON.parse(text);
      db = getDb();
      if (!db) throw new Error('no Firebase credentials; nothing written');
      r.firebase_project = await verifyProject();
      if (plan.firebase_project && plan.firebase_project !== r.firebase_project) throw new Error(`plan is for project ${plan.firebase_project}, not ${r.firebase_project}`);
      for (const item of plan.writes || []) {
        if (!Object.values(P.DOC_IDS).includes(item.id)) throw new Error(`plan targets an unexpected document ${item.id}`);
        const ref = db.collection(P.COLLECTION).doc(item.id);
        const before = await ref.get();
        if (P.fingerprintStored(before.exists ? before.data() : null) !== item.previous_fingerprint) throw new Error(`${item.id} changed since the plan was made; nothing further written`);
        if (before.exists) r.backups.push(await backupWriter({ collection: P.COLLECTION, docId: item.id, data: before.data(), projectId: r.firebase_project }));
        await db.runTransaction(async (tx) => {
          const again = await tx.get(ref);
          if (P.fingerprintStored(again.exists ? again.data() : null) !== item.previous_fingerprint) throw new Error(`${item.id} changed during the write; not written`);
          tx.set(ref, item.fields); // full replacement with the reviewed fields (the previous version is in the local backup)
        });
        r.docs.push({ id: item.id, source: item.source, decision: 'written', count: countOf(item.fields) });
      }
      r.status = 'WRITTEN';
      return r;
    }

    const f = fetchers || defaultFetchers({ retrievedAt: startedAt, today });
    const fetched = {};
    for (const s of SOURCES) {
      try {
        const out = await f[s]();
        fetched[s] = out.errors && out.errors.length ? { error: `validation failed: ${out.errors.slice(0, 5).join('; ')}` } : { doc: out.doc, pmoAddress: out.pmoAddress };
      } catch (err) {
        fetched[s] = { error: String((err && err.message) || err).slice(0, 300) };
      }
    }

    db = getDb();
    if (!db) {
      if (write) throw new Error('no Firebase credentials; nothing written');
      r.status = 'NOT_COMPARED';
      r.docs = SOURCES.map((s) => ({ id: P.DOC_IDS[s], source: s, decision: fetched[s].error ? 'source_failed' : 'validated', count: countOf(fetched[s].doc), error: fetched[s].error }));
      return r;
    }
    r.firebase_project = await verifyProject();

    const planWrites = [];
    for (const s of SOURCES) {
      const id = P.DOC_IDS[s];
      const entry = { id, source: s, decision: null, count: countOf(fetched[s].doc), error: fetched[s].error || null };
      r.docs.push(entry);
      if (fetched[s].error) { entry.decision = 'source_failed'; continue; }
      const ref = db.collection(P.COLLECTION).doc(id);
      const snap = await ref.get();
      const stored = snap.exists ? snap.data() : null;
      entry.decision = decide(stored, fetched[s].doc);
      const prevFp = P.fingerprintStored(stored);
      if (entry.decision.endsWith('needs_approval')) {
        planWrites.push({ id, source: s, decision: entry.decision, previous_fingerprint: prevFp, fields: withProvenance(fetched[s].doc, { startedAt, mode: 'approved_plan', previousFingerprint: prevFp, env }) });
      } else if (entry.decision === 'update' && write) {
        const fields = withProvenance(fetched[s].doc, { startedAt, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', previousFingerprint: prevFp, env });
        r.backups.push(await backupWriter({ collection: P.COLLECTION, docId: id, data: stored, projectId: r.firebase_project }));
        await db.runTransaction(async (tx) => {
          const again = await tx.get(ref);
          if (P.fingerprintStored(again.exists ? again.data() : null) !== prevFp) throw new Error(`${id} changed after it was compared; not written`);
          tx.set(ref, fields);
        });
        entry.decision = 'updated';
      }
    }
    // Read-only consistency checks: a source that cannot be reached is reported; differences are reported as drift.
    try {
      const official = f.checks ? await f.checks() : null;
      if (official) {
        const stored = {};
        for (const [section, id] of Object.entries(CHECKED_DOCS)) {
          const snap = await db.collection(P.COLLECTION).doc(id).get();
          stored[section] = snap.exists ? snap.data() : null;
        }
        r.drift = P.compareChecks({ ...official, pmoAddress: fetched.advisors && fetched.advisors.pmoAddress }, stored);
      }
    } catch (err) {
      r.check_error = String((err && err.message) || err).slice(0, 300);
    }

    if (planWrites.length) {
      const text = `${JSON.stringify({ created_at: startedAt, firebase_project: r.firebase_project, collection: P.COLLECTION, writes: planWrites }, null, 2)}\n`;
      fs.writeFileSync(path.join(reportDir, PLAN_FILE), text, 'utf8');
      r.plan_sha256 = P.sha256(text);
    }
    const failed = r.docs.filter((d) => d.decision === 'source_failed' || d.decision === 'refuse_other_owner').length;
    r.status = failed === SOURCES.length ? 'FAILED' : failed ? 'PARTIAL' : r.drift.length || r.check_error ? 'DRIFT' : write ? 'DONE' : 'DRY_RUN';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 500);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'pm-profile-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'pm-profile-summary.md'), renderSummary(r), 'utf8');
  }
  return r;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[pm-profile] ${err.message}`);
    process.exit(1);
  }
  runUpdate({ write: args.write, applyPlan: args.applyPlan, approvePlan: args.approvePlan, ...(args.reportDir && { reportDir: args.reportDir }) }).then((r) => {
    console.log(`[pm-profile] ${r.mode}: ${r.status}${r.firebase_project ? ` (project ${r.firebase_project})` : ''}`);
    for (const d of r.docs) console.log(`[pm-profile]   ${d.id}: ${d.decision}${d.count != null ? ` (${d.count})` : ''}${d.error ? ` - ${d.error}` : ''}`);
    for (const x of r.drift || []) console.log(`[pm-profile]   drift: ${x}`);
    if (r.check_error) console.log(`[pm-profile]   consistency check could not run: ${r.check_error}`);
    if (r.plan_sha256) console.log(`[pm-profile] plan ${PLAN_FILE} SHA-256 ${r.plan_sha256}`);
    if (r.error) console.log(`[pm-profile] ${r.error}`);
    if (['FAILED', 'PARTIAL', 'DRIFT'].includes(r.status)) process.exitCode = 1;
  });
}

module.exports = { MANAGED_BY, PLAN_FILE, SOURCES, CHECKED_DOCS, parseArgs, decide, withProvenance, renderSummary, runUpdate };
