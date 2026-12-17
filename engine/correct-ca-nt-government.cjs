/**
 * One-time correction of the Northwest Territories' government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-NT       Commissioner, Premier biography and start, cabinet, population, websites,
 *                                         review flags
 *   subnational_leader_transparency/CA-NT Premier's office contact details removed (no current official source)
 *
 *   node engine/correct-ca-nt-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-nt-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup of both documents is saved first and the result is read back. Fields not listed below
 * are never touched. Refuses to run if the stored Premier is not R.J. Simpson or the stored Commissioner is neither the
 * seed value (Jodie Ferris) nor the current one.
 *
 * Sources (checked 2026-12-16):
 *   Commissioner  https://www.ntlegislativeassembly.ca/ (Commissioner page): "On May 14, 2024, Gerald W. Kisoun was named
 *                 the Commissioner of the Northwest Territories"; https://www.commissioner.gov.nt.ca/en/biography (lives
 *                 in Inuvik; former RCMP member; Polar Medal).
 *   Premier       https://gnwt.ca/your-government/premier-cabinet-and-committees/premier-rj-simpson — Premier and Minister
 *                 of Executive and Indigenous Affairs; elected Premier in 2023; first elected MLA for Hay River North in
 *                 2015; sworn in by the Commissioner in December 2023 (no exact day is given, so leader_since is the month).
 *   Cabinet       https://gnwt.ca/your-government/premier-cabinet-and-committees (page updated 2026-09-18).
 *   Consensus     https://www.ntlegislativeassembly.ca/legislative-business/how-legislative-assembly-works/consensus-government
 *                 — no parties; all 19 MLAs are elected as independents.
 *   Population    Statistics Canada Table 17-10-0009-01, Northwest Territories, October 1, 2026: 45,973.
 *   Contacts      The stored Premier's office phone, address and email came from gov.nt.ca, which now says it is no longer
 *                 updated; no current GNWT page publishes them, so they are removed (founder decision 2026-12-16).
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-16';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-NT' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-NT' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const CABINET_URL = 'https://gnwt.ca/your-government/premier-cabinet-and-committees';
const CONSENSUS_URL = 'https://www.ntlegislativeassembly.ca/legislative-business/how-legislative-assembly-works/consensus-government';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
const CABINET = [
  { name: 'R.J. Simpson', role: 'premier', title: 'Premier; Minister of Executive and Indigenous Affairs' },
  minister('Caroline Wawzonek', 'Deputy Premier', 'Minister of Finance', 'Minister Responsible for Strategic Infrastructure, Energy and Supply Chains', 'Minister Responsible for the Northwest Territories Power Corporation'),
  minister('Caitlin Cleveland', 'Minister of Education, Culture and Employment', 'Minister of Industry, Tourism and Investment'),
  minister('Lucy Kuptana', 'Minister Responsible for Housing NWT', 'Minister Responsible for the Status of Women'),
  minister('Jay MacDonald', 'Minister of Environment and Climate Change', 'Minister of Justice'),
  minister('Vince McKay', 'Minister of Municipal and Community Affairs', 'Minister of Infrastructure', "Minister Responsible for the Workers' Safety and Compensation Commission", 'Minister Responsible for the Public Utilities Board'),
  minister('Denny Rodgers', 'Minister of Health and Social Services'),
];

const JUR_FIELDS = {
  deputy_leader_name: 'Gerald W. Kisoun',
  deputy_leader_title: 'Commissioner',
  deputy_leader_since: '2024-05-14',
  deputy_leader_bio: 'Gerald W. Kisoun was named Commissioner of the Northwest Territories on May 14, 2024. He lives in Inuvik and has served on boards and committees including the Gwich’in Land and Water Board and the Northwest Territories Tourism Board.',
  deputy_leader_source_url: 'https://www.commissioner.gov.nt.ca/en/biography',
  leader_since: '2023-12',
  leader_bio: 'R.J. Simpson is the Premier of the Northwest Territories and Minister of Executive and Indigenous Affairs. First elected as the MLA for Hay River North in 2015, he was chosen as Premier by the Members of the Legislative Assembly in 2023 under the territory’s consensus system of government, and was sworn in in December 2023.',
  leader_bio_source_url: 'https://gnwt.ca/your-government/premier-cabinet-and-committees/premier-rj-simpson',
  leader_profile_fetched_at: VERIFIED_ON,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 45973,
  population_display: '46K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislatureName: 'Legislative Assembly of the Northwest Territories',
  legislatureWebsite: 'https://www.ntlegislativeassembly.ca/',
  officialWebsite: 'https://www.gnwt.ca/',
  government_info_verified_at: VERIFIED_ON,
};
/**
 * Review flags cleared: leader_party ("Independent": no parties under consensus government, CONSENSUS_URL),
 * leader_since (December 2023, gnwt.ca) and population (StatCan).
 */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'leader_since', 'population'];

/** No current official source publishes the Premier's office contact details: nothing is shown (section hidden). */
const CONTACT_INFO = {
  source_url: null,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: null,
  offices: [],
  note: 'Previous details came from gov.nt.ca, which is no longer updated; removed until a current official source is found.',
};

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {Record<string, object|null>} docs current data by "collection/id" (null when missing)
 * @returns {{ ops: Array<{doc,field,from,to}>, problems: string[] }}
 */
function buildPlan(docs) {
  const ops = [];
  const problems = [];
  const j = docs[key(JUR)];
  const t = docs[key(TRANSPARENCY)];
  if (!j) problems.push(`${key(JUR)}: document not found`);
  if (!t) problems.push(`${key(TRANSPARENCY)}: document not found`);
  if (problems.length) return { ops, problems };
  if (j.leader_name !== 'R.J. Simpson') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "R.J. Simpson"`);
  if (!['Jodie Ferris', 'Gerald W. Kisoun'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (j.leader_party !== 'Independent') problems.push(`${key(JUR)}: leader_party is ${JSON.stringify(j.leader_party)}, expected "Independent" (consensus government)`);
  if (!j.legislature_seats || j.legislature_seats.total !== 19) problems.push(`${key(JUR)}: legislature_seats.total is not 19`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Seats: 19 MLAs, all independents (no party breakdown exists); the note and source are replaced with the official page.
  set(JUR, j, 'legislature_seats', { ...j.legislature_seats, total: 19, parties: [], notes: 'Consensus government: there are no political parties; all 19 Members of the Legislative Assembly are elected as independents.', source_url: CONSENSUS_URL, fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  return { ops, problems };
}

const planSha256 = (ops) => crypto.createHash('sha256').update(JSON.stringify(ops)).digest('hex');

function parseArgs(argv) {
  const known = /^--(write|expect-plan-sha256=[0-9a-f]{64}|backup-dir=.+)$/;
  const bad = argv.filter((a) => !known.test(a));
  if (bad.length) throw new Error(`unsupported argument(s): ${bad.join(' ')}`);
  const val = (k) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || null;
  return { write: argv.includes('--write'), expectSha: val('expect-plan-sha256'), backupDir: val('backup-dir') || path.join(os.homedir(), 'civic-voice-backups') };
}

async function readDocs(getter) {
  const docs = {};
  for (const d of DOCS) {
    const snap = await getter(d);
    docs[key(d)] = snap.exists ? snap.data() : null;
  }
  return docs;
}

function printPlan(plan, sha, log) {
  log(`\nProposed changes (${plan.ops.length}):`);
  const show = (v) => { const s = JSON.stringify(v); return s && s.length > 160 ? `${s.slice(0, 160)}…` : s; };
  for (const op of plan.ops) log(`  ${op.doc}  ${op.field}: ${show(op.from)} → ${show(op.to)}`);
  for (const p of plan.problems) log(`  PROBLEM: ${p}`);
  log(`\nplan SHA-256: ${sha}`);
}

async function run({ args, db, verifyProject, log = console.log, now = new Date() }) {
  await verifyProject();
  const ref = (d) => db.collection(d.collection).doc(d.id);
  const before = await readDocs((d) => ref(d).get());
  const plan = buildPlan(before);
  const sha = planSha256(plan.ops);
  log(`[correct-ca-nt-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-nt-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(backup, `${JSON.stringify({ saved_at: now.toISOString(), plan_sha256: sha, documents: before }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  log(`Backup of both documents: ${backup}`);

  await db.runTransaction(async (tx) => {
    const fresh = await readDocs((d) => tx.get(ref(d)));
    const again = buildPlan(fresh);
    if (again.problems.length || planSha256(again.ops) !== sha) throw new Error('documents changed since the plan was made; nothing written');
    for (const d of DOCS) {
      const u = {};
      for (const op of again.ops) if (op.doc === key(d)) u[op.field] = op.to;
      if (Object.keys(u).length) tx.update(ref(d), u);
    }
  });

  const after = await readDocs((d) => ref(d).get());
  const remaining = buildPlan(after);
  const untouched = DOCS.every((d) => Object.keys(before[key(d)]).every((k) => plan.ops.some((o) => o.doc === key(d) && o.field === k) || sameJson(before[key(d)][k], after[key(d)][k])));
  log(`Read-back: ${remaining.ops.length === 0 && !remaining.problems.length ? 'all changes present' : 'MISMATCH'}; other fields ${untouched ? 'unchanged' : 'CHANGED'}`);
  if (remaining.ops.length || remaining.problems.length || !untouched) throw new Error('read-back verification failed — compare with the backup');
  return { written: true, sha, ops: plan.ops, backup };
}

if (require.main === module) {
  (async () => {
    const args = parseArgs(process.argv.slice(2));
    const { tryGetFirestore } = require('./firebase-admin-init.cjs');
    const db = tryGetFirestore();
    if (!db) throw new Error('no Firebase credentials');
    const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
    await run({ args, db, verifyProject: verifyFirestoreProject });
    await db.terminate();
  })().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
}

module.exports = { VERIFIED_ON, CABINET, JUR_FIELDS, CONTACT_INFO, CLEARED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
