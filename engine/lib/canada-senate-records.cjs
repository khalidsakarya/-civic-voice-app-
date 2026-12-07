/**
 * Senate of Canada records for the sitting senators of the official roster (members/ca-sen-<senatorId>, written by
 * engine/canada-senate-roster-write.cjs; this module never touches the roster):
 *   - recorded (standing) votes of the session and each senator's Yea / Nay / Abstention   -> member_votes
 *   - "Senators' Attendance and Activities on Sitting Days" register (published counts)     -> member_attendance
 *   - quarterly Senators' Public Disclosure Expenditures Report                             -> member_expenses
 * Official sources: sencanada.ca/en/in-the-chamber/votes/<session>, /en/attendance/, /en/proactive/summary/.
 *
 * Every vote is validated against its published Yea/Nay/Abstention summary and the session list; every attendance row
 * must add up (present + other public business + illness + leave = sitting days); expense rows are matched to a senator by
 * the Senate's MemberId when the row carries it, otherwise by the listed name and province, and must match exactly one
 * sitting senator. Records are keyed by the Senate's numeric senatorId: ca-sen-<senatorId>, the same id as the roster.
 * Pure parsing / building plus small fetch helpers; nothing here writes anywhere.
 */
'use strict';

const S = require('./senate-roster.cjs');
const H = require('./canada-house-records.cjs'); // canonical / sha256 / contentFingerprint / fingerprintStored / mapLimited

const HOST = 'https://sencanada.ca';
const SESSION = '45-1';
const UA = 'CivicVoiceCanada-ingest/1.0';
const URLS = {
  votes: (session = SESSION) => `${HOST}/en/in-the-chamber/votes/${session}`,
  vote: (voteId, session = SESSION) => `${HOST}/en/in-the-chamber/votes/details/${voteId}/${session}`,
  senatorVotes: (senatorId, session = SESSION) => `${HOST}/en/in-the-chamber/votes/senator/${senatorId}/${session}`,
  attendance: `${HOST}/en/attendance/`,
  senatorAttendance: (senatorId, session = SESSION) => `${HOST}/en/attendance/senator/${senatorId}/${session}`,
  attendanceDefinitions: `${HOST}/en/attendance/definitions`,
  expensesLatest: `${HOST}/umbraco/surface/ProActiveAjax/GetProActiveData?displayFor=Summary&isHashRouted=true&Lang=en`,
  expensesData: (year, quarter) => `${HOST}/umbraco/surface/ProActiveAjax/GetProActiveData?displayFor=Summary&isHashRouted=true&Lang=en&Year=${year}&Quarter=${quarter}&Member=Senators`,
  expensesPage: (year, quarter) => `${HOST}/en/proactive/summary/#?Year=${year}&Quarter=${quarter}&Member=Senators`,
  expensesIndex: `${HOST}/en/proactive/summary/`,
};
const COLLECTIONS = { votes: 'member_votes', attendance: 'member_attendance', expenses: 'member_expenses' };
const DIVISIONS_DOC_ID = 'ca-senate-divisions';
const memberDocId = (senatorId) => `ca-sen-${senatorId}`;
const OFFICIAL_SOURCE = 'sencanada';
const EXPENSES_FROM = '2025-04-01'; // first quarter of the 45th Parliament (opened 2025-05-26); same start as the House records
const MIN_VOTES = 1;
const BALLOT = { Y: 'Yea', N: 'Nay', A: 'Abstention' };

const { cellText, decodeHtml, fold } = S;
const table = (html) => { const s = String(html); const i = s.indexOf('<table'); const j = s.indexOf('</table>', i); if (i < 0 || j < 0) throw new Error('no table found'); return s.slice(i, j + 8); };
const rowsOf = (tbl) => tbl.match(/<tr[\s\S]*?<\/tr>/g) || [];
const cellsOf = (tr) => tr.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || [];
const pageText = (html) => cellText(String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '));
const int = (s) => { const t = String(s).trim(); if (!/^\d+$/.test(t)) throw new Error(`not a whole number: "${t}"`); return Number(t); };

// ── votes ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const VOTE_LIST_HEADERS = ['Date', 'Title', 'Related Bill', 'Result'];

/** The session's recorded votes, oldest first: [{ voteId, number, date, title, bill, yeas, nays, abstentions, total, result, journalsUrl }]. */
function parseVoteList(html, { session = SESSION } = {}) {
  const rows = rowsOf(table(html));
  const headers = cellsOf(rows[0] || '').map(cellText);
  if (headers.join('|') !== VOTE_LIST_HEADERS.join('|')) throw new Error(`unexpected vote list columns: ${headers.join(' | ')}`);
  const votes = rows.slice(1).map((tr) => {
    const c = cellsOf(tr);
    if (c.length !== 4) throw new Error(`vote list row with ${c.length} cells`);
    const order = /data-order="(\d{4}-\d{2}-\d{2}) [\d:]+ (\d+)"/.exec(c[0]);
    const detail = new RegExp(`href="/en/in-the-chamber/votes/details/(\\d+)/${session}"`).exec(c[1]);
    const journals = /href="(\/en\/content\/sen\/chamber\/[^"]+)"/.exec(c[0]);
    const tally = /Yeas:\s*(\d+)\s*\|\s*Nays:\s*(\d+)\s*\|\s*Abstentions:\s*(\d+)\s*\|\s*Total:\s*(\d+)/.exec(cellText(c[1]));
    const titleM = /<a[^>]*vote-web-title-link[^>]*>([\s\S]*?)<\/a>/.exec(c[1]);
    if (!order || !detail || !tally || !titleM) throw new Error(`unreadable vote list row: ${cellText(tr).slice(0, 120)}`);
    const [yeas, nays, abstentions, total] = tally.slice(1).map(Number);
    if (yeas + nays + abstentions !== total) throw new Error(`vote ${detail[1]}: published total ${total} is not yeas+nays+abstentions`);
    const bill = cellText(c[2]) || null;
    if (bill && !/^[CS]-\d{1,4}$/.test(bill)) throw new Error(`vote ${detail[1]}: unexpected bill "${bill}"`);
    return {
      voteId: Number(detail[1]), number: Number(order[2]), date: order[1], title: cellText(titleM[1]), bill,
      yeas, nays, abstentions, total, result: cellText(c[3]), journalsUrl: journals ? `${HOST}${decodeHtml(journals[1])}` : null,
    };
  });
  const ids = new Set(votes.map((v) => v.voteId));
  if (ids.size !== votes.length) throw new Error('duplicate vote ids in the list');
  if (new Set(votes.map((v) => v.number)).size !== votes.length) throw new Error('duplicate vote numbers in the list');
  return votes.sort((a, b) => a.number - b.number);
}

/**
 * One vote's detail page: { date, title, summary: { yeas, nays, abstentions, total, result }, ballots: [{ senatorId, name,
 * affiliation, province, ballot: 'Y'|'N'|'A'|null }] }. Every senator in office on that day is listed; ballot null = no vote recorded.
 */
function parseVoteDetail(html, { voteId, session = SESSION } = {}) {
  const rows = rowsOf(table(html));
  const headers = cellsOf(rows[0] || '').map(cellText);
  if (headers.join('|') !== 'Senator|Affiliation|Province/Territory|Yea|Nay|Abstention') throw new Error(`vote ${voteId}: unexpected columns ${headers.join(' | ')}`);
  const ballots = rows.slice(1).map((tr) => {
    const c = cellsOf(tr);
    const link = new RegExp(`href="/en/in-the-chamber/votes/senator/(\\d+)/${session}"`).exec(c[0] || '');
    if (c.length !== 6 || !link) throw new Error(`vote ${voteId}: unreadable senator row ${cellText(tr).slice(0, 80)}`);
    const marks = c.slice(3).map((td) => { const o = /data-order="([^"]*)"/.exec(td); const marked = o && o[1] === 'aaa'; const empty = o && o[1] === 'zzz'; if (!marked && !empty) throw new Error(`vote ${voteId}: unexpected ballot cell`); if (marked !== /<i[^>]*fa-times/.test(td)) throw new Error(`vote ${voteId}: ballot mark and icon disagree`); return marked; });
    if (marks.filter(Boolean).length > 1) throw new Error(`vote ${voteId}: senator ${link[1]} has more than one ballot`);
    const k = marks.indexOf(true);
    return { senatorId: Number(link[1]), name: cellText(c[0]), affiliation: cellText(c[1]), province: cellText(c[2]), ballot: k < 0 ? null : ['Y', 'N', 'A'][k] };
  });
  if (new Set(ballots.map((b) => b.senatorId)).size !== ballots.length) throw new Error(`vote ${voteId}: a senator is listed twice`);
  const text = pageText(html);
  const sm = /Summary Yea (\d+) Nay (\d+) Abstention (\d+) Total (\d+) (\w+)/.exec(text);
  if (!sm) throw new Error(`vote ${voteId}: no published summary`);
  const head = /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\w+ \d{1,2}, \d{4}) - 4\d ?(?:st|nd|rd|th)? Parliament/.exec(text);
  const date = head ? new Date(`${head[1]} 12:00 UTC`).toISOString().slice(0, 10) : null;
  return { date, summary: { yeas: Number(sm[1]), nays: Number(sm[2]), abstentions: Number(sm[3]), total: Number(sm[4]), result: sm[5] }, ballots };
}

/** Errors when the detail disagrees with its own summary or with the session list. */
function checkVote(listed, detail) {
  const errors = [];
  const n = (b) => detail.ballots.filter((x) => x.ballot === b).length;
  const counted = { yeas: n('Y'), nays: n('N'), abstentions: n('A') };
  for (const k of ['yeas', 'nays', 'abstentions']) {
    if (counted[k] !== detail.summary[k]) errors.push(`vote ${listed.voteId}: ${counted[k]} ${k} listed, summary says ${detail.summary[k]}`);
    if (detail.summary[k] !== listed[k]) errors.push(`vote ${listed.voteId}: ${k} ${detail.summary[k]} on the detail page, ${listed[k]} in the list`);
  }
  if (detail.summary.total !== listed.total) errors.push(`vote ${listed.voteId}: total differs from the list`);
  if (detail.date && detail.date !== listed.date) errors.push(`vote ${listed.voteId}: date ${detail.date} differs from the list (${listed.date})`);
  if (!listed.result.toLowerCase().startsWith(detail.summary.result.toLowerCase())) errors.push(`vote ${listed.voteId}: result differs from the list`);
  return errors;
}

function buildDivisionsDoc({ votes, session = SESSION, retrievedAt }) {
  return {
    jurisdiction: 'CA', chamber: 'Senate', officialSource: OFFICIAL_SOURCE, kind: 'divisions', session,
    divisions: votes.map((v) => ({ voteId: v.voteId, number: v.number, date: v.date, title: v.title, bill: v.bill, yeas: v.yeas, nays: v.nays, abstentions: v.abstentions, total: v.total, result: v.result, journals_url: v.journalsUrl })),
    count: votes.length, latest_date: votes.length ? votes.map((v) => v.date).sort().pop() : null,
    source_name: 'Senate of Canada: votes', source_url: URLS.votes(session), retrieved_at: retrievedAt,
  };
}

/** One document per sitting senator: ballots by voteId and counts over the votes held while the senator was in office. */
function buildSenatorVotesDocs({ senators, votes, details, session = SESSION, retrievedAt }) {
  return senators.map((s) => {
    const ballots = {};
    let listed = 0;
    for (const v of votes) {
      const row = details.get(v.voteId).ballots.find((b) => b.senatorId === s.senatorId);
      if (!row) continue;
      listed += 1;
      if (row.ballot) ballots[String(v.voteId)] = row.ballot;
    }
    const vals = Object.values(ballots);
    const count = (b) => vals.filter((x) => x === b).length;
    return {
      jurisdiction: 'CA', chamber: 'Senate', officialSource: OFFICIAL_SOURCE, kind: 'member-ballots', senatorId: s.senatorId, name: s.name, session,
      ballots, counts: { yea: count('Y'), nay: count('N'), abstention: count('A'), recorded: vals.length },
      in_office: { votes_held: listed, ballots_recorded: vals.length, not_recorded: listed - vals.length },
      source_name: 'Senate of Canada: votes', source_url: URLS.senatorVotes(s.senatorId, session), retrieved_at: retrievedAt,
    };
  });
}

// ── attendance ─────────────────────────────────────────────────────────────────────────────────────────────────────
const ATTENDANCE_HEADERS = ['Name', 'Affiliation', 'Sitting Days', 'Present and Attending to Senate Business', 'Other Public Business (Sitting Days)', 'Absent Due to Illness', 'Leave'];

/** Register: { session, asOf, rows: [{ senatorId, name, affiliation, sittingDays, present, otherPublicBusiness, illness, leave }], rejected }. */
function parseAttendance(html, { session = SESSION } = {}) {
  const text = pageText(html);
  if (!text.includes(`Senators' Attendance and Activities on Sitting Days ${session}`)) throw new Error(`the attendance register is not for session ${session}`);
  const asOf = (/Information as of (\w+ \d{4})/.exec(text) || [])[1];
  if (!asOf) throw new Error('the attendance register has no "Information as of" date');
  const rows = rowsOf(table(html));
  const headers = cellsOf(rows[0] || '').map(cellText);
  if (headers.join('|') !== ATTENDANCE_HEADERS.join('|')) throw new Error(`unexpected attendance columns: ${headers.join(' | ')}`);
  const out = [];
  const rejected = [];
  for (const tr of rows.slice(1)) {
    const link = new RegExp(`href="/en/attendance/senator/(\\d+)/${session}"`).exec(tr);
    if (!link) continue; // letter headings
    const c = cellsOf(tr).map(cellText);
    try {
      if (c.length !== 7) throw new Error(`${c.length} cells`);
      const [sittingDays, present, otherPublicBusiness, illness, leave] = c.slice(2).map(int);
      if (present + otherPublicBusiness + illness + leave !== sittingDays) throw new Error(`present ${present} + other public business ${otherPublicBusiness} + illness ${illness} + leave ${leave} != sitting days ${sittingDays}`);
      out.push({ senatorId: Number(link[1]), name: c[0], affiliation: c[1], sittingDays, present, otherPublicBusiness, illness, leave });
    } catch (err) { rejected.push({ senatorId: Number(link[1]), name: c[0], reason: err.message }); }
  }
  if (new Set(out.map((r) => r.senatorId)).size !== out.length) throw new Error('a senator is listed twice in the attendance register');
  return { session, asOf, rows: out, rejected };
}

function buildAttendanceDoc({ senator, row, session = SESSION, asOf, retrievedAt }) {
  return {
    jurisdiction: 'CA', chamber: 'Senate', officialSource: OFFICIAL_SOURCE, kind: 'senate-attendance', senatorId: senator.senatorId, name: senator.name, session,
    as_of: asOf, sitting_days: row.sittingDays, present: row.present, other_public_business: row.otherPublicBusiness, absent_illness: row.illness, leave: row.leave,
    source_name: "Senate of Canada: Senators' Attendance and Activities on Sitting Days", source_url: URLS.senatorAttendance(senator.senatorId, session),
    register_url: URLS.attendance, definitions_url: URLS.attendanceDefinitions, retrieved_at: retrievedAt,
  };
}

// ── expenses ───────────────────────────────────────────────────────────────────────────────────────────────────────
const EXPENSE_HEADERS = ['Name', 'Affiliation', 'Province (designation)', 'Office Expenses', 'Living Expenses', 'Hospitality Expenses', 'Travel Expenses', 'Contract(s) Awarded'];
// '*' = disclosed under the Senate House Officers tab (Speaker, leaders, whips…: office budgets consolidated).
const HO = 'house_officers';
const money = (s) => { const t = String(s).trim(); if (/^N\/A$/i.test(t)) return null; if (t === '*') return HO; const m = /^(-)?\$([\d,]+\.\d{2})$/.exec(t); if (!m) throw new Error(`unexpected amount "${t}"`); return Number(`${m[1] || ''}${m[2].replace(/,/g, '')}`); };
const quarterOf = (start) => ({ year: Number(start.slice(0, 4)), quarter: Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1 });

/** The periods offered by the report (newest first): ['2026-07-01/2026-09-30', ...]. */
function parseExpensePeriods(html) {
  const text = pageText(html);
  const periods = [...new Set([...text.matchAll(/(\d{4}-\d{2}-\d{2}) \/ (\d{4}-\d{2}-\d{2})/g)].map((m) => `${m[1]}/${m[2]}`))];
  if (!periods.length) throw new Error('no reporting periods found in the expenditure report');
  return periods.sort().reverse();
}

/** One quarter's table: { start, end, rows: [{ name, affiliation, province, memberId, office, living, hospitality, travel, contracts }] }. */
function parseExpenseQuarter(html) {
  const text = pageText(html);
  const p = /Period: (\d{4}-\d{2}-\d{2}) \/ (\d{4}-\d{2}-\d{2})/.exec(text);
  if (!p) throw new Error('the expenditure report shows no period');
  const rows = rowsOf(table(html));
  const headers = cellsOf(rows[0] || '').map(cellText);
  if (headers.join('|') !== EXPENSE_HEADERS.join('|')) throw new Error(`unexpected expenditure columns: ${headers.join(' | ')}`);
  const out = rows.slice(1).map((tr) => {
    const c = cellsOf(tr);
    if (c.length !== 8) throw new Error(`expenditure row with ${c.length} cells`);
    const ids = [...new Set([...tr.matchAll(/MemberId=(\d+)/g)].map((m) => Number(m[1])))];
    if (ids.length > 1) throw new Error(`expenditure row with several MemberIds: ${cellText(c[0])}`);
    const [office, living, hospitality, travel] = c.slice(3, 7).map(cellText).map(money);
    if ([office, living, hospitality, travel].some((v) => v === null)) throw new Error(`missing amount for ${cellText(c[0])}`);
    if ([living, travel].includes(HO)) throw new Error(`living or travel expenses of ${cellText(c[0])} are not shown`);
    // "Contract(s) Awarded" is not an amount: N/A (none), Details (link to the contracts), or * (House Officers tab).
    const k = cellText(c[7]);
    if (!['N/A', 'Details', '*'].includes(k)) throw new Error(`unexpected contracts cell "${k}" for ${cellText(c[0])}`);
    const contractsLink = /href="(\/en\/proactive\/summary\/details\/[^"]*Expense=Contract[^"]*)"/.exec(c[7]);
    if (k === 'Details' && !contractsLink) throw new Error(`contracts "Details" without a link for ${cellText(c[0])}`);
    const houseOfficer = office === HO || hospitality === HO || k === '*';
    return {
      name: cellText(c[0]).replace(/\s*\*$/, ''), houseOfficer, affiliation: cellText(c[1]), province: cellText(c[2]), memberId: ids[0] || null, office, living, hospitality, travel,
      contractsAwarded: k === 'Details' ? true : k === 'N/A' ? false : null, contractsUrl: contractsLink ? `${HOST}${decodeHtml(contractsLink[1])}` : null,
    };
  });
  return { start: p[1], end: p[2], rows: out };
}

/** The sitting senator a row belongs to: MemberId when present (must agree with the name), else unique name + province match. */
function matchExpenseRow(row, senators) {
  const nameKey = fold(row.name);
  const prov = fold(row.province);
  const sameName = (s) => fold(s.sortName) === nameKey || fold(`${s.lastName}, ${s.firstName}`) === nameKey;
  if (row.memberId) {
    const s = senators.find((x) => x.senatorId === row.memberId);
    if (!s) return { senator: null, reason: 'MemberId is not a sitting senator' };
    if (!fold(row.name).startsWith(fold(s.lastName))) return { senator: null, reason: `MemberId ${row.memberId} belongs to ${s.name}, row names ${row.name}` };
    return { senator: s };
  }
  const hits = senators.filter((s) => sameName(s) && prov.startsWith(fold(s.province)));
  if (hits.length === 1) return { senator: hits[0] };
  return { senator: null, reason: hits.length ? 'several sitting senators match' : 'no sitting senator matches' };
}

function buildExpensesDoc({ senator, quarters, retrievedAt }) {
  return {
    jurisdiction: 'CA', chamber: 'Senate', officialSource: OFFICIAL_SOURCE, kind: 'member-expenditures', senatorId: senator.senatorId, name: senator.name, currency: 'CAD',
    // total = office + living + hospitality + travel, only when all four are shown in the Senators tab (not for House Officers)
    quarters: quarters.map((q) => ({ ...q, total: q.house_officer_budget ? null : Math.round((q.office + q.living + q.hospitality + q.travel) * 100) / 100 })).sort((a, b) => (a.start < b.start ? 1 : -1)),
    source_name: "Senate of Canada: Senators' Public Disclosure Expenditures Report", source_url: URLS.expensesIndex, retrieved_at: retrievedAt,
  };
}

// ── network ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function getText(url, { fetchImpl = fetch, tries = 3 } = {}) {
  let last;
  for (let i = 1; i <= tries; i += 1) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status} for ${url}`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (err) {
      last = err;
      if (!err.transient && !/fetch failed|ECONN|ETIMEDOUT|aborted|timeout/i.test(String(err.message))) break;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
  throw last;
}

/** Sitting official senators from the stored roster (the records are matched to these ids; the roster is never changed). */
function sittingSenators(members) {
  return members.filter((m) => m.officialSource === OFFICIAL_SOURCE && m.chamber === 'Senate' && m.status === 'sitting' && Number.isInteger(m.senatorId) && m.id === memberDocId(m.senatorId))
    .map((m) => ({ senatorId: m.senatorId, name: m.name, firstName: m.firstName, lastName: m.lastName, sortName: m.sortName, province: m.province, affiliation: m.affiliation }))
    .sort((a, b) => a.senatorId - b.senatorId);
}

async function fetchVotes({ senators, retrievedAt, fetchImpl, session = SESSION, pauseMs = 400 }) {
  const votes = parseVoteList(await getText(URLS.votes(session), { fetchImpl }), { session });
  if (votes.length < MIN_VOTES) return { errors: ['the session list has no recorded votes'] };
  const details = new Map();
  const errors = [];
  await H.mapLimited(votes, 2, async (v) => {
    const d = parseVoteDetail(await getText(URLS.vote(v.voteId, session), { fetchImpl }), { voteId: v.voteId, session });
    errors.push(...checkVote(v, d));
    details.set(v.voteId, d);
  }, pauseMs);
  const ids = new Set(senators.map((s) => s.senatorId));
  const listedIds = new Set();
  const departed = new Map(); // listed in a vote but no longer sitting: kept in the vote tallies, no senator document
  for (const d of details.values()) for (const b of d.ballots) { listedIds.add(b.senatorId); if (!ids.has(b.senatorId)) departed.set(b.senatorId, b.name); }
  return {
    errors, votes, details,
    divisionsDoc: buildDivisionsDoc({ votes, session, retrievedAt }),
    memberDocs: errors.length ? [] : buildSenatorVotesDocs({ senators, votes, details, session, retrievedAt }),
    notes: {
      departedSenatorsInVotes: [...departed.entries()].map(([id, name]) => `${name} (${id})`),
      sittingNeverListed: senators.filter((s) => !listedIds.has(s.senatorId)).map((s) => `${s.name} (${s.senatorId})`),
    },
  };
}

async function fetchAttendance({ senators, retrievedAt, fetchImpl, session = SESSION }) {
  const reg = parseAttendance(await getText(URLS.attendance, { fetchImpl }), { session });
  const byId = new Map(reg.rows.map((r) => [r.senatorId, r]));
  const docs = [];
  const missing = [];
  const mismatched = [];
  for (const s of senators) {
    const row = byId.get(s.senatorId);
    if (!row) { missing.push(`${s.name} (${s.senatorId})`); continue; }
    if (!fold(row.name).startsWith(fold(s.lastName))) { mismatched.push(`${s.senatorId}: register names ${row.name}, roster ${s.name}`); continue; }
    docs.push(buildAttendanceDoc({ senator: s, row, session, asOf: reg.asOf, retrievedAt }));
  }
  const ids = new Set(senators.map((s) => s.senatorId));
  const errors = [...reg.rejected.filter((r) => ids.has(r.senatorId)).map((r) => `attendance row of ${r.name} does not add up: ${r.reason}`), ...mismatched];
  return { errors, docs: errors.length ? [] : docs, asOf: reg.asOf, missing, departedInRegister: reg.rows.filter((r) => !ids.has(r.senatorId)).map((r) => `${r.name} (${r.senatorId})`) };
}

async function fetchExpenses({ senators, retrievedAt, fetchImpl, from = EXPENSES_FROM, pauseMs = 400 }) {
  // The report without a period shows the latest quarter and lists every period offered.
  const index = await getText(URLS.expensesLatest, { fetchImpl });
  const latest = parseExpenseQuarter(index);
  const periods = parseExpensePeriods(index).filter((p) => p.slice(0, 10) >= from);
  const byQuarter = new Map([[`${latest.start}/${latest.end}`, latest]]);
  await H.mapLimited(periods.filter((p) => !byQuarter.has(p)), 2, async (p) => {
    const { year, quarter } = quarterOf(p.slice(0, 10));
    const q = parseExpenseQuarter(await getText(URLS.expensesData(year, quarter), { fetchImpl }));
    if (`${q.start}/${q.end}` !== p) throw new Error(`requested ${p}, the report returned ${q.start}/${q.end}`);
    byQuarter.set(p, q);
  }, pauseMs);
  const perSenator = new Map(senators.map((s) => [s.senatorId, []]));
  const unmatched = [];
  const errors = [];
  for (const p of periods) {
    const q = byQuarter.get(p);
    if (!q) { errors.push(`quarter ${p} was not read`); continue; }
    const seen = new Set();
    const { year, quarter } = quarterOf(q.start);
    for (const row of q.rows) {
      const { senator, reason } = matchExpenseRow(row, senators);
      if (!senator) { unmatched.push({ quarter: p, name: row.name, province: row.province, memberId: row.memberId, reason }); continue; }
      if (seen.has(senator.senatorId)) { errors.push(`${p}: ${senator.name} appears twice`); continue; }
      seen.add(senator.senatorId);
      const shown = (v) => (v === HO ? null : v);
      perSenator.get(senator.senatorId).push({ start: q.start, end: q.end, office: shown(row.office), living: row.living, hospitality: shown(row.hospitality), travel: row.travel, contracts_awarded: row.contractsAwarded, contracts_url: row.contractsUrl, house_officer_budget: row.houseOfficer, source_url: URLS.expensesPage(year, quarter) });
    }
  }
  // A row that names a sitting senator but could not be matched (ambiguous / MemberId disagreement) is an error, not a skip.
  const sittingNames = new Set(senators.map((s) => fold(s.lastName)));
  for (const u of unmatched) if (u.reason !== 'no sitting senator matches' && u.reason !== 'MemberId is not a sitting senator') errors.push(`${u.quarter}: ${u.name}: ${u.reason}`);
  const docs = senators.filter((s) => perSenator.get(s.senatorId).length).map((s) => buildExpensesDoc({ senator: s, quarters: perSenator.get(s.senatorId), retrievedAt }));
  return {
    errors, docs: errors.length ? [] : docs, periods,
    noQuarter: senators.filter((s) => !perSenator.get(s.senatorId).length).map((s) => `${s.name} (${s.senatorId})`),
    unmatchedRows: unmatched.map((u) => ({ ...u, possiblySitting: sittingNames.has(fold(u.name.split(',')[0])) })),
  };
}

module.exports = {
  HOST, SESSION, URLS, COLLECTIONS, DIVISIONS_DOC_ID, memberDocId, OFFICIAL_SOURCE, EXPENSES_FROM, BALLOT,
  parseVoteList, parseVoteDetail, checkVote, buildDivisionsDoc, buildSenatorVotesDocs,
  parseAttendance, buildAttendanceDoc, parseExpensePeriods, parseExpenseQuarter, matchExpenseRow, buildExpensesDoc, quarterOf,
  sittingSenators, fetchVotes, fetchAttendance, fetchExpenses, getText,
  canonical: H.canonical, sha256: H.sha256, contentFingerprint: H.contentFingerprint, fingerprintStored: H.fingerprintStored,
};
