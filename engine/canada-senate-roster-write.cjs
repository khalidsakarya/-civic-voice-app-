/**
 * GUARDED WRITER for the official Senate of Canada roster. NOT RUN WITHOUT EXPLICIT APPROVAL OF THE PLAN HASH.
 *
 *   node engine/canada-senate-roster-write.cjs --plan=<senate-roster-proposed-docs.json>                         # dry run (default)
 *   node engine/canada-senate-roster-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>               # apply the reviewed plan
 *
 * Can only CREATE `members/ca-sen-<senatorId>` documents, MERGE into such documents that are already official Senate
 * records, and set `status: 'former'` on official Senate records no longer on the list. It never deletes, never touches
 * another collection or id (legacy member documents, MPs, votes and counters are not read or written), aborts the whole
 * run before any write if a target id holds a non-official document or a different voteId/senatorId, refuses an edited
 * plan or a different hash, re-downloads the official list and refuses to apply if it changed since the plan was made,
 * and runs the project guard (civic-voice-5ea94) before the first read. Dry run is the default.
 */

'use strict';

const fs = require('fs');
const S = require('./lib/senate-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { fetchRosterHtml } = require('./canada-senate-roster-ingest.cjs');

const COLLECTION = 'members';
/** Official list fields that must still match at apply time (the senatorId comes from the senator page, keyed by slug). */
const LIST_FIELDS = ['slug', 'name', 'sortName', 'postNominal', 'province', 'provinceCode', 'affiliation', 'nominationDate', 'retirementDate', 'advisedBy'];

function loadPlan(file) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || !Array.isArray(plan.docs) || !plan.docs.length) throw new Error('The plan contains no documents.');
  if (!Array.isArray(plan.departures)) throw new Error('The plan has no departures list.');
  if (plan.rejectedCount) throw new Error(`The plan was produced with ${plan.rejectedCount} rejected senator(s); re-run the ingestion first.`);
  if (plan.conflictCount) throw new Error(`The plan was produced with ${plan.conflictCount} id conflict(s); resolve them first.`);
  const ids = new Set();
  const voteIds = new Set();
  const today = new Date().toISOString().slice(0, 10);
  for (const doc of plan.docs) {
    const { errors } = S.validateSenatorDoc(doc, { today });
    if (errors.length) throw new Error(`Plan document ${doc && doc.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(doc.id)) throw new Error(`Plan contains duplicate id ${doc.id}`);
    if (voteIds.has(doc.voteId)) throw new Error(`Plan contains duplicate voteId ${doc.voteId}`);
    ids.add(doc.id); voteIds.add(doc.voteId);
  }
  for (const dep of plan.departures) {
    const errors = S.validateDeparture(dep);
    if (errors.length) throw new Error(`Plan departure ${dep && dep.id} is invalid: ${errors.join('; ')}`);
    if (ids.has(dep.id)) throw new Error(`Plan lists ${dep.id} both as sitting and as departed`);
    ids.add(dep.id);
  }
  if (plan.docs.length < S.MIN_SENATORS || plan.docs.length > S.TOTAL_SEATS) throw new Error(`The plan has ${plan.docs.length} senators; expected ${S.MIN_SENATORS}..${S.TOTAL_SEATS}.`);
  const hash = S.planHash(plan.docs, plan.departures);
  if (plan.planSha256 !== hash) throw new Error('The plan file has been modified: its recorded hash does not match its contents.');
  return { plan, hash };
}

/** The official list must still say exactly what the plan says (same senators, names, groups, provinces, dates). */
function assertRosterUnchanged(plan, html) {
  const { rows, groups } = S.parseRosterHtml(html);
  const fresh = new Map(rows.map((r) => {
    const { doc } = S.normalizeSenator(r, { senatorId: 1, groups, retrievedAt: 'x' });
    return [r.slug, doc];
  }));
  const problems = [];
  if (fresh.size !== plan.docs.length) problems.push(`the list now has ${fresh.size} senators, the plan has ${plan.docs.length}`);
  for (const d of plan.docs) {
    if (!fresh.has(d.slug)) { problems.push(`${d.slug} is no longer on the list`); continue; }
    const f = fresh.get(d.slug);
    if (!f) { problems.push(`${d.slug} no longer passes validation`); continue; }
    const diff = LIST_FIELDS.filter((k) => f[k] !== d[k]);
    if (diff.length) problems.push(`${d.slug} changed: ${diff.join(', ')}`);
  }
  for (const dep of plan.departures) if (fresh.has(dep.slug)) problems.push(`${dep.slug} is on the list again`);
  if (problems.length) throw new Error(`The official Senate list changed since the plan was made (${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; ...' : ''}). Re-run the ingestion and review again. Nothing was written.`);
}

async function applyPlan({ db, plan, hash, apply, approvedHash, fetchImpl = fetch, now = () => new Date(), log = console.log }) {
  const decisions = [];
  for (const doc of plan.docs) {
    const ref = db.collection(COLLECTION).doc(doc.id);
    const snap = await ref.get();
    if (!snap.exists) { decisions.push({ ref, action: 'create', data: doc }); continue; }
    const existing = snap.data();
    if (existing.officialSource !== S.OFFICIAL_SOURCE) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} exists and is not an official Senate record. Nothing was written.`);
    if (existing.voteId && existing.voteId !== doc.voteId) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} already has voteId ${existing.voteId}; voteIds never change. Nothing was written.`);
    if (existing.senatorId != null && existing.senatorId !== doc.senatorId) throw new Error(`Refusing to run: ${COLLECTION}/${doc.id} holds senatorId ${existing.senatorId}. Nothing was written.`);
    const changed = S.changedFields(existing, doc);
    decisions.push({ ref, action: changed.length ? 'update' : 'skip', data: doc, changed });
  }
  for (const dep of plan.departures) {
    const ref = db.collection(COLLECTION).doc(dep.id);
    const snap = await ref.get();
    if (!snap.exists) throw new Error(`Refusing to run: departed senator ${COLLECTION}/${dep.id} does not exist. Nothing was written.`);
    const existing = snap.data();
    if (existing.officialSource !== S.OFFICIAL_SOURCE || existing.senatorId !== dep.senatorId) throw new Error(`Refusing to run: ${COLLECTION}/${dep.id} is not the official Senate record of senatorId ${dep.senatorId}. Nothing was written.`);
    decisions.push({ ref, action: existing.status === 'former' ? 'skip' : 'depart', data: { status: 'former', last_updated: now().toISOString() } });
  }
  const counts = { create: 0, update: 0, depart: 0, skip: 0 };
  decisions.forEach((d) => { counts[d.action] += 1; });
  log(`plan ${hash}: create ${counts.create}, update ${counts.update}, departures ${counts.depart}, unchanged ${counts.skip}`);
  if (!apply) { log('Dry run: nothing was written.'); return { ...counts, written: 0 }; }
  if (approvedHash !== hash) throw new Error('Refusing to apply: --approved-plan-sha256 does not equal the plan hash. Nothing was written.');
  assertRosterUnchanged(plan, await fetchRosterHtml(fetchImpl));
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
  if (!('--plan' in values)) throw new Error('--plan=<senate-roster-proposed-docs.json> is required. Nothing was run.');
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

if (require.main === module) main().catch((err) => { console.error(`[senate-roster-write] ${err.message}`); process.exit(1); });

module.exports = { COLLECTION, LIST_FIELDS, loadPlan, applyPlan, assertRosterUnchanged, parseArgs };
