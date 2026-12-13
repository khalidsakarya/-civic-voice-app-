import React, { useMemo, useState } from 'react';
import {
  isManagedPetitionsDoc, filterPetitions, categoryOptions, sponsorOptions, caucusOptions, provinceBreakdown, formatHocTime,
  petitionUrl, memberUrl, safeHocLink, CERTIFICATION_THRESHOLD, HOC_PETITIONS_URL, HOC_PETITIONS_ABOUT_URL, HOC_NOTICES_URL,
} from '../utils/canadianPetitions';
import CaCommunity from './CaCommunity';
import { isEmailLinkCallback } from '../utils/communityAuth';

const PAGE = 20;
const num = (n) => Number(n).toLocaleString('en-CA');
const NO_FILTERS = Object.freeze({ q: '', category: '', personId: '', caucus: '', closing: '', reached: '', sort: 'closing' });
const Ext = ({ href, children, className = '' }) => {
  const url = safeHocLink(href);
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer" className={`text-blue-700 hover:text-blue-900 underline ${className}`}>{children} ↗</a>;
};
const selectCls = 'border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white max-w-full';

/** Date of the last verification, in Ottawa (the stored value is a UTC timestamp). */
function ottawaDate(ts) {
  const d = new Date(ts);
  if (!ts || Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' }).format(d);
  } catch (_) {
    return d.toISOString().slice(0, 10);
  }
}

function closingLabel(p) {
  if (p.closed) return 'Closed for signature';
  if (p.daysLeft === 0) return 'Closes today';
  if (p.daysLeft === 1) return 'Closes tomorrow';
  return `${p.daysLeft} days left`;
}

function PetitionCard({ p, onOpenMember, canOpenMember }) {
  const [open, setOpen] = useState(false);
  const prov = provinceBreakdown(p);
  const pct = Math.min(100, Math.round((p.signatures / CERTIFICATION_THRESHOLD) * 100));
  const sponsor = canOpenMember(p.sponsor)
    ? <button type="button" onClick={() => onOpenMember(p.sponsor)} className="font-medium text-gray-900 hover:text-blue-800 underline decoration-dotted text-left" data-testid="ca-pet-sponsor">{p.member.name}</button>
    : <a href={memberUrl(p.sponsor)} target="_blank" rel="noopener noreferrer" className="font-medium text-gray-900 hover:text-blue-800 underline decoration-dotted" data-testid="ca-pet-sponsor">{p.member.name}</a>;
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-pet-card" data-number={p.number}>
      <p className="text-xs text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-block font-semibold px-2 py-0.5 rounded border bg-emerald-50 text-emerald-800 border-emerald-200" data-testid="ca-pet-kind">House of Commons e-petition</span>
        <span className="font-mono">{p.number}</span>
        <span className={`font-semibold ${p.closed ? 'text-gray-500' : p.daysLeft <= 7 ? 'text-amber-700' : 'text-gray-700'}`} data-testid="ca-pet-closing">· {closingLabel(p)}</span>
      </p>
      <h3 className="text-base font-semibold text-gray-900 mt-2 leading-snug">{p.category}</h3>
      <p className="text-sm text-gray-700 mt-0.5" data-testid="ca-pet-keywords">{p.keywords.join(' · ')}</p>
      <div className="mt-3">
        <div className="flex items-baseline justify-between text-sm">
          <span><span className="font-bold text-gray-900" data-testid="ca-pet-signatures">{num(p.signatures)}</span> <span className="text-gray-600">signature{p.signatures === 1 ? '' : 's'}</span></span>
          <span className="text-xs text-gray-500">{p.reached ? `Over the ${CERTIFICATION_THRESHOLD} needed for certification` : `${num(CERTIFICATION_THRESHOLD - p.signatures)} more needed for certification`}</span>
        </div>
        <div className="h-1.5 bg-gray-100 rounded mt-1" aria-hidden="true"><div className={`h-1.5 rounded ${p.reached ? 'bg-emerald-600' : 'bg-emerald-300'}`} style={{ width: `${pct}%` }} /></div>
      </div>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-600">
        <div><dt className="inline">Open: </dt><dd className="inline">{formatHocTime(p.opened)} to {formatHocTime(p.closes, { time: true })}</dd></div>
        <div><dt className="inline">Sponsoring MP: </dt><dd className="inline">{sponsor}<span> · {p.member.riding} · {p.member.caucus}</span></dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <a href={petitionUrl(p.number)} target="_blank" rel="noopener noreferrer" data-testid="ca-pet-official"
          className="inline-block bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold px-3 py-1.5 rounded-lg">
          {p.closed ? 'See it on ourcommons.ca ↗' : 'Read and sign on ourcommons.ca ↗'}
        </a>
        {prov.length > 0 && (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs text-blue-700 underline" data-testid="ca-pet-prov-toggle">
            {open ? 'Hide' : 'Show'} signatures by province or territory
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-x-4 text-xs text-gray-700" data-testid="ca-pet-prov">
          {prov.map((x) => <li key={x.code} className="flex justify-between border-b border-gray-100 py-0.5"><span>{x.name}</span><span className="font-mono">{num(x.n)}</span></li>)}
        </ul>
      )}
    </article>
  );
}

const TABS = [
  { key: 'official', short: 'Official', label: 'Official — House of Commons' },
  { key: 'community', short: 'Community', label: 'Community — Civic Voice' },
];

/**
 * Official House of Commons e-petitions open for signature (Canada only): search, filters and links to each official
 * petition and to the sponsoring MP. Factual metadata and links only; petitions are read and signed on ourcommons.ca.
 * With communityEnabled, a separate Community tab shows the design preview of Civic Voice community questions and petitions
 * (example content only; see CaCommunity).
 */
export default function CaPetitions({
  doc = null, status = 'idle', onBack = () => {}, onOpenMember = () => {}, canOpenMember = () => false, initialFilters = {}, onFiltersChange = () => {},
  communityEnabled = false, communityAuthEnabled = false, communitySubmitEnabled = false,
}) {
  // Returning from a sign-in email opens the Community tab, where the sign-in is completed.
  const [tab, setTab] = useState(() => (communityEnabled && communityAuthEnabled && isEmailLinkCallback(window.location.href) ? 'community' : 'official'));
  const showCommunity = communityEnabled && tab === 'community';
  const ready = isManagedPetitionsDoc(doc);
  const loading = status === 'idle' || status === 'loading';
  const [f, setFilters] = useState({ ...NO_FILTERS, ...initialFilters });
  const [shown, setShown] = useState(PAGE);
  const setF = (next) => { setFilters(next); onFiltersChange(next); setShown(PAGE); };
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
  const list = useMemo(() => (ready ? filterPetitions(doc, f) : []), [ready, doc, f]);
  const categories = useMemo(() => (ready ? categoryOptions(doc) : []), [ready, doc]);
  const sponsors = useMemo(() => (ready ? sponsorOptions(doc) : []), [ready, doc]);
  const caucuses = useMemo(() => (ready ? caucusOptions(doc) : []), [ready, doc]);
  const filtered = Object.entries(f).some(([k, v]) => k !== 'sort' && v);

  return (
    <div className="min-h-screen bg-gray-50" data-testid="ca-petitions">
      <div className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4">
          <button onClick={onBack} className="text-blue-600 hover:text-blue-800 flex items-center gap-2 mb-2 text-sm sm:text-base">← Back</button>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Petitions</h1>
          <p className="text-sm text-gray-600">
            {showCommunity ? 'Questions and petitions by Civic Voice users (design preview)' : 'Official House of Commons e-petitions open for signature'}
          </p>
          {communityEnabled && (
            <div className="flex gap-1 mt-3 border-b border-gray-200" role="tablist" aria-label="Petition type">
              {TABS.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} data-testid={`ca-pet-tab-${t.key}`}
                  className={`px-3 py-2 text-sm font-semibold -mb-px border-b-2 ${tab === t.key
                    ? (t.key === 'official' ? 'border-emerald-700 text-emerald-800' : 'border-violet-700 text-violet-800')
                    : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
                  <span className="sm:hidden">{t.short}</span><span className="hidden sm:inline">{t.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-4 sm:py-6">
        {showCommunity ? <CaCommunity authEnabled={communityAuthEnabled} submitEnabled={communitySubmitEnabled} /> : (
          <>
          <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4" role="note" data-testid="ca-pet-official-note">
            These are official petitions to the House of Commons of Canada. Civic Voice does not host, collect signatures for or
            endorse them: each petition is read and signed only on <Ext href={HOC_PETITIONS_URL}>ourcommons.ca</Ext>, and the
            House&apos;s own disclaimer applies. A petition with at least {CERTIFICATION_THRESHOLD} valid signatures is certified and can be
            presented in the House; the government then has 45 days to respond (<Ext href={HOC_PETITIONS_ABOUT_URL}>how petitions work</Ext>).
          </p>
          {ready && (
            <>
              <p className="text-xs text-gray-600 bg-white border border-gray-200 rounded-lg p-3 mb-4" data-testid="ca-pet-asof">
                {num(doc.petitions.length)} e-petitions were open for signature when last verified against the House of Commons website,
                {' '}{ottawaDate(doc.data_source_retrieved_at)}. Signature counts change continuously: the official page shows the current count.
                This is not an official version.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3" data-testid="ca-pet-filters">
                <label className="text-xs text-gray-600 flex flex-col gap-1 sm:col-span-2">Search
                  <input type="search" value={f.q} onChange={set('q')} placeholder="Petition number, subject, keyword or MP"
                    aria-label="Search petitions" className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Subject
                  <select value={f.category} onChange={set('category')} aria-label="Filter by subject" className={selectCls}>
                    <option value="">All subjects ({categories.length})</option>
                    {categories.map((c) => <option key={c.category} value={c.category}>{c.category} ({c.count})</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Sponsoring MP
                  <select value={f.personId} onChange={set('personId')} aria-label="Filter by sponsoring MP" className={selectCls}>
                    <option value="">All MPs ({sponsors.length})</option>
                    {sponsors.map((s) => <option key={s.personId} value={s.personId}>{s.name} ({s.count})</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Sponsor&apos;s caucus
                  <select value={f.caucus} onChange={set('caucus')} aria-label="Filter by caucus" className={selectCls}>
                    <option value="">All caucuses</option>
                    {caucuses.map((c) => <option key={c.caucus} value={c.caucus}>{c.caucus} ({c.count})</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Closing
                  <select value={f.closing} onChange={set('closing')} aria-label="Filter by closing date" className={selectCls}>
                    <option value="">Any time</option>
                    <option value="7">Within 7 days</option>
                    <option value="30">Within 30 days</option>
                  </select>
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Signatures
                  <select value={f.reached} onChange={set('reached')} aria-label="Filter by signatures" className={selectCls}>
                    <option value="">Any number</option>
                    <option value="yes">{CERTIFICATION_THRESHOLD} or more</option>
                    <option value="no">Fewer than {CERTIFICATION_THRESHOLD}</option>
                  </select>
                </label>
                <label className="text-xs text-gray-600 flex flex-col gap-1">Sort
                  <select value={f.sort} onChange={set('sort')} aria-label="Sort petitions" className={selectCls}>
                    <option value="closing">Closing soonest</option>
                    <option value="signatures">Most signatures</option>
                    <option value="newest">Newest</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-sm text-gray-700">
                <span data-testid="ca-pet-count">{num(list.length)} petition{list.length === 1 ? '' : 's'}</span>
                {filtered && <button type="button" onClick={() => setF({ ...NO_FILTERS, sort: f.sort })} className="text-xs text-blue-700 underline">Clear filters</button>}
              </div>
              <div className="space-y-3">
                {list.slice(0, shown).map((p) => <PetitionCard key={p.number} p={p} onOpenMember={onOpenMember} canOpenMember={canOpenMember} />)}
                {list.length === 0 && <p className="text-sm text-gray-600" data-testid="ca-pet-no-results">No petition matches these filters.</p>}
              </div>
              {list.length > shown && (
                <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-4 w-full py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50" data-testid="ca-pet-more">
                  Show more ({num(list.length - shown)} remaining)
                </button>
              )}
              <p className="text-xs text-gray-500 mt-5" data-testid="ca-pet-notes">
                Subjects and keywords are those the House assigns. Times are Ottawa time as published. Signatures by province or
                territory are as published and can add up to less than the total. Petitions that have closed, been presented or
                received a government response are on <Ext href={HOC_PETITIONS_URL}>ourcommons.ca</Ext>.
              </p>
            </>
          )}
          {!ready && loading && <p className="text-sm text-gray-600" data-testid="ca-pet-loading">Loading petitions…</p>}
          {!ready && !loading && (
            <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg p-3" data-testid="ca-pet-unavailable">
              Petitions are not available in Civic Voice right now. See the <Ext href={HOC_PETITIONS_URL}>House of Commons petitions</Ext>.
            </p>
          )}
          <p className="text-xs text-gray-500 mt-6" data-testid="ca-pet-attribution">
            Source: House of Commons of Canada, e-petitions (<Ext href={HOC_PETITIONS_URL}>ourcommons.ca/petitions</Ext>). Civic Voice lists
            factual information (number, subject, keywords, dates, signature counts and the sponsoring MP) with a link to each official
            petition; the text of petitions, the petitioners&apos; names and government responses are not reproduced. <Ext href={HOC_NOTICES_URL}>Important notices</Ext>
          </p>
          </>
        )}
      </div>
    </div>
  );
}
