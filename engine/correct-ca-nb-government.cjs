/**
 * One-time correction of New Brunswick's government information, checked by hand against official sources:
 *   subnational_jurisdictions/CA-NB       Lieutenant Governor (Louise Imbeault), party label, cabinet portfolios,
 *                                         population, verified Legislative Assembly standings (seat chart fields),
 *                                         review flags. Premier Susan Holt, her start date and biography are unchanged.
 *   subnational_leader_transparency/CA-NB Premier's office address (street and mailing); the scraped "recent activity"
 *                                         rows (site navigation links, not activity) removed
 *
 *   node engine/correct-ca-nb-government.cjs                       dry run: prints every change and the plan SHA-256
 *   node engine/correct-ca-nb-government.cjs --write --expect-plan-sha256=<hash> [--backup-dir=<dir>]
 *
 * The write re-reads both documents in a transaction and applies the changes only when they still produce exactly the
 * approved plan; a local backup is saved first and the result is read back. Fields not listed below are never touched.
 * Refuses to run unless the stored Premier is Susan Holt (since 2024-11-02), the stored Lieutenant Governor is Brenda
 * L. Murphy (before) or Louise Imbeault (after), and the stored total is 49 seats.
 *
 * Sources (checked 2026-12-18):
 *   Lieutenant    https://www.gnb.ca/en/news/n-b.2025.01.lieutenant-governor-installed-2025.html — Louise Imbeault
 *   Governor      installed as the 33rd lieutenant-governor on January 22, 2025.
 *                 https://www.gnb.ca/en/org/lieutenant-governor/biography.html — O.C., O.N.B.; journalist, activist and
 *                 community leader; more than 30 years at Radio-Canada (first woman news editor in the Atlantic region;
 *                 director of Radio-Canada Atlantique, renamed Radio-Canada Acadie); retired 2011.
 *   Cabinet       https://www.legnb.ca/en/members/executive-council — 19 members (the Premier and 18 ministers).
 *   Standings     https://www.legnb.ca/en/members/current — 31 Liberal, 16 Progressive Conservative, 2 Green (49).
 *   Population    Statistics Canada, Table 17-10-0009-01, New Brunswick, October 1, 2026: 886,694.
 *   Contacts      https://www.gnb.ca/en/org/office-of-the-premier.html — Chancery Place, 675 King Street, Fredericton,
 *                 New Brunswick E3B 1E9; mailing Chancery Place, PO Box 6000, Fredericton, NB E3B 5H1;
 *                 506-453-2144; premier@gnb.ca.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERIFIED_ON = '2026-12-18';
const JUR = { collection: 'subnational_jurisdictions', id: 'CA-NB' };
const TRANSPARENCY = { collection: 'subnational_leader_transparency', id: 'CA-NB' };
const DOCS = [JUR, TRANSPARENCY];
const key = (d) => `${d.collection}/${d.id}`;
const LG_URL = 'https://www.gnb.ca/en/news/n-b.2025.01.lieutenant-governor-installed-2025.html';
const CABINET_URL = 'https://www.legnb.ca/en/members/executive-council';
const STANDINGS_URL = 'https://www.legnb.ca/en/members/current';
const PREMIER_OFFICE_URL = 'https://www.gnb.ca/en/org/office-of-the-premier.html';

const minister = (name, title) => ({ name, role: 'minister', title });
const CABINET = [
  { name: 'Susan Holt', role: 'premier', title: 'Premier; President of the Executive Council; Minister responsible for Official Languages' },
  minister('René Legacy', 'Deputy Premier; Minister of Finance and Treasury Board; Minister of Energy; Minister responsible for the Right to Information and Protection of Privacy Act'),
  minister('Lyne Chantal Boudreau', 'Minister of Seniors; Minister responsible for Women and Gender Equity'),
  minister('Chuck Chiasson', 'Minister of Transportation and Infrastructure'),
  minister('Keith Chiasson', 'Minister of Indigenous Affairs'),
  minister('Jean-Claude D’Amours', 'Minister of Post-Secondary Education, Training and Labour; Minister of Intergovernmental Affairs; Minister responsible for Immigration; Minister responsible for Military Affairs; Minister responsible for the Research and Productivity Council'),
  minister('John Dornan', 'Minister of Health'),
  minister('Pat Finnigan', 'Minister of Agriculture, Aquaculture and Fisheries'),
  minister('Robert Gauvin', 'Minister of Public Safety; Minister responsible for La Francophonie'),
  minister('John Herron', 'Minister of Natural Resources'),
  minister('David Hickey', 'Minister responsible for the New Brunswick Housing Corporation'),
  minister('Claire Johnson', 'Minister of Education and Early Childhood Development'),
  minister('Aaron Kennedy', 'Minister of Local Government; Minister responsible for Service New Brunswick'),
  minister('Gilles LePage', 'Minister of Environment and Climate Change; Minister responsible for the Regional Development Corporation'),
  minister('Robert McKee', 'Minister of Justice and Attorney General; Minister responsible for Addictions and Mental Health Services'),
  minister('Cindy Miles', 'Minister of Social Development; Minister responsible for the Economic and Social Inclusion Corporation'),
  minister('Luke Randall', 'Minister responsible for Opportunities NB; Minister responsible for Economic Development and Small Business; Minister responsible for NB Liquor and Cannabis NB; Minister responsible for the Regulatory Accountability and Reporting Act'),
  minister('Isabelle Thériault', 'Minister of Tourism, Heritage and Culture'),
  minister('Alyson Townsend', 'Minister responsible for Labour'),
];

/** Verified Legislative Assembly standings (seat chart). */
const BREAKDOWN = [
  { name: 'Liberal', seats: 31, color: '#d71920' },
  { name: 'PC', seats: 16, color: '#003f7f' },
  { name: 'Green', seats: 2, color: '#3d9b35' },
];

const JUR_FIELDS = {
  leader_party: 'New Brunswick Liberal Association',
  leader_party_short: 'Liberal',
  deputy_leader_name: 'Louise Imbeault',
  deputy_leader_title: 'Lieutenant Governor',
  deputy_leader_since: '2025-01-22',
  deputy_leader_bio: 'Louise Imbeault, O.C., O.N.B., was installed as New Brunswick’s 33rd Lieutenant Governor on January 22, 2025. A journalist, activist and community leader, she spent more than 30 years at Radio-Canada, where she was the first woman news editor in the Atlantic region and led Radio-Canada Atlantique, renamed Radio-Canada Acadie under her leadership, before retiring in 2011. She is a long-standing advocate for women’s rights and the Acadian community.',
  deputy_leader_source_url: LG_URL,
  cabinet: CABINET,
  cabinet_source_url: CABINET_URL,
  cabinet_verified_at: VERIFIED_ON,
  population: 886694,
  population_display: '887K',
  population_source: 'Statistics Canada, Table 17-10-0009-01, population estimate for October 1, 2026',
  population_source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901',
  legislature_party_breakdown: BREAKDOWN,
  legislature_total_seats: 49,
  legislature_source_url: STANDINGS_URL,
  legislature_last_updated: VERIFIED_ON,
  government_info_verified_at: VERIFIED_ON,
};
/** Review flags cleared: party and population are verified above. */
const CLEARED_REVIEW_FLAGS = ['leader_party', 'population'];

const CONTACT_INFO = {
  source_url: PREMIER_OFFICE_URL,
  fetched_at: `${VERIFIED_ON}T12:00:00.000Z`,
  premier_office: {
    address: 'Chancery Place, 675 King Street, Fredericton, New Brunswick E3B 1E9',
    phone: '506-453-2144',
    email: 'premier@gnb.ca',
    source: PREMIER_OFFICE_URL,
  },
  // Shown as its own entry: the app displays one address per office.
  offices: [{ type: 'mailing', name: 'Mailing address', address: 'Office of the Premier, Chancery Place, PO Box 6000, Fredericton, NB E3B 5H1' }],
};

/** Transparency sections removed: the scraped "recent activity" rows are site navigation links, not activity. */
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
  // Already-correct values the plan relies on and never changes.
  const expect = { leader_name: 'Susan Holt', leader_since: '2024-11-02' };
  for (const [field, v] of Object.entries(expect)) if (j[field] !== v) problems.push(`${key(JUR)}: ${field} is ${JSON.stringify(j[field])}, expected ${JSON.stringify(v)}`);
  if (!['Brenda L. Murphy', 'Louise Imbeault'].includes(j.deputy_leader_name)) problems.push(`${key(JUR)}: deputy_leader_name is ${JSON.stringify(j.deputy_leader_name)}`);
  if (!j.legislature_seats || j.legislature_seats.total !== 49) problems.push(`${key(JUR)}: legislature_seats.total is not 49`);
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
  log(`[correct-ca-nb-government] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log(`Dry run only. To apply exactly these changes: --write --expect-plan-sha256=${sha}`); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-nb-government-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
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
