/**
 * Firestore security-rules tests for the PROPOSED read-only `ministers` rule (Firebase Emulator only).
 * Compares the deployed rules (version 1.1, frozen in docs/firestore-rules-proposal/ministers/firestore.rules.baseline-1.1-deployed,
 * the rollback copy; firestore.rules itself is the promoted 1.2) with the proposal
 * docs/firestore-rules-proposal/ministers/firestore.rules.ministers-proposed and proves:
 *   (1) today nothing in `ministers` is readable (default deny), so shipping the app first changes nothing;
 *   (2) under the proposal the app's exact query and a get of an official record are allowed, while non-official or
 *       non-Canadian documents, unfiltered lists and every client write (create, update, delete) are refused;
 *   (3) the other collections the cabinet change touches (department_heads, members, vote_counts, citizen_votes) behave
 *       identically under both rule files.
 *
 *   npm run test:rules:ministers      (starts the emulator; needs Java 21+; nothing touches production)
 */
'use strict';

const fs = require('fs');
const path = require('path');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST is not set: run this through the emulator with `npm run test:rules:ministers`. Nothing was run.');
  process.exit(1);
}

const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, limit, increment, serverTimestamp } = require('firebase/firestore');

const ROOT = path.resolve(__dirname, '..');
const CURRENT = fs.readFileSync(path.join(ROOT, 'docs', 'firestore-rules-proposal', 'ministers', 'firestore.rules.baseline-1.1-deployed'), 'utf8');
// CV_RULES_PROPOSED_PATH exists only so these tests can be mutation-checked against deliberately broken rule files.
const PROPOSED = fs.readFileSync(process.env.CV_RULES_PROPOSED_PATH || path.join(ROOT, 'docs', 'firestore-rules-proposal', 'ministers', 'firestore.rules.ministers-proposed'), 'utf8');

let passed = 0;
let failed = 0;
const record = (ok, name, err) => { if (ok) { passed += 1; console.log(`  ok - ${name}`); } else { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err && err.message).split('\n')[0]}`); } };

const OFFICIAL = { jurisdiction: 'CA', officialSource: 'ourcommons-ministry', personId: 28286, name: 'Mark Carney', role: 'prime_minister', inCabinet: true, status: 'current' };

async function envFor(rules) {
  const testEnv = await initializeTestEnvironment({ projectId: 'demo-civic-rules', firestore: { rules } });
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'ministers', 'ca-min-28286'), OFFICIAL);
    await setDoc(doc(db, 'ministers', 'ca-min-110538'), { ...OFFICIAL, personId: 110538, name: 'Rechie Valdez', role: 'minister' });
    await setDoc(doc(db, 'ministers', 'legacy-x'), { jurisdiction: 'CA', name: 'not official' });
    await setDoc(doc(db, 'ministers', 'us-x'), { jurisdiction: 'US', officialSource: 'ourcommons-ministry', name: 'wrong jurisdiction' });
    await setDoc(doc(db, 'department_heads', 'ca-chrystia-freeland'), { jurisdiction: 'CA', name: 'legacy' });
    await setDoc(doc(db, 'department_heads', 'us-1'), { jurisdiction: 'US', name: 'us' });
    await setDoc(doc(db, 'members', 'ca-mp-28286'), { jurisdiction: 'CA', officialSource: 'ourcommons', voteId: 'ca-mp:mark_carney' });
    await setDoc(doc(db, 'vote_counts', 'ca-pm'), { support: 1 });
  });
  return { testEnv, db: testEnv.unauthenticatedContext().firestore() };
}

const appQuery = (db) => query(collection(db, 'ministers'), where('jurisdiction', '==', 'CA'), where('officialSource', '==', 'ourcommons-ministry'), limit(100));
const vote = (id) => ({ politicianId: id, voteType: 'support', userRegion: 'Ontario', country: 'CA', timestamp: serverTimestamp() });

/** [name, fn(db), expectation under current rules, expectation under the proposal] */
const cases = [
  ['ministers: the app query (jurisdiction == CA, officialSource == ourcommons-ministry)', (db) => getDocs(appQuery(db)), 'deny', 'ok'],
  ['ministers: get an official record', (db) => getDoc(doc(db, 'ministers', 'ca-min-28286')), 'deny', 'ok'],
  ['ministers: get a non-official document', (db) => getDoc(doc(db, 'ministers', 'legacy-x')), 'deny', 'deny'],
  ['ministers: get a non-Canadian document', (db) => getDoc(doc(db, 'ministers', 'us-x')), 'deny', 'deny'],
  ['ministers: unfiltered list', (db) => getDocs(collection(db, 'ministers')), 'deny', 'deny'],
  ['ministers: list filtered only by jurisdiction', (db) => getDocs(query(collection(db, 'ministers'), where('jurisdiction', '==', 'CA'))), 'deny', 'deny'],
  ['ministers: client create', (db) => setDoc(doc(db, 'ministers', 'ca-min-1'), OFFICIAL), 'deny', 'deny'],
  ['ministers: client update of an official record', (db) => updateDoc(doc(db, 'ministers', 'ca-min-28286'), { title: 'x' }), 'deny', 'deny'],
  ['ministers: client merge into an official record', (db) => setDoc(doc(db, 'ministers', 'ca-min-28286'), { status: 'former' }, { merge: true }), 'deny', 'deny'],
  ['ministers: client delete', (db) => deleteDoc(doc(db, 'ministers', 'ca-min-28286')), 'deny', 'deny'],
  ['department_heads: Canadian list still readable (legacy kept, app no longer reads it)', (db) => getDocs(query(collection(db, 'department_heads'), where('jurisdiction', '==', 'CA'))), 'ok', 'ok'],
  ['department_heads: US list unchanged', (db) => getDocs(query(collection(db, 'department_heads'), where('jurisdiction', '==', 'US'))), 'ok', 'ok'],
  ['department_heads: client write refused', (db) => setDoc(doc(db, 'department_heads', 'x'), { jurisdiction: 'CA' }), 'deny', 'deny'],
  ['members: read unchanged', (db) => getDoc(doc(db, 'members', 'ca-mp-28286')), 'ok', 'ok'],
  ['vote_counts: list unchanged', (db) => getDocs(collection(db, 'vote_counts')), 'ok', 'ok'],
  ['vote_counts: PM office vote (ca-pm) unchanged', (db) => setDoc(doc(db, 'vote_counts', 'ca-pm'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['vote_counts: MP vote unchanged', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:mark_carney'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ['citizen_votes: PM office vote record unchanged', (db) => addDoc(collection(db, 'citizen_votes'), vote('ca-pm')), 'ok', 'ok'],
  ['citizen_votes: still unreadable', (db) => getDocs(collection(db, 'citizen_votes')), 'deny', 'deny'],
];

async function runSuite(rules, label, column) {
  console.log(`\n== ${label}`);
  const { testEnv, db } = await envFor(rules);
  try {
    for (const c of cases) {
      const [name, fn] = c;
      const expectation = c[column];
      try {
        if (expectation === 'ok') await assertSucceeds(fn(db)); else await assertFails(fn(db));
        record(true, name);
      } catch (err) { record(false, `${name} (expected ${expectation})`, err); }
    }
    if (column === 3) {
      try {
        const n = (await getDocs(appQuery(db))).size;
        if (n !== 2) throw new Error(`expected 2 official records, got ${n}`);
        record(true, 'result shape: the app query returns exactly the official Canadian records');
      } catch (err) { record(false, 'result shape: the app query returns exactly the official Canadian records', err); }
    }
  } finally { await testEnv.cleanup(); }
}

(async () => {
  await runSuite(CURRENT, 'CURRENT rules (firestore.rules, deployed 1.1)', 2);
  await runSuite(PROPOSED, 'PROPOSED rules (ministers read-only rule)', 3);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
