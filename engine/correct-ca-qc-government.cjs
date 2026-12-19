/**
 * One-time correction of Quebec's government information after the general election of October 5, 2026, checked by
 * hand against official sources:
 *   subnational_jurisdictions/CA-QC       Premier (Paul St-Pierre Plamondon, Parti québécois, since 2026-10-21) and his
 *                                         biography, Lieutenant Governor's swearing-in date and biography, cabinet,
 *                                         population, verified National Assembly standings (seat chart fields and seat
 *                                         summary), the legislature's official name (National Assembly of Québec),
 *                                         review flags.
 *   subnational_leader_transparency/CA-QC Premier's office contacts (Montréal number added; the unsupported email address
 *                                         removed in favour of the official contact page). The former Premier's agenda
 *                                         entries copied from quebec.ca are removed; the current Premier's public agenda
 *                                         is linked instead (official_agenda_url; the app shows the link, nothing is copied).
 *
 *   node engine/correct-ca-qc-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-qc-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Christine Fréchette (before) or Paul St-Pierre Plamondon (after), the
 * stored Lieutenant Governor is Manon Jeannotte, and the stored seat total is 125 (before) or 127 (after).
 *
 * Biographies are written in Civic Voice's own words from official facts: quebec.ca does not permit reproduction without
 * authorization (https://www.quebec.ca/en/copyright; CV-ISS-030), and no quebec.ca text or agenda entries are copied.
 *
 * Sources (checked 2026-12-18):
 *   Premier       https://www.assnat.qc.ca/en/deputes/st-pierre-plamondon-paul-19289/index.html — Member for
 *                 Camille-Laurin (elected 2022, re-elected October 5, 2026); Premier, Minister Responsible for the Fight
 *                 Against Homelessness and Chair of the Comité des priorités since October 21, 2026.
 *                 https://www.assnat.qc.ca/en/deputes/st-pierre-plamondon-paul-19289/biographie.html — born in
 *                 Trois-Rivières in 1977; law degrees (McGill, 2001); MBA (Oxford, 2006); litigation lawyer (Stikeman
 *                 Elliott, 2002–2009), Vice-President of Delegatus (2009–2015); Parti québécois leader since 2020.
 *   Lieutenant    https://lieutenante-gouverneure.quebec/fr/lhonorable-manon-jeannotte/biographie/ — appointed
 *   Governor      December 7, 2023; sworn in as the 30th Lieutenant Governor on January 25, 2024, the second woman and
 *                 the first First Nations person in the office; former Chief of the Micmac Nation of Gespeg (2015–2019);
 *                 director and co-founder of the First Nations Executive Education school at HEC Montréal; EMBA
 *                 (McGill–HEC Montréal).
 *   Cabinet       https://www.assnat.qc.ca/en/deputes/fonctions-parlementaires-ministerielles/conseil-ministres.html —
 *                 23 members: the Premier, 20 ministers and 2 delegate ministers (Deputy Premier Catherine Gentilcore).
 *   Standings     https://www.assnat.qc.ca/en/deputes/index.html — since October 5, 2026: Parti québécois 60, Quebec
 *                 Liberal Party 39, Parti conservateur du Québec 19, Québec solidaire 9 (listed as independents, the group
 *                 not being recognized as a parliamentary group); 127 seats, none vacant.
 *   Population    Statistics Canada, Table 17-10-0009-01, Quebec, October 1, 2026: 9,071,046.
 *   Contacts      https://www.quebec.ca/en/premier/about/contact-the-quebec-premier — Édifice Honoré-Mercier, 3e étage,
 *                 835, boul. René-Lévesque Est, Québec (Québec) G1A 1B4; Québec 418-643-5321; Montréal 514-873-3411;
 *                 email through the page's form (no address published).
 *   Agenda        https://www.quebec.ca/gouvernement/gouvernement-ouvert/transparence-performance/agenda-membres-conseil-ministres/paul-st-pierre-plamondon
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-18';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-QC' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-QC' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.assnat.qc.ca/en/deputes/st-pierre-plamondon-paul-19289/index.html';
const PREMIER_BIO_URL = 'https://www.assnat.qc.ca/en/deputes/st-pierre-plamondon-paul-19289/biographie.html';
const LG_URL = 'https://lieutenante-gouverneure.quebec/fr/lhonorable-manon-jeannotte/biographie/';
const CABINET_URL = 'https://www.assnat.qc.ca/en/deputes/fonctions-parlementaires-ministerielles/conseil-ministres.html';
const STANDINGS_URL = 'https://www.assnat.qc.ca/en/deputes/index.html';
const CONTACT_URL = 'https://www.quebec.ca/en/premier/about/contact-the-quebec-premier';
const AGENDA_URL = 'https://www.quebec.ca/gouvernement/gouvernement-ouvert/transparence-performance/agenda-membres-conseil-ministres/paul-st-pierre-plamondon';

const minister = (name, ...titles) => ({ name, role: 'minister', title: titles.join('; ') });
const delegate = (name, ...titles) => ({ name, role: 'associate_minister', title: titles.join('; ') });
/** The Assembly's list of cabinet members (titles as published in English); Premier and Deputy Premier first. */
const CABINET = [
  { name: 'Paul St-Pierre Plamondon', role: 'premier', title: 'Premier; Minister Responsible for the Fight Against Homelessness' },
  minister('Catherine Gentilcore', 'Deputy Premier', 'Minister of Immigration and Integration', 'Minister Responsible for Québec’s Accession to Independence'),
  minister('Joël Arseneau', 'Minister of National Education'),
  minister('Pascal Bérubé', 'Minister of Culture, Heritage, Communications and the French Language', 'Minister Responsible for the Bas-Saint-Laurent Region'),
  minister('Natalie Bisaillon', 'Minister of Natural Resources and Forests', 'Minister Responsible for the Centre-du-Québec Region', 'Minister responsible for the Chaudière-Appalaches Region'),
  delegate('Sébastien D’Astous', 'Delegate Minister for Government Efficiency and State Regulatory Streamlining', 'Minister Responsible for the Abitibi-Témiscamingue Region', 'Minister responsible for the Nord-du-Québec Region'),
  minister('Dieudonné Ella Oyono', 'Minister of International Relations, La Francophonie and External Trade', 'Minister Responsible for the Laval Region'),
  minister('Nicolas Girard', 'Minister of Transport and Sustainable Mobility', 'Minister of Municipal Affairs', 'Minister Responsible for the Capitale-Nationale Region'),
  minister('Marie-Karlynn Laflamme', 'Minister of Health, Prevention and Seniors', 'Minister Responsible for the Saguenay–Lac-Saint-Jean Region'),
  minister('Guy Jr Lapointe', 'Minister of Domestic Security', 'Minister Responsible for the Montérégie Region'),
  minister('Mathieu Lebrun', 'Minister of Labour, Employment and Social Solidarity'),
  minister('Elsie Lefebvre', 'Minister of Higher Education', 'Minister Responsible for Housing', 'Minister Responsible for the Status of Women', 'Minister Responsible for the Lanaudière Region'),
  minister('Nicolas Marceau', 'Minister of Finance', 'Minister Responsible for Infrastructure'),
  delegate('Anne Nguyen', 'Delegate Minister for Artificial Intelligence and Digital Technology', 'Minister Responsible for the Laurentides Region'),
  minister('Stéphane Paquet', 'Minister of Economic Development, Innovation and Energy', 'Minister Responsible for the Metropolis and the Montréal Region'),
  minister('Jean Pellerin', 'Minister of the Environment, the Fight Against Climate Change, the Protection of Biodiversity, Wildlife and Parks', 'Minister Responsible for the Mauricie Region'),
  minister('Camille Pellerin-Forget', 'Minister Responsible for Democratic Institutions', 'Delegate Minister for Mental Health and Social Services', 'Minister Responsible for the Outaouais Region'),
  minister('Méganne Perry Mélançon', 'Minister of Families and Youth', 'Minister Responsible for Sports and Recreation', 'Minister Responsible for the Gaspésie–Îles-de-la-Madeleine Region'),
  minister('Meggie Richard', 'Minister Responsible for Regions and Land Occupancy', 'Minister Responsible for the Côte-Nord Region'),
  minister('Marie-Claude Sarrazin', 'Minister of Justice', 'Minister Responsible for Canadian Intergovernmental Affairs', 'Minister Responsible for Relations with English-Speaking Quebecers', 'Minister Responsible for the Fight Against Racism', 'Minister Responsible for the Fight Against Discrimination Toward LGBTQ+ Persons', 'Minister Responsible for Access to Information and the Protection of Personal Information', 'Minister Responsible for Laicity'),
  minister('Simon-Pierre Savard-Tremblay', 'Minister Responsible for Relations with the First Nations and the Inuit'),
  minister('Bernard Sévigny', 'Minister of Agriculture, Fisheries and Food', 'Minister Responsible for the Estrie Region'),
  minister('Alain Therrien', 'Minister Responsible for Government Administration and Chair of the Conseil du trésor', 'Minister Responsible for Community Action'),
];

/** Verified National Assembly standings (seat chart). Québec solidaire's members sit as independents. */
const QS_LABEL = 'Québec solidaire (sitting as independents)';
const BREAKDOWN = [
  { name: 'PQ', seats: 60, color: '#0a7fc2' },
  { name: 'Liberal', seats: 39, color: '#d71920' },
  { name: 'Conservative', seats: 19, color: '#1c3f94' },
  { name: QS_LABEL, seats: 9, color: '#ff5605' },
];
const SEATS = {
  total: 127,
  vacant: 0,
  source_url: STANDINGS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'Parti québécois', short: 'PQ', seats: 60, governing: true },
    { name: 'Quebec Liberal Party', short: 'Liberal', seats: 39, governing: false },
    { name: 'Parti conservateur du Québec', short: 'Conservative', seats: 19, governing: false },
    { name: QS_LABEL, short: 'QS', seats: 9, governing: false },
  ],
};

const JUR_FIELDS = {
  leader_name: 'Paul St-Pierre Plamondon',
  leader_party: 'Parti québécois',
  leader_party_short: 'PQ',
  leader_since: '2026-10-21',
  leader_bio: 'Paul St-Pierre Plamondon became Premier of Québec on October 21, 2026, following the general election of October 5, 2026. He has led the Parti québécois since 2020 and has represented Camille-Laurin in the National Assembly since 2022. As Premier he is also responsible for the fight against homelessness. Born in Trois-Rivières in 1977, he studied law at McGill University and business administration at the University of Oxford, and practised as a litigation lawyer before entering politics.',
  leader_bio_source_url: PREMIER_BIO_URL,
  leader_source_url: PREMIER_URL,
  deputy_leader_since: '2024-01-25',
  deputy_leader_bio: 'Manon Jeannotte was sworn in as Québec’s 30th Lieutenant Governor on January 25, 2024, the second woman and the first First Nations person to hold the office. A former Chief of the Micmac Nation of Gespeg, she previously directed the First Nations executive education school at HEC Montréal, which she helped found, and holds an Executive MBA from McGill University and HEC Montréal.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 9071046,
  population_display: '9.1M',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 127,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  legislatureName: 'National Assembly of Québec',
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: the population is verified above. */
const CLEARED_REVIEW_FLAGS = ['population'];

const CONTACT_INFO = {
  source_url: CONTACT_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    address: 'Édifice Honoré-Mercier, 3e étage, 835, boul. René-Lévesque Est, Québec (Québec) G1A 1B4',
    phone: '418-643-5321',
    note: 'Montréal: 514-873-3411. To write to the Premier, use the form on the official contact page.',
    source: CONTACT_URL,
  },
  offices: [],
};

/** Transparency sections removed: the former Premier's agenda entries copied from quebec.ca. */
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
  if (!['Christine Fréchette', 'Paul St-Pierre Plamondon'].includes(j.leader_name)) problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}`);
  if (j.deputy_leader_name !== 'Manon Jeannotte') problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}, expected "Manon Jeannotte"`);
  if (!j.legislature_seats || ![125, 127].includes(j.legislature_seats.total)) problems.push(`${key(JUR)}: legislature_seats.total is not 125 or 127`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  if (Array.isArray(j.needs_manual_review)) set(JUR, j, 'needs_manual_review', j.needs_manual_review.filter((k) => !CLEARED_REVIEW_FLAGS.includes(k)));
  set(TRANSPARENCY, t, 'contact_info', CONTACT_INFO);
  for (const field of REMOVED_TRANSPARENCY) set(TRANSPARENCY, t, field, null);
  if (Array.isArray(t.sections_available)) set(TRANSPARENCY, t, 'sections_available', t.sections_available.filter((k) => !REMOVED_TRANSPARENCY.includes(k)));
  set(TRANSPARENCY, t, 'official_agenda_url', AGENDA_URL);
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
  log(`[correct-ca-qc-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-qc-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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

module.exports = { VERIFIED_ON, CABINET, JUR_FIELDS, CONTACT_INFO, AGENDA_URL, CLEARED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
