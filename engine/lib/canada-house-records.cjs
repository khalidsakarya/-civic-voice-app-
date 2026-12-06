/**
 * House of Commons member records from official ourcommons.ca open data (no scraping of rendered pages):
 *
 *   - Recorded divisions of the current session  members/en/votes/xml + members/en/votes/<P>/<S>/<N>/xml
 *       -> member_votes/ca-house-divisions        (one shared list: number, date, subject, result, tallies, bill)
 *       -> member_votes/ca-mp-<PersonId>          (each sitting MP's recorded ballot per division, plus counts)
 *   - Committee memberships, parliamentary positions and associations  members/en/<PersonId>/xml
 *       -> member_committees/ca-mp-<PersonId>
 *   - Members' quarterly expenditures (Summary of Expenditures CSV, from April 2025)  proactivedisclosure/en/members
 *       -> member_expenses/ca-mp-<PersonId>
 *
 * Facts are stored as published. "Not recorded" means the House published no ballot for the MP in a division held during
 * their current term: the House does not publish attendance, and a member can be present without voting (the Speaker
 * votes only to break a tie). Nothing here is a percentage or a ranking.
 * Pure parsing/building/validation functions plus network fetchers. Importing this file performs no network access.
 */
'use strict';

const R = require('./mp-roster.cjs');
const P = require('./canada-pm-profile.cjs'); // canonical(), sha256(), contentFingerprint()

const UA = 'CivicVoiceCanada-ingest/1.0 (+https://github.com/khalidsakarya/-civic-voice-app-)';
const BASE = 'https://www.ourcommons.ca';
const URLS = Object.freeze({
  roster: R.ROSTER_URL,
  divisions: `${BASE}/members/en/votes/xml`,
  division: (p, s, n) => `${BASE}/members/en/votes/${p}/${s}/${n}/xml`,
  divisionPage: (p, s, n) => `${BASE}/members/en/votes/${p}/${s}/${n}`,
  memberXml: (id) => `${BASE}/members/en/${id}/xml`,
  memberPage: (id) => `${BASE}/members/en/${id}`,
  memberVotes: (id) => `${BASE}/members/en/${id}/votes`,
  expensesIndex: `${BASE}/proactivedisclosure/en/members`,
});
const COLLECTIONS = Object.freeze({ votes: 'member_votes', committees: 'member_committees', expenses: 'member_expenses' });
const DIVISIONS_DOC_ID = 'ca-house-divisions';
const memberDocId = (personId) => `ca-mp-${personId}`;
const OFFICIAL_SOURCE = 'ourcommons';
/** Quarters of the Members' expenditure reports kept per MP: from the quarter in which the 45th Parliament was elected. */
const EXPENSES_FROM = '2025-04-01';
const EXPENSE_COLUMNS = ['Name', 'Constituency', 'Caucus', 'Salaries', 'Travel', 'Hospitality', 'Contracts'];
const BALLOT_CODES = Object.freeze({ Yea: 'Y', Nay: 'N', Paired: 'P' });

const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const toInt = (s) => (/^\d+$/.test(String(s)) ? Number(s) : null);

/** One XML record's child elements as strings (nil/empty elements give null). */
function xmlFields(block, tags) {
  const out = {};
  for (const tag of tags) {
    if (new RegExp(`<${tag}[^>]*xsi:nil="true"[^>]*/>`).test(block) || new RegExp(`<${tag}\\s*/>`).test(block)) { out[tag] = null; continue; }
    const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(block);
    const v = m ? R.decodeXml(m[1]).trim() : null;
    out[tag] = v === '' ? null : v;
  }
  return out;
}
const records = (xml, tag) => [...String(xml).matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);

// ── divisions ──────────────────────────────────────────────────────────────────────────────────────────────────────
const DIVISION_TAGS = ['ParliamentNumber', 'SessionNumber', 'DecisionEventDateTime', 'DecisionDivisionNumber', 'DecisionDivisionSubject', 'DecisionResultName',
  'DecisionDivisionNumberOfYeas', 'DecisionDivisionNumberOfNays', 'DecisionDivisionNumberOfPaired', 'DecisionDivisionDocumentTypeName', 'BillNumberCode'];

/** The session's list of recorded divisions. Throws if the feed is not the expected document or mixes sessions. */
function parseDivisionList(xml) {
  if (!/<ArrayOfVote[\s>]/.test(String(xml))) throw new Error('not a House of Commons divisions feed');
  const rows = records(xml, 'Vote').map((b) => xmlFields(b, DIVISION_TAGS));
  if (!rows.length) throw new Error('the divisions feed lists no division');
  const sessions = new Set(rows.map((r) => `${r.ParliamentNumber}-${r.SessionNumber}`));
  if (sessions.size !== 1) throw new Error(`the divisions feed mixes sessions: ${[...sessions].join(', ')}`);
  const divisions = rows.map((r) => ({
    number: toInt(r.DecisionDivisionNumber),
    date: String(r.DecisionEventDateTime || '').slice(0, 10),
    subject: r.DecisionDivisionSubject,
    result: r.DecisionResultName,
    yeas: toInt(r.DecisionDivisionNumberOfYeas),
    nays: toInt(r.DecisionDivisionNumberOfNays),
    paired: toInt(r.DecisionDivisionNumberOfPaired),
    type: r.DecisionDivisionDocumentTypeName || null,
    bill: r.BillNumberCode || null,
  })).sort((a, b) => b.number - a.number);
  return { parliament: toInt(rows[0].ParliamentNumber), session: toInt(rows[0].SessionNumber), divisions };
}

const PARTICIPANT_TAGS = ['ParliamentNumber', 'SessionNumber', 'DecisionDivisionNumber', 'PersonId', 'VoteValueName', 'IsVoteYea', 'IsVoteNay', 'IsVotePaired'];

/**
 * One division's recorded ballots: [{ personId, ballot: 'Y'|'N'|'P', paired }]. A paired member is normally recorded as
 * "Paired"; the House also publishes members recorded as Yea or Nay with the paired flag, and counts them in both tallies.
 * Throws on an unexpected document or ballot.
 */
function parseDivisionDetail(xml, { parliament, session, number }) {
  if (!/<ArrayOfVoteParticipant[\s>]/.test(String(xml))) throw new Error(`division ${number}: not a vote participants feed`);
  return records(xml, 'VoteParticipant').map((b) => {
    const r = xmlFields(b, PARTICIPANT_TAGS);
    if (toInt(r.ParliamentNumber) !== parliament || toInt(r.SessionNumber) !== session || toInt(r.DecisionDivisionNumber) !== number) throw new Error(`division ${number}: a participant belongs to another division`);
    const ballot = BALLOT_CODES[r.VoteValueName];
    const yea = r.IsVoteYea === 'true';
    const nay = r.IsVoteNay === 'true';
    const paired = r.IsVotePaired === 'true';
    const consistent = (ballot === 'Y' && yea && !nay) || (ballot === 'N' && nay && !yea) || (ballot === 'P' && paired && !yea && !nay);
    if (!consistent || ![r.IsVoteYea, r.IsVoteNay, r.IsVotePaired].every((v) => v === 'true' || v === 'false')) throw new Error(`division ${number}: unexpected ballot for PersonId ${r.PersonId}`);
    const personId = toInt(r.PersonId);
    if (!personId) throw new Error(`division ${number}: participant without a PersonId`);
    return { personId, ballot, paired };
  });
}

/** Errors when a division's recorded ballots do not add up to its published tallies. Pure. */
function checkDivisionTallies(division, ballots) {
  const n = { Y: 0, N: 0, P: 0 };
  const seen = new Set();
  const errors = [];
  for (const b of ballots) {
    if (seen.has(b.personId)) errors.push(`division ${division.number}: PersonId ${b.personId} listed twice`);
    seen.add(b.personId);
    if (b.ballot !== 'P') n[b.ballot] += 1;
    if (b.paired) n.P += 1;
  }
  if (n.Y !== division.yeas || n.N !== division.nays || n.P !== division.paired) errors.push(`division ${division.number}: ballots ${n.Y}/${n.N}/${n.P} do not match the published tallies ${division.yeas}/${division.nays}/${division.paired}`);
  return errors;
}

function buildDivisionsDoc({ parliament, session, divisions, retrievedAt }) {
  return {
    jurisdiction: 'CA', chamber: 'House', officialSource: OFFICIAL_SOURCE, kind: 'divisions', parliament, session,
    divisions, count: divisions.length, latest_date: divisions.reduce((m, d) => (d.date > m ? d.date : m), ''),
    source_name: 'House of Commons of Canada, recorded divisions (open data)', source_url: URLS.divisions, retrieved_at: retrievedAt,
  };
}

function validateDivisionsDoc(doc, { today }) {
  const e = [];
  if (!Number.isInteger(doc.parliament) || !Number.isInteger(doc.session)) e.push('parliament/session missing');
  const nums = doc.divisions.map((d) => d.number);
  if (new Set(nums).size !== nums.length) e.push('duplicate division numbers');
  const max = Math.max(...nums);
  if (nums.length !== max || Math.min(...nums) !== 1) e.push(`division numbers are not 1..${max} (${nums.length} listed)`);
  for (const d of doc.divisions) {
    if (!Number.isInteger(d.number) || !isIsoDate(d.date) || d.date > today) e.push(`division ${d.number}: bad date ${d.date}`);
    if (!d.subject || !d.result) e.push(`division ${d.number}: subject or result missing`);
    if (![d.yeas, d.nays, d.paired].every(Number.isInteger)) e.push(`division ${d.number}: tallies missing`);
  }
  return e.slice(0, 20);
}

/**
 * Each sitting MP's ballots in the session. `counts` covers every ballot of the session (an MP re-elected in a by-election
 * keeps the ballots of the earlier term); `term` covers only divisions held on or after the start of the current term
 * (roster FromDateTime, which a change of caucus does not reset). The Speaker votes only to break a tie. Pure.
 */
function buildMemberVotesDocs({ members, divisions, ballotsByDivision, parliament, session, retrievedAt, speakerIds = new Set() }) {
  return members.map((m) => {
    const ballots = {};
    const counts = { yea: 0, nay: 0, paired: 0 };
    let held = 0;
    let recordedInTerm = 0;
    for (const d of divisions) {
      const b = (ballotsByDivision.get(d.number) || new Map()).get(m.personId);
      if (b) { ballots[String(d.number)] = b; counts[{ Y: 'yea', N: 'nay', P: 'paired' }[b]] += 1; }
      if (d.date >= m.termStart) { held += 1; if (b) recordedInTerm += 1; }
    }
    const recorded = counts.yea + counts.nay + counts.paired;
    return {
      jurisdiction: 'CA', chamber: 'House', officialSource: OFFICIAL_SOURCE, kind: 'member-ballots', personId: m.personId, name: m.name,
      parliament, session, ballots, counts: { ...counts, recorded },
      term: { start: m.termStart, divisions_held: held, ballots_recorded: recordedInTerm, not_recorded: held - recordedInTerm },
      is_speaker: speakerIds.has(m.personId),
      source_name: 'House of Commons of Canada, recorded divisions (open data)', source_url: URLS.memberVotes(m.personId), retrieved_at: retrievedAt,
    };
  });
}

// ── committees, positions and associations ────────────────────────────────────────────────────────────────────────
/** Current roles from one member's XML profile (roles with no end date, or one in the future). */
function parseMemberRoles(xml, { personId, now }) {
  if (!/<Profile[\s>]|<MemberOfParliamentRole>/.test(String(xml))) throw new Error(`PersonId ${personId}: not a member profile feed`);
  const pid = xmlFields(String(xml), ['PersonId']).PersonId;
  if (pid && toInt(pid) !== personId) throw new Error(`PersonId ${personId}: the profile is for PersonId ${pid}`);
  const current = (to) => !to || to > now;
  const committees = records(xml, 'CommitteeMemberRole').map((b) => xmlFields(b, ['ParliamentNumber', 'SessionNumber', 'AffiliationRoleName', 'CommitteeName', 'FromDateTime', 'ToDateTime']))
    .filter((r) => r.CommitteeName && current(r.ToDateTime))
    .map((r) => ({ name: r.CommitteeName, role: r.AffiliationRoleName || 'Member', from: String(r.FromDateTime || '').slice(0, 10) || null, parliament: toInt(r.ParliamentNumber), session: toInt(r.SessionNumber) }));
  const positions = records(xml, 'ParliamentaryPositionRole').map((b) => xmlFields(b, ['Title', 'FromDateTime', 'ToDateTime']))
    .filter((r) => r.Title && current(r.ToDateTime))
    .map((r) => ({ title: r.Title, from: String(r.FromDateTime || '').slice(0, 10) || null }));
  const associations = records(xml, 'ParliamentaryAssociationsandInterparliamentaryGroupRole').map((b) => xmlFields(b, ['AssociationMemberRoleType', 'Title', 'Organization']))
    .filter((r) => r.Organization)
    .map((r) => ({ organization: r.Organization, role: r.Title || r.AssociationMemberRoleType || 'Member' }));
  const byName = (a, b) => (a.name || a.title || a.organization).localeCompare(b.name || b.title || b.organization);
  return { committees: committees.sort(byName), positions: positions.sort(byName), associations: associations.sort(byName) };
}

/** PersonIds of members whose current position is Speaker of the House (from their committee/role documents). */
const speakerIdsFrom = (committeeDocs) => new Set(committeeDocs.filter((d) => (d.positions || []).some((p) => /^Speaker$|^Speaker of the House of Commons$/i.test(p.title))).map((d) => d.personId));

function buildCommitteesDoc({ member, roles, retrievedAt }) {
  return {
    jurisdiction: 'CA', chamber: 'House', officialSource: OFFICIAL_SOURCE, kind: 'member-roles', personId: member.personId, name: member.name,
    committees: roles.committees, positions: roles.positions, associations: roles.associations,
    source_name: 'House of Commons of Canada, member profile (open data)', source_url: URLS.memberPage(member.personId), retrieved_at: retrievedAt,
  };
}

// ── quarterly expenditures ────────────────────────────────────────────────────────────────────────────────────────
const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };
const longDate = (s) => {
  const m = /^([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})$/.exec(String(s).trim());
  if (!m || !MONTHS[m[1]]) return null;
  const iso = `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
};

/** Quarter reports listed on the Members' expenditures page: [{ start, end, label, url }], newest first. */
function parseExpenseQuarters(html) {
  const out = [];
  const re = /aria-label="((First|Second|Third|Fourth) Quarter Report\s*[–-]\s*From\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})\s+to\s+([A-Za-z]+\s+\d{1,2},\s+\d{4}))\s*"\s*href="(\/proactivedisclosure\/en\/members\/\d{4}\/[1-4]\?summaryId=[0-9a-f-]{36})"/g;
  for (const m of String(html).replace(/&#x2013;/g, '–').matchAll(re)) {
    const start = longDate(m[3]);
    const end = longDate(m[4]);
    if (start && end) out.push({ start, end, label: m[1].replace(/\s+/g, ' ').trim(), url: `${BASE}${m[5].split('?')[0]}` });
  }
  const seen = new Set();
  return out.filter((q) => !seen.has(q.start) && seen.add(q.start)).sort((a, b) => b.start.localeCompare(a.start));
}

/** The CSV link on one quarter's page. */
function parseQuarterCsvLink(html) {
  const m = /href="(\/proactivedisclosure\/en\/members\/[0-9a-f-]{36}\/csv)"/.exec(String(html));
  return m ? `${BASE}${m[1]}` : null;
}

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i += 1; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i += 1; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** Rows of one quarter's Summary of Expenditures. Throws if the columns change. Amounts in dollars (2 decimals). */
function parseExpenseCsv(text) {
  const rows = parseCsv(text);
  const head = (rows[0] || []).map((h) => h.trim());
  if (JSON.stringify(head) !== JSON.stringify(EXPENSE_COLUMNS)) throw new Error(`unexpected expenditure columns: ${head.join(', ')}`);
  return rows.slice(1).map((r) => {
    const amount = (v) => { const t = String(v || '').trim(); if (t === '') return 0; if (!/^-?\d+(\.\d{1,2})?$/.test(t)) throw new Error(`unexpected amount "${t}"`); return Math.round(Number(t) * 100) / 100; };
    const [name, constituency, caucus, salaries, travel, hospitality, contracts] = r;
    return { name: name.replace(/\s+/g, ' ').trim(), constituency: constituency.trim(), caucus: caucus.trim(), salaries: amount(salaries), travel: amount(travel), hospitality: amount(hospitality), contracts: amount(contracts) };
  });
}

/** Last name and first given name from "Last,  First" / "Last, Hon. First". */
const csvNameParts = (n) => { const [last, rest = ''] = String(n).split(','); return { last: R.fold(last), first: R.fold(rest.replace(/\b(Hon|Right Hon|Rt Hon)\.?\s*/gi, '')).split(' ')[0] || '' }; };

/** The quarter row of one MP: same constituency and last name, else the unique row with the same first and last name. */
function matchExpenseRow(rows, member) {
  const last = R.fold(member.lastName);
  const first = R.fold(member.firstName).split(' ')[0];
  const byRiding = rows.filter((r) => R.fold(r.constituency) === R.fold(member.riding) && csvNameParts(r.name).last === last);
  if (byRiding.length === 1) return byRiding[0];
  if (byRiding.length > 1) return null;
  const byName = rows.filter((r) => { const p = csvNameParts(r.name); return p.last === last && p.first === first; });
  return byName.length === 1 ? byName[0] : null;
}

const round2 = (n) => Math.round(n * 100) / 100;

function buildExpensesDoc({ member, quarters, retrievedAt }) {
  const rows = [];
  for (const q of quarters) {
    const r = matchExpenseRow(q.rows, member);
    if (!r) continue;
    rows.push({ start: q.start, end: q.end, label: q.label, constituency: r.constituency, salaries: r.salaries, travel: r.travel, hospitality: r.hospitality, contracts: r.contracts, total: round2(r.salaries + r.travel + r.hospitality + r.contracts), source_url: q.url });
  }
  return {
    jurisdiction: 'CA', chamber: 'House', officialSource: OFFICIAL_SOURCE, kind: 'member-expenditures', personId: member.personId, name: member.name,
    quarters: rows.sort((a, b) => b.start.localeCompare(a.start)), currency: 'CAD',
    source_name: "House of Commons of Canada, Members' Expenditures Report (Summary of Expenditures)", source_url: URLS.expensesIndex, retrieved_at: retrievedAt,
  };
}

// ── roster ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Sitting MPs from the official roster feed: [{ personId, name, firstName, lastName, riding, termStart }]. */
function sittingMembers(rosterXml) {
  return R.parseRosterXml(rosterXml).filter((r) => !r.ToDateTime).map((r) => ({
    personId: toInt(r.PersonId), firstName: r.PersonOfficialFirstName, lastName: r.PersonOfficialLastName,
    name: `${r.PersonOfficialFirstName} ${r.PersonOfficialLastName}`, riding: r.ConstituencyName, termStart: String(r.FromDateTime || '').slice(0, 10),
  })).filter((m) => m.personId && isIsoDate(m.termStart)).sort((a, b) => a.personId - b.personId);
}

// ── network ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function getText(url, { fetchImpl = fetch, accept = '*/*', tries = 3 } = {}) {
  let last;
  for (let i = 1; i <= tries; i += 1) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: accept }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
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

/** Runs fn over items with limited concurrency and a small pause per request (polite to the source). */
async function mapLimited(items, limit, fn, pauseMs = 150) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next; next += 1;
      out[i] = await fn(items[i], i);
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    }
  }));
  return out;
}

async function fetchRoster({ fetchImpl } = {}) {
  const members = sittingMembers(await getText(URLS.roster, { fetchImpl, accept: 'application/xml' }));
  if (members.length < R.MIN_MEMBERS || members.length > R.TOTAL_SEATS) throw new Error(`the official roster lists ${members.length} sitting MPs`);
  return members;
}

async function fetchVotes({ members, retrievedAt, today, fetchImpl, speakerIds }) {
  const list = parseDivisionList(await getText(URLS.divisions, { fetchImpl, accept: 'application/xml' }));
  const divisionsDoc = buildDivisionsDoc({ ...list, retrievedAt });
  const errors = validateDivisionsDoc(divisionsDoc, { today });
  if (errors.length) return { errors };
  const ballotsByDivision = new Map();
  await mapLimited(list.divisions, 4, async (d) => {
    const ballots = parseDivisionDetail(await getText(URLS.division(list.parliament, list.session, d.number), { fetchImpl, accept: 'application/xml' }), { parliament: list.parliament, session: list.session, number: d.number });
    errors.push(...checkDivisionTallies(d, ballots));
    ballotsByDivision.set(d.number, new Map(ballots.map((b) => [b.personId, b.ballot])));
  });
  if (errors.length) return { errors };
  const memberDocs = buildMemberVotesDocs({ members, divisions: list.divisions, ballotsByDivision, parliament: list.parliament, session: list.session, retrievedAt, speakerIds });
  return { divisionsDoc, memberDocs, errors };
}

async function fetchCommittees({ members, retrievedAt, fetchImpl, now }) {
  const failed = [];
  const docs = (await mapLimited(members, 4, async (m) => {
    try { return buildCommitteesDoc({ member: m, roles: parseMemberRoles(await getText(URLS.memberXml(m.personId), { fetchImpl, accept: 'application/xml' }), { personId: m.personId, now }), retrievedAt }); } catch (err) { failed.push(`${m.personId}: ${String(err.message).slice(0, 120)}`); return null; }
  })).filter(Boolean);
  // A few unreachable profiles keep their previous records; a broad failure stops the whole group.
  return { docs, failed, errors: failed.length > Math.max(5, members.length * 0.05) ? [`${failed.length} member profiles could not be read`] : [] };
}

async function fetchExpenses({ members, retrievedAt, fetchImpl }) {
  const quarters = parseExpenseQuarters(await getText(URLS.expensesIndex, { fetchImpl, accept: 'text/html' })).filter((q) => q.start >= EXPENSES_FROM);
  if (!quarters.length) return { errors: ['no expenditure quarter from April 2025 on is listed'] };
  for (const q of quarters) {
    const csvUrl = parseQuarterCsvLink(await getText(q.url, { fetchImpl, accept: 'text/html' }));
    if (!csvUrl) return { errors: [`no CSV link for ${q.label}`] };
    q.rows = parseExpenseCsv(await getText(csvUrl, { fetchImpl, accept: 'text/csv' }));
    q.csv_url = csvUrl;
  }
  const docs = members.map((m) => buildExpensesDoc({ member: m, quarters, retrievedAt }));
  const latest = quarters[0];
  const unmatched = members.filter((m) => m.termStart <= latest.start && !matchExpenseRow(latest.rows, m)).map((m) => `${m.personId} ${m.name}`);
  const errors = unmatched.length > 5 ? [`${unmatched.length} sitting MPs have no row in ${latest.label}`] : [];
  return { docs, errors, warnings: unmatched.map((u) => `no row in ${latest.label}: ${u}`), quarters: quarters.map(({ start, end, label, url, csv_url: c }) => ({ start, end, label, url, csv_url: c })) };
}

module.exports = {
  URLS, COLLECTIONS, DIVISIONS_DOC_ID, memberDocId, OFFICIAL_SOURCE, EXPENSES_FROM, EXPENSE_COLUMNS,
  parseDivisionList, parseDivisionDetail, checkDivisionTallies, buildDivisionsDoc, validateDivisionsDoc, buildMemberVotesDocs,
  parseMemberRoles, buildCommitteesDoc, speakerIdsFrom, parseExpenseQuarters, parseQuarterCsvLink, parseCsv, parseExpenseCsv, matchExpenseRow, buildExpensesDoc,
  sittingMembers, fetchRoster, fetchVotes, fetchCommittees, fetchExpenses, mapLimited,
  canonical: P.canonical, sha256: P.sha256, contentFingerprint: P.contentFingerprint, fingerprintStored: P.fingerprintStored,
};
