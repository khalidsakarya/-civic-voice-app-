/**
 * Hermetic tests for engine/check-rules-readiness.cjs (fake fetch; no network, no Firestore) and for the integrity of the
 * rules proposal files (frozen baseline, proposal differs from it only where intended).
 *
 * Usage: node engine/test-rules-readiness.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('./check-rules-readiness.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const doc = (n) => ({ document: { name: `projects/p/databases/(default)/documents/bills/x${n}` } });
/** A fake Firestore REST that behaves like the baseline rules (permissive) or the proposal (restrictive). */
function fakeFirestore(mode, { official = 205 } = {}) {
  const proposed = mode === 'proposed';
  return async (url, init = {}) => {
    const u = String(url);
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (init.method === 'POST' && u.endsWith(':runQuery')) {
      const q = JSON.parse(init.body).structuredQuery;
      const w = q.where;
      const filters = w.compositeFilter ? w.compositeFilter.filters.map((f) => f.fieldFilter) : [w.fieldFilter];
      const f = Object.fromEntries(filters.map((x) => [x.field.fieldPath, x.value.stringValue]));
      if (f.country === 'CA' && f.officialSource === 'legisinfo') return json(200, Array.from({ length: official }, (_, i) => doc(i)));
      if (['US', 'UK', 'AU'].includes(f.jurisdiction)) return json(200, [doc(1)]);
      if (f.jurisdiction === 'CA') return proposed ? json(403, {}) : json(200, Array.from({ length: official + 31 }, (_, i) => doc(i)));
      if (f.country === 'CA') return proposed ? json(403, {}) : json(200, Array.from({ length: 30 }, (_, i) => doc(i)));
    }
    if (u.includes('/vote_counts')) return json(200, {});
    if (u.endsWith('/bills/legisinfo-45-1-c-5')) return json(200, {});
    if (u.endsWith('/bills/ca-bill-c2-2025')) return proposed ? json(403, {}) : json(200, {});
    if (u.includes('/citizen_votes')) return json(403, {});
    throw new Error(`unexpected ${u}`);
  };
}
const byName = (res) => Object.fromEntries(res.map((r) => [r.name, r.ok]));

test('pre-deployment against baseline-like behaviour: everything passes', async () => {
  const res = await R.probe({ phase: 'pre', fetchImpl: fakeFirestore('baseline') });
  assert.ok(res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok)));
});
test('post-deployment against proposal-like behaviour: everything passes', async () => {
  const res = await R.probe({ phase: 'post', fetchImpl: fakeFirestore('proposed') });
  assert.ok(res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok)));
});
test('post-deployment against baseline behaviour fails (the restrictions are not in effect)', async () => {
  const res = await R.probe({ phase: 'post', fetchImpl: fakeFirestore('baseline') });
  assert.strictEqual(res.filter((r) => !r.ok).length, 3);
});
test('pre-deployment fails if the official bills are missing or fewer than expected', async () => {
  const res = await R.probe({ phase: 'pre', fetchImpl: fakeFirestore('baseline', { official: 204 }) });
  assert.strictEqual(byName(res)['app query for official Canadian bills returns all bills'], false);
});
test('a broken proposal that blocks the whole bills list or vote_counts is detected in post', async () => {
  const blocked = async (url, init = {}) => { const r = await fakeFirestore('proposed')(url, init); if (String(url).includes('/vote_counts')) return { ok: false, status: 403, json: async () => ({}) }; return r; };
  const res = await R.probe({ phase: 'post', fetchImpl: blocked });
  assert.strictEqual(byName(res)['vote_counts list (app start-up read) still works'], false);
});
test('live-ruleset comparison: baseline must match in pre; proposal must match in post (banner lines ignored)', async () => {
  // Normalise first: on a Windows checkout (autocrlf) these files already contain CRLF.
  const lf = (t) => t.split('\r\n').join('\n');
  const baseline = lf(fs.readFileSync(R.BASELINE, 'utf8'));
  const proposed = lf(fs.readFileSync(R.PROPOSED, 'utf8'));
  const pre = await R.probe({ phase: 'pre', fetchImpl: fakeFirestore('baseline'), liveRules: { live: baseline.split('\n').join('\r\n'), name: 'abc' } });
  assert.ok(pre.every((r) => r.ok));
  const preDrift = await R.probe({ phase: 'pre', fetchImpl: fakeFirestore('baseline'), liveRules: { live: baseline + '\n// edited in the console\n', name: 'abc' } });
  assert.strictEqual(preDrift.filter((r) => !r.ok).length, 1);
  const promoted = proposed.replace('1.1 PROPOSAL (NOT DEPLOYED)', '1.1 (deployed)');
  const post = await R.probe({ phase: 'post', fetchImpl: fakeFirestore('proposed'), liveRules: { live: promoted, name: 'def' } });
  assert.ok(post.every((r) => r.ok));
  const postDrift = await R.probe({ phase: 'post', fetchImpl: fakeFirestore('proposed'), liveRules: { live: proposed.replace('allow write: if false;', 'allow write: if true;'), name: 'def' } });
  assert.strictEqual(postDrift.filter((r) => !r.ok).length, 1);
});
test('arguments are strict', () => {
  assert.throws(() => R.parseArgs([]), /--phase/);
  assert.throws(() => R.parseArgs(['--phase=maybe']), /--phase/);
  assert.throws(() => R.parseArgs(['--phase=pre', '--deploy']), /unsupported/);
  assert.deepStrictEqual(R.parseArgs(['--phase=post', '--live-rules']), { phase: 'post', liveRules: true });
});
test('the checker only reads: no write verbs, no deploy, no Admin writes', () => {
  const src = fs.readFileSync(path.join(__dirname, 'check-rules-readiness.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  // (`.update(` is deliberately not listed: the crypto hash uses it.)
  assert.ok(!/method:\s*'(PUT|PATCH|DELETE)'|\.set\(|\.create\(|\.delete\(|\.collection\(|\.doc\(|releaseFirestoreRuleset|createRuleset|firebase deploy/.test(src));
  assert.ok((src.match(/method:\s*'POST'/g) || []).length === 1, 'the single POST is the read-only runQuery');
});

// ── integrity of the proposal files ───────────────────────────────────────────────────────────────────
test('the proposal differs from the frozen baseline only in the three intended places (plus the banner)', () => {
  const norm = (t) => t.split('\r\n').join('\n').split('\n');
  const a = norm(fs.readFileSync(R.BASELINE, 'utf8'));
  const b = norm(fs.readFileSync(R.PROPOSED, 'utf8'));
  // Simple line diff: collect the added/removed lines by multiset difference.
  const count = (arr) => arr.reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
  const ca = count(a); const cb = count(b);
  const removed = []; const added = [];
  for (const [l, n] of ca) { const d = n - (cb.get(l) || 0); for (let i = 0; i < d; i += 1) removed.push(l); }
  for (const [l, n] of cb) { const d = n - (ca.get(l) || 0); for (let i = 0; i < d; i += 1) added.push(l); }
  assert.strictEqual(removed.length, 5, `removed: ${removed.join(' | ')}`);
  assert.ok(removed.some((l) => /Version: 1\.0/.test(l)));
  assert.ok(removed.some((l) => /country\s+is string;$/.test(l.trim())), 'the citizen_votes create clause gains one more condition');
  assert.ok(removed.some((l) => /match \/bills\/\{docId\}/.test(l)));
  assert.ok(removed.filter((l) => /allow (create|update): if true;/.test(l)).length === 2);
  const addedCode = added.filter((l) => l.trim() && !/^\s*\/\//.test(l));
  assert.strictEqual(addedCode.length, 10, `added code: ${addedCode.join(' | ')}`);
  // Nothing else about the file's collections changed.
  assert.deepStrictEqual(a.filter((l) => /^\s*match \//.test(l)).filter((l) => !/\/bills\//.test(l)), b.filter((l) => /^\s*match \//.test(l)).filter((l) => !/\/bills\//.test(l)));
});
test('the frozen baseline equals the repo firestore.rules as long as rules have not been promoted (ignoring line endings)', () => {
  const norm = (t) => R.sha(t);
  const baseline = norm(fs.readFileSync(R.BASELINE, 'utf8'));
  const repo = norm(fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8'));
  const proposed = norm(fs.readFileSync(R.PROPOSED, 'utf8'));
  // 1.2 (ministers) is the reviewed docs/firestore-rules-proposal/ministers proposal; engine/test-ministry-roster.cjs pins it.
  const ministers = R.stripBanner(fs.readFileSync(path.join(__dirname, '..', 'docs', 'firestore-rules-proposal', 'ministers', 'firestore.rules.ministers-proposed'), 'utf8'));
  // 1.2.1 is the reviewed docs/firestore-rules-proposal/news-reactions proposal; engine/test-firestore-rules-news-reactions.cjs pins it.
  const reactions = R.stripBanner(fs.readFileSync(path.join(__dirname, '..', 'docs', 'firestore-rules-proposal', 'news-reactions', 'firestore.rules.reactions-proposed'), 'utf8'));
  const repoRules = R.stripBanner(fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8'));
  assert.ok(repo === baseline || repoRules === R.stripBanner(fs.readFileSync(R.PROPOSED, 'utf8')) || repoRules === ministers || repoRules === reactions, 'firestore.rules must be the deployed baseline, the promoted 1.1 proposal, the promoted 1.2 ministers proposal or the promoted 1.2.1 news-reactions proposal');
  assert.notStrictEqual(baseline, proposed);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fakes only; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
