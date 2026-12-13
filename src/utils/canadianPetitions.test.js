import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import CaPetitions from '../components/CaPetitions';
import {
  CA_PET_DOC_ID, CA_PET_MANAGED_BY, CA_PET_CACHE_KEY, isManagedPetitionsDoc, formatHocTime, daysLeft, ottawaNow, petitionList,
  filterPetitions, categoryOptions, sponsorOptions, caucusOptions, provinceBreakdown, hubCardMeta, petitionSearchItems,
  peekPetitionsDoc, petitionUrl, safeHocLink,
} from './canadianPetitions';

// Values from the House of Commons petitions website on December 11, 2026, as stored by
// engine/canada-petitions-update.cjs: metadata only.
const petDoc = (over = {}) => ({
  id: CA_PET_DOC_ID, kind: 'hoc_petitions', jurisdiction: 'CA-HOC', officialSource: 'ourcommons-petitions', parser_version: 1,
  chamber: 'House of Commons of Canada', scope: 'e-petitions open for signature',
  petitions: [
    { number: 'e-8067', category: 'Environment', keywords: ['Climate change and global warming', 'Information dissemination', 'Risk management'], opened: '2026-12-10 13:12', closes: '2027-04-09 13:12', signatures: 45, by_province: { AB: 2, BC: 10, MB: 3, NB: 2, ON: 22, QC: 5, SK: 1 }, sponsor: '2897' },
    { number: 'e-8013', category: 'Health', keywords: ['Daraxonrasib', 'Drug review process', 'Pancreatic cancer'], opened: '2026-11-27 11:56', closes: '2027-02-25 11:56', signatures: 2768, by_province: { AB: 214, BC: 153, ON: 2048, QC: 97 }, sponsor: '110649' },
    { number: 'e-7834', category: 'Justice', keywords: ['Discrimination', 'Legal capacity', 'Ombudsman', 'Young people'], opened: '2026-12-01 13:52', closes: '2027-03-31 13:52', signatures: 1197, by_province: { ON: 25, QC: 1139 }, sponsor: '122756' },
    { number: 'e-7513', category: 'Holidays and observances', keywords: ['A Million Acts of Love Month', 'Community spirit', 'Volunteering and volunteers'], opened: '2026-08-19 13:59', closes: '2026-12-17 13:59', signatures: 2394, by_province: { BC: 1447, ON: 474 }, sponsor: '2897' },
  ],
  people: {
    2897: { name: 'Elizabeth May', riding: 'Saanich—Gulf Islands', caucus: 'Green Party Caucus', province: 'British Columbia' },
    110649: { name: 'Adam Chambers', riding: 'Simcoe North', caucus: 'Conservative Caucus', province: 'Ontario' },
    122756: { name: 'Madeleine Chenette', riding: 'Thérèse-De Blainville', caucus: 'Liberal Caucus', province: 'Quebec' },
  },
  coverage: { open: 4, signatures: 6404, sponsors: 3, categories: 4, certification_threshold: 500 },
  data_source_retrieved_at: '2026-12-12T04:33:33.429Z',
  data_refresh: { managed_by: CA_PET_MANAGED_BY },
  ...over,
});
const NOW = new Date('2026-12-12T15:00:00Z'); // 10:00 in Ottawa

describe('canadianPetitions helpers', () => {
  test('only the managed document is accepted', () => {
    expect(isManagedPetitionsDoc(petDoc())).toBe(true);
    expect(isManagedPetitionsDoc(petDoc({ data_refresh: { managed_by: 'someone else' } }))).toBe(false);
    expect(isManagedPetitionsDoc(petDoc({ officialSource: 'other' }))).toBe(false);
    expect(isManagedPetitionsDoc(petDoc({ petitions: [{ number: 'x', closes: '2027-01-01 10:00', signatures: 1 }] }))).toBe(false);
    expect(isManagedPetitionsDoc(null)).toBe(false);
  });

  test('times: Ottawa wall clock, days left, closed once the closing time has passed', () => {
    expect(ottawaNow(NOW)).toBe('2026-12-12 10:00');
    expect(formatHocTime('2027-04-09 13:12')).toBe('April 9, 2027');
    expect(formatHocTime('2027-04-09 13:12', { time: true })).toBe('April 9, 2027, 1:12 p.m. ET');
    expect(formatHocTime('2027-04-09 00:05', { time: true })).toBe('April 9, 2027, 12:05 a.m. ET');
    expect(formatHocTime('bad')).toBe('');
    expect(daysLeft('2026-12-17 13:59', NOW)).toBe(5);
    expect(daysLeft('2026-12-12 13:59', NOW)).toBe(0);
    expect(daysLeft('2026-12-12 09:59', NOW)).toBe(null);
    const later = petitionList(petDoc(), new Date('2026-12-18T15:00:00Z'));
    expect(later.find((p) => p.number === 'e-7513').closed).toBe(true);
  });

  test('filters and sorting', () => {
    const doc = petDoc();
    expect(filterPetitions(doc, {}, NOW).map((p) => p.number)).toEqual(['e-7513', 'e-8013', 'e-7834', 'e-8067']);
    expect(filterPetitions(doc, { sort: 'signatures' }, NOW).map((p) => p.number)).toEqual(['e-8013', 'e-7513', 'e-7834', 'e-8067']);
    expect(filterPetitions(doc, { sort: 'newest' }, NOW).map((p) => p.number)).toEqual(['e-8067', 'e-7834', 'e-8013', 'e-7513']);
    expect(filterPetitions(doc, { q: 'pancreatic' }, NOW).map((p) => p.number)).toEqual(['e-8013']);
    expect(filterPetitions(doc, { q: 'e-7834' }, NOW).map((p) => p.number)).toEqual(['e-7834']);
    expect(filterPetitions(doc, { q: 'therese' }, NOW)).toEqual([]); // riding is not searched
    expect(filterPetitions(doc, { q: 'chenette' }, NOW).map((p) => p.number)).toEqual(['e-7834']);
    expect(filterPetitions(doc, { personId: '2897' }, NOW).map((p) => p.number)).toEqual(['e-7513', 'e-8067']);
    expect(filterPetitions(doc, { caucus: 'Liberal Caucus' }, NOW).map((p) => p.number)).toEqual(['e-7834']);
    expect(filterPetitions(doc, { closing: '7' }, NOW).map((p) => p.number)).toEqual(['e-7513']);
    expect(filterPetitions(doc, { reached: 'yes' }, NOW).map((p) => p.number)).toEqual(['e-7513', 'e-8013', 'e-7834']);
    expect(filterPetitions(doc, { reached: 'no' }, NOW).map((p) => p.number)).toEqual(['e-8067']);
    expect(filterPetitions(doc, { category: 'Health' }, NOW).map((p) => p.number)).toEqual(['e-8013']);
  });

  test('options, province breakdown, hub line and search entries', () => {
    const doc = petDoc();
    expect(categoryOptions(doc).map((c) => c.category)).toEqual(['Environment', 'Health', 'Holidays and observances', 'Justice']);
    expect(sponsorOptions(doc)).toEqual([{ personId: '110649', name: 'Adam Chambers', count: 1 }, { personId: '2897', name: 'Elizabeth May', count: 2 }, { personId: '122756', name: 'Madeleine Chenette', count: 1 }]);
    expect(caucusOptions(doc)[0]).toEqual({ caucus: 'Green Party Caucus', count: 2 });
    expect(provinceBreakdown(doc.petitions[2])).toEqual([{ code: 'QC', name: 'Quebec', n: 1139 }, { code: 'ON', name: 'Ontario', n: 25 }]);
    expect(hubCardMeta(null)).toBe('Official House of Commons e-petitions');
    expect(hubCardMeta(doc)).toMatch(/e-petitions? open for signature$/);
    const items = petitionSearchItems(doc);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({ id: 'hoc-petition-e-8067', number: 'e-8067', name: 'e-8067 · Environment' });
    expect(items[0].desc).toMatch(/sponsored by Elizabeth May/);
  });

  test('official links only on www.ourcommons.ca', () => {
    expect(petitionUrl('e-8067')).toBe('https://www.ourcommons.ca/petitions/en/Petition/Details?Petition=e-8067');
    expect(safeHocLink('https://example.com/')).toBe(null);
  });

  test('peek reads only a valid cached copy', () => {
    const store = new Map();
    const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    expect(peekPetitionsDoc(storage)).toBe(null);
    store.set(`cv_cache_v1:${CA_PET_CACHE_KEY}`, JSON.stringify({ t: Date.now(), v: petDoc() }));
    expect(peekPetitionsDoc(storage).id).toBe(CA_PET_DOC_ID);
    store.set(`cv_cache_v1:${CA_PET_CACHE_KEY}`, JSON.stringify({ t: Date.now(), v: { id: 'x' } }));
    expect(peekPetitionsDoc(storage)).toBe(null);
  });
});

describe('CaPetitions page', () => {
  test('lists official petitions with links to ourcommons.ca and states that Civic Voice does not collect signatures', () => {
    render(<CaPetitions doc={petDoc()} status="ready" />);
    expect(screen.getAllByTestId('ca-pet-card')).toHaveLength(4);
    // The label names the petition's kind without presenting Civic Voice's copy as official.
    expect(screen.getAllByTestId('ca-pet-kind').map((b) => b.textContent)).toEqual(Array(4).fill('House of Commons e-petition'));
    expect(screen.queryByText('Official e-petition')).toBeNull();
    expect(screen.getByTestId('ca-pet-asof').textContent).toMatch(/when last verified against the House of Commons website/);
    expect(screen.getByTestId('ca-pet-asof').textContent).toMatch(/This is not an official version/);
    expect(screen.getByTestId('ca-pet-official-note').textContent).toMatch(/does not host, collect signatures for or\s+endorse them/);
    const links = screen.getAllByTestId('ca-pet-official').map((a) => a.getAttribute('href'));
    expect(links.every((h) => h.startsWith('https://www.ourcommons.ca/petitions/en/Petition/Details?Petition=e-'))).toBe(true);
    expect(screen.getByTestId('ca-pet-attribution').textContent).toMatch(/petitioners.? names and government responses are not reproduced/);
  });

  test('search and filters narrow the list; clearing restores it', () => {
    render(<CaPetitions doc={petDoc()} status="ready" />);
    fireEvent.change(screen.getByLabelText('Search petitions'), { target: { value: 'pancreatic' } });
    expect(screen.getAllByTestId('ca-pet-card').map((c) => c.getAttribute('data-number'))).toEqual(['e-8013']);
    fireEvent.click(screen.getByText('Clear filters'));
    fireEvent.change(screen.getByLabelText('Filter by sponsoring MP'), { target: { value: '2897' } });
    expect(screen.getAllByTestId('ca-pet-card')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Filter by subject'), { target: { value: 'Justice' } });
    expect(screen.getByTestId('ca-pet-no-results')).toBeTruthy();
  });

  test('sponsor opens the Civic Voice MP profile when known, otherwise the official member page', () => {
    const opened = [];
    render(<CaPetitions doc={petDoc()} status="ready" onOpenMember={(pid) => opened.push(pid)} canOpenMember={(pid) => pid === '2897'} />);
    const card = screen.getAllByTestId('ca-pet-card').find((c) => c.getAttribute('data-number') === 'e-8067');
    fireEvent.click(within(card).getByTestId('ca-pet-sponsor'));
    expect(opened).toEqual(['2897']);
    const other = screen.getAllByTestId('ca-pet-card').find((c) => c.getAttribute('data-number') === 'e-8013');
    expect(within(other).getByTestId('ca-pet-sponsor').getAttribute('href')).toBe('https://www.ourcommons.ca/members/en/110649');
  });

  test('province breakdown is shown on request; loading and unavailable states', () => {
    const { unmount } = render(<CaPetitions doc={petDoc()} status="ready" />);
    const card = screen.getAllByTestId('ca-pet-card').find((c) => c.getAttribute('data-number') === 'e-7834');
    fireEvent.click(within(card).getByTestId('ca-pet-prov-toggle'));
    expect(within(card).getByTestId('ca-pet-prov').textContent).toMatch(/Quebec1,139/);
    unmount();
    const { unmount: u2 } = render(<CaPetitions status="loading" />);
    expect(screen.getByTestId('ca-pet-loading')).toBeTruthy();
    u2();
    render(<CaPetitions status="unavailable" />);
    expect(screen.getByTestId('ca-pet-unavailable').textContent).toMatch(/not available/);
  });
});
