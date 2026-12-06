/**
 * House of Commons member records refresh (see engine/lib/canada-house-records.cjs): recorded divisions and each sitting
 * MP's ballots (member_votes), committee memberships and parliamentary positions (member_committees), and quarterly
 * expenditures (member_expenses). Workflow: .github/workflows/canada-house-records-update.yml (weekly, disabled until
 * CA_HOUSE_RECORDS_AUTO_UPDATE_ENABLED=true).
 *
 * DRY RUN BY DEFAULT. Modes (anything else is refused):
 *   node engine/canada-house-records-update.cjs [--report-dir=<dir>]
 *       Fetch, validate, compare with Firestore (one read per document). Documents that do not exist yet are written to a
 *       plan file `house-records-plan.json` in the report directory, with its SHA-256. Nothing is written to Firestore.
 *   node engine/canada-house-records-update.cjs --apply-plan=<file> --approve-plan=<sha256>
 *       FIRST WRITE (approval-gated): creates exactly the documents of a reviewed plan whose SHA-256 matches, each only if it
 *       still does not exist (checked in a transaction).
 *   node engine/canada-house-records-update.cjs --write [--report-dir=<dir>]
 *       Scheduled refresh: rewrites documents this script manages when their published content changed. Once the shared
 *       divisions document is managed (after the approved first write), it also creates the documents of MPs who joined
 *       the House since (by-elections); it never touches a document another process wrote.
 *
 * Each group (votes, committees, expenses) is independent: a group that fails to fetch or validate leaves its documents
 * unchanged (the last verified data stays) and the run is reported as PARTIAL. Nothing is ever deleted; documents of MPs
 * who leave the House stay as they were. Importing this file never runs anything (main() is guarded).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./lib/canada-house-records.cjs');

const MANAGED_BY = 'civic-voice-app engine/canada-house-records-update.cjs';
const PLAN_FILE = 'house-records-plan.json';
const GROUPS = ['committees', 'votes', 'expenses'];
const ALLOWED_ID = /^ca-mp-\d{1,9}$|^ca-house-divisions$/;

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

/** Default fetchers. Each group returns { docs: [{ collection, id, doc }], errors, warnings }. */
function defaultFetchers({ retrievedAt, today }) {
  return {
    roster: () => H.fetchRoster(),
    committees: async ({ members }) => {
      const r = await H.fetchCommittees({ members, retrievedAt, now: retrievedAt });
      return { docs: r.docs.map((d) => ({ collection: H.COLLECTIONS.committees, id: H.memberDocId(d.personId), doc: d })), errors: r.errors, warnings: r.failed.map((f) => `member profile not read (previous record kept): ${f}`) };
    },
    votes: async ({ members, speakerIds }) => {
      const r = await H.fetchVotes({ members, retrievedAt, today, speakerIds });
      if (r.errors.length) return { docs: [], errors: r.errors };
      return { docs: [{ collection: H.COLLECTIONS.votes, id: H.DIVISIONS_DOC_ID, doc: r.divisionsDoc }, ...r.memberDocs.map((d) => ({ collection: H.COLLECTIONS.votes, id: H.memberDocId(d.personId), doc: d }))], errors: [] };
    },
    expenses: async ({ members }) => {
      const r = await H.fetchExpenses({ members, retrievedAt });
      if (r.errors.length) return { docs: [], errors: r.errors };
      return { docs: r.docs.map((d) => ({ collection: H.COLLECTIONS.expenses, id: H.memberDocId(d.personId), doc: d })), errors: [], warnings: r.warnings };
    },
  };
}

/**
 * Decision for one document. Pure.
 *  create (scheduled, after activation) | create_needs_approval | update | skip_unchanged | refuse_other_owner
 */
function decide(stored, fresh, { activated }) {
  if (!stored) return activated ? 'create' : 'create_needs_approval';
  const owner = stored.data_refresh && stored.data_refresh.managed_by;
  if (owner !== MANAGED_BY) return 'refuse_other_owner';
  return H.contentFingerprint(stored) === H.contentFingerprint(fresh) ? 'skip_unchanged' : 'update';
}

function withProvenance(doc, { startedAt, mode, env = process.env }) {
  const refresh = { managed_by: MANAGED_BY, mode, refreshed_at: startedAt };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const out = { ...doc, last_updated: startedAt, data_refresh: refresh };
  for (const [k, v] of Object.entries(out)) if (v === undefined) throw new Error(`refusing to write undefined field ${k}`);
  return out;
}

/** Reads many documents (getAll in chunks when available). Returns Map(key -> data|null). */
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

const tally = (list) => list.reduce((a, d) => { a[d] = (a[d] || 0) + 1; return a; }, {});

async function runUpdate({
  write = false,
  applyPlan = null,
  approvePlan = null,
  reportDir = path.join(os.tmpdir(), 'cv-house-records'),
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
  const r = { mode, started_at: startedAt, status: null, firebase_project: null, members: null, groups: {}, plan_sha256: null, plan_writes: 0, error: null, backups: 0 };
  let db = null;
  fs.mkdirSync(reportDir, { recursive: true });
  try {
    if (applyPlan) {
      const text = fs.readFileSync(applyPlan, 'utf8');
      const sha = H.sha256(text);
      if (sha !== approvePlan) throw new Error(`plan SHA-256 is ${sha}, not the approved ${approvePlan}; nothing written`);
      const plan = JSON.parse(text);
      db = getDb();
      if (!db) throw new Error('no Firebase credentials; nothing written');
      r.firebase_project = await verifyProject();
      if (plan.firebase_project && plan.firebase_project !== r.firebase_project) throw new Error(`plan is for project ${plan.firebase_project}, not ${r.firebase_project}`);
      const written = [];
      for (const item of plan.writes || []) {
        if (!Object.values(H.COLLECTIONS).includes(item.collection) || !ALLOWED_ID.test(item.id)) throw new Error(`plan targets an unexpected document ${item.collection}/${item.id}`);
        if (!item.fields || !item.fields.data_refresh || item.fields.data_refresh.managed_by !== MANAGED_BY) throw new Error(`${item.collection}/${item.id}: plan entry is not marked as managed by this script`);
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

    const f = fetchers || defaultFetchers({ retrievedAt: startedAt, today });
    const members = await f.roster();
    r.members = members.length;
    const fetched = {};
    let speakerIds = new Set();
    for (const g of GROUPS) {
      try {
        const out = await f[g]({ members, speakerIds });
        fetched[g] = out.errors && out.errors.length ? { error: `validation failed: ${out.errors.slice(0, 5).join('; ')}`, docs: [] } : { docs: out.docs, warnings: out.warnings || [] };
        if (g === 'committees' && !fetched[g].error) speakerIds = H.speakerIdsFrom(out.docs.map((d) => d.doc));
      } catch (err) {
        fetched[g] = { error: String((err && err.message) || err).slice(0, 300), docs: [] };
      }
    }

    db = getDb();
    if (!db) {
      if (write) throw new Error('no Firebase credentials; nothing written');
      r.status = 'NOT_COMPARED';
      for (const g of GROUPS) r.groups[g] = { error: fetched[g].error || null, documents: fetched[g].docs.length, warnings: fetched[g].warnings || [] };
      return r;
    }
    r.firebase_project = await verifyProject();

    const all = GROUPS.flatMap((g) => fetched[g].docs.map((d) => ({ ...d, group: g })));
    const stored = await readAll(db, [...all, { collection: H.COLLECTIONS.votes, id: H.DIVISIONS_DOC_ID }]);
    const divisionsStored = stored.get(`${H.COLLECTIONS.votes}/${H.DIVISIONS_DOC_ID}`);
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
          const prevFp = H.fingerprintStored(prev);
          await db.runTransaction(async (tx) => {
            const again = await tx.get(ref);
            if (H.fingerprintStored(again.exists ? again.data() : null) !== prevFp) throw new Error(`${key} changed after it was compared; not written`);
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
      r.groups[g] = { error: fetched[g].error || null, documents: fetched[g].docs.length, decisions: tally(decisions), refused: refused.slice(0, 20), warnings: (fetched[g].warnings || []).slice(0, 30) };
    }

    if (planWrites.length) {
      const text = `${JSON.stringify({ created_at: startedAt, firebase_project: r.firebase_project, writes: planWrites })}\n`;
      fs.writeFileSync(path.join(reportDir, PLAN_FILE), text, 'utf8');
      r.plan_sha256 = H.sha256(text);
      r.plan_writes = planWrites.length;
    }
    const groupFailed = GROUPS.filter((g) => r.groups[g].error || (r.groups[g].decisions || {}).write_failed || (r.groups[g].decisions || {}).refuse_other_owner).length;
    const partialWarnings = GROUPS.some((g) => (r.groups[g].warnings || []).some((w) => /not read|write failed/.test(w)));
    r.status = groupFailed === GROUPS.length ? 'FAILED' : groupFailed || partialWarnings ? 'PARTIAL' : write ? 'DONE' : 'DRY_RUN';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 500);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.writeFileSync(path.join(reportDir, 'house-records-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'house-records-summary.md'), renderSummary(r), 'utf8');
  }
  return r;
}

function renderSummary(r) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  const lines = [`## House of Commons member records: ${r.mode}`, '', `Result: **${r.status}** · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}${r.members != null ? ` · ${r.members} sitting MPs` : ''}`, ''];
  for (const [g, x] of Object.entries(r.groups)) {
    const dec = x.decisions ? Object.entries(x.decisions).map(([k, v]) => `${k} ${v}`).join(', ') : '';
    lines.push(`- **${g}**: ${x.error ? `FAILED (${esc(x.error)}); previous records kept` : `${x.documents != null ? `${x.documents} documents` : ''}${dec ? ` · ${dec}` : ''}${x.written != null ? `${x.written} written` : ''}`}`);
    for (const w of x.warnings || []) lines.push(`  - ${esc(w)}`);
    for (const k of x.refused || []) lines.push(`  - not touched (written by another process): \`${k}\``);
  }
  if (r.plan_sha256) lines.push('', `Plan: \`${PLAN_FILE}\` · ${r.plan_writes} documents to create · SHA-256 \`${r.plan_sha256}\``);
  if (r.error) lines.push('', `**${esc(r.error)}**`);
  return `${lines.join('\n')}\n`;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[house-records] ${err.message}`);
    process.exit(2);
  }
  runUpdate(args).then((r) => {
    console.log(`[house-records] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}${r.members != null ? `, ${r.members} sitting MPs` : ''})`);
    for (const [g, x] of Object.entries(r.groups)) console.log(`[house-records]   ${g}: ${x.error ? `FAILED ${x.error}` : JSON.stringify(x.decisions || x)}${(x.warnings || []).length ? ` · ${x.warnings.length} warning(s)` : ''}`);
    if (r.plan_sha256) console.log(`[house-records] plan ${PLAN_FILE}: ${r.plan_writes} documents · SHA-256 ${r.plan_sha256}`);
    if (r.error) console.error(`[house-records] ${r.error}`);
    process.exit(['FAILED', 'PARTIAL'].includes(r.status) ? 1 : 0);
  });
}

module.exports = { MANAGED_BY, PLAN_FILE, GROUPS, parseArgs, decide, withProvenance, runUpdate, renderSummary };
