/**
 * One-time correction of Yukon's government information, checked by hand against official pages saved from a browser
 * by the founder (yukon.ca and yukonassembly.ca refuse automated requests) and Statistics Canada:
 *   subnational_jurisdictions/CA-YT          Commissioner Adeline Webber (appointed 2023) with a biography in Civic
 *                                            Voice's own words, Premier's biography (own words), the 9 cabinet members
 *                                            and portfolios as published, verified standings (seat chart fields and
 *                                            seat summary), population, review flags.
 *   subnational_leader_transparency/CA-YT    Premier's office email as published (premier@yukon.ca); the stored
 *                                            telephone and address are kept.
 *
 *   node engine/correct-ca-yt-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-yt-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Currie Dixon, the stored Commissioner is Angélique Bernard or Adeline
 * Webber, the stored seat total is 21 and every stored cabinet member is on the official cabinet page. Family members
 * are not named. The Premier's start date (November 22, 2025) and the legislature's name are already correct.
 *
 * Sources (saved 2026-12-19; SHA-256 of each saved file):
 *   Premier       https://yukon.ca/en/your-government/office-premier/about-premier-currie-dixon (91a65e58…1aff706a),
 *                 last updated 2026-03-09; email premier@yukon.ca.
 *                 https://yukon.ca/en/news/currie-dixon-sworn-yukons-12th-premier (0ea6ca6f…29ef1ce2e91) — sworn in
 *                 with Cabinet on Saturday, November 22, 2025, by Commissioner Adeline Webber.
 *   Cabinet       https://yukon.ca/en/your-government/office-premier/meet-premiers-team (ee0009c0…ed68c59d), last
 *                 updated 2026-10-20 — 9 members and portfolios.
 *   Standings     https://yukonassembly.ca/mlas (728ea04e…f28b94bb) — Current Party Standings: Yukon Party 14, New
 *                 Democratic Party 6, Yukon Liberal Party 1; 21 members listed, none vacant.
 *   Commissioner  https://commissionerofyukon.ca/en/commissionerofyukon/about (64945b73…52353f547) — the Honourable
 *                 Adeline Webber, Yukon's 37th Commissioner, and her biography.
 *                 https://yukon.ca/en/news/statement-premier-pillai-commissioner-bernards-years-service-and-welcome-incoming-commissioner
 *                 (b1b68ddb…478cdbed), published May 31, 2023 — appointment announced for a five-year term. No saved
 *                 official page gives the swearing-in date, so only the year is recorded.
 *   Population    Statistics Canada, Table 17-10-0009-01, Yukon, October 1, 2026: 50,602.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-19';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-YT' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-YT' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://yukon.ca/en/your-government/office-premier/about-premier-currie-dixon';
const CABINET_URL = 'https://yukon.ca/en/your-government/office-premier/meet-premiers-team';
const STANDINGS_URL = 'https://yukonassembly.ca/mlas';
const COMMISSIONER_URL = 'https://commissionerofyukon.ca/en/commissionerofyukon/about';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
/** The Premier's team page (titles as published), in the page's order. */
const CABINET = [
  { name: 'Currie Dixon', role: 'premier', title: 'Premier; Minister of the Executive Council Office; Minister of Finance' },
  minister('Cory Bellmore', 'Minister of Community Services', 'Minister responsible for the Yukon Lottery Commission'),
  minister('Linda Benoit', 'Minister of Highways and Public Works'),
  minister('Brad Cathers', 'Minister of Health and Social Services'),
  minister('Jen Gehmair', 'Minister of Economic Development', 'Minister of Tourism and Culture', 'Minister of the Public Service Commission', 'Minister responsible for the Yukon Liquor Corporation'),
  minister('Wade Istchenko', 'Minister of Environment'),
  minister('Scott Kent', 'Minister of Education', 'Minister responsible for the Yukon Housing Corporation'),
  minister('Ted Laking', 'Minister of Energy, Mines and Resources', 'Minister responsible for the Yukon Development Corporation', 'Minister responsible for the Yukon Energy Corporation'),
  minister('Laura Lang', 'Minister of Justice and Attorney General', 'Minister responsible for the French Language Services Directorate', 'Minister responsible for the Women and Gender Equity Directorate', "Minister responsible for the Workers' Safety and Compensation Board"),
];

/** Verified Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'Yukon Party', seats: 14, color: '#003087' },
  { name: 'NDP', seats: 6, color: '#f37021' },
  { name: 'Liberal', seats: 1, color: '#d71920' },
];
const SEATS = {
  total: 21,
  vacant: 0,
  source_url: STANDINGS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'Yukon Party', short: 'Yukon Party', seats: 14, governing: true },
    { name: 'New Democratic Party', short: 'NDP', seats: 6, governing: false },
    { name: 'Yukon Liberal Party', short: 'Liberal', seats: 1, governing: false },
  ],
};

const JUR_FIELDS = {
  leader_bio: 'Currie Dixon became the Yukon’s 12th Premier after the general election of November 3, 2025, and was sworn in with his Cabinet on November 22, 2025; he is the first Premier born in the Yukon. He is also Minister of the Executive Council Office and Minister of Finance. He has led the Yukon Party since May 23, 2020. First elected for Copperbelt North in 2011, he served in Cabinet from 2011 to 2016, including as Minister of Environment, Economic Development, Community Services and the Public Service Commission, and returned to the Legislative Assembly in 2021 as Leader of the Official Opposition. He holds an honours degree in political science and history from St. Francis Xavier University and a master’s degree in political science from the University of Northern British Columbia.',
  leader_bio_source_url: PREMIER_URL,
  deputy_leader_name: 'Adeline Webber',
  deputy_leader_since: '2023',
  deputy_leader_bio: 'Adeline Webber is the Yukon’s 37th Commissioner, appointed by the Government of Canada in 2023 for a five-year term after serving as Administrator of Yukon since 2018. Born and raised in Whitehorse and a member of the Teslin Tlingit Nation, she spent most of her career in the federal public service, including as Yukon District Director for the Public Service Commission of Canada. She founded the Whitehorse Aboriginal Women’s Circle, chairs the Yukon Residential Schools and Missing Children Working Group, and has worked on the implementation of land claims and First Nation self-government agreements.',
  deputy_leader_source_url: COMMISSIONER_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 50602,
  population_display: '51K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 21,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: party (Assembly members list) and population are verified above. */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'population'];
const PREMIER_EMAIL = 'premier@yukon.ca';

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
  if (j.leader_name !== 'Currie Dixon') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Currie Dixon"`);
  if (!['Angélique Bernard', 'Adeline Webber'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 21) problems.push(`${key(JUR)}: legislature_seats.total is not 21`);
  if (!Array.isArray(j.cabinet)) problems.push(`${key(JUR)}: cabinet is not a list`);
  else {
    const official = new Set(CABINET.map((m) => m.name));
    const unknown = j.cabinet.map((m) => m && m.name).filter((n) => !official.has(n));
    if (unknown.length) problems.push(`${key(JUR)}: stored cabinet members not on the official cabinet page: ${unknown.join(', ')}`);
  }
  if (!t.contact_info || !t.contact_info.premier_office) problems.push(`${key(TRANSPARENCY)}: contact_info.premier_office missing`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Only the email changes; the stored telephone, address and other contact fields are kept.
  set(TRANSPARENCY, t, 'contact_info', { ...t.contact_info, premier_office: { ...t.contact_info.premier_office, email: PREMIER_EMAIL } });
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
  log(`[correct-ca-yt-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-yt-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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

module.exports = { VERIFIED_ON, CABINET, JUR_FIELDS, PREMIER_EMAIL, CLEARED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
