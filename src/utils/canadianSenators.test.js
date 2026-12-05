import fs from 'fs';
import path from 'path';
import {
  CA_SENATE_ACTIVATION, CA_SENATE_FILTERS, CA_SENATE_LIMIT, CA_SENATE_SEATS, CA_SENATE_SEATS_BY_PROVINCE,
  prepareOfficialSenators, isOfficialSenator, senatorVoteId, senateSeatSummary, senateGroups, senateLabel,
} from './canadianSenators';

const official = (id, over = {}) => ({
  id: `ca-sen-${id}`, senatorId: id, jurisdiction: 'CA', officialSource: 'sencanada', chamber: 'Senate',
  name: `First${id} Last${id}`, sortName: `Last${id}, First${id}`, province: 'Ontario', provinceCode: 'ON',
  affiliation: 'ISG', affiliationName: 'Independent Senators Group', nominationDate: '2016-11-10', retirementDate: '2030-01-01',
  advisedBy: 'Trudeau, Justin (Lib.)', status: 'sitting', voteId: `ca-senator:${id}`, slug: `last${id}-first${id}`,
  sourceUrl: `https://sencanada.ca/en/senators/last${id}-first${id}/`, ...over,
});
// Real legacy shapes that must never be shown as senators.
const legacy = [
  { id: 'CA-SEN-kim-pate', member_name: 'Kim Pate', chamber: 'Senate' },
  { id: 'ca-legislator-x', jurisdiction: 'CA', name: 'Frances Lankin', province: 'Ontario', party: 'ISG', bio: 'generated' },
];

test('the official display is active: the import was approved, applied and verified (CV-REC-001-2026-12-05-SENATE-ROSTER-IMPORT-CA)', () => {
  expect(CA_SENATE_ACTIVATION).toBe('official');
});

test('the query selects only official Senate records, with a limit above the 105 seats', () => {
  expect(CA_SENATE_FILTERS).toEqual([['jurisdiction', '==', 'CA'], ['officialSource', '==', 'sencanada']]);
  expect(CA_SENATE_LIMIT).toBeGreaterThan(CA_SENATE_SEATS);
  expect(Object.values(CA_SENATE_SEATS_BY_PROVINCE).reduce((a, b) => a + b, 0)).toBe(105);
});

test('legacy, former, malformed and MP records are excluded; sorted as the Senate lists them', () => {
  const out = prepareOfficialSenators([
    ...legacy,
    official(3, { sortName: 'Zed, A' }), official(1, { sortName: 'Abe, B' }), official(2, { sortName: 'Abe, A' }),
    official(4, { status: 'former' }), official(5, { voteId: 'ca-mp:first5_last5' }), official(6, { id: 'ca-sen-7' }),
    official(8, { officialSource: 'ourcommons' }), official(9, { province: 'Atlantis' }),
  ]);
  expect(out.map((s) => s.senatorId)).toEqual([2, 1, 3]);
  legacy.forEach((d) => expect(isOfficialSenator(d)).toBe(false));
  expect(out.some((s) => 'bio' in s || 'photo' in s || 'email' in s || 'gender' in s)).toBe(false);
  expect(prepareOfficialSenators(out).map((s) => s.id)).toEqual(out.map((s) => s.id)); // idempotent (cache)
  expect(prepareOfficialSenators([official(10, { sourceUrl: 'https://example.com/x' })])[0].sourceUrl).toBeNull();
});

test('vote identifier: only the stored ca-senator:<senatorId>; never a name-based, MP or US identifier', () => {
  expect(senatorVoteId(official(235185))).toBe('ca-senator:235185');
  expect(senatorVoteId({ name: 'Kim Pate' })).toBeNull();
  expect(senatorVoteId({ voteId: 'ca-mp:kim_pate' })).toBeNull();
  expect(senatorVoteId({ voteId: 'us-senator:kim_pate' })).toBeNull();
});

test('sitting and vacant seats and groups are derived from the records; nothing while the roster is empty', () => {
  expect(senateSeatSummary([])).toBeNull();
  expect(senateLabel([])).toBe('Senate · 105 seats');
  const list = prepareOfficialSenators([
    official(1), official(2), official(3, { affiliation: 'C', affiliationName: 'Conservative Party of Canada' }),
    official(4, { province: 'Yukon', provinceCode: 'YT', affiliation: 'GRO', affiliationName: 'Government Representative’s Office' }),
  ]);
  const s = senateSeatSummary(list);
  expect([s.seats, s.sitting, s.vacant]).toEqual([105, 4, 101]);
  expect(s.vacantByProvince.Ontario).toBe(21);
  expect(s.vacantByProvince.Yukon).toBeUndefined();
  expect(senateGroups(list)).toEqual([
    { code: 'ISG', name: 'Independent Senators Group', count: 2 },
    { code: 'C', name: 'Conservative Party of Canada', count: 1 },
    { code: 'GRO', name: 'Government Representative’s Office', count: 1 },
  ]);
  expect(senateLabel(list)).toBe('4 senators · 101 vacant seats');
});

test('App.js: no hard-coded senators, no generated bios, no US vote path, legacy senator reads gated', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  expect(app).not.toMatch(/\bSENATORS_DATA\b/);
  expect(app).not.toMatch(/us-senator/);
  expect(app).not.toMatch(/getAppointingPM|@sen\.parl\.gc\.ca|senator\.bio|\|\| s\.bio/);
  expect(app).not.toMatch(/memberCASenate\s*\?\?\s*105/); // no stored or default senator count on Senate labels
  expect(app).toMatch(/const caBicameralFootnote = `\$\{caCommonsForLabel\} · \$\{senateLabel\(senators\)\}`;/);
  expect((app.match(/if \(!showSenatorPanel \|\| !selectedSenator\?\.name \|\| CA_QUARANTINE\.senateLegacyRecords\) return;/g) || []).length).toBe(4);
  expect(app).toMatch(/\{!CA_QUARANTINE\.senateLegacyRecords && \(<>/);
});
