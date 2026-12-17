/**
 * One-time correction of Ontario's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-ON   Premier's biography (completed; name, party and start date unchanged), Lieutenant
 *                                     Governor's biography, cabinet, population, verified Legislative Assembly
 *                                     standings (seat chart fields), review flags
 * The Premier's contact details, salary and dated activity (subnational_leader_transparency/CA-ON) are already correct
 * and are not touched.
 *
 *   node engine/correct-ca-on-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-on-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads the document in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Doug Ford (Progressive Conservative Party of Ontario, since 2018-06-29),
 * the stored Lieutenant Governor is Edith Dumont and the stored total is 124 seats.
 *
 * Sources (checked 2026-12-17):
 *   Premier       https://www.ontario.ca/page/doug-ford-premier (updated January 13, 2026) — Premier of Ontario; elected
 *                 MPP for Etobicoke North in 2018; Toronto city councillor 2010–2014 and vice-chair of the Budget
 *                 Committee; businessman with Deco Labels; lifelong resident of Etobicoke.
 *   Lieutenant    https://www.pm.gc.ca/en/news/news-releases/2023/08/03/prime-minister-announces-new-lieutenant-governor-ontario
 *   Governor      — appointment announced August 3, 2023; educator (special education teacher, school principal,
 *                 executive); first woman to lead the Conseil des écoles publiques de l'Est de l'Ontario; Vice-President
 *                 of Partnerships, Communities and International Relations at the Université de l'Ontario français;
 *                 first Franco-Ontarian Lieutenant Governor. The installation date is not yet verified from an official
 *                 source, so the year (2023) is kept.
 *   Cabinet       https://www.ontario.ca/page/meet-premiers-team (updated December 16, 2026): the Premier, 27 ministers
 *                 and 8 associate ministers (36).
 *   Standings     https://www.ola.org/en/members/current — 79 Progressive Conservative, 27 New Democratic, 14 Liberal,
 *                 2 Green, 2 Independent (124 seats, no vacancy).
 *   Population    Statistics Canada, Table 17-10-0009-01, Ontario, October 1, 2026: 16,283,081.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-17';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-ON' };
const DOCS = [JUR];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_BIO_URL = 'https://www.ontario.ca/page/doug-ford-premier';
const LG_URL = 'https://www.pm.gc.ca/en/news/news-releases/2023/08/03/prime-minister-announces-new-lieutenant-governor-ontario';
const CABINET_URL = 'https://www.ontario.ca/page/meet-premiers-team';
const STANDINGS_URL = 'https://www.ola.org/en/members/current';

const minister = (name, title) => ({ name, role: 'minister', title });
const associate = (name, title) => ({ name, role: 'associate_minister', title });
const CABINET = [
  { name: 'Doug Ford', role: 'premier', title: 'Premier, Minister of Intergovernmental Affairs' },
  minister('Sylvia Jones', 'Deputy Premier, Minister of Health'),
  minister('Peter Bethlenfalvy', 'Minister of Finance'),
  minister('Paul Calandra', 'Minister of Education'),
  minister('Raymond Cho', 'Minister for Seniors and Accessibility'),
  minister('Stephen Crawford', 'Minister of Public and Business Service Delivery and Procurement'),
  minister('Doug Downey', 'Attorney General'),
  minister('Jill Dunlop', 'Minister of Emergency Preparedness and Response'),
  minister('Vic Fedeli', 'Minister of Economic Development, Job Creation and Trade'),
  minister('Rob Flack', 'Minister of Municipal Affairs and Housing'),
  minister('Zee Hamid', 'Minister of Tourism, Culture and Gaming'),
  minister('Mike Harris', 'Minister of Natural Resources'),
  minister('Andrea Khanjin', 'Minister of the Environment, Conservation and Parks, Minister of Red Tape Reduction'),
  minister('Michael Kerzner', 'Solicitor General'),
  minister('Natalia Kusendova-Bashta', 'Minister of Long-Term Care, Minister of Francophone Affairs'),
  minister('Stephen Lecce', 'Minister of Energy and Mines'),
  minister('Trevor Jones', 'Minister of Labour, Immigration, Training and Skills Development'),
  minister('Graham McGregor', 'Minister of Citizenship and Multiculturalism'),
  minister('Sam Oosterhoff', 'Minister of Agriculture, Food and Agribusiness'),
  minister('Michael Parsa', 'Minister of Children, Community and Social Services'),
  minister('David Piccini', 'Minister of Infrastructure'),
  minister('George Pirie', 'Minister of Northern Economic Development and Growth'),
  minister('Nolan Quinn', 'Minister of Colleges, Universities, Research Excellence and Security'),
  minister('Greg Rickford', 'Minister of Indigenous Affairs and First Nations Economic Reconciliation, Minister Responsible for Ring of Fire Economic and Community Partnerships'),
  minister('Prabmeet Sarkaria', 'Minister of Transportation'),
  minister('Brian Saunderson', 'Minister of Sport'),
  minister('Kinga Surma', 'President of the Treasury Board'),
  minister('Lisa Thompson', 'Minister of Rural Affairs'),
  associate('Michelle Cooper', 'Associate Minister of Mental Health and Addictions'),
  associate('Kevin Holland', 'Associate Minister of Forestry and Forest Products'),
  associate('Matthew Rae', 'Associate Minister of Energy-Intensive Industries'),
  associate('Graydon Smith', 'Associate Minister of Municipal Affairs and Housing'),
  associate('Nina Tangri', 'Associate Minister of Small Business'),
  associate('Vijay Thanigasalam', 'Associate Minister of Artificial Intelligence Adoption'),
  associate('Michael Tibollo', 'Associate Attorney General'),
  associate('Charmaine Williams', 'Associate Minister of Women’s Social and Economic Opportunity'),
];

/** Verified Legislative Assembly standings (seat chart; colours as in the app's Ontario chart). */
const BREAKDOWN = [
  { name: 'PC', seats: 79, color: '#003f7f' },
  { name: 'NDP', seats: 27, color: '#f37021' },
  { name: 'Liberal', seats: 14, color: '#d71920' },
  { name: 'Green', seats: 2, color: '#3d9b35' },
  { name: 'Independent', seats: 2, color: '#6b7280' },
];

const JUR_FIELDS = {
  leader_bio: 'Doug Ford is the Premier of Ontario and the MPP for Etobicoke North, first elected to the Legislature in 2018. He previously served as a Toronto city councillor from 2010 to 2014, where he was vice-chair of the Budget Committee and sat on the board of Build Toronto. Before public office he worked in business with Deco Labels. He is a lifelong resident of Etobicoke.',
  leader_bio_source_url: PREMIER_BIO_URL,
  deputy_leader_bio: 'Edith Dumont was appointed Lieutenant Governor of Ontario in 2023, the first Franco-Ontarian to hold the office. An educator, she worked as a special education teacher, school principal and executive, and was the first woman to lead the Conseil des écoles publiques de l’Est de l’Ontario. Before her appointment she was Vice-President of Partnerships, Communities and International Relations at the Université de l’Ontario français.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 16283081,
  population_display: '16.3M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  population_source_note: 'Statistics Canada. Table 17-10-0009-01. Population estimates, quarterly. GEO=Ontario, October 1, 2026.',
  population_reporting_period: '2026-10-01',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 124,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: party, start date and population are verified above. */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'leader_since', 'population'];

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {Record<string, object|null>} docs current data by "collection/id" (null when missing)
 * @returns {{ ops: Array<{doc,field,from,to}>, problems: string[] }}
 */
function buildPlan(docs) {
  const ops = [];
  const problems = [];
  const j = docs[key(JUR)];
  if (!j) return { ops, problems: [`${key(JUR)}: document not found`] };
  // Already-correct values the plan relies on and never changes.
  const expect = { leader_name: 'Doug Ford', leader_party: 'Progressive Conservative Party of Ontario', leader_since: '2018-06-29', deputy_leader_name: 'Edith Dumont' };
  for (const [field, v] of Object.entries(expect)) if (j[field] !== v) problems.push(`${key(JUR)}: ${field} is ${JSON.stringify(j[field])}, expected ${JSON.stringify(v)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 124 || !Array.isArray(j.legislature_seats.parties)) problems.push(`${key(JUR)}: legislature_seats is not the 124-seat record`);
  if (problems.length) return { ops, problems };

  const set = (data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(JUR), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Seats: the stored standings had 26 NDP and one vacancy; the Assembly now lists 27 NDP and no vacancy.
  set(j, 'legislature_seats', { ...j.legislature_seats, total: 124, vacant: 0, parties: [
    { seats: 79, governing: true, short: 'PC', name: 'Progressive Conservative Party of Ontario' },
    { seats: 27, governing: false, short: 'NDP', name: 'New Democratic Party of Ontario' },
    { seats: 14, governing: false, short: 'Liberal', name: 'Ontario Liberal Party' },
    { seats: 2, governing: false, short: 'Green', name: 'Green Party of Ontario' },
    { seats: 2, governing: false, short: 'Independent', name: 'Independent' },
  ], source_url: STANDINGS_URL, fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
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
  log(`[correct-ca-on-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-on-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(backup, `${JSON.stringify({ saved_at: now.toISOString(), plan_sha256: sha, documents: before }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  log(`Backup: ${backup}`);

  await db.runTransaction(async (tx) => {
    const fresh = await readDocs((d) => tx.get(ref(d)));
    const again = buildPlan(fresh);
    if (again.problems.length || planSha256(again.ops) !== sha) throw new Error('document changed since the plan was made; nothing written');
    const u = {};
    for (const op of again.ops) u[op.field] = op.to;
    tx.update(ref(JUR), u);
  });

  const after = await readDocs((d) => ref(d).get());
  const remaining = buildPlan(after);
  const untouched = Object.keys(before[key(JUR)]).every((k) => plan.ops.some((o) => o.field === k) || sameJson(before[key(JUR)][k], after[key(JUR)][k]));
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

module.exports = { VERIFIED_ON, CABINET, JUR_FIELDS, CLEARED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
