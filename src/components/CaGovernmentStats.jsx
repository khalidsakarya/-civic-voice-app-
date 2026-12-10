import React from 'react';
import {
  statisticsSections, isManagedStatisticsDoc, isManagedUnemploymentDoc, formatIndicatorValue, unitNote, FREQUENCY_LABEL,
  mayBeOutdated, previousObservation, trendPoints, formatDate, STATCAN_LICENCE_URL,
} from '../utils/canadianStatistics';

const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline">{children} ↗</a>;
const STATCAN_DATA_URL = 'https://www150.statcan.gc.ca/n1/en/type/data';

function StatusBadge({ status }) {
  if (status !== 'preliminary' && status !== 'revised') return null;
  return (
    <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200" data-testid="ca-stat-status">
      {status === 'preliminary' ? 'Preliminary' : 'Revised'}
    </span>
  );
}

function Trend({ x }) {
  const t = trendPoints(x);
  if (!t) return null;
  return (
    <figure className="mt-3" data-testid="ca-stat-trend">
      <svg viewBox="0 0 100 28" className="w-full h-7" preserveAspectRatio="none" role="img"
        aria-label={`${x.label}: ${t.count} published values from ${t.first.label} (${formatIndicatorValue(x, t.first.value)}) to ${t.last.label} (${formatIndicatorValue(x, t.last.value)})`}>
        <polyline points={t.points} fill="none" stroke="#6366f1" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-gray-500 mt-0.5"><span>{t.first.label}</span><span>{t.last.label}</span></figcaption>
    </figure>
  );
}

function IndicatorCard({ x, now }) {
  const prev = previousObservation(x);
  const note = unitNote(x);
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4 flex flex-col" data-testid="ca-stat-card" data-key={x.key}>
      <h3 className="text-sm font-semibold text-gray-700">{x.label}</h3>
      <p className="mt-1">
        <span className="text-2xl font-bold text-gray-900" data-testid="ca-stat-value">{formatIndicatorValue(x, x.latest.value)}</span>
        <StatusBadge status={x.latest.status} />
      </p>
      {note && <p className="text-xs text-gray-500">{note}</p>}
      <p className="text-sm text-gray-700 mt-1" data-testid="ca-stat-period">{x.latest.label}</p>
      {prev && <p className="text-xs text-gray-500" data-testid="ca-stat-previous">Previous: {formatIndicatorValue(x, prev.value)} ({prev.label}){prev.status ? `, ${prev.status}` : ''}</p>}
      <Trend x={x} />
      <p className="text-xs text-gray-600 mt-3">{x.definition}</p>
      {x.derived === 'twelveMonthChange' && x.latest.index != null && (
        <p className="text-xs text-gray-500 mt-1" data-testid="ca-stat-derived">
          Calculated by Civic Voice from the published index: {x.latest.index} in {x.latest.label}, {x.latest.indexYearEarlier} a year earlier.
        </p>
      )}
      <div className="mt-auto pt-3 text-xs text-gray-500 space-y-0.5" data-testid="ca-stat-source">
        <p>Statistics Canada, <Ext href={x.source.url}>Table {x.source.table}</Ext></p>
        <p>{x.latest.released ? `Released ${formatDate(x.latest.released)} · ` : ''}{FREQUENCY_LABEL[x.frequency] || ''}</p>
        {mayBeOutdated(x, now) && <p className="text-amber-700" data-testid="ca-stat-outdated">Statistics Canada may have published newer data; see the table.</p>}
      </div>
      {x.notes && x.notes.length > 0 && (
        <details className="mt-2 text-xs text-gray-600">
          <summary className="cursor-pointer">Statistics Canada's notes</summary>
          <ul className="list-disc pl-4 mt-1 space-y-1">{x.notes.map((n) => <li key={n.id}>{n.text}</li>)}</ul>
        </details>
      )}
    </article>
  );
}

/**
 * Government Statistics (Canada): official Statistics Canada indicators for Canada as a whole. Each card shows the
 * latest published value with its own reference period, status, release date and source table; small charts are drawn
 * only from stored published values. No value is typed in here.
 */
export default function CaGovernmentStats({ statsDoc = null, statsStatus = 'idle', unemploymentDoc = null, unemploymentStatus = 'idle', onBack = () => {}, backLabel = 'Government Levels', now = new Date() }) {
  const sections = statisticsSections(statsDoc, unemploymentDoc);
  const statsReady = isManagedStatisticsDoc(statsDoc);
  const loading = (statsStatus === 'idle' || statsStatus === 'loading') || (unemploymentStatus === 'idle' || unemploymentStatus === 'loading');
  const refreshed = statsReady && statsDoc.data_refresh ? formatDate(statsDoc.data_refresh.refreshed_at) : '';
  return (
    <div className="min-h-screen bg-gray-50" data-testid="ca-government-stats">
      <div className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3 sm:py-4">
          <button onClick={onBack} className="text-blue-600 hover:text-blue-800 flex items-center gap-2 mb-2 text-sm sm:text-base">
            <span className="sm:hidden">← Back</span><span className="hidden sm:inline">← Back to {backLabel}</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Government Statistics</h1>
          <p className="text-sm text-gray-600">Canada · official data from Statistics Canada</p>
        </div>
      </div>
      <div className="max-w-5xl mx-auto px-4 py-4 sm:py-6">
        <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg p-3 mb-4" role="note">
          Each figure is the latest value Statistics Canada has published for Canada as a whole. Indicators are released on
          different schedules, so each card shows its own reference period and release date.
          {refreshed ? ` Statistics Canada indicators last retrieved ${refreshed}.` : ''}
        </p>
        {sections.map((g) => (
          <section key={g.key} className="mb-6" data-testid="ca-stat-group">
            <h2 className="text-lg font-bold text-gray-800 mb-2">{g.label}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {g.indicators.map((x) => <IndicatorCard key={x.key} x={x} now={now} />)}
            </div>
          </section>
        ))}
        {loading && sections.length === 0 && <p className="text-sm text-gray-600" data-testid="ca-stats-loading">Loading Statistics Canada figures…</p>}
        {!loading && !statsReady && (
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-lg p-3 mb-4" data-testid="ca-stats-unavailable">
            {isManagedUnemploymentDoc(unemploymentDoc) ? 'Other' : 'Statistics Canada'} indicators are not available in Civic Voice right now.
            {' '}See <Ext href={STATCAN_DATA_URL}>Statistics Canada data tables</Ext>.
          </p>
        )}
        <p className="text-xs text-gray-500 mt-2" data-testid="ca-stats-attribution">
          Source: Statistics Canada (tables as linked on each card). Adapted from Statistics Canada; this does not constitute an
          endorsement by Statistics Canada of this product. <Ext href={STATCAN_LICENCE_URL}>Statistics Canada Open Licence</Ext>.
        </p>
      </div>
    </div>
  );
}
