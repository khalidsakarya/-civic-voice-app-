/**
 * Firestore security-rules tests for the PROPOSED community rules (1.2-community; Firebase Emulator only for the access
 * cases). Compares the deployed rules (firestore.rules, 1.2) with docs/firestore-rules-proposal/community/
 * firestore.rules.community-proposed and proves:
 *   (1) the proposal is 1.2 plus one community section and a new version line, and firestore.rules is still 1.2;
 *   (2) no browser can write any community collection, even signed in with a verified email and the cv_pilot claim;
 *   (3) approved items are publicly readable; pending/removed items, other people's submissions, reactions and
 *       membership, and the server-only collections are not;
 *   (4) existing public data behaves as before.
 *
 *   node engine/test-firestore-rules-community.cjs     (static checks only)
 *   npm run test:rules:community                       (starts the emulator; needs Java 21+; project demo-civic-rules;
 *                                                       nothing touches production)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const norm = (s) => s.replace(/\r\n/g, '\n');
// The deployed 1.2, frozen (firestore.rules itself is 1.2.1 since the news-reactions promotion; the community proposal is
// still based on 1.2 and stays a separate, unpromoted proposal).
const CURRENT = norm(fs.readFileSync(path.join(ROOT, 'docs', 'firestore-rules-proposal', 'voting', 'firestore.rules.baseline-1.2-deployed'), 'utf8'));
const PROPOSED = norm(fs.readFileSync(process.env.CV_RULES_PROPOSED_PATH
  || path.join(ROOT, 'docs', 'firestore-rules-proposal', 'community', 'firestore.rules.community-proposed'), 'utf8'));
/** SHA-256 (LF line endings) of the deployed 1.2 ruleset (see test-firestore-rules-voting.cjs). */
const DEPLOYED_SHA256 = '26ee56dc459c8762fa4c946137f7ad5fdd057cae704e0e183e93d7de9632c685';
const START = '    // ── COMMUNITY (1.2-community proposal';
const END = '    // ─────────────────────────────────────────────────────────────────────────\n    // SECTION 4 — ADMIN / ENGINE-ONLY COLLECTIONS';

let passed = 0;
let failed = 0;
const record = (ok, name, err) => { if (ok) { passed += 1; console.log(`  ok - ${name}`); } else { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err && err.message).split('\n')[0]}`); } };
const check = (name, fn) => { try { fn(); record(true, name); } catch (err) { record(false, name, err); } };

function staticChecks() {
  console.log('\n== proposal integrity (no emulator needed)');
  check('the frozen baseline is the deployed 1.2, and the community proposal is not promoted', () => {
    if (/COMMUNITY \(1\.2-community proposal/.test(fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'))) throw new Error('community block in firestore.rules');
    const sha = crypto.createHash('sha256').update(CURRENT).digest('hex');
    if (sha !== DEPLOYED_SHA256) throw new Error(sha);
  });
  check('the proposal is 1.2 plus the community section and a new version line, nothing else', () => {
    const a = PROPOSED.indexOf(START);
    const b = PROPOSED.indexOf(END);
    if (a < 0 || b < a) throw new Error('community section markers missing');
    const without = (PROPOSED.slice(0, a) + PROPOSED.slice(b)).replace(/\/\/ Version: .*\n/, '');
    if (without !== CURRENT.replace(/\/\/ Version: .*\n/, '')) throw new Error('text outside the community section differs from 1.2');
    if (!/\/\/ Version: 1\.2-community \(PROPOSAL, not deployed/.test(PROPOSED)) throw new Error('version line');
  });
  check('every write rule in the community section is "if false"', () => {
    const section = PROPOSED.slice(PROPOSED.indexOf(START), PROPOSED.indexOf(END));
    const writes = section.match(/allow [^:]*\b(write|create|update|delete)\b[^:]*:[^;]*;/g) || [];
    if (writes.length < 8) throw new Error(`only ${writes.length} write rules found`);
    const bad = writes.filter((w) => !/:\s*if false;$/.test(w));
    if (bad.length) throw new Error(bad.join(' | '));
  });
  check('the community section grants nothing from a client-side claim or allowlist', () => {
    const section = PROPOSED.slice(PROPOSED.indexOf(START), PROPOSED.indexOf(END));
    if (/request\.auth\.token|allowlist|invite.*==/.test(section.replace(/\/\/.*$/gm, ''))) throw new Error('token or allowlist condition found');
  });
}

async function emulatorSuites() {
  const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
  const { collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where, increment } = require('firebase/firestore');

  async function seed(ctx) {
    const db = ctx.firestore();
    for (const [id, status] of [['open1', 'open'], ['closed1', 'closed'], ['pending1', 'pending'], ['removed1', 'removed']]) {
      await setDoc(doc(db, 'community_items', id), { type: 'question', title: 't', status });
    }
    await setDoc(doc(db, 'community_submissions', 's-alice'), { uid: 'alice', status: 'pending' });
    await setDoc(doc(db, 'community_submissions', 's-bob'), { uid: 'bob', status: 'pending' });
    await setDoc(doc(db, 'community_reactions', 'open1_alice'), { uid: 'alice', item: 'open1', reaction: 'agree' });
    await setDoc(doc(db, 'community_reactions', 'open1_bob'), { uid: 'bob', item: 'open1', reaction: 'concern' });
    await setDoc(doc(db, 'community_members', 'alice'), { invited: true, age_ack: true });
    await setDoc(doc(db, 'community_members', 'bob'), { invited: true, age_ack: true });
    for (const c of ['community_invites', 'community_reports', 'community_moderation_log', 'community_rate_limits']) await setDoc(doc(db, c, 'x'), { a: 1 });
    await setDoc(doc(db, 'member_recent_activity', 'ca-hoc-petitions'), { kind: 'hoc_petitions' });
    await setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: 1 });
  }

  // [name, who, fn, expected under deployed 1.2, expected under the proposal]
  const CASES = [
    ['anyone reads an open item', 'anon', (db) => getDoc(doc(db, 'community_items', 'open1')), 'deny', 'ok'],
    ['anyone reads a closed item', 'anon', (db) => getDoc(doc(db, 'community_items', 'closed1')), 'deny', 'ok'],
    ['anyone lists published items (status filter)', 'anon', (db) => getDocs(query(collection(db, 'community_items'), where('status', 'in', ['open', 'closed']))), 'deny', 'ok'],
    ['nobody reads a pending item', 'pilot', (db) => getDoc(doc(db, 'community_items', 'pending1')), 'deny', 'deny'],
    ['nobody reads a removed item', 'anon', (db) => getDoc(doc(db, 'community_items', 'removed1')), 'deny', 'deny'],
    ['nobody lists items without the status filter', 'anon', (db) => getDocs(collection(db, 'community_items')), 'deny', 'deny'],
    ['a pilot member cannot create an item', 'pilot', (db) => setDoc(doc(db, 'community_items', 'new'), { title: 't', status: 'open' }), 'deny', 'deny'],
    ['a pilot member cannot change an item', 'pilot', (db) => updateDoc(doc(db, 'community_items', 'open1'), { status: 'removed' }), 'deny', 'deny'],
    ['the author reads their own submission', 'pilot', (db) => getDoc(doc(db, 'community_submissions', 's-alice')), 'deny', 'ok'],
    ['the author lists their own submissions (uid filter)', 'pilot', (db) => getDocs(query(collection(db, 'community_submissions'), where('uid', '==', 'alice'))), 'deny', 'ok'],
    ["no one reads someone else's submission", 'pilot', (db) => getDoc(doc(db, 'community_submissions', 's-bob')), 'deny', 'deny'],
    ['a visitor reads no submission', 'anon', (db) => getDoc(doc(db, 'community_submissions', 's-alice')), 'deny', 'deny'],
    ['no one lists all submissions', 'pilot', (db) => getDocs(collection(db, 'community_submissions')), 'deny', 'deny'],
    ['a pilot member cannot submit from the browser', 'pilot', (db) => setDoc(doc(db, 'community_submissions', 'new'), { uid: 'alice', status: 'open' }), 'deny', 'deny'],
    ['a person reads their own reaction', 'pilot', (db) => getDoc(doc(db, 'community_reactions', 'open1_alice')), 'deny', 'ok'],
    ["no one reads someone else's reaction", 'pilot', (db) => getDoc(doc(db, 'community_reactions', 'open1_bob')), 'deny', 'deny'],
    ['a pilot member cannot react from the browser', 'pilot', (db) => setDoc(doc(db, 'community_reactions', 'closed1_alice'), { uid: 'alice', reaction: 'agree' }), 'deny', 'deny'],
    ['a person reads their own membership', 'pilot', (db) => getDoc(doc(db, 'community_members', 'alice')), 'deny', 'ok'],
    ["no one reads someone else's membership", 'pilot', (db) => getDoc(doc(db, 'community_members', 'bob')), 'deny', 'deny'],
    ['no one grants themselves membership', 'signed-in', (db) => setDoc(doc(db, 'community_members', 'carol'), { invited: true, age_ack: true }), 'deny', 'deny'],
    ['no one lists members', 'pilot', (db) => getDocs(collection(db, 'community_members')), 'deny', 'deny'],
    ['server-only collections are unreadable', 'pilot', async (db) => {
      for (const c of ['community_invites', 'community_reports', 'community_moderation_log']) await assertFails(getDoc(doc(db, c, 'x')));
      return getDoc(doc(db, 'community_rate_limits', 'x'));
    }, 'deny', 'deny'],
    ['no one writes an invitation or a report from the browser', 'pilot', async (db) => {
      await assertFails(setDoc(doc(db, 'community_invites', 'y'), { email: 'a@b.ca' }));
      return setDoc(doc(db, 'community_reports', 'y'), { item: 'open1' });
    }, 'deny', 'deny'],
    ['unchanged: the official petitions document is public read', 'anon', (db) => getDoc(doc(db, 'member_recent_activity', 'ca-hoc-petitions')), 'ok', 'ok'],
    ['unchanged: the official petitions document is not writable', 'pilot', (db) => setDoc(doc(db, 'member_recent_activity', 'ca-hoc-petitions'), { kind: 'x' }), 'deny', 'deny'],
    ['unchanged: an existing vote counter update', 'anon', (db) => setDoc(doc(db, 'vote_counts', 'ca-mp:ziad_aboultaif'), { support: increment(1) }, { merge: true }), 'ok', 'ok'],
  ];

  async function runSuite(rules, label, column) {
    console.log(`\n== ${label}`);
    const testEnv = await initializeTestEnvironment({ projectId: 'demo-civic-rules', firestore: { rules } });
    try {
      for (const [name, who, fn, ...expected] of CASES) {
        const expectation = expected[column];
        await testEnv.clearFirestore();
        await testEnv.withSecurityRulesDisabled(seed);
        const ctx = who === 'anon' ? testEnv.unauthenticatedContext()
          : who === 'pilot' ? testEnv.authenticatedContext('alice', { email: 'alice@example.ca', email_verified: true, cv_pilot: true })
            : testEnv.authenticatedContext('carol', { email: 'carol@example.ca', email_verified: true });
        try {
          if (expectation === 'ok') await assertSucceeds(fn(ctx.firestore())); else await assertFails(fn(ctx.firestore()));
          record(true, `${name} → ${expectation}`);
        } catch (err) { record(false, `${name} → ${expectation}`, err); }
      }
    } finally { await testEnv.cleanup(); }
  }

  await runSuite(CURRENT, 'CURRENT rules (deployed 1.2): community collections are fully closed today', 0);
  await runSuite(PROPOSED, 'PROPOSED rules (1.2-community)', 1);
}

(async () => {
  staticChecks();
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.log(`\n${passed} passed, ${failed} failed (static checks only)`);
    console.error('FIRESTORE_EMULATOR_HOST is not set: run the access cases with `npm run test:rules:community` (needs Java 21+).');
    process.exit(failed ? 1 : 2);
  }
  await emulatorSuites();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
