/**
 * Senator profile sections from official Senate of Canada records (src/utils/canadianSenatorRecords.js): recorded votes,
 * the attendance register and quarterly expenditures. Figures are shown exactly as published, with the Senate's own
 * definitions and caveats; no percentages, rankings or partial totals. Each section carries the attribution required by the
 * Senate's intellectual property policy (copy of the version on sencanada.ca, not an official version, no affiliation).
 */
import React, { useMemo, useState } from 'react';
import {
  prepareSenatorVotingRecord, filterSenateVotingRows, prepareSenatorAttendance, prepareSenatorExpenses, sessionLabel, SENATE_TITLES,
} from '../utils/canadianSenatorRecords';
import { formatCad } from '../utils/canadianMpRecords';

const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{children}</a>;
const Card = ({ title, testId, meta, children }) => (
  <div className="bg-white rounded-lg shadow-md p-4 sm:p-6 mb-6" data-testid={testId}>
    <div className="flex items-baseline justify-between gap-2 flex-wrap mb-3">
      <h2 className="text-xl font-bold text-gray-800">{title}</h2>
      {meta && <span className="text-xs text-gray-500">{meta}</span>}
    </div>
    {children}
  </div>
);
/** Attribution required by the Senate's reproduction conditions. */
const Attribution = ({ title, url, retrievedAt }) => (
  <p className="text-xs text-gray-500 mt-3" data-testid="senate-attribution">
    Source: Senate of Canada, <em>{title}</em>. Copy of the version available at <Ext href={url}>{url.replace(/^https:\/\//, '')} ↗</Ext>
    {retrievedAt ? ` (retrieved ${dateOnly(retrievedAt)})` : ''}; not an official version. Civic Voice Canada is not affiliated with or endorsed by the Senate of Canada or the senators.
  </p>
);
const ballotStyle = { Y: 'bg-green-100 text-green-800', N: 'bg-red-100 text-red-800', A: 'bg-gray-200 text-gray-700' };
const PAGE = 20;

export default function CaSenatorRecords({ senator, records }) {
  const { divisions, votes, attendance, expenses, loading } = records || {};
  const voting = useMemo(() => prepareSenatorVotingRecord(divisions, votes, { nominationDate: senator.nominationDate }), [divisions, votes, senator.nominationDate]);
  const att = prepareSenatorAttendance(attendance);
  const spend = prepareSenatorExpenses(expenses);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => (voting ? filterSenateVotingRows(voting.rows, { filter, search }) : []), [voting, filter, search]);
  const pending = (what, url) => <p className="text-sm text-gray-500 italic">{loading ? 'Loading…' : <>{what} not available here right now. See the <Ext href={url}>Senate of Canada page ↗</Ext>.</>}</p>;

  return (
    <>
      <Card title="📊 Senate Voting Record" testId="ca-senator-votes" meta={voting ? `${sessionLabel(voting.session)} · votes to ${voting.latestDate}` : null}>
        {voting ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="px-2 py-1 rounded bg-green-50 text-green-800">Yea {voting.counts.yea}</span>
              <span className="px-2 py-1 rounded bg-red-50 text-red-800">Nay {voting.counts.nay}</span>
              <span className="px-2 py-1 rounded bg-gray-100 text-gray-700">Abstention {voting.counts.abstention}</span>
            </div>
            <p className="text-sm text-gray-700 bg-blue-50 border border-blue-100 rounded p-3">
              Vote recorded in {voting.inOffice.ballots_recorded} of the {voting.inOffice.votes_held} standing votes held while a senator this session ({voting.total} standing votes in the session).
              {' '}Only standing votes record senators&apos; names; decisions taken without a standing vote are not listed.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {[['all', 'All'], ['bills', 'Bills'], ['Y', 'Yea'], ['N', 'Nay'], ['A', 'Abstention'], ...(voting.listAbsences ? [['none', 'No recorded vote']] : [])].map(([k, label]) => (
                <button key={k} type="button" onClick={() => { setFilter(k); setShown(PAGE); }} className={`text-xs px-3 py-1 rounded-full border ${filter === k ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>{label}</button>
              ))}
              <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} placeholder="Search votes (title or bill)" aria-label="Search this senator's votes" className="flex-1 min-w-[12rem] text-sm border border-gray-300 rounded px-3 py-1" />
            </div>
            <p className="text-xs text-gray-500">{rows.length} vote{rows.length !== 1 ? 's' : ''}</p>
            <ul className="space-y-2">
              {rows.slice(0, shown).map((r) => (
                <li key={r.voteId} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex items-center gap-2 flex-wrap text-xs mb-1">
                    <span className={`font-bold px-2 py-0.5 rounded ${r.ballot ? ballotStyle[r.ballot] : 'bg-yellow-50 text-yellow-800'}`}>{r.ballotLabel}</span>
                    <span className="text-gray-600">{r.result}</span>
                    <span className="text-gray-500">· {r.date} · {r.tally}</span>
                  </div>
                  <p className="text-sm text-gray-800">{r.title}</p>
                  <p className="text-xs mt-1 space-x-3">
                    <Ext href={r.voteUrl}>Vote details ↗</Ext>
                    {r.journalsUrl && <Ext href={r.journalsUrl}>Journals of the Senate ↗</Ext>}
                    {r.billUrl && <Ext href={r.billUrl}>Bill {r.bill} on LEGISinfo ↗</Ext>}
                  </p>
                </li>
              ))}
            </ul>
            {rows.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="w-full text-sm text-blue-600 border border-blue-200 rounded-lg py-2 hover:bg-blue-50">Show more</button>}
            <Attribution title={SENATE_TITLES.votes} url={voting.sourceUrl} retrievedAt={voting.retrievedAt} />
          </div>
        ) : pending('The voting record is', 'https://sencanada.ca/en/in-the-chamber/votes/')}
      </Card>

      <Card title="🗓️ Senate Attendance" testId="ca-senator-attendance" meta={att ? `${sessionLabel(att.session)} · information as of ${att.asOf}` : null}>
        {att ? (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm max-w-md">
              {[['Sitting days', att.sittingDays], ['Present and attending to Senate business', att.present], ['Other public business (sitting days)', att.otherPublicBusiness], ['Absent due to illness', att.illness], ['Leave', att.leave]].map(([k, v]) => (
                <React.Fragment key={k}><dt className="text-gray-600">{k}</dt><dd className="text-right text-gray-800 font-medium">{v}</dd></React.Fragment>
              ))}
            </dl>
            <p className="text-xs text-gray-600">Counts are shown as published. They cover only days the Senate sat and do not reflect all of a senator&apos;s responsibilities and activities. See the Senate&apos;s <Ext href={att.definitionsUrl}>definitions ↗</Ext> and the <Ext href={att.sourceUrl}>detailed register for this senator ↗</Ext>.</p>
            <Attribution title={SENATE_TITLES.attendance} url={att.registerUrl} retrievedAt={att.retrievedAt} />
          </div>
        ) : pending('Attendance is', 'https://sencanada.ca/en/attendance/')}
      </Card>

      <Card title="💸 Senate Expenses" testId="ca-senator-expenses" meta={spend && spend.quarters.length ? `Quarters to ${spend.quarters[0].end}` : null}>
        {spend ? (spend.quarters.length ? (
          <div className="space-y-3">
            <ul className="space-y-2">
              {spend.quarters.map((q) => (
                <li key={q.start} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex justify-between gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-gray-800">{q.start} to {q.end}</span>
                    {q.total !== null ? <span className="text-sm font-bold text-gray-900">{formatCad(q.total)}</span> : <span className="text-xs text-gray-500">No total: part of this quarter is reported under Senate House Officers</span>}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm mt-1">
                    {[['Office', q.office], ['Living', q.living], ['Hospitality', q.hospitality], ['Travel', q.travel]].map(([k, v]) => (
                      <React.Fragment key={k}><dt className="text-gray-600">{k}</dt><dd className="text-right text-gray-800">{v === null ? 'Reported under Senate House Officers' : formatCad(v)}</dd></React.Fragment>
                    ))}
                    <dt className="text-gray-600">Contracts awarded</dt>
                    <dd className="text-right text-gray-800">{q.contracts_awarded === true ? <Ext href={q.contracts_url}>See details ↗</Ext> : q.contracts_awarded === false ? 'None reported' : 'Reported under Senate House Officers'}</dd>
                  </dl>
                  <p className="text-xs mt-1"><Ext href={q.source_url}>Official report for this quarter ↗</Ext></p>
                </li>
              ))}
            </ul>
            <div className="text-xs text-gray-600 space-y-1">
              <p>Totals add the office, living, hospitality and travel amounts shown. Expenses are disclosed in the quarter in which the Senate Administration processed and paid them, which may differ from the quarter in which they were incurred. Expenses for parliamentary association business are not included; they are disclosed by the House of Commons.</p>
              {spend.houseOfficer && <p>As a Senate House Officer, this senator has an additional budget: office and hospitality expenses and contracts for some quarters are disclosed under the Senate House Officers tab of the report, so no total is shown for those quarters.</p>}
            </div>
            <Attribution title={SENATE_TITLES.expenses} url={spend.sourceUrl} retrievedAt={spend.retrievedAt} />
          </div>
        ) : <p className="text-sm text-gray-600">No quarterly report published so far includes this senator.</p>) : (loading ? <p className="text-sm text-gray-500 italic">Loading…</p> : <p className="text-sm text-gray-600">No quarterly expenditures are shown here for this senator (a newly appointed senator appears once a published quarter includes them). Reports: <Ext href="https://sencanada.ca/en/proactive/summary/">{SENATE_TITLES.expenses} ↗</Ext>.</p>)}
      </Card>
    </>
  );
}
