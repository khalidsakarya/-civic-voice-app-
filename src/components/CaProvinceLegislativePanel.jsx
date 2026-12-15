import React, { useState } from 'react';
import { FileText, CheckCircle, MessageSquare, X, Calendar, ExternalLink } from 'lucide-react';
import {
  officialFor, sortBills, billActivity, officialBillUrl, billStatusLabel, snapshotFreshness, formatDay,
} from '../utils/caProvinceLegislative';

const SHOWN = 20;
const TITLES = { bills: 'Recent Bills', laws: 'New Laws', news: 'News & Announcements' };
const btnBase = 'flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-white shadow-elegant transition-all hover:opacity-90 active:scale-95';
const activeRing = 'ring-2 ring-white/40 ring-offset-1';

const OfficialLink = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium">
    {children}<ExternalLink className="w-3 h-3" />
  </a>
);

const Notice = ({ tone = 'gray', children, testId }) => (
  <div data-testid={testId} className={`text-xs rounded-xl px-4 py-3 leading-relaxed ${tone === 'amber' ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-gray-50 border border-gray-200 text-gray-700'}`}>
    {children}
  </div>
);

/**
 * Bills, New Laws and News tabs for a Canadian province or territory.
 * `loadRecords(kind)` returns the stored bill records for 'bills' or 'laws' (the caller owns the Firestore query).
 * Shows only what the records contain, each record's official link, and when the records were collected.
 * There are no Support / Concerned / Oppose controls here: provincial voting waits for the authenticated reactions system.
 */
export default function CaProvinceLegislativePanel({ jurisdictionId, jurisdictionName, loadRecords, now }) {
  const [tab, setTab] = useState(null);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const official = officialFor(jurisdictionId);
  const place = jurisdictionName || 'this jurisdiction';

  const openTab = async (next) => {
    if (tab === next) { setTab(null); return; }
    setTab(next);
    if (next === 'news' || data[next]) return;
    setLoading(true);
    try {
      const records = await loadRecords(next);
      setData((prev) => ({ ...prev, [next]: Array.isArray(records) ? records : [] }));
    } catch (err) {
      console.warn('[province-legislative]', err && (err.message || err));
      setData((prev) => ({ ...prev, [next]: [] }));
    } finally {
      setLoading(false);
    }
  };

  const unavailable = (what) => (
    <Notice testId="ca-province-legislative-unavailable">
      {what === 'news'
        ? <>Official news for {place} isn’t available in Civic Voice yet.</>
        : <>{what === 'laws' ? 'No recently passed laws' : 'No bill records'} for {place} are available in Civic Voice yet.</>}
      {official && (
        <span className="block mt-1">
          {what === 'news'
            ? <>Current releases are published on <OfficialLink href={official.news}>{official.newsName}</OfficialLink></>
            : <>Current bills are published by the <OfficialLink href={official.bills}>{official.legislature}</OfficialLink></>}
        </span>
      )}
    </Notice>
  );

  const freshnessNote = (records) => {
    const { collectedAt, stale } = snapshotFreshness(records, now);
    const when = collectedAt && formatDay(collectedAt);
    const source = official ? <OfficialLink href={official.bills}>{official.legislature}</OfficialLink> : 'the legislature';
    if (!when) {
      return <Notice tone="amber" testId="ca-province-legislative-freshness">These records have no collection date, so they may be out of date. Check current status with the {source}.</Notice>;
    }
    return stale
      ? <Notice tone="amber" testId="ca-province-legislative-freshness">Snapshot collected on {when}. It has not been updated since and may not reflect the current session. Check current status with the {source}.</Notice>
      : <Notice testId="ca-province-legislative-freshness">Updated {when} from the {source}.</Notice>;
  };

  const billCard = (b, i) => {
    const { date, kind } = billActivity(b);
    const status = billStatusLabel(b.status);
    const link = officialBillUrl(jurisdictionId, b.source_url);
    return (
      <div key={`${b.bill_number || 'bill'}-${i}`} data-testid="ca-province-bill" className="bg-white rounded-xl shadow-md border-2 border-transparent p-4">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          {b.bill_number && <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-xs font-bold">{b.bill_number}</span>}
          {status && <span className={`px-3 py-1 rounded-full text-xs font-medium ${String(b.status).toLowerCase() === 'royal_assent' ? 'bg-green-100 text-green-800' : 'bg-blue-50 text-blue-800'}`}>{status}</span>}
          <span className="ml-auto text-xs text-gray-500 flex items-center gap-1" data-testid="ca-province-bill-date">
            <Calendar className="w-3 h-3" />
            {date ? `${kind === 'introduced' ? 'Introduced' : 'Last activity'}: ${formatDay(date)}` : 'No date in this record'}
          </span>
        </div>
        <h3 className="font-bold text-gray-800 text-sm leading-snug mb-1">{b.title || 'Untitled record'}</h3>
        {b.sponsor && <p className="text-xs text-gray-500 mb-1">Sponsor: <strong>{b.sponsor}</strong></p>}
        <p className="text-xs mt-2" data-testid="ca-province-bill-source">
          {link
            ? <OfficialLink href={link}>View on the {official.legislature} website</OfficialLink>
            : official && <>No valid link for this bill in our records — see the <OfficialLink href={official.bills}>{official.legislature} bills page</OfficialLink></>}
        </p>
      </div>
    );
  };

  const body = () => {
    if (loading) {
      return <p className="text-xs text-gray-500 flex items-center gap-2 px-2"><span className="w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin inline-block" />Loading…</p>;
    }
    if (tab === 'news') return unavailable('news');
    const records = data[tab] || [];
    if (!records.length) return unavailable(tab);
    const shown = sortBills(records).slice(0, SHOWN);
    return (
      <div className="space-y-3">
        {freshnessNote(records)}
        {shown.map(billCard)}
      </div>
    );
  };

  return (
    <div className="mt-6" data-testid="ca-province-legislative">
      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={() => openTab('bills')} className={`${btnBase} ${tab === 'bills' ? activeRing : ''}`} style={{ background: 'linear-gradient(135deg, #2563eb, #3b82f6)' }}>
          <FileText className="w-5 h-5" />Recent Bills
        </button>
        <button onClick={() => openTab('laws')} className={`${btnBase} ${tab === 'laws' ? activeRing : ''}`} style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}>
          <CheckCircle className="w-5 h-5" />New Laws
        </button>
        <button onClick={() => openTab('news')} className={`${btnBase} ${tab === 'news' ? activeRing : ''}`} style={{ background: 'linear-gradient(135deg, #7c3aed, #8b5cf6)' }}>
          <MessageSquare className="w-5 h-5" />News &amp; Announcements
        </button>
      </div>
      {tab && (
        <div className="mb-2">
          <div className="bg-white rounded-2xl shadow-elegant overflow-hidden mb-3">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide">{TITLES[tab]}</h2>
              <button onClick={() => setTab(null)} aria-label="Close" className="text-gray-400 hover:text-gray-600 transition-colors"><X className="w-4 h-4" /></button>
            </div>
          </div>
          {body()}
        </div>
      )}
    </div>
  );
}
