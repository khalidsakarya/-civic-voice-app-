import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import {
  longFiscalYear, shortFyLabel, actualYears, governmentSpending, byPortfolio, topContractors, topGrantRecipients,
} from './canadianSpending';
import CaWhereMoneyGoes from '../components/CaWhereMoneyGoes';

const SO = [
  { key: 'personnel', label: 'Personnel', kind: 'expenditure' },
  { key: 'transfer_payments', label: 'Transfer payments', kind: 'expenditure' },
  { key: 'public_debt_charges', label: 'Public debt charges', kind: 'expenditure' },
  { key: 'internal_revenues', label: 'Internal revenues', kind: 'revenue' },
];
const cov = (pa) => ({ publicAccounts: pa, standardObjects: pa, programsActual: pa, programsPlanned: 1 });
const SUMMARY = {
  years: [
    { fy: '2026-27', id: 'ca-federal-budget-2026-27', planOnly: true, coverage: cov(0) },
    { fy: '2025-26', id: 'ca-federal-budget-2025-26', planOnly: false, coverage: cov(3) },
    { fy: '2024-25', id: 'ca-federal-budget-2024-25', planOnly: false, coverage: cov(1) },
  ],
  defaultYear: '2026-27', latestActualYear: '2025-26', planYear: '2026-27', standardObjects: SO, tolerance: 5,
  sources: [{ key: 'publicAccounts', name: 'Public Accounts of Canada (via GC InfoBase)', url: 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f' }],
  licence: { url: 'https://open.canada.ca/en/open-government-licence-canada' },
};
const Y2526 = {
  id: 'ca-federal-budget-2025-26', fy: '2025-26', basis: { publicAccounts: true },
  organizations: [
    { orgId: 124, authorities: 320, expenditures: 300, standardObjects: { transfer_payments: 200, public_debt_charges: 100 } },
    { orgId: 128, authorities: 160, expenditures: 150.5, standardObjects: { personnel: 50.5, transfer_payments: 110, internal_revenues: -10 } },
    { orgId: 50, authorities: null, expenditures: 20, standardObjects: null },
    { orgId: 60, authorities: null, expenditures: null, standardObjects: null, programs: [{ code: 'P1', name: 'Plan only', planned: 5 }] },
  ],
};
const Y2425 = { id: 'ca-federal-budget-2024-25', fy: '2024-25', basis: { publicAccounts: true }, organizations: [{ orgId: 124, authorities: 90, expenditures: 80, standardObjects: { transfer_payments: 80 } }] };
const PLAN = { id: 'ca-federal-budget-2026-27', fy: '2026-27', basis: { publicAccounts: false, programsPlanned: true }, organizations: [{ orgId: 124, programs: [] }] };
const ORGS = [
  { orgId: 124, name: 'Department of Finance Canada', ministry: 'Finance', openGovOrg: 'fin' },
  { orgId: 128, name: 'Employment and Social Development Canada', ministry: 'Jobs and Families', openGovOrg: 'esdc-edsc' },
  { orgId: 50, name: 'Example Crown Corporation', ministry: null },
];
const CONTRACTS = { years: [{ fy: '2025-2026', complete: true, disclosedValue: 34e9, suppliers: { distinct: 24582, top: [{ name: 'Irving Shipbuilding Inc', contracts: 0, value: 3058515928.24, share: 0.09 }, { name: 'IBM CANADA LTD.', contracts: 69, value: 1069791917.67 }] } }] };
const GRANTS = { years: [{ fy: '2025-2026', complete: true, agreements: 85528, value: 45004225521.36, recipients: { distinct: 46360, top: [{ name: 'Province of Quebec', agreements: 1, value: 955034221, location: 'QC' }] } }] };

describe('spending helpers', () => {
  test('fiscal-year labels and the years with actual figures', () => {
    expect(longFiscalYear('2025-26')).toBe('2025-2026');
    expect(longFiscalYear('1999-00')).toBe('1999-2000');
    expect(longFiscalYear('bad')).toBeNull();
    expect(shortFyLabel('2025-26')).toBe('2025–26');
    expect(actualYears(SUMMARY)).toEqual(['2025-26', '2024-25']);
  });

  test('government-wide spending: categories, revenues and organizations without a breakdown reconcile to the expenditures', () => {
    const s = governmentSpending(Y2526, SUMMARY);
    expect(s.organizations).toBe(3); // the plan-only entry has no Public Accounts figures
    expect(s.expenditures).toBe(470.5);
    expect(s.authorities).toBe(480);
    expect(s.categories.map((c) => [c.key, c.value])).toEqual([['transfer_payments', 310], ['public_debt_charges', 100], ['personnel', 50.5]]);
    expect(s.gross).toBe(460.5);
    expect(s.categories[0].share).toBeCloseTo(310 / 460.5, 10);
    expect(s.revenues).toEqual([{ key: 'internal_revenues', label: 'Internal revenues', value: -10 }]);
    expect(s.notBrokenDown).toEqual({ value: 20, organizations: [50] });
    expect(s.reconciliation).toMatchObject({ shown: 470.5, expenditures: 470.5, difference: 0, reconciles: true, mismatched: [] });
    expect(s.byOrganization.map((o) => o.orgId)).toEqual([124, 128, 50]);
    expect(s.byOrganization[0].share).toBeCloseTo(300 / 470.5, 10);
  });

  test('a breakdown that does not match its expenditures is reported; plan years give nothing', () => {
    const off = { ...Y2526, organizations: [{ orgId: 1, authorities: 10, expenditures: 1000, standardObjects: { personnel: 900 } }] };
    const s = governmentSpending(off, SUMMARY);
    expect(s.reconciliation.reconciles).toBe(false);
    expect(s.reconciliation.mismatched).toEqual([{ orgId: 1, difference: -100 }]);
    expect(governmentSpending(PLAN, SUMMARY)).toBeNull();
    expect(governmentSpending(null, SUMMARY)).toBeNull();
  });

  test('portfolios group organizations by their profile; contractors and recipients come from their own summaries only', () => {
    const s = governmentSpending(Y2526, SUMMARY);
    expect(byPortfolio(s.byOrganization, ORGS).map((g) => [g.name, g.value, g.organizations])).toEqual([['Finance', 300, 1], ['Jobs and Families', 150.5, 1], ['Other', 20, 1]]);
    expect(topContractors(CONTRACTS, '2025-2026')).toMatchObject({ fy: '2025-2026', disclosedValue: 34e9, distinct: 24582, top: [{ name: 'Irving Shipbuilding Inc', value: 3058515928.24 }, { name: 'IBM CANADA LTD.' }] });
    expect(topContractors(CONTRACTS, '2021-2022')).toBeNull();
    expect(topGrantRecipients(GRANTS, '2025-2026')).toMatchObject({ awards: 85528, awardValue: 45004225521.36, top: [{ name: 'Province of Quebec', location: 'QC' }] });
    expect(topGrantRecipients(null, '2025-2026')).toBeNull();
  });
});

describe('Where the Money Goes page', () => {
  const loader = () => {
    const calls = [];
    const fn = async (fy) => {
      calls.push(fy);
      const year = fy === '2025-26' ? Y2526 : fy === '2024-25' ? Y2425 : PLAN; // the summary's default is the plan year
      return { status: 'ready', summary: SUMMARY, fy: year.fy, year };
    };
    return { fn, calls };
  };

  test('shows actual expenditures, authorities apart, categories that reconcile, organizations and commitments', async () => {
    const l = loader();
    const opened = [];
    render(<CaWhereMoneyGoes loadBudget={l.fn} orgs={ORGS} contractsSummary={CONTRACTS} contractsStatus="ready" grantsSummary={GRANTS} grantsStatus="ready" onOpenOrg={(o) => opened.push(o.orgId)} />);
    expect(await screen.findByTestId('ca-money-expenditures')).toHaveTextContent('Actual expenditures, 2025–26$471');
    expect(l.calls).toEqual([null, '2025-26']); // moved from the plan year to the latest Public Accounts year
    expect(screen.getByTestId('ca-money-authorities')).toHaveTextContent('Authorities available, 2025–26$480');
    expect(screen.getByTestId('ca-money-authorities')).toHaveTextContent('never added to expenditures');
    expect(screen.getAllByTestId('ca-money-category').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Transfer payments'), expect.stringContaining('Public debt charges'), expect.stringContaining('Personnel'),
    ]);
    expect(screen.getByTestId('ca-money-not-broken-down')).toHaveTextContent('Example Crown Corporation');
    expect(screen.getByTestId('ca-money-reconciliation')).toHaveTextContent('add up to $470.50; the Public Accounts expenditures of the same 3 organizations total $470.50 (difference $0.00');
    fireEvent.click(within(screen.getByTestId('ca-money-orgs')).getByRole('button', { name: 'Department of Finance Canada' }));
    expect(opened).toEqual([124]);
    fireEvent.click(screen.getByRole('radio', { name: 'Ministerial portfolios' }));
    expect(screen.getAllByTestId('ca-money-portfolio')[0]).toHaveTextContent('Finance portfolio');
    expect(screen.getByTestId('ca-money-commitments-note')).toHaveTextContent('commitments, not payments');
    expect(screen.getAllByTestId('ca-money-contractor')[0]).toHaveTextContent(/Irving Shipbuilding Inc ↗\$3\.06 billion/);
    expect(within(screen.getAllByTestId('ca-money-contractor')[0]).getByRole('link')).toHaveAttribute('href', expect.stringContaining('search_text=Irving%20Shipbuilding%20Inc'));
    expect(screen.getAllByTestId('ca-money-grantee')[0]).toHaveTextContent('Province of Quebec');
    const coverage = screen.getByTestId('ca-money-coverage');
    ['Employment Insurance benefits', 'Canada Child Benefit', 'Crown corporations', 'Annual Financial Report'].forEach((t) => expect(coverage).toHaveTextContent(t));
    expect(screen.getByTestId('ca-money-attribution')).toHaveTextContent('Open Government Licence – Canada');
  });

  test('changing the year reloads; commitments of a year without disclosures say so', async () => {
    const l = loader();
    render(<CaWhereMoneyGoes loadBudget={l.fn} orgs={ORGS} contractsSummary={CONTRACTS} contractsStatus="ready" grantsSummary={GRANTS} grantsStatus="ready" />);
    await screen.findByTestId('ca-money-expenditures');
    expect(within(screen.getByTestId('ca-money-fy')).getAllByRole('option').map((o) => o.textContent)).toEqual(['2025–26', '2024–25']); // actual years only, not the plan year
    fireEvent.change(screen.getByTestId('ca-money-fy'), { target: { value: '2024-25' } });
    await waitFor(() => expect(screen.getByTestId('ca-money-expenditures')).toHaveTextContent('2024–25$80'));
    expect(screen.getByTestId('ca-money-contractors')).toHaveTextContent('Contract disclosures for 2024–25 are not available in Civic Voice.');
    expect(screen.getByTestId('ca-money-reconciliation')).toHaveTextContent('difference $0.00');
  });

  test('no budget data: a notice with the official source, nothing invented', async () => {
    render(<CaWhereMoneyGoes loadBudget={async () => ({ status: 'unavailable', summary: null, fy: null, year: null })} />);
    expect(await screen.findByTestId('ca-money-unavailable')).toHaveTextContent('Public Accounts of Canada');
  });
});
