import { fireEvent, render, screen, within } from '@testing-library/react';
import CanadianBillBrowser from './CanadianBillBrowser';

const CATS = ['in_progress', 'royal_assent', 'outside_order_of_precedence', 'ended'];
const bills = Array.from({ length: 205 }, (_, i) => {
  const n = `C-${i + 1}`;
  return { id: `legisinfo-45-1-c-${i + 1}`, billNumber: n, shortTitle: `Bill title ${i + 1}`, longTitle: `Long ${i + 1}`, statusCategory: CATS[i % 4], url: `https://www.parl.ca/legisinfo/en/bill/45-1/c-${i + 1}` };
});
// The caller's own card, as in the app: number, title, official link.
const renderBill = (b) => (
  <article data-testid="bill-card">
    <span>{b.billNumber}</span> <h3>{b.shortTitle}</h3> <a href={b.url}>Official record on LEGISinfo ↗</a>
  </article>
);
const setup = (list = bills) => render(<CanadianBillBrowser bills={list} renderBill={renderBill} />);
const cards = () => screen.queryAllByTestId('bill-card');
const numbers = () => cards().map((c) => within(c).getByText(/^C-\d+$/).textContent);

test('shows the first 20 bills in the given order, with their official links, and the range', () => {
  setup();
  expect(cards()).toHaveLength(20);
  expect(numbers()).toEqual(bills.slice(0, 20).map((b) => b.billNumber));
  expect(screen.getAllByRole('link', { name: /Official record on LEGISinfo/ }).every((a) => a.href.startsWith('https://www.parl.ca/legisinfo/en/bill/45-1/'))).toBe(true);
  expect(screen.getByTestId('ca-bill-range')).toHaveTextContent('Showing 1–20 of 205 bills');
  expect(screen.getByTestId('ca-bill-page')).toHaveTextContent('Page 1 of 11');
});

test('Next and Previous move through pages; the buttons disable at the ends', () => {
  setup();
  expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  expect(numbers()[0]).toBe('C-21');
  expect(screen.getByTestId('ca-bill-page')).toHaveTextContent('Page 2 of 11');
  for (let i = 0; i < 9; i += 1) fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  expect(cards()).toHaveLength(5);
  expect(screen.getByTestId('ca-bill-range')).toHaveTextContent('Showing 201–205 of 205 bills');
  expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Previous/ }));
  expect(numbers()[0]).toBe('C-181');
});

test('searching by bill number finds exactly that bill and returns to page 1', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  fireEvent.change(screen.getByLabelText('Find a bill'), { target: { value: 'c-5' } });
  expect(numbers()).toEqual(['C-5']);
  expect(screen.getByTestId('ca-bill-range')).toHaveTextContent('Showing 1–1 of 1 bills');
  expect(screen.queryByRole('navigation', { name: 'Bills pages' })).toBeNull();
});

test('searching by title works', () => {
  setup();
  fireEvent.change(screen.getByLabelText('Find a bill'), { target: { value: 'bill title 150' } });
  expect(numbers()).toEqual(['C-150']);
});

test('each status filter shows only that category, with counts, and combines with search', () => {
  setup();
  for (const [label, cat] of [['In progress', 'in_progress'], ['Royal assent', 'royal_assent'], ['Outside order of precedence', 'outside_order_of_precedence'], ['Ended', 'ended']]) {
    const chip = screen.getByRole('button', { name: new RegExp(`^${label} \\(`) });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    const expected = bills.filter((b) => b.statusCategory === cat);
    expect(screen.getByTestId('ca-bill-range')).toHaveTextContent(`of ${expected.length} bills`);
    expect(numbers()).toEqual(expected.slice(0, 20).map((b) => b.billNumber));
  }
  fireEvent.click(screen.getByRole('button', { name: /^Royal assent \(/ }));
  fireEvent.change(screen.getByLabelText('Find a bill'), { target: { value: 'c-2' } });
  expect(numbers()).toEqual(['C-2']);
  fireEvent.click(screen.getByRole('button', { name: /^In progress \(/ }));
  expect(screen.getByText('No bills match your search')).toBeInTheDocument();
});

test('changing a filter on a later page returns to page 1', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Ended \(/ }));
  expect(screen.getByTestId('ca-bill-page')).toHaveTextContent('Page 1 of 3');
});

test('"Clear search and filters" restores the full list', () => {
  setup();
  fireEvent.change(screen.getByLabelText('Find a bill'), { target: { value: 'zzzz' } });
  expect(cards()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
  expect(cards()).toHaveLength(20);
  expect(screen.getByLabelText('Find a bill')).toHaveValue('');
});

test('no pagination is shown for a short list', () => {
  setup(bills.slice(0, 7));
  expect(cards()).toHaveLength(7);
  expect(screen.queryByRole('navigation', { name: 'Bills pages' })).toBeNull();
});
