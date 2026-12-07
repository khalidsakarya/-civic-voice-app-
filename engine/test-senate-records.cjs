/**
 * Senate records pipeline (engine/lib/canada-senate-records.cjs, engine/canada-senate-records-update.cjs).
 * Synthetic pages that follow the official sencanada.ca markup (no Senate content is reproduced here); fake Firestore.
 *   node engine/test-senate-records.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('./lib/canada-senate-records.cjs');
const U = require('./canada-senate-records-update.cjs');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ── synthetic pages (official structure) ──────────────────────────────────────────────────────────────────────────
const voteListRow = ({ id, n, date, title, bill, y, nays, a, result }) => `<tr> <td class="vote-centered" data-order="${date} 14:00:00 ${n}"> <a href="/en/content/sen/chamber/451/journals/0${n}jr_${date}-e" title="Go to the Journals of the Senate"> ${date} </a> </td>
 <td data-order="${title}"> <a class="vote-web-title-link" title="View" href="/en/in-the-chamber/votes/details/${id}/45-1"> ${title} </a> <br /> Yeas: ${y} <text>|</text> Nays: ${nays} <text>|</text> Abstentions: ${a} <text>|</text> Total: ${y + nays + a} </td>
 <td class="vote-centered" data-order="1">${bill ? `<a href="http://www.parl.ca/LEGISInfo/BillDetails.aspx?billId=1">${bill}</a>` : ''}</td> <td class="vote-centered"> ${result} </td> </tr>`;
const voteList = (rows) => `<table><tr> <th class="vote-date">Date</th> <th>Title</th> <th>Related Bill</th> <th>Result</th> </tr>${rows.map(voteListRow).join('')}</table>`;
const cell = (on) => `<td data-order="${on ? 'aaa' : 'zzz'}" class="c">${on ? '<i class="fa-solid fa-times" aria-hidden="true"></i>' : ''}</td>`;
const voteDetail = ({ day, date, rows, summary }) => `<h1>Vote Details</h1> ${day}, ${date} - 45 <sup>th</sup> Parliament, 1 <sup>st</sup> Session Summary Yea ${summary[0]} Nay ${summary[1]} Abstention ${summary[2]} Total ${summary[0] + summary[1] + summary[2]} ${summary[3]}
<table><tr><th>Senator</th><th>Affiliation</th><th>Province/Territory</th><th>Yea</th><th>Nay</th><th>Abstention</th></tr>
${rows.map(([id, name, b]) => `<tr><td data-order="${name}"><a href="/en/in-the-chamber/votes/senator/${id}/45-1"> ${name} </a></td><td>ISG</td><td>Ontario</td>${cell(b === 'Y')}${cell(b === 'N')}${cell(b === 'A')}</tr>`).join('')}</table>`;
const attendance = (rows) => `<h1>Senators&#x27; Attendance and Activities on Sitting Days 45-1</h1> Information as of October 2026
<table><tr><th>Name</th><th>Affiliation</th><th><a>Sitting Days <sup>1</sup></a></th><th><a>Present and Attending to Senate Business <sup>2</sup></a></th><th><a>Other Public Business (Sitting Days) <sup>3</sup></a></th><th>Absent Due to Illness</th><th><a>Leave <sup>4</sup></a></th></tr>
<tr><td colspan="7">A Back to top</td></tr>
${rows.map(([id, name, ...n]) => `<tr><td><a href="/en/attendance/senator/${id}/45-1">${name}</a></td><td>ISG</td>${n.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>`;
const expenseQuarter = (period, rows) => `Senators from x Period: ${period.replace('/', ' / ')} 2026 2026-07-01 / 2026-09-30 2026-04-01 / 2026-06-30 2025 2025-04-01 / 2025-06-30 2025-01-01 / 2025-03-31
<table><tr><th>Name</th><th>Affiliation</th><th>Province (designation)</th><th><a><span>Office Expenses</span></a></th><th><a><span>Living Expenses</span></a></th><th><a><span>Hospitality Expenses</span></a></th><th><a><span>Travel Expenses</span></a></th><th><a><span>Contract(s) Awarded</span></a></th></tr>
${rows.map(([name, prov, memberId, o, l, h, t, k]) => `<tr><td>${name}</td><td>Independent Senators Group</td><td>${prov}</td><td><span>${o}</span></td><td><span>${l}</span></td><td><span>${h}</span></td><td>${memberId ? `<a href="/en/proactive/summary/details/#?Member=Senators&amp;Expense=Travel&amp;MemberId=${memberId}&amp;Year=2026&amp;Quarter=3">${t}</a>` : `<span>${t}</span>`}</td><td>${k === 'Details' ? `<a href="/en/proactive/summary/details/#?Member=Senators&amp;Expense=Contract&amp;MemberId=${memberId}&amp;Year=2026&amp;Quarter=3">Details</a>` : `<span>${k}</span>`}</td></tr>`).join('')}</table>`;

const senators = [
  { id: 'ca-sen-101', officialSource: 'sencanada', chamber: 'Senate', status: 'sitting', senatorId: 101, name: 'Ann Able', firstName: 'Ann', lastName: 'Able', sortName: 'Able, Ann', province: 'Ontario' },
  { id: 'ca-sen-102', officialSource: 'sencanada', chamber: 'Senate', status: 'sitting', senatorId: 102, name: 'Bea Baker', firstName: 'Bea', lastName: 'Baker', sortName: 'Baker, Bea', province: 'Quebec' },
  { id: 'ca-sen-103', officialSource: 'sencanada', chamber: 'Senate', status: 'former', senatorId: 103, name: 'Cy Carr', firstName: 'Cy', lastName: 'Carr', sortName: 'Carr, Cy', province: 'Ontario' },
];
const sitting = R.sittingSenators(senators);

// ── votes ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const LIST = [
  { id: 900, n: 1, date: '2025-06-04', title: 'Government Motion no. 1', bill: null, y: 1, nays: 1, a: 0, result: 'Adopted' },
  { id: 901, n: 3, date: '2025-06-25', title: 'An Act &#x2013; C-6 &#x2013; Second Reading', bill: 'C-6', y: 1, nays: 0, a: 1, result: 'Adopted' },
];
const DETAILS = {
  900: voteDetail({ day: 'Wednesday', date: 'June 4, 2025', summary: [1, 1, 0, 'Adopted'], rows: [[101, 'Able, Ann', 'Y'], [103, 'Carr, Cy', 'N']] }),
  901: voteDetail({ day: 'Wednesday', date: 'June 25, 2025', summary: [1, 0, 1, 'Adopted'], rows: [[101, 'Able, Ann', 'A'], [102, 'Baker, Bea', 'Y'], [103, 'Carr, Cy', null]] }),
};

test('vote list and details parse, validate and build ballots over votes held while in office', () => {
  const votes = R.parseVoteList(voteList(LIST));
  assert.deepStrictEqual(votes.map((v) => [v.voteId, v.number, v.bill, v.total]), [[900, 1, null, 2], [901, 3, 'C-6', 2]]);
  assert.strictEqual(votes[1].title, 'An Act – C-6 – Second Reading');
  const details = new Map(votes.map((v) => [v.voteId, R.parseVoteDetail(DETAILS[v.voteId], { voteId: v.voteId })]));
  assert.strictEqual(details.get(901).date, '2025-06-25');
  for (const v of votes) assert.deepStrictEqual(R.checkVote(v, details.get(v.voteId)), []);
  const docs = R.buildSenatorVotesDocs({ senators: sitting, votes, details, retrievedAt: 't' });
  const able = docs.find((d) => d.senatorId === 101);
  assert.deepStrictEqual(able.ballots, { 900: 'Y', 901: 'A' });
  assert.deepStrictEqual(able.counts, { yea: 1, nay: 0, abstention: 1, recorded: 2 });
  const baker = docs.find((d) => d.senatorId === 102);
  assert.deepStrictEqual(baker.in_office, { votes_held: 1, ballots_recorded: 1, not_recorded: 0 }); // not listed in vote 900 (not yet appointed)
  assert.strictEqual(docs.length, 2); // former senator 103: no document (kept in the tallies)
  assert.ok(!('member_name' in able) && !('full_name' in able));
  passed += 1;
});

test('a detail page that disagrees with its summary or with the list is an error', () => {
  const [v] = R.parseVoteList(voteList([LIST[0]]));
  const bad = R.parseVoteDetail(voteDetail({ day: 'Wednesday', date: 'June 4, 2025', summary: [2, 0, 0, 'Adopted'], rows: [[101, 'Able, Ann', 'Y'], [103, 'Carr, Cy', 'N']] }), { voteId: 900 });
  const errs = R.checkVote(v, bad);
  assert.ok(errs.some((e) => /1 yeas listed, summary says 2/.test(e)) && errs.some((e) => /yeas 2 on the detail page, 1 in the list/.test(e)));
  const wrongDate = R.parseVoteDetail(voteDetail({ day: 'Thursday', date: 'June 5, 2025', summary: [1, 1, 0, 'Adopted'], rows: [[101, 'Able, Ann', 'Y'], [103, 'Carr, Cy', 'N']] }), { voteId: 900 });
  assert.ok(R.checkVote(v, wrongDate).some((e) => /date 2025-06-05 differs/.test(e)));
  assert.throws(() => R.parseVoteList('<table><tr><th>Date</th><th>Title</th></tr></table>'), /unexpected vote list columns/);
  assert.throws(() => R.parseVoteDetail(DETAILS[900].replace('fa-solid fa-times', 'x'), { voteId: 900 }), /mark and icon disagree/);
  passed += 1;
});

// ── attendance ───────────────────────────────────────────────────────────────────────────────────────────────────
test('attendance rows must add up; documents link the official register', () => {
  const reg = R.parseAttendance(attendance([[101, 'Able, Ann', 98, 96, 1, 0, 1], [102, 'Baker, Bea', 50, 40, 5, 4, 2]]));
  assert.strictEqual(reg.asOf, 'October 2026');
  assert.strictEqual(reg.rows.length, 1);
  assert.match(reg.rejected[0].reason, /!= sitting days 50/);
  const doc = R.buildAttendanceDoc({ senator: sitting[0], row: reg.rows[0], asOf: reg.asOf, retrievedAt: 't' });
  assert.deepStrictEqual([doc.sitting_days, doc.present, doc.other_public_business, doc.absent_illness, doc.leave], [98, 96, 1, 0, 1]);
  assert.strictEqual(doc.source_url, 'https://sencanada.ca/en/attendance/senator/101/45-1');
  assert.throws(() => R.parseAttendance(attendance([]).replace('45-1', '44-1')), /not for session 45-1/);
  passed += 1;
});

// ── expenses ─────────────────────────────────────────────────────────────────────────────────────────────────────
test('expenses: amounts, House Officer cells, contracts flag, matching by MemberId or name + province', () => {
  const q = R.parseExpenseQuarter(expenseQuarter('2026-07-01/2026-09-30', [
    ['Able, Ann', 'Ontario', 101, '$157.82', '$2,844.56', '$0.00', '$10,565.20', 'N/A'],
    ['Baker, Bea *', 'Quebec (De Lanaudière)', null, '*', '$100.00', '*', '$5.00', '*'],
    ['Carr, Cy', 'Ontario', 103, '$1.00', '$1.00', '$1.00', '$1.00', 'Details'],
  ]));
  assert.deepStrictEqual([q.start, q.end, q.rows.length], ['2026-07-01', '2026-09-30', 3]);
  assert.deepStrictEqual(q.rows.map((r) => R.matchExpenseRow(r, sitting).senator && R.matchExpenseRow(r, sitting).senator.senatorId), [101, 102, null]);
  assert.strictEqual(R.matchExpenseRow(q.rows[2], sitting).reason, 'MemberId is not a sitting senator');
  assert.strictEqual(q.rows[1].name, 'Baker, Bea');
  assert.ok(q.rows[1].houseOfficer && q.rows[1].contractsAwarded === null);
  assert.ok(q.rows[2].contractsAwarded === true && /Expense=Contract&MemberId=103/.test(q.rows[2].contractsUrl));
  const mismatch = { ...q.rows[0], memberId: 102 };
  assert.match(R.matchExpenseRow(mismatch, sitting).reason, /belongs to Bea Baker/);
  const doc = R.buildExpensesDoc({ senator: sitting[0], retrievedAt: 't', quarters: [{ start: '2026-07-01', end: '2026-09-30', office: 157.82, living: 2844.56, hospitality: 0, travel: 10565.2, house_officer_budget: false }] });
  assert.strictEqual(doc.quarters[0].total, 13567.58);
  const ho = R.buildExpensesDoc({ senator: sitting[1], retrievedAt: 't', quarters: [{ start: '2026-07-01', end: '2026-09-30', office: null, living: 100, hospitality: null, travel: 5, house_officer_budget: true }] });
  assert.strictEqual(ho.quarters[0].total, null); // never a partial total
  assert.deepStrictEqual(R.parseExpensePeriods(expenseQuarter('2026-07-01/2026-09-30', [])).slice(0, 2), ['2026-07-01/2026-09-30', '2026-04-01/2026-06-30']);
  assert.throws(() => R.parseExpenseQuarter(expenseQuarter('2026-07-01/2026-09-30', [['Able, Ann', 'Ontario', 101, '$1.00', '*', '$0.00', '$1.00', 'N/A']])), /living or travel/);
  assert.deepStrictEqual(R.quarterOf('2025-04-01'), { year: 2025, quarter: 2 });
  passed += 1;
});

// ── runner ───────────────────────────────────────────────────────────────────────────────────────────────────────
function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial));
  const ref = (col, id) => ({ col, id, key: `${col}/${id}`, get: async () => snap(`${col}/${id}`) });
  const snap = (key) => ({ exists: store.has(key), data: () => store.get(key) });
  return {
    store,
    collection: (col) => ({
      doc: (id) => ref(col, id),
      where: () => ({ get: async () => ({ docs: [...store.entries()].filter(([k]) => k.startsWith(`${col}/`)).map(([k, v]) => ({ id: k.split('/')[1], data: () => v })) }) }),
    }),
    getAll: async (...refs) => refs.map((r) => snap(r.key)),
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.key), set: (r, data) => store.set(r.key, data) }),
  };
}
const roster = Object.fromEntries(senators.map((s) => [`members/${s.id}`, s]));
const fetchers = {
  votes: async () => ({ docs: [{ collection: 'member_votes', id: 'ca-senate-divisions', doc: { kind: 'divisions', count: 2 } }, { collection: 'member_votes', id: 'ca-sen-101', doc: { kind: 'member-ballots', ballots: { 900: 'Y' } } }], errors: [] }),
  attendance: async () => ({ docs: [{ collection: 'member_attendance', id: 'ca-sen-101', doc: { kind: 'senate-attendance', present: 96 } }], errors: [] }),
  expenses: async () => ({ docs: [], errors: ['quarter 2026-07-01/2026-09-30 was not read'] }),
};
const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`members/ca-sen-${500 + i}`, { id: `ca-sen-${500 + i}`, officialSource: 'sencanada', chamber: 'Senate', status: 'sitting', senatorId: 500 + i, name: `S ${i}`, lastName: `S${i}`, province: 'Ontario' }]));

test('dry run: plan of absent documents with SHA-256; failed group writes nothing; legacy ids refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'senrec-'));
  const db = fakeDb({ ...roster, ...many, 'member_attendance/ca-sen-101': { member_name: 'Ann Able', legacy: true } });
  const r = await U.runUpdate({ reportDir: dir, fetchers, getDb: () => db, verifyProject: async () => 'test-project', now: new Date('2026-12-06T00:00:00Z') });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.deepStrictEqual(r.groups.votes.decisions, { create_needs_approval: 2 });
  assert.deepStrictEqual(r.groups.attendance.decisions, { refuse_other_owner: 1 });
  assert.match(r.groups.expenses.error, /not read/);
  const text = fs.readFileSync(path.join(dir, U.PLAN_FILE), 'utf8');
  assert.strictEqual(r.plan_sha256, R.sha256(text));
  const plan = JSON.parse(text);
  assert.deepStrictEqual(plan.writes.map((w) => `${w.collection}/${w.id}`), ['member_votes/ca-senate-divisions', 'member_votes/ca-sen-101']);
  assert.ok(plan.writes.every((w) => w.fields.data_refresh.managed_by === U.MANAGED_BY));
  assert.strictEqual(db.store.get('member_attendance/ca-sen-101').legacy, true);
  assert.strictEqual(db.store.has('member_votes/ca-sen-101'), false); // dry run wrote nothing
  passed += 1;

  // apply: wrong hash refused; correct hash creates exactly the plan; a document that appeared meanwhile stops the run
  const planFile = path.join(dir, U.PLAN_FILE);
  const bad = await U.runUpdate({ reportDir: dir, applyPlan: planFile, approvePlan: '0'.repeat(64), getDb: () => db, verifyProject: async () => 'test-project' });
  assert.ok(bad.status === 'FAILED' && /not the approved/.test(bad.error));
  const wrongProject = await U.runUpdate({ reportDir: dir, applyPlan: planFile, approvePlan: r.plan_sha256, getDb: () => db, verifyProject: async () => 'other-project' });
  assert.match(wrongProject.error, /plan is for project test-project/);
  const ok = await U.runUpdate({ reportDir: dir, applyPlan: planFile, approvePlan: r.plan_sha256, getDb: () => db, verifyProject: async () => 'test-project' });
  assert.deepStrictEqual([ok.status, ok.groups.apply.written], ['WRITTEN', 2]);
  const again = await U.runUpdate({ reportDir: dir, applyPlan: planFile, approvePlan: r.plan_sha256, getDb: () => db, verifyProject: async () => 'test-project' });
  assert.match(again.error, /exists now/);
  passed += 1;
});

test('plans targeting other collections or ids are refused before any write; args are strict', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'senrec-'));
  const text = `${JSON.stringify({ firebase_project: 'p', writes: [{ collection: 'member_votes', id: 'ca-sen-1', fields: { data_refresh: { managed_by: U.MANAGED_BY } } }, { collection: 'members', id: 'ca-sen-1', fields: { data_refresh: { managed_by: U.MANAGED_BY } } }] })}\n`;
  fs.writeFileSync(path.join(dir, 'p.json'), text);
  const db = fakeDb();
  const r = await U.runUpdate({ reportDir: dir, applyPlan: path.join(dir, 'p.json'), approvePlan: R.sha256(text), getDb: () => db, verifyProject: async () => 'p' });
  assert.match(r.error, /unexpected document members\/ca-sen-1; nothing written/);
  assert.strictEqual(db.store.size, 0);
  assert.throws(() => U.parseArgs(['--apply-plan=x']), /together/);
  assert.throws(() => U.parseArgs(['--write', '--apply-plan=x', `--approve-plan=${'a'.repeat(64)}`]), /cannot be combined/);
  assert.throws(() => U.parseArgs(['--force']), /unsupported/);
  assert.ok(U.ALLOWED_ID.test('ca-sen-235185') && !U.ALLOWED_ID.test('CA-SEN-Ann Able') && !U.ALLOWED_ID.test('ca-mp-1'));
  assert.strictEqual(U.decide({ data_refresh: { managed_by: U.MANAGED_BY }, a: 1, retrieved_at: 'x' }, { a: 1, retrieved_at: 'y' }, { activated: true }), 'skip_unchanged');
  assert.strictEqual(U.decide(null, { a: 1 }, { activated: true }), 'create');
  passed += 1;
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log(`ok - ${name}`); } catch (err) { console.error(`FAIL - ${name}\n${err.stack}`); process.exitCode = 1; }
  }
  console.log(`${passed} assertion groups passed`);
})();
