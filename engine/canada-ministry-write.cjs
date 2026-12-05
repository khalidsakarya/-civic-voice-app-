/**
 * GUARDED WRITER for the official federal ministry. NOT RUN WITHOUT EXPLICIT APPROVAL OF THE PLAN HASH.
 *
 *   node engine/canada-ministry-write.cjs --plan=<ministry-proposed-docs.json>                              # dry run (default)
 *   node engine/canada-ministry-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>                # apply the reviewed plan
 *
 * Can only CREATE `ministers/ca-min-<PersonId>` documents, MERGE into such documents that are already official ministry
 * records, and set `status: 'former'` on official ministry records no longer in the ministry. It never deletes and never
 * touches another collection (department_heads, members, votes and counters are not read or written here), aborts the whole
 * run before any write if a target id holds a non-official document or a different personId, refuses an edited plan or a
 * different hash, re-downloads the three official sources and refuses to apply if they changed since the plan was made, and
 * runs the project guard (civic-voice-5ea94) before the first read. Dry run is the default.
 */

'use strict';

const fs = require('fs');
const M = require('./lib/ministry-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { fetchSources, buildProposal } = require('./canada-ministry-ingest.cjs');

const COLLECTION = M.COLLECTION;
/** Source fields that must still match at apply time (everything except retrieval timestamps). */
const SOURCE_FIELDS = ['personId', 'name', 'firstName', 'lastName', 'pmListedName', 'honorific', 'province', 'role', 'inCabinet', 'title', 'titleHoc', 'precedence', 'hocOrder', 'titleStart'];

function loadPlan(file) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || !Array.isArray(plan.docs) || !plan.docs.length) throw new Error('The plan contains no documents.');
  if (!Array.isArray(plan.departures)) throw new Error('The plan has no departures list.');
  if (plan.rejectedCount) throw new Error(`The plan was produced with ${plan.rejectedCount} rejected minister(s); re-run the ingestion first.`);
  if (plan.conflictCount) throw new Error(`The plan was produced with ${plan.conflictCount} conflict(s); resolve them first.`);
  const ids = new Set();
  const today = new Date().toISOString().slice(0, 10);
  for (const doc of plan.docs) {
    const { errors } = M.validateMinisterDoc(doc, { today });
    if (errors.length) throw new Error(`Plan document ${doc && doc.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(doc.id)) throw new Error(`Plan contains duplicate id ${doc.id}`);
    ids.add(doc.id);
  }
  const setErrors = M.validateMinistrySet(plan.docs);
  if (setErrors.length) throw new Error(`The plan is not a complete ministry: ${setErrors.join('; ')}`);
  for (const dep of plan.departures) {
    const errors = M.validateDeparture(dep);
    if (errors.length) throw new Error(`Plan departure ${dep && dep.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(dep.id)) throw new Error(`Plan lists ${dep.id} both as current and as departed`);
    ids.add(dep.id);
  }
  const hash = M.planHash(plan.docs, plan.departures);
  if (plan.planSha256 !== hash) throw new Error('The plan file has been modified: its recorded hash does not match its contents.');
  return { plan, hash };
}

/** The official sources must still say exactly what the plan says (same people, titles, roles and order). */
function assertSourcesUnchanged(plan, sources) {
  let fresh;
  try {
    fresh = buildProposal({ ...sources, retrievedAt: 'x', today: '9999-12-31' });
  } catch (err) {
    throw new Error(`The official ministry sources no longer validate (${err.message}). Nothing was written.`);
  }
  const byId = new Map(fresh.docs.map((d) => [d.id, d]));
  const problems = [];
  if (fresh.rejected.length) problems.push(`${fresh.rejected.length} person(s) are now rejected`);
  if (fresh.docs.length !== plan.docs.length) problems.push(`the ministry now has ${fresh.docs.length} people, the plan has ${plan.docs.length}`);
  for (const d of plan.docs) {
    const f = byId.get(d.id);
    if (!f) { problems.push(`${d.id} (${d.name}) is no longer in the ministry`); continue; }
    const diff = SOURCE_FIELDS.filter((k) => JSON.stringify(f[k]) !== JSON.stringify(d[k]));
    if (diff.length) problems.push(`${d.id} changed: ${diff.join(', ')}`);
  }
  for (const dep of plan.departures) if (byId.has(dep.id)) problems.push(`${dep.id} is in the ministry again`);
  if (problems.length) throw new Error(`The official ministry changed since the plan was made (${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; ...' : ''}). Re-run the ingestion and review again. Nothing was written.`);
}

async function applyPlan({ db, plan, hash, apply, approvedHash, fetchImpl = fetch, now = () => new Date(), log = console.log }) {
  const decisions = [];
  for (const doc of plan.docs) {
    const ref = db.collection(COLLECTION).doc(doc.id);
    const snap = await ref.get();
    if (!snap.exists) { decisions.push({ ref, action: 'create', data: doc }); continue; }
    const existing = snap.data();
    if (existing.officialSource !== M.OFFICIAL_SOURCE) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} exists and is not an official ministry record. Nothing was written.`);
    if (existing.personId !== doc.personId) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} holds personId ${existing.personId}. Nothing was written.`);
    const changed = M.changedFields(existing, doc);
    decisions.push({ ref, action: changed.length ? 'update' : 'skip', data: doc, changed });
  }
  for (const dep of plan.departures) {
    const ref = db.collection(COLLECTION).doc(dep.id);
    const snap = await ref.get();
    if (!snap.exists) throw new Error(`Refusing to run: departed minister ${COLLECTION}/${dep.id} does not exist. Nothing was written.`);
    const existing = snap.data();
    if (existing.officialSource !== M.OFFICIAL_SOURCE || existing.personId !== dep.personId) throw new Error(`Refusing to run: ${COLLECTION}/${dep.id} is not the official ministry record of personId ${dep.personId}. Nothing was written.`);
    decisions.push({ ref, action: existing.status === 'former' ? 'skip' : 'depart', data: { status: 'former', last_updated: now().toISOString() } });
  }
  const counts = { create: 0, update: 0, depart: 0, skip: 0 };
  decisions.forEach((d) => { counts[d.action] += 1; });
  log(`plan ${hash}: create ${counts.create}, update ${counts.update}, departures ${counts.depart}, unchanged ${counts.skip}`);
  if (!apply) { log('Dry run: nothing was written.'); return { ...counts, written: 0 }; }
  if (approvedHash !== hash) throw new Error('Refusing to apply: --approved-plan-sha256 does not equal the plan hash. Nothing was written.');
  assertSourcesUnchanged(plan, await fetchSources(fetchImpl));
  let written = 0;
  for (const d of decisions) {
    if (d.action === 'create') { await d.ref.create(d.data); written += 1; }
    else if (d.action === 'update' || d.action === 'depart') { await d.ref.set(d.data, { merge: true }); written += 1; }
  }
  log(`Applied: ${written} document(s) written. No document was deleted.`);
  return { ...counts, written };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--apply'], values: ['--plan', '--approved-plan-sha256'] });
  if (!('--plan' in values)) throw new Error('--plan=<ministry-proposed-docs.json> is required. Nothing was run.');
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

if (require.main === module) main().catch((err) => { console.error(`[ministry-write] ${err.message}`); process.exit(1); });

module.exports = { COLLECTION, SOURCE_FIELDS, loadPlan, applyPlan, assertSourcesUnchanged, parseArgs };
