/**
 * Retention clean-up and deletion requests for Canadian news reactions (ca_news_reactions). Admin SDK; runs by hand
 * (the Spark plan has no Cloud Functions). No schedule exists: a monthly run is a manual step until one is approved.
 *
 * PROPOSED retention (pending owner / legal approval; mirrors REACTIONS_RETENTION in src/utils/caNewsReactions.js and
 * CV-POL-001 §12):
 *   - an item is CLOSED when it has left the official news page (no longer in news_alerts/ca-official-news) or is
 *     RETENTION.closeAfterDays old, whichever is first: one transaction reads every ballot, records daily totals without
 *     identifiers (by_day, from each ballot's server time) and sets closed_at, after which the rules refuse every client
 *     write to the item; then its ballots are deleted. The totals are never changed by closing.
 *   - anonymous Firebase Authentication accounts (no provider, email or phone) with no activity for
 *     RETENTION.accountInactiveDays are deleted. Their ballots are gone by then (an account last active at T reacted
 *     only to items published before T, which close by T + closeAfterDays + one monthly cycle).
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/ca-news-reactions-retention.cjs [--report-dir=<dir>]
 *       Read only: the news document (1 read), every counter, the ballots of items to close, the Auth account list
 *       (Auth API, not Firestore). Saves reactions-retention-plan.json and prints its SHA-256. Nothing is written.
 *   node engine/ca-news-reactions-retention.cjs --forget=<identifier> [--report-dir=<dir>]
 *       Read only: the plan for a deletion request (that identifier's ballots on open items, and its account).
 *   node engine/ca-news-reactions-retention.cjs --apply --plan=<file> --approved-sha256=<hash>
 *       Carries out exactly the reviewed plan (at most 72 hours old, same project), re-checking each step: an item
 *       whose counter changed since the plan, or an account that is no longer anonymous or inactive, is skipped.
 *       A deletion request removes each ballot and subtracts it from an open item's totals in one transaction
 *       (a closed item's totals are final aggregates and stay), then deletes the anonymous account.
 *
 * Plans name identifiers: keep them out of git (the default report directory is the system temp folder) and delete
 * them after use. Ballots are never backed up: deleting them is the purpose.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const COLLECTION = 'ca_news_reactions';
const BALLOTS = 'ballots';
const NEWS = { collection: 'news_alerts', doc: 'ca-official-news' };
const KINDS = Object.freeze(['like', 'concerned', 'dislike']);
const RETENTION = Object.freeze({ closeAfterDays: 180, accountInactiveDays: 270 });
const MIN_NEWS_ITEMS = 50;
const PLAN_MAX_AGE_MS = 72 * 3600 * 1000;
const BATCH = 400;
const DAY = 24 * 3600 * 1000;
const ITEM_ID = /^(canada_ca|pmo|canada_gazette)-[0-9a-f]{16}$/;
const UID = /^[A-Za-z0-9]{20,128}$/;

const millis = (t) => (t == null ? null : typeof t.toMillis === 'function' ? t.toMillis() : Number.isFinite(Date.parse(t)) ? Date.parse(t) : null);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const planHash = (plan) => sha256(JSON.stringify(plan));

function parseArgs(argv) {
  const out = { apply: false, plan: null, approvedSha256: null, forget: null, reportDir: null };
  const seen = new Set();
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.has(key)) throw new Error(`argument given twice: ${key}`);
    seen.add(key);
    const val = a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
    if (a === '--apply') out.apply = true;
    else if (key === '--plan' && val) out.plan = path.resolve(val);
    else if (key === '--approved-sha256' && /^[0-9a-f]{64}$/.test(val)) out.approvedSha256 = val;
    else if (key === '--forget' && UID.test(val)) out.forget = val;
    else if (key === '--report-dir' && val) out.reportDir = path.resolve(val);
    else throw new Error(`unsupported argument "${a}" (allowed: --apply, --plan=<file>, --approved-sha256=<64 hex>, --forget=<identifier>, --report-dir=<dir>)`);
  }
  if (out.apply && (!out.plan || !out.approvedSha256)) throw new Error('--apply needs --plan and --approved-sha256');
  if (!out.apply && (out.plan || out.approvedSha256)) throw new Error('--plan and --approved-sha256 are only meaningful with --apply');
  if (out.apply && out.forget) throw new Error('--forget makes a plan; apply that plan with --apply --plan');
  return out;
}

/** An anonymous Firebase Authentication account: no sign-in provider, email or phone number. */
const isAnonymousUser = (u) => !!u && (!u.providerData || u.providerData.length === 0) && !u.email && !u.phoneNumber;
const lastActive = (u) => Math.max(...[u.metadata && u.metadata.creationTime, u.metadata && u.metadata.lastSignInTime, u.metadata && u.metadata.lastRefreshTime]
  .map((t) => (t ? Date.parse(t) : NaN)).filter(Number.isFinite), 0);

/** Daily totals without identifiers, by the UTC date of each ballot's last server time. */
function byDay(ballots) {
  const out = {};
  for (const b of ballots) {
    if (!KINDS.includes(b.reaction)) continue;
    const t = millis(b.updated) ?? millis(b.created);
    if (t == null) continue;
    const d = new Date(t).toISOString().slice(0, 10);
    out[d] = out[d] || { like: 0, concerned: 0, dislike: 0 };
    out[d][b.reaction] += 1;
  }
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}

/**
 * Pure: which items to close, which closed items still hold ballots, which anonymous accounts to delete.
 * @param {{ newsItems: {id: string, published_date: string}[], counters: {id: string, updated: number|null, closed: boolean, ballots: number}[], users: object[], now: Date }} o
 */
function planRetention({ newsItems, counters, users, now, retention = RETENTION, project }) {
  if (!Array.isArray(newsItems) || newsItems.length < MIN_NEWS_ITEMS) throw new Error(`the official news document has ${newsItems ? newsItems.length : 'no'} items (at least ${MIN_NEWS_ITEMS} expected); nothing planned`);
  const published = new Map(newsItems.map((i) => [i.id, i.published_date]));
  const cutoffDate = new Date(now.getTime() - retention.closeAfterDays * DAY).toISOString().slice(0, 10);
  const close = [];
  const finish = [];
  for (const c of [...counters].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!ITEM_ID.test(c.id)) continue;
    if (c.closed) { if (c.ballots > 0) finish.push({ id: c.id, ballots: c.ballots }); continue; }
    const p = published.get(c.id);
    const reason = p === undefined ? 'left_page' : p < cutoffDate ? 'age' : null;
    if (reason) close.push({ id: c.id, reason, published_date: p || null, counter_updated_ms: c.updated, ballots: c.ballots });
  }
  const accountCutoff = now.getTime() - retention.accountInactiveDays * DAY;
  const accounts = users.filter(isAnonymousUser).map((u) => ({ uid: u.uid, last_active_ms: lastActive(u) }))
    .filter((u) => u.last_active_ms < accountCutoff).sort((a, b) => a.uid.localeCompare(b.uid));
  return { kind: 'retention', project, created_at: now.toISOString(), retention: { ...retention }, close, finish, delete_accounts: accounts };
}

/** Pure: a deletion request for one identifier. */
function planForget({ uid, ballots, user, now, project }) {
  return {
    kind: 'forget', project, created_at: now.toISOString(), uid,
    ballots: [...ballots].sort((a, b) => a.id.localeCompare(b.id)).map((b) => ({ id: b.id, reaction: b.reaction, closed: !!b.closed })),
    account: user ? { exists: true, anonymous: isAnonymousUser(user) } : { exists: false, anonymous: false },
  };
}

async function readCounters(db) {
  const snap = await db.collection(COLLECTION).get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
}

async function listAllUsers(auth) {
  const users = [];
  let token;
  do {
    const page = await auth.listUsers(1000, token);
    users.push(...page.users);
    token = page.pageToken;
  } while (token);
  return users;
}

async function buildRetentionPlan({ db, auth, now, project }) {
  const news = await db.collection(NEWS.collection).doc(NEWS.doc).get();
  const newsItems = news.exists && Array.isArray(news.data().items) ? news.data().items.map((i) => ({ id: i.id, published_date: i.published_date })) : [];
  const counters = [];
  for (const { id, data } of await readCounters(db)) {
    const closed = data.closed_at != null;
    // Ballot counts only where needed: items that may close, and closed items (leftovers after an interrupted run).
    const ballots = (await db.collection(COLLECTION).doc(id).collection(BALLOTS).count().get()).data().count;
    counters.push({ id, updated: millis(data.updated), closed, ballots });
  }
  return planRetention({ newsItems, counters, users: await listAllUsers(auth), now, project });
}

async function buildForgetPlan({ db, auth, uid, now, project }) {
  const open = (await readCounters(db)).filter(({ id }) => ITEM_ID.test(id));
  const refs = open.map(({ id }) => db.collection(COLLECTION).doc(id).collection(BALLOTS).doc(uid));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const ballots = snaps.map((s, i) => (s.exists ? { id: open[i].id, reaction: s.data().reaction, closed: open[i].data.closed_at != null } : null)).filter(Boolean);
  let user = null;
  try { user = await auth.getUser(uid); } catch (e) { if (!/user-not-found/.test(String(e && (e.code || e.message)))) throw e; }
  return planForget({ uid, ballots, user, now, project });
}

async function deleteBallots(db, itemId) {
  let deleted = 0;
  for (;;) {
    const snap = await db.collection(COLLECTION).doc(itemId).collection(BALLOTS).limit(BATCH).get();
    if (snap.empty) return deleted;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
  }
}

async function applyRetention({ db, auth, FieldValue, plan, now }) {
  const r = { closed: [], skipped: [], ballots_deleted: 0, warnings: [], accounts_deleted: 0, accounts_skipped: 0 };
  for (const item of plan.close) {
    const ref = db.collection(COLLECTION).doc(item.id);
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return 'missing';
      const data = snap.data();
      if (data.closed_at != null) return 'already-closed';
      if (millis(data.updated) !== item.counter_updated_ms) return 'changed-since-plan';
      const ballots = (await tx.get(ref.collection(BALLOTS))).docs.map((d) => d.data());
      const days = byDay(ballots);
      const sums = Object.fromEntries(KINDS.map((k) => [k, ballots.filter((b) => b.reaction === k).length]));
      if (KINDS.some((k) => (data[k] || 0) !== sums[k])) r.warnings.push(`${item.id}: totals ${KINDS.map((k) => data[k] || 0).join('/')} differ from its ballots ${KINDS.map((k) => sums[k]).join('/')}; totals kept as stored`);
      tx.update(ref, { closed_at: FieldValue.serverTimestamp(), by_day: days });
      return 'closed';
    });
    if (outcome === 'closed' || outcome === 'already-closed') {
      r.ballots_deleted += await deleteBallots(db, item.id);
      r.closed.push(item.id);
    } else r.skipped.push({ id: item.id, why: outcome });
  }
  for (const item of plan.finish) {
    const snap = await db.collection(COLLECTION).doc(item.id).get();
    if (snap.exists && snap.data().closed_at != null) r.ballots_deleted += await deleteBallots(db, item.id);
    else r.skipped.push({ id: item.id, why: 'not-closed' });
  }
  const cutoff = now.getTime() - plan.retention.accountInactiveDays * DAY;
  const confirmed = [];
  for (const a of plan.delete_accounts) {
    let u = null;
    try { u = await auth.getUser(a.uid); } catch (_) { u = null; }
    if (u && isAnonymousUser(u) && lastActive(u) < cutoff) confirmed.push(a.uid);
    else r.accounts_skipped += 1;
  }
  for (let i = 0; i < confirmed.length; i += 1000) {
    const res = await auth.deleteUsers(confirmed.slice(i, i + 1000));
    r.accounts_deleted += res.successCount;
    if (res.failureCount) r.warnings.push(`${res.failureCount} account deletions failed`);
  }
  return r;
}

async function applyForget({ db, auth, FieldValue, plan }) {
  const r = { ballots_deleted: 0, totals_adjusted: 0, skipped: [], account_deleted: false };
  for (const b of plan.ballots) {
    const ref = db.collection(COLLECTION).doc(b.id);
    const ballotRef = ref.collection(BALLOTS).doc(plan.uid);
    const outcome = await db.runTransaction(async (tx) => {
      const [counter, ballot] = await Promise.all([tx.get(ref), tx.get(ballotRef)]);
      if (!ballot.exists) return 'no-ballot';
      const reaction = ballot.data().reaction;
      tx.delete(ballotRef);
      if (counter.exists && counter.data().closed_at == null && KINDS.includes(reaction) && (counter.data()[reaction] || 0) > 0) {
        tx.update(ref, { [reaction]: FieldValue.increment(-1), updated: FieldValue.serverTimestamp() });
        return 'adjusted';
      }
      return 'deleted';
    });
    if (outcome === 'no-ballot') r.skipped.push({ id: b.id, why: outcome });
    else { r.ballots_deleted += 1; if (outcome === 'adjusted') r.totals_adjusted += 1; }
  }
  if (plan.account.exists) {
    let u = null;
    try { u = await auth.getUser(plan.uid); } catch (_) { u = null; }
    if (u && isAnonymousUser(u)) { await auth.deleteUser(plan.uid); r.account_deleted = true; }
  }
  return r;
}

function loadPlan(file, { now, approvedSha256, project }) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (planHash(plan) !== approvedSha256) throw new Error('the plan file does not have the approved SHA-256; nothing written');
  if (!plan || !['retention', 'forget'].includes(plan.kind)) throw new Error('not a reactions retention plan');
  if (plan.project !== project) throw new Error(`the plan is for project ${plan.project}, not ${project}`);
  const at = Date.parse(plan.created_at);
  if (!Number.isFinite(at) || now.getTime() - at > PLAN_MAX_AGE_MS || at > now.getTime() + 60000) throw new Error('the plan is more than 72 hours old; make a new one');
  return plan;
}

async function run({ args, now = new Date(), io, log = console.log }) {
  const project = await io.verifyProject();
  const reportDir = args.reportDir || path.join(os.tmpdir(), 'cv-reactions-retention');
  if (args.apply) {
    const plan = loadPlan(args.plan, { now, approvedSha256: args.approvedSha256, project });
    const res = plan.kind === 'retention' ? await applyRetention({ ...io, plan, now }) : await applyForget({ ...io, plan });
    log(JSON.stringify({ applied: plan.kind, plan_sha256: args.approvedSha256, ...res }, null, 2));
    return res;
  }
  const plan = args.forget ? await buildForgetPlan({ ...io, uid: args.forget, now, project }) : await buildRetentionPlan({ ...io, now, project });
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `reactions-${plan.kind}-plan.json`);
  fs.writeFileSync(file, JSON.stringify(plan));
  const summary = plan.kind === 'retention'
    ? { close: plan.close.length, finish: plan.finish.length, ballots: plan.close.reduce((n, c) => n + c.ballots, 0), delete_accounts: plan.delete_accounts.length }
    : { ballots: plan.ballots.length, account: plan.account };
  log(JSON.stringify({ plan: file, plan_sha256: planHash(plan), ...summary }, null, 2));
  return plan;
}

if (require.main === module) {
  (async () => {
    const args = parseArgs(process.argv.slice(2));
    const { tryGetFirestore } = require('./firebase-admin-init.cjs');
    const db = tryGetFirestore();
    if (!db) throw new Error('no Firebase credentials');
    const admin = require('firebase-admin');
    const { FieldValue } = require('firebase-admin/firestore');
    const io = { db, auth: admin.auth(), FieldValue, verifyProject: () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject() };
    await run({ args, io });
  })().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
}

module.exports = { RETENTION, MIN_NEWS_ITEMS, PLAN_MAX_AGE_MS, parseArgs, isAnonymousUser, lastActive, byDay, planRetention, planForget, planHash, loadPlan, buildRetentionPlan, buildForgetPlan, applyRetention, applyForget, run };
