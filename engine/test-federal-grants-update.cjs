/**
 * Tests for the Grants & Contributions pipeline (engine/lib/canada-federal-grants.cjs and
 * engine/canada-federal-grants-update.cjs). Hermetic: the source is a small in-memory CSV with the official column names;
 * the network and Firestore are in-memory fakes.
 *
 * Usage: node engine/test-federal-grants-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('./lib/canada-federal-grants.cjs');
const O = require('./lib/canada-federal-organizations.cjs');
const U = require('./canada-federal-grants-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-grants-'));
const NOW = new Date('2026-12-09T12:10:00.000Z');
const TODAY = '2026-12-09';
const SMALL = { ...G.LIMITS, minAgreementsPerYear: 1 };
const WINDOW = G.coverage(NOW);

const COLUMNS = ['ref_number', 'amendment_number', 'amendment_date', 'agreement_type', 'agreement_number', 'recipient_type', 'recipient_business_number',
  'recipient_legal_name', 'recipient_operating_name', 'research_organization_name', 'recipient_country', 'recipient_province', 'recipient_city',
  'recipient_postal_code', 'federal_riding_name_en', 'prog_name_en', 'prog_purpose_en', 'agreement_title_en', 'agreement_value',
  'agreement_start_date', 'agreement_end_date', 'description_en', 'owner_org', 'owner_org_title'];
let refSeq = 0;
function row(o = {}) {
  refSeq += 1;
  return {
    ref_number: `001-2025-2026-Q2-${String(refSeq).padStart(5, '0')}`, amendment_number: '0', amendment_date: '', agreement_type: 'G', agreement_number: 'A-1',
    recipient_type: 'N', recipient_business_number: '123456789', recipient_legal_name: 'Food Bank of Halifax | Banque alimentaire', recipient_operating_name: '',
    research_organization_name: '', recipient_country: 'CA', recipient_province: 'NS', recipient_city: 'Halifax', recipient_postal_code: 'B3H 1A1',
    federal_riding_name_en: 'Halifax', prog_name_en: 'Community Support', prog_purpose_en: 'To support communities.', agreement_title_en: 'Food security',
    agreement_value: '100000.00', agreement_start_date: '2025-08-01', agreement_end_date: '2026-03-31', description_en: 'Food purchases',
    owner_org: 'hc-sc', owner_org_title: 'Health Canada | Santé Canada', ...o,
  };
}
const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const toCsv = (rows, cols = COLUMNS) => `﻿${cols.join(',')}\r\n${rows.map((r) => cols.map((c) => q(r[c] ?? '')).join(',')).join('\r\n')}\r\n`;
const NIL_CSV = 'fiscal_year,quarter,owner_org,owner_org_title\n2025-2026,Q3,ic,Industry Canada\n2026-2027,Q3,ic,Industry Canada\n2019-2020,Q1,ic,Industry Canada\n';

/** A small source: two organizations, amendments, a batch report, an individual, three fiscal years and rows outside the window. */
function sourceRows() {
  refSeq = 0;
  return [
    // Health Canada 2025-26: an agreement amended twice (value raised, then lowered): counted once at its latest value.
    row({ ref_number: '001-2025-2026-Q1-00001', agreement_value: '1000000' }),
    row({ ref_number: '001-2025-2026-Q1-00001', amendment_number: '1', amendment_date: '2025-10-01', agreement_value: '1500000' }),
    row({ ref_number: '001-2025-2026-Q1-00001', amendment_number: '2', amendment_date: '2026-01-15', agreement_value: '1200000' }),
    // A contribution to a university; the same amendment number disclosed twice (the later row is the corrected one).
    row({ ref_number: '001-2025-2026-Q3-00002', agreement_type: 'C', recipient_type: 'S', recipient_legal_name: 'Université Laval', recipient_province: 'QC', recipient_city: 'Québec', agreement_value: '500000', prog_name_en: 'Health Research' }),
    row({ ref_number: '001-2025-2026-Q3-00002', agreement_type: 'C', recipient_type: 'S', recipient_legal_name: 'Université Laval', recipient_province: 'QC', recipient_city: 'Québec', amendment_number: '1', agreement_value: '600000', prog_name_en: 'Health Research' }),
    row({ ref_number: '001-2025-2026-Q3-00002', agreement_type: 'C', recipient_type: 'S', recipient_legal_name: 'UNIVERSITE LAVAL', recipient_province: 'QC', recipient_city: 'Québec', amendment_number: '1', agreement_value: '650000', prog_name_en: 'Health Research' }),
    // An individual: never named, no city; and a batch report of small awards.
    row({ ref_number: '001-2025-2026-Q4-00003', recipient_type: 'P', recipient_legal_name: 'Tremblay, Marie', recipient_city: 'Rimouski', recipient_province: 'QC', agreement_value: '20000' }),
    row({ ref_number: '001-2025-2026-Q4-00004', recipient_type: 'N', recipient_legal_name: 'Batch report | Rapport en lots', recipient_city: '', recipient_province: '', agreement_value: '75000' }),
    // Health Canada 2024-25 and 2026-27 (Q1 and Q2 ended; Q3 not yet).
    row({ ref_number: '001-2024-2025-Q2-00005', agreement_value: '250000', agreement_start_date: '2024-09-01' }),
    row({ ref_number: '001-2026-2027-Q1-00006', agreement_value: '300000', agreement_start_date: '2026-05-01' }),
    row({ ref_number: '001-2026-2027-Q3-00007', agreement_value: '999999', agreement_start_date: '2026-10-01' }),
    // Industry Canada: a reference number without the standard period (fiscal year from the start date), a foreign recipient.
    row({ owner_org: 'ic', owner_org_title: 'Industry Canada | Industrie Canada', ref_number: 'GC-IC-2025-77', agreement_type: 'C', recipient_type: 'F', recipient_legal_name: 'Acme Ltd.', recipient_province: 'ON', recipient_city: 'Ottawa', agreement_value: '2000000', agreement_start_date: '2025-11-15', prog_name_en: 'Strategic Innovation Fund' }),
    row({ owner_org: 'ic', owner_org_title: 'Industry Canada | Industrie Canada', ref_number: '230-2025-2026-Q2-00008', agreement_type: 'O', recipient_type: 'I', recipient_legal_name: 'World Health Organization', recipient_country: 'CH', recipient_province: '', recipient_city: 'Geneva', agreement_value: '400000', prog_name_en: 'International Grants' }),
    row({ owner_org: 'ic', owner_org_title: 'Industry Canada | Industrie Canada', ref_number: '230-2024-2025-Q4-00009', agreement_value: '50000', agreement_start_date: '2025-01-10' }),
    // Amendments disclosed under their own reference number ("Qrt" and underscore formats; a spelled-out funding type): one
    // reports a change (negative), the other a total. Listed separately, never added to the award totals.
    row({ ref_number: '001-2025-2026-Qrt4-00012', amendment_number: '7', amendment_date: '2026-02-01', agreement_number: 'HC-77', agreement_value: '-5000', agreement_type: 'Contribution' }),
    row({ ref_number: '001_2025_2026_Q2_00013', amendment_number: '1', amendment_date: '2025-08-01', agreement_number: 'HC-78', agreement_value: '900000' }),
    // Excluded: outside the window, missing reference number, invalid amendment number.
    row({ ref_number: '001-2022-2023-Q1-00010', agreement_value: '7' }),
    row({ ref_number: '', agreement_value: '8' }),
    row({ ref_number: '001-2025-2026-Q2-00011', amendment_number: 'x', agreement_value: '9' }),
  ];
}
function collect(rows = sourceRows()) {
  const c = G.collectRows({ window: WINDOW, today: TODAY });
  c.push(toCsv(rows));
  const out = c.end();
  const nilRows = []; const np = G.csvParser((r) => nilRows.push(r)); np.push(NIL_CSV); np.end();
  return { ...out, nilRows, window: WINDOW };
}
const build = (src = collect()) => G.buildDocuments({ ...src, retrievedAt: NOW.toISOString() }, { partSize: 3 });
const yearOf = (docs, fy) => docs.summary.fiscalYears.find((y) => y.fy === fy);
const orgYear = (docs, og, fy) => docs.orgDocs.find((d) => d.data.org === og).data.years.find((y) => y.fy === fy);

// ---- rules -----------------------------------------------------------------------------------------------------------
test('coverage: the last three fiscal years with an ended quarter; periods from reference numbers', () => {
  assert.deepStrictEqual(WINDOW, [
    { fy: '2026-2027', quarters: ['2026-2027-Q1', '2026-2027-Q2'] },
    { fy: '2025-2026', quarters: ['2025-2026-Q1', '2025-2026-Q2', '2025-2026-Q3', '2025-2026-Q4'] },
    { fy: '2024-2025', quarters: ['2024-2025-Q1', '2024-2025-Q2', '2024-2025-Q3', '2024-2025-Q4'] },
  ]);
  assert.deepStrictEqual(G.coverage(new Date('2026-07-01T00:00:00Z')).map((w) => [w.fy, w.quarters.length]), [['2026-2027', 1], ['2025-2026', 4], ['2024-2025', 4]]);
  assert.deepStrictEqual(G.coverage(new Date('2026-05-01T00:00:00Z')).map((w) => w.fy), ['2025-2026', '2024-2025', '2023-2024'], 'a fiscal year without an ended quarter is not shown yet');
  assert.strictEqual(G.periodOfRef('001-2025-2026-Q3-00002'), '2025-2026-Q3');
  assert.strictEqual(G.periodOfRef('199-2019-2020-Q4- CSGC16725277'), '2019-2020-Q4');
  assert.strictEqual(G.periodOfRef('GC-WD-DEO-2025-2026-Q1-6'), '2025-2026-Q1');
  assert.strictEqual(G.periodOfRef('GC-IC-2025-77'), null);
  assert.strictEqual(G.periodOfRef('1910-2026-2027-Qrt1-110195'), '2026-2027-Q1', 'Indigenous Services format');
  assert.strictEqual(G.periodOfRef('110_2025_2026_Q1_2170'), '2025-2026-Q1', 'NSERC format');
  assert.strictEqual(G.periodOfRef('129-2024-2025 Q1-LHOV-05-007'), '2024-2025-Q1');
  assert.strictEqual(G.periodOfRef('2035-2018-2019Q4-00115'), '2018-2019-Q4');
  assert.strictEqual(G.periodOfRef('GC-WD-DEO-2018-19-Q2-030'), '2018-2019-Q2');
  assert.deepStrictEqual(G.refPeriod('217-2017-2018-QX-1'), { fy: '2017-2018', period: null }, 'a fiscal year without a quarter');
  assert.strictEqual(G.refPeriod('GC-2017-Q4-00001'), null, 'a single year is not a fiscal year: the start date is used');
  assert.deepStrictEqual(['Contribution', 'GRANT', 'G ', 'o', 'x', ''].map(G.agreementType), ['C', 'G', 'G', 'O', null, null]);
  assert.strictEqual(G.periodOfRef('001-2025-2027-Q1-1'), null, 'not a fiscal year');
  assert.strictEqual(G.money('1,234.5'), 1234.5);
  assert.strictEqual(G.money('abc'), null);
});

test('rows outside the window, of a quarter not yet ended, or without identifiers are excluded and counted', () => {
  const { rows, stats } = collect();
  assert.strictEqual(stats.sourceRows, 19);
  assert.deepStrictEqual(stats.excluded, { outside_window: 1, missing_identifier: 1, invalid_amendment_number: 1, quarter_not_ended: 1 });
  assert.strictEqual(rows.length, 15);
  assert.ok(!rows.some((r) => 'recipient_postal_code' in r || 'recipient_business_number' in r || 'federal_riding_name_en' in r), 'postal codes, business numbers and ridings are never kept');
});

test('amendments: one agreement per department and reference number, at its LATEST value, never summed', () => {
  const docs = build();
  const y = yearOf(docs, '2025-2026');
  const hc = orgYear(docs, 'hc-sc', '2025-2026');
  const a = hc.largest.find((g) => g.ref === '001-2025-2026-Q1-00001');
  assert.strictEqual(a.value, 1200000);
  assert.strictEqual(a.originalValue, 1000000);
  assert.strictEqual(a.amendments, 2);
  assert.strictEqual(a.amendedOn, '2026-01-15');
  const laval = hc.largest.find((g) => g.ref === '001-2025-2026-Q3-00002');
  assert.strictEqual(laval.value, 650000, 'the later of two rows with the same amendment number is kept');
  assert.strictEqual(laval.amendments, 1);
  assert.strictEqual(docs.summary.rejected.duplicate_amendment_row, 1);
  assert.strictEqual(hc.agreements, 4);
  assert.strictEqual(hc.value, 1200000 + 650000 + 20000 + 75000);
  assert.strictEqual(hc.amended, 2);
  assert.strictEqual(y.rows, 12, 'source rows of the year, amendments included');
  assert.strictEqual(y.agreements, 6);
});

test('amendments disclosed under their own reference number are listed and counted apart, never added to award totals', () => {
  const docs = build();
  const y = yearOf(docs, '2025-2026');
  assert.strictEqual(y.amendmentRecords, 2);
  assert.strictEqual(y.agreements, 6, 'awards only');
  assert.strictEqual(y.value, 4345000, 'the amendments\' -5,000 and 900,000 are not added');
  assert.deepStrictEqual(y.byDepartment.map((d) => [d.org, d.amendmentRecords]), [['ic', 0], ['hc-sc', 2]]);
  const hc = orgYear(docs, 'hc-sc', '2025-2026');
  assert.strictEqual(hc.amendmentRecords, 2);
  assert.deepStrictEqual(hc.amendments.map((g) => [g.ref, g.amendmentNo, g.value, g.agreement, g.type, g.period]), [
    ['001_2025_2026_Q2_00013', 1, 900000, 'HC-78', 'G', '2025-2026-Q2'],
    ['001-2025-2026-Qrt4-00012', 7, -5000, 'HC-77', 'C', '2025-2026-Q4'],
  ]);
  assert.ok(!hc.largest.some((g) => g.amendmentNo != null));
  assert.ok(!docs.topDocs.some((d) => d.data.agreements.some((g) => g.amendmentNo != null)), 'the largest awards hold no amendment records');
  assert.deepStrictEqual(docs.summary.records, { awards: 9, amendmentRecords: 2, possibleRedisclosures: { records: 0, value: 0 } });
  const bad = clone(docs); bad.orgDocs[0].data.years.find((x) => x.fy === '2025-2026').largest.push(clone(hc.amendments[0]));
  assert.ok(G.validateDocuments(bad, SMALL).errors.some((e) => /an amendment record among awards/.test(e)));
});

test('an award disclosed twice is counted once; awards sharing only an agreement number are kept and reported', () => {
  const base = { agreement_number: 'HC-90', agreement_value: '100000' };
  const rows = [
    row({ ...base, ref_number: '001-2025-2026-Q1-00020' }),
    row({ ...base, ref_number: '001-2025-2026-Q2-00021' }), // the same award again: the later disclosure is kept
    row({ ...base, ref_number: '001-2025-2026-Q3-00022', agreement_value: '2500' }), // same agreement number, another amount
    row({ ...base, ref_number: '001-2025-2026-Q3-00023', recipient_type: 'P', recipient_legal_name: 'Roy, Luc' }), // individuals are not compared
    row({ ...base, ref_number: '001-2025-2026-Q3-00024', recipient_type: 'P', recipient_legal_name: 'Roy, Luc' }),
  ];
  const docs = G.buildDocuments({ ...collect(rows), retrievedAt: NOW.toISOString() });
  const y = yearOf(docs, '2025-2026');
  assert.strictEqual(docs.summary.rejected.duplicate_award_disclosure, 1);
  assert.strictEqual(y.agreements, 4);
  assert.strictEqual(y.value, 302500);
  const refs = orgYear(docs, 'hc-sc', '2025-2026').largest.map((g) => g.ref);
  assert.ok(refs.includes('001-2025-2026-Q2-00021') && !refs.includes('001-2025-2026-Q1-00020'));
  assert.deepStrictEqual(docs.summary.records.possibleRedisclosures, { records: 2, value: 102500 }, 'both awards that share the agreement number');
});

test('privacy: a name in the "last name, first name" form is withheld when no recipient type is reported', () => {
  const rows = [
    row({ ref_number: '001-2025-2026-Q1-00030', recipient_type: '', recipient_legal_name: 'Peniston, Sandra', recipient_city: 'Halifax' }),
    row({ ref_number: '001-2025-2026-Q1-00031', recipient_type: '', recipient_legal_name: 'Ottawa, City of', recipient_city: 'Ottawa' }),
    row({ ref_number: '001-2025-2026-Q1-00032', recipient_type: '', recipient_legal_name: 'Canadian Museums Association' }),
  ];
  const docs = G.buildDocuments({ ...collect(rows), retrievedAt: NOW.toISOString() });
  const list = orgYear(docs, 'hc-sc', '2025-2026').largest;
  const by = (ref) => list.find((g) => g.ref === ref);
  assert.deepStrictEqual([by('001-2025-2026-Q1-00030').recipient, by('001-2025-2026-Q1-00030').city], [null, null]);
  assert.strictEqual(by('001-2025-2026-Q1-00031').recipient, 'Ottawa, City of');
  assert.strictEqual(by('001-2025-2026-Q1-00032').recipient, 'Canadian Museums Association');
  assert.ok(!JSON.stringify(docs).includes('Peniston'));
  assert.deepStrictEqual(['Peniston, Sandra', 'Côté, Éric', 'Toronto, University of', 'Montréal, École de', 'William Ross'].map(G.looksLikePersonName), [true, true, false, false, false]);
});

test('regression: postal codes written into a recipient name or city are removed; the rest is kept', () => {
  // The two cases of the 2026-12-09 check (Veterans Affairs Canada, Agriculture and Agri-Food Canada), as published.
  const rows = [
    row({ ref_number: '001-2025-2026-Q1-00040', recipient_type: 'N', recipient_legal_name: 'Royal Canadian Legion Havelock Belmont, Branch 389 Havlock, ON K0L 1Z0', recipient_city: 'Havelock', recipient_province: 'ON', agreement_value: '60000' }),
    row({ ref_number: '001-2025-2026-Q1-00041', recipient_type: 'F', recipient_legal_name: 'Viandes Lafrance', recipient_operating_name: 'Viandes Lafrance', recipient_city: 'G9T 5K5', recipient_province: 'QC', agreement_value: '70000' }),
  ];
  const docs = G.buildDocuments({ ...collect(rows), retrievedAt: NOW.toISOString() });
  const list = orgYear(docs, 'hc-sc', '2025-2026').largest;
  const by = (ref) => list.find((g) => g.ref === ref);
  assert.deepStrictEqual([by('001-2025-2026-Q1-00040').recipient, by('001-2025-2026-Q1-00040').city, by('001-2025-2026-Q1-00040').province],
    ['Royal Canadian Legion Havelock Belmont, Branch 389 Havlock, ON', 'Havelock', 'ON']);
  assert.deepStrictEqual([by('001-2025-2026-Q1-00041').recipient, by('001-2025-2026-Q1-00041').city, by('001-2025-2026-Q1-00041').province],
    ['Viandes Lafrance', null, 'QC']);
  assert.strictEqual(yearOf(docs, '2025-2026').value, 130000);
  assert.ok(!/K0L ?1Z0|G9T ?5K5/i.test(JSON.stringify(docs)));
  // Names that only look similar are kept as published.
  assert.deepStrictEqual(['Section K1A', 'Unit 4B2 Holdings'].map(G.withoutPostalCode), ['Section K1A', 'Unit 4B2 Holdings']);
});

test('fiscal year from the reference number, or from the start date when the number has no period', () => {
  const docs = build();
  assert.deepStrictEqual(docs.summary.fiscalYears.map((y) => [y.fy, y.agreements, y.complete]), [['2026-2027', 1, false], ['2025-2026', 6, true], ['2024-2025', 2, true]]);
  const ic = orgYear(docs, 'ic', '2025-2026');
  assert.ok(ic.largest.some((g) => g.ref === 'GC-IC-2025-77' && g.period === null));
  assert.strictEqual(yearOf(docs, '2025-2026').agreementsWithoutPeriod, 1);
  assert.deepStrictEqual(yearOf(docs, '2026-2027').agreementsByQuarter, [{ period: '2026-2027-Q1', agreements: 1 }, { period: '2026-2027-Q2', agreements: 0 }]);
});

test('privacy: individuals are never named and have no city; batch reports are counted but not shown as recipients', () => {
  const docs = build();
  const hc = orgYear(docs, 'hc-sc', '2025-2026');
  const p = hc.largest.find((g) => g.rtype === 'P');
  assert.strictEqual(p.recipient, null);
  assert.strictEqual(p.city, null);
  assert.strictEqual(p.province, 'QC');
  assert.ok(!JSON.stringify(docs).includes('Tremblay'));
  assert.ok(!JSON.stringify(docs).includes('Rimouski'));
  const b = hc.largest.find((g) => g.batch);
  assert.strictEqual(b.recipient, null);
  assert.deepStrictEqual(hc.batch, { agreements: 1, value: 75000 });
  assert.deepStrictEqual(hc.individuals, { agreements: 1, value: 20000 });
  assert.ok(!hc.recipients.top.some((r) => /batch|tremblay/i.test(r.name)));
  const bad = clone(docs); bad.orgDocs[0].data.years.find((x) => x.fy === '2025-2026').largest.find((g) => g.rtype === 'P').recipient = 'Tremblay, Marie';
  assert.ok(G.validateDocuments(bad, SMALL).errors.some((e) => /individual's name or city stored/.test(e)));
});

test('summaries: by department, funding type, recipient type, location, program and recipient add up to the year', () => {
  const docs = build();
  const y = yearOf(docs, '2025-2026');
  assert.strictEqual(y.value, 1200000 + 650000 + 20000 + 75000 + 2000000 + 400000);
  assert.deepStrictEqual(y.byType, { G: 1295000, C: 2650000, O: 400000, none: 0 });
  assert.deepStrictEqual(y.byDepartment.map((d) => [d.org, d.agreements, d.value]), [['ic', 2, 2400000], ['hc-sc', 4, 1945000]]);
  assert.deepStrictEqual(y.byLocation.find((l) => l.code === 'outside'), { code: 'outside', agreements: 1, value: 400000 });
  assert.deepStrictEqual(y.byRecipientType.find((t) => t.code === 'S'), { code: 'S', agreements: 1, value: 650000 });
  assert.strictEqual(y.recipients.top.find((r) => r.name === 'Université Laval' || r.name === 'UNIVERSITE LAVAL').value, 650000, 'names differing only in case and accents are one recipient');
  assert.strictEqual(y.programs[0].name, 'Strategic Innovation Fund');
  assert.strictEqual(y.programs[0].org, 'ic');
  const hc = orgYear(docs, 'hc-sc', '2025-2026');
  assert.strictEqual(hc.programs.find((p) => p.name === 'Health Research').purpose, 'To support communities.');
  assert.deepStrictEqual(y.nilReports, { Q3: ['ic'] });
  assert.deepStrictEqual(yearOf(docs, '2026-2027').nilReports, {}, 'a nil report of a quarter not yet ended is ignored');
  assert.deepStrictEqual(G.validateDocuments(docs, SMALL).errors, []);
});

test('largest agreements: across departments, in parts listed in the summary with their content hash; organization titles', () => {
  const docs = build();
  const y = yearOf(docs, '2025-2026');
  assert.deepStrictEqual(y.largest.parts.map((p) => [p.id, p.size]), [['ca-fed-grants-2025-2026-top-1', 3], ['ca-fed-grants-2025-2026-top-2', 3]]);
  const p1 = docs.topDocs.find((d) => d.id === 'ca-fed-grants-2025-2026-top-1');
  assert.deepStrictEqual(p1.data.agreements.map((g) => [g.org, g.value]), [['ic', 2000000], ['hc-sc', 1200000], ['hc-sc', 650000]]);
  assert.strictEqual(y.largest.parts[0].sha256, G.contentHash(p1.data));
  assert.strictEqual(docs.summary.organizations['hc-sc'].title, 'Health Canada');
  assert.strictEqual(docs.summary.organizations.ic.sha256, G.contentHash(docs.orgDocs.find((d) => d.data.org === 'ic').data));
  assert.strictEqual(G.validateDocuments(docs).errors.some((e) => /only 6 agreements/.test(e)), true, 'real limits need 1,000 agreements a year');
});

test('validation catches totals that do not add up, duplicate agreements and oversized documents', () => {
  const docs = build();
  const b1 = clone(docs); b1.summary.fiscalYears[1].byDepartment[0].value += 1;
  assert.ok(G.validateDocuments(b1, SMALL).errors.some((e) => /departments do not add up/.test(e)));
  const b2 = clone(docs); const l = b2.topDocs[0].data.agreements; l.push(clone(l[0]));
  assert.ok(G.validateDocuments(b2, SMALL).errors.some((e) => /duplicate agreement/.test(e)));
  assert.ok(G.validateDocuments(docs, { ...SMALL, maxDocBytes: 1000 }).errors.some((e) => /bytes/.test(e)));
});

test('organization documents shrink their lists until they fit', () => {
  const rows = [];
  for (let i = 0; i < 300; i += 1) rows.push(row({ ref_number: `001-2025-2026-Q1-${String(i).padStart(5, '0')}`, agreement_value: String(1000 + i), description_en: 'x'.repeat(290) }));
  const src = collect(rows);
  const docs = G.buildDocuments({ ...src, retrievedAt: NOW.toISOString() }, { limits: { targetOrgDocBytes: 60 * 1024 } });
  const d = docs.orgDocs[0].data;
  assert.ok(d.listedPerYear < 300 && d.listedPerYear >= 50, `listed ${d.listedPerYear}`);
  assert.strictEqual(d.years[0].largestOf, 300);
  assert.strictEqual(d.years[0].agreements, 300, 'totals still cover every agreement');
});

test('content hashes ignore timestamps; the plan hash covers every document', () => {
  const a = build();
  const b = G.buildDocuments({ ...collect(), retrievedAt: '2027-01-01T00:00:00.000Z' }, { partSize: 3 });
  assert.strictEqual(G.planHash(G.allDocs(a)), G.planHash(G.allDocs(b)));
  const rows = sourceRows(); rows[2].agreement_value = '1200001';
  assert.notStrictEqual(G.planHash(G.allDocs(build(collect(rows)))), G.planHash(G.allDocs(a)));
});

// ---- CSV and download ------------------------------------------------------------------------------------------------
test('CSV parser: BOM, quoted commas, doubled quotes, line breaks inside quotes, chunks split anywhere; wrong field count refused', () => {
  const text = '﻿a,b,c\r\n1,"x, y","say ""hi"""\n2,"line1\nline2",\n';
  for (const size of [1, 2, 3, 7, 1000]) {
    const out = []; const p = G.csvParser((r) => out.push(r));
    for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size));
    p.end();
    assert.deepStrictEqual(out, [{ a: '1', b: 'x, y', c: 'say "hi"' }, { a: '2', b: 'line1\nline2', c: '' }], `chunk size ${size}`);
  }
  const p = G.csvParser(() => {});
  assert.throws(() => { p.push('a,b\n1,2,3\n'); }, /3 fields, expected 2/);
  const c = G.collectRows({ window: WINDOW, today: TODAY });
  assert.throws(() => { c.push(toCsv([row()], COLUMNS.filter((x) => x !== 'agreement_value'))); }, /missing columns agreement_value/);
});

const POLICY = { idleMs: 200, totalMs: 2000, attempts: 3, retryDelayMs: 1 };
function fakeFetch({ csv, total, totals = null, html = false, short = false, status = 200 }) {
  let apiCalls = 0; let csvCalls = 0;
  const impl = async (url) => {
    if (url === G.SOURCE.countUrl) { const t = totals ? totals[Math.min(apiCalls, totals.length - 1)] : total; apiCalls += 1; return { ok: true, status: 200, json: async () => ({ success: true, result: { total: t } }) }; }
    const body = url === G.SOURCE.nilCsvUrl ? NIL_CSV : csv;
    if (url === G.SOURCE.csvUrl) csvCalls += 1;
    const bytes = Buffer.from(body, 'utf8');
    const headers = new Map([['content-type', html ? 'text/html' : 'text/csv'], ['content-length', String(short ? bytes.length + 10 : bytes.length)]]);
    return {
      ok: status === 200, status, headers: { get: (k) => headers.get(k) || null },
      body: (async function* gen() { for (let i = 0; i < bytes.length; i += 64) yield bytes.subarray(i, i + 64); }()),
    };
  };
  return { impl, calls: () => ({ apiCalls, csvCalls }) };
}

test('download: the CSV must have exactly the rows the data API reports; cut-short files and changes are retried; HTML is refused', async () => {
  const csv = toCsv(sourceRows());
  const ok = fakeFetch({ csv, total: 19 });
  const got = await G.fetchSources({ now: NOW, fetchImpl: ok.impl, policy: POLICY });
  assert.strictEqual(got.stats.sourceRows, 19);
  assert.strictEqual(got.rows.length, 15);
  assert.strictEqual(got.nilRows.length, 3);
  const wrong = fakeFetch({ csv, total: 20 });
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: wrong.impl, policy: POLICY }), /the CSV has 19 rows; the data API reports 20 \(attempt 3 of 3\)/);
  assert.strictEqual(wrong.calls().csvCalls, 3);
  const changing = fakeFetch({ csv, totals: [18, 19, 19, 19] });
  const r2 = await G.fetchSources({ now: NOW, fetchImpl: changing.impl, policy: POLICY });
  assert.strictEqual(r2.stats.apiTotal, 19);
  assert.strictEqual(changing.calls().csvCalls, 2);
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: fakeFetch({ csv, total: 19, short: true }).impl, policy: POLICY }), /received \d+ of \d+ bytes \(attempt 3 of 3\)/);
  const html = fakeFetch({ csv, total: 19, html: true });
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: html.impl, policy: POLICY }), /HTML page instead of data \(attempt 1 of 3\)/);
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: fakeFetch({ csv, total: 19, status: 404 }).impl, policy: POLICY }), /HTTP 404 \(attempt 1 of 3\)/);
});

test('regression: row-count API network failures, 429 and 5xx are retried within the limit; other statuses fail at once', async () => {
  const csv = toCsv(sourceRows());
  // Fails the given row-count calls (1-based) with a network error or an HTTP status; everything else is the normal fake.
  const flaky = (failures) => {
    const base = fakeFetch({ csv, total: 19 }); let countCalls = 0;
    const impl = async (url, opts) => {
      if (url === G.SOURCE.countUrl) {
        countCalls += 1;
        const f = failures[countCalls];
        if (f === 'network') throw new TypeError('fetch failed');
        if (f) return { ok: false, status: f, json: async () => ({}) };
      }
      return base.impl(url, opts);
    };
    return { impl, calls: () => ({ countCalls, ...base.calls() }) };
  };
  const net = flaky({ 1: 'network' });
  assert.strictEqual((await G.fetchSources({ now: NOW, fetchImpl: net.impl, policy: POLICY })).stats.apiTotal, 19);
  const busy = flaky({ 1: 503, 3: 429 }); // before attempt 1, then after the download of attempt 2
  assert.strictEqual((await G.fetchSources({ now: NOW, fetchImpl: busy.impl, policy: POLICY })).stats.sourceRows, 19);
  assert.strictEqual(busy.calls().csvCalls, 2);
  const down = flaky({ 1: 'network', 2: 'network', 3: 'network' });
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: down.impl, policy: POLICY }), /row-count API: fetch failed \(attempt 3 of 3\)/);
  assert.strictEqual(down.calls().csvCalls, 0);
  const missing = flaky({ 1: 404 });
  await assert.rejects(G.fetchSources({ now: NOW, fetchImpl: missing.impl, policy: POLICY }), /row-count API: HTTP 404 \(attempt 1 of 3\)/);
});

test('download: a stalled connection is cut off by the idle timeout', async () => {
  // Like fetch, the body stops with the abort reason when the signal fires.
  const stalled = async (url, { signal }) => ({
    ok: true, status: 200, headers: { get: () => null },
    body: (async function* gen() {
      yield Buffer.from('a,b\n');
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }()),
  });
  const t0 = Date.now();
  await assert.rejects(G.streamCsv('u', { fetchImpl: stalled, onText: () => {}, policy: { idleMs: 50, totalMs: 1000 } }), /no data for 0.05 s/);
  assert.ok(Date.now() - t0 < 900);
});

// ---- update script ---------------------------------------------------------------------------------------------------
const PROFILES_KEY = `${G.COLLECTION}/${O.DOC_ID}`;
const PROFILES = { id: O.DOC_ID, organizations: [{ orgId: 1, openGovOrg: 'hc-sc' }, { orgId: 2, openGovOrg: 'tbs-sct' }, { orgId: 3 }], data_refresh: { managed_by: 'civic-voice-app engine/canada-federal-organizations-update.cjs' } };
function fakeDb(initial = { [PROFILES_KEY]: PROFILES }) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: [] };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads.push(id); const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: (r) => r.get(), create: (r, data) => pending.push(['create', r.key, data]), set: (r, data) => pending.push(['set', r.key, data]) });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key.split('/')[1]]);
      }
    },
  };
}
const SRC = () => collect();
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => SRC(), docLimits: SMALL, ...opts,
});
const ALL_IDS = G.allDocs(G.buildDocuments({ ...collect(), retrievedAt: NOW.toISOString() })).map((d) => d.id);

test('check mode reads the profiles, the summary and each document, and writes nothing; it cross-checks the organization codes', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.ok(r.documents.every((d) => d.action === 'create'));
  assert.strictEqual(db.log.reads.length, 2 + r.documents.length - 1);
  assert.deepStrictEqual(db.log.writes, []);
  assert.deepStrictEqual(r.profiles, { organizations: 3, withCode: 2, withGrants: 1, linkedById: [], grantOrgsNotInProfiles: ['ic (Industry Canada)'] });
  assert.match(r.plan_sha256, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(r.years.map((y) => [y.fy, y.agreements]), [['2026-2027', 1], ['2025-2026', 6], ['2024-2025', 2]]);
});

test('the first import needs the approved plan hash; it then creates only grants documents, the summary last', async () => {
  const db = fakeDb();
  const r1 = await run(db, { write: true });
  assert.strictEqual(r1.status, 'BLOCKED');
  assert.match(r1.error, /first import needs --approved-sha256/);
  const r2 = await run(db, { write: true, approvedSha256: 'f'.repeat(64) });
  assert.strictEqual(r2.status, 'BLOCKED');
  assert.deepStrictEqual(db.log.writes, []);
  const r3 = await run(db, { write: true, approvedSha256: r1.plan_sha256, maxTxBytes: 4000 });
  assert.strictEqual(r3.status, 'CREATED');
  assert.strictEqual(r3.written, r1.documents.length);
  assert.ok(r3.transactions > 2, 'several transactions');
  assert.ok(db.log.writes.every(([op, id]) => op === 'create' && /^ca-fed-grants-/.test(id)));
  assert.deepStrictEqual(db.log.writes.map(([, id]) => id).sort(), [...ALL_IDS].sort());
  assert.strictEqual(db.log.writes[db.log.writes.length - 1][1], G.SUMMARY_ID);
  const s = db.store.get(`${G.COLLECTION}/${G.SUMMARY_ID}`);
  assert.strictEqual(s.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(s.data_refresh.content_sha256, G.contentHash(s));
  assert.deepStrictEqual(db.store.get(PROFILES_KEY), PROFILES, 'the organization profiles document is never written');
});

test('later refreshes read only documents the stored summary does not list, and write only changed ones after backups', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  db.log.writes = []; db.log.reads = [];
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED');
  assert.deepStrictEqual(db.log.reads, [O.DOC_ID, G.SUMMARY_ID], 'unchanged listed documents are not read');
  assert.deepStrictEqual(db.log.writes, []);
  const backups = [];
  const changed = await run(db, {
    write: true, backupWriter: async (a) => { backups.push(a.docId); },
    fetchSources: async () => { const rows = sourceRows(); rows[13].agreement_value = '55000'; return collect(rows); },
  });
  assert.strictEqual(changed.status, 'UPDATED');
  const ids = db.log.writes.map(([, id]) => id);
  assert.deepStrictEqual([...ids].sort(), ['ca-fed-grants-2024-2025-top-1', 'ca-fed-grants-org-ic', G.SUMMARY_ID].sort());
  assert.strictEqual(ids[ids.length - 1], G.SUMMARY_ID);
  assert.deepStrictEqual(backups.sort(), [...ids].sort());
});

test('blocked: an unmanaged document at a target id; a fiscal year disappearing or losing agreements or organizations', async () => {
  const db = fakeDb({ [PROFILES_KEY]: PROFILES, [`${G.COLLECTION}/ca-fed-grants-org-ic`]: { jurisdiction: 'CA', name: 'hand-entered' } });
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /ca-fed-grants-org-ic exists but is not managed/);
  assert.deepStrictEqual(db.log.writes, []);

  const stored = build().summary;
  assert.deepStrictEqual(U.safetyBlocks(stored, build().summary), []);
  const more = clone(stored); more.fiscalYears[1].agreements = 100;
  assert.ok(U.safetyBlocks(more, build().summary).some((m) => /2025-2026: agreements would drop from 100 to 6/.test(m)));
  const orgs = clone(stored); orgs.fiscalYears[1].byDepartment = Array.from({ length: 10 }, (_, i) => ({ org: `o${i}` }));
  assert.ok(U.safetyBlocks(orgs, build().summary).some((m) => /organizations would drop from 10 to 2/.test(m)));
  const gone = clone(stored); gone.fiscalYears.push({ ...gone.fiscalYears[0], fy: '2025-2026x' });
  assert.ok(U.safetyBlocks(gone, build().summary).some((m) => /2025-2026x would disappear/.test(m)));
  const old = clone(stored); old.fiscalYears.push({ ...old.fiscalYears[0], fy: '2023-2024' });
  assert.deepStrictEqual(U.safetyBlocks(old, build().summary), [], 'a year leaving the window is not a loss');
});

test('a source or validation failure stops before Firestore; nothing is read or written', async () => {
  let touched = false;
  const r = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); }, fetchSources: async () => { throw new Error('grants source: HTTP 503 (attempt 3 of 3)'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /HTTP 503/);
  assert.strictEqual(touched, false);
  const r2 = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); }, fetchSources: async () => SRC() });
  assert.strictEqual(r2.status, 'FAILED');
  assert.match(r2.error, /validation failed: .*only 1 agreements/);
  assert.strictEqual(touched, false);
});

test('a document that changes between the comparison and the write is not overwritten', async () => {
  const db = fakeDb();
  const first = await run(db);
  const orig = db.runTransaction;
  db.runTransaction = async (fn) => { db.store.set(`${G.COLLECTION}/${G.SUMMARY_ID}`, { sneaky: true }); return orig(fn); };
  const r = await run(db, { write: true, approvedSha256: first.plan_sha256 });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /appeared after it was compared/);
});

test('transactions group documents by size and count', () => {
  const docs = Array.from({ length: 5 }, (_, i) => ({ id: `d${i}`, data: { x: 'y'.repeat(100) } }));
  assert.deepStrictEqual(U.chunks(docs, 250).map((c) => c.length), [2, 2, 1]);
  assert.deepStrictEqual(U.chunks(docs, 1e6, 2).map((c) => c.length), [2, 2, 1]);
});

test('arguments are strict', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null, sourceDir: null });
  assert.throws(() => U.parseArgs([`--approved-sha256=${'a'.repeat(64)}`]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', '--source-dir=x']), /checks only/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /given twice/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported argument/);
});

test('the workflow is disabled until its variable is set, defaults to check, and never performs the first import', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-grants-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_GRANTS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-grants-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
