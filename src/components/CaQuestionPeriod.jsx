import React, { useMemo, useState } from 'react';
import {
  isManagedQpDoc, formatDate, filterTopics, speakerOptions, partyOptions, topicOptions, speakerOf, languageNote, memberActivity, coverageLine,
  sittingUrl, passageUrl, memberUrl, safeHocLink, SECTION_LABELS, HOC_NOTICES_URL, HOC_OPEN_DATA_URL, HOC_DEBATES_URL,
} from '../utils/canadianQuestionPeriod';

const PAGE = 25;
const num = (n) => Number(n).toLocaleString('en-CA');
const NO_FILTERS = Object.freeze({ section: '', topic: '', personId: '', party: '', sitting: '' });
const Ext = ({ href, children, className = '' }) => {
  const url = safeHocLink(href);
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer" className={`text-blue-700 hover:text-blue-900 underline ${className}`}>{children} ↗</a>;
};
const SECTION_STYLE = { qp: 'bg-red-50 text-red-800 border-red-200', sm: 'bg-sky-50 text-sky-800 border-sky-200' };
const PARTY_STYLE = { CPC: 'text-blue-800', 'Lib.': 'text-red-700', BQ: 'text-cyan-800', NDP: 'text-orange-700', GP: 'text-green-700', 'Ind.': 'text-gray-700' };

/** Date of the last verification, in Ottawa (the stored value is a UTC timestamp). */
function ottawaDate(ts) {
  const d = new Date(ts);
  if (!ts || Number.isNaN(d.getTime())) return '';
  try {
    return formatDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d));
  } catch (_) {
    return formatDate(d.toISOString());
  }
}

function SpeakerName({ sp, onOpenMember, canOpenMember }) {
  if (canOpenMember(sp.personId)) {
    return <button type="button" onClick={() => onOpenMember(sp.personId)} className="font-medium text-gray-900 hover:text-blue-800 underline decoration-dotted text-left">{sp.name}</button>;
  }
  return <a href={memberUrl(sp.personId)} target="_blank" rel="noopener noreferrer" className="font-medium text-gray-900 hover:text-blue-800 underline decoration-dotted">{sp.name}</a>;
}

function Intervention({ doc, e, v, onOpenMember, canOpenMember }) {
  const sp = speakerOf(doc, v);
  const lang = languageNote(v.l);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 border-t border-gray-100 first:border-t-0" data-testid="ca-qp-intervention" data-person={v.p}>
      <span className="inline-block min-w-[4.75rem] text-[11px] uppercase tracking-wide text-gray-500" title="Intervention type as labelled in the Debates">{v.k}</span>
      <SpeakerName sp={sp} onOpenMember={onOpenMember} canOpenMember={canOpenMember} />
      <span className="text-xs text-gray-600">
        {sp.partyName && <span className={`font-semibold ${PARTY_STYLE[sp.party] || ''}`}>{sp.partyName}</span>}
        {(sp.riding || sp.role) && <>{sp.partyName ? ' · ' : ''}{sp.riding || sp.role}</>}
      </span>
      {lang && <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-700" data-testid="ca-qp-lang">{lang}</span>}
      <Ext href={passageUrl(doc, e.s, v.i)} className="text-xs ml-auto">Hansard</Ext>
    </li>
  );
}

function TopicCard({ doc, e, onOpenMember, canOpenMember }) {
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-qp-topic" data-sitting={e.s}>
      <p className="text-xs text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`inline-block font-semibold px-2 py-0.5 rounded border ${SECTION_STYLE[e.sec]}`}>{SECTION_LABELS[e.sec]}</span>
        <span>{formatDate(e.date)}</span>
        <span>· Sitting No. {e.s}</span>
        {e.h && <span>· {e.h}</span>}
      </p>
      <h3 className="text-base font-semibold text-gray-900 mt-2 leading-snug">{e.t}</h3>
      <ol className="mt-2">
        {e.v.map((v) => <Intervention key={v.i} doc={doc} e={e} v={v} onOpenMember={onOpenMember} canOpenMember={canOpenMember} />)}
      </ol>
    </article>
  );
}

const selectCls = 'border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white max-w-full';

/**
 * House of Commons Question Period and Members' statements (Canada only): topics of the 50 most recent sittings, who
 * spoke, in the order of the Debates, with links to each official Hansard passage. Metadata and links only.
 */
export default function CaQuestionPeriod({
  doc = null, status = 'idle', onBack = () => {}, onOpenMember = () => {}, canOpenMember = () => false, initialFilters = {}, onFiltersChange = () => {},
}) {
  const ready = isManagedQpDoc(doc);
  const loading = status === 'idle' || status === 'loading';
  const [f, setFilters] = useState({ ...NO_FILTERS, ...initialFilters });
  const [shown, setShown] = useState(PAGE);
  const setF = (next) => { setFilters(next); onFiltersChange(next); setShown(PAGE); };
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
  const list = useMemo(() => (ready ? filterTopics(doc, f) : []), [ready, doc, f]);
  const speakers = useMemo(() => (ready ? speakerOptions(doc) : []), [ready, doc]);
  const parties = useMemo(() => (ready ? partyOptions(doc) : []), [ready, doc]);
  const suggestions = useMemo(() => (ready ? topicOptions(doc) : []), [ready, doc]);
  const filtered = Object.values(f).some(Boolean);
  const interventions = list.reduce((n, e) => n + e.v.length, 0);

  return (
    <div className="min-h-screen bg-gray-50" data-testid="ca-question-period">
      <div className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4">
          <button onClick={onBack} className="text-blue-600 hover:text-blue-800 flex items-center gap-2 mb-2 text-sm sm:text-base">← Back</button>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Question Period</h1>
          <p className="text-sm text-gray-600">Oral Questions and Members&apos; statements in the House of Commons · from the official Debates (Hansard)</p>
          {ready && (
            <div className="flex flex-wrap gap-2 mt-3" role="tablist" aria-label="Section">
              {[['', 'All'], ['qp', SECTION_LABELS.qp], ['sm', SECTION_LABELS.sm]].map(([k, label]) => (
                <button key={k || 'all'} type="button" role="tab" aria-selected={f.section === k} onClick={() => set('section')({ target: { value: k } })}
                  className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${f.section === k ? 'bg-red-700 text-white border-red-700' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-4 sm:py-6">
        {ready && (
          <>
            <p className="text-xs text-gray-600 bg-white border border-gray-200 rounded-lg p-3 mb-4" role="note" data-testid="ca-qp-asof">
              {coverageLine(doc)} of the {doc.parliament}th Parliament, {doc.session === 1 ? '1st' : `${doc.session}th`} session. Last verified against the
              House of Commons website {ottawaDate(doc.data_source_retrieved_at)}. This is not an official version: the{' '}
              <Ext href={HOC_DEBATES_URL}>Debates on ourcommons.ca</Ext> are authoritative.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3" data-testid="ca-qp-filters">
              <label className="text-xs text-gray-600 flex flex-col gap-1">Topic
                <input type="search" value={f.topic} onChange={set('topic')} list="ca-qp-topics" placeholder="e.g. Housing, Justice, The Economy"
                  aria-label="Filter by topic" className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
                <datalist id="ca-qp-topics">{suggestions.map((s) => <option key={s.topic} value={s.topic} />)}</datalist>
              </label>
              <label className="text-xs text-gray-600 flex flex-col gap-1">MP
                <select value={f.personId} onChange={set('personId')} aria-label="Filter by MP" className={selectCls}>
                  <option value="">All MPs ({speakers.length})</option>
                  {speakers.map((s) => <option key={s.personId} value={s.personId}>{s.name} ({s.count})</option>)}
                </select>
              </label>
              <label className="text-xs text-gray-600 flex flex-col gap-1">Party (as shown in the Debates)
                <select value={f.party} onChange={set('party')} aria-label="Filter by party" className={selectCls}>
                  <option value="">All parties</option>
                  {parties.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-gray-600 flex flex-col gap-1">Sitting
                <select value={f.sitting} onChange={set('sitting')} aria-label="Filter by sitting" className={selectCls}>
                  <option value="">All {doc.sittings.length} sittings</option>
                  {doc.sittings.map((s) => <option key={s.n} value={String(s.n)}>{formatDate(s.date)} · No. {s.n}{s.qp ? '' : ' (no Question Period)'}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-sm text-gray-700">
              <span data-testid="ca-qp-count">{num(list.length)} topic{list.length === 1 ? '' : 's'} · {num(interventions)} intervention{interventions === 1 ? '' : 's'}</span>
              <span className="flex gap-3 text-xs">
                {f.sitting && <Ext href={sittingUrl(doc, Number(f.sitting))}>This sitting in Hansard</Ext>}
                {filtered && <button type="button" onClick={() => setF(NO_FILTERS)} className="text-blue-700 underline">Clear filters</button>}
              </span>
            </div>
            <div className="space-y-3">
              {list.slice(0, shown).map((e) => <TopicCard key={e.idx} doc={doc} e={e} onOpenMember={onOpenMember} canOpenMember={canOpenMember} />)}
              {list.length === 0 && <p className="text-sm text-gray-600" data-testid="ca-qp-no-results">No topic matches these filters.</p>}
            </div>
            {list.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-4 w-full py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50" data-testid="ca-qp-more">
                Show more ({num(list.length - shown)} remaining)
              </button>
            )}
            <div className="text-xs text-gray-500 mt-5 space-y-1.5" data-testid="ca-qp-notes">
              <p>Interventions are listed in the order of the Debates. Labels such as Question, Answer, Statement or Debate are the
                intervention types used in the Debates; Civic Voice does not pair questions with answers or judge whether a
                question was answered. The Speaker&apos;s interventions and interjections are not listed.</p>
              <p>Party and riding or role are as printed in the Debates on that day. &quot;Spoken in French&quot; marks interventions
                that the English Debates mark as a translation; open the passage for the original and the French version.
                {doc.coverage && doc.coverage.sittings_without_question_period && doc.coverage.sittings_without_question_period.length > 0
                  && ` Sittings without Question Period: No. ${doc.coverage.sittings_without_question_period.join(', ')}.`}</p>
            </div>
          </>
        )}
        {!ready && loading && <p className="text-sm text-gray-600" data-testid="ca-qp-loading">Loading Question Period…</p>}
        {!ready && !loading && (
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg p-3" data-testid="ca-qp-unavailable">
            Question Period is not available in Civic Voice right now. See the <Ext href={HOC_DEBATES_URL}>House of Commons Debates</Ext>.
          </p>
        )}
        <p className="text-xs text-gray-500 mt-6" data-testid="ca-qp-attribution">
          Source: House of Commons of Canada, Debates (Hansard), <Ext href={HOC_OPEN_DATA_URL}>Open Data</Ext>. Civic Voice lists
          metadata (sittings, topic headings, speakers, intervention types and times) with links to the official passages; the
          text of the debates is not reproduced. <Ext href={HOC_NOTICES_URL}>Important notices</Ext>
        </p>
      </div>
    </div>
  );
}

/** MP profile: this Member's Question Period interventions and statements in the sittings covered, with official links. */
export function CaMpHouseActivity({ personId, doc = null, status = 'idle', onOpenAll = () => {}, limit = 8 }) {
  const ready = isManagedQpDoc(doc);
  const activity = useMemo(() => (ready ? memberActivity(doc, personId) : null), [ready, doc, personId]);
  const loading = status === 'idle' || status === 'loading';
  return (
    <div className="bg-white rounded-lg shadow-md p-4 sm:p-6 mb-6" data-testid="ca-mp-house-activity">
      <div className="flex items-baseline justify-between gap-2 flex-wrap mb-3">
        <h2 className="text-xl font-bold text-gray-800">🎙️ In the House</h2>
        {ready && <span className="text-xs text-gray-500">Question Period &amp; statements · {coverageLine(doc)}</span>}
      </div>
      {!ready && <p className="text-sm text-gray-500 italic">{loading ? 'Loading…' : <>Not available here right now. See the <Ext href={memberUrl(personId)}>official House of Commons page</Ext>.</>}</p>}
      {ready && activity && activity.items.length === 0 && (
        <p className="text-sm text-gray-600" data-testid="ca-mp-house-none">No intervention in Question Period or Members&apos; statements in the {doc.sittings.length} sittings covered.</p>
      )}
      {ready && activity && activity.items.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3 text-center" data-testid="ca-mp-house-counts">
            <div className="rounded-lg bg-red-50 p-2"><div className="text-lg font-bold text-red-800">{activity.counts.qp}</div><div className="text-[11px] text-gray-600">Question Period interventions ({activity.counts.qpTopics} topic{activity.counts.qpTopics === 1 ? '' : 's'})</div></div>
            <div className="rounded-lg bg-sky-50 p-2"><div className="text-lg font-bold text-sky-800">{activity.counts.sm}</div><div className="text-[11px] text-gray-600">Members&apos; statements</div></div>
            <div className="rounded-lg bg-gray-50 p-2"><div className="text-lg font-bold text-gray-800">{activity.counts.sittings}</div><div className="text-[11px] text-gray-600">of {doc.sittings.length} sittings</div></div>
          </div>
          <ul className="divide-y divide-gray-100">
            {activity.groups.slice(0, limit).map((g) => (
              <li key={g.key} className="py-2 text-sm flex flex-wrap items-baseline gap-x-2" data-testid="ca-mp-house-item">
                <span className="text-xs text-gray-500 w-14 shrink-0">{formatDate(g.date, { short: true })}</span>
                <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${SECTION_STYLE[g.section]}`}>{g.section === 'qp' ? 'QP' : 'Statement'}</span>
                <span className="text-gray-900">{g.topic}</span>
                <span className="text-[11px] uppercase tracking-wide text-gray-500" title="Intervention types as labelled in the Debates">
                  {g.types.map((t) => (t.count > 1 ? `${t.type} ×${t.count}` : t.type)).join(' · ')}
                </span>
                {g.language && <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">{g.language}</span>}
                <Ext href={passageUrl(doc, g.sitting, g.firstId)} className="text-xs ml-auto">Hansard</Ext>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => onOpenAll(personId)} className="mt-3 text-sm font-semibold text-blue-700 hover:text-blue-900" data-testid="ca-mp-house-all">
            See all in Question Period →
          </button>
        </>
      )}
      {ready && (
        <p className="text-xs text-gray-500 mt-3">From the official Debates (Hansard); links open the passage on ourcommons.ca. Speeches are not reproduced.</p>
      )}
    </div>
  );
}
