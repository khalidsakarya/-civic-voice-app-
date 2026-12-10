import {
  isManagedOrganizationsDoc, prepareOrganizations, officialTitleSegments, matchMinisters, filterOrganizations, groupCounts,
  portfolioOptions, organizationLinks, formatCad, fyLabel, voteNameOf, CA_ORGS_MANAGED_BY,
} from './canadianOrganizations';

const org = (o) => ({
  orgId: 1, deptCode: 'X', abbr: null, name: 'X', legalTitle: 'X', appliedTitle: null, form: 'min_dept', formLabel: 'Ministerial Departments',
  ministry: null, ministerTitles: [], description: null, enablingInstrument: null, incorporatedYear: null, faaSchedule: null, website: null,
  evaluationUrl: null, auditor: null, openGovOrg: null, publicAccounts: [], transferPayments: null, ftes: { actual: null, planned: null },
  plannedSpending: null, ...o,
});
const managed = (organizations) => ({
  id: 'ca-federal-organizations', jurisdiction: 'CA', officialSource: 'gc-infobase', kind: 'federal_organizations', organizationsYear: 2026,
  latestPublicAccountsYear: '2025-26', latestResultsYear: '2024-25', latestPlanYear: '2025-26', organizations,
  sources: [{ key: 'organizations', name: 'GC InfoBase', url: 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f' }],
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-07T11:10:00.000Z', data_refresh: { managed_by: CA_ORGS_MANAGED_BY },
});

// Official titles as stored in `ministers` (pm.gc.ca), 2026-12-05.
const MINISTRY = {
  cabinet: [
    { name: 'Marjorie Michel', role: 'minister', title: 'Minister of Health', sourceUrl: 'https://www.ourcommons.ca/members/en/1' },
    { name: 'Sean Fraser', role: 'minister', title: 'Minister of Justice and Attorney General of Canada and Minister responsible for the Atlantic Canada Opportunities Agency' },
    { name: 'Rechie Valdez', role: 'minister', title: 'Minister of Women and Gender Equality and Secretary of State (Small Business and Tourism)' },
    { name: 'Julie Dabrusin', role: 'minister', title: 'Minister of the Environment, Climate Change and Nature' },
    { name: 'Dominic LeBlanc', role: 'minister', title: 'President of the King’s Privy Council for Canada and Minister responsible for Canada-U.S. Trade, Intergovernmental Affairs, Internal Trade and One Canadian Economy' },
    { name: 'Jill McKnight', role: 'minister', title: 'Minister of Veterans Affairs and Associate Minister of National Defence' },
    { name: 'David McGuinty', role: 'minister', title: 'Minister of National Defence' },
  ],
  secretaries: [{ name: 'Wayne Long', role: 'secretary_of_state', title: 'Secretary of State (Canada Revenue Agency and Financial Institutions)' }],
};

describe('managed document', () => {
  test('only the managed GC InfoBase document is used', () => {
    expect(isManagedOrganizationsDoc(managed([org()]))).toBe(true);
    expect(isManagedOrganizationsDoc({ ...managed([org()]), data_refresh: { managed_by: 'legacy seeder' } })).toBe(false);
    expect(isManagedOrganizationsDoc({ ...managed([org()]), officialSource: 'manual' })).toBe(false);
    expect(prepareOrganizations({ id: 'ca-health', name: 'Health Canada', budget_authority: 6310000000 })).toBeNull();
  });

  test('entries are cleaned: unknown forms dropped, unsafe links removed', () => {
    const p = prepareOrganizations(managed([
      org({ orgId: 1, name: 'A', website: 'javascript:alert(1)', openGovOrg: 'hc-sc' }), // eslint-disable-line no-script-url
      org({ orgId: 2, name: 'B', form: 'shared_gov_corp' }),
      org({ orgId: 3, name: 'C', website: 'https://www.canada.ca/en/c.html', form: 'crown_corp' }),
    ]));
    expect(p.orgs.map((o) => o.orgId)).toEqual([1, 3]);
    expect(p.orgs[0].website).toBeNull();
    expect(p.orgs[1].group).toBe('crown');
    expect(p.years).toEqual({ organizations: 2026, publicAccounts: '2025-26', results: '2024-25', plan: '2025-26' });
  });
});

describe('ministers are joined by exact office title only', () => {
  test('official titles are split into offices at role boundaries only', () => {
    expect(officialTitleSegments(MINISTRY.cabinet[1].title)).toEqual(['Minister of Justice', 'Attorney General of Canada', 'Minister responsible for the Atlantic Canada Opportunities Agency']);
    expect(officialTitleSegments(MINISTRY.cabinet[2].title)).toEqual(['Minister of Women and Gender Equality', 'Secretary of State (Small Business and Tourism)']);
    expect(officialTitleSegments('Minister of the Environment, Climate Change and Nature')).toEqual(['Minister of the Environment, Climate Change and Nature']);
  });

  test('GC InfoBase titles find the one current holder; partial or ambiguous titles find nobody', () => {
    const m = matchMinisters([
      'Minister of Health', 'Attorney General of Canada', 'Minister of Environment, Climate Change and Nature',
      'Secretary of State (Small Business and Tourism)', 'Minister of National Defence', 'Associate Minister of National Defence',
      'Minister responsible for Canada-U.S. Trade, Intergovernmental Affairs and One Canadian Economy', 'Minister of Internal Trade',
      'Secretary of State (Canada Revenue Agency and Financial Institutions)',
    ], MINISTRY);
    expect(m.map((x) => (x.person ? x.person.name : null))).toEqual([
      'Marjorie Michel', 'Sean Fraser', 'Julie Dabrusin', 'Rechie Valdez', 'David McGuinty', 'Jill McKnight', null, null, 'Wayne Long',
    ]);
    expect(m[0].person.sourceUrl).toBe('https://www.ourcommons.ca/members/en/1');
    expect(m[8].person.role).toBe('secretary_of_state');
    expect(matchMinisters(['Minister of Health'], null)).toEqual([{ title: 'Minister of Health', person: null }]);
    const withPm = { ...MINISTRY, cabinet: [{ name: 'Mark Carney', role: 'prime_minister', title: 'Prime Minister of Canada' }, ...MINISTRY.cabinet] };
    expect(matchMinisters(['Prime Minister'], withPm)[0].person.name).toBe('Mark Carney');
  });
});

describe('browse helpers', () => {
  const orgs = prepareOrganizations(managed([
    org({ orgId: 127, name: 'Health Canada', abbr: 'HC', ministry: 'Health', ministerTitles: ['Minister of Health'] }),
    org({ orgId: 280, name: 'Public Health Agency of Canada', form: 'dept_agency', ministry: 'Health' }),
    org({ orgId: 21, name: 'Bank of Canada', form: 'crown_corp', ministry: 'Finance' }),
    org({ orgId: 4, name: 'Office of the Auditor General of Canada', form: 'agents_parl', ministry: 'Finance' }),
  ])).orgs;

  test('search, type and portfolio filters', () => {
    expect(filterOrganizations(orgs, { query: 'health' }).map((o) => o.orgId)).toEqual([127, 280]);
    expect(filterOrganizations(orgs, { query: 'hc' }).map((o) => o.orgId)).toEqual([127]);
    expect(filterOrganizations(orgs, { query: 'minister of health' }).map((o) => o.orgId)).toEqual([127]);
    expect(filterOrganizations(orgs, { group: 'crown' }).map((o) => o.orgId)).toEqual([21]);
    expect(filterOrganizations(orgs, { portfolio: 'Finance', group: 'parliament' }).map((o) => o.orgId)).toEqual([4]);
    expect(groupCounts(orgs)).toEqual({ departments: 1, agencies: 1, crown: 1, parliament: 1 });
    expect(portfolioOptions(orgs)).toEqual(['Finance', 'Health']);
  });

  test('links exist only where the source supports them', () => {
    const l = organizationLinks({ orgId: 127, openGovOrg: 'hc-sc', website: 'https://www.canada.ca/en/health-canada.html', evaluationUrl: null });
    expect(l.profile).toBe('https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept/127/intro');
    expect(l.results).toBe('https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept/127/results');
    expect(l.grants).toBe('https://search.open.canada.ca/grants/?owner_org=hc-sc');
    expect(l.contracts).toBe('https://search.open.canada.ca/contracts/?owner_org=hc-sc');
    expect(l.evaluations).toBeNull();
    expect(organizationLinks({ orgId: 21, openGovOrg: null }).grants).toBeNull();
  });

  test('formatting and stable opinion keys', () => {
    expect(formatCad(12393260221.66)).toBe('$12.39 billion');
    expect(formatCad(812345678)).toBe('$812.3 million');
    expect(formatCad(45210.4)).toBe('$45,210');
    expect(formatCad(-2500000)).toBe('−$2.5 million');
    expect(formatCad(null)).toBe('');
    expect(fyLabel('2025-26')).toBe('2025–26');
  });

  test('amounts exactly half-way round up (decimal, not binary, rounding)', () => {
    // Statistics Canada 2024 sum of the ten functions: $526,425 million. (526.425).toFixed(2) is "526.42".
    expect(formatCad(526425e6)).toBe('$526.43 billion');
    expect(formatCad(-526425e6)).toBe('−$526.43 billion');
    expect(formatCad(1005e6)).toBe('$1.01 billion'); // (1.005).toFixed(2) is "1.00"
    expect(formatCad(526424e6)).toBe('$526.42 billion');
    expect(formatCad(2250000)).toBe('$2.3 million'); // (2.25).toFixed(1) is "2.3"; (8.35).toFixed(1) is "8.3"
    expect(formatCad(8350000)).toBe('$8.4 million');
    expect(formatCad(536654e6)).toBe('$536.65 billion');
    expect(formatCad(195907e6)).toBe('$195.91 billion');
    expect(voteNameOf({ orgId: 124, name: 'Department of Finance Canada' })).toBe('Finance Canada'); // legacy counter kept
    expect(voteNameOf({ orgId: 280, name: 'Public Health Agency of Canada' })).toBe('Public Health Agency of Canada');
  });
});
