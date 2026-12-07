/**
 * Bill detail helpers for the Canadian Legislative Hub. Pure functions; no Firestore, no React.
 *
 * Recorded votes are linked to a bill only where the chamber's own vote record names the bill:
 *   - House of Commons: member_votes/ca-house-divisions (ourcommons.ca open data, `BillNumberCode` per division);
 *   - Senate: member_votes/ca-senate-divisions (sencanada.ca votes list, "Related Bill" per vote).
 * Both documents are written by the approval-gated House and Senate records pipelines; anything else is ignored. A vote is
 * matched on the exact bill number AND the same parliament-session, so C-5 of another session can never be attached.
 */
import { CA_HOUSE_DIVISIONS_DOC, isManagedHouseRecord, caDivisionUrl } from './canadianMpRecords';
import { CA_SENATE_DIVISIONS_DOC, isManagedSenateRecord, senateVoteUrl, SENATE_TITLES } from './canadianSenatorRecords';

export { CA_HOUSE_DIVISIONS_DOC, CA_SENATE_DIVISIONS_DOC, SENATE_TITLES };

export const LEGISINFO_SOURCE = { name: 'LEGISinfo', publisher: 'Library of Parliament, Parliament of Canada', url: 'https://www.parl.ca/legisinfo/en/bills' };

const byDateDesc = (a, b) => (a.date === b.date ? (b.number || 0) - (a.number || 0) : a.date < b.date ? 1 : -1);

/**
 * @returns {{ house: object[], senate: object[], houseSource: object|null, senateSource: object|null }}
 *   house rows:  { number, date, subject, result, yeas, nays, paired, url }
 *   senate rows: { number, voteId, date, title, result, yeas, nays, abstentions, url, journalsUrl }
 */
export function billRecordedVotes(bill, houseDoc, senateDoc) {
  const out = { house: [], senate: [], houseSource: null, senateSource: null };
  const number = bill && bill.billNumber;
  const session = bill && bill.parliamentSession;
  if (!number || !session) return out;
  if (isManagedHouseRecord(houseDoc) && houseDoc.kind === 'divisions' && `${houseDoc.parliament}-${houseDoc.session}` === session) {
    out.houseSource = { name: houseDoc.source_name || 'House of Commons of Canada, recorded divisions (open data)', url: houseDoc.source_url || null, retrievedAt: houseDoc.retrieved_at || null };
    out.house = (houseDoc.divisions || [])
      .filter((d) => d && d.bill === number)
      .map((d) => ({ number: d.number, date: d.date, subject: d.subject, result: d.result, yeas: d.yeas, nays: d.nays, paired: d.paired, url: caDivisionUrl(houseDoc.parliament, houseDoc.session, d.number) }))
      .sort(byDateDesc);
  }
  if (isManagedSenateRecord(senateDoc) && senateDoc.kind === 'divisions' && senateDoc.session === session) {
    out.senateSource = { name: `Senate of Canada, ${SENATE_TITLES.votes}`, url: senateDoc.source_url || null, retrievedAt: senateDoc.retrieved_at || null };
    out.senate = (senateDoc.divisions || [])
      .filter((d) => d && d.bill === number)
      .map((d) => ({ number: d.number, voteId: d.voteId, date: d.date, title: d.title, result: d.result, yeas: d.yeas, nays: d.nays, abstentions: d.abstentions, url: senateVoteUrl(d.voteId, session), journalsUrl: d.journals_url || null }))
      .sort(byDateDesc);
  }
  return out;
}

/**
 * The official stage list grouped by chamber, in the order LEGISinfo gives it (chamber of origin first), followed by
 * royal assent. Returns null when the record has no stage list (older records): the caller then links to LEGISinfo.
 * @returns {null | { chambers: [{ chamber, stages: [{ stage, state, date, done, current }] }], royalAssentDate }}
 */
export function billProgress(bill) {
  const stages = bill && Array.isArray(bill.stages) ? bill.stages : null;
  if (!stages || !stages.length) return null;
  const chambers = [];
  for (const s of stages) {
    let group = chambers.find((c) => c.chamber === s.chamber);
    if (!group) { group = { chamber: s.chamber, stages: [] }; chambers.push(group); }
    const state = s.state || null;
    group.stages.push({ stage: s.stage, state, date: s.date || null, done: /^completed$/i.test(state || ''), current: /^in progress$/i.test(state || '') });
  }
  return { chambers, royalAssentDate: (bill && bill.royalAssentDate) || null };
}

/** "2025-06-16" -> "June 16, 2025" (dates are official calendar days; no time zone shift). */
export function formatBillDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

/** A retrieval timestamp ("2026-12-07T02:10:00Z") as the calendar day in Ottawa (Eastern time): "December 6, 2026". */
export function formatRetrieved(ts) {
  const t = Date.parse(String(ts || ''));
  if (!Number.isFinite(t)) return '';
  try {
    return new Date(t).toLocaleDateString('en-US', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' });
  } catch (_) {
    return formatBillDate(String(ts).slice(0, 10));
  }
}

const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
/** "45-1" -> "45th Parliament, 1st session". */
export function billSessionLabel(session) {
  const m = /^(\d+)-(\d+)$/.exec(String(session || ''));
  return m ? `${ordinal(Number(m[1]))} Parliament, ${ordinal(Number(m[2]))} session` : '';
}
