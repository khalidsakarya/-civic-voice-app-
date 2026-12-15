import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  officialNewsItems, royalAssentItems, NEWS_FILTERS, KIND_INFO, matchesFilter, siteName, formatDay, formatCheckedAt, filterCounts,
  OFFICIAL_NEWS_SOURCES, CA_NEWS_STALE_MS,
} from '../utils/caOfficialNews';
import {
  isReactableId, readCountsCache, writeCountsCache, readMyReactions, writeMyReaction, applySteps, REACTION_ERROR,
} from '../utils/caNewsReactions';
import { browserStorage } from '../utils/browserCache';
import { ReactionBar, ReactionsNotice } from './CaNewsReactions';
import { summaryFor, contentsListFor } from '../utils/caNewsSummaries';
import { AiSummary, GazetteContents } from './CaNewsSummary';

const PAGE = 25;

const Ext = ({ href, children, testId, className = 'text-blue-700 hover:text-blue-900 underline' }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId}>{children} ↗</a>
);

function KindPill({ kind }) {
  const info = KIND_INFO[kind];
  return <span className={`inline-block font-semibold px-2 py-0.5 rounded border ${info.className}`} data-testid="ca-news-kind">{info.label}</span>;
}

function NewsCard({ item, reaction, summaries }) {
  const summary = summaryFor(summaries, item);
  const contents = summary ? null : contentsListFor(summaries, item);
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-news-card" data-kind={item.kind}>
      <p className="text-xs text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-1">
        <KindPill kind={item.kind} />
        <span data-testid="ca-news-publisher">{item.publisher}</span>
        <span>·</span>
        <time dateTime={item.published_at} data-testid="ca-news-date">{formatDay(item.published_date)}</time>
      </p>
      <h3 className="text-base font-semibold text-gray-900 mt-2 leading-snug">
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:text-blue-800 hover:underline" data-testid="ca-news-title">{item.title}</a>
      </h3>
      {item.excerpt && <p className="text-sm text-gray-700 mt-1" data-testid="ca-news-excerpt">{item.excerpt}</p>}
      {KIND_INFO[item.kind].note && <p className="text-xs text-gray-500 mt-1">{KIND_INFO[item.kind].note}</p>}
      {summary && <AiSummary summary={summary} />}
      {contents && <GazetteContents contents={contents} sourceUrl={item.url} />}
      <p className="mt-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
        <Ext href={item.url} testId="ca-news-source">Read on {siteName(item.url)}</Ext>
        {item.url_fr && <span lang="fr"><Ext href={item.url_fr} testId="ca-news-fr">Version française</Ext></span>}
      </p>
      {reaction && <ReactionBar itemId={item.id} title={item.title} {...reaction} />}
    </article>
  );
}

function RoyalAssentCard({ item, onOpenBill }) {
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-news-card" data-kind="royal_assent">
      <p className="text-xs text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-1">
        <KindPill kind="royal_assent" />
        <span>Parliament of Canada (LEGISinfo)</span>
        <span>·</span>
        <time dateTime={item.date} data-testid="ca-news-date">{formatDay(item.date)}</time>
      </p>
      <h3 className="text-base font-semibold text-gray-900 mt-2 leading-snug">
        <button type="button" onClick={() => onOpenBill && onOpenBill(item.bill)} className="text-left hover:text-blue-800 hover:underline" data-testid="ca-news-bill">
          Bill {item.billNumber}: {item.title}
        </button>
      </h3>
      <p className="text-xs text-gray-500 mt-1">{KIND_INFO.royal_assent.note} Civic Voice does not track coming into force yet.</p>
      <p className="mt-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
        {item.url && <Ext href={item.url}>Bill on LEGISinfo</Ext>}
        {item.actUrl && <Ext href={item.actUrl}>Text as assented to (parl.ca)</Ext>}
      </p>
    </article>
  );
}

/**
 * Canadian News & Announcements. Shows only the managed official document (news_alerts/ca-official-news) and Royal
 * Assent from the official bills; no costs or impact scores, and AI summaries only from the separate approved document
 * (see `summaries` below). Without an approved
 * document it says so and links to the official sources.
 *
 * `summaries` (news_alerts/ca-official-news-summaries, or null when the feature is off or the document is missing) adds a
 * collapsed, clearly labelled AI summary under the official excerpt where a founder-approved one exists, and the official
 * contents list of Canada Gazette issues. Official titles, excerpts, dates and links are never changed; with no summary
 * the card is exactly the official one.
 *
 * `reactions` (a client from src/reactions/caNewsReactionsClient.js, or null when the feature is off) adds visitor
 * reactions to official news and Gazette items, never to Royal Assent cards. Visitor reactions are stored apart from the
 * official content (ca_news_reactions); counts are read only for the cards on screen and cached for 10 minutes.
 */
export default function CaOfficialNews({ status = 'idle', doc = null, bills = [], onBack, onOpenBill, now = Date.now(), reactions = null, summaries = null, storage = browserStorage() }) {
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const items = useMemo(() => officialNewsItems(doc), [doc]);
  const royal = useMemo(() => royalAssentItems(bills), [bills]);
  const counts = useMemo(() => filterCounts(items, royal), [items, royal]);
  const hasDoc = status === 'ready' && items.length > 0;
  const checkedAt = hasDoc ? doc.data_source_retrieved_at : null;
  const stale = checkedAt && now - Date.parse(checkedAt) > CA_NEWS_STALE_MS;

  const list = useMemo(() => {
    const news = hasDoc ? items.filter((i) => matchesFilter(filter, i.kind)).map((i) => ({ t: i.published_date, item: i })) : [];
    const ra = filter === 'all' || filter === 'royal_assent' ? royal.map((r) => ({ t: r.date, item: r })) : [];
    return [...news, ...ra].sort((a, b) => (a.t === b.t ? 0 : a.t < b.t ? 1 : -1)).map((x) => x.item);
  }, [hasDoc, items, royal, filter]);

  const pick = (id) => { setFilter(id); setShown(PAGE); };

  // ── visitor reactions (only when the feature is on) ──
  const [reactionCounts, setReactionCounts] = useState({});
  const [mine, setMine] = useState(() => (reactions ? readMyReactions(storage) : {}));
  const [pending, setPending] = useState({});
  const [reactError, setReactError] = useState({});
  const visibleIds = useMemo(() => list.slice(0, shown).filter((i) => i.kind !== 'royal_assent' && isReactableId(i.id)).map((i) => i.id), [list, shown]);
  const idsKey = visibleIds.join(',');
  useEffect(() => {
    if (!reactions || visibleIds.length === 0) return;
    const { fresh, missing } = readCountsCache(storage, visibleIds);
    if (Object.keys(fresh).length) setReactionCounts((prev) => ({ ...prev, ...fresh }));
    if (missing.length === 0) return;
    reactions.counts(missing)
      .then((got) => { writeCountsCache(storage, got); setReactionCounts((prev) => ({ ...prev, ...got })); })
      .catch(() => { /* counts stay "–"; reacting still works */ });
  }, [reactions, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const onReact = useCallback(async (itemId, choice) => {
    if (!reactions || pending[itemId]) return;
    setPending((p) => ({ ...p, [itemId]: true }));
    setReactError((e) => ({ ...e, [itemId]: null }));
    try {
      const res = await reactions.react(itemId, choice);
      writeMyReaction(storage, itemId, res.next);
      setMine((m) => ({ ...m, [itemId]: res.next }));
      setReactionCounts((prev) => {
        const next = applySteps(prev[itemId], res.steps);
        writeCountsCache(storage, { [itemId]: next });
        return { ...prev, [itemId]: next };
      });
    } catch (_) {
      setReactError((e) => ({ ...e, [itemId]: REACTION_ERROR }));
    } finally {
      setPending((p) => ({ ...p, [itemId]: false }));
    }
  }, [reactions, pending, storage]);
  const reactionFor = (item) => (reactions && isReactableId(item.id)
    ? { counts: reactionCounts[item.id] || null, mine: mine[item.id] || null, pending: !!pending[item.id], error: reactError[item.id] || null, onReact }
    : null);

  return (
    <div className="min-h-screen bg-gray-50" data-testid="ca-news">
      <div className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4">
          <button onClick={onBack} className="text-blue-600 hover:text-blue-800 flex items-center gap-2 mb-2 text-sm sm:text-base">← Back</button>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">🇨🇦 News &amp; Announcements</h1>
          <p className="text-sm text-gray-600">Official Government of Canada news releases and statements, Canada Gazette issues and Royal Assent, with links to the original</p>
          <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Type of announcement">
            {NEWS_FILTERS.map((f) => (
              <button key={f.id} type="button" onClick={() => pick(f.id)} aria-pressed={filter === f.id} data-testid={`ca-news-filter-${f.id}`}
                className={`px-3 py-1 rounded-full text-sm border ${filter === f.id ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-gray-700 border-gray-300 hover:border-blue-400'}`}>
                {f.label}{(hasDoc || f.id === 'royal_assent') ? ` (${counts[f.id]})` : ''}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-4 space-y-3">
        {status === 'loading' && <p className="text-sm text-gray-600" data-testid="ca-news-loading">Loading official news…</p>}

        {status !== 'loading' && !hasDoc && (
          <div className="bg-white rounded-lg border border-gray-200 p-4 text-sm text-gray-700" data-testid="ca-news-empty">
            <p className="font-semibold text-gray-900">Official news is not available in Civic Voice yet.</p>
            <p className="mt-1">News releases, statements and Canada Gazette issues will appear here once they have been imported from the official feeds and verified. Until then, read them at the source:</p>
            <ul className="mt-2 space-y-1">
              {OFFICIAL_NEWS_SOURCES.slice(0, 3).map((s) => <li key={s.url}><Ext href={s.url}>{s.name}</Ext></li>)}
            </ul>
          </div>
        )}

        {hasDoc && (
          <p className={`text-xs ${stale ? 'text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1' : 'text-gray-500'}`} data-testid="ca-news-checked">
            Official sources last checked {formatCheckedAt(checkedAt)}.{stale ? ' Newer announcements may be available at the source.' : ''} Showing the last {doc.window_days && doc.window_days.news} days of news and {doc.window_days && doc.window_days.gazette} days of Canada Gazette issues.
          </p>
        )}

        {reactions && hasDoc && <ReactionsNotice identifier={reactions.identifier ? () => reactions.identifier() : null} />}

        {filter === 'gazette' && hasDoc && (
          <p className="text-xs text-gray-600" data-testid="ca-news-gazette-note">Each entry is a Gazette issue as announced in the official feed (an extra edition can hold a single regulation). Part I publishes notices and proposed regulations; Part II publishes official regulations. Only the issues published on gazette.gc.ca are official.</p>
        )}

        {list.slice(0, shown).map((item) => (item.kind === 'royal_assent'
          ? <RoyalAssentCard key={item.id} item={item} onOpenBill={onOpenBill} />
          : <NewsCard key={item.id} item={item} reaction={reactionFor(item)} summaries={summaries} />))}

        {list.length === 0 && (hasDoc || filter === 'royal_assent') && <p className="text-sm text-gray-600" data-testid="ca-news-none">Nothing of this type in the period shown.</p>}

        {list.length > shown && (
          <button type="button" onClick={() => setShown((n) => n + PAGE)} className="w-full bg-white border border-gray-300 rounded-lg py-2 text-sm text-gray-700 hover:bg-gray-50" data-testid="ca-news-more">
            Show more ({list.length - shown} remaining)
          </button>
        )}

        <footer className="text-xs text-gray-500 pt-4 border-t border-gray-200 space-y-1" data-testid="ca-news-attribution">
          <p>Sources: Canada.ca News Centre (Government of Canada departments), Office of the Prime Minister (pm.gc.ca), Canada Gazette (gazette.gc.ca) and LEGISinfo (Library of Parliament). Titles and excerpts are copied from the source.{summaries ? ' Where shown, AI summaries are marked, are not official versions and link to the original; Canada Gazette contents lists are taken from the official table of contents.' : ''} Civic Voice adds no {summaries ? '' : 'summaries, '}ratings or cost estimates.{reactions ? ' Reactions come from visitors, not from Civic Voice or the Government of Canada.' : ''}</p>
          <p>Reproduced for non-commercial public information. This is not an official version; follow the links for the original.</p>
          <p data-testid="ca-news-non-affiliation">Civic Voice Canada is an independent platform and is not affiliated with or endorsed by the Government of Canada or the Office of the Prime Minister.</p>
        </footer>
      </div>
    </div>
  );
}
