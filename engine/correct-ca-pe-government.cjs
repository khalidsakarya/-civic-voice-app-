/**
 * One-time correction of Prince Edward Island's government information, checked by hand against official pages saved
 * from a browser by the founder (princeedwardisland.ca, assembly.pe.ca and lgpei.ca refuse automated requests) and
 * Statistics Canada:
 *   subnational_jurisdictions/CA-PE          Lieutenant Governor Dr. Wassim Salamoun (appointed 2024), Premier's
 *                                            biography (Civic Voice's own words; family members are not named) and
 *                                            office contact, verified standings (seat chart fields and seat
 *                                            summary), population, the legislature's official name, review flags: the
 *                                            cabinet and the Lieutenant Governor's exact start date stay flagged. No
 *                                            whole-government verification date is recorded, because the cabinet is not
 *                                            verified.
 *   subnational_leader_transparency/CA-PE    Premier's office contact as published.
 *
 *   node engine/correct-ca-pe-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-pe-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Rob Lantz (since 2026-02-09), the stored Lieutenant Governor is Antoinette
 * Perry or Wassim Salamoun and the stored seat total is 27. The cabinet is not changed: no official cabinet page could
 * be saved (the site served a bot check instead), so the March 30 and September 2, 2026 changes are not yet verified.
 *
 * Sources (saved 2026-12-19; SHA-256 of each saved file):
 *   Premier       https://www.princeedwardisland.ca/en/topic/premier-of-prince-edward-island (6349aa36…eab2f72a) —
 *                 sworn in on February 9, 2026 (the saved page calls him the 34th Premier; the ordinal is not used) (first assumed office February 21, 2025); MLA for
 *                 District 13 Charlottetown–Brighton since April 3, 2023; portfolios; Office of the Premier, 5th Floor
 *                 South, Shaw Building, 95 Rochford Street, PO Box 2000, Charlottetown, PE C1A 7N8, 902-368-4400,
 *                 premier@gov.pe.ca.
 *   Standings     https://www.assembly.pe.ca/members (dfd1a951…c3bc85370e) — 27 members: PC 18,
 *                 Liberal 4, Green 4, Independent 1; none vacant.
 *   Lieutenant    https://www.lgpei.ca/ (home page, read 2026-12-19 before the site began refusing requests;
 *   Governor      c1632ae6…3125d9547) — "His Honour the Honourable Dr. Wassim Salamoun, O.P.E.I., Lieutenant Governor of
 *                 Prince Edward Island".
 *                 https://www.pm.gc.ca/en/news/news-releases/2024/08/23/prime-minister-announces-new-lieutenant-governor-prince-edward-island
 *                 (read 2026-12-19; 9d8d4385…7225ce05d) — appointment announced August 23, 2024; surgeon and Medical
 *                 Director of the province's western region. The installation date (reported as October 17, 2024) is not
 *                 on any official page that could be saved or read (PEI's sites served bot checks), so only the year is
 *                 recorded and the date stays flagged for review.
 *   Population    Statistics Canada, Table 17-10-0009-01, Prince Edward Island, October 1, 2026: 183,586.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-19';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-PE' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-PE' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const PREMIER_URL = 'https://www.princeedwardisland.ca/en/topic/premier-of-prince-edward-island';
const STANDINGS_URL = 'https://www.assembly.pe.ca/members';
const LG_URL = 'https://www.lgpei.ca/';

/** Verified Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'PC', seats: 18, color: '#003f7f' },
  { name: 'Liberal', seats: 4, color: '#d71920' },
  { name: 'Green', seats: 4, color: '#3d9b35' },
  { name: 'Independent', seats: 1, color: '#6B7280' },
];
const SEATS = {
  total: 27,
  vacant: 0,
  source_url: STANDINGS_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  parties: [
    { name: 'Progressive Conservative Party of Prince Edward Island', short: 'PC', seats: 18, governing: true },
    { name: 'Liberal Party of Prince Edward Island', short: 'Liberal', seats: 4, governing: false },
    { name: 'Green Party of Prince Edward Island', short: 'Green', seats: 4, governing: false },
    { name: 'Independent', short: 'Ind.', seats: 1, governing: false },
  ],
};

const JUR_FIELDS = {
  leader_bio: 'Rob Lantz is the Premier of Prince Edward Island. He first became Premier on February 21, 2025, and returned to the office on February 9, 2026; his portfolios also include Intergovernmental Affairs and Indigenous Relations. He has represented District 13, Charlottetown–Brighton, since April 3, 2023, and served as Minister of Housing, Land and Communities and, from October 2024, as Minister of Education and Early Years. Before entering provincial politics he served two terms on Charlottetown City Council. He is a graduate of the University of Prince Edward Island and Holland College.',
  leader_bio_source_url: PREMIER_URL,
  leader_office_contact: '902-368-4400 · premier@gov.pe.ca',
  deputy_leader_name: 'Wassim Salamoun',
  deputy_leader_since: '2024',
  deputy_leader_bio: 'Dr. Wassim Salamoun, O.P.E.I., is the Lieutenant Governor of Prince Edward Island, the King’s representative in the province. The Prime Minister announced his appointment on August 23, 2024. A surgeon, he served as Medical Director of the province’s western region and on local and provincial medical advisory councils.',
  deputy_leader_source_url: LG_URL,
  population: 183586,
  population_display: '184K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 27,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  legislature_seats: SEATS,
  legislatureName: 'Legislative Assembly of Prince Edward Island',
};
/** Review flags cleared: party (Assembly members list), start date (Premier's page) and population are verified above. */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'leader_since', 'population'];
/** Review flags kept or added: the stored cabinet is outdated and its replacement unverified; the Lieutenant Governor's
 *  exact start date is not on an official page that could be saved. */
const ADDED_REVIEW_FLAGS = ['cabinet', 'deputy_leader_since'];

const CONTACT_INFO = {
  source_url: PREMIER_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    address: 'Office of the Premier, 5th Floor South, Shaw Building, 95 Rochford Street, PO Box 2000, Charlottetown, PE C1A 7N8',
    phone: '902-368-4400',
    email: 'premier@gov.pe.ca',
    source: PREMIER_URL,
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
  if (j.leader_name !== 'Rob Lantz') problems.push(`${key(JUR)}: leader_name is ${JSON.stringify(j.leader_name)}, expected "Rob Lantz"`);
  if (j.leader_since !== '2026-02-09') problems.push(`${key(JUR)}: leader_since is ${JSON.stringify(j.leader_since)}, expected "2026-02-09"`);
  if (!['Antoinette Perry', 'Wassim Salamoun'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 27) problems.push(`${key(JUR)}: legislature_seats.total is not 27`);
  if (problems.length) return { ops, problems };

  const set = (d, data, field, to) => { if (!sameJson(data[field], to)) ops.push({ doc: key(d), field, from: data[field] === undefined ? null : data[field], to }); };
  for (const [field, to] of Object.entries(JUR_FIELDS)) set(JUR, j, field, to);
  const kept = (Array.isArray(j.needs_manual_review) ? j.needs_manual_review : []).filter((k) => !CLEARED_REVIEW_FLAGS.includes(k));
  set(JUR, j, 'needs_manual_review', [...kept, ...ADDED_REVIEW_FLAGS.filter((k) => !kept.includes(k))]);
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
  log(`[correct-ca-pe-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-pe-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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

module.exports = { VERIFIED_ON, JUR_FIELDS, CONTACT_INFO, CLEARED_REVIEW_FLAGS, ADDED_REVIEW_FLAGS, buildPlan, planSha256, parseArgs, run };
