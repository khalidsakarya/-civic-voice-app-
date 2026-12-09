import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import {
  CA_GRANTS_SUMMARY_ID, CA_GRANTS_MANAGED_BY, CA_GRANTS_SUMMARY_CACHE_KEY, isManagedGrantsSummary, isManagedGrantsDoc, prepareGrantsSummary,
  loadGrants, filterGrants, recipientLabel, locationLabel, grantLinks, officialGrantsSearchUrl, fyLabel, quarterLabel, grantDepartmentOptions, grantsCodeOf,
  makeGrantsLoader,
} from './canadianGrants';
import CaGrants from '../components/CaGrants';
import CaOrganizationDetail from '../components/CaOrganizationDetail';

const refresh = (sha) => ({ managed_by: CA_GRANTS_MANAGED_BY, content_sha256: sha, refreshed_at: '2026-12-09T12:40:00.000Z' });
const base = { jurisdiction: 'CA-FED-GRANTS', officialSource: 'tbs-proactive-grants', country: 'CA' };
const SHA = { top1: '1'.repeat(64), top2: '2'.repeat(64), hc: 'a'.repeat(64), ic: 'b'.repeat(64), top26: '3'.repeat(64), isc: 'c'.repeat(64) };
const totals = (agreements, value, G, C, O = 0) => ({ agreements, value, byType: { G, C, O, none: 0 } });
const agg = (o) => ({
  amended: 1, batch: { agreements: 1, value: 75000 }, individuals: { agreements: 1, value: 20000 }, withoutValue: 0, zeroOrNegative: 0,
  byRecipientType: [{ code: 'N', agreements: 2, value: 1275000 }, { code: 'S', agreements: 1, value: 650000 }, { code: 'P', agreements: 1, value: 20000 }],
  byLocation: [], ...o,
});
const SUMMARY = {
  id: CA_GRANTS_SUMMARY_ID, ...base, kind: 'federal_grants_summary',
  fiscalYears: [
    { fy: '2026-2027', label: '2026–27', quarters: ['2026-2027-Q1', '2026-2027-Q2'], complete: false, ...totals(1, 300000, 300000, 0), ...agg({ amended: 0 }),
      amendmentRecords: 0, byDepartment: [{ org: 'hc-sc', ...totals(1, 300000, 300000, 0), amendmentRecords: 0 }], programs: [], recipients: { distinct: 1, top: [] }, nilReports: {},
      largest: { size: 1, parts: [{ id: 'ca-fed-grants-2026-2027-top-1', size: 1, sha256: SHA.top26 }] } },
    { fy: '2025-2026', label: '2025–26', quarters: ['2025-2026-Q1', '2025-2026-Q2', '2025-2026-Q3', '2025-2026-Q4'], complete: true,
      ...totals(6, 4345000, 1295000, 2650000, 400000), ...agg(),
      amendmentRecords: 1,
      byDepartment: [{ org: 'ic', ...totals(2, 2400000, 0, 2000000, 400000), amendmentRecords: 0 }, { org: 'hc-sc', ...totals(4, 1945000, 1295000, 650000), amendmentRecords: 1 }],
      programs: [{ name: 'Strategic Innovation Fund', org: 'ic', agreements: 1, value: 2000000 }, { name: 'Community Support', org: 'hc-sc', agreements: 3, value: 1295000 }],
      recipients: { distinct: 4, top: [{ name: 'Acme Ltd.', agreements: 1, value: 2000000, organizations: 1, location: 'ON' }, { name: 'Food Bank of Halifax', agreements: 1, value: 1200000, organizations: 1, location: 'NS' }] },
      nilReports: { Q3: ['ic', 'tbs-sct'] },
      largest: { size: 3, parts: [{ id: 'ca-fed-grants-2025-2026-top-1', size: 2, sha256: SHA.top1 }, { id: 'ca-fed-grants-2025-2026-top-2', size: 1, sha256: SHA.top2 }] } },
  ],
  organizations: {
    'hc-sc': { id: 'ca-fed-grants-org-hc-sc', title: 'Health Canada', sha256: SHA.hc }, ic: { id: 'ca-fed-grants-org-ic', title: 'Industry Canada', sha256: SHA.ic },
    'isc-sac': { id: 'ca-fed-grants-org-isc-sac', title: 'Indigenous Services Canada', sha256: SHA.isc, profileOrgId: 348 },
  },
  rejected: {}, source: { datasetUrl: 'https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013', guidelinesUrl: 'https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32563' },
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-09T12:40:00.000Z', data_refresh: refresh('s'.repeat(64)),
};
const G1 = { ref: 'GC-IC-2025-77', period: null, type: 'C', rtype: 'F', recipient: 'Acme Ltd.', city: 'Ottawa', province: 'ON', country: 'CA', program: 'Strategic Innovation Fund', title: 'Plant expansion', description: 'Expansion of a plant', value: 2000000, originalValue: null, amendments: 0, amendedOn: null, start: '2025-11-15', end: '2027-03-31', org: 'ic' };
const G2 = { ref: '001-2025-2026-Q1-00001', period: '2025-2026-Q1', type: 'G', rtype: 'N', recipient: 'Food Bank of Halifax', city: 'Halifax', province: 'NS', country: 'CA', program: 'Community Support', title: 'Food security', description: 'Food purchases', value: 1200000, originalValue: 1000000, amendments: 2, amendedOn: '2026-01-15', start: '2025-08-01', end: '2026-03-31', org: 'hc-sc' };
const G3 = { ref: '230-2025-2026-Q2-00008', period: '2025-2026-Q2', type: 'O', rtype: 'I', recipient: 'World Health Organization', city: 'Geneva', province: null, country: 'CH', program: 'International Grants', title: null, description: null, value: 400000, originalValue: null, amendments: 0, amendedOn: null, start: '2025-08-01', end: null, org: 'ic' };
const P = { ref: '001-2025-2026-Q4-00003', period: '2025-2026-Q4', type: 'G', rtype: 'P', recipient: null, city: null, province: 'QC', country: 'CA', program: 'Community Support', value: 20000, amendments: 0, start: '2025-08-01', end: '2026-03-31' };
const B = { ref: '001-2025-2026-Q4-00004', period: '2025-2026-Q4', type: 'G', rtype: 'N', recipient: null, batch: true, city: null, province: null, country: 'CA', program: 'Community Support', value: 75000, amendments: 0 };
const part = (id, n, agreements, sha) => ({ id, ...base, kind: 'federal_grants_largest', fiscalYear: id.slice(14, 23), part: n, parts: 2, agreements, data_refresh: refresh(sha) });
const { org: g2org, ...G2own } = G2;
const HC = {
  id: 'ca-fed-grants-org-hc-sc', ...base, kind: 'federal_grants_organization', org: 'hc-sc', orgTitle: 'Health Canada', listedPerYear: 400,
  years: [{
    fy: '2025-2026', ...totals(4, 1945000, 1295000, 650000), ...agg(),
    programs: [{ name: 'Community Support', agreements: 3, value: 1295000, purpose: 'To support communities.' }, { name: 'Health Research', agreements: 1, value: 650000, purpose: null }],
    programsTotal: 2, recipients: { distinct: 2, top: [{ name: 'Food Bank of Halifax', agreements: 1, value: 1200000, organizations: 1, location: 'NS' }] },
    largest: [G2own, { ...G2own, ref: '001-2025-2026-Q3-00002', type: 'C', rtype: 'S', recipient: 'Université Laval', city: 'Québec', province: 'QC', program: 'Health Research', value: 650000, originalValue: 600000, amendments: 1 }, B, P],
    largestOf: 4,
    amendmentRecords: 1, amendmentsOf: 1,
    amendments: [{ ref: '001-2025-2026-Qrt4-00012', period: '2025-2026-Q4', type: 'C', rtype: 'A', recipient: 'Abegweit Band', city: 'Mount Stewart', province: 'PE', country: 'CA', program: 'Child and Family Services', value: -500000, originalValue: null, amendments: 0, amendedOn: '2026-03-13', amendmentNo: 38, agreement: '2324-AT-000018', start: '2023-04-01', end: '2033-03-31' }],
  }],
  data_refresh: refresh(SHA.hc),
};
const ISC = { ...HC, id: 'ca-fed-grants-org-isc-sac', org: 'isc-sac', orgTitle: 'Indigenous Services Canada', profileOrgId: 348, data_refresh: refresh(SHA.isc) };
const DOCS = {
  [CA_GRANTS_SUMMARY_ID]: SUMMARY,
  'ca-fed-grants-2025-2026-top-1': part('ca-fed-grants-2025-2026-top-1', 1, [G1, G2], SHA.top1),
  'ca-fed-grants-2025-2026-top-2': part('ca-fed-grants-2025-2026-top-2', 2, [G3], SHA.top2),
  'ca-fed-grants-2026-2027-top-1': { ...part('ca-fed-grants-2026-2027-top-1', 1, [{ ...G2, ref: '001-2026-2027-Q1-00006', value: 300000, originalValue: null, amendments: 0 }], SHA.top26), parts: 1 },
  'ca-fed-grants-org-hc-sc': HC,
  'ca-fed-grants-org-isc-sac': ISC,
};
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m }; };
const reader = (docs) => { const calls = []; return { calls, readDoc: async (id) => { calls.push(id); return docs[id] ? JSON.parse(JSON.stringify(docs[id])) : null; } }; };

describe('grants data helpers', () => {
  test('managed documents only, in the exact version the summary lists', () => {
    expect(isManagedGrantsSummary(SUMMARY)).toBe(true);
    expect(isManagedGrantsSummary({ ...SUMMARY, data_refresh: { managed_by: 'someone else' } })).toBe(false);
    expect(isManagedGrantsSummary({ ...SUMMARY, jurisdiction: 'CA' })).toBe(false);
    expect(isManagedGrantsDoc(HC, SHA.hc, 'federal_grants_organization')).toBe(true);
    expect(isManagedGrantsDoc(HC, SHA.ic, 'federal_grants_organization')).toBe(false);
    expect(isManagedGrantsDoc(HC, SHA.hc, 'federal_grants_largest')).toBe(false);
    const s = prepareGrantsSummary(SUMMARY);
    expect(s.defaultYear).toBe('2025-2026');
    expect(Object.keys(s.organizations)).toEqual(['hc-sc', 'ic', 'isc-sac']);
    expect(s.organizations['isc-sac'].profileOrgId).toBe(348);
    expect(prepareGrantsSummary({ ...SUMMARY, organizations: { 'BAD CODE': { id: 'x', sha256: SHA.hc } } }).organizations).toEqual({});
  });

  test('an organization costs two reads, all organizations three; both are cached', async () => {
    const storage = memoryStorage(); const r = reader(DOCS);
    const a = await loadGrants({ org: 'hc-sc', readDoc: r.readDoc, storage });
    expect(a.status).toBe('ready');
    expect(a.orgDoc.org).toBe('hc-sc');
    expect(r.calls).toEqual([CA_GRANTS_SUMMARY_ID, 'ca-fed-grants-org-hc-sc']);
    const b = await loadGrants({ readDoc: r.readDoc, storage });
    expect(b.fy).toBe('2025-2026');
    expect(b.agreements.map((g) => g.ref)).toEqual([G1.ref, G2.ref, G3.ref]);
    expect(r.calls).toEqual([CA_GRANTS_SUMMARY_ID, 'ca-fed-grants-org-hc-sc', 'ca-fed-grants-2025-2026-top-1', 'ca-fed-grants-2025-2026-top-2']);
    await loadGrants({ org: 'hc-sc', readDoc: r.readDoc, storage });
    await loadGrants({ readDoc: r.readDoc, storage });
    expect(r.calls.length).toBe(4);
    const none = await loadGrants({ org: 'tbs-sct', readDoc: r.readDoc, storage });
    expect(none).toMatchObject({ status: 'ready', orgDoc: null });
  });

  test('a profile without an Open Government code is joined by the GC InfoBase id the summary links', async () => {
    const r = reader(DOCS);
    const res = await loadGrants({ orgId: 348, readDoc: r.readDoc, storage: memoryStorage() });
    expect(res).toMatchObject({ status: 'ready', org: 'isc-sac' });
    expect(res.orgDoc.org).toBe('isc-sac');
    const none = await loadGrants({ orgId: 999, readDoc: r.readDoc, storage: memoryStorage() });
    expect(none).toMatchObject({ status: 'ready', org: null, orgDoc: null });
    const s = prepareGrantsSummary(SUMMARY);
    expect(grantsCodeOf(s, { org: 'hc-sc' })).toBe('hc-sc');
    expect(grantsCodeOf(s, { orgId: 348 })).toBe('isc-sac');
    expect(grantsCodeOf(s, { orgId: 127 })).toBeNull();
  });

  test('regression: the app loader forwards orgId, so a profile without a code reaches its linked document', async () => {
    const r = reader(DOCS);
    const load = makeGrantsLoader({ readDoc: r.readDoc, storage: memoryStorage() });
    const res = await load({ orgId: 348 });
    expect(res).toMatchObject({ status: 'ready', org: 'isc-sac' });
    expect(res.orgDoc.id).toBe('ca-fed-grants-org-isc-sac');
    expect(r.calls).toEqual([CA_GRANTS_SUMMARY_ID, 'ca-fed-grants-org-isc-sac']);
    expect((await load({ org: 'hc-sc' })).org).toBe('hc-sc');
    expect((await load({ fy: '2025-2026' })).agreements.length).toBeGreaterThan(0);
  });

  test('a cached summary older than a document is refreshed once; a stale document is never shown', async () => {
    const storage = memoryStorage();
    const newer = { ...HC, data_refresh: refresh('d'.repeat(64)) };
    storage.setItem(`cv_cache_v1:${CA_GRANTS_SUMMARY_CACHE_KEY}`, JSON.stringify({ t: Date.now(), v: SUMMARY }));
    const r = reader({ ...DOCS, [CA_GRANTS_SUMMARY_ID]: { ...SUMMARY, organizations: { ...SUMMARY.organizations, 'hc-sc': { ...SUMMARY.organizations['hc-sc'], sha256: 'd'.repeat(64) } } }, 'ca-fed-grants-org-hc-sc': newer });
    const ok = await loadGrants({ org: 'hc-sc', readDoc: r.readDoc, storage });
    expect(ok.status).toBe('ready');
    expect(r.calls).toEqual(['ca-fed-grants-org-hc-sc', CA_GRANTS_SUMMARY_ID, 'ca-fed-grants-org-hc-sc']);
    const r2 = reader({ ...DOCS, 'ca-fed-grants-org-hc-sc': newer });
    const bad = await loadGrants({ org: 'hc-sc', readDoc: r2.readDoc, storage: memoryStorage() });
    expect(bad.status).toBe('error');
    expect(bad.orgDoc).toBeNull();
    expect((await loadGrants({ readDoc: reader({}).readDoc, storage: memoryStorage() })).status).toBe('unavailable');
  });

  test('search and filters: recipient, department, program, city, reference; funding type, amount and department', () => {
    const list = [G1, G2, G3, P, B];
    const departments = { ic: 'Industry Canada', 'hc-sc': 'Health Canada' };
    expect(filterGrants(list, { query: 'acme' }).map((g) => g.ref)).toEqual([G1.ref]);
    expect(filterGrants(list, { query: 'industry', departments }).map((g) => g.ref)).toEqual([G1.ref, G3.ref]);
    expect(filterGrants(list, { query: 'quebec' })).toEqual([]);
    expect(filterGrants(list, { query: 'COMMUNITY support' }).length).toBe(3);
    expect(filterGrants(list, { query: '00008' }).map((g) => g.ref)).toEqual([G3.ref]);
    expect(filterGrants(list, { type: 'C' }).map((g) => g.ref)).toEqual([G1.ref]);
    expect(filterGrants(list, { value: '1m' }).map((g) => g.ref)).toEqual([G1.ref, G2.ref]);
    expect(filterGrants(list, { value: 'under25k' }).map((g) => g.ref)).toEqual([P.ref]);
    expect(filterGrants(list, { value: '25k' }).map((g) => g.ref)).toEqual([B.ref]);
    expect(filterGrants(list, { org: 'ic' }).length).toBe(2);
    expect(grantDepartmentOptions(list, departments)).toEqual([{ org: 'hc-sc', name: 'Health Canada' }, { org: 'ic', name: 'Industry Canada' }]);
  });

  test('labels and official links', () => {
    expect(recipientLabel(P)).toBe('Individual or sole proprietorship (name not shown)');
    expect(recipientLabel(B)).toBe('Batch report (awards under $25,000 reported together)');
    expect(locationLabel(G3)).toBe('Geneva, CH');
    expect(locationLabel(G2)).toBe('Halifax, NS');
    expect(fyLabel('2025-2026')).toBe('2025–26');
    expect(quarterLabel('2025-2026-Q3')).toBe('Q3 2025–26');
    expect(grantLinks('hc-sc', '001-2025-2026-Q1-00001')).toEqual({
      record: 'https://search.open.canada.ca/grants/record/hc-sc%2C001-2025-2026-Q1-00001%2Ccurrent',
      amendments: 'https://search.open.canada.ca/grants/record/hc-sc%2C001-2025-2026-Q1-00001%2Ccurrent?amendments',
    });
    expect(officialGrantsSearchUrl({ query: 'food bank', org: 'hc-sc' })).toBe('https://search.open.canada.ca/grants/?search_text=food%20bank&owner_org=hc-sc');
    expect(officialGrantsSearchUrl({ org: '"><script>' })).toBe('https://search.open.canada.ca/grants/');
  });
});

describe('Grants & Contributions views', () => {
  const ORG = { orgId: 127, name: 'Health Canada', openGovOrg: 'hc-sc', form: 'min_dept', ministerTitles: [], publicAccounts: [], ftes: { actual: null, planned: null }, plannedSpending: null,
    transferPayments: { fy: '2025-26', grants: 56355294, contributions: 1235157151.08, other: 8689296909.04 } };
  const loader = () => { const calls = []; const storage = memoryStorage(); const r = reader(DOCS); return { calls, reads: r.calls, fn: (args) => { calls.push(args); return loadGrants({ ...args, readDoc: r.readDoc, storage }); } }; };

  test('organization tab: agreement values kept apart from payments, amendments once, individuals unnamed, official links', async () => {
    const l = loader();
    render(<CaGrants org={ORG} loadGrants={l.fn} />);
    await screen.findByTestId('ca-grants-overview');
    expect(within(screen.getByTestId('ca-grants-count')).getByText('4')).toBeInTheDocument();
    expect(screen.getByTestId('ca-grants-value')).toHaveTextContent('Committed in the agreements, not paid');
    expect(screen.getByTestId('ca-grants-paid')).toHaveTextContent('should not be subtracted');
    expect(screen.getByTestId('ca-grants-overview')).toHaveTextContent('each is counted once, at its latest value');
    const items = screen.getAllByTestId('ca-grants-item');
    expect(items).toHaveLength(4);
    expect(screen.getByTestId('ca-grants-list')).toHaveTextContent('Individual or sole proprietorship (name not shown)');
    expect(screen.getByTestId('ca-grants-list')).toHaveTextContent('Batch report');
    fireEvent.click(within(items[0]).getByRole('button'));
    const d = screen.getByTestId('ca-grants-detail');
    expect(d).toHaveTextContent('originally $1,000,000.00; 2 amendments, latest 2026-01-15');
    expect(d).toHaveTextContent('Q1 2025–26 · reference 001-2025-2026-Q1-00001');
    expect(within(d).getByTestId('ca-grants-record')).toHaveAttribute('href', grantLinks('hc-sc', '001-2025-2026-Q1-00001').record);
    fireEvent.change(screen.getByTestId('ca-grants-search'), { target: { value: 'laval' } });
    expect(screen.getAllByTestId('ca-grants-item')).toHaveLength(1);
    expect(screen.getByTestId('ca-grants-official-search')).toHaveAttribute('href', 'https://search.open.canada.ca/grants/?search_text=laval&owner_org=hc-sc');
    expect(screen.getByTestId('ca-grants-programs')).toHaveTextContent('Community Support');
    expect(screen.getByTestId('ca-grants-overview')).toHaveTextContent('1 amendment was disclosed under its own reference number; it is listed separately and not added');
    fireEvent.change(screen.getByTestId('ca-grants-search'), { target: { value: '' } });
    fireEvent.click(within(screen.getByTestId('ca-grants-kind')).getByRole('radio', { name: 'Amendments disclosed separately (1)' }));
    expect(screen.getByTestId('ca-grants-amendments-note')).toHaveTextContent('the new total of the agreement, or only the change');
    const amended = screen.getAllByTestId('ca-grants-item');
    expect(amended).toHaveLength(1);
    expect(amended[0]).toHaveTextContent('Amendment no. 38');
    fireEvent.click(within(amended[0]).getByRole('button'));
    expect(screen.getByTestId('ca-grants-detail')).toHaveTextContent('Reported value−$500,000.00 (amendment no. 38 of 2026-03-13: the new total or only the change, as reported)');
    expect(screen.getByTestId('ca-grants-detail')).toHaveTextContent('agreement number 2324-AT-000018');
    fireEvent.click(within(screen.getByTestId('ca-grants-kind')).getByRole('radio', { name: 'Awards (4)' }));
    expect(screen.getAllByTestId('ca-grants-item')).toHaveLength(4);
    expect(screen.getByTestId('ca-grants-attribution')).toHaveTextContent('Open Government Licence – Canada');
    expect(l.calls).toEqual([{ org: 'hc-sc' }]);
    fireEvent.change(screen.getByTestId('ca-grants-fy'), { target: { value: '2026-2027' } });
    expect(await screen.findByTestId('ca-grants-none')).toHaveTextContent('disclosed no grants or contributions in 2026–27');
    expect(l.calls).toEqual([{ org: 'hc-sc' }]);
  });

  test('organizations without disclosures, linked by GC InfoBase id, with a nil report, or before the first import', async () => {
    const l = loader();
    const { unmount } = render(<CaGrants org={{ ...ORG, orgId: 999, openGovOrg: null }} loadGrants={l.fn} />);
    expect(await screen.findByTestId('ca-grants-no-code')).toHaveTextContent('no grants and contributions disclosures in the official proactive disclosure dataset');
    unmount();
    const { unmount: unmountLinked } = render(<CaGrants org={{ ...ORG, orgId: 348, name: 'Department of Indigenous Services', openGovOrg: null }} loadGrants={l.fn} />);
    await screen.findByTestId('ca-grants-list');
    expect(screen.getByTestId('ca-grants-official-search')).toHaveAttribute('href', 'https://search.open.canada.ca/grants/?owner_org=isc-sac');
    expect(l.calls).toEqual([{ orgId: 999 }, { orgId: 348 }]);
    unmountLinked();
    const view = render(<CaGrants org={{ ...ORG, openGovOrg: 'tbs-sct', transferPayments: null }} loadGrants={l.fn} />);
    expect(await screen.findByTestId('ca-grants-none')).toHaveTextContent('filed "nothing to report" for Q3');
    view.unmount();
    render(<CaGrants org={ORG} loadGrants={async () => ({ status: 'unavailable', summary: null, fy: null, orgDoc: null, agreements: null })} />);
    expect(await screen.findByTestId('ca-grants-unavailable')).toHaveTextContent('not available in Civic Voice yet');
  });

  test('all organizations: by department, largest agreements with department filter, links to profiles', async () => {
    const l = loader();
    const opened = [];
    render(<CaGrants orgs={[ORG]} loadGrants={l.fn} onOpenOrg={(o) => opened.push(o.orgId)} />);
    await screen.findByTestId('ca-grants-by-dept');
    expect(screen.getByTestId('ca-grants-by-dept')).toHaveTextContent('Industry Canada');
    expect(screen.getAllByTestId('ca-grants-item')).toHaveLength(3);
    fireEvent.change(screen.getByTestId('ca-grants-dept'), { target: { value: 'ic' } });
    expect(screen.getAllByTestId('ca-grants-item')).toHaveLength(2);
    fireEvent.change(screen.getByTestId('ca-grants-dept'), { target: { value: 'all' } });
    fireEvent.click(within(screen.getByTestId('ca-grants-by-dept')).getByRole('button', { name: 'Health Canada' }));
    expect(opened).toEqual([127]);
    fireEvent.change(screen.getByTestId('ca-grants-fy'), { target: { value: '2026-2027' } });
    await waitFor(() => expect(screen.getAllByTestId('ca-grants-item')).toHaveLength(1));
    expect(l.calls).toEqual([{ fy: null }, { fy: '2026-2027' }]);
  });

  test('the organization profile keeps its sections; the grants tab loads only when chosen', async () => {
    const l = loader();
    const DATA = { years: { publicAccounts: '2025-26' }, licence: null };
    render(<CaOrganizationDetail org={ORG} data={DATA} ministry={null} opinion={<div data-testid="poll">poll</div>} grants={<CaGrants org={ORG} loadGrants={l.fn} />} />);
    expect(screen.getByTestId('ca-org-mandate')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Budget Distribution' })).toBeNull();
    expect(l.calls).toEqual([]);
    fireEvent.click(screen.getByTestId('ca-org-show-grants'));
    await screen.findByTestId('ca-grants-overview');
    expect(screen.queryByTestId('ca-org-mandate')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Profile' }));
    expect(screen.getByTestId('poll')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Grants & Contributions' }));
    await screen.findByTestId('ca-grants-overview');
    expect(l.calls).toEqual([{ org: 'hc-sc' }, { org: 'hc-sc' }]);
  });
});
