/**
 * Retention clean-up and verified deletion requests for Canadian news reactions (ca_news_reactions). Admin SDK; runs
 * by hand (the Spark plan has no Cloud Functions, and no schedule exists).
 *
 * PROPOSED retention (pending owner / legal approval; deadlines mirror REACTIONS_RETENTION in
 * src/utils/caNewsReactions.js and CV-POL-001 §12):
 *   - DEADLINES: a ballot is deleted no later than ballotDeadlineDays after its item's publication; an anonymous account
 *     no later than accountDeadlineDays after its last activity.
 *   - A manual run happens at most every SCHEDULE.maxRunIntervalDays and its plan is applied within
 *     SCHEDULE.planMaxAgeDays, so the script acts EARLIER than each deadline by that margin (closeAfterDays,
 *     accountInactiveDays below). A missed or late run can still exceed a deadline: the plan reports such items as
 *     overdue and warns when the last clean-up is older than the run interval.
 *   - An item is CLOSED when it has left the official news page (no longer in news_alerts/ca-official-news) or reaches
 *     closeAfterDays: one transaction re-reads every ballot, checks that the stored totals equal the ballots, records
 *     by_day and sets closed_at (after which the rules refuse every client write); then its ballots are deleted.
 *     by_day is a breakdown of the FINAL surviving ballots by the UTC date of each ballot's last change. It is NOT a
 *     daily history: earlier reactions that were switched or removed are not in it, and a ballot cast in May and
 *     switched in June counts only in June. Real trends need periodic aggregate snapshots (a later version).
 *   - If an item's totals disagree with its ballots, NOTHING is done to it: the plan lists it under "inconsistent" with
 *     both sets of numbers, and apply re-checks in the transaction and skips it. It stays open with its ballots until
 *     the cause is investigated and a correction is separately approved.
 *   - Anonymous Firebase Authentication accounts (no provider, email or phone) inactive for accountInactiveDays are
 *     deleted after a re-check. Community accounts are never touched.
 *
 * DELETION REQUESTS need proof of control of the anonymous identity, not just its identifier: a request record
 * ca_news_reaction_requests/{uid} = { type: 'delete', created } that only a browser signed in as that anonymous identity
 * can create (PROPOSED rules and UI, not built or deployed; see docs/ca-news-reactions.md). Without such a record
 * --forget refuses to plan anything.
 *
 * CHECK BY DEFAULT. Modes (anything else is refused):
 *   node engine/ca-news-reactions-retention.cjs [--report-dir=<dir>]
 *       Read only: the news document (1 read), every counter, per-reaction ballot counts of items due to close, a ballot
 *       count of closed items, and the Auth account list. Saves the plan and prints its SHA-256.
 *   node engine/ca-news-reactions-retention.cjs --forget=<identifier> [--report-dir=<dir>]
 *       Read only: the plan for a VERIFIED deletion request (refused without the request record).
 *   node engine/ca-news-reactions-retention.cjs --apply --plan=<file> --approved-sha256=<hash>
 *       Carries out exactly the reviewed plan (at most 72 hours old, same project), re-checking each step.
 *
 * Plans name identifiers: keep them out of git (default: the system temp folder) and delete them after use. Ballots are
 * never backed up: deleting them is the purpose.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const COLLECTION = 'ca_news_reactions';
const BALLOTS = 'ballots';
const REQUESTS = 'ca_news_reaction_requests';
const NEWS = { collection: 'news_alerts', doc: 'ca-official-news' };
const KINDS = Object.freeze(['like', 'concerned', 'dislike']);
/** The proposed deadlines (what the Privacy Policy promises). */
const DEADLINES = Object.freeze({ ballotDeadlineDays: 180, accountDeadlineDays: 270 });
/** The operating assumption that turns deadlines into action thresholds. */
const SCHEDULE = Object.freeze({ maxRunIntervalDays: 31, planMaxAgeDays: 3 });
const MARGIN_DAYS = SCHEDULE.maxRunIntervalDays + SCHEDULE.planMaxAgeDays;
const RETENTION = Object.freeze({
  ...DEADLINES,
  closeAfterDays: DEADLINES.ballotDeadlineDays - MARGIN_DAYS,
  accountInactiveDays: DEADLINES.accountDeadlineDays - MARGIN_DAYS,
});
const BY_DAY_BASIS = 'final_ballots_by_last_change_date';
const REQUEST_MAX_AGE_DAYS = 30;
const MIN_NEWS_ITEMS = 50;
const PLAN_MAX_AGE_MS = SCHEDULE.planMaxAgeDays * 24 * 3600 * 1000;
const BATCH = 400;
const DAY = 24 * 3600 * 1000;
const ITEM_ID = /^(canada_ca|pmo|canada_gazette)-[0-9a-f]{16}$/;
const UID = /^[A-Za-z0-9]{20,128}$/;

const millis = (t) => (t == null ? null : typeof t.toMillis === 'function' ? t.toMillis() : Number.isFinite(Date.parse(t)) ? Date.parse(t) : null);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const planHash = (plan) => sha256(JSON.stringify(plan));
const totalsOf = (data) => Object.fromEntries(KINDS.map((k) => [k, Number.isInteger(data && data[k]) ? data[k] : 0]));
const sameCounts = (a, b) => KINDS.every((k) => a[k] === b[k]);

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

/**
 * The final surviving ballots grouped by the UTC date of each ballot's last change (BY_DAY_BASIS). Not a daily
 * history: switched or removed reactions are not in it, and a switched ballot counts only on its last date.
 */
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

/** Pure: which items are due to close and which counters disagree with their ballots. */
function dueToClose({ newsItems, counters, now, retention = RETENTION }) {
  if (!Array.isArray(newsItems) || newsItems.length < MIN_NEWS_ITEMS) throw new Error(`the official news document has ${newsItems ? newsItems.length : 'no'} items (at least ${MIN_NEWS_ITEMS} expected); nothing planned`);
  const published = new Map(newsItems.map((i) => [i.id, i.published_date]));
  const day = (n) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10);
  const closeCut = day(retention.closeAfterDays);
  const deadlineCut = day(retention.ballotDeadlineDays);
  return counters.filter((c) => ITEM_ID.test(c.id) && !c.closed).map((c) => {
    const p = published.get(c.id);
    const reason = p === undefined ? 'left_page' : p < closeCut ? 'age' : null;
    return reason && { id: c.id, reason, published_date: p || null, overdue: !!p && p < deadlineCut };
  }).filter(Boolean);
}

/**
 * Pure: the retention plan. `counters` carry { id, updated, closed, closed_at, totals, ballots (per reaction, for items
 * due to close), ballot_count (closed items) }.
 */
function planRetention({ newsItems, counters, users, now, retention = RETENTION, project }) {
  const due = new Map(dueToClose({ newsItems, counters, now, retention }).map((d) => [d.id, d]));
  const close = [];
  const inconsistent = [];
  const finish = [];
  for (const c of [...counters].sort((a, b) => a.id.localeCompare(b.id))) {
    if (c.closed) { if (c.ballot_count > 0) finish.push({ id: c.id, ballots: c.ballot_count }); continue; }
    const d = due.get(c.id);
    if (!d) continue;
    const entry = { ...d, counter_updated_ms: c.updated, totals: c.totals, ballots: c.ballots };
    (sameCounts(c.totals, c.ballots) ? close : inconsistent).push(entry);
  }
  const warnings = [];
  const lastRun = Math.max(0, ...counters.map((c) => c.closed_at || 0));
  if (lastRun && now.getTime() - lastRun > SCHEDULE.maxRunIntervalDays * DAY) warnings.push(`the last clean-up closed an item on ${new Date(lastRun).toISOString().slice(0, 10)}, more than ${SCHEDULE.maxRunIntervalDays} days ago: deadlines may have been missed`);
  const overdue = close.concat(inconsistent).filter((c) => c.overdue).map((c) => c.id);
  if (overdue.length) warnings.push(`${overdue.length} item(s) are past the ${retention.ballotDeadlineDays}-day ballot deadline`);
  if (inconsistent.length) warnings.push(`${inconsistent.length} item(s) have totals that differ from their ballots: NOT closed and NOT deleted; investigate before any correction`);
  const accountCutoff = now.getTime() - retention.accountInactiveDays * DAY;
  const accountDeadline = now.getTime() - retention.accountDeadlineDays * DAY;
  const accounts = users.filter(isAnonymousUser).map((u) => ({ uid: u.uid, last_active_ms: lastActive(u) }))
    .filter((u) => u.last_active_ms < accountCutoff).sort((a, b) => a.uid.localeCompare(b.uid));
  const overdueAccounts = accounts.filter((a) => a.last_active_ms < accountDeadline).length;
  if (overdueAccounts) warnings.push(`${overdueAccounts} anonymous account(s) are past the ${retention.accountDeadlineDays}-day deadline`);
  return { kind: 'retention', project, created_at: now.toISOString(), retention: { ...retention }, schedule: { ...SCHEDULE }, close, inconsistent, finish, delete_accounts: accounts, overdue_items: overdue, warnings };
}

/** A deletion request record is valid when it has exactly { type: 'delete', created } and is recent. */
function checkRequest(data, now) {
  if (!data) return 'no verified deletion request record for this identifier (possession of an identifier is not authorization)';
  const keys = Object.keys(data).sort().join(',');
  if (keys !== 'created,type' || data.type !== 'delete') return 'the request record does not have the expected shape';
  const t = millis(data.created);
  if (t == null || now.getTime() - t > REQUEST_MAX_AGE_DAYS * DAY || t > now.getTime() + 60000) return `the request record is not from the last ${REQUEST_MAX_AGE_DAYS} days`;
  return null;
}

/** Pure: a verified deletion request for one identifier. */
function planForget({ uid, ballots, user, request, now, project }) {
  return {
    kind: 'forget', project, created_at: now.toISOString(), uid, request_created_ms: millis(request.created),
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

async function ballotCounts(db, id) {
  const col = db.collection(COLLECTION).doc(id).collection(BALLOTS);
  const out = {};
  for (const k of KINDS) out[k] = (await col.where('reaction', '==', k).count().get()).data().count;
  return out;
}

async function buildRetentionPlan({ db, auth, now, project }) {
  const news = await db.collection(NEWS.collection).doc(NEWS.doc).get();
  const newsItems = news.exists && Array.isArray(news.data().items) ? news.data().items.map((i) => ({ id: i.id, published_date: i.published_date })) : [];
  const raw = (await readCounters(db)).map(({ id, data }) => ({ id, updated: millis(data.updated), closed: data.closed_at != null, closed_at: millis(data.closed_at), totals: totalsOf(data) }));
  const due = new Set(dueToClose({ newsItems, counters: raw, now }).map((d) => d.id));
  const counters = [];
  for (const c of raw) {
    // Ballot counts only where needed: items due to close (per reaction) and closed items (leftovers).
    if (due.has(c.id)) c.ballots = await ballotCounts(db, c.id);
    if (c.closed) c.ballot_count = (await db.collection(COLLECTION).doc(c.id).collection(BALLOTS).count().get()).data().count;
    counters.push(c);
  }
  return planRetention({ newsItems, counters, users: await listAllUsers(auth), now, project });
}

async function buildForgetPlan({ db, auth, uid, now, project }) {
  const req = await db.collection(REQUESTS).doc(uid).get();
  const problem = checkRequest(req.exists ? req.data() : null, now);
  if (problem) throw new Error(`${problem}; nothing planned`);
  const open = (await readCounters(db)).filter(({ id }) => ITEM_ID.test(id));
  const refs = open.map(({ id }) => db.collection(COLLECTION).doc(id).collection(BALLOTS).doc(uid));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const ballots = snaps.map((s, i) => (s.exists ? { id: open[i].id, reaction: s.data().reaction, closed: open[i].data.closed_at != null } : null)).filter(Boolean);
  let user = null;
  try { user = await auth.getUser(uid); } catch (e) { if (!/user-not-found/.test(String(e && (e.code || e.message)))) throw e; }
  return planForget({ uid, ballots, user, request: req.data(), now, project });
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
  const r = { closed: [], skipped: [], inconsistent: [], ballots_deleted: 0, warnings: [], accounts_deleted: 0, accounts_skipped: 0 };
  for (const item of plan.close) {
    const ref = db.collection(COLLECTION).doc(item.id);
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { why: 'missing' };
      const data = snap.data();
      if (data.closed_at != null) return { why: 'already-closed' };
      if (millis(data.updated) !== item.counter_updated_ms) return { why: 'changed-since-plan' };
      const ballots = (await tx.get(ref.collection(BALLOTS))).docs.map((d) => d.data());
      const sums = Object.fromEntries(KINDS.map((k) => [k, ballots.filter((b) => b.reaction === k).length]));
      const totals = totalsOf(data);
      // Never close or delete when the totals and the ballots disagree: report and leave everything as it is.
      if (!sameCounts(totals, sums) || ballots.some((b) => !KINDS.includes(b.reaction))) return { why: 'inconsistent', totals, ballots: sums };
      tx.update(ref, { closed_at: FieldValue.serverTimestamp(), by_day: byDay(ballots), by_day_basis: BY_DAY_BASIS });
      return { why: 'closed' };
    });
    if (outcome.why === 'closed' || outcome.why === 'already-closed') {
      r.ballots_deleted += await deleteBallots(db, item.id);
      r.closed.push(item.id);
    } else if (outcome.why === 'inconsistent') r.inconsistent.push({ id: item.id, totals: outcome.totals, ballots: outcome.ballots });
    else r.skipped.push({ id: item.id, why: outcome.why });
  }
  if (r.inconsistent.length) r.warnings.push(`${r.inconsistent.length} item(s) found inconsistent at apply time: not closed, ballots kept; investigate`);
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

async function applyForget({ db, auth, FieldValue, plan, now }) {
  const r = { ballots_deleted: 0, totals_adjusted: 0, skipped: [], inconsistent: [], account_deleted: false, request_deleted: false };
  const reqRef = db.collection(REQUESTS).doc(plan.uid);
  const req = await reqRef.get();
  const problem = checkRequest(req.exists ? req.data() : null, now);
  if (problem || millis(req.data().created) !== plan.request_created_ms) throw new Error(`the deletion request is no longer valid (${problem || 'a different request than the plan'}); nothing written`);
  for (const b of plan.ballots) {
    const ref = db.collection(COLLECTION).doc(b.id);
    const ballotRef = ref.collection(BALLOTS).doc(plan.uid);
    const outcome = await db.runTransaction(async (tx) => {
      const [counter, ballot] = await Promise.all([tx.get(ref), tx.get(ballotRef)]);
      if (!ballot.exists) return { why: 'no-ballot' };
      const reaction = ballot.data().reaction;
      const closed = counter.exists && counter.data().closed_at != null;
      if (closed) { tx.delete(ballotRef); return { why: 'deleted' }; } // closed totals are final aggregates
      const totals = totalsOf(counter.exists ? counter.data() : {});
      // An open item whose total cannot include this ballot is inconsistent: change nothing and report it.
      if (!KINDS.includes(reaction) || totals[reaction] < 1) return { why: 'inconsistent', reaction, totals };
      tx.delete(ballotRef);
      tx.update(ref, { [reaction]: FieldValue.increment(-1), updated: FieldValue.serverTimestamp() });
      return { why: 'adjusted' };
    });
    if (outcome.why === 'no-ballot') r.skipped.push({ id: b.id, why: outcome.why });
    else if (outcome.why === 'inconsistent') r.inconsistent.push({ id: b.id, reaction: outcome.reaction, totals: outcome.totals });
    else { r.ballots_deleted += 1; if (outcome.why === 'adjusted') r.totals_adjusted += 1; }
  }
  // The request and the account are removed only when every ballot was handled; otherwise both stay for follow-up.
  if (r.inconsistent.length === 0) {
    if (plan.account.exists) {
      let u = null;
      try { u = await auth.getUser(plan.uid); } catch (_) { u = null; }
      if (u && isAnonymousUser(u)) { await auth.deleteUser(plan.uid); r.account_deleted = true; }
    }
    await reqRef.delete();
    r.request_deleted = true;
  }
  return r;
}

function loadPlan(file, { now, approvedSha256, project }) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (planHash(plan) !== approvedSha256) throw new Error('the plan file does not have the approved SHA-256; nothing written');
  if (!plan || !['retention', 'forget'].includes(plan.kind)) throw new Error('not a reactions retention plan');
  if (plan.project !== project) throw new Error(`the plan is for project ${plan.project}, not ${project}`);
  const at = Date.parse(plan.created_at);
  if (!Number.isFinite(at) || now.getTime() - at > PLAN_MAX_AGE_MS || at > now.getTime() + 60000) throw new Error(`the plan is more than ${SCHEDULE.planMaxAgeDays * 24} hours old; make a new one`);
  return plan;
}

async function run({ args, now = new Date(), io, log = console.log }) {
  const project = await io.verifyProject();
  const reportDir = args.reportDir || path.join(os.tmpdir(), 'cv-reactions-retention');
  if (args.apply) {
    const plan = loadPlan(args.plan, { now, approvedSha256: args.approvedSha256, project });
    const res = plan.kind === 'retention' ? await applyRetention({ ...io, plan, now }) : await applyForget({ ...io, plan, now });
    log(JSON.stringify({ applied: plan.kind, plan_sha256: args.approvedSha256, ...res }, null, 2));
    return res;
  }
  const plan = args.forget ? await buildForgetPlan({ ...io, uid: args.forget, now, project }) : await buildRetentionPlan({ ...io, now, project });
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `reactions-${plan.kind}-plan.json`);
  fs.writeFileSync(file, JSON.stringify(plan));
  const summary = plan.kind === 'retention'
    ? { close: plan.close.length, inconsistent: plan.inconsistent, finish: plan.finish.length, ballots: plan.close.reduce((n, c) => n + KINDS.reduce((m, k) => m + c.ballots[k], 0), 0), delete_accounts: plan.delete_accounts.length, warnings: plan.warnings }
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

module.exports = {
  DEADLINES, SCHEDULE, RETENTION, BY_DAY_BASIS, REQUESTS, REQUEST_MAX_AGE_DAYS, MIN_NEWS_ITEMS, PLAN_MAX_AGE_MS,
  parseArgs, isAnonymousUser, lastActive, byDay, dueToClose, planRetention, checkRequest, planForget, planHash, loadPlan,
  buildRetentionPlan, buildForgetPlan, applyRetention, applyForget, run,
};
