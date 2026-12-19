/**
 * One-time correction of Saskatchewan's government information, checked by hand against official sources (the
 * Legislative Assembly of Saskatchewan, Statistics Canada, and pages saved by hand from saskatchewan.ca and ltgov.sk.ca):
 *   subnational_jurisdictions/CA-SK   Lieutenant Governor (Bernadette McIntyre), verified Assembly standings (seat chart
 *                                     fields and seat summary), every minister's portfolio as published, population, the
 *                                     legislature's official name, review flags.
 *
 *   node engine/correct-ca-sk-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-sk-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads the document in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Scott Moe, the stored Lieutenant Governor is Russell Mirasty (before) or
 * Bernadette McIntyre (after), the stored seat total is 61, and the stored cabinet has exactly the 18 people on the
 * official cabinet page (names and roles are kept; only titles change).
 *
 * saskatchewan.ca and ltgov.sk.ca exclude AI agents in robots.txt and are never requested (CV-ISS-031); the founder saved
 * the pages below from a browser on 2026-12-18. The Lieutenant Governor's biography is written in Civic Voice's own words
 * from the facts on her official biography page; family members are not named.
 *
 * Sources (checked 2026-12-18):
 *   Lieutenant    https://www.legassembly.sk.ca/mlas/ — "Hon. Bernadette McIntyre, Lieutenant Governor".
 *   Governor      https://www.ltgov.sk.ca/her-honour-bernadette-mcintyre (saved 2026-12-18, SHA-256 6cc9d3ba…aab8a57f) —
 *                 installed as Saskatchewan's 24th Lieutenant Governor on January 31, 2025; career and volunteer facts.
 *   Standings     https://www.legassembly.sk.ca/mlas/ — Seats in the Legislature: Government Caucus 33, Opposition Caucus
 *                 26, Independent 2 (Racquel Hilbert, Betty Nippi-Albright), total 61, none vacant. Government Caucus is
 *                 the Saskatchewan Party, Opposition Caucus the New Democratic Party (Hansard speaker index, 30th
 *                 Legislature).
 *   Cabinet       https://www.saskatchewan.ca/government/government-structure/cabinet (saved 2026-12-18, SHA-256
 *                 ba204f44…7e3f1b157e) — 18 members with their portfolios, the same 18 people as stored. Jamie Martens
 *                 (Provincial Secretary, shown with the Hon. members on the Assembly seating plan) is not on the cabinet
 *                 page and is not added.
 *   Population    Statistics Canada, Table 17-10-0009-01, Saskatchewan, October 1, 2026: 1,281,014.
 *   Contacts      https://www.legassembly.sk.ca/mlas/member-details?first=Scott&last=Moe — Room 226, 306-787-9433,
 *                 Premier@gov.sk.ca: the stored Premier's office contacts already match (not changed).
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-18';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-SK' };
const DOCS = [JUR];
const key = (d) => `${d.collection}/${d.id}`;
const MLAS_URL = 'https://www.legassembly.sk.ca/mlas/';
const LG_BIO_URL = 'https://www.ltgov.sk.ca/her-honour-bernadette-mcintyre';
/** Portfolios exactly as published on the official cabinet page (saved 2026-12-18), keyed by name. */
const CABINET_TITLES = Object.freeze({
  'Scott Moe': 'Premier of Saskatchewan, President of the Executive Council, Minister of Intergovernmental Affairs',
  'Jim Reiter': 'Deputy Premier and Minister of Finance',
  'David Marit': 'Minister of Agriculture, Minister responsible for Saskatchewan Crop Insurance Corporation, Minister responsible for Saskatchewan Water Security Agency',
  'Jeremy Harrison': 'Minister of Crown Investments Corporation and all of its commercial Crown Corporations, Minister responsible for the Public Service Commission, and Minister responsible for Lotteries and Gaming Saskatchewan Corporation',
  'Lori Carr': 'Minister of Mental Health and Addictions, Seniors and Rural and Remote Health',
  'Everett Hindley': 'Minister of Education',
  'Jeremy Cockrill': 'Minister of Health',
  'Tim McLeod': 'Minister of Justice and Attorney General, and Minister responsible for the Firearms Secretariat',
  'Terry Jenson': 'Minister of Social Services',
  'Ken Cheveldayoff': "Minister of Advanced Education, Minister of Labour Relations and Workplace Safety, and Minister responsible for the Saskatchewan Workers' Compensation Board",
  'Warren Kaeding': 'Minister of Trade and Export Development, Minister responsible for Innovation and Minister responsible for Saskatchewan Liquor Gaming Authority',
  'Alana Ross': 'Minister of Parks, Culture and Sport, Minister responsible for the Status of Women, Minister responsible for Tourism Saskatchewan and Minister responsible for Francophone Affairs',
  'Eric Schmalz': 'Minister of Government Relations, Minister of Immigration and Career Training, Minister responsible for First Nations, Métis and Northern Affairs, Minister responsible for the Provincial Capital Commission',
  'Chris Beaudry': 'Minister of Energy and Resources',
  'Kim Gartner': 'Minister of Highways',
  'Darlene Rowden': 'Minister of Environment',
  'Michael Weger': 'Minister of Community Safety, Minister responsible for the Saskatchewan Public Safety Agency',
  'Sean Wilson': 'Minister of SaskBuilds and Procurement, Minister responsible for the Global Transportation Hub Authority',
});

/** Verified Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'Sask. Party', seats: 33, color: '#007c34' },
  { name: 'NDP', seats: 26, color: '#f37021' },
  { name: 'Independent', seats: 2, color: '#6B7280' },
];
const SEATS = {
  total: 61,
  vacant: 0,
  source_url: MLAS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'Saskatchewan Party', short: 'Sask Party', seats: 33, governing: true },
    { name: 'New Democratic Party', short: 'NDP', seats: 26, governing: false },
    { name: 'Independent', short: 'Ind.', seats: 2, governing: false },
  ],
};

const JUR_FIELDS = {
  deputy_leader_name: 'Bernadette McIntyre',
  deputy_leader_since: '2025-01-31',
  deputy_leader_bio: 'Bernadette McIntyre was installed as Saskatchewan’s 24th Lieutenant Governor, the King’s representative in the province, on January 31, 2025. Raised in Bethune and a graduate of the University of Regina in economics and business administration, she was chief executive of the Wascana Centre Authority, held senior management roles at Saskatchewan Government Insurance, and worked as a consultant before her appointment. A longtime volunteer and curling organizer, she was the first woman to lead the Saskatchewan Curling Association and was inducted into the Saskatchewan Sports Hall of Fame as a builder in 2023.',
  deputy_leader_source_url: LG_BIO_URL,
  population: 1281014,
  population_display: '1.3M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 61,
  legislature_source_url: MLAS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  legislatureName: 'Legislative Assembly of Saskatchewan',
};
/** Review flags cleared: the population is verified above. */
const CLEARED_REVIEW_FLAGS = ['population'];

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
  if (j.leader_name !== 'Scott Moe') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Scott Moe"`);
  if (!['Russell Mirasty', 'Bernadette McIntyre'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 61) problems.push(`${key(JUR)}: legislature_seats.total is not 61`);
  if (!Array.isArray(j.cabinet)) problems.push(`${key(JUR)}: cabinet is not a list`);
  else {
    const stored = j.cabinet.map((m) => m && m.name).sort();
    const official = Object.keys(CABINET_TITLES).sort();
    if (!sameJson(stored, official)) problems.push(`${key(JUR)}: stored cabinet members differ from the official cabinet page`);
  }
  if (problems.length) return { ops, problems };

  const set = (field, to) => { if (!sameJson(j[field], to)) ops.push({ doc: key(JUR), field, from: j[field] === undefined ? null : j[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(field, to);
  set('cabinet', j.cabinet.map((m) => ({ ...m, title: CABINET_TITLES[m.name] })));
  if (Array.isArray(j.needs_manual_review)) set('needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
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
  log(`[correct-ca-sk-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-sk-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(backup, `${JSON.stringify({ saved_at: now.toISOString(), plan_sha256: sha, documents: before }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  log(`Backup of the document: ${backup}`);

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

module.exports = { VERIFIED_ON, JUR_FIELDS, CABINET_TITLES, CLEARED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
