/**
 * Hermetic tests for the House of Commons member records refresh: official ourcommons.ca member profiles and expenditure
 * excerpts retrieved 2026-12-06 as fixtures, synthetic division feeds in the official format, a fake Firestore.
 * No network, no Firestore.
 *
 * Usage: node engine/test-canada-house-records.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./lib/canada-house-records.cjs');
const U = require('./canada-house-records-update.cjs');

const FIX = path.join(__dirname, 'fixtures', 'canada-house-records');
const read = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const T = '2026-12-06T12:00:00.000Z';
const TODAY = '2026-12-06';
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'house-records-test-'));

// ── synthetic feeds in the official format ────────────────────────────────────────────────────────────────────────
const vote = (n, date, subject, result, y, nays, p, bill) => `<Vote><PersonId>0</PersonId><ParliamentNumber>45</ParliamentNumber><SessionNumber>1</SessionNumber><DecisionEventDateTime>${date}T15:30:00</DecisionEventDateTime><DecisionDivisionNumber>${n}</DecisionDivisionNumber><DecisionDivisionSubject>${subject}</DecisionDivisionSubject><DecisionResultName>${result}</DecisionResultName><DecisionDivisionNumberOfYeas>${y}</DecisionDivisionNumberOfYeas><DecisionDivisionNumberOfNays>${nays}</DecisionDivisionNumberOfNays><DecisionDivisionNumberOfPaired>${p}</DecisionDivisionNumberOfPaired><DecisionDivisionDocumentTypeName>Legislative Process</DecisionDivisionDocumentTypeName>${bill ? `<BillNumberCode>${bill}</BillNumberCode>` : '<BillNumberCode />'}</Vote>`;
const LIST = `<ArrayOfVote xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${[
  vote(3, '2026-12-03', '3rd reading and adoption of Bill C-39, An Act respecting certain measures to strengthen the economy', 'Agreed To', 2, 0, 1, 'C-39'),
  vote(2, '2026-05-06', 'Opposition Motion (Measures to support the manufacturing sector)', 'Agreed To', 1, 1, 0, null),
  vote(1, '2025-06-01', 'Ways and means motion No. 1', 'Negatived', 0, 2, 0, null),
].join('')}</ArrayOfVote>`;
const part = (n, id, value, paired = value === 'Paired') => `<VoteParticipant><ParliamentNumber>45</ParliamentNumber><SessionNumber>1</SessionNumber><DecisionDivisionNumber>${n}</DecisionDivisionNumber><VoteValueName>${value}</VoteValueName><IsVoteYea>${value === 'Yea'}</IsVoteYea><IsVoteNay>${value === 'Nay'}</IsVoteNay><IsVotePaired>${paired}</IsVotePaired><PersonId>${id}</PersonId></VoteParticipant>`;
const DETAIL = {
  // Division 3: the Yea of 123092 also carries the paired flag (published that way; counted in both tallies).
  3: `<ArrayOfVoteParticipant>${part(3, 89156, 'Yea')}${part(3, 123092, 'Yea', true)}</ArrayOfVoteParticipant>`,
  2: `<ArrayOfVoteParticipant>${part(2, 89156, 'Nay')}${part(2, 123092, 'Yea')}</ArrayOfVoteParticipant>`,
  1: `<ArrayOfVoteParticipant>${part(1, 89156, 'Nay')}${part(1, 77777, 'Nay')}</ArrayOfVoteParticipant>`, // 77777 has left the House
};
const MEMBERS = [
  { personId: 25453, firstName: 'Francis', lastName: 'Scarpaleggia', name: 'Francis Scarpaleggia', riding: 'Lac-Saint-Louis', termStart: '2025-04-28' },
  { personId: 89156, firstName: 'Ziad', lastName: 'Aboultaif', name: 'Ziad Aboultaif', riding: 'Edmonton Manning', termStart: '2025-04-28' },
  { personId: 123092, firstName: 'Sima', lastName: 'Acan', name: 'Sima Acan', riding: 'Oakville West', termStart: '2026-04-13' },
];

const fakeFetch = (routes) => async (url) => {
  const body = routes[url];
  if (body === undefined) return { ok: false, status: 404, text: async () => '' };
  return { ok: true, status: 200, text: async () => body };
};
const ROUTES = {
  [H.URLS.divisions]: LIST,
  ...Object.fromEntries(Object.entries(DETAIL).map(([n, x]) => [H.URLS.division(45, 1, Number(n)), x])),
};

// ── divisions and ballots ─────────────────────────────────────────────────────────────────────────────────────────
test('divisions: parsed newest first with tallies and bill; mixed sessions refused', () => {
  const l = H.parseDivisionList(LIST);
  assert.deepStrictEqual([l.parliament, l.session, l.divisions.map((d) => d.number)], [45, 1, [3, 2, 1]]);
  assert.deepStrictEqual(l.divisions[0], { number: 3, date: '2026-12-03', subject: '3rd reading and adoption of Bill C-39, An Act respecting certain measures to strengthen the economy', result: 'Agreed To', yeas: 2, nays: 0, paired: 1, type: 'Legislative Process', bill: 'C-39' });
  assert.strictEqual(l.divisions[1].bill, null);
  assert.deepStrictEqual(H.validateDivisionsDoc(H.buildDivisionsDoc({ ...l, retrievedAt: T }), { today: TODAY }), []);
  assert.throws(() => H.parseDivisionList(LIST.replace('<SessionNumber>1</SessionNumber>', '<SessionNumber>2</SessionNumber>')), /mixes sessions/);
  assert.throws(() => H.parseDivisionList('<html></html>'), /not a House of Commons divisions feed/);
});

test('ballots: a paired Yea counts in both tallies; a ballot that contradicts its flags or tallies is refused', () => {
  const l = H.parseDivisionList(LIST);
  const b3 = H.parseDivisionDetail(DETAIL[3], { parliament: 45, session: 1, number: 3 });
  assert.deepStrictEqual(b3, [{ personId: 89156, ballot: 'Y', paired: false }, { personId: 123092, ballot: 'Y', paired: true }]);
  assert.deepStrictEqual(H.checkDivisionTallies(l.divisions[0], b3), []);
  assert.match(H.checkDivisionTallies({ ...l.divisions[0], yeas: 3 }, b3).join(), /do not match the published tallies/);
  assert.throws(() => H.parseDivisionDetail(DETAIL[2].replace('<IsVoteNay>true</IsVoteNay>', '<IsVoteNay>false</IsVoteNay>'), { parliament: 45, session: 1, number: 2 }), /unexpected ballot/);
  assert.throws(() => H.parseDivisionDetail(DETAIL[2], { parliament: 45, session: 1, number: 3 }), /another division/);
});

test('member ballots: session totals, current-term counts from the term start, and the Speaker marked', async () => {
  const r = await H.fetchVotes({ members: MEMBERS, retrievedAt: T, today: TODAY, fetchImpl: fakeFetch(ROUTES), speakerIds: new Set([25453]) });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.divisionsDoc.count, 3);
  assert.strictEqual(r.divisionsDoc.latest_date, '2026-12-03');
  const by = Object.fromEntries(r.memberDocs.map((d) => [d.personId, d]));
  assert.deepStrictEqual(by[89156].ballots, { 3: 'Y', 2: 'N', 1: 'N' });
  assert.deepStrictEqual(by[89156].counts, { yea: 1, nay: 2, paired: 0, recorded: 3 });
  assert.deepStrictEqual(by[89156].term, { start: '2025-04-28', divisions_held: 3, ballots_recorded: 3, not_recorded: 0 });
  // Term began 2026-04-13: divisions 2 and 3 were held during it; the earlier ballot would not be counted against it.
  assert.deepStrictEqual(by[123092].term, { start: '2026-04-13', divisions_held: 2, ballots_recorded: 2, not_recorded: 0 });
  assert.strictEqual(by[25453].is_speaker, true);
  assert.deepStrictEqual(by[25453].term.not_recorded, 3);
  assert.ok(!r.memberDocs.some((d) => d.personId === 77777), 'only sitting MPs get a document');
  assert.strictEqual(by[89156].source_url, 'https://www.ourcommons.ca/members/en/89156/votes');
});

test('member ballots: a division whose ballots do not add up stops the whole votes group', async () => {
  const routes = { ...ROUTES, [H.URLS.division(45, 1, 2)]: `<ArrayOfVoteParticipant>${part(2, 89156, 'Nay')}</ArrayOfVoteParticipant>` };
  const r = await H.fetchVotes({ members: MEMBERS, retrievedAt: T, today: TODAY, fetchImpl: fakeFetch(routes) });
  assert.match(r.errors.join(), /division 2: ballots 0\/1\/0 do not match/);
  assert.strictEqual(r.memberDocs, undefined);
});

// ── committees and positions (official profiles retrieved 2026-12-06) ─────────────────────────────────────────────
test('roles: current committee memberships, positions and associations; the Speaker is recognised', () => {
  const a = H.parseMemberRoles(read('member-89156-2026-12-06.xml'), { personId: 89156, now: T });
  assert.deepStrictEqual(a.committees, [{ name: 'Foreign Affairs and International Development', role: 'Member', from: '2025-06-13', parliament: 45, session: 1 }]);
  assert.deepStrictEqual(a.positions, []);
  assert.ok(a.associations.some((x) => x.organization === 'Canada-Africa Parliamentary Association'));
  const s = H.parseMemberRoles(read('member-25453-2026-12-06.xml'), { personId: 25453, now: T });
  assert.ok(s.positions.some((p) => p.title === 'Speaker'));
  const docs = [H.buildCommitteesDoc({ member: MEMBERS[0], roles: s, retrievedAt: T }), H.buildCommitteesDoc({ member: MEMBERS[1], roles: a, retrievedAt: T })];
  assert.deepStrictEqual([...H.speakerIdsFrom(docs)], [25453]);
  assert.throws(() => H.parseMemberRoles(read('member-89156-2026-12-06.xml'), { personId: 1, now: T }), /profile is for PersonId 89156/);
  // A role that ended is not current.
  const ended = read('member-89156-2026-12-06.xml').replace('<ToDateTime xsi:nil="true" />\n</CommitteeMemberRole>', '<ToDateTime>2026-01-01T00:00:00</ToDateTime></CommitteeMemberRole>').replace(/<ToDateTime xsi:nil="true" \/><\/CommitteeMemberRole>/, '<ToDateTime>2026-01-01T00:00:00</ToDateTime></CommitteeMemberRole>');
  assert.deepStrictEqual(H.parseMemberRoles(ended, { personId: 89156, now: T }).committees, []);
});

// ── quarterly expenditures (official excerpts retrieved 2026-12-06) ───────────────────────────────────────────────
test('expenditures: quarters from the index with stable URLs; rows matched by riding and name; totals in dollars', () => {
  const q = H.parseExpenseQuarters(read('expenditures-index-excerpt-2026-12-06.html'));
  assert.deepStrictEqual(q[0], { start: '2026-04-01', end: '2026-06-30', label: 'First Quarter Report – From April 1, 2026 to June 30, 2026', url: 'https://www.ourcommons.ca/proactivedisclosure/en/members/2027/1' });
  assert.ok(q.every((x) => !x.url.includes('summaryId')), 'the changing summaryId is not stored');
  const rows = H.parseExpenseCsv(read('expenditures-2026-q1-excerpt.csv'));
  assert.deepStrictEqual(rows[0], { name: 'Aboultaif, Ziad', constituency: 'Edmonton Manning', caucus: 'Conservative', salaries: 65140.53, travel: 62251.81, hospitality: 349.43, contracts: 14503 });
  assert.strictEqual(H.matchExpenseRow(rows, MEMBERS[0]).name, 'Scarpaleggia, Hon. Francis'); // "Hon." ignored
  assert.strictEqual(H.matchExpenseRow(rows, MEMBERS[2]), null); // no row: nothing invented
  const doc = H.buildExpensesDoc({ member: MEMBERS[1], quarters: [{ ...q[0], rows }], retrievedAt: T });
  assert.deepStrictEqual(doc.quarters, [{ start: '2026-04-01', end: '2026-06-30', label: q[0].label, constituency: 'Edmonton Manning', salaries: 65140.53, travel: 62251.81, hospitality: 349.43, contracts: 14503, total: 142244.77, source_url: q[0].url }]);
  assert.throws(() => H.parseExpenseCsv(read('expenditures-2026-q1-excerpt.csv').replace('Hospitality', 'Meals')), /unexpected expenditure columns/);
  assert.throws(() => H.parseExpenseCsv(read('expenditures-2026-q1-excerpt.csv').replace('349.43', 'n/a')), /unexpected amount/);
});

// ── runner (fake Firestore) ───────────────────────────────────────────────────────────────────────────────────────
function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial));
  const writes = [];
  const snap = (k) => ({ exists: store.has(k), data: () => store.get(k) });
  const db = {
    store, writes,
    collection: (c) => ({ doc: (id) => ({ key: `${c}/${id}`, get: async () => snap(`${c}/${id}`) }) }),
    getAll: async (...refs) => refs.map((r) => snap(r.key)),
    runTransaction: async (fn) => fn({ get: async (ref) => snap(ref.key), set: (ref, data) => { store.set(ref.key, data); writes.push(ref.key); } }),
  };
  return db;
}
const doc = (collection, id, extra = {}) => ({ collection, id, doc: { personId: Number(id.replace(/\D/g, '')) || null, value: 1, retrieved_at: T, ...extra } });
const fetchers = (over = {}) => ({
  roster: async () => MEMBERS,
  committees: async () => ({ docs: [doc('member_committees', 'ca-mp-89156')], errors: [] }),
  votes: async () => ({ docs: [doc('member_votes', 'ca-house-divisions'), doc('member_votes', 'ca-mp-89156')], errors: [] }),
  expenses: async () => ({ docs: [doc('member_expenses', 'ca-mp-89156')], errors: [] }),
  ...over,
});
const common = (db) => ({ now: new Date(T), env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => ({}) });

test('runner: first run writes nothing and plans every new document; the approved plan creates exactly those', async () => {
  const db = fakeDb();
  const dir = tmp();
  const r = await U.runUpdate({ ...common(db), reportDir: dir, fetchers: fetchers(), write: true });
  assert.strictEqual(r.status, 'DONE');
  assert.deepStrictEqual(db.writes, [], 'scheduled mode never creates before activation');
  assert.strictEqual(r.plan_writes, 4);
  const planFile = path.join(dir, U.PLAN_FILE);
  await assert.rejects(U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: '0'.repeat(64) }).then((x) => { if (x.status === 'FAILED') throw new Error(x.error); }), /not the approved/);
  const applied = await U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: r.plan_sha256 });
  assert.strictEqual(applied.status, 'WRITTEN');
  assert.deepStrictEqual(db.writes.sort(), ['member_committees/ca-mp-89156', 'member_expenses/ca-mp-89156', 'member_votes/ca-house-divisions', 'member_votes/ca-mp-89156']);
  assert.strictEqual(db.store.get('member_votes/ca-mp-89156').data_refresh.managed_by, U.MANAGED_BY);
  // Re-applying stops at the first document that now exists.
  const again = await U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: r.plan_sha256 });
  assert.match(again.error, /exists now/);
});

test('runner: unchanged documents are not rewritten; changed ones are; new MPs are created after activation', async () => {
  const db = fakeDb();
  // Activated state (as after the approved plan).
  for (const k of ['member_votes/ca-house-divisions', 'member_votes/ca-mp-89156', 'member_committees/ca-mp-89156', 'member_expenses/ca-mp-89156']) db.store.set(k, { personId: 89156, value: 1, retrieved_at: 'old', data_refresh: { managed_by: U.MANAGED_BY } });
  db.store.set('member_votes/ca-house-divisions', { personId: null, value: 1, data_refresh: { managed_by: U.MANAGED_BY } });
  db.writes.length = 0;
  const same = await U.runUpdate({ ...common(db), reportDir: tmp(), fetchers: fetchers(), write: true });
  assert.strictEqual(same.status, 'DONE');
  assert.deepStrictEqual(db.writes, [], 'only retrieved_at differs: nothing is rewritten');
  const changed = await U.runUpdate({ ...common(db), reportDir: tmp(), write: true, fetchers: fetchers({ votes: async () => ({ docs: [doc('member_votes', 'ca-house-divisions'), doc('member_votes', 'ca-mp-89156', { value: 2 }), doc('member_votes', 'ca-mp-999')], errors: [] }) }) });
  assert.deepStrictEqual(changed.groups.votes.decisions, { skip_unchanged: 1, updated: 1, created: 1 });
  assert.deepStrictEqual(db.writes.sort(), ['member_votes/ca-mp-89156', 'member_votes/ca-mp-999']);
});

test('runner: a failed group keeps its records and makes the run PARTIAL; another owner\'s document is never touched', async () => {
  const db = fakeDb({
    'member_votes/ca-house-divisions': { personId: null, value: 1, data_refresh: { managed_by: U.MANAGED_BY } },
    'member_committees/ca-mp-89156': { full_name: 'Ziad Aboultaif', committee: 'legacy' },
  });
  const r = await U.runUpdate({ ...common(db), reportDir: tmp(), write: true, fetchers: fetchers({ expenses: async () => { throw new Error('HTTP 503 for expenditures'); } }) });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.match(r.groups.expenses.error, /HTTP 503/);
  assert.deepStrictEqual(r.groups.committees.refused, ['member_committees/ca-mp-89156']);
  assert.ok(!db.writes.includes('member_committees/ca-mp-89156'));
  assert.ok(!db.writes.some((k) => k.startsWith('member_expenses/')));
  const roster = await U.runUpdate({ ...common(db), reportDir: tmp(), write: true, fetchers: fetchers({ roster: async () => { throw new Error('roster down'); } }) });
  assert.deepStrictEqual([roster.status, roster.error], ['FAILED', 'roster down']);
});

test('arguments: only the documented modes are accepted', () => {
  assert.deepStrictEqual(U.parseArgs([]).write, false);
  assert.throws(() => U.parseArgs(['--apply-plan=x']), /together/);
  assert.throws(() => U.parseArgs(['--write', '--apply-plan=x', `--approve-plan=${'a'.repeat(64)}`]), /cannot be combined/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported/);
});

test('workflow: weekly, gated by its own variable, main only, no plan application in CI', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-house-records-update.yml'), 'utf8');
  assert.match(wf, /vars\.CA_HOUSE_RECORDS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(wf, /github\.ref == 'refs\/heads\/main'/);
  assert.match(wf, /cron: '/);
  assert.ok(!/apply-plan|approve-plan/.test(wf), 'the first write never runs in CI');
});

(async () => {
  let failed = 0;
  for (const t of queue) {
    try { await t.fn(); console.log(`  ✓ ${t.name}`); } catch (err) { failed += 1; console.log(`  ✗ ${t.name}\n    ${err.stack.split('\n').slice(0, 3).join('\n    ')}`); }
  }
  console.log(`${queue.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
