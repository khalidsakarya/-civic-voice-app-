/**
 * One-time correction of British Columbia's government information after the October 24, 2026 general election,
 * checked by hand against official sources:
 *   subnational_jurisdictions/CA-BC       Premier (name, party, start date, biography), Lieutenant Governor, cabinet,
 *                                         population, verified Legislative Assembly standings, review flags
 *   subnational_leader_transparency/CA-BC Premier's office contact details; the former Premier's disclosure statement
 *                                         rows and activity removed; the unverified salary row removed
 *
 *   node engine/correct-ca-bc-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-bc-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup of both documents is saved first and the result is read back. Fields not listed below
 * are never touched. Refuses to run unless the stored Premier is David Eby (before) or Lorne Doerkson (after), the
 * stored Lieutenant Governor is Janet Austin or Wendy Cocchia, and the stored total is 93 seats.
 *
 * Sources (checked 2026-12-17):
 *   Election      https://elections.bc.ca/ — 2026 Provincial General Election held October 24, 2026.
 *   Premier       https://news.gov.bc.ca/office-of-the-premier/biography — Lorne Doerkson, MLA for Cariboo-Chilcotin,
 *                 38th Premier; first elected 2020; former Leader of the Official Opposition and Assistant Deputy Speaker;
 *                 20 years in the newspaper industry, then the automobile industry and financial services.
 *                 https://news.gov.bc.ca/releases/2026PREM0069-001142 — new cabinet sworn in November 20, 2026.
 *                 Legislative Assembly member records (api.lims.leg.bc.ca): Conservative Party of British Columbia;
 *                 "Premier and President of Executive Council" from 2026-11-20.
 *   Lieutenant    https://news.gov.bc.ca/releases/2025PREM0011-000067 — Wendy Cocchia, CM, OBC, sworn in January 30,
 *   Governor      2025 as British Columbia's 31st Lieutenant Governor.
 *   Cabinet       https://www2.gov.bc.ca/gov/content/governments/organizational-structure/cabinet/cabinet-ministers
 *                 (25 members; matches the Legislative Assembly's Executive Council records).
 *   Standings     https://www.leg.bc.ca/members/current-party-standings (44th Parliament): 64 Conservative, 27 New Democratic, 2 Green
 *                 (93 seats, no vacancies).
 *   Population    Statistics Canada, Table 17-10-0009-01, British Columbia, October 1, 2026: 5,717,969.
 *   Contacts      https://www2.gov.bc.ca/gov/content/governments/organizational-structure/office-of-the-premier —
 *                 PO Box 9041 Stn Prov Govt, Victoria BC V8W 9E1; phone 250-387-1715; fax 250-387-0087;
 *                 premier@gov.bc.ca.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-17';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-BC' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-BC' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_BIO_URL = 'https://news.gov.bc.ca/office-of-the-premier/biography';
const LG_URL = 'https://news.gov.bc.ca/releases/2025PREM0011-000067';
const CABINET_URL = 'https://www2.gov.bc.ca/gov/content/governments/organizational-structure/cabinet/cabinet-ministers';
const PREMIER_OFFICE_URL = 'https://www2.gov.bc.ca/gov/content/governments/organizational-structure/office-of-the-premier';
const STANDINGS_URL = 'https://www.leg.bc.ca/members/current-party-standings';

const minister = (name, title) => ({ name, role: 'minister', title });
const ofState = (name, title) => ({ name, role: 'minister_of_state', title });
const CABINET = [
  { name: 'Lorne Doerkson', role: 'premier', title: 'Premier' },
  minister('Claire Rattée', 'Minister of Social Development and Deputy Premier'),
  minister('Ian Paton', 'Minister of Agriculture'),
  minister('Caroline Elliott', 'Attorney General'),
  minister('Kristina Loewen', 'Minister of Children and Family Development'),
  minister('Bruce Banman', 'Minister of Citizens’ Services and Technology'),
  minister('Gavin Dew', 'Minister of Economic Development and Tourism'),
  ofState('Carson Binda', 'Minister of State for Red Tape Reduction'),
  ofState('Anna Kindy', 'Minister of State for Rural Development'),
  minister('Lynne Block', 'Minister of Education and Child Care'),
  minister('Larry Neufeld', 'Minister of Energy, Mines and Petroleum Resources'),
  ofState('Pete Davis', 'Minister of State for Mining'),
  minister('Áʼa:líya Warbus', 'Minister of Environment'),
  minister('Peter Milobar', 'Minister of Finance'),
  minister('Kiel Giddens', 'Minister of Forests'),
  minister('Ryan Peterson', 'Minister of Health'),
  minister('Scott McInnis', 'Minister of Indigenous Relations and Reconciliation'),
  minister('Cathie Ounsted', 'Minister of Local Government, Housing, Sport and Culture'),
  ofState('Zeeshan Wahla', 'Minister of State for Housing'),
  minister('Korky Neufeld', 'Minister of Post-Secondary Education and Labour'),
  ofState('Harman Bhangu', 'Minister of State for Labour'),
  minister('Jessy Sahota', 'Minister of Public Safety and Solicitor General'),
  ofState('Ward Stamer', 'Minister of State for Emergency Management'),
  minister('Trevor Halford', 'Minister of Transportation and Infrastructure'),
  minister('Donegal Wilson', 'Minister of Water, Land and Natural Resource Operations'),
];

/** Verified Legislative Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'Conservative', seats: 64, color: '#00529b' },
  { name: 'New Democratic', seats: 27, color: '#f37021' },
  { name: 'Green', seats: 2, color: '#3d9b35' },
];

const JUR_FIELDS = {
  leader_name: 'Lorne Doerkson',
  leader_party: 'Conservative Party of British Columbia',
  leader_party_short: 'Conservative',
  leader_since: '2026-11-20',
  leader_bio: 'Lorne Doerkson is the 38th Premier of British Columbia and the MLA for Cariboo-Chilcotin. First elected in 2020, he previously served as Leader of the Official Opposition and as Assistant Deputy Speaker. Before entering politics he spent 20 years in the newspaper industry, then worked in the automobile industry and in financial services. His cabinet was sworn in on November 20, 2026, following the October 24, 2026 general election.',
  leader_bio_source_url: PREMIER_BIO_URL,
  leader_profile_fetched_at: VERIFIED_ON,
  deputy_leader_name: 'Wendy Cocchia',
  deputy_leader_title: 'Lieutenant Governor',
  deputy_leader_since: '2025-01-30',
  deputy_leader_bio: 'Wendy Cocchia was sworn in as British Columbia’s 31st Lieutenant Governor on January 30, 2025, at an installation ceremony at the Parliament Buildings in Victoria. She is a Member of the Order of Canada and of the Order of British Columbia.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 5717969,
  population_display: '5.7M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislatureName: 'Legislative Assembly of British Columbia',
  legislatureWebsite: 'https://www.leg.bc.ca/',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 93,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: party, start date and population are verified above. */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'leader_since', 'population'];

const CONTACT_INFO = {
  source_url: PREMIER_OFFICE_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    mailing: 'PO Box 9041 Stn Prov Govt, Victoria BC V8W 9E1',
    phone: '250-387-1715',
    fax: '250-387-0087',
    email: 'premier@gov.bc.ca',
    source: PREMIER_OFFICE_URL,
  },
  offices: [],
};

/** Transparency sections removed: the former Premier's disclosure rows and statement, and the unverified salary. */
const REMOVED_TRANSPARENCY = ['declared_assets', 'stock_holdings', 'recent_official_activity', 'salary'];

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
  if (!['David Eby', 'Lorne Doerkson'].includes(j.leader_name)) problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}`);
  if (!['Janet Austin', 'Wendy Cocchia'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 93) problems.push(`${key(JUR)}: legislature_seats.total is not 93`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Seats: the stored standings are replaced with the verified ones.
  set(JUR, j, 'legislature_seats', { ...j.legislature_seats, total: 93, vacant: 0, parties: [
    { seats: 64, governing: true, short: 'Conservative', name: 'Conservative Party of British Columbia' },
    { seats: 27, governing: false, short: 'NDP', name: 'British Columbia New Democratic Party' },
    { seats: 2, governing: false, short: 'Green', name: 'British Columbia Green Party' },
  ], source_url: STANDINGS_URL, fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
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
  log(`[correct-ca-bc-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-bc-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
