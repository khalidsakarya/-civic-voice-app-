/**
 * Firestore security-rules tests for the PROPOSED voting-integrity rules (version 1.3; Firebase Emulator only).
 * Compares the deployed rules (1.2, frozen in docs/firestore-rules-proposal/voting/firestore.rules.baseline-1.2-deployed)
 * with the proposal docs/firestore-rules-proposal/voting/firestore.rules.voting-proposed and proves:
 *   (1) compatibility: every write the app actually makes when someone votes (MPs, senators, the Prime Minister, bills,
 *       federal and provincial news, ministries, surveys; plus the shared US/UK/AU identifiers) and every voting read
 *       is allowed under both;
 *   (2) security: setting, overwriting, multi-step, negative, renamed, foreign-field, oversized-create and malformed
 *       writes that 1.2 accepts are refused by 1.3;
 *   (3) the proposal differs from the baseline only in the voting section and the version line.
 * Each case runs on freshly seeded data, so one case cannot influence another.
 *
 *   npm run test:rules:voting      (starts the emulator; needs Java 21+; project demo-civic-rules; nothing touches production)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'firestore-rules-proposal', 'voting');
const norm = (s) => s.replace(/\r\n/g, '\n');
const CURRENT = norm(fs.readFileSync(path.join(DIR, 'firestore.rules.baseline-1.2-deployed'), 'utf8'));
// CV_RULES_PROPOSED_PATH exists only so these tests can be mutation-checked against deliberately broken rule files.
const PROPOSED = norm(fs.readFileSync(process.env.CV_RULES_PROPOSED_PATH || path.join(DIR, 'firestore.rules.voting-proposed'), 'utf8'));
/** SHA-256 (LF line endings) of the ruleset deployed on 2026-12-06 (ruleset a955639b-246e-4912-8415-f91d8ffc5e02). */
const BASELINE_SHA256 = '26ee56dc459c8762fa4c946137f7ad5fdd057cae704e0e183e93d7de9632c685';

let passed = 0;
let failed = 0;
const record = (ok, name, err) => { if (ok) { passed += 1; console.log(`  ok - ${name}`); } else { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err && err.message).split('\n')[0]}`); } };

// ── (3) static integrity (runs without the emulator) ────────────────────────────────────────────────────
function staticChecks() {
  console.log('\n== proposal integrity');
  const check = (name, fn) => { try { fn(); record(true, name); } catch (err) { record(false, name, err); } };
  const sha = crypto.createHash('sha256').update(CURRENT).digest('hex');
  check('the frozen baseline is the deployed 1.2 ruleset', () => { if (sha !== BASELINE_SHA256) throw new Error(sha); });
  check('the proposal changes only the voting section and the version line', () => {
    const start = '    // Politician approval votes (one record per interaction)';
    const startNew = '    // ── VOTING (v1.3, voting integrity)';
    const end = '\n\n    // Anonymous usage analytics';
    const head = (s, m) => s.slice(0, s.indexOf(m)).replace(/\/\/ Version: .*\n/, '');
    const tail = (s) => s.slice(s.indexOf(end));
    if (CURRENT.indexOf(start) < 0 || PROPOSED.indexOf(startNew) < 0) throw new Error('section markers missing');
    if (head(CURRENT, start) !== head(PROPOSED, startNew)) throw new Error('text before the voting section differs');
    if (tail(CURRENT) !== tail(PROPOSED)) throw new Error('text after the voting section differs');
  });
  check('firestore.rules is the deployed 1.2 plus only the news-reactions block (1.2.1); the voting 1.3 proposal is not promoted', () => {
    const repo = norm(fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'))
      .replace(/ {4}\/\/ ── CANADIAN NEWS REACTIONS[\s\S]*?(?= {4}\/\/ Anonymous usage analytics)/, '')
      .replace(/\/\/ Version: .*\n/, '');
    if (repo !== CURRENT.replace(/\/\/ Version: .*\n/, '')) throw new Error('firestore.rules differs from 1.2 outside the news-reactions block');
  });
}

// ── emulator suites ──────────────────────────────────────────────────────────────────────────────────────
async function emulatorSuites() {
  const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
  const {
    Timestamp, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, increment, serverTimestamp,
  } = require('firebase/firestore');

  const past = Timestamp.fromDate(new Date('2026-01-01T00:00:00Z'));
  const NEWS = 'news-alert-ca-12345';
  const PNEWS = 'ca-CA-ON-premier-announces-plan';

  async function seed(ctx) {
    const db = ctx.firestore();
    await setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: 1, concerned: 0, oppose: 0 });
    await setDoc(doc(db, 'vote_counts', 'ca-pm'), { support: 0, concerned: 0, oppose: 0 });
    await setDoc(doc(db, 'vote_counts', 'ca-bill:cabillc22025'), { support: 1 }); // pre-existing seeded-bill counter
    await setDoc(doc(db, 'news_vote_counts', NEWS), { newsId: NEWS, country: 'CA', support: 1, updated: past });
    await setDoc(doc(db, 'department_votes', 'CA_Health_Canada'), { jurisdiction: 'CA', department_name: 'Health Canada', approve: 1, updated: past });
    await setDoc(doc(db, 'surveys', 'congress_lobbying_activity'), { yes: 1 });
  }

  // The app's exact payloads (src/App.js submitVote, submitNewsVote, submitProvinceNewsVote, submitDeptVote, SurveyWidget).
  const vc = (db, id, upd) => setDoc(doc(db, 'vote_counts', id), upd, { merge: true });
  const rec = (politicianId, voteType = 'support', country = 'CA', extra = {}) => ({ politicianId, voteType, userRegion: 'Ontario', country, timestamp: serverTimestamp(), ...extra });
  const nvc = (db, id, country, upd) => setDoc(doc(db, 'news_vote_counts', id), { newsId: id, country, updated: serverTimestamp(), ...upd }, { merge: true });
  const nrec = (newsId, country, extra = {}) => ({ newsId, voteType: 'support', userRegion: country, country, timestamp: serverTimestamp(), ...extra });
  const dv = (db, id, j, name, upd) => setDoc(doc(db, 'department_votes', id), { jurisdiction: j, department_name: name, updated: serverTimestamp(), ...upd }, { merge: true });
  const sv = (db, id, upd) => setDoc(doc(db, 'surveys', id), upd, { merge: true });
  const inc = increment(1);
  const dec = increment(-1);

  /** [name, fn(db), expectation under 1.2, expectation under 1.3] */
  const cases = [
    // ── compatibility: legitimate voting (both ok) ──
    ['vote_counts: first vote on an MP (new counter)', (db) => vc(db, 'ca-mp:new_mp_name', { support: inc }), 'ok', 'ok'],
    ['vote_counts: MP vote switch (support -1, oppose +1)', (db) => vc(db, 'ca-mp:ziad_aboultaif', { support: dec, oppose: inc }), 'ok', 'ok'],
    ['vote_counts: MP vote retracted (support -1)', (db) => vc(db, 'ca-mp:ziad_aboultaif', { support: dec }), 'ok', 'ok'],
    ['vote_counts: second voter on an MP (concerned +1)', (db) => vc(db, 'ca-mp:ziad_aboultaif', { concerned: inc }), 'ok', 'ok'],
    ['vote_counts: Prime Minister office vote (ca-pm, zeros stored)', (db) => vc(db, 'ca-pm', { oppose: inc }), 'ok', 'ok'],
    ['vote_counts: senator vote (ca-senator:<id>)', (db) => vc(db, 'ca-senator:170574', { support: inc }), 'ok', 'ok'],
    ['vote_counts: official bill vote (ca-bill:legisinfo...)', (db) => vc(db, 'ca-bill:legisinfo451c22', { concerned: inc }), 'ok', 'ok'],
    ['vote_counts: shared identifiers of other countries still work (us-bill, uk-mp, au-member, president)', async (db) => {
      await vc(db, 'us-bill:hr1_119', { support: inc }); await vc(db, 'uk-mp:keir_starmer', { oppose: inc });
      await vc(db, 'au-member:anthony_albanese', { concerned: inc }); return vc(db, 'president', { support: inc });
    }, 'ok', 'ok'],
    ['vote_counts: list the whole collection (app start-up)', (db) => getDocs(collection(db, 'vote_counts')), 'ok', 'ok'],
    ['citizen_votes: Canadian vote record', (db) => addDoc(collection(db, 'citizen_votes'), rec('ca-mp:ziad_aboultaif', 'oppose')), 'ok', 'ok'],
    ['citizen_votes: record with region "unknown" (region not yet set)', (db) => addDoc(collection(db, 'citizen_votes'), rec('ca-pm', 'concerned', 'CA', { userRegion: 'unknown' })), 'ok', 'ok'],
    ['citizen_votes: US record (shared collection)', (db) => addDoc(collection(db, 'citizen_votes'), rec('us-bill:hr1_119', 'support', 'US')), 'ok', 'ok'],
    ['news_vote_counts: first vote on a federal news item', (db) => nvc(db, 'news-alert-ca-99999', 'CA', { support: inc }), 'ok', 'ok'],
    ['news_vote_counts: switch on an existing item', (db) => nvc(db, NEWS, 'CA', { support: dec, oppose: inc }), 'ok', 'ok'],
    ['news_vote_counts: retract on an existing item', (db) => nvc(db, NEWS, 'CA', { support: dec }), 'ok', 'ok'],
    ['news_vote_counts: first vote on a provincial news item (country CA-ON)', (db) => nvc(db, PNEWS, 'CA-ON', { concerned: inc }), 'ok', 'ok'],
    ['news_vote_counts: list by country (the app query)', (db) => getDocs(query(collection(db, 'news_vote_counts'), where('country', '==', 'CA'))), 'ok', 'ok'],
    ['news_votes: federal record', (db) => addDoc(collection(db, 'news_votes'), nrec(NEWS, 'CA', { userRegion: 'Ontario' })), 'ok', 'ok'],
    ['news_votes: provincial record', (db) => addDoc(collection(db, 'news_votes'), nrec(PNEWS, 'CA-ON')), 'ok', 'ok'],
    ['department_votes: first approval of a ministry', (db) => dv(db, 'CA_Finance_Canada', 'CA', 'Finance Canada', { approve: inc }), 'ok', 'ok'],
    ['department_votes: switch approve -> disapprove', (db) => dv(db, 'CA_Health_Canada', 'CA', 'Health Canada', { approve: dec, disapprove: inc }), 'ok', 'ok'],
    ['department_votes: retract', (db) => dv(db, 'CA_Health_Canada', 'CA', 'Health Canada', { approve: dec }), 'ok', 'ok'],
    ['department_votes: read a ministry counter', (db) => getDoc(doc(db, 'department_votes', 'CA_Health_Canada')), 'ok', 'ok'],
    ['surveys: first answer on a survey', (db) => sv(db, 'congress_financial_disclosure', { no: inc }), 'ok', 'ok'],
    ['surveys: answer on an existing survey', (db) => sv(db, 'congress_lobbying_activity', { yes: inc }), 'ok', 'ok'],
    ['surveys: read', (db) => getDoc(doc(db, 'surveys', 'congress_lobbying_activity')), 'ok', 'ok'],

    // ── security: tampering accepted by 1.2, refused by 1.3 ──
    ['vote_counts: set a total outright (setDoc, no merge)', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: 1000000, concerned: 0, oppose: 0 }), 'ok', 'deny'],
    ['vote_counts: overwrite a total with merge', (db) => vc(db, 'ca-pm', { support: 500 }), 'ok', 'deny'],
    ['vote_counts: increment by more than one', (db) => vc(db, 'ca-pm', { support: increment(5) }), 'ok', 'deny'],
    ['vote_counts: two +1 in one write', (db) => vc(db, 'ca-pm', { support: inc, oppose: inc }), 'ok', 'deny'],
    ['vote_counts: three counters in one write', (db) => vc(db, 'ca-mp:ziad_aboultaif', { support: dec, oppose: inc, concerned: inc }), 'ok', 'deny'],
    ['vote_counts: decrement below zero', (db) => vc(db, 'ca-pm', { support: dec }), 'ok', 'deny'],
    ['vote_counts: foreign field (e.g. "remove", as the current bill button sends)', (db) => vc(db, 'ca-bill:legisinfo451c22', { remove: inc }), 'ok', 'deny'],
    ['vote_counts: delete a counter field by replacing the document', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { concerned: 0, oppose: 0 }), 'ok', 'deny'],
    ['vote_counts: non-integer value', (db) => vc(db, 'ca-pm', { support: '1' }), 'ok', 'deny'],
    ['vote_counts: create a counter with a large total', (db) => vc(db, 'ca-mp:someone_new', { support: 1000 }), 'ok', 'deny'],
    ['vote_counts: create a counter with two votes', (db) => vc(db, 'ca-mp:someone_new', { support: inc, oppose: inc }), 'ok', 'deny'],
    ['vote_counts: create under a malformed identifier', (db) => vc(db, 'Junk ID with spaces', { support: inc }), 'ok', 'deny'],
    ['vote_counts: create under an oversized identifier', (db) => vc(db, `ca-mp:${'a'.repeat(300)}`, { support: inc }), 'ok', 'deny'],
    ['citizen_votes: unknown vote type ("remove")', (db) => addDoc(collection(db, 'citizen_votes'), rec('ca-bill:legisinfo451c22', 'remove')), 'ok', 'deny'],
    ['citizen_votes: client-chosen timestamp', (db) => addDoc(collection(db, 'citizen_votes'), rec('ca-pm', 'support', 'CA', { timestamp: past })), 'ok', 'deny'],
    ['citizen_votes: unknown country', (db) => addDoc(collection(db, 'citizen_votes'), rec('ca-pm', 'support', 'XX')), 'ok', 'deny'],
    ['citizen_votes: missing region', (db) => addDoc(collection(db, 'citizen_votes'), { politicianId: 'ca-pm', voteType: 'support', country: 'CA', timestamp: serverTimestamp() }), 'ok', 'deny'],
    ['news_vote_counts: overwrite a total', (db) => nvc(db, NEWS, 'CA', { support: 999 }), 'ok', 'deny'],
    ['news_vote_counts: move an item to another country', (db) => nvc(db, NEWS, 'US', { oppose: inc }), 'ok', 'deny'],
    ['news_vote_counts: create with a large total', (db) => nvc(db, 'news-alert-ca-55555', 'CA', { support: 50 }), 'ok', 'deny'],
    ['news_vote_counts: create whose newsId differs from the document id', (db) => setDoc(doc(db, 'news_vote_counts', 'news-alert-ca-66666'), { newsId: 'other', country: 'CA', updated: serverTimestamp(), support: inc }), 'ok', 'deny'],
    ['news_vote_counts: client-chosen updated time', (db) => setDoc(doc(db, 'news_vote_counts', NEWS), { support: inc, updated: past }, { merge: true }), 'ok', 'deny'],
    ['news_votes: unknown vote type', (db) => addDoc(collection(db, 'news_votes'), nrec(NEWS, 'CA', { voteType: 'up' })), 'ok', 'deny'],
    ['news_votes: client-chosen timestamp', (db) => addDoc(collection(db, 'news_votes'), nrec(NEWS, 'CA', { timestamp: past })), 'ok', 'deny'],
    ['department_votes: overwrite a total', (db) => dv(db, 'CA_Health_Canada', 'CA', 'Health Canada', { approve: 999 }), 'ok', 'deny'],
    ['department_votes: create with a jurisdiction that does not match the id', (db) => dv(db, 'CA_Transport_Canada', 'US', 'Transport Canada', { approve: inc }), 'ok', 'deny'],
    ['department_votes: create with two votes', (db) => dv(db, 'CA_Transport_Canada', 'CA', 'Transport Canada', { approve: inc, disapprove: inc }), 'ok', 'deny'],
    ['surveys: set a total', (db) => sv(db, 'congress_lobbying_activity', { yes: 999 }), 'ok', 'deny'],
    ['surveys: decrement', (db) => sv(db, 'congress_lobbying_activity', { yes: dec }), 'ok', 'deny'],
    ['surveys: foreign field', (db) => sv(db, 'congress_lobbying_activity', { maybe: inc }), 'ok', 'deny'],

    // ── unchanged refusals (both deny) ──
    ['vote_counts: seeded-bill identifiers stay closed', (db) => vc(db, 'ca-bill:cabillc22025', { support: inc }), 'deny', 'deny'],
    ['vote_counts / news_vote_counts / department_votes / surveys: delete never allowed', async (db) => {
      await assertFails(deleteDoc(doc(db, 'news_vote_counts', NEWS))); await assertFails(deleteDoc(doc(db, 'department_votes', 'CA_Health_Canada')));
      await assertFails(deleteDoc(doc(db, 'surveys', 'congress_lobbying_activity'))); return deleteDoc(doc(db, 'vote_counts', 'ca-pm'));
    }, 'deny', 'deny'],
    ['citizen_votes / news_votes: never readable', async (db) => { await assertFails(getDocs(collection(db, 'news_votes'))); return getDocs(collection(db, 'citizen_votes')); }, 'deny', 'deny'],
    ['citizen_votes: never updatable', (db) => updateDoc(doc(db, 'citizen_votes', 'x'), { voteType: 'oppose' }), 'deny', 'deny'],
  ];

  async function runSuite(rules, label, column) {
    console.log(`\n== ${label}`);
    const testEnv = await initializeTestEnvironment({ projectId: 'demo-civic-rules', firestore: { rules } });
    try {
      for (const c of cases) {
        const [name, fn] = c;
        const expectation = c[column];
        await testEnv.clearFirestore();
        await testEnv.withSecurityRulesDisabled(seed);
        try {
          const db = testEnv.unauthenticatedContext().firestore();
          if (expectation === 'ok') await assertSucceeds(fn(db)); else await assertFails(fn(db));
          record(true, name);
        } catch (err) { record(false, `${name} (expected ${expectation})`, err); }
      }
      if (column === 3) {
        // Result shape: a legitimate switch produces exactly the expected stored totals.
        await testEnv.clearFirestore();
        await testEnv.withSecurityRulesDisabled(seed);
        try {
          await vc(testEnv.unauthenticatedContext().firestore(), 'ca-mp:ziad_aboultaif', { support: dec, oppose: inc });
          let after;
          await testEnv.withSecurityRulesDisabled(async (ctx) => { after = (await getDoc(doc(ctx.firestore(), 'vote_counts', 'ca-mp:ziad_aboultaif'))).data(); });
          if (!after || after.support !== 0 || after.concerned !== 0 || after.oppose !== 1 || Object.keys(after).length !== 3) throw new Error(JSON.stringify(after));
          record(true, 'result shape: a switch stores support 0 / concerned 0 / oppose 1 and keeps the document');
        } catch (err) { record(false, 'result shape: a switch stores support 0 / concerned 0 / oppose 1 and keeps the document', err); }
      }
    } finally { await testEnv.cleanup(); }
  }

  await runSuite(CURRENT, 'CURRENT rules (deployed 1.2)', 2);
  await runSuite(PROPOSED, 'PROPOSED rules (1.3 voting integrity)', 3);
}

(async () => {
  staticChecks();
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('\nFIRESTORE_EMULATOR_HOST is not set: run the emulator suites with `npm run test:rules:voting`. Only the static checks ran.');
    process.exit(1);
  }
  await emulatorSuites();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
