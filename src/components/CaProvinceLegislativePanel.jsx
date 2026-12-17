import React, { useState } from 'react';
import { FileText, CheckCircle, MessageSquare, X, Calendar, ExternalLink } from 'lucide-react';
import {
  officialFor, sortBills, billActivity, officialBillUrl, billStatusLabel, snapshotFreshness, formatDay,
} from '../utils/caProvinceLegislative';
import { provincialNewsDocId, provincialNewsItems, provincialNewsSource, newsTypeLabel } from '../utils/caProvincialNews';

const SHOWN = 20;
const NEWS_PAGE = 20;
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
 * `loadNews()` returns the province's managed news document ({ id, ...data }) or null; it is only called for provinces
 * with imported news (see utils/caProvincialNews), once, when the News tab first opens.
 * `loadSource()` returns the bills provenance document (subnational_bills/{CA-XX}/bills/_source) or null; it is only called
 * for jurisdictions whose bills are refreshed from the official index (`billsUpdated`), once, with the first bill tab.
 * Shows only what the records contain, each record's official link, and when the records were collected.
 * There are no Support / Concerned / Oppose controls here: provincial voting waits for the authenticated reactions system.
 */
export default function CaProvinceLegislativePanel({ jurisdictionId, jurisdictionName, loadRecords, loadNews, loadSource, now }) {
  const [tab, setTab] = useState(null);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const [newsShown, setNewsShown] = useState(NEWS_PAGE);
  const hasNews = !!provincialNewsDocId(jurisdictionId) && typeof loadNews === 'function';
  const official = officialFor(jurisdictionId);
  const place = jurisdictionName || 'this jurisdiction';

  const openTab = async (next) => {
    if (tab === next) { setTab(null); return; }
    setTab(next);
    if (data[next] !== undefined || (next === 'news' && !hasNews)) return;
    setLoading(true);
    try {
      if (next === 'news') {
        const doc = await loadNews();
        setData((prev) => ({ ...prev, news: doc || null }));
        return;
      }
      const wantSource = official && official.billsUpdated && typeof loadSource === 'function' && data.source === undefined;
      const [records, source] = await Promise.all([
        loadRecords(next),
        wantSource ? loadSource().catch(() => null) : Promise.resolve(data.source),
      ]);
      // Only bill records: the _source provenance document (or anything else without a bill number) is never listed.
      const bills = Array.isArray(records) ? records.filter((r) => r && typeof r.bill_number === 'string' && r.bill_number.trim()) : [];
      setData((prev) => ({ ...prev, [next]: bills, source: source || null }));
    } catch (err) {
      console.warn('[province-legislative]', err && (err.message || err));
      setData((prev) => ({ ...prev, [next]: next === 'news' ? null : [] }));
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
    const checked = official && official.billsUpdated ? data.source : null;
    const { collectedAt, stale } = snapshotFreshness(records, now, checked);
    const when = collectedAt && formatDay(collectedAt);
    const source = official ? <OfficialLink href={official.bills}>{official.legislature}</OfficialLink> : 'the legislature';
    if (checked && when) {
      return (
        <Notice tone={stale ? 'amber' : 'gray'} testId="ca-province-legislative-freshness">
          {stale
            ? <>Last checked against the {source} on {when}. It may not reflect the latest stages; check current status with the legislature.</>
            : <>Checked {when} against the {source}.</>}
          {official.billsSessionNote && <span className="block mt-1" data-testid="ca-province-bills-session-note">{official.billsSessionNote}</span>}
          <span className="block mt-1">
            Bill titles, numbers, stages and dates from the {official.legislature}.
            {official.billsTerms
              ? <> Reproduced for non-commercial use; not an official version. <OfficialLink href={official.billsTerms}>Copyright terms</OfficialLink></>
              : <> Factual information only; not an official version.</>}
          </span>
        </Notice>
      );
    }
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

  const newsCard = (n) => {
    const type = newsTypeLabel(n.type);
    return (
      <div key={n.id} data-testid="ca-province-news-item" className="bg-white rounded-xl shadow-md border-2 border-transparent p-4">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          {type && <span className="bg-purple-100 text-purple-800 px-3 py-1 rounded-full text-xs font-bold">{type}</span>}
          <span className="ml-auto text-xs text-gray-500 flex items-center gap-1" data-testid="ca-province-news-date">
            <Calendar className="w-3 h-3" />{formatDay(n.published_date)}
          </span>
        </div>
        <h3 className="font-bold text-gray-800 text-sm leading-snug mb-1">
          <a href={n.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{n.title}</a>
        </h3>
        {n.department && <p className="text-xs text-gray-500 mb-1" data-testid="ca-province-news-department">{n.department}</p>}
        {n.excerpt && <p className="text-sm text-gray-700 leading-relaxed mt-1" data-testid="ca-province-news-excerpt">{n.excerpt}</p>}
        <p className="text-xs mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <OfficialLink href={n.url}>Read the release on {jurisdictionId === 'CA-ON' ? 'news.ontario.ca' : 'saskatchewan.ca'}</OfficialLink>
          {n.url_fr && <span lang="fr"><OfficialLink href={n.url_fr}>Version française</OfficialLink></span>}
        </p>
      </div>
    );
  };

  const newsBody = () => {
    const doc = data.news;
    const items = provincialNewsItems(jurisdictionId, doc);
    const src = provincialNewsSource(jurisdictionId, doc, now);
    if (!items.length || !src) return unavailable('news');
    const name = src.homeUrl ? <OfficialLink href={src.homeUrl}>{src.name || official?.newsName}</OfficialLink> : (src.name || 'the official newsroom');
    const checked = src.checkedAt && formatDay(src.checkedAt);
    return (
      <div className="space-y-3">
        {src.stale
          ? <Notice tone="amber" testId="ca-province-news-freshness">This list was last checked {checked ? `on ${checked}` : 'at an unknown date'} and may be missing recent releases. See {name} for the latest.</Notice>
          : <Notice testId="ca-province-news-freshness">Official releases from {name}{checked ? `, checked ${checked}` : ''}. {items.some((n) => n.excerpt) ? 'Titles and excerpts appear as published.' : 'Titles appear as published.'}</Notice>}
        {items.slice(0, newsShown).map(newsCard)}
        {items.length > newsShown && (
          <button type="button" onClick={() => setNewsShown((v) => v + NEWS_PAGE)} className="w-full text-sm font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-xl py-2">
            Show more ({items.length - newsShown} remaining)
          </button>
        )}
        <Notice testId="ca-province-news-attribution">
          {src.attribution && <span className="font-semibold">{src.attribution}. </span>}
          Reproduced from official government sources for information; not an official version. Civic Voice is not affiliated with or endorsed by the government.
          {src.termsUrl && <> <OfficialLink href={src.termsUrl}>Copyright terms</OfficialLink></>}
        </Notice>
      </div>
    );
  };

  const body = () => {
    if (loading) {
      return <p className="text-xs text-gray-500 flex items-center gap-2 px-2"><span className="w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin inline-block" />Loading…</p>;
    }
    if (tab === 'news') return hasNews ? newsBody() : unavailable('news');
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
