import fs from 'fs';
import path from 'path';
import {
  CA_MP_FILTERS, CA_MP_LIMIT, CA_COMMONS_SEATS, prepareOfficialMps, mapOfficialMp, isOfficialMp, mpVoteId, toVoteIdCompat,
  commonsSeatSummary, commonsLabel,
} from './canadianMps';

const official = (pid, over = {}) => ({
  id: `ca-mp-${pid}`, personId: pid, jurisdiction: 'CA', officialSource: 'ourcommons', chamber: 'House of Commons',
  name: `First${pid} Last${pid}`, firstName: `First${pid}`, lastName: `Last${pid}`, riding: `Riding ${pid}`, province: 'Ontario',
  party: 'Liberal', startDate: '2025-04-28', status: 'sitting', voteId: `ca-mp:first${pid}_last${pid}`,
  sourceUrl: `https://www.ourcommons.ca/members/en/${pid}`, ...over,
});
// The real legacy shape (openparliament copies): never official.
const legacy = [
  { id: 'ziad-aboultaif', jurisdiction: 'CA', name: 'Ziad Aboultaif', district: 'Edmonton Manning', party: 'Conservative', photoUrl: 'https://openparliament.ca/x.jpg' },
  { id: 'ca-ziad-aboultaif', jurisdiction: 'CA', name: 'Ziad Aboultaif', district: 'Edmonton Manning', party: 'Conservative' },
  { id: 'ca-legislator-ziad-aboultaif', jurisdiction: 'CA', name: 'Ziad Aboultaif', district: 'Edmonton Manning', party: 'Conservative' },
];

describe('official roster selection', () => {
  test('the query selects only official records with a limit above the 343 seats', () => {
    expect(CA_MP_FILTERS).toEqual([['jurisdiction', '==', 'CA'], ['officialSource', '==', 'ourcommons']]);
    expect(CA_MP_LIMIT).toBeGreaterThan(CA_COMMONS_SEATS);
  });

  test('legacy documents are excluded even if a query returned them; the full roster survives', () => {
    const roster = Array.from({ length: 336 }, (_, i) => official(1000 + i));
    const out = prepareOfficialMps([...legacy, ...roster, { ...official(1), officialSource: 'openparliament' }, { ...official(2), id: 'ziad-aboultaif' }]);
    expect(out).toHaveLength(336);
    expect(out.every((m) => /^ca-mp-\d+$/.test(m.id))).toBe(true);
    legacy.forEach((d) => expect(isOfficialMp(d)).toBe(false));
  });

  test('sorted by last name then first name; no photo fields; official page link kept only if it is the official page', () => {
    const out = prepareOfficialMps([official(3, { lastName: 'Zed' }), official(4, { lastName: 'Abe', firstName: 'B' }), official(5, { lastName: 'Abe', firstName: 'A' })]);
    expect(out.map((m) => m.personId)).toEqual([5, 4, 3]);
    expect(Object.keys(out[0])).not.toEqual(expect.arrayContaining(['photo_url']));
    expect(out.some((m) => 'photoUrl' in m || 'photo_url' in m || 'photo' in m)).toBe(false);
    expect(out[0].sourceUrl).toBe('https://www.ourcommons.ca/members/en/5');
    expect(mapOfficialMp(official(6, { sourceUrl: 'https://openparliament.ca/x' })).sourceUrl).toBeNull();
  });

  test('empty, missing or malformed input gives an empty roster', () => {
    expect(prepareOfficialMps([])).toEqual([]);
    expect(prepareOfficialMps(null)).toEqual([]);
    expect(prepareOfficialMps([null, 1, 'x'])).toEqual([]);
  });
});

describe('vote identifiers', () => {
  test('the explicit voteId is used (legacy identifiers preserved); the name-based identifier is only a fallback', () => {
    expect(mpVoteId(official(7, { name: 'Amanpreet Gill', voteId: 'ca-mp:amanpreet_s_gill' }))).toBe('ca-mp:amanpreet_s_gill');
    expect(mpVoteId({ name: 'Ziad Aboultaif' })).toBe('ca-mp:ziad_aboultaif');
    expect(mpVoteId({ name: 'Ziad Aboultaif', voteId: 'not a vote id' })).toBe('ca-mp:ziad_aboultaif');
    expect(mapOfficialMp(official(8, { voteId: undefined, name: 'Jean-Yves Duclos' })).voteId).toBe('ca-mp:jeanyves_duclos');
  });

  test('the fallback is identical to App.js toVoteId', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
    expect(app).toContain("`${type}:${String(name).toLowerCase().replace(/\\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`");
    expect(toVoteIdCompat('ca-mp', 'Élise  O\'Neil-Smith')).toBe('ca-mp:lise_oneilsmith');
  });
});

describe('seats', () => {
  test('sitting members and vacant seats come from the roster; nothing while it is not loaded', () => {
    expect(commonsSeatSummary(Array.from({ length: 336 }, (_, i) => official(i)))).toEqual({ sitting: 336, vacant: 7, seats: 343 });
    expect(commonsSeatSummary([])).toBeNull();
    expect(commonsLabel(Array.from({ length: 336 }, (_, i) => official(i)))).toBe('336 MPs · 7 vacant seats');
    expect(commonsLabel(Array.from({ length: 342 }, (_, i) => official(i)))).toBe('342 MPs · 1 vacant seat');
    expect(commonsLabel(Array.from({ length: 343 }, (_, i) => official(i)))).toBe('343 MPs');
    expect(commonsLabel([])).toBe('House of Commons · 343 seats');
  });
});

describe('idempotent preparation (the cached list is prepared again on load)', () => {
  test('preparing an already prepared roster keeps every MP', () => {
    const roster = Array.from({ length: 336 }, (_, i) => official(2000 + i));
    const once = prepareOfficialMps(roster);
    const twice = prepareOfficialMps(once);
    expect(twice).toHaveLength(336);
    expect(twice).toEqual(once);
    expect(prepareOfficialMps(JSON.parse(JSON.stringify(once)))).toEqual(once); // through the JSON cache
  });
});
