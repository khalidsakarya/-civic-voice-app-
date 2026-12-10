import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { functionsForFy, functionsYears, isManagedFunctionsDoc, CA_FUNCTIONS_MANAGED_BY } from './canadianFunctions';
import CaSpendingByPurpose from '../components/CaSpendingByPurpose';

const fn = (code, name, value, subs) => ({ code, name, value, subfunctions: subs.map(([c, n, v]) => ({ code: c, name: n, value: v })) });
const DOC = {
  id: 'ca-federal-spending-by-function', kind: 'federal_spending_by_function', jurisdiction: 'CA-FED-FUNCTIONS', officialSource: 'statcan',
  table: { id: '10-10-0024-01', url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1010002401', released: '2026-11-26' },
  licence: { url: 'https://www.statcan.gc.ca/en/terms-conditions/open-licence' },
  latestReferenceYear: 2025,
  years: [
    { referenceYear: 2025, fy: '2025-26', status: 'preliminary', functions: [
      fn('701', 'General public services', 137982, [['7017', 'Public debt transactions', 60000], ['7011', 'Executive and legislative organs', 77982]]),
      fn('710', 'Social protection', 195907, [['7102', 'Old age', 90000], ['7104', 'Family and children', 105907]]),
      fn('702', 'Defence', 31654, [['7021', 'Military defence', 31654]]),
    ] },
    { referenceYear: 2024, fy: '2024-25', status: 'revised', functions: [fn('702', 'Defence', 26467, [['7021', 'Military defence', 26467]])] },
  ],
  notes: [{ id: 1, text: 'End of fiscal year closest to December 31st.' }, { id: 3, text: 'Not consolidated.' }],
  data_refresh: { managed_by: CA_FUNCTIONS_MANAGED_BY },
};

describe('spending by purpose helpers', () => {
  test('only the managed document is used; a fiscal year maps to its reference year, in dollars, largest first', () => {
    expect(isManagedFunctionsDoc(DOC)).toBe(true);
    expect(isManagedFunctionsDoc({ ...DOC, data_refresh: { managed_by: 'someone else' } })).toBe(false);
    expect(functionsYears(DOC)).toEqual(['2025-26', '2024-25']);
    const d = functionsForFy(DOC, '2025-26');
    expect(d).toMatchObject({ referenceYear: 2025, fy: '2025-26', status: 'preliminary', sumOfFunctions: 365543e6 });
    expect(d.functions.map((f) => [f.name, f.value])).toEqual([['Social protection', 195907e6], ['General public services', 137982e6], ['Defence', 31654e6]]);
    expect(d.functions[0].share).toBeCloseTo(195907 / 365543, 10);
    expect(d.functions[0].subfunctions[0]).toEqual({ code: '7104', name: 'Family and children', value: 105907e6 });
    expect(functionsForFy(DOC, '2019-20')).toBeNull();
    expect(functionsForFy(null, '2025-26')).toBeNull();
  });
});

describe('Spending by Purpose panel', () => {
  test('shows both year labels, the separate-basis notice, the published purposes and the attribution', () => {
    render(<CaSpendingByPurpose doc={DOC} status="ready" fy="2025-26" />);
    expect(screen.getByTestId('ca-money-purpose-year')).toHaveTextContent('Reference year 2025, which is the federal fiscal year 2025–26preliminary');
    expect(screen.getByTestId('ca-money-purpose-basis')).toHaveTextContent('never added together or compared');
    const rows = screen.getAllByTestId('ca-money-purpose-row');
    expect(rows[0]).toHaveTextContent(/Social protection.*\$195\.91 billion.*53\.6%/);
    expect(within(rows[0]).getByText('Family and children')).toBeInTheDocument();
    expect(screen.getByTestId('ca-money-purpose-sum')).toHaveTextContent('publishes no total');
    expect(screen.getByTestId('ca-money-purpose-notes')).toHaveTextContent('End of fiscal year closest to December 31st.');
    expect(screen.getByTestId('ca-money-purpose-source')).toHaveTextContent('Table 10-10-0024-01');
    expect(screen.getByTestId('ca-money-purpose-source')).toHaveTextContent('does not constitute an endorsement by Statistics Canada');
  });

  test('a year without Statistics Canada figures, or no document, says so and links the table', () => {
    const { unmount } = render(<CaSpendingByPurpose doc={DOC} status="ready" fy="2021-22" />);
    expect(screen.getByTestId('ca-money-purpose-unavailable')).toHaveTextContent('fiscal year 2021–22 are not available in Civic Voice (available: 2025–26, 2024–25)');
    unmount();
    render(<CaSpendingByPurpose doc={null} status="unavailable" fy="2025-26" />);
    expect(screen.getByTestId('ca-money-purpose-unavailable')).toHaveTextContent('not available in Civic Voice right now');
    expect(within(screen.getByTestId('ca-money-purpose-unavailable')).getByRole('link')).toHaveAttribute('href', expect.stringContaining('pid=1010002401'));
  });
});
