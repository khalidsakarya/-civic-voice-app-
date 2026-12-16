import React, { useMemo, useState } from 'react';
import {
  isManagedCourtDoc, formatDate, formatDateRange, judgeIndex, panelNames, outcomeOf, safeCourtLink, judgmentYears, filterJudgments,
  upcomingHearings, SCC_TERMS_URL, SCC_JUDGMENTS_URL, SCC_HEARINGS_URL, SCC_JUDGES_URL, SCC_DECISIONS_URL, ottawaDateOf,
} from '../utils/canadianSupremeCourt';

const Ext = ({ href, children }) => {
  const url = safeCourtLink(href);
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:text-blue-900 underline">{children} ↗</a>;
};

const OUTCOME_STYLE = {
  allowed: 'bg-green-50 text-green-800 border-green-200',
  allowed_in_part: 'bg-amber-50 text-amber-800 border-amber-200',
  dismissed: 'bg-gray-100 text-gray-800 border-gray-300',
};

function JudgmentCard({ j, doc, index }) {
  const outcome = outcomeOf(j);
  const panel = panelNames(doc, j, index);
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-scc-judgment" data-citation={j.citation}>
      <h3 className="text-base font-semibold text-gray-900 leading-snug">{j.title}</h3>
      <p className="text-sm text-gray-700 mt-1">
        <span className="font-medium" data-testid="ca-scc-citation">{j.citation}</span> · {formatDate(j.date)}
        {' '}· Docket{j.dockets.length > 1 ? 's' : ''} {j.dockets.join(', ')}
      </p>
      {j.appeal_from && <p className="text-xs text-gray-600 mt-0.5">On appeal from {j.appeal_from}</p>}
      <p className="text-sm mt-2" data-testid="ca-scc-outcome">
        {outcome
          ? <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded border ${OUTCOME_STYLE[outcome.category]}`}>Outcome recorded by the Registry: {outcome.text}</span>
          : <span className="text-xs text-gray-500">Outcome: see the judgment</span>}
      </p>
      {panel && <p className="text-xs text-gray-600 mt-2" data-testid="ca-scc-panel">Panel: {panel.join(', ')}</p>}
      <p className="text-xs mt-2 flex flex-wrap gap-x-3 gap-y-1">
        <Ext href={j.links && j.links.decision}>Full judgment</Ext>
        <Ext href={j.links && j.links.case_in_brief}>Case in Brief</Ext>
        <Ext href={j.links && j.links.case_information}>Case information</Ext>
      </p>
    </article>
  );
}

function Judgments({ doc }) {
  const years = judgmentYears(doc);
  const [year, setYear] = useState(years[0] ?? null);
  const [query, setQuery] = useState('');
  const index = useMemo(() => judgeIndex(doc), [doc]);
  const list = filterJudgments(doc, { year: query ? null : year, query });
  const gaps = (doc.coverage && doc.coverage.citation_gaps) || {};
  const gapYears = Object.entries(gaps).filter(([, g]) => Array.isArray(g) && g.length);
  return (
    <section data-testid="ca-scc-judgments">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {years.map((y) => (
          <button key={y} type="button" onClick={() => { setYear(y); setQuery(''); }}
            className={`px-3 py-1 rounded-full text-sm border ${!query && y === year ? 'bg-red-700 text-white border-red-700' : 'bg-white text-gray-700 border-gray-300'}`}>
            {y} ({doc.coverage && doc.coverage.judgments_by_year ? doc.coverage.judgments_by_year[y] : filterJudgments(doc, { year: y }).length})
          </button>
        ))}
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search case name, citation or docket"
          aria-label="Search judgments" className="flex-1 min-w-[12rem] border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
      </div>
      <div className="space-y-3">
        {list.map((j) => <JudgmentCard key={j.citation} j={j} doc={doc} index={index} />)}
        {list.length === 0 && <p className="text-sm text-gray-600" data-testid="ca-scc-no-results">No judgment matches.</p>}
      </div>
      <p className="text-xs text-gray-500 mt-3" data-testid="ca-scc-coverage">
        Judgments with written reasons listed on the Court&apos;s Case in Brief pages since {doc.coverage ? doc.coverage.first_year : 2024}.
        {gapYears.length > 0 && ` Not listed here (no Case in Brief page): ${gapYears.map(([y, g]) => g.map((n) => `${y} SCC ${n}`).join(', ')).join('; ')}.`}
        {' '}Panels and outcomes are taken from each case&apos;s official docket; where the docket does not state the outcome in a
        recognised form, none is shown. <Ext href={SCC_DECISIONS_URL}>All judgments of the Court</Ext>
      </p>
    </section>
  );
}

function Hearings({ doc, now }) {
  const list = upcomingHearings(doc, now);
  return (
    <section data-testid="ca-scc-hearings">
      {list.length === 0 && <p className="text-sm text-gray-600" data-testid="ca-scc-no-hearings">No upcoming hearings are listed. See the Court&apos;s <Ext href={SCC_HEARINGS_URL}>scheduled hearings</Ext>.</p>}
      <div className="space-y-3">
        {list.map((h) => (
          <article key={`${h.docket}-${h.start_date}`} className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-scc-hearing">
            <p className="text-sm font-semibold text-gray-900">{formatDateRange(h.start_date, h.end_date)}{h.status ? ` · ${h.status}` : ''}</p>
            <h3 className="text-base text-gray-900 mt-1">{h.case_name}</h3>
            {h.descriptor && <p className="text-xs text-gray-600">{h.descriptor} · Docket {h.docket}</p>}
            {h.webcast && <p className="text-xs text-gray-600 mt-1">{h.webcast}</p>}
            <p className="text-xs mt-2"><Ext href={h.case_url}>Case information</Ext></p>
          </article>
        ))}
      </div>
      <p className="text-xs text-gray-500 mt-3">Times are Ottawa time, as published by the Court. Hearings can be rescheduled; the <Ext href={SCC_HEARINGS_URL}>Court&apos;s list</Ext> is authoritative.</p>
    </section>
  );
}

function Justices({ doc }) {
  return (
    <section data-testid="ca-scc-justices">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {doc.justices.map((j) => (
          <article key={j.slug} className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-scc-justice">
            <h3 className="text-base font-semibold text-gray-900">{j.name}</h3>
            <p className="text-sm text-gray-700">{j.role === 'Chief Justice of Canada' ? 'Chief Justice of Canada' : 'Judge of the Supreme Court of Canada'}</p>
            <p className="text-xs text-gray-600 mt-1">Appointed to the Court {formatDate(j.appointed)}{j.chief_justice_since ? ` · Chief Justice since ${formatDate(j.chief_justice_since)}` : ''}</p>
            <p className="text-xs mt-2"><Ext href={j.bio_url}>Official biography</Ext></p>
          </article>
        ))}
      </div>
      {Array.isArray(doc.former_justices) && doc.former_justices.length > 0 && (
        <p className="text-xs text-gray-600 mt-3" data-testid="ca-scc-former">
          Recently left the Court: {doc.former_justices.map((j) => `${j.name} (${formatDate(j.departed)})`).join('; ')}.
        </p>
      )}
      <p className="text-xs text-gray-500 mt-2"><Ext href={SCC_JUDGES_URL}>Current and former judges</Ext></p>
    </section>
  );
}

const TABS = [
  { key: 'judgments', label: 'Judgments' },
  { key: 'hearings', label: 'Upcoming hearings' },
  { key: 'justices', label: 'Justices' },
];

/**
 * Supreme Court of Canada (Canada only): judgments, upcoming hearings and current justices, as factual metadata with
 * official links. Nothing here summarises, explains or rates a case.
 */
export default function CaSupremeCourt({ doc = null, status = 'idle', onBack = () => {}, now = new Date() }) {
  const [tab, setTab] = useState('judgments');
  const ready = isManagedCourtDoc(doc);
  const loading = status === 'idle' || status === 'loading';
  // The Ottawa date of the check (an evening check in Ottawa is already the next day in UTC).
  const retrieved = ready ? formatDate(ottawaDateOf(doc.data_source_retrieved_at || (doc.data_refresh && doc.data_refresh.refreshed_at))) : '';
  return (
    <div className="min-h-screen bg-gray-50" data-testid="ca-supreme-court">
      <div className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4">
          <button onClick={onBack} className="text-blue-600 hover:text-blue-800 flex items-center gap-2 mb-2 text-sm sm:text-base">← Back</button>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Supreme Court of Canada</h1>
          <p className="text-sm text-gray-600">Judgments, hearings and justices · from the Court&apos;s official website</p>
          {ready && (
            <div className="flex gap-2 mt-3" role="tablist">
              {TABS.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                  className={`px-4 py-1.5 rounded-full text-sm font-semibold border ${tab === t.key ? 'bg-red-700 text-white border-red-700' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-4 sm:py-6">
        {ready && (
          <>
            <p className="text-xs text-gray-600 bg-white border border-gray-200 rounded-lg p-3 mb-4" role="note" data-testid="ca-scc-asof">
              Last verified against the Court&apos;s website {retrieved}. This is not an official version: the Supreme Court of
              Canada&apos;s website is authoritative.
            </p>
            {tab === 'judgments' && <Judgments doc={doc} />}
            {tab === 'hearings' && <Hearings doc={doc} now={now} />}
            {tab === 'justices' && <Justices doc={doc} />}
          </>
        )}
        {!ready && loading && <p className="text-sm text-gray-600" data-testid="ca-scc-loading">Loading Supreme Court records…</p>}
        {!ready && !loading && (
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg p-3" data-testid="ca-scc-unavailable">
            Supreme Court records are not available in Civic Voice right now. See the Court&apos;s <Ext href={SCC_JUDGMENTS_URL}>judgments</Ext>,
            {' '}<Ext href={SCC_HEARINGS_URL}>scheduled hearings</Ext> and <Ext href={SCC_JUDGES_URL}>judges</Ext>.
          </p>
        )}
        <p className="text-xs text-gray-500 mt-6" data-testid="ca-scc-attribution">
          Source: Supreme Court of Canada (scc-csc.ca). Civic Voice lists factual information (names, dates, citations, docket
          numbers, panels and the outcome recorded by the Registry) and links to the Court&apos;s own pages; Cases in Brief,
          judgments and biographies are not reproduced. <Ext href={SCC_TERMS_URL}>The Court&apos;s terms of use</Ext>
        </p>
      </div>
    </div>
  );
}
