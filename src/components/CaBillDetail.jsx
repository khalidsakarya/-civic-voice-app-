import React from 'react';
import { currentStageOf } from '../utils/canadianBillBrowse';
import { billProgress, billSessionLabel, formatBillDate, formatRetrieved, LEGISINFO_SOURCE } from '../utils/canadianBillDetail';

/**
 * Canadian federal bill detail: official LEGISinfo facts, the bill's own long title and text versions, its progress
 * through the House of Commons and the Senate, the recorded votes that name it, and — clearly separated — Civic Voice
 * users' opinions. Nothing here is generated: every value is an official field or a link to the official page.
 *
 * Props:
 *   bill      mapped official bill (see mapFirestoreBillToCA in App.js)
 *   votes     { status: 'loading'|'ready'|'error', house: [], senate: [], houseSource, senateSource }
 *   citizen   { counts: { support, concerned, oppose }, userVote, canVote, onVote(type), extra }
 *   action    optional node (contact your MP)
 */
const STATUS_STYLE = {
  royal_assent: 'bg-green-100 text-green-800 border-green-300',
  in_progress: 'bg-blue-100 text-blue-800 border-blue-300',
  outside_order_of_precedence: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  ended: 'bg-gray-100 text-gray-700 border-gray-300',
};
const STATE_STYLE = {
  completed: 'bg-green-100 text-green-800',
  'in progress': 'bg-blue-100 text-blue-800',
  'not completed': 'bg-red-50 text-red-700',
};
const ext = { target: '_blank', rel: 'noopener noreferrer' };
const n = (v) => (Number.isFinite(v) ? v.toLocaleString('en-CA') : '—');

function Fact({ label, children }) {
  if (children == null || children === '') return null;
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-800 mt-0.5">{children}</dd>
    </div>
  );
}

function Section({ title, testId, children }) {
  return (
    <section className="bg-white rounded-lg shadow-md p-6 mb-6" data-testid={testId}>
      <h2 className="text-xl font-bold text-gray-800 mb-4">{title}</h2>
      {children}
    </section>
  );
}

export default function CaBillDetail({ bill, votes = { status: 'loading', house: [], senate: [] }, citizen, action = null }) {
  if (!bill) return null;
  const cur = currentStageOf(bill);
  const progress = billProgress(bill);
  const texts = (bill.publications || []).filter((p) => p && p.url);
  const retrieved = formatRetrieved(bill.retrievedAt);
  const sponsor = bill.sponsor
    ? [bill.sponsor, bill.sponsorTitle, bill.sponsorConstituency].filter(Boolean).join(' · ')
    : null;
  const house = votes.house || [];
  const senate = votes.senate || [];
  const counts = (citizen && citizen.counts) || {};

  return (
    <div data-testid="ca-bill-detail">
      {/* Official facts */}
      <section className="bg-white rounded-lg shadow-md p-6 sm:p-8 mb-6">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-base font-bold">{bill.billNumber}</span>
          <span className={`px-3 py-1 rounded-full text-sm font-medium border ${STATUS_STYLE[bill.statusCategory] || 'bg-gray-100 text-gray-700 border-gray-300'}`}>{bill.status}</span>
          {bill.billType && <span className="bg-gray-100 text-gray-700 px-3 py-1 rounded-full text-sm">{bill.billType}</span>}
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-2">{bill.shortTitle}</h1>
        {bill.longTitle && bill.longTitle !== bill.shortTitle && (
          <p className="text-gray-700 mb-4"><span className="font-semibold">Long title: </span>{bill.longTitle}</p>
        )}
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
          <Fact label="Sponsor">{sponsor}</Fact>
          <Fact label="Introduced in">{bill.originatingChamber}</Fact>
          <Fact label="Introduced (first reading)">{formatBillDate(bill.introducedDate)}</Fact>
          <Fact label="Current stage">{cur ? `${cur.stage}${cur.chamber ? ` (${cur.chamber})` : ''}` : null}</Fact>
          <Fact label="Latest activity recorded">{formatBillDate(bill.latestStageDate)}</Fact>
          <Fact label="Royal assent">{formatBillDate(bill.royalAssentDate)}</Fact>
          <Fact label="Session">{billSessionLabel(bill.parliamentSession)}</Fact>
        </dl>
        {bill.url && (
          <a href={bill.url} {...ext} className="inline-block mt-5 text-blue-700 font-medium underline">Official record on LEGISinfo ↗</a>
        )}
      </section>

      {/* What the bill proposes: official text only */}
      <Section title="What the bill proposes" testId="ca-bill-proposes">
        {bill.longTitle && <p className="text-gray-800 mb-3">The bill's long title, as published by Parliament: <em>{bill.longTitle}</em></p>}
        <ul className="space-y-2 text-sm">
          {bill.hasLegislativeSummary && bill.url && (
            <li><a href={bill.url} {...ext} className="text-blue-700 underline">Legislative summary by the Library of Parliament (on LEGISinfo) ↗</a></li>
          )}
          {texts.map((p) => (
            <li key={p.url}><a href={p.url} {...ext} className="text-blue-700 underline">Text of the bill: {p.type} ↗</a></li>
          ))}
          {bill.url && <li><a href={bill.url} {...ext} className="text-blue-700 underline">All versions of the bill text and related publications (LEGISinfo) ↗</a></li>}
        </ul>
        <p className="text-xs text-gray-500 mt-3">Civic Voice does not write or interpret summaries of bills. The descriptions above are Parliament's own titles and documents.</p>
      </Section>

      {/* Progress through Parliament */}
      <Section title="Progress through Parliament" testId="ca-bill-progress">
        {progress ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {progress.chambers.map((c) => (
              <div key={c.chamber}>
                <h3 className="font-semibold text-gray-700 mb-2">{c.chamber}</h3>
                <ol className="space-y-1.5">
                  {c.stages.map((s, i) => (
                    <li key={`${c.chamber}-${s.stage}-${i}`} className="flex items-center justify-between gap-2 text-sm">
                      <span className={s.done || s.current ? 'text-gray-800' : 'text-gray-400'}>{s.stage}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATE_STYLE[(s.state || '').toLowerCase()] || 'bg-gray-50 text-gray-500'}`}>
                        {s.state || 'Not stated'}{s.date && (s.done || s.current || /not completed/i.test(s.state || '')) ? ` · ${formatBillDate(s.date)}` : ''}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
            <div className="md:col-span-2 flex items-center justify-between text-sm border-t pt-3">
              <span className="font-semibold text-gray-700">Royal assent</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${progress.royalAssentDate ? STATE_STYLE.completed : 'bg-gray-50 text-gray-500'}`}>
                {progress.royalAssentDate ? `Received · ${formatBillDate(progress.royalAssentDate)}` : 'Not received'}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-700">
            The stage-by-stage history of this bill is on <a href={bill.url || LEGISINFO_SOURCE.url} {...ext} className="text-blue-700 underline">LEGISinfo ↗</a>.
          </p>
        )}
      </Section>

      {/* Recorded votes in Parliament */}
      <Section title="Recorded votes in Parliament" testId="ca-bill-recorded-votes">
        <p className="text-sm text-gray-600 mb-4">
          Votes of MPs and senators recorded by each chamber on this bill. Decisions taken without a recorded vote (for example, adopted on division or unanimously) are not listed.
        </p>
        {votes.status === 'loading' && <p className="text-sm text-gray-500">Loading recorded votes…</p>}
        {votes.status === 'error' && (
          <p className="text-sm text-gray-700">Recorded votes could not be loaded right now. They are listed on <a href={bill.url || LEGISINFO_SOURCE.url} {...ext} className="text-blue-700 underline">LEGISinfo ↗</a>.</p>
        )}
        {votes.status === 'ready' && (
          <>
            <h3 className="font-semibold text-gray-700 mb-2">House of Commons</h3>
            {house.length ? (
              <ul className="divide-y mb-2" data-testid="ca-bill-house-votes">
                {house.map((d) => (
                  <li key={`h-${d.number}`} className="py-2 text-sm">
                    <a href={d.url} {...ext} className="font-medium text-blue-700 underline">Vote no. {d.number}</a>
                    <span className="text-gray-500"> · {formatBillDate(d.date)}</span>
                    <p className="text-gray-800">{d.subject}</p>
                    <p className="text-gray-600">{d.result} · Yeas {n(d.yeas)} · Nays {n(d.nays)}{Number.isFinite(d.paired) ? ` · Paired ${n(d.paired)}` : ''}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-gray-500 mb-2">No recorded vote on this bill in the House of Commons this session.</p>}
            {votes.houseSource && (
              <p className="text-xs text-gray-500 mb-5" data-testid="ca-bill-house-attribution">
                Source: {votes.houseSource.name}{votes.houseSource.retrievedAt ? `, retrieved ${formatRetrieved(votes.houseSource.retrievedAt)}` : ''}. Not an official version.
              </p>
            )}

            <h3 className="font-semibold text-gray-700 mb-2">Senate</h3>
            {senate.length ? (
              <ul className="divide-y mb-2" data-testid="ca-bill-senate-votes">
                {senate.map((d) => (
                  <li key={`s-${d.voteId}`} className="py-2 text-sm">
                    <a href={d.url} {...ext} className="font-medium text-blue-700 underline">Senate vote no. {d.number}</a>
                    <span className="text-gray-500"> · {formatBillDate(d.date)}</span>
                    <p className="text-gray-800">{d.title}</p>
                    <p className="text-gray-600">{d.result} · Yeas {n(d.yeas)} · Nays {n(d.nays)} · Abstentions {n(d.abstentions)}</p>
                    {d.journalsUrl && <a href={d.journalsUrl} {...ext} className="text-xs text-blue-700 underline">Journals of the Senate ↗</a>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-gray-500 mb-2">No standing vote on this bill in the Senate this session.</p>}
            {votes.senateSource && (
              <p className="text-xs text-gray-500" data-testid="ca-bill-senate-attribution">
                Source: Senate of Canada, <em>Votes</em>. Copy of the version available at {votes.senateSource.url}
                {votes.senateSource.retrievedAt ? ` (retrieved ${formatRetrieved(votes.senateSource.retrievedAt)})` : ''}; not an official version.
                Civic Voice Canada is not affiliated with or endorsed by the Senate of Canada.
              </p>
            )}
          </>
        )}
      </Section>

      {/* Citizen opinions: clearly not parliamentary votes */}
      {citizen && (
        <section className="bg-white rounded-lg shadow-md p-6 mb-6 border-2 border-dashed border-gray-300" data-testid="ca-bill-citizen-opinion">
          <h2 className="text-xl font-bold text-gray-800 mb-1">Civic Voice users' opinions</h2>
          <p className="text-sm text-gray-600 mb-4">
            This is <strong>not a vote in Parliament</strong> and does not reflect how MPs or senators voted. Totals are informal, unverified opinions of Civic Voice users (one per browser).
          </p>
          <div className="flex flex-wrap gap-6 mb-4 text-sm">
            <span><strong className="text-lg text-gray-800">{n(counts.support || 0)}</strong> support</span>
            <span><strong className="text-lg text-gray-800">{n(counts.concerned || 0)}</strong> concerned</span>
            <span><strong className="text-lg text-gray-800">{n(counts.oppose || 0)}</strong> oppose</span>
          </div>
          {citizen.canVote && (
            <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
              {citizen.extra}
              {[
                ['support', 'Support', 'Supporting', 'bg-green-600 text-white', 'bg-green-50 text-green-700 hover:bg-green-100'],
                ['concerned', 'Concerned', 'Concerned', 'bg-orange-600 text-white', 'bg-orange-50 text-orange-700 hover:bg-orange-100'],
                ['oppose', 'Oppose', 'Opposing', 'bg-red-600 text-white', 'bg-red-50 text-red-700 hover:bg-red-100'],
              ].map(([type, label, active, on, off]) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={citizen.userVote === type}
                  onClick={() => citizen.onVote(type)}
                  className={`px-5 py-2.5 rounded-lg font-medium transition-colors ${citizen.userVote === type ? on : off}`}
                >
                  {citizen.userVote === type ? active : label}
                </button>
              ))}
            </div>
          )}
          {citizen.canVote && citizen.userVote && <p className="text-xs text-gray-500 mt-2">Click your choice again to withdraw it, or another to change it.</p>}
        </section>
      )}

      {action}

      <p className="text-xs text-gray-500" data-testid="ca-bill-attribution">
        Source: {LEGISINFO_SOURCE.name} ({LEGISINFO_SOURCE.publisher}), <a href={bill.url || LEGISINFO_SOURCE.url} {...ext} className="underline">{bill.url || LEGISINFO_SOURCE.url}</a>
        {retrieved ? `, retrieved ${retrieved}` : ''}. Reproduced for information; not an official version.
      </p>
    </div>
  );
}
