/**
 * One-time correction of Alberta's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-AB       Premier's biography (official facts), Lieutenant Governor's installation date
 *                                         and biography, cabinet (adds the associate minister), population, verified
 *                                         Legislative Assembly standings (seat chart fields and seat summary), review
 *                                         flags. Premier Danielle Smith, her party and start date are unchanged.
 *   subnational_leader_transparency/CA-AB Premier's office contacts. The recent-activity record (a genuine Premier's
 *                                         address) is kept.
 *
 *   node engine/correct-ca-ab-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-ab-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Danielle Smith of the United Conservative Party (since 2022-10-11), the
 * stored Lieutenant Governor is Salma Lakhani, and the stored total is 87 seats.
 *
 * Sources (checked 2026-12-18):
 *   Premier       https://www.alberta.ca/premier — sworn in as the 19th Premier on October 11, 2022; Leader of the
 *                 United Conservative Party; MLA for Brooks-Medicine Hat; formerly MLA for Highwood and Leader of the
 *                 Official Opposition; President of the Alberta Enterprise Group; radio host with Corus Entertainment;
 *                 degrees in Economics and English from the University of Calgary.
 *   Lieutenant    https://lieutenantgovernor.ab.ca/about/about-her-honour/ — installed as Alberta's 19th Lieutenant
 *   Governor      Governor on August 26, 2020; born and raised in Kampala, Uganda; Honours degree in Clinical
 *                 Biochemistry (University of Manchester); longstanding community leader and volunteer.
 *   Cabinet       https://www.alberta.ca/premier-cabinet — the Premier, 24 ministers and 1 associate minister.
 *   Standings     https://www.assembly.ab.ca/members/members-of-the-legislative-assembly — 45 United Conservative,
 *                 39 New Democrat, 1 Progressive Tory Party (Pete Guthrie, Airdrie-Cochrane); Lac Ste. Anne-Parkland
 *                 and Calgary-South East have no member (2 vacant of 87).
 *   Population    Statistics Canada, Table 17-10-0009-01, Alberta, October 1, 2026: 5,117,816.
 *   Contacts      https://www.alberta.ca/premier-contact.cfm — Office of the Premier, 307 Legislature Building,
 *                 10800 - 97 Avenue, Edmonton, Alberta T5K 2B6; 780-427-2251 (Edmonton); 310-0000 toll free in
 *                 Alberta; 780-427-2711 from outside Alberta; premier@gov.ab.ca.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-18';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-AB' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-AB' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.alberta.ca/premier';
const LG_URL = 'https://lieutenantgovernor.ab.ca/about/about-her-honour/';
const CABINET_URL = 'https://www.alberta.ca/premier-cabinet';
const STANDINGS_URL = 'https://www.assembly.ab.ca/members/members-of-the-legislative-assembly';
const CONTACT_URL = 'https://www.alberta.ca/premier-contact.cfm';

const minister = (name, title) => ({ name, role: 'minister', title });
/** The stored 25 entries were verified unchanged; the associate minister is added. */
const CABINET = [
  { name: 'Danielle Smith', role: 'premier', title: 'Premier; Minister of Intergovernmental and International Relations' },
  minister('Mike Ellis', 'Deputy Premier; Minister of Public Safety and Emergency Services'),
  minister('Jason Nixon', 'President of Treasury Board and Minister of Finance'),
  minister('RJ Sigurdson', 'Minister of Affordability and Utilities'),
  minister('Mickey Amery', 'Minister of Justice and Deputy House Leader'),
  minister('Andrew Boitchenko', 'Minister of Tourism and Sport'),
  minister('Devin Dreeshen', 'Minister of Transportation and Economic Corridors'),
  minister('Tanya Fir', 'Minister of Arts, Culture and Status of Women'),
  minister('Nate Glubish', 'Minister of Technology and Innovation'),
  minister('Grant Hunter', 'Minister of Environment and Protected Areas'),
  minister('Brian Jean', 'Minister of Energy and Minerals'),
  minister('Adriana LaGrange', 'Minister of Hospital and Surgical Health Services'),
  minister('Justin Wright', 'Minister of Primary and Preventative Health Services'),
  minister('Todd Loewen', 'Minister of Forestry and Parks'),
  minister('Martin Long', 'Minister of Infrastructure'),
  minister('Myles McDougall', 'Minister of Advanced Education'),
  minister('Dale Nally', 'Minister of Service Alberta and Red Tape Reduction'),
  minister('Demetrios Nicolaides', 'Minister of Education and Childcare'),
  minister('Nathan Neudorf', 'Minister of Assisted Living and Social Services'),
  minister('Rajan Sawhney', 'Minister of Indigenous Relations'),
  minister('Joseph Schow', 'Minister of Jobs, Economy, Trade and Immigration'),
  minister('Tara Sawyer', 'Minister of Agriculture and Irrigation'),
  minister('Searle Turton', 'Minister of Children and Family Services'),
  minister('Dan Williams', 'Minister of Municipal Affairs'),
  minister('Rick Wilson', 'Minister of Mental Health and Addiction'),
  { name: 'Muhammad Yaseen', role: 'associate_minister', title: 'Associate Minister of Multiculturalism' },
];

/** Verified Legislative Assembly standings (seat chart), vacancies included. */
const BREAKDOWN = [
  { name: 'UCP', seats: 45, color: '#003087' },
  { name: 'NDP', seats: 39, color: '#f37021' },
  { name: 'Progressive Tory Party', seats: 1, color: '#6b7280' },
  { name: 'Vacant', seats: 2, color: '#d1d5db' },
];
const SEATS = {
  total: 87,
  vacant: 2,
  source_url: STANDINGS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'United Conservative Party', short: 'UCP', seats: 45, governing: true },
    { name: 'New Democratic Party', short: 'NDP', seats: 39, governing: false },
    { name: 'Progressive Tory Party', short: 'Progressive Tory Party', seats: 1, governing: false },
  ],
};

const JUR_FIELDS = {
  leader_bio: 'Danielle Smith was sworn in as the 19th Premier of Alberta on October 11, 2022, as Leader of the governing United Conservative Party. She represents Brooks-Medicine Hat in the Legislative Assembly and was previously MLA for Highwood and Leader of the Official Opposition. Before returning to politics she worked in media and business, most recently as President of the Alberta Enterprise Group, and was a radio host with Corus Entertainment for six years. She holds degrees in Economics and English from the University of Calgary.',
  leader_bio_source_url: PREMIER_URL,
  deputy_leader_since: '2020-08-26',
  deputy_leader_bio: 'Salma Lakhani, AOE, was installed as Alberta’s 19th Lieutenant Governor on August 26, 2020. Born and raised in Kampala, Uganda, she was left stateless when Uganda expelled its Asian minority in 1972, completed an Honours degree in Clinical Biochemistry at the University of Manchester, and later settled in Alberta. Her longstanding service as a community leader and volunteer has been guided by a commitment to pluralism and inclusion.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 5117816,
  population_display: '5.1M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 87,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: the population is verified above. */
const CLEARED_REVIEW_FLAGS = ['population'];

const CONTACT_INFO = {
  source_url: CONTACT_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    address: 'Office of the Premier, 307 Legislature Building, 10800 - 97 Avenue, Edmonton, Alberta T5K 2B6',
    phone: '780-427-2251',
    email: 'premier@gov.ab.ca',
    note: 'Toll free in Alberta: 310-0000. From outside Alberta: 780-427-2711.',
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
  // Already-correct values the plan relies on and never changes.
  const expect = { leader_name: 'Danielle Smith', leader_party: 'United Conservative Party', leader_since: '2022-10-11', deputy_leader_name: 'Salma Lakhani' };
  for (const [field, v] of Object.entries(expect)) if (j[field] !== v) problems.push(`${key(JUR)}: ${field} is ${JSON.stringify(j[field])}, expected ${JSON.stringify(v)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 87) problems.push(`${key(JUR)}: legislature_seats.total is not 87`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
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
  log(`[correct-ca-ab-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-ab-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
