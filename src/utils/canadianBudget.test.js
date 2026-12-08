import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import {
  CA_BUDGET_SUMMARY_ID, CA_BUDGET_MANAGED_BY, CA_BUDGET_SUMMARY_CACHE_KEY, isManagedBudgetSummary, isManagedBudgetYear,
  prepareBudgetSummary, loadBudget, organizationBudget, formatPct, formatChange, formatCadExact,
} from './canadianBudget';
import CaBudgetDistribution from '../components/CaBudgetDistribution';
import CaOrganizationDetail from '../components/CaOrganizationDetail';

const SHA = { '2025-26': 'a'.repeat(64), '2026-27': 'b'.repeat(64) };
const refresh = (sha) => ({ managed_by: CA_BUDGET_MANAGED_BY, content_sha256: sha, refreshed_at: '2026-12-09T12:10:00.000Z' });
const OBJECTS = [
  { key: 'personnel', label: 'Personnel', kind: 'expenditure' },
  { key: 'professional_special_services', label: 'Professional and special services', kind: 'expenditure' },
  { key: 'transfer_payments', label: 'Transfer payments', kind: 'expenditure' },
  { key: 'external_revenues', label: 'External revenues', kind: 'revenue' },
];
const SUMMARY = {
  id: CA_BUDGET_SUMMARY_ID, jurisdiction: 'CA-FED-BUDGET', officialSource: 'gc-infobase', kind: 'federal_budget_summary',
  latestActualYear: '2025-26', planYear: '2026-27', defaultYear: '2025-26',
  years: [{ fy: '2026-27', id: 'ca-federal-budget-2026-27', sha256: SHA['2026-27'] }, { fy: '2025-26', id: 'ca-federal-budget-2025-26', sha256: SHA['2025-26'] }],
  standardObjects: OBJECTS, reconcileToleranceDollars: 5,
  sources: [{ key: 'standardObjects', name: 'Public Accounts of Canada, Expenditures by Standard Object (via GC InfoBase)', url: 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f' }],
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-09T12:10:00.000Z', data_refresh: refresh('s'.repeat(64)),
};
const YEAR = {
  id: 'ca-federal-budget-2025-26', jurisdiction: 'CA-FED-BUDGET', officialSource: 'gc-infobase', kind: 'federal_budget_year', fy: '2025-26',
  basis: { publicAccounts: true, programsActual: true, programsPlanned: true },
  organizations: [
    {
      orgId: 127, authorities: 1200, expenditures: 1000,
      standardObjects: { personnel: 600, professional_special_services: 150, transfer_payments: 400, external_revenues: -150 },
      coreResponsibilities: ['Health care systems', 'Internal Services'],
      programs: [
        { code: 'P01', name: 'Health Care Policy', cr: 0, planned: 600, actual: 700 },
        { code: 'ISC', name: 'Internal Services', cr: 1, planned: 250, actual: 200 },
        { code: 'P09', name: 'New program', cr: 0, planned: null, actual: 100 },
      ],
    },
    { orgId: 42, authorities: 300, expenditures: 300, standardObjects: null, coreResponsibilities: [], programs: [{ code: 'C01', name: 'Payments to the corporation', cr: null, planned: null, actual: 300 }] },
    { orgId: 50, authorities: 90, expenditures: 100, standardObjects: { personnel: 90 }, coreResponsibilities: [], programs: [] },
  ],
  data_refresh: refresh(SHA['2025-26']),
};
const PLAN = {
  id: 'ca-federal-budget-2026-27', jurisdiction: 'CA-FED-BUDGET', officialSource: 'gc-infobase', kind: 'federal_budget_year', fy: '2026-27',
  basis: { publicAccounts: false, programsActual: false, programsPlanned: true },
  organizations: [{ orgId: 127, authorities: null, expenditures: null, standardObjects: null, coreResponsibilities: ['Health care systems'], programs: [{ code: 'P01', name: 'Health Care Policy', cr: 0, planned: 760, actual: null }] }],
  data_refresh: refresh(SHA['2026-27']),
};
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m }; };
const reader = (docs) => { const calls = []; return { calls, readDoc: async (id) => { calls.push(id); return docs[id] ? JSON.parse(JSON.stringify(docs[id])) : null; } }; };
const DOCS = { [CA_BUDGET_SUMMARY_ID]: SUMMARY, 'ca-federal-budget-2025-26': YEAR, 'ca-federal-budget-2026-27': PLAN };

describe('managed documents', () => {
  test('only the managed summary and the listed version of a year are accepted', () => {
    expect(isManagedBudgetSummary(SUMMARY)).toBe(true);
    expect(isManagedBudgetSummary({ ...SUMMARY, jurisdiction: 'CA' })).toBe(false);
    expect(isManagedBudgetSummary({ ...SUMMARY, data_refresh: { managed_by: 'someone else' } })).toBe(false);
    expect(isManagedBudgetYear(YEAR, SHA['2025-26'])).toBe(true);
    expect(isManagedBudgetYear(YEAR, 'c'.repeat(64))).toBe(false);
    expect(prepareBudgetSummary(SUMMARY).years.map((y) => [y.fy, y.planOnly])).toEqual([['2026-27', true], ['2025-26', false]]);
    expect(prepareBudgetSummary(SUMMARY).defaultYear).toBe('2025-26');
  });
});

describe('loadBudget', () => {
  test('two reads the first time, none from the 24 h cache, and the chosen year', async () => {
    const storage = memoryStorage(); const r = reader(DOCS);
    const a = await loadBudget({ readDoc: r.readDoc, storage });
    expect(a.status).toBe('ready');
    expect(a.fy).toBe('2025-26');
    expect(r.calls).toEqual([CA_BUDGET_SUMMARY_ID, 'ca-federal-budget-2025-26']);
    await loadBudget({ readDoc: r.readDoc, storage });
    expect(r.calls).toHaveLength(2);
    const p = await loadBudget({ fy: '2026-27', readDoc: r.readDoc, storage });
    expect(p.year.fy).toBe('2026-27');
    expect(r.calls).toEqual([CA_BUDGET_SUMMARY_ID, 'ca-federal-budget-2025-26', 'ca-federal-budget-2026-27']);
  });

  test('a cached summary older than the year document is refreshed once; then an error, never a mismatched year', async () => {
    const storage = memoryStorage();
    const newer = { ...YEAR, data_refresh: refresh('d'.repeat(64)) };
    const r = reader({ ...DOCS, 'ca-federal-budget-2025-26': newer });
    const res = await loadBudget({ readDoc: r.readDoc, storage });
    expect(res.status).toBe('error');
    expect(res.year).toBeNull();
    expect(r.calls.filter((c) => c === CA_BUDGET_SUMMARY_ID)).toHaveLength(2);

    const storage2 = memoryStorage();
    const r2 = reader({ ...DOCS, [CA_BUDGET_SUMMARY_ID]: { ...SUMMARY, years: [{ ...SUMMARY.years[1], sha256: 'd'.repeat(64) }] }, 'ca-federal-budget-2025-26': newer });
    storage2.setItem(`cv_cache_v1:${CA_BUDGET_SUMMARY_CACHE_KEY}`, JSON.stringify({ t: Date.now(), v: SUMMARY }));
    const ok = await loadBudget({ readDoc: r2.readDoc, storage: storage2 });
    expect(ok.status).toBe('ready');
    expect(ok.year.data_refresh.content_sha256).toBe('d'.repeat(64));
    expect(r2.calls).toEqual(['ca-federal-budget-2025-26', CA_BUDGET_SUMMARY_ID, 'ca-federal-budget-2025-26']);
  });

  test('no summary yet: unavailable', async () => {
    const r = reader({});
    expect((await loadBudget({ readDoc: r.readDoc, storage: memoryStorage() })).status).toBe('unavailable');
  });
});

describe('organizationBudget', () => {
  const summary = prepareBudgetSummary(SUMMARY);
  test('types of expenditure: shares of gross, revenues netted, reconciled to the Public Accounts', () => {
    const b = organizationBudget(YEAR, 127, summary);
    expect(b.authorities).toBe(1200);
    expect(b.expenditures).toBe(1000);
    expect(b.objects.rows.map((r) => [r.label, r.value, Math.round(r.share * 1000) / 10])).toEqual([['Personnel', 600, 52.2], ['Transfer payments', 400, 34.8], ['Professional and special services', 150, 13]]);
    expect(b.objects.gross).toBe(1150);
    expect(b.objects.revenues).toEqual([{ key: 'external_revenues', label: 'External revenues', kind: 'revenue', value: -150 }]);
    expect(b.objects.net).toBe(1000);
    expect(b.objects.reconciles).toBe(true);
  });

  test('programs grouped by core responsibility; planned versus actual only where both exist', () => {
    const b = organizationBudget(YEAR, 127, summary);
    expect(b.programs.groups.map((g) => [g.name, g.total, g.rows.map((r) => r.code)])).toEqual([['Health care systems', 800, ['P01', 'P09']], ['Internal Services', 200, ['ISC']]]);
    expect(b.programs.actualTotal).toBe(1000);
    expect(b.programs.reconciles).toBe(true);
    expect(b.plannedTotal).toBe(850);
    expect(b.comparison.planned).toBe(850);
    expect(b.comparison.actual).toBe(900);
    expect(b.comparison.difference).toBe(50);
    expect(b.comparison.notComparable.map((p) => p.code)).toEqual(['P09']);
  });

  test('a differing breakdown is reported as published; missing breakdowns and plan-only years are explicit', () => {
    const c = organizationBudget(YEAR, 50, summary);
    expect(c.objects.reconciles).toBe(false);
    expect(c.objects.difference).toBe(-10);
    expect(c.programs).toBeNull();
    const crown = organizationBudget(YEAR, 42, summary);
    expect(crown.objects).toBeNull();
    expect(crown.comparison).toBeNull();
    expect(crown.plannedTotal).toBeNull();
    const plan = organizationBudget(PLAN, 127, summary);
    expect(plan.planOnly).toBe(true);
    expect(plan.expenditures).toBeNull();
    expect(plan.comparison).toBeNull();
    expect(plan.programs.kind).toBe('planned');
    expect(plan.programs.groups[0].rows[0].share).toBe(1);
    expect(organizationBudget(YEAR, 999, summary)).toBeNull();
  });

  test('formatting', () => {
    expect(formatPct(0.4567)).toBe('45.7%');
    expect(formatChange(-0.04)).toBe('−4.0%');
    expect(formatCadExact(-1234.5)).toBe('−$1,234.50');
  });
});

describe('Budget Distribution tab', () => {
  const ORG = { orgId: 127, name: 'Health Canada', openGovOrg: 'hc-sc', form: 'min_dept', ministerTitles: [], publicAccounts: [], transferPayments: null, ftes: { actual: null, planned: null }, plannedSpending: null };
  const loader = () => { const calls = []; const storage = memoryStorage(); const r = reader(DOCS); return { calls, fn: (fy) => { calls.push(fy); return loadBudget({ fy, readDoc: r.readDoc, storage }); } }; };

  test('shows the three separate figures, types, programs, comparison and official links; the year can be changed', async () => {
    const l = loader();
    render(<CaBudgetDistribution org={ORG} loadBudget={l.fn} />);
    await screen.findByTestId('ca-budget-overview');
    expect(within(screen.getByTestId('ca-budget-authorities')).getByText('$1,200')).toBeInTheDocument();
    expect(within(screen.getByTestId('ca-budget-planned')).getByText('$850')).toBeInTheDocument();
    expect(within(screen.getByTestId('ca-budget-actual')).getByText('$1,000')).toBeInTheDocument();
    expect(within(screen.getByTestId('ca-budget-objects')).getByText('52.2%')).toBeInTheDocument();
    expect(screen.getByTestId('ca-budget-objects-reconciliation')).toHaveTextContent('equal the Public Accounts expenditures of $1,000.00');
    expect(screen.getByTestId('ca-budget-programs-reconciliation')).toHaveTextContent('adds up to the Public Accounts expenditures');
    expect(screen.getByTestId('ca-budget-not-comparable')).toHaveTextContent('New program');
    expect(screen.getByTestId('ca-budget-infobase')).toHaveAttribute('href', 'https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept/127/financial');
    expect(screen.getByTestId('ca-budget-dataset')).toHaveAttribute('href', SUMMARY.sources[0].url);
    fireEvent.change(screen.getByTestId('ca-budget-fy'), { target: { value: '2026-27' } });
    await waitFor(() => expect(screen.getByTestId('ca-budget-programs')).toHaveTextContent('2026–27 Departmental Plan'));
    expect(screen.queryByTestId('ca-budget-comparison')).toBeNull();
    expect(screen.getByTestId('ca-budget-objects')).toHaveTextContent('will be published in the Public Accounts of Canada after the fiscal year ends');
    expect(l.calls).toEqual([null, '2026-27']);
  });

  test('explicit messages where no reliable breakdown exists', async () => {
    const l = loader();
    const { unmount } = render(<CaBudgetDistribution org={{ ...ORG, orgId: 42 }} loadBudget={l.fn} />);
    await screen.findByTestId('ca-budget-objects-unavailable');
    expect(screen.getByTestId('ca-budget-comparison-unavailable')).toHaveTextContent('published no Departmental Plan figures');
    unmount();
    render(<CaBudgetDistribution org={{ ...ORG, orgId: 999, form: 'spec_op_agency' }} loadBudget={l.fn} />);
    expect(await screen.findByTestId('ca-budget-no-org')).toHaveTextContent('No budget figures are published for this organization for 2025–26');
    expect(screen.getByTestId('ca-budget-no-org')).toHaveTextContent('reported as part of their parent department');
  });

  test('before the first import: an unavailable notice with the official link', async () => {
    render(<CaBudgetDistribution org={ORG} loadBudget={async () => ({ status: 'unavailable', summary: null, fy: null, year: null })} />);
    expect(await screen.findByTestId('ca-budget-unavailable')).toHaveTextContent('not available in Civic Voice yet');
  });

  test('the profile keeps its sections; the budget tab loads only when chosen', async () => {
    const l = loader();
    const DATA = { years: { publicAccounts: '2025-26' }, licence: null };
    render(<CaOrganizationDetail org={ORG} data={DATA} ministry={null} opinion={<div data-testid="poll">poll</div>} budget={<CaBudgetDistribution org={ORG} loadBudget={l.fn} />} />);
    expect(screen.getByTestId('ca-org-mandate')).toBeInTheDocument();
    expect(screen.getByTestId('poll')).toBeInTheDocument();
    expect(l.calls).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'Budget Distribution' }));
    await screen.findByTestId('ca-budget-overview');
    expect(screen.queryByTestId('ca-org-mandate')).toBeNull();
    expect(l.calls).toEqual([null]);
    fireEvent.click(screen.getByRole('tab', { name: 'Profile' }));
    expect(screen.getByTestId('poll')).toBeInTheDocument();
  });
});
