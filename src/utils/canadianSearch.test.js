import {
  normalizeText, parseBillNumber, buildCanadianSearchIndex, searchCanadian, visibleResults, datasetStatuses,
  CA_SEARCH_GROUP_LIMIT, CA_SEARCH_HINTS,
} from './canadianSearch';

const mps = [
  { id: 'mp-1', name: 'Pierre Poilievre', riding: 'Battle River—Crowfoot', party: 'Conservative', province: 'Alberta' },
  { id: 'mp-2', name: 'Mark Carney', riding: 'Nepean', party: 'Liberal', province: 'Ontario' },
  { id: 'mp-3', name: 'Élisabeth Brière', riding: 'Sherbrooke', party: 'Liberal', province: 'Quebec' },
];
const bills = [
  { id: 'b-39', billNumber: 'C-39', title: 'Building Canada Strong Act', status: 'At consideration in committee in the Senate' },
  { id: 'b-5', billNumber: 'C-5', title: 'One Canadian Economy Act', longTitle: 'An Act to enact the Free Trade and Labour Mobility in Canada Act', status: 'Royal assent received' },
  { id: 'b-50', billNumber: 'C-50', title: 'Canadian Sustainable Jobs Act', status: 'Royal assent received' },
  { id: 'b-c', billNumber: 'C-210', title: 'An Act to amend the Competition Act (automated personalized pricing)', status: 'Outside the Order of Precedence' },
  { id: 'b-s', billNumber: 'S-209', title: 'Protecting Young Persons from Exposure to Pornography Act', status: 'Second reading' },
];
const orgs = [
  { orgId: 1, name: 'Health Canada', abbr: 'HC', ministry: 'Health', formLabel: 'Ministerial Departments' },
  { orgId: 2, name: 'Treasury Board of Canada Secretariat', abbr: 'TBS', ministry: 'Treasury Board', formLabel: 'Ministerial Departments' },
  { orgId: 3, name: 'Public Health Agency of Canada', abbr: 'PHAC', ministry: 'Health', formLabel: 'Departmental Corporations' },
];
const index = buildCanadianSearchIndex({ mps, bills, orgs, primeMinister: { name: 'Mark Carney' } });
const names = (r, category) => (r.groups.find((g) => g.category === category) || { items: [] }).items.map((i) => i.name);

describe('normalizing queries', () => {
  test('lower case, accents removed, punctuation collapsed', () => {
    expect(normalizeText('  Élisabeth  BRIÈRE—Sherbrooke ')).toBe('elisabeth briere sherbrooke');
  });
  test.each([['C-5', 'C-5'], ['c5', 'C-5'], ['C 5', 'C-5'], ['c-05', 'C-5'], ['s-209', 'S-209'], ['C-', null], ['Carney', null], ['5', null]])('bill number %s -> %s', (q, out) => {
    expect(parseBillNumber(q)).toBe(out);
  });
});

describe('Canadian search', () => {
  test.each(['C-5', 'c5', 'C 5'])('%s finds bill C-5 first, not C-50', (q) => {
    const r = searchCanadian(index, q);
    expect(r.billNumber).toBe('C-5');
    expect(names(r, 'Bills')).toEqual(['C-5 · One Canadian Economy Act']);
  });

  test('short title, long title and partial title words find the bill', () => {
    expect(names(searchCanadian(index, 'One Canadian Economy'), 'Bills')[0]).toMatch(/^C-5/);
    expect(names(searchCanadian(index, 'labour mobility'), 'Bills')).toEqual(['C-5 · One Canadian Economy Act']);
  });

  test('matches whole words and word beginnings only ("petition" does not match "Competition")', () => {
    expect(searchCanadian(index, 'petition').total).toBe(0);
    expect(names(searchCanadian(index, 'compet'), 'Bills')).toEqual(['C-210 · An Act to amend the Competition Act (automated personalized pricing)']);
  });

  test('MPs by name, accent-insensitive, and by riding', () => {
    expect(names(searchCanadian(index, 'Poilievre'), 'Politicians')).toEqual(['Pierre Poilievre']);
    expect(names(searchCanadian(index, 'elisabeth'), 'Politicians')).toEqual(['Élisabeth Brière']);
    expect(names(searchCanadian(index, 'Nepean'), 'Politicians')).toEqual(['Mark Carney']);
  });

  test('groups are ordered by their best match: an exact department name comes before bills containing it', () => {
    const idx = buildCanadianSearchIndex({ orgs, bills: [...bills, { id: 'b-h', billNumber: 'C-239', title: 'An Act to amend the Canada Health Act', status: 'Second reading' }] });
    expect(searchCanadian(idx, 'Health Canada').groups.map((g) => g.category)).toEqual(['Departments', 'Bills']);
    expect(searchCanadian(idx, 'C-239').groups.map((g) => g.category)).toEqual(['Bills']);
  });

  test('the Prime Minister entry and the MP entry both appear', () => {
    const r = searchCanadian(index, 'Carney');
    expect(r.groups[0].items.map((i) => i.type)).toEqual(['Prime Minister', 'Member of Parliament']);
  });

  test('departments: exact name ranks before other matches; abbreviations work', () => {
    expect(names(searchCanadian(index, 'Health Canada'), 'Departments')).toEqual(['Health Canada', 'Public Health Agency of Canada']);
    expect(names(searchCanadian(index, 'Public Health'), 'Departments')).toEqual(['Public Health Agency of Canada']);
    expect(names(searchCanadian(index, 'health'), 'Departments')).toEqual(['Health Canada', 'Public Health Agency of Canada']);
    expect(names(searchCanadian(index, 'TBS'), 'Departments')).toEqual(['Treasury Board of Canada Secretariat']);
  });

  test('queries shorter than two characters return nothing, except bill numbers', () => {
    expect(searchCanadian(index, 'c').groups).toEqual([]);
    expect(searchCanadian(index, '  ').groups).toEqual([]);
  });

  test('the index holds Canadian data only: no fallback items, no other countries', () => {
    const empty = buildCanadianSearchIndex({});
    expect(empty).toEqual([]);
    expect(CA_SEARCH_HINTS.join(' ')).not.toMatch(/Trump|NHS|Albanese|Starmer/);
    expect(index.every((i) => ['Politicians', 'Bills', 'Departments'].includes(i.category))).toBe(true);
  });

  test('navigation descriptors point at the loaded records', () => {
    const r = searchCanadian(index, 'C-5');
    expect(r.groups[0].items[0].action).toEqual({ kind: 'bill', ref: bills[1] });
    expect(searchCanadian(index, 'Health Canada').groups[0].items[0].action.kind).toBe('org');
  });

  test('petitions, Question Period and Supreme Court items route to their pages', () => {
    const idx = buildCanadianSearchIndex({
      petitionItems: [{ id: 'hoc-petition-e-7940', number: 'e-7940', name: 'e-7940 · Immigration', desc: 'Refugees · sponsored by Wade Chang' }],
      qpItems: [{ id: 'hoc-oral-Housing', name: 'Housing', section: 'oral', desc: 'Oral questions · 3 topics' }],
      courtItems: [{ id: 'scc-2026 SCC 1', name: 'R. v. Smith', desc: '2026 SCC 1', citation: '2026 SCC 1' }],
    });
    expect(searchCanadian(idx, 'e-7940').groups[0].items[0].action).toEqual({ kind: 'petition', number: 'e-7940' });
    expect(searchCanadian(idx, 'housing').groups[0].items[0].action).toEqual({ kind: 'qp', topic: 'Housing', section: 'oral' });
    expect(searchCanadian(idx, 'smith').groups[0].items[0].action).toEqual({ kind: 'view', view: 'supreme-court' });
  });
});

describe('show all and dataset states', () => {
  test('five per group until expanded', () => {
    const many = buildCanadianSearchIndex({ mps: Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, name: `Alex Smith${i}` })) });
    const r = searchCanadian(many, 'Alex');
    expect(r.groups[0].total).toBe(8);
    expect(visibleResults(r).flat).toHaveLength(CA_SEARCH_GROUP_LIMIT);
    expect(visibleResults(r, { Politicians: true }).flat).toHaveLength(8);
  });

  test('distinguishes ready, not loaded, loading and unavailable', () => {
    const s = datasetStatuses({ mpsStatus: 'idle', mpsCount: 0, senatorsStatus: 'pending', senatorsCount: 0, billsCount: 211, orgsStatus: 'loading', qpStatus: 'idle', petitionsStatus: 'unavailable', courtStatus: 'ready' });
    const by = Object.fromEntries(s.map((x) => [x.key, x.state]));
    // Rosters start loading when search opens, so an idle roster is reported as loading; a pending Senate display is unpublished.
    expect(by).toEqual({ MPs: 'loading', Senators: 'unavailable', Bills: 'ready', Departments: 'loading', 'Question Period': 'not-loaded', Petitions: 'unavailable', 'Supreme Court': 'ready' });
    expect(s.find((x) => x.key === 'Senators').note).toBe('not published yet');
    const empty = datasetStatuses({ mpsStatus: 'empty', mpsCount: 0, senatorsStatus: 'ready', senatorsCount: 0, billsCount: 1, orgsStatus: 'idle' });
    expect(empty.find((x) => x.key === 'MPs')).toMatchObject({ state: 'unavailable', note: 'not available right now' });
    expect(empty.find((x) => x.key === 'Departments').state).toBe('loading');
    expect(s.find((x) => x.key === 'Petitions').note).toBe('not published yet');
    const err = datasetStatuses({ mpsStatus: 'error', mpsCount: 0, billsCount: 0, orgsStatus: 'unavailable' });
    expect(err.find((x) => x.key === 'MPs')).toMatchObject({ state: 'unavailable', note: 'not available right now' });
    expect(err.find((x) => x.key === 'Bills').state).toBe('unavailable');
    expect(err.find((x) => x.key === 'Departments').state).toBe('unavailable');
  });
});

describe('politicians from the official rosters (regression: "Charles")', () => {
  // Names, ridings and provinces as published in the House of Commons and Senate rosters (checked 2026-12-13).
  const rosterMps = [
    { id: 'ca-mp-1', name: 'Charles Sousa', firstName: 'Charles', lastName: 'Sousa', riding: 'Mississauga—Lakeshore', province: 'Ontario', party: 'Liberal' },
    { id: 'ca-mp-2', name: 'Ziad Aboultaif', firstName: 'Ziad', lastName: 'Aboultaif', riding: 'Edmonton Manning', province: 'Alberta', party: 'Conservative' },
    { id: 'ca-mp-3', name: 'Pierre Poilievre', firstName: 'Pierre', lastName: 'Poilievre', riding: 'Battle River—Crowfoot', province: 'Alberta', party: 'Conservative' },
  ];
  const rosterSenators = [
    { id: 'ca-sen-1', senatorId: 1, name: 'Charles S. Adler', sortName: 'Adler, Charles S.', province: 'Manitoba', affiliationName: 'Canadian Senators Group' },
    { id: 'ca-sen-2', senatorId: 2, name: 'Dawn Anderson', sortName: 'Anderson, Dawn', province: 'Northwest Territories', affiliationName: 'Conservative Party of Canada' },
  ];
  const idx = buildCanadianSearchIndex({ mps: rosterMps, senators: rosterSenators });
  const people = (q) => (searchCanadian(idx, q).groups.find((g) => g.category === 'Politicians') || { items: [] }).items;

  test.each(['Charles', 'charles', 'CHARLES', 'char'])('%s finds the MP and the senator named Charles', (q) => {
    expect(people(q).map((p) => `${p.name} · ${p.type} · ${p.desc}`)).toEqual([
      'Charles Sousa · Member of Parliament · Mississauga—Lakeshore · Liberal',
      'Charles S. Adler · Senator · Manitoba · Canadian Senators Group',
    ]);
  });

  test.each([
    ['Sousa', ['Charles Sousa']], ['charles sousa', ['Charles Sousa']], ['Sousa Charles', ['Charles Sousa']],
    ['Adler', ['Charles S. Adler']], ['Charles Adler', ['Charles S. Adler']], ['adler, charles', ['Charles S. Adler']],
    ['Anderson', ['Dawn Anderson']], ['Aboultaif', ['Ziad Aboultaif']], ['Mississauga', ['Charles Sousa']], ['Manitoba', ['Charles S. Adler']],
  ])('%s -> %j', (q, expected) => {
    expect(people(q).map((p) => p.name)).toEqual(expected);
  });

  test('each result links to the right profile', () => {
    expect(people('Sousa')[0].action).toEqual({ kind: 'mp', ref: rosterMps[0] });
    expect(people('Adler')[0].action).toEqual({ kind: 'senator', ref: rosterSenators[0] });
  });
});
