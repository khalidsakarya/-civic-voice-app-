/**
 * One-time correction of Manitoba's government information, checked by hand against official pages saved from a
 * browser by the founder (Manitoba's government and legislature sites exclude AI agents and are never requested,
 * CV-ISS-032), the Lieutenant Governor's site and Statistics Canada:
 *   subnational_jurisdictions/CA-MB          Premier's party, biography (Civic Voice's own words) and office contact,
 *                                            Lieutenant Governor's installation date and biography (own words), the
 *                                            20 cabinet members and portfolios as published, verified standings (seat
 *                                            chart fields and seat summary), population, the legislature's official
 *                                            name, review flags.
 *   subnational_leader_transparency/CA-MB    Premier's office contact as published (email premier@manitoba.ca); the
 *                                            two news entries with broken dates and links are removed.
 *
 *   node engine/correct-ca-mb-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-mb-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Wab Kinew, the stored Lieutenant Governor is Anita Neville, the stored
 * seat total is 57 and every stored cabinet member is on the official cabinet page. Family members are not named.
 *
 * Sources (saved 2026-12-18; SHA-256 of each saved file):
 *   Premier       https://www.gov.mb.ca/minister/premier/index.html (b13a9b2b…2950e4d3) — 25th Premier; MLA for Fort
 *                 Rouge since 2016; party leader and Leader of the Official Opposition from 2017; career and education;
 *                 Premier's Office, 204 Legislative Building, 450 Broadway, Winnipeg, MB R3C 0V8, 204-945-3714,
 *                 premier@manitoba.ca. (The page's older text about former premiers sits in HTML comments.)
 *   Cabinet       https://www.gov.mb.ca/legislature/members/cabinet_ministers.html (24ff637c…fd900ad08bc) — Manitoba
 *                 Executive Council in order of precedence, 20 members, "Last updated on September 2026".
 *   Standings     https://www.gov.mb.ca/legislature/members/mla_list_alphabetical.html (62c96b54…5b0970e8e5) — Current
 *                 Party Standings: NDP 34, PC 19, Liberal 1, Independent 3; 57 ridings. Wab Kinew, Fort Rouge, NDP.
 *   Lieutenant    https://manitobalg.ca/role/biography-of-lieutenant-governor/ (93e8666e…7dceeebea) — biography facts.
 *   Governor      https://manitobalg.ca/speeches/installation-of-the-26th-lieutenant-governor-of-manitoba/ (read
 *                 2026-12-19; manitobalg.ca has an empty robots.txt) — installation address, Manitoba Legislature,
 *                 Monday, October 24, 2022.
 *   Population    Statistics Canada, Table 17-10-0009-01, Manitoba, October 1, 2026: 1,519,968.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-18';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-MB' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-MB' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.gov.mb.ca/minister/premier/index.html';
const CABINET_URL = 'https://www.gov.mb.ca/legislature/members/cabinet_ministers.html';
const STANDINGS_URL = 'https://www.gov.mb.ca/legislature/members/mla_list_alphabetical.html';
const LG_URL = 'https://manitobalg.ca/role/biography-of-lieutenant-governor/';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
/** The Assembly's cabinet page, in order of precedence (titles as published). */
const CABINET = [
  { name: 'Wab Kinew', role: 'premier', title: 'Premier of Manitoba; President of the Executive Council; Minister of Intergovernmental Affairs and International Relations; Minister of Indigenous Reconciliation' },
  minister('Uzoma Asagwara', 'Minister of Health, Seniors and Long-Term Care', 'Deputy Premier'),
  minister('Ron Kostyshyn', 'Minister of Agriculture'),
  minister('Matt Wiebe', 'Minister of Justice and Attorney General', 'Keeper of the Great Seal of the Province of Manitoba', 'Minister responsible for the Manitoba Public Insurance Corporation'),
  minister('Nahanni Fontaine', 'Minister of Families', 'Minister responsible for Women and Gender Equity'),
  minister('Bernadette Smith', 'Minister of Housing, Addictions and Homelessness', 'Minister responsible for Mental Health'),
  minister('Ian Bushie', 'Minister of Natural Resources and Indigenous Futures'),
  minister('Malaya Marcelino', 'Minister of Labour and Immigration', 'Minister responsible for the Workers Compensation Board'),
  minister('Jamie Moses', 'Minister of Business, Mining, Trade and Job Creation'),
  minister('Lisa Naylor', 'Minister of Transportation and Infrastructure'),
  minister('Adrien Sala', 'Minister of Finance', 'Minister responsible for Manitoba Hydro', 'Minister responsible for the Manitoba Public Service'),
  minister('Renée Cable', 'Minister of Advanced Education and Training'),
  minister('Tracy Schmidt', 'Minister of Education and Early Childhood Learning'),
  minister('Glen Simard', 'Minister of Municipal and Northern Relations', 'Minister responsible for Francophone Affairs', 'Minister responsible for the Manitoba Liquor and Lotteries Corporation'),
  minister('Mintu Sandhu', 'Minister of Public Service Delivery'),
  minister('Nellie Kennedy', 'Minister of Sport, Culture, Heritage and Tourism'),
  minister('Mike Moroz', 'Minister of Innovation and New Technology'),
  minister('Mike Moyes', 'Minister of Environment and Climate Change', 'Minister responsible for Efficiency Manitoba'),
  minister('David Pankratz', 'Minister responsible for First Responder Initiatives'),
  minister('Carla Compton', 'Minister responsible for Accessibility'),
];

/** Verified Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'NDP', seats: 34, color: '#f37021' },
  { name: 'PC', seats: 19, color: '#003f7f' },
  { name: 'Liberal', seats: 1, color: '#d71920' },
  { name: 'Independent', seats: 3, color: '#6B7280' },
];
const SEATS = {
  total: 57,
  vacant: 0,
  source_url: STANDINGS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'New Democratic Party', short: 'NDP', seats: 34, governing: true },
    { name: 'Progressive Conservative Party', short: 'PC', seats: 19, governing: false },
    { name: 'Liberal Party', short: 'Liberal', seats: 1, governing: false },
    { name: 'Independent', short: 'Ind.', seats: 3, governing: false },
  ],
};

const JUR_FIELDS = {
  leader_party: 'New Democratic Party',
  leader_party_short: 'NDP',
  leader_bio: 'Wab Kinew is the 25th Premier of Manitoba. First elected as the MLA for Fort Rouge in 2016, he became party leader and Leader of the Official Opposition in 2017. He is from the Onigaming First Nation in northwestern Ontario and, before entering the Legislature, worked as a broadcaster and as an administrator at the University of Winnipeg. He holds a bachelor’s degree in economics from the University of Manitoba and a master’s degree in Indigenous governance, is an honorary witness of the Truth and Reconciliation Commission, and is a bestselling author.',
  leader_bio_source_url: PREMIER_URL,
  leader_office_contact: '204-945-3714 · premier@manitoba.ca',
  deputy_leader_since: '2022-10-24',
  deputy_leader_bio: 'Anita Neville was installed as Manitoba’s 26th Lieutenant Governor, the King’s representative in the province, on October 24, 2022. Born and raised in Winnipeg, she chaired the Winnipeg School Division Board of Trustees and served as the Member of Parliament for Winnipeg South Centre from 2000 to 2011, including as Parliamentary Secretary to the Minister of Canadian Heritage and Minister responsible for Status of Women. She holds an honours degree in political science and history from the University of Manitoba.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 1519968,
  population_display: '1.5M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 57,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  legislatureName: 'Legislative Assembly of Manitoba',
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: party and population are verified above (the Premier's start date is not, and stays flagged). */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'population'];

const CONTACT_INFO = {
  source_url: PREMIER_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    address: 'Room 204, Legislative Building, 450 Broadway, Winnipeg, MB R3C 0V8',
    phone: '204-945-3714',
    email: 'premier@manitoba.ca',
    source: PREMIER_URL,
  },
  offices: [],
};

/** Transparency sections removed: two news entries with broken dates and links (nothing is copied from gov.mb.ca). */
const REMOVED_TRANSPARENCY = ['recent_official_activity'];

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
  if (j.leader_name !== 'Wab Kinew') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Wab Kinew"`);
  if (j.deputy_leader_name !== 'Anita Neville') problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}, expected "Anita Neville"`);
  if (!j.legislature_seats || j.legislature_seats.total !== 57) problems.push(`${key(JUR)}: legislature_seats.total is not 57`);
  if (!Array.isArray(j.cabinet)) problems.push(`${key(JUR)}: cabinet is not a list`);
  else {
    const official = new Set(CABINET.map((m) => m.name));
    const unknown = j.cabinet.map((m) => m && m.name).filter((n) => !official.has(n));
    if (unknown.length) problems.push(`${key(JUR)}: stored cabinet members not on the official cabinet page: ${unknown.join(', ')}`);
  }
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  for (const field of REMOVED_TRANSPARENCY) set(TRANSPARENCY, t, field, null);
  if (Array.isArray(t.sections_available)) set(TRANSPARENCY, t, 'sections_available', t.sections_available.filter((k) => !REMOVED_TRANSPARENCY.includes(k)));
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
  log(`[correct-ca-mb-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-mb-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
