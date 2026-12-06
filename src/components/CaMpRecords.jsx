/**
 * Canadian MP profile sections from official House of Commons records (see src/utils/canadianMpRecords.js):
 * committees and parliamentary roles, voting record with links to each division and bill, quarterly office expenditures,
 * official links to speeches and parliamentary work, and the Ethics Commissioner's public registry.
 * No percentages, rankings or inferred relationships: counts and amounts are shown as published.
 */
import React, { useMemo, useState } from 'react';
import {
  prepareMpVotingRecord, filterVotingRows, prepareMpRoles, prepareMpExpenses, caMpWorkLinks, caEthicsRegistryUrl, caSessionLabel, formatCad,
} from '../utils/canadianMpRecords';

const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
const Card = ({ title, testId, children, meta }) => (
  <div className="bg-white rounded-lg shadow-md p-4 sm:p-6 mb-6" data-testid={testId}>
    <div className="flex items-baseline justify-between gap-2 flex-wrap mb-3">
      <h2 className="text-xl font-bold text-gray-800">{title}</h2>
      {meta && <span className="text-xs text-gray-500">{meta}</span>}
    </div>
    {children}
  </div>
);
const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{children}</a>;
const ballotStyle = { Y: 'bg-green-100 text-green-800', N: 'bg-red-100 text-red-800', P: 'bg-gray-200 text-gray-700' };
const PAGE = 20;

export default function CaMpRecords({ member, records }) {
  const { divisions, votes, committees, expenses, loading } = records || {};
  const voting = useMemo(() => prepareMpVotingRecord(divisions, votes), [divisions, votes]);
  const roles = prepareMpRoles(committees);
  const spend = prepareMpExpenses(expenses);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => (voting ? filterVotingRows(voting.rows, { filter, search }) : []), [voting, filter, search]);
  const officialPage = member.sourceUrl || `https://www.ourcommons.ca/members/en/${member.personId}`;
  const pending = (what) => <p className="text-sm text-gray-500 italic">{loading ? 'Loading…' : <>{what} not available here right now. See the <Ext href={officialPage}>official House of Commons page ↗</Ext>.</>}</p>;

  return (
    <>
      <Card title="🏛️ Committees & Parliamentary Roles" testId="ca-mp-roles" meta={roles?.retrievedAt ? `Updated ${dateOnly(roles.retrievedAt)}` : null}>
        {roles ? (
          <div className="space-y-4">
            {roles.positions.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide mb-2">Positions</h3>
                <ul className="space-y-1">{roles.positions.map((p) => <li key={p.title} className="text-gray-800">{p.title}{p.from && <span className="text-xs text-gray-500"> · since {p.from}</span>}</li>)}</ul>
              </div>
            )}
            <div>
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide mb-2">Committees</h3>
              {roles.committees.length ? (
                <ul className="space-y-1">{roles.committees.map((c) => <li key={`${c.name}-${c.role}`} className="text-gray-800">{c.name}<span className="text-xs text-gray-500"> · {c.role}{c.from ? ` since ${c.from}` : ''}</span></li>)}</ul>
              ) : <p className="text-sm text-gray-600">No current committee membership is listed in the member's official profile.</p>}
            </div>
            {roles.associations.length > 0 && (
              <details>
                <summary className="text-sm text-gray-700 cursor-pointer">Parliamentary associations and interparliamentary groups ({roles.associations.length})</summary>
                <ul className="mt-2 space-y-1">{roles.associations.map((a) => <li key={a.organization} className="text-sm text-gray-700">{a.organization}{a.role && a.role !== 'Association Member' ? ` · ${a.role}` : ''}</li>)}</ul>
              </details>
            )}
            <p className="text-xs text-gray-500">Source: House of Commons, <Ext href={roles.sourceUrl}>member profile ↗</Ext> (open data). Committee pages: <Ext href="https://www.ourcommons.ca/Committees/en/Home">House of Commons committees ↗</Ext>.</p>
          </div>
        ) : pending('Committee memberships are')}
      </Card>

      <Card title="📊 Voting Record" testId="ca-mp-votes" meta={voting ? `${caSessionLabel(voting.parliament, voting.session)} · divisions to ${voting.latestDate}` : null}>
        {voting ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="px-2 py-1 rounded bg-green-50 text-green-800">Yea {voting.counts.yea}</span>
              <span className="px-2 py-1 rounded bg-red-50 text-red-800">Nay {voting.counts.nay}</span>
              {voting.counts.paired > 0 && <span className="px-2 py-1 rounded bg-gray-100 text-gray-700">Paired {voting.counts.paired}</span>}
              <span className="px-2 py-1 rounded bg-gray-50 text-gray-700">{voting.counts.recorded} recorded votes of {voting.total} divisions this session</span>
            </div>
            {voting.isSpeaker ? (
              <p className="text-sm text-gray-700 bg-blue-50 border border-blue-100 rounded p-3">This member is the Speaker of the House of Commons, who presides over the House and votes only to break a tie.</p>
            ) : (
              <p className="text-sm text-gray-700 bg-blue-50 border border-blue-100 rounded p-3">
                Vote recorded in {voting.term.ballots_recorded} of {voting.term.divisions_held} recorded divisions held since {voting.term.start} (start of the current term).
                The House of Commons does not publish attendance: a member can be present without voting, and a member who is &quot;paired&quot; with an absent member of another party abstains by agreement.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {[['all', 'All'], ['bills', 'Bills'], ['Y', 'Yea'], ['N', 'Nay'], ['none', 'No recorded vote']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => { setFilter(k); setShown(PAGE); }} className={`text-xs px-3 py-1 rounded-full border ${filter === k ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>{label}</button>
              ))}
              <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} placeholder="Search votes (subject or bill)" aria-label="Search this member's votes" className="flex-1 min-w-[12rem] text-sm border border-gray-300 rounded px-3 py-1" />
            </div>
            <p className="text-xs text-gray-500">{rows.length} division{rows.length !== 1 ? 's' : ''}</p>
            <ul className="space-y-2">
              {rows.slice(0, shown).map((r) => (
                <li key={r.number} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex items-center gap-2 flex-wrap text-xs mb-1">
                    <span className={`font-bold px-2 py-0.5 rounded ${r.ballot ? ballotStyle[r.ballot] : 'bg-yellow-50 text-yellow-800'}`}>{r.ballotLabel}</span>
                    <span className="text-gray-600">{r.result}</span>
                    <span className="text-gray-500">· {r.date}</span>
                  </div>
                  <p className="text-sm text-gray-800">{r.subject}</p>
                  <p className="text-xs mt-1 space-x-3">
                    <Ext href={r.divisionUrl}>Division no. {r.number} ↗</Ext>
                    {r.billUrl && <Ext href={r.billUrl}>Bill {r.bill} on LEGISinfo ↗</Ext>}
                  </p>
                </li>
              ))}
            </ul>
            {rows.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="w-full text-sm text-blue-600 border border-blue-200 rounded-lg py-2 hover:bg-blue-50">Show more</button>}
            <p className="text-xs text-gray-500">Source: House of Commons, <Ext href={`https://www.ourcommons.ca/members/en/${member.personId}/votes`}>votes of {member.name} ↗</Ext> (recorded divisions, open data){voting.retrievedAt ? `, retrieved ${dateOnly(voting.retrievedAt)}` : ''}. Votes decided without a recorded division are not included.</p>
          </div>
        ) : pending('The voting record is')}
      </Card>

      <Card title="💸 Office Expenditures" testId="ca-mp-expenses" meta={spend?.retrievedAt ? `Updated ${dateOnly(spend.retrievedAt)}` : null}>
        {spend ? (spend.quarters.length ? (
          <div className="space-y-3">
            {(() => {
              const q = spend.quarters[0];
              return (
                <div className="border border-gray-200 rounded-lg p-3">
                  <p className="text-sm font-semibold text-gray-800">{q.start} to {q.end}</p>
                  <p className="text-2xl font-bold text-gray-900 my-1">{formatCad(q.total)}</p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    {[['Employees’ salaries', q.salaries], ['Travel', q.travel], ['Hospitality', q.hospitality], ['Contracts', q.contracts]].map(([k, v]) => (
                      <React.Fragment key={k}><dt className="text-gray-600">{k}</dt><dd className="text-right text-gray-800">{formatCad(v)}</dd></React.Fragment>
                    ))}
                  </dl>
                </div>
              );
            })()}
            {spend.quarters.length > 1 && (
              <ul className="text-sm text-gray-700 space-y-1">{spend.quarters.slice(1).map((q) => <li key={q.start} className="flex justify-between gap-2"><span>{q.start} to {q.end}</span><span>{formatCad(q.total)}</span></li>)}</ul>
            )}
            <p className="text-xs text-gray-500">Expenditures charged to the member's office budget, as published quarterly by the House of Commons in the <Ext href={spend.quarters[0].source_url || spend.sourceUrl}>Members' Expenditures Report ↗</Ext>. Amounts are shown as published, by quarter of the fiscal year (April to March).</p>
          </div>
        ) : <p className="text-sm text-gray-600">No quarterly report published so far covers this member's current term. Reports appear in the <Ext href={spend.sourceUrl}>Members' Expenditures Report ↗</Ext>.</p>) : pending('Office expenditures are')}
      </Card>

      <Card title="🗣️ Speeches & Parliamentary Work" testId="ca-mp-work">
        <ul className="space-y-1 text-sm">{caMpWorkLinks(member.personId).map((l) => <li key={l.key}><Ext href={l.url}>{l.label} ↗</Ext></li>)}</ul>
        <p className="text-xs text-gray-500 mt-2">Published by the House of Commons and the Library of Parliament.</p>
      </Card>

      <Card title="⚖️ Ethics Commissioner Public Registry" testId="ca-mp-ethics">
        <p className="text-sm text-gray-700">Members' public declarations under the Conflict of Interest Code for Members of the House of Commons (disclosure summaries, gifts, sponsored travel) are published by the Conflict of Interest and Ethics Commissioner.</p>
        <p className="text-sm mt-2"><Ext href={caEthicsRegistryUrl(member.name)}>Declarations of {member.name} in the public registry ↗</Ext></p>
      </Card>
    </>
  );
}
