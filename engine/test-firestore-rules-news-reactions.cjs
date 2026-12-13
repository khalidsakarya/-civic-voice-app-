/**
 * Firestore security-rules tests for the Canadian news reactions rule (Firebase Emulator only; nothing touches production).
 * Reviewed proposal: docs/firestore-rules-proposal/news-reactions/firestore.rules.reactions-proposed (the deployed 1.2
 * ruleset plus one ca_news_reactions block), promoted into firestore.rules 1.2.1 (NOT deployed). The deployed 1.2 is
 * frozen next to it as firestore.rules.baseline-1.2-deployed (the rollback copy).
 *   (1) integrity: the frozen baseline is the deployed 1.2; the proposal differs from it only by the version line and the
 *       inserted block; firestore.rules equals the proposal except its version line;
 *   (2) the app's own transaction (src/utils/caNewsReactions.js submitReaction) can cast, switch and retract, and the
 *       stored counts and ballots are exactly as expected;
 *   (3) tampering is refused: counter-only writes, set totals, multi-steps, mismatched ballot/counter, someone else's
 *       ballot, foreign fields, client timestamps, unknown reactions, non-official ids, deletes, unauthenticated writes;
 *   (4) outside the feature nothing changes: legacy news voting behaves as under 1.2, official content stays read-only,
 *       and under the current 1.2 rules every reaction write is refused (the feature is inert until deployed).
 *
 *   npm run test:rules:reactions   (starts the emulator; needs Java 21+; project demo-civic-rules)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'firestore-rules-proposal', 'news-reactions');
const norm = (s) => s.replace(/\r\n/g, '\n');
const CURRENT = norm(fs.readFileSync(path.join(DIR, 'firestore.rules.baseline-1.2-deployed'), 'utf8'));
const REPO = norm(fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'));
// CV_RULES_PROPOSED_PATH exists only so these tests can be mutation-checked against deliberately broken rule files.
const PROPOSED = norm(fs.readFileSync(process.env.CV_RULES_PROPOSED_PATH || path.join(DIR, 'firestore.rules.reactions-proposed'), 'utf8'));
/** SHA-256 (LF line endings) of the ruleset deployed on 2026-12-06 (same constant as test-firestore-rules-voting.cjs). */
const BASELINE_SHA256 = '26ee56dc459c8762fa4c946137f7ad5fdd057cae704e0e183e93d7de9632c685';
const BLOCK_START = '    // ── CANADIAN NEWS REACTIONS';
const BLOCK_END = '    // Anonymous usage analytics';

let passed = 0;
let failed = 0;
const record = (ok, name, err) => { if (ok) { passed += 1; console.log(`  ok - ${name}`); } else { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err && err.message).split('\n')[0]}`); } };

function staticChecks() {
  console.log('\n== proposal integrity');
  const check = (name, fn) => { try { fn(); record(true, name); } catch (err) { record(false, name, err); } };
  check('the frozen baseline (rollback copy) is the deployed 1.2 ruleset', () => {
    const sha = crypto.createHash('sha256').update(CURRENT).digest('hex');
    if (sha !== BASELINE_SHA256) throw new Error(sha);
  });
  check('firestore.rules is the reviewed proposal, promoted as 1.2.1 (only the version line differs)', () => {
    const v = /\/\/ Version: .*\n/;
    if (REPO.replace(v, '') !== PROPOSED.replace(v, '')) throw new Error('firestore.rules differs from the reviewed proposal');
    if (!/\/\/ Version: 1\.2\.1 \(promoted 2026-12-13 from the reviewed news-reactions proposal; .*NOT deployed by this change/.test(REPO)) throw new Error('version line');
  });
  check('the proposal is 1.2 plus the reactions block and a new version line, nothing else', () => {
    const a = PROPOSED.indexOf(BLOCK_START);
    const b = PROPOSED.indexOf(BLOCK_END);
    if (a < 0 || b < a) throw new Error('block markers missing');
    const without = (PROPOSED.slice(0, a) + PROPOSED.slice(b)).replace(/\/\/ Version: .*\n/, '');
    if (without !== CURRENT.replace(/\/\/ Version: .*\n/, '')) throw new Error('text outside the reactions block differs from 1.2');
  });
  check('the block touches only ca_news_reactions', () => {
    const block = PROPOSED.slice(PROPOSED.indexOf(BLOCK_START), PROPOSED.indexOf(BLOCK_END));
    const matches = block.match(/match \/[^{]+/g) || [];
    if (matches.join('|') !== 'match /ca_news_reactions/|match /ballots/') throw new Error(matches.join('|'));
  });
}

async function emulatorSuites() {
  const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
  const F = require('firebase/firestore');
  const { Timestamp, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, collection, query, where, increment, serverTimestamp, writeBatch } = F;
  const R = await import(pathToFileURL(path.join(ROOT, 'src', 'utils', 'caNewsReactions.js')).href);
  const C = R.REACTIONS_COLLECTION;

  const past = Timestamp.fromDate(new Date('2026-01-01T00:00:00Z'));
  const A = 'canada_ca-0123456789abcdef'; // no reactions yet
  const B = 'pmo-fedcba9876543210'; // alice: like; counts like 1
  const G = 'canada_gazette-00112233445566aa';
  const LEGACY = 'news-alert-ca-e369a99c-6707-4c11-818f-95c7bc9a6a76';
  const CLOSED = 'canada_ca-cccccccccccccccc'; // closed by retention: totals frozen

  async function seed(ctx) {
    const db = ctx.firestore();
    await setDoc(doc(db, C, B), { like: 1, concerned: 0, dislike: 0, updated: past });
    await setDoc(doc(db, C, B, 'ballots', 'alice'), { reaction: 'like', created: past, updated: past });
    await setDoc(doc(db, C, G), { like: 0, concerned: 0, dislike: 0, updated: past }); // inconsistent on purpose:
    await setDoc(doc(db, C, G, 'ballots', 'carol'), { reaction: 'like', created: past, updated: past }); // ballot, count 0
    await setDoc(doc(db, C, CLOSED), { like: 2, concerned: 0, dislike: 1, updated: past, closed_at: past });
    await setDoc(doc(db, C, CLOSED, 'ballots', 'erin'), { reaction: 'like', created: past, updated: past }); // not yet deleted
    await setDoc(doc(db, 'news_vote_counts', LEGACY), { newsId: LEGACY, country: 'CA', support: 0, concerned: 0, oppose: 0, updated: past });
    await setDoc(doc(db, 'news_alerts', 'ca-official-news'), { kind: 'ca_official_news', items: [] });
  }

  const react = (db, uid, itemId, choice) => R.submitReaction(F, db, { itemId, uid, choice });
  const counter = (db, id, v) => setDoc(doc(db, C, id), v, { merge: true });
  const now = serverTimestamp;
  /** A hand-made batch: ballot write + counter write (each optional). */
  const batch = (db, ops) => { const b = writeBatch(db); ops(b); return b.commit(); };
  const steps = (s) => ({ like: increment(s.like || 0), concerned: increment(s.concerned || 0), dislike: increment(s.dislike || 0), updated: now() });

  // [name, uid or null, fn(db), expectation under current 1.2, expectation under the proposal]
  const cases = [
    // ── legitimate use: the app's own transaction ──
    ['cast: first reaction on an item creates its counter (like 1)', 'bob', (db) => react(db, 'bob', A, 'like'), 'deny', 'ok'],
    ['cast: second visitor on an existing counter (concerned)', 'bob', (db) => react(db, 'bob', B, 'concerned'), 'deny', 'ok'],
    ['switch: like -> dislike (like -1, dislike +1)', 'alice', (db) => react(db, 'alice', B, 'dislike'), 'deny', 'ok'],
    ['retract: like again removes the ballot and the +1', 'alice', (db) => react(db, 'alice', B, 'like'), 'deny', 'ok'],
    ['cast on a Canada Gazette item', 'bob', (db) => react(db, 'bob', G, 'dislike'), 'deny', 'ok'],
    ['read: owner reads their own ballot', 'alice', (db) => getDoc(doc(db, C, B, 'ballots', 'alice')), 'deny', 'ok'],
    ['read: anyone reads counts by id (the app query), signed out', null, (db) => R.fetchReactionCounts(F, db, [A, B, G]), 'deny', 'ok'],

    // ── tampering ──
    ['signed out: the app transaction is refused', null, (db) => react(db, 'mallory', A, 'like'), 'deny', 'deny'],
    ['Community Google account (google.com) cannot react', 'google.com:gina', (db) => react(db, 'gina', A, 'like'), 'deny', 'deny'],
    ['Community email-link account (password) cannot react', 'password:pat', (db) => react(db, 'pat', A, 'like'), 'deny', 'deny'],
    ['closed item: a new reaction is refused', 'bob', (db) => react(db, 'bob', CLOSED, 'concerned'), 'deny', 'deny'],
    ['closed item: retracting a ballot not yet deleted is refused (totals frozen)', 'erin', (db) => react(db, 'erin', CLOSED, 'like'), 'deny', 'deny'],
    ['closed item: switching is refused', 'erin', (db) => react(db, 'erin', CLOSED, 'dislike'), 'deny', 'deny'],
    ['closed item: a client cannot remove closed_at', 'erin', (db) => batch(db, (b) => {
      b.delete(doc(db, C, CLOSED, 'ballots', 'erin')); b.set(doc(db, C, CLOSED), { like: 1, concerned: 0, dislike: 1, updated: now() });
    }), 'deny', 'deny'],
    ['closed item: totals stay readable', null, (db) => R.fetchReactionCounts(F, db, [CLOSED]), 'deny', 'ok'],
    ['counter only: +1 without a ballot', 'mallory', (db) => counter(db, B, steps({ like: 1 })), 'deny', 'deny'],
    ['counter only: set totals outright', 'mallory', (db) => setDoc(doc(db, C, A), { like: 1000, concerned: 0, dislike: 0, updated: now() }), 'deny', 'deny'],
    ['ballot only: no counter change', 'mallory', (db) => setDoc(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }), 'deny', 'deny'],
    ['mismatch: ballot "like" with dislike +1', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, A), steps({ dislike: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['multi-step: ballot "like" with like +2', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, A), { ...steps({}), like: increment(2) }, { merge: true });
    }), 'deny', 'deny'],
    ['extra +1: ballot "like" with like +1 and concerned +1', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, A), steps({ like: 1, concerned: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['switch without the -1 (like -> dislike, dislike +1 only)', 'alice', (db) => batch(db, (b) => {
      b.update(doc(db, C, B, 'ballots', 'alice'), { reaction: 'dislike', updated: now() }); b.set(doc(db, C, B), steps({ dislike: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['retract the wrong counter (delete "like" ballot, dislike -1)', 'alice', (db) => batch(db, (b) => {
      b.delete(doc(db, C, B, 'ballots', 'alice')); b.set(doc(db, C, B), steps({ dislike: -1 }), { merge: true });
    }), 'deny', 'deny'],
    ['retract without the -1 (delete ballot only)', 'alice', (db) => deleteDoc(doc(db, C, B, 'ballots', 'alice')), 'deny', 'deny'],
    ['second +1 by the same visitor (ballot unchanged, like +1)', 'alice', (db) => batch(db, (b) => {
      b.update(doc(db, C, B, 'ballots', 'alice'), { reaction: 'like', updated: now() }); b.set(doc(db, C, B), steps({ like: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ["someone else's ballot: bob switches alice's reaction", 'bob', (db) => batch(db, (b) => {
      b.update(doc(db, C, B, 'ballots', 'alice'), { reaction: 'dislike', updated: now() }); b.set(doc(db, C, B), steps({ like: -1, dislike: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ["someone else's ballot: read", 'bob', (db) => getDoc(doc(db, C, B, 'ballots', 'alice')), 'deny', 'deny'],
    ['ballots are never listable', 'alice', (db) => getDocs(collection(db, C, B, 'ballots')), 'deny', 'deny'],
    ['unknown reaction ("love")', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'love', created: now(), updated: now() }); b.set(doc(db, C, A), { ...steps({}), love: increment(1) }, { merge: true });
    }), 'deny', 'deny'],
    ['personal data on the ballot (region field)', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', region: 'Ontario', created: now(), updated: now() }); b.set(doc(db, C, A), steps({ like: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['foreign field on the counter (country)', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, A), { ...steps({ like: 1 }), country: 'CA' }, { merge: true });
    }), 'deny', 'deny'],
    ['client-chosen ballot time (backdated "created")', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: past, updated: now() }); b.set(doc(db, C, A), steps({ like: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['client-chosen counter time', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, A, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, A), { ...steps({ like: 1 }), updated: past }, { merge: true });
    }), 'deny', 'deny'],
    ['switch that rewrites "created"', 'alice', (db) => batch(db, (b) => {
      b.set(doc(db, C, B, 'ballots', 'alice'), { reaction: 'dislike', created: now(), updated: now() }); b.set(doc(db, C, B), steps({ like: -1, dislike: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['legacy item id (news-alert-ca-…) is not reactable', 'mallory', (db) => batch(db, (b) => {
      b.set(doc(db, C, LEGACY, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, LEGACY), steps({ like: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['Royal Assent / bill id is not reactable', 'mallory', (db) => batch(db, (b) => {
      const id = 'royal_assent-C-10'; b.set(doc(db, C, id, 'ballots', 'mallory'), { reaction: 'like', created: now(), updated: now() }); b.set(doc(db, C, id), steps({ like: 1 }), { merge: true });
    }), 'deny', 'deny'],
    ['never below zero (retract a ballot whose count is already 0)', 'carol', (db) => react(db, 'carol', G, 'like'), 'deny', 'deny'],
    ['counters can never be deleted', 'alice', (db) => deleteDoc(doc(db, C, B)), 'deny', 'deny'],

    // ── outside the feature: unchanged from 1.2 ──
    ['official content stays read-only (news_alerts/ca-official-news write)', 'alice', (db) => setDoc(doc(db, 'news_alerts', 'ca-official-news'), { items: [1] }, { merge: true }), 'deny', 'deny'],
    ['official content stays readable', null, (db) => getDoc(doc(db, 'news_alerts', 'ca-official-news')), 'ok', 'ok'],
    ['legacy news_vote_counts behave as in 1.2 (merge write)', null, (db) => setDoc(doc(db, 'news_vote_counts', LEGACY), { newsId: LEGACY, country: 'CA', updated: now(), support: increment(1) }, { merge: true }), 'ok', 'ok'],
    ['legacy news_vote_counts country query (1.2 app read)', null, (db) => getDocs(query(collection(db, 'news_vote_counts'), where('country', '==', 'CA'))), 'ok', 'ok'],
    ['legacy news_votes create behaves as in 1.2', null, (db) => addDoc(collection(db, 'news_votes'), { newsId: LEGACY, voteType: 'support', userRegion: 'unknown', country: 'CA', timestamp: now() }), 'ok', 'ok'],
    ['legacy news_votes stay unreadable', null, (db) => getDocs(collection(db, 'news_votes')), 'deny', 'deny'],
    ['legacy news_vote_counts can never be deleted', null, (db) => deleteDoc(doc(db, 'news_vote_counts', LEGACY)), 'deny', 'deny'],
  ];

  async function runSuite(rules, label, column) {
    console.log(`\n== ${label}`);
    const testEnv = await initializeTestEnvironment({ projectId: 'demo-civic-rules', firestore: { rules } });
    /** 'uid' = anonymous identity; 'provider:uid' = another sign-in provider (Community accounts). */
    const ctxDb = (who) => {
      if (!who) return testEnv.unauthenticatedContext().firestore();
      const [provider, uid] = who.includes(':') ? who.split(':') : ['anonymous', who];
      return testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: provider } }).firestore();
    };
    const stored = async (fn) => { let v; await testEnv.withSecurityRulesDisabled(async (ctx) => { v = await fn(ctx.firestore()); }); return v; };
    const reset = async () => { await testEnv.clearFirestore(); await testEnv.withSecurityRulesDisabled(seed); };
    try {
      for (const c of cases) {
        const [name, uid, fn] = c;
        const expectation = c[column];
        await reset();
        try {
          if (expectation === 'ok') await assertSucceeds(fn(ctxDb(uid))); else await assertFails(fn(ctxDb(uid)));
          record(true, name);
        } catch (err) { record(false, `${name} (expected ${expectation})`, err); }
      }
      if (column !== 4) return;

      // Stored results of a full sequence through the app's transaction.
      const shape = async (name, fn) => { try { await reset(); await fn(); record(true, name); } catch (err) { record(false, name, err); } };
      const countsOf = (id) => stored(async (db) => { const s = await getDoc(doc(db, C, id)); return s.exists() ? s.data() : null; });
      const ballotOf = (id, uid) => stored(async (db) => { const s = await getDoc(doc(db, C, id, 'ballots', uid)); return s.exists() ? s.data() : null; });
      const expectCounts = (got, like, concerned, dislike) => {
        if (!got || got.like !== like || got.concerned !== concerned || got.dislike !== dislike) throw new Error(JSON.stringify(got));
        if (Object.keys(got).sort().join() !== 'concerned,dislike,like,updated' || !(got.updated instanceof Timestamp)) throw new Error(`fields ${Object.keys(got)}`);
      };
      await shape('sequence: cast like -> switch concerned -> switch dislike -> retract leaves 0/0/0 and no ballot', async () => {
        const db = ctxDb('dave');
        let r = await react(db, 'dave', A, 'like'); if (r.prev !== null || r.next !== 'like') throw new Error(JSON.stringify(r));
        expectCounts(await countsOf(A), 1, 0, 0);
        const first = await ballotOf(A, 'dave');
        if (!first || first.reaction !== 'like' || !(first.created instanceof Timestamp) || Object.keys(first).sort().join() !== 'created,reaction,updated') throw new Error(JSON.stringify(first));
        await react(db, 'dave', A, 'concerned'); expectCounts(await countsOf(A), 0, 1, 0);
        r = await react(db, 'dave', A, 'dislike'); if (r.prev !== 'concerned' || r.next !== 'dislike') throw new Error(JSON.stringify(r));
        expectCounts(await countsOf(A), 0, 0, 1);
        const later = await ballotOf(A, 'dave');
        if (!later.created.isEqual(first.created)) throw new Error('created changed on switch');
        r = await react(db, 'dave', A, 'dislike'); if (r.next !== null) throw new Error(JSON.stringify(r));
        expectCounts(await countsOf(A), 0, 0, 0);
        if (await ballotOf(A, 'dave')) throw new Error('ballot kept after retraction');
      });
      await shape('three visitors: counts are the sum of their ballots; a re-cast after retraction counts once', async () => {
        await react(ctxDb('u1'), 'u1', A, 'like'); await react(ctxDb('u2'), 'u2', A, 'like'); await react(ctxDb('u3'), 'u3', A, 'concerned');
        await react(ctxDb('u2'), 'u2', A, 'like'); await react(ctxDb('u2'), 'u2', A, 'dislike');
        expectCounts(await countsOf(A), 1, 1, 1);
      });
      await shape('the app count query returns stored counts and zeros for items nobody reacted to', async () => {
        const got = await R.fetchReactionCounts(F, ctxDb(null), [A, B, 'not-an-id']);
        if (JSON.stringify(got) !== JSON.stringify({ [A]: { like: 0, concerned: 0, dislike: 0 }, [B]: { like: 1, concerned: 0, dislike: 0 } })) throw new Error(JSON.stringify(got));
      });
      // ── concurrency: the invariant "each count = number of ballots holding that reaction, never negative" ──
      const ballotsOf = (id) => stored(async (db) => (await getDocs(collection(db, C, id, 'ballots'))).docs.map((d) => d.data().reaction));
      const invariant = async (id) => {
        const c = (await countsOf(id)) || { like: 0, concerned: 0, dislike: 0 };
        const b = await ballotsOf(id);
        for (const k of ['like', 'concerned', 'dislike']) {
          const n = b.filter((r) => r === k).length;
          if (!Number.isInteger(c[k]) || c[k] < 0 || c[k] !== n) throw new Error(`${k}: count ${c[k]}, ballots ${n} (${JSON.stringify(c)} / ${JSON.stringify(b)})`);
        }
        return { c, b };
      };
      await shape('concurrent: 12 visitors cast at the same moment on one item; all 12 counted, counts equal ballots', async () => {
        const kinds = ['like', 'concerned', 'dislike'];
        await Promise.all(Array.from({ length: 12 }, (_, i) => react(ctxDb(`p${i}`), `p${i}`, A, kinds[i % 3])));
        const { c, b } = await invariant(A);
        if (b.length !== 12 || c.like !== 4 || c.concerned !== 4 || c.dislike !== 4) throw new Error(JSON.stringify(c));
      });
      await shape('concurrent: one visitor in two tabs clicks Like at the same moment; one ballot at most, counts equal ballots', async () => {
        const r = await Promise.allSettled([react(ctxDb('twin'), 'twin', A, 'like'), react(ctxDb('twin'), 'twin', A, 'like')]);
        const { b } = await invariant(A);
        if (b.length > 1) throw new Error(`ballots ${b.length}`);
        if (r.every((x) => x.status === 'rejected')) throw new Error('both tabs failed');
      });
      await shape('concurrent: one visitor in two tabs switches (Concerned vs Dislike) from an existing Like; counts equal ballots', async () => {
        await Promise.allSettled([react(ctxDb('alice'), 'alice', B, 'concerned'), react(ctxDb('alice'), 'alice', B, 'dislike')]);
        const { b } = await invariant(B);
        if (b.length > 1) throw new Error(`ballots ${b.length}`);
      });
      await shape('concurrent: retract racing a switch by the same visitor never leaves a negative or orphan count', async () => {
        await Promise.allSettled([react(ctxDb('alice'), 'alice', B, 'like'), react(ctxDb('alice'), 'alice', B, 'dislike'), react(ctxDb('alice'), 'alice', B, 'like')]);
        await invariant(B);
      });
      await shape('concurrent, no transaction: two simultaneous hand-made casts by one visitor; exactly one accepted', async () => {
        const cast = () => { const db = ctxDb('racer'); return batch(db, (bt) => {
          bt.set(doc(db, C, A, 'ballots', 'racer'), { reaction: 'like', created: now(), updated: now() }); bt.set(doc(db, C, A), steps({ like: 1 }), { merge: true });
        }); };
        const r = await Promise.allSettled([cast(), cast()]);
        const ok = r.filter((x) => x.status === 'fulfilled').length;
        const { c } = await invariant(A);
        if (ok !== 1 || c.like !== 1) throw new Error(`accepted ${ok}, like ${c.like}`);
      });
      await shape('concurrent burst: 8 visitors × 5 random reactions each, all at once, on two items; counts equal ballots on both', async () => {
        let seedN = 7;
        const rnd = () => { seedN = (seedN * 1103515245 + 12345) % 2147483648; return seedN / 2147483648; };
        const kinds = ['like', 'concerned', 'dislike'];
        const ops = [];
        for (let u = 0; u < 8; u += 1) for (let j = 0; j < 5; j += 1) ops.push([`b${u}`, rnd() < 0.5 ? A : B, kinds[Math.floor(rnd() * 3)]]);
        await Promise.allSettled(ops.map(([uid, id, k]) => react(ctxDb(uid), uid, id, k)));
        await invariant(A);
        await invariant(B); // B was seeded with alice's like; still consistent
      });
      await shape('legacy votes are untouched by reactions', async () => {
        await react(ctxDb('alice'), 'alice', B, 'dislike');
        const legacy = await stored(async (db) => (await getDoc(doc(db, 'news_vote_counts', LEGACY))).data());
        if (legacy.support !== 0 || legacy.oppose !== 0 || legacy.concerned !== 0) throw new Error(JSON.stringify(legacy));
      });
    } finally { await testEnv.cleanup(); }
  }

  await runSuite(CURRENT, 'CURRENT rules (deployed 1.2): reactions are inert', 3);
  await runSuite(PROPOSED, 'PROPOSED rules (1.2 + Canadian news reactions)', 4);
}

(async () => {
  staticChecks();
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('\nFIRESTORE_EMULATOR_HOST is not set: run the emulator suites with `npm run test:rules:reactions`. Only the static checks ran.');
    process.exit(1);
  }
  await emulatorSuites();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
