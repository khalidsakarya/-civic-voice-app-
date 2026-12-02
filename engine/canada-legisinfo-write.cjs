/**
 * GUARDED WRITER for the LEGISinfo bill documents. NOT RUN WITHOUT EXPLICIT APPROVAL.
 *
 *   node engine/canada-legisinfo-write.cjs --plan=<legisinfo-proposed-docs.json>                       # dry run (default): reads only
 *   node engine/canada-legisinfo-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>         # applies exactly the reviewed plan
 *
 * What it can do:  CREATE `bills/legisinfo-<parliament>-<session>-<c|s>-<n>` documents, and UPDATE such documents that are
 *                  already LEGISinfo records and whose official data changed.
 * What it can NOT do (enforced in code, tested):
 *   - delete anything, or write to any other collection;
 *   - touch any other document id (seeded `ca-bill-*`, legacy numeric ids, US/UK/AU bills, vote_counts, citizen_votes...);
 *   - overwrite a document that exists but is not a LEGISinfo record (the whole run aborts before any write);
 *   - apply a plan that was edited after review (the plan hash must match what the reviewer approved);
 *   - run against any Firebase project other than civic-voice-5ea94 (project guard, before the first read).
 * Existing bills and citizen votes are preserved: nothing here reads or writes them.
 */

'use strict';

const fs = require('fs');
const L = require('./lib/legisinfo.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const COLLECTION = 'bills';

/** Loads and verifies a plan file. Throws on any inconsistency. */
function loadPlan(file, { session } = {}) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || !Array.isArray(plan.docs) || !plan.docs.length) throw new Error('The plan contains no documents.');
  if (plan.rejectedCount) throw new Error(`The plan was produced with ${plan.rejectedCount} rejected bill(s); fix the source data and re-run the ingestion first.`);
  const ids = new Set();
  for (const doc of plan.docs) {
    const { errors } = L.validateBillDoc(doc, { session: session || plan.session });
    if (errors.length) throw new Error(`Plan document ${doc && doc.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(doc.id)) throw new Error(`Plan contains duplicate id ${doc.id}`);
    ids.add(doc.id);
  }
  const hash = L.planHash(plan.docs);
  if (plan.planSha256 !== hash) throw new Error('The plan file has been modified: its recorded hash does not match its contents.');
  return { plan, hash };
}

/**
 * @param {{ doc: (collection:string, id:string)=>any }} db  Admin Firestore-like (injectable for tests)
 * Pre-flights EVERY target (reads only), then writes. Returns counts.
 */
async function applyPlan({ db, plan, hash, apply, approvedHash, log = console.log }) {
  const decisions = [];
  for (const doc of plan.docs) {
    const ref = db.collection(COLLECTION).doc(doc.id);
    const snap = await ref.get();
    if (!snap.exists) { decisions.push({ doc, ref, action: 'create' }); continue; }
    const existing = snap.data();
    if (existing.officialSource !== L.OFFICIAL_SOURCE) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} already exists and is not a LEGISinfo record. Nothing was written.`);
    const changed = L.changedFields(existing, doc);
    decisions.push({ doc, ref, action: changed.length ? 'update' : 'skip', changed });
  }
  const counts = { create: 0, update: 0, skip: 0 };
  decisions.forEach((d) => { counts[d.action] += 1; });
  log(`plan ${hash}: create ${counts.create}, update ${counts.update}, unchanged ${counts.skip}`);
  if (!apply) { log('Dry run: nothing was written. Add --apply --approved-plan-sha256=<hash> to apply after review.'); return { ...counts, written: 0 }; }
  if (approvedHash !== hash) throw new Error('Refusing to apply: --approved-plan-sha256 does not equal the plan hash. Nothing was written.');

  let written = 0;
  for (const d of decisions) {
    if (d.action === 'create') { await d.ref.create(d.doc); written += 1; }          // create() fails if the id appeared meanwhile
    else if (d.action === 'update') { await d.ref.set(d.doc, { merge: true }); written += 1; }
  }
  log(`Applied: ${written} document(s) written. No document was deleted.`);
  return { ...counts, written };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--apply'], values: ['--plan', '--approved-plan-sha256'] });
  if (!('--plan' in values)) throw new Error('--plan=<legisinfo-proposed-docs.json> is required. Nothing was run.');
  if (flags.has('--apply') && !('--approved-plan-sha256' in values)) throw new Error('--apply requires --approved-plan-sha256=<hash from the reviewed run summary>. Nothing was run.');
  if (!flags.has('--apply') && '--approved-plan-sha256' in values) throw new Error('--approved-plan-sha256 is only meaningful with --apply. Nothing was run.');
  return { planFile: values['--plan'], apply: flags.has('--apply'), approvedHash: values['--approved-plan-sha256'] || null };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { plan, hash } = loadPlan(args.planFile);
  const { tryGetFirestore, describeCredentialSource } = require('./firebase-admin-init.cjs');
  const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
  const db = tryGetFirestore();
  if (!db) throw new Error(`Firebase credentials not found (${describeCredentialSource()})`);
  console.log(`Firebase project verified: ${await verifyFirestoreProject()}`);
  await applyPlan({ db, plan, hash, apply: args.apply, approvedHash: args.approvedHash });
}

if (require.main === module) {
  main().catch((err) => { console.error(`[legisinfo-write] ${err.message}`); process.exit(1); });
}

module.exports = { COLLECTION, loadPlan, applyPlan, parseArgs };
