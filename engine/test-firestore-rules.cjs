/**
 * Firestore security-rules tests (Firebase Emulator). Runs the app's real access patterns against BOTH
 *   - the baseline rules (docs/firestore-rules-proposal/firestore.rules.baseline-deployed: the ruleset that was live), and
 *   - the proposal (docs/firestore-rules-proposal/firestore.rules.proposed),
 * and proves: (1) every legitimate civic-voting / read flow behaves identically under both, (2) the only differences are
 * the intended restrictions on the seeded Canadian bills and their voting identifiers.
 *
 *   npm run test:rules        (starts the Firestore emulator; needs Java 21+; nothing touches production)
 *
 * It only ever talks to the local emulator (project id demo-civic-rules). It refuses to run without one.
 */
'use strict';

const fs = require('fs');
const path = require('path');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST is not set: run this through the emulator with `npm run test:rules`. Nothing was run.');
  process.exit(1);
}

const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const {
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, limit, increment, serverTimestamp,
} = require('firebase/firestore');

const ROOT = path.resolve(__dirname, '..');
// The baseline is the frozen copy of the ruleset that was live when the proposal was prepared (not firestore.rules, which
// becomes the proposal once it is promoted), so these tests stay meaningful before and after promotion.
const CURRENT = fs.readFileSync(path.join(ROOT, 'docs', 'firestore-rules-proposal', 'firestore.rules.baseline-deployed'), 'utf8');
// CV_RULES_PROPOSED_PATH exists only so the tests can be mutation-checked against deliberately broken rule files.
const PROPOSED = fs.readFileSync(process.env.CV_RULES_PROPOSED_PATH || path.join(ROOT, 'docs', 'firestore-rules-proposal', 'firestore.rules.proposed'), 'utf8');

const SEEDED_VOTE_IDS = ['c2', 'c3', 'c5', 'c7', 'c9', 'c11', 'c13', 'c15', 'c18', 'c21'].map((n) => `ca-bill:cabill${n}2025`);
const SEEDED_DOC_IDS = ['c2', 'c3', 'c5', 'c7', 'c9', 'c11', 'c13', 'c15', 'c18', 'c21'].map((n) => `ca-bill-${n}-2025`);

let passed = 0;
let failed = 0;
function record(ok, name, err) {
  if (ok) { passed += 1; console.log(`  ok - ${name}`); } else { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err && err.message).split('\n')[0]}`); }
}

async function envFor(rules, label) {
  const testEnv = await initializeTestEnvironment({ projectId: 'demo-civic-rules', firestore: { rules } });
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const id of SEEDED_DOC_IDS) await setDoc(doc(db, 'bills', id), { country: 'CA', jurisdiction: 'CA', sourceId: id, title: 'seeded', predictedOutcome: 'x' });
    await setDoc(doc(db, 'bills', '13543613'), { jurisdiction: 'CA', sourceId: 'canada_openparliament_bills_13543613', analysis: 'x' });
    await setDoc(doc(db, 'bills', 'legisinfo-45-1-c-2'), { country: 'CA', jurisdiction: 'CA', officialSource: 'legisinfo', billNumber: 'C-2' });
    await setDoc(doc(db, 'bills', 'legisinfo-45-1-s-1'), { country: 'CA', jurisdiction: 'CA', officialSource: 'legisinfo', billNumber: 'S-1' });
    await setDoc(doc(db, 'bills', 'us-1'), { jurisdiction: 'US', title: 'us' });
    await setDoc(doc(db, 'bills', 'uk-1'), { jurisdiction: 'UK', title: 'uk' });
    await setDoc(doc(db, 'bills', 'au-1'), { jurisdiction: 'AU', title: 'au' });
    await setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: 3 });
    await setDoc(doc(db, 'vote_counts', SEEDED_VOTE_IDS[0]), { support: 1 }); // a pre-existing seeded counter (preserved)
    await setDoc(doc(db, 'subnational_bills', 'CA-ON', 'bills', 'b1'), { title: 'prov' });
    await setDoc(doc(db, 'elections', 'e1'), { jurisdiction: 'US' });
    await setDoc(doc(db, 'members', 'm1'), { name: 'x' });
  });
  return { testEnv, db: testEnv.unauthenticatedContext().firestore(), label };
}

const sizeOf = async (db, q) => (await getDocs(q)).size;

/** Cases: [name, fn(db) -> promise, expectation under current rules, expectation under proposal]. 'ok' | 'deny'. */
const vote = (id) => ({ politicianId: id, voteType: 'support', userRegion: 'Ontario', country: 'CA', timestamp: serverTimestamp() });
const cases = [
  // ── bills reads: the app's real queries ─────────────────────────────────────────────────────────────
  ['bills: US list (jurisdiction == US), as used for signed-laws and president views', (db) => getDocs(query(collection(db, 'bills'), where('jurisdiction', '==', 'US'))), 'ok', 'ok'],
  ['bills: UK list (jurisdiction == UK)', (db) => getDocs(query(collection(db, 'bills'), where('jurisdiction', '==', 'UK'))), 'ok', 'ok'],
  ['bills: AU list (jurisdiction == AU)', (db) => getDocs(query(collection(db, 'bills'), where('jurisdiction', '==', 'AU'))), 'ok', 'ok'],
  ['bills: NEW Canadian query (country == CA and officialSource == legisinfo, limit 500)', (db) => getDocs(query(collection(db, 'bills'), where('country', '==', 'CA'), where('officialSource', '==', 'legisinfo'), limit(500))), 'ok', 'ok'],
  ['bills: OLD Canadian query (country == CA, limit 30) is refused by the proposal', (db) => getDocs(query(collection(db, 'bills'), where('country', '==', 'CA'), limit(30))), 'ok', 'deny'],
  ['bills: any query for jurisdiction == CA is refused by the proposal', (db) => getDocs(query(collection(db, 'bills'), where('jurisdiction', '==', 'CA'))), 'ok', 'deny'],
  ['bills: an unfiltered list is refused by the proposal (only the dev debug panel did this)', (db) => getDocs(collection(db, 'bills')), 'ok', 'deny'],
  ['bills: get an official LEGISinfo bill', (db) => getDoc(doc(db, 'bills', 'legisinfo-45-1-c-2')), 'ok', 'ok'],
  ['bills: get a US bill', (db) => getDoc(doc(db, 'bills', 'us-1')), 'ok', 'ok'],
  ...SEEDED_DOC_IDS.map((id) => [`bills: get seeded ${id} is refused by the proposal`, (db) => getDoc(doc(db, 'bills', id)), 'ok', 'deny']),
  ['bills: get a legacy generated Canadian record is refused by the proposal', (db) => getDoc(doc(db, 'bills', '13543613')), 'ok', 'deny'],
  ['bills: clients can never write (create)', (db) => setDoc(doc(db, 'bills', 'legisinfo-45-1-c-99'), { officialSource: 'legisinfo', jurisdiction: 'CA' }), 'deny', 'deny'],
  ['bills: clients can never write (update an official bill)', (db) => updateDoc(doc(db, 'bills', 'legisinfo-45-1-c-2'), { title: 'x' }), 'deny', 'deny'],
  ['bills: clients can never write (delete a seeded bill)', (db) => deleteDoc(doc(db, 'bills', 'ca-bill-c2-2025')), 'deny', 'deny'],

  // ── vote_counts: legitimate civic voting flows ─────────────────────────────────────────────────────
  ['vote_counts: list the whole collection (the app does this at start-up)', (db) => getDocs(collection(db, 'vote_counts')), 'ok', 'ok'],
  ['vote_counts: read a seeded counter (kept readable on purpose)', (db) => getDoc(doc(db, 'vote_counts', SEEDED_VOTE_IDS[0])), 'ok', 'ok'],
  ['vote_counts: MP vote increment (create/merge)', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:new_mp_name'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: MP vote switch on an existing counter', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: increment(-1), oppose: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: US bill vote', (db) => setDoc(doc(db, 'vote_counts', 'us-bill:hr1'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: vote on an OFFICIAL Canadian bill (ca-bill:legisinfo...)', (db) => setDoc(doc(db, 'vote_counts', 'ca-bill:legisinfo451c2'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: vote on an OFFICIAL Senate bill', (db) => setDoc(doc(db, 'vote_counts', 'ca-bill:legisinfo451s1'), { concerned: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: vote on a province/department/other identifier', (db) => setDoc(doc(db, 'vote_counts', 'ca-province:ontario'), { oppose: increment(1) }, { merge: true }), 'ok', 'ok'],
  ...SEEDED_VOTE_IDS.map((id) => [`vote_counts: write to seeded identifier ${id} is refused by the proposal`, (db) => setDoc(doc(db, 'vote_counts', id), { support: increment(1) }, { merge: true }), 'ok', 'deny']),
  ['vote_counts: update of the PRE-EXISTING seeded counter is refused by the proposal', (db) => updateDoc(doc(db, 'vote_counts', SEEDED_VOTE_IDS[0]), { support: increment(1) }), 'ok', 'deny'],
  ['vote_counts: delete is never allowed', (db) => deleteDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif')), 'deny', 'deny'],

  // ── citizen_votes ─────────────────────────────────────────────────────────────────────────────────
  ['citizen_votes: MP vote record', (db) => addDoc(collection(db, 'citizen_votes'), vote('ca-mp:ziad_aboultaif')), 'ok', 'ok'],
  ['citizen_votes: vote record for an OFFICIAL Canadian bill', (db) => addDoc(collection(db, 'citizen_votes'), vote('ca-bill:legisinfo451c2')), 'ok', 'ok'],
  ['citizen_votes: US bill vote record', (db) => addDoc(collection(db, 'citizen_votes'), { ...vote('us-bill:hr1'), country: 'US' }), 'ok', 'ok'],
  ...SEEDED_VOTE_IDS.map((id) => [`citizen_votes: new record for seeded identifier ${id} is refused by the proposal`, (db) => addDoc(collection(db, 'citizen_votes'), vote(id)), 'ok', 'deny']),
  ['citizen_votes: extra field is refused', (db) => addDoc(collection(db, 'citizen_votes'), { ...vote('ca-mp:x'), email: 'a@b.c' }), 'deny', 'deny'],
  ['citizen_votes: missing country is refused', (db) => addDoc(collection(db, 'citizen_votes'), { politicianId: 'ca-mp:x', voteType: 'support', userRegion: 'ON', timestamp: serverTimestamp() }), 'deny', 'deny'],
  ['citizen_votes: cannot be read', (db) => getDocs(collection(db, 'citizen_votes')), 'deny', 'deny'],
  ['citizen_votes: cannot be updated or deleted', async (db) => { await assertFails(updateDoc(doc(db, 'citizen_votes', 'x'), { voteType: 'oppose' })); return deleteDoc(doc(db, 'citizen_votes', 'x')); }, 'deny', 'deny'],

  // ── other flows that must not change ───────────────────────────────────────────────────────────────
  ['news_votes: create', (db) => addDoc(collection(db, 'news_votes'), { newsId: 'n', voteType: 'support', userRegion: 'ON', country: 'CA', timestamp: serverTimestamp() }), 'ok', 'ok'],
  ['news_vote_counts: merge', (db) => setDoc(doc(db, 'news_vote_counts', 'n'), { newsId: 'n', country: 'CA', support: increment(1), updated: serverTimestamp() }, { merge: true }), 'ok', 'ok'],
  ['department_votes: merge', (db) => setDoc(doc(db, 'department_votes', 'd'), { jurisdiction: 'CA', department_name: 'x', support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['surveys: increment', (db) => setDoc(doc(db, 'surveys', 's'), { yes: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['user_events: create', (db) => addDoc(collection(db, 'user_events'), { event_type: 'vote_bill', country: 'CA', region: null, item_id: 'x', timestamp: 'now' }), 'ok', 'ok'],
  ['fcm_tokens: create', (db) => setDoc(doc(db, 'fcm_tokens', 'tok'), { token: 'tok', ts: serverTimestamp(), 'canada-news': true }), 'ok', 'ok'],
  ['subnational_bills: read', (db) => getDocs(collection(db, 'subnational_bills', 'CA-ON', 'bills')), 'ok', 'ok'],
  ['elections: read (US filter)', (db) => getDocs(query(collection(db, 'elections'), where('jurisdiction', '==', 'US'))), 'ok', 'ok'],
  ['members: read', (db) => getDocs(collection(db, 'members')), 'ok', 'ok'],
  ['summary_stats: no client access', (db) => getDocs(collection(db, 'summary_stats')), 'deny', 'deny'],
];

async function runSuite(rules, label, column) {
  console.log(`\n== ${label}`);
  const { testEnv, db } = await envFor(rules, label);
  try {
    for (const c of cases) {
      const [name, fn] = c;
      const expectation = c[column];
      if (!expectation) continue;
      try {
        if (expectation === 'ok') await assertSucceeds(fn(db)); else await assertFails(fn(db));
        record(true, name);
      } catch (err) { record(false, `${name} (expected ${expectation})`, err); }
    }
    return { testEnv, db };
  } finally { /* cleaned below */ }
}

async function main() {
  const a = await runSuite(CURRENT, 'CURRENT rules (baseline: what is deployed today)', 2);
  await a.testEnv.cleanup();
  const b = await runSuite(PROPOSED, 'PROPOSED rules', 3);

  // Result-shape checks (what a successful query actually returns) under the proposal.
  console.log('\n== result shape under the proposal');
  const shape = async (name, fn) => { try { await fn(); record(true, name); } catch (err) { record(false, name, err); } };
  await shape('Canadian query returns exactly the official bills (2), never a seeded or legacy record', async () => {
    const n = await sizeOf(b.db, query(collection(b.db, 'bills'), where('country', '==', 'CA'), where('officialSource', '==', 'legisinfo'), limit(500)));
    if (n !== 2) throw new Error(`expected 2, got ${n}`);
  });
  await shape('US/UK/AU lists return their documents unchanged', async () => {
    for (const j of ['US', 'UK', 'AU']) {
      const n = await sizeOf(b.db, query(collection(b.db, 'bills'), where('jurisdiction', '==', j)));
      if (n !== 1) throw new Error(`${j}: expected 1, got ${n}`);
    }
  });
  await shape('the seeded documents and the pre-existing seeded counter still EXIST (rules hide them; nothing is deleted)', async () => {
    await b.testEnv.withSecurityRulesDisabled(async (ctx) => {
      for (const id of SEEDED_DOC_IDS) if (!(await getDoc(doc(ctx.firestore(), 'bills', id))).exists()) throw new Error(`${id} missing`);
      if (!(await getDoc(doc(ctx.firestore(), 'vote_counts', SEEDED_VOTE_IDS[0]))).exists()) throw new Error('seeded counter missing');
    });
  });
  await b.testEnv.cleanup();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
