/**
 * Senate of Canada records of the sitting senators (see engine/lib/canada-senate-records.cjs): recorded votes
 * (member_votes), the attendance register (member_attendance) and quarterly expenditures (member_expenses), keyed by the
 * official roster ids ca-sen-<senatorId>. Part of the Senate pipeline: the roster itself is written only by
 * engine/canada-senate-roster-write.cjs and is never modified here.
 *
 * DRY RUN BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-senate-records-update.cjs [--report-dir=<dir>]
 *       Read the stored official roster, fetch and validate the Senate records, compare with Firestore (one read per
 *       document). Documents that do not exist yet go to `senate-records-plan.json` with its SHA-256. Nothing is written.
 *   node engine/canada-senate-records-update.cjs --apply-plan=<file> --approve-plan=<sha256>
 *       FIRST WRITE (approval-gated): creates exactly the documents of a reviewed plan whose SHA-256 matches, each only if
 *       it is still absent (checked in a transaction).
 *   node engine/canada-senate-records-update.cjs --write [--report-dir=<dir>]
 *       Refresh (for a later, separately approved schedule): rewrites documents this script manages when their published
 *       content changed; after the first write it also creates documents of newly appointed senators. Never touches a
 *       document written by another process (e.g. the legacy CA-SEN-<name> records), never deletes.
 *
 * Each group (votes, attendance, expenses) is independent: a group that fails to fetch or validate writes nothing.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('./lib/canada-senate-records.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-senate-records-update.cjs';
const PLAN_FILE = 'senate-records-plan.json';
const GROUPS = ['votes', 'attendance', 'expenses'];
const ALLOWED_ID = /^ca-sen-\d{1,9}$|^ca-senate-divisions$/;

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

/** Default fetchers. Each group returns { docs: [{ collection, id, doc }], errors, warnings, notes }. */
function defaultFetchers({ retrievedAt }) {
  return {
    votes: async ({ senators }) => {
      const r = await R.fetchVotes({ senators, retrievedAt });
      if (r.errors.length) return { docs: [], errors: r.errors };
      return {
        docs: [{ collection: R.COLLECTIONS.votes, id: R.DIVISIONS_DOC_ID, doc: r.divisionsDoc }, ...r.memberDocs.map((d) => ({ collection: R.COLLECTIONS.votes, id: R.memberDocId(d.senatorId), doc: d }))],
        errors: [], notes: { votes: r.votes.length, numbers: `${r.votes[0].number}-${r.votes[r.votes.length - 1].number}`, latest_date: r.divisionsDoc.latest_date, ...r.notes },
      };
    },
    attendance: async ({ senators }) => {
      const r = await R.fetchAttendance({ senators, retrievedAt });
      if (r.errors.length) return { docs: [], errors: r.errors };
      return { docs: r.docs.map((d) => ({ collection: R.COLLECTIONS.attendance, id: R.memberDocId(d.senatorId), doc: d })), errors: [], warnings: r.missing.map((m) => `not in the attendance register: ${m}`), notes: { as_of: r.asOf, departed_in_register: r.departedInRegister } };
    },
    expenses: async ({ senators }) => {
      const r = await R.fetchExpenses({ senators, retrievedAt });
      if (r.errors.length) return { docs: [], errors: r.errors };
      return { docs: r.docs.map((d) => ({ collection: R.COLLECTIONS.expenses, id: R.memberDocId(d.senatorId), doc: d })), errors: [], notes: { periods: r.periods, no_quarter_yet: r.noQuarter, rows_not_sitting: r.unmatchedRows } };
    },
  };
}

function decide(stored, fresh, { activated }) {
  if (!stored) return activated ? 'create' : 'create_needs_approval';
  const owner = stored.data_refresh && stored.data_refresh.managed_by;
  if (owner !== MANAGED_BY) return 'refuse_other_owner';
  return R.contentFingerprint(stored) === R.contentFingerprint(fresh) ? 'skip_unchanged' : 'update';
}

function withProvenance(doc, { startedAt, mode, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode, refreshed_at: startedAt };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, last_updated: startedAt, data_refresh: refresh };
  for (const [k, v] of Object.entries(out)) if (v === undefined) throw new Error(`refusing to write undefined field ${k}`);
  return out;
}

async function readAll(db, items) {
  const out = new Map();
  for (let i = 0; i < items.length; i += 200) {
    const chunk = items.slice(i, i + 200);
    const refs = chunk.map((it) => db.collection(it.collection).doc(it.id));
    const snaps = typeof db.getAll === 'function' ? await db.getAll(...refs) : await Promise.all(refs.map((r) => r.get()));
    snaps.forEach((s, j) => out.set(`${chunk[j].collection}/${chunk[j].id}`, s.exists ? s.data() : null));
  }
  return out;
}

/** The stored official roster (read-only): members where officialSource == 'sencanada'. */
async function readRoster(db) {
  const snap = await db.collection('members').where('officialSource', '==', R.OFFICIAL_SOURCE).get();
  return R.sittingSenators(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

const tally = (list) => list.reduce((a, d) => { a[d] = (a[d] || 0) + 1; return a; }, {});

async function runUpdate({
  write = false, applyPlan = null, approvePlan = null,
  reportDir = path.join(os.tmpdir(), 'cv-senate-records'), now = new Date(), env = process.env, fetchers = null,
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
} = {}) {
  const startedAt = now.toISOString();
  const mode = applyPlan ? 'apply_plan' : write ? 'scheduled_write' : 'dry_run';
  const r = { mode, started_at: startedAt, status: null, firebase_project: null, senators: null, groups: {}, plan_sha256: null, plan_writes: 0, error: null, backups: 0 };
  let db = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    db = getDb();
    if (!db) throw new Error('no Firebase credentials (the stored roster is needed); nothing written');
    r.firebase_project = await verifyProject();

    if (applyPlan) {
      const text = fs.readFileSync(applyPlan, 'utf8');
      const sha = R.sha256(text);
      if (sha !== approvePlan) throw new Error(`plan SHA-256 is ${sha}, not the approved ${approvePlan}; nothing written`);
      const plan = JSON.parse(text);
      if (plan.firebase_project && plan.firebase_project !== r.firebase_project) throw new Error(`plan is for project ${plan.firebase_project}, not ${r.firebase_project}`);
      for (const item of plan.writes || []) {
        if (!Object.values(R.COLLECTIONS).includes(item.collection) || !ALLOWED_ID.test(item.id)) throw new Error(`plan targets an unexpected document ${item.collection}/${item.id}; nothing written`);
        if (!item.fields || !item.fields.data_refresh || item.fields.data_refresh.managed_by !== MANAGED_BY) throw new Error(`${item.collection}/${item.id}: plan entry is not marked as managed by this script; nothing written`);
      }
      const written = [];
      for (const item of plan.writes || []) {
        const ref = db.collection(item.collection).doc(item.id);
        await db.runTransaction(async (tx) => {
          const again = await tx.get(ref);
          if (again.exists) throw new Error(`${item.collection}/${item.id} exists now; it was absent when the plan was made. Stopped (${written.length} written).`);
          tx.set(ref, item.fields);
        });
        written.push(`${item.collection}/${item.id}`);
      }
      r.groups.apply = { written: written.length };
      r.status = 'WRITTEN';
      return r;
    }

    const senators = await readRoster(db);
    r.senators = senators.length;
    if (senators.length < 70 || senators.length > 105) throw new Error(`the stored official roster has ${senators.length} sitting senators; expected 70-105`);
    const f = fetchers || defaultFetchers({ retrievedAt: startedAt });
    const fetched = {};
    for (const g of GROUPS) {
      try {
        const out = await f[g]({ senators });
        fetched[g] = out.errors && out.errors.length ? { error: `validation failed: ${out.errors.slice(0, 5).join('; ')}`, docs: [] } : { docs: out.docs, warnings: out.warnings || [], notes: out.notes || null };
      } catch (err) {
        fetched[g] = { error: String((err && err.message) || err).slice(0, 300), docs: [] };
      }
    }

    const all = GROUPS.flatMap((g) => fetched[g].docs);
    const stored = await readAll(db, [...all, { collection: R.COLLECTIONS.votes, id: R.DIVISIONS_DOC_ID }]);
    const divisionsStored = stored.get(`${R.COLLECTIONS.votes}/${R.DIVISIONS_DOC_ID}`);
    const activated = !!(divisionsStored && divisionsStored.data_refresh && divisionsStored.data_refresh.managed_by === MANAGED_BY);
    const planWrites = [];
    for (const g of GROUPS) {
      const decisions = [];
      const refused = [];
      let failedWrites = 0;
      for (const d of fetched[g].docs) {
        const key = `${d.collection}/${d.id}`;
        const prev = stored.get(key);
        const decision = decide(prev, d.doc, { activated });
        decisions.push(decision);
        if (decision === 'refuse_other_owner') refused.push(key);
        if (decision === 'create_needs_approval') planWrites.push({ collection: d.collection, id: d.id, fields: withProvenance(d.doc, { startedAt, mode: 'approved_plan', env }) });
        if (!write || !['update', 'create'].includes(decision)) continue;
        const fields = withProvenance(d.doc, { startedAt, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual', env });
        const ref = db.collection(d.collection).doc(d.id);
        try {
          if (decision === 'update') { await backupWriter({ collection: d.collection, docId: d.id, data: prev, projectId: r.firebase_project }); r.backups += 1; }
          const prevFp = R.fingerprintStored(prev);
          await db.runTransaction(async (tx) => {
            const again = await tx.get(ref);
            if (R.fingerprintStored(again.exists ? again.data() : null) !== prevFp) throw new Error(`${key} changed after it was compared; not written`);
            tx.set(ref, fields);
          });
          decisions[decisions.length - 1] = decision === 'update' ? 'updated' : 'created';
        } catch (err) {
          failedWrites += 1;
          decisions[decisions.length - 1] = 'write_failed';
          if (failedWrites === 1) fetched[g].warnings = [...(fetched[g].warnings || []), `write failed: ${String(err.message).slice(0, 200)}`];
          if (/RESOURCE_EXHAUSTED|quota/i.test(String(err.message))) throw err;
        }
      }
      r.groups[g] = { error: fetched[g].error || null, documents: fetched[g].docs.length, decisions: tally(decisions), refused: refused.slice(0, 20), warnings: (fetched[g].warnings || []).slice(0, 30), notes: fetched[g].notes || null };
    }

    if (planWrites.length) {
      const text = `${JSON.stringify({ created_at: startedAt, firebase_project: r.firebase_project, writes: planWrites })}\n`;
      fs.writeFileSync(path.join(reportDir, PLAN_FILE), text, 'utf8');
      r.plan_sha256 = R.sha256(text);
      r.plan_writes = planWrites.length;
    }
    const groupFailed = GROUPS.filter((g) => r.groups[g].error || (r.groups[g].decisions || {}).write_failed || (r.groups[g].decisions || {}).refuse_other_owner).length;
    r.status = groupFailed === GROUPS.length ? 'FAILED' : groupFailed ? 'PARTIAL' : write ? 'DONE' : 'DRY_RUN';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 500);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'senate-records-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'senate-records-summary.md'), renderSummary(r), 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  const lines = [`## Senate of Canada records: ${r.mode}`, '', `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}${r.senators != null ? ` · ${r.senators} sitting senators (stored official roster)` : ''}`, ''];
  for (const [g, x] of Object.entries(r.groups)) {
    const dec = x.decisions ? Object.entries(x.decisions).map(([k, v]) => `${k} ${v}`).join(', ') : '';
    lines.push(`- **${g}**: ${x.error ? `FAILED (${esc(x.error)}); nothing written for this group` : `${x.documents != null ? `${x.documents} documents` : ''}${dec ? ` · ${dec}` : ''}${x.written != null ? `${x.written} written` : ''}`}`);
    for (const w of x.warnings || []) lines.push(`  - ${esc(w)}`);
    for (const k of x.refused || []) lines.push(`  - not touched (written by another process): \`${k}\``);
  }
  if (r.plan_sha256) lines.push('', `Plan: \`${PLAN_FILE}\` · ${r.plan_writes} documents to create · SHA-256 \`${r.plan_sha256}\``);
  if (r.error) lines.push('', `**${esc(r.error)}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[senate-records] ${err.message}`); process.exit(2); }
  runUpdate(args).then((r) => {
    console.log(`[senate-records] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}${r.senators != null ? `, ${r.senators} sitting senators` : ''})`);
    for (const [g, x] of Object.entries(r.groups)) console.log(`[senate-records]   ${g}: ${x.error ? `FAILED ${x.error}` : JSON.stringify(x.decisions || x)}${(x.warnings || []).length ? ` · ${x.warnings.length} warning(s)` : ''}`);
    if (r.plan_sha256) console.log(`[senate-records] plan ${PLAN_FILE}: ${r.plan_writes} documents · SHA-256 ${r.plan_sha256}`);
    if (r.error) console.error(`[senate-records] ${r.error}`);
    process.exit(['FAILED', 'PARTIAL'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, PLAN_FILE, GROUPS, ALLOWED_ID, parseArgs, decide, withProvenance, readRoster, runUpdate, renderSummary };
