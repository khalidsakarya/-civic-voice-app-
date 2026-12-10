import React from 'react';
import { render, screen, within } from '@testing-library/react';
import CaGovernmentStats from '../components/CaGovernmentStats';
import {
  CA_STATS_DOC_ID, CA_STATS_MANAGED_BY, CA_UNEMPLOYMENT_MANAGED_BY, isManagedStatisticsDoc, isManagedUnemploymentDoc, unemploymentIndicator,
  statisticsSections, formatIndicatorValue, unitNote, mayBeOutdated, trendPoints, formatDate, pickUnemploymentFields,
} from './canadianStatistics';

const obs = (period, label, value, extra = {}) => ({ period, label, value, status: null, quality: null, released: '2026-11-16', ...extra });
const indicator = (over = {}) => ({
  key: 'cpiInflation', group: 'economy', label: 'Consumer prices (CPI), 12-month change', definition: 'Change in the all-items CPI.', unit: 'percent', decimals: 1,
  indexBase: null, frequency: 'monthly', derived: 'twelveMonthChange',
  source: { table: '18-10-0004-01', productId: 18100004, title: 'Consumer Price Index, monthly, not seasonally adjusted', url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401', coordinate: '2.2.0.0.0.0.0.0.0.0', vectorId: 41690973, series: 'Canada · All-items' },
  observations: [obs('2026-08-01', 'August 2026', 3.0), obs('2026-09-01', 'September 2026', 3.1), obs('2026-10-01', 'October 2026', 3.1, { index: 170.4, indexYearEarlier: 165.3 })],
  notes: [{ id: 2, text: 'The CPI is not a cost-of-living index.' }],
  ...over,
});
const withLatest = (x) => ({ ...x, latest: x.observations[x.observations.length - 1] });
const statsDoc = (indicators = [withLatest(indicator())]) => ({
  id: CA_STATS_DOC_ID, kind: 'federal_statistics', jurisdiction: 'CA-FED-STATS', officialSource: 'statcan', geography: 'Canada',
  groups: [{ key: 'economy', label: 'Economy' }, { key: 'income', label: 'Income and poverty' }, { key: 'housing', label: 'Housing' }],
  indicators, licence: { name: 'Statistics Canada Open Licence', url: 'https://www.statcan.gc.ca/en/terms-conditions/open-licence' },
  data_refresh: { managed_by: CA_STATS_MANAGED_BY, refreshed_at: '2026-12-10T14:30:00.000Z' },
});
const unemployment = (over = {}) => ({
  country: 'CA', statName: 'unemploymentRate', sub: 'Seasonally adjusted · ages 15 and over', source: 'Statistics Canada, Labour Force Survey (Table 14-10-0287-01)',
  sourceUrl: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701', table: '14-10-0287-01', statcan_release_time: '2026-12-04T08:30',
  latest_period: '2026-11', trend: [6.5, 6.7, 6.4], trend_periods: ['2026-09', '2026-10', '2026-11'], value: '6.4%',
  data_refresh: { managed_by: CA_UNEMPLOYMENT_MANAGED_BY, refreshed_at: '2026-12-06T17:33:38.441Z' }, ...over,
});
const NOW = new Date('2026-12-10T12:00:00Z');

describe('canadianStatistics helpers', () => {
  test('only the managed document with valid, ordered, dated observations is accepted', () => {
    expect(isManagedStatisticsDoc(statsDoc())).toBe(true);
    expect(isManagedStatisticsDoc({ ...statsDoc(), data_refresh: { managed_by: 'someone else' } })).toBe(false);
    expect(isManagedStatisticsDoc(statsDoc([withLatest(indicator({ observations: [obs('2026-10-01', 'October 2026', 3.1), obs('2026-09-01', 'September 2026', 3.1)] }))]))).toBe(false);
    expect(isManagedStatisticsDoc(statsDoc([withLatest(indicator({ observations: [obs('2026-10-01', 'October 2026', null)] }))]))).toBe(false);
    expect(isManagedStatisticsDoc(statsDoc([withLatest(indicator({ observations: [obs('2026-10-01', 'October 2026', 3.1, { released: null })] }))]))).toBe(false);
    expect(isManagedStatisticsDoc(statsDoc([{ ...indicator(), latest: indicator().observations[0] }]))).toBe(false);
  });

  test('the unemployment record is used only when managed by its updater, with its own months', () => {
    expect(isManagedUnemploymentDoc(unemployment())).toBe(true);
    expect(isManagedUnemploymentDoc(unemployment({ data_refresh: undefined }))).toBe(false);
    expect(isManagedUnemploymentDoc(unemployment({ trend: [6.5, 6.7] }))).toBe(false);
    expect(isManagedUnemploymentDoc(unemployment({ latest_period: '2026-10' }))).toBe(false);
    const u = unemploymentIndicator(unemployment());
    expect(u.latest).toMatchObject({ period: '2026-11-01', label: 'November 2026', value: 6.4, released: '2026-12-04' });
    expect(u.observations.map((o) => o.label)).toEqual(['September 2026', 'October 2026', 'November 2026']);
    expect(u.source.url).toBe('https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701');
    const picked = pickUnemploymentFields({ ...unemployment(), updateTime: { seconds: 1 }, data_refresh: { managed_by: CA_UNEMPLOYMENT_MANAGED_BY, refreshed_at: 'x', workflow_run_url: 'y' } });
    expect(picked.updateTime).toBeUndefined();
    expect(isManagedUnemploymentDoc(picked)).toBe(true);
  });

  test('sections put unemployment first and drop empty groups; either source may be missing', () => {
    const s = statisticsSections(statsDoc(), unemployment());
    expect(s.map((g) => g.key)).toEqual(['economy']);
    expect(s[0].indicators.map((x) => x.key)).toEqual(['unemploymentRate', 'cpiInflation']);
    expect(statisticsSections(null, unemployment())[0].indicators.map((x) => x.key)).toEqual(['unemploymentRate']);
    expect(statisticsSections(statsDoc(), null)[0].indicators.map((x) => x.key)).toEqual(['cpiInflation']);
    expect(statisticsSections(null, null)).toEqual([]);
  });

  test('values keep their published decimals and units', () => {
    expect(formatIndicatorValue({ unit: 'percent', decimals: 1 }, 11)).toBe('11.0%');
    expect(formatIndicatorValue({ unit: 'percent', decimals: 1 }, -0.4)).toBe('−0.4%');
    expect(formatIndicatorValue({ unit: 'persons', decimals: 0 }, 41798407)).toBe('41,798,407');
    expect(formatIndicatorValue({ unit: 'beds', decimals: 0 }, 23483)).toBe('23,483 beds');
    expect(formatIndicatorValue({ unit: 'rate_per_100k', decimals: 2 }, 1.61)).toBe('1.61 per 100,000');
    expect(formatIndicatorValue({ unit: 'years', decimals: 2 }, 81.65)).toBe('81.65 years');
    expect(formatIndicatorValue({ unit: 'ratio', decimals: 3 }, 0.305)).toBe('0.305');
    expect(formatIndicatorValue({ unit: 'index', decimals: 1 }, 119.9)).toBe('119.9');
    expect(formatIndicatorValue({ unit: 'percent', decimals: 1 }, null)).toBe('—');
    expect(unitNote({ unit: 'index', indexBase: 'December 2016 = 100' })).toBe('Index, December 2016 = 100');
  });

  test('freshness follows each indicator\'s release frequency; occasional surveys are never flagged', () => {
    const m = (released, frequency) => ({ frequency, latest: { released } });
    expect(mayBeOutdated(m('2026-11-16', 'monthly'), NOW)).toBe(false);
    expect(mayBeOutdated(m('2026-09-16', 'monthly'), NOW)).toBe(true);
    expect(mayBeOutdated(m('2026-09-23', 'quarterly'), NOW)).toBe(false);
    expect(mayBeOutdated(m('2026-01-13', 'annual'), NOW)).toBe(false);
    expect(mayBeOutdated(m('2025-07-22', 'annual'), NOW)).toBe(true);
    expect(mayBeOutdated(m('2020-01-01', 'occasional'), NOW)).toBe(false);
  });

  test('trend points come only from stored observations, and only from three of them', () => {
    expect(trendPoints(indicator({ observations: indicator().observations.slice(0, 2) }))).toBeNull();
    const t = trendPoints(indicator());
    expect(t.count).toBe(3);
    expect(t.first.label).toBe('August 2026');
    expect(t.points.split(' ')).toHaveLength(3);
    expect(formatDate('2026-11-16')).toBe('November 16, 2026');
    expect(formatDate('2026-12-10T14:30:00.000Z')).toBe('December 10, 2026');
  });
});

describe('CaGovernmentStats', () => {
  test('each card shows the published value, its own period, status, release date and table link', () => {
    const pop = withLatest(indicator({
      key: 'population', label: 'Population', unit: 'persons', decimals: 0, frequency: 'quarterly', derived: null, notes: [],
      source: { table: '17-10-0009-01', url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901' },
      observations: [obs('2026-04-01', 'April 1, 2026', 41718064, { released: '2026-06-18' }), obs('2026-07-01', 'July 1, 2026', 41798407, { status: 'preliminary', released: '2026-09-23' })],
    }));
    render(<CaGovernmentStats statsDoc={statsDoc([withLatest(indicator()), pop])} statsStatus="ready" unemploymentDoc={unemployment()} unemploymentStatus="ready" now={NOW} />);
    const cards = screen.getAllByTestId('ca-stat-card');
    expect(cards.map((c) => c.getAttribute('data-key'))).toEqual(['unemploymentRate', 'cpiInflation', 'population']);
    const cpi = within(cards[1]);
    expect(cpi.getByTestId('ca-stat-value')).toHaveTextContent('3.1%');
    expect(cpi.getByTestId('ca-stat-period')).toHaveTextContent('October 2026');
    expect(cpi.getByTestId('ca-stat-previous')).toHaveTextContent('Previous: 3.1% (September 2026)');
    expect(cpi.getByTestId('ca-stat-derived')).toHaveTextContent('170.4 in October 2026, 165.3 a year earlier');
    expect(cpi.getByTestId('ca-stat-source')).toHaveTextContent('Released November 16, 2026 · Published monthly');
    expect(cpi.getByRole('link', { name: /Table 18-10-0004-01/ })).toHaveAttribute('href', 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401');
    expect(cpi.getByTestId('ca-stat-trend')).toBeInTheDocument();
    const p = within(cards[2]);
    expect(p.getByTestId('ca-stat-value')).toHaveTextContent('41,798,407');
    expect(p.getByTestId('ca-stat-status')).toHaveTextContent('Preliminary');
    expect(p.queryByTestId('ca-stat-trend')).toBeNull(); // two values: no chart
    expect(within(cards[0]).getByTestId('ca-stat-value')).toHaveTextContent('6.4%');
    expect(within(cards[0]).getByTestId('ca-stat-source')).toHaveTextContent('Released December 4, 2026');
    expect(screen.queryByTestId('ca-stat-outdated')).toBeNull();
    expect(screen.getByRole('note')).toHaveTextContent('last retrieved December 10, 2026');
    expect(screen.getByTestId('ca-stats-attribution')).toHaveTextContent('Statistics Canada Open Licence');
    expect(screen.queryByTestId('ca-stats-unavailable')).toBeNull();
  });

  test('when the indicators document is missing, unemployment still shows and nothing is made up', () => {
    render(<CaGovernmentStats statsDoc={null} statsStatus="unavailable" unemploymentDoc={unemployment()} unemploymentStatus="ready" now={NOW} />);
    expect(screen.getAllByTestId('ca-stat-card')).toHaveLength(1);
    expect(screen.getByTestId('ca-stats-unavailable')).toHaveTextContent('Other indicators are not available in Civic Voice right now.');
  });

  test('loading and fully unavailable states', () => {
    const { rerender } = render(<CaGovernmentStats statsStatus="loading" unemploymentStatus="loading" now={NOW} />);
    expect(screen.getByTestId('ca-stats-loading')).toBeInTheDocument();
    rerender(<CaGovernmentStats statsStatus="unavailable" unemploymentStatus="unavailable" now={NOW} />);
    expect(screen.queryAllByTestId('ca-stat-card')).toHaveLength(0);
    expect(screen.getByTestId('ca-stats-unavailable')).toHaveTextContent('Statistics Canada indicators are not available');
  });
});
