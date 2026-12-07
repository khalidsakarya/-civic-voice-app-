/**
 * Senate of Canada records written by engine/canada-senate-records-update.cjs (official sencanada.ca pages):
 *   member_votes/ca-senate-divisions     recorded (standing) votes of the session (shared)
 *   member_votes/ca-sen-<senatorId>      the senator's Yea / Nay / Abstention per vote, counts over votes held while in office
 *   member_attendance/ca-sen-<senatorId> "Senators' Attendance and Activities on Sitting Days" counts, as published
 *   member_expenses/ca-sen-<senatorId>   quarterly Senators' Public Disclosure Expenditures Report amounts
 * Reproduced under the Senate's published permission (docs/senate-records-reuse.md): accurate, attributed, linked to the
 * original, labelled as not official, non-commercial. Pure helpers only: no Firestore access here.
 */
import { caBillUrl } from './canadianMpRecords';

export const CA_SENATE_DIVISIONS_DOC = 'ca-senate-divisions';
export const CA_SENATE_RECORDS_MANAGED_BY = 'civic-voice-app engine/canada-senate-records-update.cjs';
export const caSenRecordId = (senatorId) => `ca-sen-${senatorId}`;

const SEN = 'https://sencanada.ca';
export const senateVoteUrl = (voteId, session) => `${SEN}/en/in-the-chamber/votes/details/${voteId}/${session}`;
export const SENATE_TITLES = {
  votes: 'Votes',
  attendance: "Senators' Attendance and Activities on Sitting Days",
  expenses: "Senators' Public Disclosure Expenditures Report",
};

/** A record written by the Senate records pipeline (never a legacy CA-SEN-<name> document). */
export const isManagedSenateRecord = (d) => !!d && d.officialSource === 'sencanada' && !!d.data_refresh && d.data_refresh.managed_by === CA_SENATE_RECORDS_MANAGED_BY;

const LABEL = { Y: 'Yea', N: 'Nay', A: 'Abstention' };
const parseSession = (s) => { const m = /^(\d+)-(\d+)$/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2])] : null; };

/**
 * The senator's voting record joined with the session's votes, newest first.
 * Votes without a recorded ballot are listed ("No recorded vote") only when the votes held since the appointment date add up
 * to the published in-office count; otherwise only recorded ballots are listed (never a guessed absence).
 */
export function prepareSenatorVotingRecord(divisionsDoc, memberDoc, { nominationDate } = {}) {
  if (!isManagedSenateRecord(divisionsDoc) || !isManagedSenateRecord(memberDoc) || divisionsDoc.session !== memberDoc.session) return null;
  const session = divisionsDoc.session;
  const ps = parseSession(session);
  const ballots = memberDoc.ballots || {};
  const inOffice = memberDoc.in_office || {};
  const divisions = divisionsDoc.divisions || [];
  const sinceAppointment = nominationDate ? divisions.filter((d) => d.date >= nominationDate) : [];
  const listAbsences = !!nominationDate && sinceAppointment.length === inOffice.votes_held;
  const rows = divisions
    .filter((d) => ballots[String(d.voteId)] || (listAbsences && d.date >= nominationDate))
    .map((d) => {
      const ballot = ballots[String(d.voteId)] || null;
      return {
        voteId: d.voteId, number: d.number, date: d.date, title: d.title, result: d.result, bill: d.bill || null, ballot,
        ballotLabel: ballot ? LABEL[ballot] : 'No recorded vote',
        tally: `Yeas ${d.yeas} · Nays ${d.nays} · Abstentions ${d.abstentions}`,
        voteUrl: senateVoteUrl(d.voteId, session),
        journalsUrl: d.journals_url || null,
        billUrl: d.bill && ps ? caBillUrl(ps[0], ps[1], d.bill) : null,
      };
    })
    .sort((a, b) => b.number - a.number);
  return {
    rows, listAbsences, session, counts: memberDoc.counts || {}, inOffice, total: divisionsDoc.count || divisions.length,
    latestDate: divisionsDoc.latest_date || null, retrievedAt: memberDoc.retrieved_at || null, sourceUrl: memberDoc.source_url, listUrl: divisionsDoc.source_url,
  };
}

/** filter: all | bills | Y | N | A | none */
export function filterSenateVotingRows(rows, { filter = 'all', search = '' } = {}) {
  const q = String(search).trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (filter === 'bills' && !r.bill) return false;
    if (['Y', 'N', 'A'].includes(filter) && r.ballot !== filter) return false;
    if (filter === 'none' && r.ballot) return false;
    if (q && !`${r.title} ${r.bill || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export const sessionLabel = (session) => {
  const ps = parseSession(session);
  const ord = (n) => ({ 1: '1st', 2: '2nd', 3: '3rd' }[n] || `${n}th`);
  return ps ? `${ord(ps[0])} Parliament, ${ord(ps[1])} session` : String(session || '');
};

export const prepareSenatorAttendance = (d) => (isManagedSenateRecord(d) ? {
  session: d.session, asOf: d.as_of, sittingDays: d.sitting_days, present: d.present, otherPublicBusiness: d.other_public_business,
  illness: d.absent_illness, leave: d.leave, sourceUrl: d.source_url, registerUrl: d.register_url, definitionsUrl: d.definitions_url, retrievedAt: d.retrieved_at || null,
} : null);

export const prepareSenatorExpenses = (d) => (isManagedSenateRecord(d) ? {
  quarters: d.quarters || [], sourceUrl: d.source_url, retrievedAt: d.retrieved_at || null, houseOfficer: (d.quarters || []).some((q) => q.house_officer_budget),
} : null);
