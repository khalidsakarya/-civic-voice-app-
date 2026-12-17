/**
 * One-time correction of Nunavut's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-NU       Premier biography, cabinet, population, websites, review flags, seats note;
 *                                         Commissioner cleared (no confirmed current officeholder)
 *   subnational_leader_transparency/CA-NU Premier's office contact details (current official page); outdated salary
 *                                         rates removed
 *
 *   node engine/correct-ca-nu-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-nu-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup of both documents is saved first and the result is read back. Fields not listed below
 * are never touched. Refuses to run if the stored Premier is not John Main or the stored Commissioner is neither the
 * seed value (Eva Aariak) nor already cleared.
 *
 * Sources (checked 2026-12-17):
 *   Premier       https://www.premier.gov.nu.ca/en/about/about-the-premier — first elected 2017 (Arviat North-Whale Cove),
 *                 re-elected 2021 and 2025; elected Premier by the Nunavut Leadership Forum on November 18, 2025 and sworn
 *                 in on November 20, 2025.
 *   Cabinet       https://www.premier.gov.nu.ca/en/premiers-cabinet/cabinet-ministers (Fred Pedersen elected to the
 *                 Executive Council by the Leadership Forum on November 5, 2026, Hansard of that day).
 *   Commissioner  Eva Aariak was appointed for five years from January 14, 2021 (PC 2021-0006; pm.gc.ca release of
 *                 January 12, 2021); the federal extension ran only to April 30, 2026 (founder review 2026-12-17). No
 *                 successor appointment has been confirmed by an official source and a Deputy Commissioner gave assent on
 *                 November 5, 2026, so no current Commissioner is shown (founder decision 2026-12-17).
 *   Consensus     https://www.assembly.nu.ca/sites/default/files/Consensus%20Government%20in%20Nunavut%20-%20English.pdf —
 *                 all MLAs are elected as independents; 22 constituencies (https://www.elections.nu.ca/en/constituencies).
 *   Population    Statistics Canada Table 17-10-0009-01, Nunavut, October 1, 2026: 43,233.
 *   Contacts      https://www.premier.gov.nu.ca/en/contact — 926 Sivumugiaq, 2nd Floor, Iqaluit, Nunavut X0A 3H0;
 *                 phone 867-975-5050; fax 867-975-5051; premier@gov.nu.ca.
 *   Salary        The stored MLA rates are for FY 2022-23; removed until current official rates are checked (founder
 *                 decision 2026-12-17).
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-17';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-NU' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-NU' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.premier.gov.nu.ca/en/about/about-the-premier';
const CABINET_URL = 'https://www.premier.gov.nu.ca/en/premiers-cabinet/cabinet-ministers';
const CONTACT_URL = 'https://www.premier.gov.nu.ca/en/contact';
const CONSENSUS_URL = 'https://www.assembly.nu.ca/sites/default/files/Consensus%20Government%20in%20Nunavut%20-%20English.pdf';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
const CABINET = [
  { name: 'John Main', role: 'premier', title: 'Premier; Minister of Executive and Intergovernmental Affairs; Minister of Finance; Minister of Indigenous Affairs; Minister responsible for Immigration; Minister responsible for the Utility Rates Review Council; Minister responsible for Seniors; Minister responsible for the Nunavut Liquor and Cannabis Commission; Minister responsible for the Nunavut Liquor and Cannabis Board' },
  minister('George Hickes', 'Deputy Premier', 'Minister of Justice', 'Minister of Transportation and Infrastructure', 'Minister responsible for Labour', 'Minister responsible for the Human Rights Tribunal'),
  minister('David Akeeagok', 'Government House Leader', 'Minister of Education'),
  minister('Janet Pitsiulaaq Brewster', 'Minister of Health', 'Minister responsible for Suicide Prevention'),
  minister('Dr. Gwen Healey Akearok', 'Minister of Family Services', 'Minister responsible for Nunavut Arctic College', 'Minister responsible for the Status of Women', 'Minister responsible for Homelessness', 'Minister responsible for Poverty Reduction'),
  minister('Fred Pedersen', 'Minister of Environment', 'Minister responsible for Energy', 'Minister responsible for the Qulliq Energy Corporation'),
  minister('Cecile Nelvana Lyall', 'Minister responsible for the Nunavut Housing Corporation'),
  minister('Craig Simailak', 'Minister of Community Services', 'Minister responsible for the Nunavut Business Credit Corporation', 'Minister responsible for the Nunavut Development Corporation', 'Minister responsible for Mines', 'Minister responsible for Trade'),
  minister('Annie Tattuinee', 'Minister of Human Resources', 'Minister of Culture and Heritage', 'Minister of Languages', 'Minister responsible for the Workers’ Safety and Compensation Commission'),
];

const JUR_FIELDS = {
  // No confirmed current Commissioner: the officeholder fields are cleared (the card says so; title kept).
  deputy_leader_name: '',
  deputy_leader_party: '',
  deputy_leader_since: '',
  deputy_leader_bio: '',
  leader_bio: 'John Main is the Premier of Nunavut. First elected in 2017 as the MLA for Arviat North-Whale Cove and re-elected in 2021 and 2025, he served as Minister of Health from 2021. The Nunavut Leadership Forum elected him Premier on November 18, 2025, under the territory’s consensus system of government, and he was sworn in on November 20, 2025.',
  leader_bio_source_url: PREMIER_URL,
  leader_since_source_url: PREMIER_URL,
  leader_profile_fetched_at: VERIFIED_ON,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 43233,
  population_display: '43K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislatureName: 'Legislative Assembly of Nunavut',
  legislatureWebsite: 'https://www.assembly.nu.ca/',
  officialWebsite: 'https://www.gov.nu.ca/',
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: leader_party ("Independent": no parties under consensus government) and population (StatCan). */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'population'];

const CONTACT_INFO = {
  source_url: CONTACT_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    mailing: '926 Sivumugiaq, 2nd Floor, Iqaluit, Nunavut X0A 3H0',
    phone: '867-975-5050',
    fax: '867-975-5051',
    email: 'premier@gov.nu.ca',
    source: CONTACT_URL,
  },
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
  if (j.leader_name !== 'John Main') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "John Main"`);
  if (!['Eva Aariak', ''].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}; a new Commissioner may have been recorded`);
  if (j.deputy_leader_title !== 'Commissioner') problems.push(`${key(JUR)}: deputy_leader_title is ${JSON.stringify(j.deputy_leader_title)}`);
  if (j.leader_party !== 'Independent') problems.push(`${key(JUR)}: leader_party is ${JSON.stringify(j.leader_party)}, expected "Independent" (consensus government)`);
  if (!j.legislature_seats || j.legislature_seats.total !== 22) problems.push(`${key(JUR)}: legislature_seats.total is not 22`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Seats: 22 MLAs, all independents (no party breakdown exists); the note and source are replaced with the official text.
  set(JUR, j, 'legislature_seats', { ...j.legislature_seats, total: 22, parties: [], notes: 'Consensus government: there are no political parties; the Members of the Legislative Assembly for all 22 constituencies are elected as independents.', source_url: CONSENSUS_URL, fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  // Outdated (FY 2022-23) salary rates: removed, so the salary section is not shown.
  set(TRANSPARENCY, t, 'salary', null);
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
  log(`[correct-ca-nu-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-nu-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
