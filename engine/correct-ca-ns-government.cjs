/**
 * One-time correction of Nova Scotia's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-NS      Lieutenant Governor, Premier biography, cabinet, population, review flags
 *   subnational_leader_transparency/CA-NS Premier's office contact details and the salary period label
 *
 *   node engine/correct-ca-ns-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-ns-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup of both documents is saved first and the result is read back. Fields not listed below
 * are never touched. Refuses to run if the stored Premier is not Tim Houston or the stored Lieutenant Governor is
 * neither the former (Arthur J. LeBlanc) nor the current one.
 *
 * Sources (checked 2026-12-16):
 *   Lieutenant Governor  https://lt.gov.ns.ca/lieutenant-governor — Mike Savage, installed as the 34th Lieutenant
 *                        Governor on December 13, 2024 (succeeding Arthur J. LeBlanc).
 *   Premier              https://premier.novascotia.ca/ — 30th Premier; first elected (Pictou East) in 2013; PC leader
 *                        in 2018; sworn in August 31, 2021; second term from December 2024. Contact details on the
 *                        same page.
 *   Cabinet              https://nslegislature.ca/members/cabinet (23 members listed), consistent with the cabinet
 *                        changes of 2026-05-27 (https://news.novascotia.ca/en/2026/05/27/premier-announces-changes-cabinet)
 *                        and Marco MacLeod's resignation, the Premier resuming Energy, on 2026-09-02
 *                        (https://news.novascotia.ca/en/2026/09/02/premier-accepts-marco-macleods-resignation-cabinet).
 *   Population           Statistics Canada Table 17-10-0009-01, Nova Scotia, July 1, 2026: 1,103,419.
 *   Salary               https://nslegislature.ca/members/governance-and-accountability/compensation — MLA indemnity
 *                        $117,300.00 + Premier $118,062.96 (matches the stored amount); the page gives no year.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-16';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-NS' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-NS' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
const CABINET = [
  { name: 'Tim Houston', role: 'premier', title: 'Premier; President of the Executive Council; Minister of Intergovernmental Affairs; Minister of Energy; Minister of Trade' },
  minister('Barbara Adams', 'Deputy Premier', 'Deputy President of the Executive Council', 'Minister of Seniors and Long-term Care', 'Minister responsible for Military Relations'),
  minister('John Lohr', 'Minister of Finance and Treasury Board', 'Minister of Labour Relations'),
  minister('Timothy Halman', 'Minister of Environment and Climate Change', 'Minister of Service Efficiency', 'Chair of Treasury and Policy Board'),
  minister('Kim Masland', 'Minister of Emergency Management'),
  minister('Colton LeBlanc', 'Minister of Growth, Development and Defence Industries', 'Minister of Acadian Affairs and Francophonie'),
  minister('Brian Comer', 'Minister of Addictions and Mental Health'),
  minister('Michelle Thompson', 'Minister of Health and Wellness', 'Minister responsible for the Office of Healthcare Professionals Recruitment', 'Minister responsible for Healthcare Redevelopment'),
  minister('Jill Balser', 'Minister of Cyber Security and Digital Solutions', 'Minister of Service Nova Scotia'),
  minister('Greg Morrow', 'Minister of Agriculture'),
  minister('Kent Smith', 'Minister of Fisheries and Aquaculture'),
  minister('Twila Grosse', 'Minister of African Nova Scotian Affairs', 'Minister of the Public Service Commission'),
  minister('Brendan Maguire', 'Minister of Education and Early Childhood Development'),
  minister('Dave Ritcey', 'Minister of Communities, Culture, Tourism and Heritage', 'Minister of Gaelic Affairs'),
  minister('Fred Tilley', 'Minister of Public Works'),
  minister('Nolan Young', 'Minister of Labour, Skills and Immigration'),
  minister('Scott Armstrong', 'Attorney General and Minister of Justice', 'Provincial Secretary', 'Minister of Equity and Anti-Racism'),
  minister('Leah Martin', 'Minister of Communications', "Minister responsible for L'nu Affairs", 'Minister responsible for the Advisory Council on the Status of Women Act', 'Minister responsible for Youth'),
  minister('John White', 'Minister of Housing'),
  minister('John A. MacDonald', 'Minister of Municipal Affairs'),
  minister('Tory Rushton', 'Minister of Natural Resources'),
  minister('Susan Corkum-Greek', 'Minister of Opportunities and Social Development'),
  minister('Brian Wong', 'Minister of Advanced Education'),
];

const JUR_FIELDS = {
  deputy_leader_name: 'Mike Savage',
  deputy_leader_since: '2024-12-13',
  deputy_leader_bio: 'Mike Savage was installed as the 34th Lieutenant Governor of Nova Scotia on December 13, 2024.',
  deputy_leader_source_url: 'https://lt.gov.ns.ca/lieutenant-governor',
  leader_bio: "Tim Houston is Nova Scotia's 30th Premier. He was first elected to the Nova Scotia House of Assembly for Pictou East in 2013 and became Leader of the Progressive Conservative Party of Nova Scotia in 2018. He was sworn in as Premier on August 31, 2021, and began his second term in December 2024.",
  leader_bio_source_url: 'https://premier.novascotia.ca/',
  leader_profile_fetched_at: VERIFIED_ON,
  cabinet: CABINET,
  cabinet_source_url: 'https://nslegislature.ca/members/cabinet',
  cabinet_verified_at: VERIFIED_ON,
  population: 1103419,
  population_display: '1.1M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for July 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared because the field is now verified (Premier's party: Progressive Conservative, premier.novascotia.ca). */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'population'];

const CONTACT_INFO = {
  source_url: 'https://premier.novascotia.ca/',
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: { mailing: 'PO Box 726, Halifax NS B3J 2T3', phone: '902-424-6600', email: 'premier@novascotia.ca', source: 'https://premier.novascotia.ca/' },
  offices: [],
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
  if (j.leader_name !== 'Tim Houston') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Tim Houston"`);
  if (!['Arthur J. LeBlanc', 'Mike Savage'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (j.leader_party !== 'Progressive Conservative') problems.push(`${key(JUR)}: leader_party is ${JSON.stringify(j.leader_party)}, expected "Progressive Conservative"`);
  if (!t.salary || t.salary.amount !== 235362.96) problems.push(`${key(TRANSPARENCY)}: salary amount is not the verified $235,362.96`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  set(TRANSPARENCY, t, 'salary', { ...t.salary, period: 'Current rates', fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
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
  log(`[correct-ca-ns-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-ns-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
