/**
 * Prime Minister & Executive screen: every section shows official records with their source, and the navigation works.
 * Lobbying (PMO communication reports only, one per report, since the term began, with the documented-record caveat),
 * ethics declarations, mandate-letter priorities, GEDS senior staff, pm.gc.ca news, office and term, and Cabinet cards
 * that open the MP profile and come back. Firestore is mocked (no network); every query and write is recorded.
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import App from './App';

const mockState = { queries: [], writes: [] };
const mockMinister = (personId, name, role, precedence, title) => ({
  id: `ca-min-${personId}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons-ministry', personId, name, honorific: role === 'prime_minister' ? 'Right Hon.' : 'Hon.',
    role, inCabinet: true, title, province: 'Ontario', precedence, status: 'current',
    sourceUrl: `https://www.ourcommons.ca/members/en/${personId}`, data_source_retrieved_at: '2026-12-05T12:00:00.000Z',
  }),
});
const mockProfile = {
  term_information: { riding: 'Nepean', province: 'Ontario', political_party: 'Liberal Party of Canada', term_start: '2025-03-14', date_sworn_pm: '2025-03-14', date_party_leader: '2025-03-09', date_elected_mp: '2025-04-28', parliament_number: '45' },
  key_policy_areas: { mandate_priorities: ['Bringing down costs for Canadians and helping them to get ahead.', 'Spending less on government operations.'], sources: { mandate_letter: { date: '2025-05-21', url: 'https://www.pm.gc.ca/en/mandate-letters/2025/05/21/mandate-letter' } } },
  senior_advisors: { source_dataset: 'geds', source_file_last_modified: 'Sun, 25 Oct 2026 14:55:39 GMT', advisors: [{ name: 'Marc-André Blanchard', title: 'Chief of Staff', unit: 'Office of the Chief of Staff' }] },
  ethics_disclosures: { retrieved_at: '2026-12-06T12:00:00.000Z', declarations: [
    { id: 'A1', type: 'Gifts (Act)', law: 'Conflict of Interest Act', date_label: 'Disclosed', date: '2026-11-09', fields: [{ label: 'Nature', value: 'Three blankets' }, { label: 'Source', value: 'Treaties 6, 7 & 8' }], url: 'https://www.ethicscanada.ca/en/public-registry/Details?declarationId=A1' },
    { id: 'B2', type: 'Summary Statements (Act)', law: 'Conflict of Interest Act', date_label: 'Disclosed', date: '2025-07-01', fields: [{ label: 'Description', value: 'A blind trust', excerpt: true }], url: 'https://www.ethicscanada.ca/en/public-registry/Details?declarationId=B2' },
  ] },
  office_expenses: { retrieved_at: '2026-12-06T12:00:00.000Z', source_url: 'https://open.canada.ca/data/en/dataset/508edfe7-0cba-4d76-afe8-d19e42e9df8a', periods: [
    { fiscal_year: '2025/2026', organization: 'Privy Council Office', title: 'Prime Minister', start_date: '2025-04-01', end_date: '2026-03-31', breakdown: [{ label: 'Personnel', amount: 10470478 }], total: 11612536 },
    { fiscal_year: '2024/2025', organization: 'Privy Council Office', title: 'Prime Minister', start_date: '2025-03-14', end_date: '2025-03-31', breakdown: [{ label: 'Personnel', amount: 309677 }], total: 319109 },
  ] },
  contact_information: { website: 'https://www.pm.gc.ca/en', contact_form: 'https://www.pm.gc.ca/en/connect', phone: '(613) 992-4211', office_name: 'Office of the Prime Minister', mailing_address: { street: '80 Wellington Street', city: 'Ottawa', province: 'Ontario', postal: 'K1A 0A2' } },
  recent_activity: { retrieved_at: '2026-12-06T12:00:00.000Z', items: [{ id: 'n1', title: 'Prime Minister speaks with President of Indonesia', date: '2026-12-05', category: 'readout', description: 'Today, the Prime Minister spoke with Prabowo&nbsp;Subianto.', source_url: 'https://www.pm.gc.ca/en/news/readouts/2026/12/05/x' }] },
};
const mockLobby = [
  { comlog_id: '101', meeting_date: '2026-04-30', client_organization: 'Org A', dpoh_institution: "Prime Minister's Office (PMO)", dpoh_title: 'Prime Minister', lobbyist_type: 'consultant-lobbyist' },
  { comlog_id: '101', meeting_date: '2026-04-30', client_organization: 'Org A', dpoh_institution: "Prime Minister's Office (PMO)", dpoh_title: 'Prime Minister' },
  { comlog_id: '102', meeting_date: '2026-03-01', client_organization: 'Org A', dpoh_institution: "Prime Minister's Office (PMO)", dpoh_title: 'Prime Minister', lobbyist_type: 'in-house-lobbyist' },
  { comlog_id: '103', meeting_date: '2025-05-01', client_organization: 'Org B', dpoh_institution: "Prime Minister's Office (PMO)", dpoh_title: 'Prime Minister' },
  { comlog_id: '104', meeting_date: '2025-01-10', client_organization: 'Org Before Term', dpoh_institution: "Prime Minister's Office (PMO)", dpoh_title: 'Prime Minister' },
];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  const d = (id, data) => ({ id, data: () => data });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base, ...constraints) => ({ __col: base.__col, constraints }),
    where: (field, op, value) => ({ field, op, value }),
    limit: (n) => ({ limit: n }),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => {
      mockState.queries.push(q);
      if (q.__col === 'ministers') return snap([mockMinister(28286, 'Mark Carney', 'prime_minister', 1, 'Prime Minister of Canada'), mockMinister(1813, 'Dominic LeBlanc', 'minister', 2, 'President of the King’s Privy Council for Canada')]);
      if (q.__col === 'members') return snap([d('ca-mp-1813', { jurisdiction: 'CA', officialSource: 'ourcommons', personId: 1813, name: 'Dominic LeBlanc', riding: 'Beauséjour', province: 'New Brunswick', party: 'Liberal', status: 'sitting' })]);
      if (q.__col === 'leader_profile_data') return snap(Object.entries(mockProfile).map(([section, v]) => d(`ca-carney-${section}`, { member_name: 'Mark Carney', section, ...v })));
      if (q.__col === 'member_lobbying') return snap(mockLobby.map((r, i) => d(`l${i}`, { member_name: 'Mark Carney', ...r })));
      return snap([]);
    },
    getDoc: async (ref) => { mockState.queries.push(ref); return { exists: () => false, data: () => undefined }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', ref.__col, data]); },
  };
});

const clickText = async (text) => fireEvent.click((await screen.findAllByText(text))[0]);
const open = async (testId, heading) => { fireEvent.click(within(await screen.findByTestId(testId)).getByText(heading)); return screen.getByTestId(testId); };

test('PM & Executive: official sections with sources, documented-record lobbying, and Cabinet cards that open MP profiles', async () => {
  window.localStorage.clear();
  render(<App />);
  await clickText('Explore Government');
  await clickText('Explore Federal');
  await clickText('Prime Minister & Executive');
  await screen.findByText('Nepean, Ontario');

  const lobby = await open('ca-pm-lobbying', '🤝 Lobbying Communications');
  await waitFor(() => expect(within(lobby).getByText('Communication reports')).toBeInTheDocument());
  expect(within(lobby).getByText(/does not establish a personal relationship, an agreement, a conflict of interest or any wrongdoing/)).toBeInTheDocument();
  expect(within(lobby).getAllByText('3')[0]).toBeInTheDocument(); // one per report number, since 2025-03-14
  expect(within(lobby).queryByText('Org Before Term')).toBeNull();
  expect(within(lobby).getByText('2026-04-30 · Consultant lobbyist · Communication report no. 101')).toBeInTheDocument();
  expect(within(lobby).getByText(/^Reports dated 2025-05-01 to 2026-04-30\. Later reports are not included yet/)).toBeInTheDocument();
  const lobbyQueries = mockState.queries.filter((q) => q.__col === 'member_lobbying');
  expect(lobbyQueries).toHaveLength(1);
  expect(lobbyQueries[0].constraints).toEqual([
    { field: 'member_name', op: '==', value: 'Mark Carney' },
    { field: 'dpoh_institution', op: '==', value: "Prime Minister's Office (PMO)" },
  ]);

  const ethics = await open('ca-pm-ethics', '💰 Ethics & Financial Disclosures');
  expect(within(ethics).getByText('Treaties 6, 7 & 8')).toBeInTheDocument();
  expect(within(ethics).getByRole('link', { name: 'Read the full declaration ↗' })).toHaveAttribute('href', 'https://www.ethicscanada.ca/en/public-registry/Details?declarationId=B2');
  expect(within(ethics).getByText('Gifts (Act):')).toBeInTheDocument();

  const prio = await open('ca-pm-priorities', '⚖️ Key Government Priorities');
  expect(within(prio).getByText('Bringing down costs for Canadians and helping them to get ahead.')).toBeInTheDocument();
  expect(within(prio).getByRole('link', { name: 'Mandate Letter (2025-05-21) ↗' })).toHaveAttribute('href', 'https://www.pm.gc.ca/en/mandate-letters/2025/05/21/mandate-letter');

  const staff = await open('ca-pm-advisors', '🌟 Senior Advisors');
  expect(within(staff).getByText('Marc-André Blanchard')).toBeInTheDocument();
  expect(within(staff).getByText(/directory as of 2026-10-25/)).toBeInTheDocument();

  const act = await open('ca-pm-activity', '📊 Recent Activity');
  expect(within(act).getByText('Today, the Prime Minister spoke with Prabowo Subianto.')).toBeInTheDocument();
  expect(within(act).getByText(/Latest: 2026-12-05/)).toBeInTheDocument();

  const exp = await open('ca-pm-expenses', '🧾 Office Expenses');
  expect(within(exp).getByText('CA$11,612,536')).toBeInTheDocument();
  expect(within(exp).getByText(/2024\/2025 · Prime Minister \(2025-03-14 – 2025-03-31\)/)).toBeInTheDocument();

  const contact = screen.getByTestId('ca-pm-contact');
  expect(within(contact).getByText('Office of the Prime Minister, 80 Wellington Street, Ottawa Ontario K1A 0A2')).toBeInTheDocument();
  expect(within(contact).queryByText('(613) 992-4211')).toBeNull();
  for (const gone of [/Controversies/, /Promise Tracker/, /Corporate Affiliations/]) expect(screen.queryByText(gone)).toBeNull();

  const office = await open('ca-pm-office', '🗓️ Office & Term');
  expect(within(office).getByText('Leader of the Liberal Party since')).toBeInTheDocument();
  expect(within(office).getByText('45th Parliament')).toBeInTheDocument();

  // No full activity scan, no Canada Gazette read, no ministers' department_heads read, no writes.
  expect(mockState.queries.some((q) => q.__col === 'member_recent_activity')).toBe(false);
  expect(mockState.queries.some((q) => q.__col === 'executive_actions')).toBe(false);
  for (const col of ['member_attendance', 'member_bios', 'member_corporate', 'member_disclosures']) expect(mockState.queries.some((q) => q.__col === col)).toBe(false);
  expect(mockState.writes.filter(([, col]) => col !== 'user_events')).toEqual([]);

  // Cabinet card → MP profile → back to the Prime Minister screen.
  fireEvent.click(screen.getByText('🏛️ Cabinet Members'));
  const list = await screen.findByTestId('ca-cabinet-official');
  fireEvent.click(await within(list).findByRole('button', { name: 'Open the MP profile of Dominic LeBlanc' }));
  await screen.findByText('← Back to Prime Minister');
  fireEvent.click(screen.getByText('← Back to Prime Minister'));
  expect(await screen.findByTestId('ca-pm-lobbying')).toBeInTheDocument();
}, 90000); // full app render
