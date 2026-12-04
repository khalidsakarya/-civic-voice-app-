/**
 * GUARDED WRITER for the official MP roster. NOT RUN WITHOUT EXPLICIT APPROVAL.
 *
 *   node engine/canada-mp-roster-write.cjs --plan=<mp-roster-proposed-docs.json>                                 # dry run (default)
 *   node engine/canada-mp-roster-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>                   # apply the reviewed plan
 *
 * Can only CREATE `members/ca-mp-<PersonId>` documents and MERGE into such documents that are already official roster records.
 * It never deletes, never touches another collection or id (the 60 legacy member documents, votes and counters are not read
 * or written), aborts the whole run before any write if a target id holds a non-official document, refuses an edited plan
 * or a different hash, re-downloads the official roster and refuses to apply if it changed since the plan was made, and runs
 * the project guard (civic-voice-5ea94) before the first read. Dry run is the default.
 */

'use strict';

const fs = require('fs');
const R = require('./lib/mp-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { fetchRosterXml } = require('./canada-mp-roster-ingest.cjs');

const COLLECTION = 'members';
const OFFICIAL_FIELDS = ['name', 'riding', 'province', 'party', 'startDate', 'honorific'];

function loadPlan(file) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || !Array.isArray(plan.docs) || !plan.docs.length) throw new Error('The plan contains no documents.');
  if (plan.rejectedCount) throw new Error(`The plan was produced with ${plan.rejectedCount} rejected member(s); re-run the ingestion first.`);
  const ids = new Set();
  const voteIds = new Set();
  for (const doc of plan.docs) {
    const { errors } = R.validateMemberDoc(doc);
    if (errors.length) throw new Error(`Plan document ${doc && doc.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(doc.id)) throw new Error(`Plan contains duplicate id ${doc.id}`);
    if (voteIds.has(doc.voteId)) throw new Error(`Plan contains duplicate voteId ${doc.voteId}`);
    ids.add(doc.id); voteIds.add(doc.voteId);
  }
  if (plan.docs.length < R.MIN_MEMBERS || plan.docs.length > R.TOTAL_SEATS) throw new Error(`The plan has ${plan.docs.length} members; expected ${R.MIN_MEMBERS}..${R.TOTAL_SEATS}.`);
  const hash = R.planHash(plan.docs);
  if (plan.planSha256 !== hash) throw new Error('The plan file has been modified: its recorded hash does not match its contents.');
  return { plan, hash };
}

/** The official roster must still say exactly what the plan says (same people, ridings, parties, names, start dates). */
function assertRosterUnchanged(plan, xml) {
  const fresh = new Map(R.parseRosterXml(xml).map((r) => {
    const d = R.normalizeMember(r, { retrievedAt: 'x', legacy: null });
    return [d.id, d];
  }));
  const problems = [];
  if (fresh.size !== plan.docs.length) problems.push(`roster now has ${fresh.size} members, plan has ${plan.docs.length}`);
  for (const d of plan.docs) {
    const f = fresh.get(d.id);
    if (!f) { problems.push(`${d.id} is no longer on the roster`); continue; }
    const diff = OFFICIAL_FIELDS.filter((k) => f[k] !== d[k]);
    if (diff.length) problems.push(`${d.id} changed: ${diff.join(', ')}`);
  }
  if (problems.length) throw new Error(`The official roster changed since the plan was made (${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; ...' : ''}). Re-run the ingestion and review again. Nothing was written.`);
}

async function applyPlan({ db, plan, hash, apply, approvedHash, fetchImpl = fetch, log = console.log }) {
  const decisions = [];
  for (const doc of plan.docs) {
    const ref = db.collection(COLLECTION).doc(doc.id);
    const snap = await ref.get();
    if (!snap.exists) { decisions.push({ doc, ref, action: 'create' }); continue; }
    const existing = snap.data();
    if (existing.officialSource !== R.OFFICIAL_SOURCE) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} exists and is not an official roster record. Nothing was written.`);
    if (existing.voteId && existing.voteId !== doc.voteId) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} already has voteId ${existing.voteId}; voteIds never change. Nothing was written.`);
    const changed = R.changedFields(existing, doc);
    decisions.push({ doc, ref, action: changed.length ? 'update' : 'skip', changed });
  }
  const counts = { create: 0, update: 0, skip: 0 };
  decisions.forEach((d) => { counts[d.action] += 1; });
  log(`plan ${hash}: create ${counts.create}, update ${counts.update}, unchanged ${counts.skip}`);
  if (!apply) { log('Dry run: nothing was written.'); return { ...counts, written: 0 }; }
  if (approvedHash !== hash) throw new Error('Refusing to apply: --approved-plan-sha256 does not equal the plan hash. Nothing was written.');
  assertRosterUnchanged(plan, await fetchRosterXml(fetchImpl));
  let written = 0;
  for (const d of decisions) {
    if (d.action === 'create') { await d.ref.create(d.doc); written += 1; }
    else if (d.action === 'update') { await d.ref.set(d.doc, { merge: true }); written += 1; }
  }
  log(`Applied: ${written} document(s) written. No document was deleted.`);
  return { ...counts, written };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--apply'], values: ['--plan', '--approved-plan-sha256'] });
  if (!('--plan' in values)) throw new Error('--plan=<mp-roster-proposed-docs.json> is required. Nothing was run.');
  if (flags.has('--apply') && !('--approved-plan-sha256' in values)) throw new Error('--apply requires --approved-plan-sha256=<hash>. Nothing was run.');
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

if (require.main === module) main().catch((err) => { console.error(`[mp-roster-write] ${err.message}`); process.exit(1); });

module.exports = { COLLECTION, loadPlan, applyPlan, assertRosterUnchanged, parseArgs };
