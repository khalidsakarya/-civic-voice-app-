/**
 * Contact Information for Canadian provinces and territories: reads the stored contact_info shape
 * (subnational_leader_transparency), falls back to legacy contact_offices, and shows only fields that are present.
 * Fixtures mirror the stored records for Ontario, British Columbia and Nunavut.
 */
import { render, screen, within } from '@testing-library/react';
import CaProvinceContactInfo from './components/CaProvinceContactInfo';
import { caProvinceContactOffices, telHref } from './utils/caProvinceContacts';

const ON = {
  fetched_at: '2026-05-23T18:02:12.062Z',
  source_url: 'https://www.ola.org/en/members/all/doug-ford',
  premier_office: { phone: '416-325-1941', tty: '1-800-387-5559', source: 'https://www.ontario.ca/page/premier', mailing: "Premier of Ontario, Legislative Building, Queen's Park, Toronto ON M7A 1A1", email: 'premier@ontario.ca' },
  offices: [
    { type: 'constituency', note: 'No general MPP email — constituency email only', address: 'Unit 110, 964 Albion Rd., Etobicoke, ON M9V 1A7', email: 'doug.fordco@pc.ola.org', fax: '416-745-4601', phone: '416-745-2859' },
    { fax: '416-325-9895', phone: '416-325-7635', address: "Room 281, Main Legislative Building, Queen's Park, Toronto, ON M7A 1A5", type: 'legislative' },
    { address: "Room 223, Main Legislative Building, Queen's Park, 111 Wellesley St., Toronto, ON M7A 1A4", type: 'ministry', name: 'Ministry of Intergovernmental Affairs', phone: '416-325-1941' },
  ],
};
const BC = {
  fetched_at: '2026-05-23T20:39:12.079Z',
  source_url: 'https://www2.gov.bc.ca/gov/content/governments/organizational-structure/office-of-the-premier',
  premier_office: { phone: '250-387-1715', source: 'https://www2.gov.bc.ca/gov/content/governments/organizational-structure/office-of-the-premier', mailing: 'Office of the Premier, PO Box 9041 Stn Prov Govt, Victoria BC V8W 9E1', email: 'premier@gov.bc.ca' },
  offices: [{ phone: '250-387-1715', type: 'premier', address: 'PO Box 9041 Stn Prov Govt, Victoria BC V8W 9E1' }],
};
const NU = {
  fetched_at: '2026-05-23T20:39:12.079Z',
  source_url: 'https://www.premier.gov.nu.ca/en/home',
  premier_office: { phone: '867-975-5000', source: 'https://www.premier.gov.nu.ca/en/home', mailing: 'Office of the Premier, PO Box 2410, Iqaluit NU X0A 0H0', email: 'premier@gov.nu.ca' },
  offices: [{ type: 'premier', phone: '867-975-5000', address: 'PO Box 2410, Iqaluit NU X0A 0H0' }],
};

test('Ontario: the Office of the Premier and every stored office, with all stored fields', () => {
  render(<CaProvinceContactInfo contactInfo={ON} />);
  const cards = screen.getAllByTestId('ca-province-contact-office');
  expect(cards.map((c) => within(c).getByText(/office|Ministry/i, { selector: 'p.uppercase' }).textContent))
    .toEqual(['Office of the Premier', 'Constituency office', 'Legislative office', 'Ministry of Intergovernmental Affairs']);
  const premier = within(cards[0]);
  expect(premier.getByText("Premier of Ontario, Legislative Building, Queen's Park, Toronto ON M7A 1A1")).toBeInTheDocument();
  expect(premier.getByRole('link', { name: '416-325-1941' })).toHaveAttribute('href', 'tel:4163251941');
  expect(premier.getByText('1-800-387-5559')).toBeInTheDocument();
  expect(premier.getByRole('link', { name: 'premier@ontario.ca' })).toHaveAttribute('href', 'mailto:premier@ontario.ca');
  const constituency = within(cards[1]);
  expect(constituency.getByText('416-745-4601')).toBeInTheDocument();
  expect(constituency.getByText('No general MPP email — constituency email only')).toBeInTheDocument();
  expect(screen.getByTestId('ca-province-contacts-source')).toHaveTextContent('From the official website, as of May 23, 2026.');
  expect(within(screen.getByTestId('ca-province-contacts-source')).getByRole('link')).toHaveAttribute('href', 'https://www.ola.org/en/members/all/doug-ford');
  expect(screen.queryByText('LIVE')).toBeNull();
});

test('British Columbia and Nunavut: a premier office repeating the Office of the Premier is shown once', () => {
  for (const ci of [BC, NU]) {
    const { unmount } = render(<CaProvinceContactInfo contactInfo={ci} />);
    const cards = screen.getAllByTestId('ca-province-contact-office');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent(ci.premier_office.mailing);
    expect(cards[0]).toHaveTextContent(ci.premier_office.email);
    unmount();
  }
});

test('missing fields are left out; nothing is invented', () => {
  const r = caProvinceContactOffices({ contactInfo: { premier_office: { phone: '867-975-5000' }, offices: [{ type: 'legislative' }, { type: 'constituency', email: 'not-an-email', address: '<b>x</b>' }] } });
  expect(r.offices).toEqual([{ label: 'Office of the Premier', address: null, phone: '867-975-5000', tty: null, fax: null, email: null, note: null }]);
  expect(r.sourceUrl).toBeNull();
  expect(r.checkedAt).toBeNull();
  render(<CaProvinceContactInfo contactInfo={{ premier_office: { phone: '867-975-5000' } }} />);
  expect(screen.queryByTestId('ca-province-contacts-source')).toBeNull();
  expect(screen.queryByText('✉️')).toBeNull();
});

test('legacy contact_offices still display when contact_info is absent', () => {
  render(<CaProvinceContactInfo contactInfo={null} contactOffices={[{ type: 'legislative', address: 'Legislative Building', phone: '204-945-3714' }]} />);
  expect(screen.getByTestId('ca-province-contact-office')).toHaveTextContent('Legislative office');
  expect(screen.getByTestId('ca-province-contact-office')).toHaveTextContent('204-945-3714');
});

test('no stored contact details: the section is not shown', () => {
  const { container } = render(<CaProvinceContactInfo contactInfo={{ offices: [], premier_office: {} }} contactOffices={[]} />);
  expect(container).toBeEmptyDOMElement();
  expect(caProvinceContactOffices({})).toBeNull();
  expect(caProvinceContactOffices({ contactInfo: { source_url: 'http://example.com/not-https', premier_office: { phone: '416-325-1941' } } }).sourceUrl).toBeNull();
  expect(telHref('416-325-1941')).toBe('tel:4163251941');
  expect(telHref('n/a')).toBeNull();
});
