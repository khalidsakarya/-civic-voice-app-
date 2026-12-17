/**
 * Provincial Bills / New Laws / News tabs (Stage A). Fixtures mirror stored subnational_bills records:
 * Nova Scotia (no introduced_date), Northwest Territories (no dates at all), Newfoundland and Labrador (malformed link),
 * Ontario (no records).
 */
import { render, screen, within, fireEvent } from '@testing-library/react';
import CaProvinceLegislativePanel from './components/CaProvinceLegislativePanel';
import {
  CA_PROVINCE_OFFICIAL, sortBills, billActivity, officialBillUrl, snapshotFreshness, validDay, billStatusLabel,
} from './utils/caProvinceLegislative';

const NOW = new Date('2026-12-15T12:00:00Z');
const SNAP = '2026-06-01T22:06:44.371Z';

const NS = [
  { bill_number: 'Bill 0', title: 'Oaths of Office, An Act Respecting', status: 'in_progress', introduced_date: '', last_action_date: '2025-02-14', source_url: 'https://nslegislature.ca/legislative-business/bills-statutes/bills/assembly-65-session-1/bill-0', last_updated: SNAP },
  { bill_number: 'Bill 1', title: 'Government Organization and Administration, An Act Respecting', status: 'royal_assent', introduced_date: '', last_action_date: '2025-03-26', source_url: 'https://nslegislature.ca/legislative-business/bills-statutes/bills/assembly-65-session-1/bill-1', last_updated: SNAP },
];
const NT = [
  { bill_number: '100 - 19(2)', title: 'Appropriation Act (Infrastructure Expenditures) 2024-2025', status: 'royal_assent', introduced_date: '', last_action_date: '', source_url: 'https://www.ntlegislativeassembly.ca/documents-proceedings/bills/appropriation-act', last_updated: SNAP },
  { bill_number: '101 - 19(2)', title: 'Supplementary Appropriation Act (Operations Expenditures and Borrowing Authorization), No. 3', status: 'royal_assent', introduced_date: '', last_action_date: '', source_url: 'https://www.ntlegislativeassembly.ca/documents-proceedings/bills/supplementary', last_updated: SNAP },
];
const NL = [
  { bill_number: 'Bill 19', title: 'Pharmaceutical Services Act (Amdt.)', status: 'in_progress', introduced_date: '2026-05-27', last_action_date: '2026-05-27', source_url: 'https://www.assembly.nl.cabill2619.htm', sponsor: '', last_updated: '2026-06-01T22:06:48.007Z' },
];

const setupPanel = (jId, name, records) => {
  const loadRecords = jest.fn(async () => records);
  render(<CaProvinceLegislativePanel jurisdictionId={jId} jurisdictionName={name} loadRecords={loadRecords} now={NOW} />);
  return loadRecords;
};

test('Nova Scotia: records without introduced_date are shown, newest activity first, with official links', async () => {
  setupPanel('CA-NS', 'Nova Scotia', NS);
  fireEvent.click(screen.getByRole('button', { name: /Recent Bills/ }));
  const cards = await screen.findAllByTestId('ca-province-bill');
  expect(cards).toHaveLength(2);
  expect(cards[0]).toHaveTextContent('Bill 1');
  expect(within(cards[0]).getByTestId('ca-province-bill-date')).toHaveTextContent('Last activity: March 26, 2025');
  expect(within(cards[0]).getByRole('link')).toHaveAttribute('href', NS[1].source_url);
  expect(screen.getByTestId('ca-province-legislative-freshness')).toHaveTextContent('Snapshot collected on June 1, 2026. It has not been updated since and may not reflect the current session.');
});

test('Nova Scotia after the managed import: _source is never listed; the check date, attribution and terms are shown', async () => {
  const source = { kind: 'ca_provincial_bills_source', jurisdiction: 'CA-NS', checked_at: '2026-12-14T23:20:00.000Z', bill_count: 309 };
  const loadSource = jest.fn(async () => source);
  render(<CaProvinceLegislativePanel jurisdictionId="CA-NS" jurisdictionName="Nova Scotia" loadRecords={async () => [...NS, source]} loadSource={loadSource} now={NOW} />);
  fireEvent.click(screen.getByRole('button', { name: /Recent Bills/ }));
  expect(await screen.findAllByTestId('ca-province-bill')).toHaveLength(2);
  const note = screen.getByTestId('ca-province-legislative-freshness');
  expect(note).toHaveTextContent('Checked December 14, 2026 against the Nova Scotia Legislature.');
  expect(note).toHaveTextContent('Reproduced for non-commercial use; not an official version.');
  expect(within(note).getByRole('link', { name: /Copyright terms/ })).toHaveAttribute('href', 'https://nslegislature.ca/legal/copyright');
  fireEvent.click(screen.getByRole('button', { name: /New Laws/ }));
  await screen.findAllByTestId('ca-province-bill');
  expect(loadSource).toHaveBeenCalledTimes(1);
});

test('Northwest Territories: undated records are shown by bill number and say no date is recorded', async () => {
  setupPanel('CA-NT', 'Northwest Territories', NT);
  fireEvent.click(screen.getByRole('button', { name: /New Laws/ }));
  const cards = await screen.findAllByTestId('ca-province-bill');
  expect(cards.map((c) => within(c).getByText(/19\(2\)/).textContent)).toEqual(['101 - 19(2)', '100 - 19(2)']);
  expect(within(cards[0]).getByTestId('ca-province-bill-date')).toHaveTextContent('No date in this record');
  expect(within(cards[0]).getByText('Royal Assent')).toBeInTheDocument();
});

test('Newfoundland and Labrador: a malformed bill link is not used; the legislature bills page is offered', async () => {
  setupPanel('CA-NL', 'Newfoundland and Labrador', NL);
  fireEvent.click(screen.getByRole('button', { name: /Recent Bills/ }));
  const card = await screen.findByTestId('ca-province-bill');
  const source = within(card).getByTestId('ca-province-bill-source');
  expect(source).toHaveTextContent('No valid link for this bill in our records');
  expect(within(source).getByRole('link')).toHaveAttribute('href', 'https://www.assembly.nl.ca/HouseBusiness/Bills/');
  expect(screen.queryByText(/Sponsor/)).toBeNull();
});

test('Ontario: no records → a clear explanation and the official bills link', async () => {
  setupPanel('CA-ON', 'Ontario', []);
  fireEvent.click(screen.getByRole('button', { name: /Recent Bills/ }));
  const note = await screen.findByTestId('ca-province-legislative-unavailable');
  expect(note).toHaveTextContent('No bill records for Ontario are available in Civic Voice yet.');
  expect(within(note).getByRole('link')).toHaveAttribute('href', 'https://www.ola.org/en/legislative-business/bills/current');
});

test('News: nothing is read; an explanation and the official news link are shown', async () => {
  const loader = setupPanel('CA-BC', 'British Columbia', NS);
  fireEvent.click(screen.getByRole('button', { name: /News & Announcements/ }));
  const note = screen.getByTestId('ca-province-legislative-unavailable');
  expect(note).toHaveTextContent('Official news for British Columbia isn’t available in Civic Voice yet.');
  expect(within(note).getByRole('link')).toHaveAttribute('href', 'https://news.gov.bc.ca/');
  expect(loader).not.toHaveBeenCalled();
});

test('no Support / Concerned / Oppose controls and no Impact Score anywhere in the panel', async () => {
  setupPanel('CA-NS', 'Nova Scotia', NS);
  for (const [tab, title] of [[/Recent Bills/, 'Recent Bills'], [/New Laws/, 'New Laws'], [/News & Announcements/, 'News & Announcements']]) {
    fireEvent.click(screen.getByRole('button', { name: tab }));
    // eslint-disable-next-line no-await-in-loop
    await screen.findByRole('heading', { name: title });
    expect(screen.queryByRole('button', { name: /Support|Concerned|Oppose/ })).toBeNull();
    expect(screen.queryByText(/Impact Score/i)).toBeNull();
  }
});

test('a load failure shows the explanation, not an error', async () => {
  render(<CaProvinceLegislativePanel jurisdictionId="CA-AB" jurisdictionName="Alberta" loadRecords={async () => { throw new Error('offline'); }} now={NOW} />);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: /Recent Bills/ }));
  expect(await screen.findByTestId('ca-province-legislative-unavailable')).toHaveTextContent('No bill records for Alberta');
  warn.mockRestore();
});

test('helpers: dates, ordering, links and freshness', () => {
  expect(validDay('2026-02-30')).toBeNull();
  expect(validDay('2026-05-13')).toBe('2026-05-13');
  expect(billActivity({ introduced_date: '2026-05-13', last_action_date: '' })).toEqual({ date: '2026-05-13', kind: 'introduced' });
  expect(billActivity({ introduced_date: '2026-05-13', last_action_date: '2026-05-20' })).toEqual({ date: '2026-05-20', kind: 'last_activity' });
  const sorted = sortBills([{ bill_number: 'Bill 2' }, { bill_number: 'Bill 9', last_action_date: '2026-01-01' }, { bill_number: 'Bill 10' }, { bill_number: 'Bill 3', introduced_date: '2026-03-01' }]);
  expect(sorted.map((b) => b.bill_number)).toEqual(['Bill 3', 'Bill 9', 'Bill 10', 'Bill 2']);
  expect(officialBillUrl('CA-AB', 'https://www.assembly.ab.ca/assembly-business/bills/bill?billinfoid=12133')).toBe('https://www.assembly.ab.ca/assembly-business/bills/bill?billinfoid=12133');
  expect(officialBillUrl('CA-AB', 'http://www.assembly.ab.ca/x')).toBeNull();
  expect(officialBillUrl('CA-AB', 'https://assembly.ab.ca.evil.example/x')).toBeNull();
  expect(officialBillUrl('CA-NU', 'https://www.assembly.nu.ca/sites/default/files/2026-05/Bill_4.pdf')).toMatch(/^https:\/\/www\.assembly\.nu\.ca\//);
  expect(snapshotFreshness([{ last_updated: '2026-12-10T00:00:00Z' }], NOW)).toEqual({ collectedAt: '2026-12-10T00:00:00.000Z', stale: false });
  expect(snapshotFreshness([{ last_updated: SNAP }], NOW).stale).toBe(true);
  expect(snapshotFreshness([{}], NOW)).toEqual({ collectedAt: null, stale: true });
  expect(billStatusLabel('')).toBeNull();
  expect(billStatusLabel('royal_assent')).toBe('Royal Assent');
  expect(billStatusLabel('not_passed')).toBe('Did not pass (session ended)');
  expect(billStatusLabel('committee_review')).toBe('In committee');
  expect(Object.keys(CA_PROVINCE_OFFICIAL)).toHaveLength(13);
  for (const o of Object.values(CA_PROVINCE_OFFICIAL)) {
    expect(o.bills).toMatch(/^https:\/\//);
    expect(o.news).toMatch(/^https:\/\//);
  }
});
