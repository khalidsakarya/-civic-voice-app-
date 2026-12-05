import fs from 'fs';
import path from 'path';
import {
  CA_CABINET_ACTIVATION, CA_MINISTRY_COLLECTION, CA_MINISTRY_FILTERS, isOfficialMinister, prepareMinistry, caPmHeaderFields,
} from './canadianCabinet';

const rec = (personId, role, precedence, extra = {}) => ({
  id: `ca-min-${personId}`, jurisdiction: 'CA', officialSource: 'ourcommons-ministry', personId, name: `Person ${personId}`,
  honorific: role === 'prime_minister' ? 'Right Hon.' : 'Hon.', role, inCabinet: role !== 'secretary_of_state', title: `Title ${personId}`,
  province: 'Ontario', precedence, status: 'current', sourceUrl: `https://www.ourcommons.ca/members/en/${personId}`,
  data_source_retrieved_at: '2026-12-05T12:00:00.000Z', ...extra,
});

test('the official cabinet display ships pending; the query filters match the proposed read rule', () => {
  expect(CA_CABINET_ACTIVATION).toBe('pending');
  expect(CA_MINISTRY_COLLECTION).toBe('ministers');
  expect(CA_MINISTRY_FILTERS).toEqual([['jurisdiction', '==', 'CA'], ['officialSource', '==', 'ourcommons-ministry']]);
});

test('only official current records; cabinet and Secretaries of State apart, each in order of precedence', () => {
  const docs = [
    rec(3, 'minister', 3), rec(1, 'prime_minister', 1), rec(2, 'minister', 2), rec(9, 'secretary_of_state', 2), rec(8, 'secretary_of_state', 1),
    rec(4, 'minister', 4, { status: 'former' }), rec(5, 'minister', 5, { officialSource: undefined }), rec(6, 'minister', 6, { id: 'ca-chrystia-freeland' }),
    rec(7, 'secretary_of_state', 3, { inCabinet: true }),
  ];
  const m = prepareMinistry(docs);
  expect(m.cabinet.map((x) => x.personId)).toEqual([1, 2, 3]);
  expect(m.secretaries.map((x) => x.personId)).toEqual([8, 9]);
  expect(m.retrievedAt).toBe('2026-12-05T12:00:00.000Z');
  expect(Object.keys(m.cabinet[0]).sort()).toEqual(['honorific', 'id', 'inCabinet', 'name', 'personId', 'precedence', 'province', 'retrievedAt', 'role', 'sourceUrl', 'title']);
  expect(prepareMinistry(null)).toEqual({ cabinet: [], secretaries: [], retrievedAt: null });
  expect(isOfficialMinister(rec(1, 'prime_minister', 1, { sourceUrl: 'https://evil.example/' }))).toBe(true);
  expect(prepareMinistry([rec(1, 'prime_minister', 1, { sourceUrl: 'https://evil.example/' })]).cabinet[0].sourceUrl).toBeNull();
});

test('PM header: House official name, riding and province from the record, no invented defaults or biography', () => {
  expect(caPmHeaderFields({ riding: 'Nepean', province: 'Ontario', political_party: 'Liberal Party of Canada', term_start: '2025-03-14' }))
    .toEqual({ name: 'Mark Carney', riding: 'Nepean, Ontario', party: 'Liberal', termStart: '2025-03-14' });
  expect(caPmHeaderFields(undefined)).toEqual({ name: 'Mark Carney', riding: null, party: null, termStart: null });
});

test('App: Canada never reads department_heads (US cabinet read unchanged); no minister voting identifiers', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  expect(app).not.toMatch(/collection\(db, 'department_heads'\), where\('jurisdiction', '==', 'CA'\)/);
  expect(app).toMatch(/collection\(db, 'department_heads'\), where\('jurisdiction', '==', 'US'\)/);
  expect(app).not.toMatch(/ca-min(ister)?:/);
  expect(app).toMatch(/submitVote\('ca-pm', 'CA'/);
});
