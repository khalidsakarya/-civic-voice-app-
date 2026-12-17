/**
 * One-time correction of Newfoundland and Labrador's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-NL       Premier biography and party abbreviation, Lieutenant Governor, cabinet,
 *                                         population, verified House of Assembly standings, review flags
 *   subnational_leader_transparency/CA-NL Premier's office contact details; navigation links stored as "recent
 *                                         official activity" removed
 *
 *   node engine/correct-ca-nl-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-nl-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup of both documents is saved first and the result is read back. Fields not listed below
 * are never touched. Refuses to run if the stored Premier is not Tony Wakeham or the stored Lieutenant Governor is
 * neither the seed value (Judy Foote) nor the current one.
 *
 * Sources (checked 2026-12-17):
 *   Premier       https://www.gov.nl.ca/premier/ — sworn in as Premier on October 29, 2025; Leader of the Progressive
 *                 Conservative Party (since 2023); MHA for Stephenville–Port au Port since 2019; former senior executive
 *                 in the Department of Health and President and CEO of Labrador-Grenfell Health; born in Placentia.
 *   Lieutenant    https://www.govhouse.nl.ca/lieutenant-governor/her-honour-the-honourable-joan-marie-aylward/ and
 *   Governor      https://www.gov.nl.ca/releases/2023/exec/1114n01/ (installation, November 14, 2023).
 *   Cabinet       https://www.gov.nl.ca/cabinet-ministers/ (14 members).
 *   Standings     https://www.assembly.nl.ca/Members/members.aspx — 40 seats: 20 Progressive Conservative, 15 Liberal,
 *                 2 New Democratic, 3 Independent/Non-Affiliated.
 *   Population    Statistics Canada Table 17-10-0009-01, Newfoundland and Labrador, October 1, 2026: 553,156.
 *   Contacts      https://www.gov.nl.ca/premier/contact/ — Confederation Building, East Block, P.O. Box 8700,
 *                 St. John's, NL A1B 4J6; phone (709) 729-3570; fax (709) 729-5875; premier@gov.nl.ca.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-17';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-NL' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-NL' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.gov.nl.ca/premier/';
const LG_URL = 'https://www.govhouse.nl.ca/lieutenant-governor/her-honour-the-honourable-joan-marie-aylward/';
const CABINET_URL = 'https://www.gov.nl.ca/cabinet-ministers/';
const CONTACT_URL = 'https://www.gov.nl.ca/premier/contact/';
const STANDINGS_URL = 'https://www.assembly.nl.ca/Members/members.aspx';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
const CABINET = [
  { name: 'Tony Wakeham', role: 'premier', title: 'Premier; Minister for Intergovernmental Affairs' },
  minister('Barry Petten', 'Deputy Premier', 'Registrar General', 'Minister of Community Engagement', 'Minister of Municipal and Community Affairs', 'Minister of Transportation and Infrastructure', 'Minister of Public Procurement', 'Deputy Government House Leader'),
  minister('Andrea Barbour', 'Minister of Environment, Conservation and Climate Change', 'Minister Responsible for the Multi-Materials Stewardship Board'),
  minister('Paul Dinn', 'Minister of Education and Early Childhood Development', 'Minister of Advanced Education and Skills'),
  minister('Lela Evans', 'Minister of Labrador Affairs', 'Minister of Indigenous Relations and Reconciliation', 'Minister of Women and Gender Equality'),
  minister('Pleaman Forsey', 'Minister of Forestry, Agriculture and Lands', 'Minister of Crown Lands', 'Minister of Emergency Preparedness and Disaster Management'),
  minister('Mike Goosney', 'Minister of Tourism, Culture and Arts', 'Minister of Sport, Recreation and Parks', 'Minister Responsible for PictureNL', 'Minister Responsible for the Newfoundland and Labrador Arts Council', 'Minister Responsible for the Pippy Park Commission'),
  minister('Loyola O’Driscoll', 'Minister of Fisheries and Aquaculture'),
  minister('Helen Conway Ottenheimer', 'Minister of Justice and Public Safety', 'Attorney General', 'Minister Responsible for Access to Information and Protection of Privacy', 'Minister Responsible for the Human Rights Commission'),
  minister('Lin Paddock', 'Minister of Jobs and Growth', 'Minister of Rural Development', 'Minister of Immigration', 'Minister of Francophone Affairs'),
  minister('Craig Pardy', 'Minister of Finance', 'President of Treasury Board', 'Minister of Seniors', 'Minister Responsible for the Office of the Chief Information Officer', 'Minister Responsible for the Public Service Commission', 'Minister Responsible for the Newfoundland and Labrador Liquor Corporation'),
  minister('Lloyd Parrott', 'Minister of Government Services', 'Minister of Red Tape Reduction', 'Minister of Labour', 'Minister Responsible for WorkplaceNL', 'Minister of Energy and Mines', 'Government House Leader'),
  minister('Chris Tibbs', 'Minister of Social Supports and Well-Being', 'Minister of Housing', 'Minister of Poverty Reduction', 'Minister Responsible for the Status of Persons with Disabilities'),
  minister('Joedy Wall', 'Minister of Health and Community Services', 'Minister of Mental Health and Addictions', 'Minister Responsible for Newfoundland and Labrador Health Services'),
];

/** Verified House of Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'Progressive Conservative', seats: 20, color: '#003f7f' },
  { name: 'Liberal', seats: 15, color: '#d71920' },
  { name: 'New Democratic', seats: 2, color: '#f37021' },
  { name: 'Independent / Non-Affiliated', seats: 3, color: '#6b7280' },
];

const JUR_FIELDS = {
  leader_party_short: 'PC',
  leader_bio: 'Tony Wakeham is the Premier of Newfoundland and Labrador and Leader of the Progressive Conservative Party, which he has led since 2023. Born in Placentia, he was a senior executive in the provincial Department of Health and President and CEO of Labrador-Grenfell Health before entering politics. He was elected MHA for Stephenville–Port au Port in 2019 and sworn in as Premier on October 29, 2025.',
  leader_bio_source_url: PREMIER_URL,
  leader_profile_fetched_at: VERIFIED_ON,
  deputy_leader_name: 'Joan Marie Aylward',
  deputy_leader_title: 'Lieutenant Governor',
  deputy_leader_since: '2023-11-14',
  deputy_leader_bio: 'Joan Marie Aylward was installed as Lieutenant Governor of Newfoundland and Labrador on November 14, 2023. A former intensive care nurse and president of the Registered Nurses’ Union, she was elected to the House of Assembly in 1996 and served as Minister of Finance and President of Treasury Board, Minister of Human Resources and Employment, and Minister of Health and Community Services.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 553156,
  population_display: '553K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislatureName: 'House of Assembly of Newfoundland and Labrador',
  legislatureWebsite: 'https://www.assembly.nl.ca/',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 40,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flag cleared: population (StatCan). */
const CLEARED_REVIEW_FLAGS = ['population'];

const CONTACT_INFO = {
  source_url: CONTACT_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    mailing: 'Confederation Building, East Block, P.O. Box 8700, St. John’s, NL A1B 4J6',
    phone: '709-729-3570',
    fax: '709-729-5875',
    email: 'premier@gov.nl.ca',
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
  if (j.leader_name !== 'Tony Wakeham') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Tony Wakeham"`);
  if (!['Judy Foote', 'Joan Marie Aylward'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!/Progressive Conservative/.test(String(j.leader_party || ''))) problems.push(`${key(JUR)}: leader_party is ${JSON.stringify(j.leader_party)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 40) problems.push(`${key(JUR)}: legislature_seats.total is not 40`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  // Seats: the stored standings are replaced with the verified ones.
  set(JUR, j, 'legislature_seats', { ...j.legislature_seats, total: 40, vacant: 0, parties: [
    { seats: 20, governing: true, short: 'PC', name: 'Progressive Conservative Party of Newfoundland and Labrador' },
    { seats: 15, governing: false, short: 'Liberal', name: 'Newfoundland and Labrador Liberal Party' },
    { seats: 2, governing: false, short: 'NDP', name: 'New Democratic Party' },
    { seats: 3, governing: false, short: 'Independent', name: 'Independent / Non-Affiliated' },
  ], source_url: STANDINGS_URL, fetched_at: `${VERIFIED_ON}T12:00:00.000Z` });
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  // Navigation links scraped from the Premier's site were stored as "recent official activity": removed (section hidden).
  set(TRANSPARENCY, t, 'recent_official_activity', null);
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
  log(`[correct-ca-nl-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-nl-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
