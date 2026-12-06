/**
 * House of Commons member records written by engine/canada-house-records-update.cjs (official ourcommons.ca open data):
 *   member_votes/ca-house-divisions   recorded divisions of the session (shared)
 *   member_votes/ca-mp-<PersonId>     the MP's recorded ballot per division, with session and current-term counts
 *   member_committees/ca-mp-<PersonId> committees, parliamentary positions, associations
 *   member_expenses/ca-mp-<PersonId>  quarterly expenditures (Members' Expenditures Report)
 * Pure helpers only: no Firestore access here.
 */

export const CA_HOUSE_DIVISIONS_DOC = 'ca-house-divisions';
export const CA_HOUSE_RECORDS_MANAGED_BY = 'civic-voice-app engine/canada-house-records-update.cjs';
export const caMpRecordId = (personId) => `ca-mp-${personId}`;

const OC = 'https://www.ourcommons.ca';
export const caDivisionUrl = (parliament, session, number) => `${OC}/members/en/votes/${parliament}/${session}/${number}`;
export const caBillUrl = (parliament, session, bill) => `https://www.parl.ca/legisinfo/en/bill/${parliament}-${session}/${String(bill).toLowerCase()}`;

/** Official pages for an MP's speeches and parliamentary work (links published on the member's House of Commons page). */
export function caMpWorkLinks(personId) {
  if (!Number.isInteger(personId)) return [];
  return [
    { key: 'chamber', label: 'Speeches in the House (Hansard interventions)', url: `${OC}/publicationsearch/en/?per=${personId}&pubType=37` },
    { key: 'committee', label: 'Interventions in committee meetings', url: `${OC}/publicationsearch/en/?per=${personId}&pubType=40017` },
    { key: 'bills', label: 'Bills sponsored (LEGISinfo)', url: `https://www.parl.ca/legisinfo/en/bills?sponsor=${personId}` },
    { key: 'questions', label: 'Written questions', url: `${OC}/written-questions/questions?askedby=${personId}` },
  ];
}

/** Ethics Commissioner public registry search for a member (declarations under the Conflict of Interest Code). */
export const caEthicsRegistryUrl = (name) => `https://www.ethicscanada.ca/en/public-registry?q=${encodeURIComponent(String(name || ''))}`;

/** A record written by the House records pipeline (never a legacy document). */
export const isManagedHouseRecord = (d) => !!d && d.officialSource === 'ourcommons' && !!d.data_refresh && d.data_refresh.managed_by === CA_HOUSE_RECORDS_MANAGED_BY;

const BALLOT_LABEL = { Y: 'Yea', N: 'Nay', P: 'Paired' };

/**
 * The MP's voting record joined with the division list, newest first:
 * { rows: [{ number, date, subject, result, bill, ballot, ballotLabel, divisionUrl, billUrl }], counts, term, isSpeaker,
 *   parliament, session, latestDate, total }.
 * Divisions without a recorded ballot are listed with ballot null ("No recorded vote") only within the current term.
 */
export function prepareMpVotingRecord(divisionsDoc, memberDoc) {
  if (!isManagedHouseRecord(divisionsDoc) || !isManagedHouseRecord(memberDoc)) return null;
  if (divisionsDoc.parliament !== memberDoc.parliament || divisionsDoc.session !== memberDoc.session) return null;
  const { parliament, session } = divisionsDoc;
  const ballots = memberDoc.ballots || {};
  const termStart = (memberDoc.term && memberDoc.term.start) || '';
  const rows = (divisionsDoc.divisions || [])
    .filter((d) => ballots[String(d.number)] || d.date >= termStart)
    .map((d) => {
      const ballot = ballots[String(d.number)] || null;
      return {
        number: d.number, date: d.date, subject: d.subject, result: d.result, bill: d.bill || null, ballot,
        ballotLabel: ballot ? BALLOT_LABEL[ballot] : 'No recorded vote',
        divisionUrl: caDivisionUrl(parliament, session, d.number),
        billUrl: d.bill ? caBillUrl(parliament, session, d.bill) : null,
      };
    })
    .sort((a, b) => b.number - a.number);
  return { rows, counts: memberDoc.counts || {}, term: memberDoc.term || {}, isSpeaker: !!memberDoc.is_speaker, parliament, session, latestDate: divisionsDoc.latest_date || null, total: divisionsDoc.count || rows.length, retrievedAt: memberDoc.retrieved_at || null };
}

/** Filter + search over prepared rows. filter: all | bills | Y | N | none. */
export function filterVotingRows(rows, { filter = 'all', search = '' } = {}) {
  const q = String(search).trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (filter === 'bills' && !r.bill) return false;
    if (filter === 'Y' && r.ballot !== 'Y') return false;
    if (filter === 'N' && r.ballot !== 'N') return false;
    if (filter === 'none' && r.ballot) return false;
    if (q && !`${r.subject} ${r.bill || ''} ${r.number}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

const ordinal = (n) => ({ 1: '1st', 2: '2nd', 3: '3rd' }[n] || `${n}th`);
export const caSessionLabel = (parliament, session) => `${ordinal(parliament)} Parliament, ${ordinal(session)} session`;

export const formatCad = (n) => (Number.isFinite(n) ? `CA$${n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '');

/** Roles document when it is a managed record, else null. */
export const prepareMpRoles = (doc) => (isManagedHouseRecord(doc) ? { committees: doc.committees || [], positions: doc.positions || [], associations: doc.associations || [], sourceUrl: doc.source_url, retrievedAt: doc.retrieved_at || null } : null);

/** Expenditures document when it is a managed record, else null. */
export const prepareMpExpenses = (doc) => (isManagedHouseRecord(doc) ? { quarters: doc.quarters || [], sourceUrl: doc.source_url, retrievedAt: doc.retrieved_at || null } : null);
