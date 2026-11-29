import fs from 'fs';
import path from 'path';
import {
  buildGrantsTransparencyHeadlines,
  buildTransparencyFieldsFromModalDocs,
} from './subnationalTransparencyData';
import prepared from './__fixtures__/grants-ns-qc-2025-26-prepared.json';

// CA-NS "Agriculture Funding" (named recipients, one department) and CA-QC "Government Transfer Spending by Program"
// (program / category level, NO named recipients). The fixture holds the output of the real builders (top 10 records);
// these tests show how the existing grants modal logic presents them, and that jurisdictions WITHOUT the optional
// presentation fields (CA-AB, CA-BC, CA-ON, CA-NB) are unchanged. Pure functions: no Firebase, no rendering.

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');

const run = (id, region) => {
  const doc = prepared[id];
  const fields = buildTransparencyFieldsFromModalDocs({ grantsDoc: doc }, region, false);
  const meta = fields.subnationalGrantsHeadlineMeta;
  const headlines = buildGrantsTransparencyHeadlines({ grants: fields.subnationalGrantsGiven }, meta);
  return { doc, fields, meta, headlines };
};

describe('CA-NS Agriculture Funding', () => {
  const { doc, fields, meta, headlines } = run('CA-NS', 'Nova Scotia');
  test('presentation fields reach the modal', () => {
    expect(meta.uiModalTitle).toBe('Agriculture Funding');
    expect(meta.uiDataLevel).toBe('named_recipients');
    expect(meta.uiTileLabel).toBeNull(); // the tile uses the modal title
    expect(meta.uiRecipientColumn).toBe('Recipient');
    expect(meta.uiScopeNote).toMatch(/Department of Agriculture funding programs only/);
    expect(meta.uiScopeNote).toMatch(/not a list of all provincial grants/);
  });
  test('named recipients with positive amounts are listed', () => {
    expect(fields.subnationalGrantsGiven.length).toBe(10);
    expect(fields.subnationalGrantsGiven[0].recipientName).toBe('Jost Vineyards Ltd');
    expect(fields.subnationalGrantsGiven.every((g) => g.rawAmount > 0 && g.recipientName)).toBe(true);
  });
  test('headline says Agriculture Funding, recipients, fiscal year (never "awards" / Public Accounts)', () => {
    expect(headlines.metrics[0].label).toBe('Agriculture Funding');
    expect(headlines.metrics[0].sub).toBe('FY 2025-2026 · top 100 recipients by amount');
    expect(headlines.metrics[0].value).toBe(doc.fmt_total_top100);
    expect(headlines.metrics[1].label).toBe('Largest recipient');
    expect(JSON.stringify(headlines)).not.toMatch(/Public Accounts|awards/);
  });
  test('period, source and licence attribution are on the document', () => {
    expect(doc.reporting_period).toMatch(/fiscal year 2025-2026/);
    expect(doc.source_url).toMatch(/data\.novascotia\.ca/);
    expect(doc.licence_note).toMatch(/Nova Scotia Open Government Licence/);
    expect(fields.subnationalGrantsReportingPeriod).toBeTruthy();
  });
});

describe('CA-QC Government Transfer Spending by Program', () => {
  const { doc, fields, meta, headlines } = run('CA-QC', 'Quebec');
  test('presentation fields reach the modal', () => {
    expect(meta.uiModalTitle).toBe('Government Transfer Spending by Program');
    expect(meta.uiDataLevel).toBe('program_category');
    expect(meta.uiTileLabel).toBe('Transfer Spending'); // tile label differs from the modal heading
    expect(meta.uiRecipientColumn).toBe('Program');
    expect(meta.uiScopeNote).toMatch(/not named recipients/);
  });
  test('every row is a program, with a ministry and a beneficiary CATEGORY (no recipient wording)', () => {
    const rows = fields.subnationalGrantsGiven;
    expect(rows.length).toBe(10);
    expect(rows.every((g) => g.typeLabel === 'Program')).toBe(true);
    expect(rows.every((g) => /^Largest beneficiary category: /.test(g.purpose))).toBe(true);
    expect(rows[0].dept).toBe('Santé et Services sociaux');
    expect(rows.every((g) => g.date === '2025-2026')).toBe(true);
  });
  test('headline is program level: programs, largest program, fiscal year, actual-results total', () => {
    expect(headlines.metrics[0].label).toBe('Government Transfer Spending by Program');
    expect(headlines.metrics[0].sub).toBe('FY 2025-2026 · top 70 programs by amount');
    expect(headlines.metrics[1].label).toBe('Largest program');
    expect(JSON.stringify(headlines)).not.toMatch(/awards|Largest recipient|Public Accounts \/ Grants/);
  });
  test('the document states the data level and the amount basis', () => {
    expect(doc.reporting_period).toMatch(/fiscal year 2025-2026 \(actual results\), by program/);
    expect(doc.ui_data_level).toBe('program_category');
    expect(doc.licence).toMatch(/CC-BY 4\.0/);
    expect(doc.source_url).toMatch(/donneesquebec\.ca/);
  });
});

describe('jurisdictions without the optional presentation fields are unchanged (CA-AB, CA-BC, CA-ON, CA-NB)', () => {
  const legacyDoc = {
    jurisdiction_id: 'CA-AB',
    modal_label: 'Grants',
    fiscal_year: '2025-2026',
    records_stored: 100,
    total_in_source: 67607,
    fmt_total_top100: '$15.0B',
    data_source: 'Government of Alberta — Grant payments disclosure.',
    records: [{ recipientName: 'ALBERTA HEALTH SERVICES', typeLabel: 'Grant', purpose: 'AHS ACUTE CARE OP', dept: 'HEALTH', fmtAmount: '$6.32B', rawAmount: 6322442256, date: '74 payments' }],
  };
  const fields = buildTransparencyFieldsFromModalDocs({ grantsDoc: legacyDoc }, 'Alberta', false);
  const headlines = buildGrantsTransparencyHeadlines({ grants: fields.subnationalGrantsGiven }, fields.subnationalGrantsHeadlineMeta);
  test('no presentation overrides', () => {
    expect(fields.subnationalGrantsHeadlineMeta.uiModalTitle).toBeNull();
    expect(fields.subnationalGrantsHeadlineMeta.uiTileLabel).toBeNull();
    expect(fields.subnationalGrantsHeadlineMeta.uiRecipientColumn).toBeNull();
    expect(fields.subnationalGrantsHeadlineMeta.uiDataLevel).toBeNull();
  });
  test('headline wording is exactly the existing wording', () => {
    expect(headlines.metrics[0].label).toBe('Public Accounts / Grants');
    expect(headlines.metrics[0].sub).toBe('FY 2025-2026 · top 100 awards by amount');
    expect(headlines.metrics[1].label).toBe('Largest award');
  });
});

describe('App.js wiring (static)', () => {
  const app = read('App.js');
  test('title, tile, subtitle, search placeholder and column header use the optional fields with the old text as fallback', () => {
    expect(app).toMatch(/\{jurisdictionLabel\} — \{item\.subnationalGrantsHeadlineMeta\?\.uiModalTitle \|\| 'Transfer Payments'\}/);
    // The province page itself holds the raw explorer row; the loaded transparency fields live in provinceTransparencyFields
    // (the modals merge them into `item`), so the TILE must read them from there.
    expect(app).toMatch(/<Award className="w-5 h-5" \/>\n\s+\{provinceTransparencyFields\?\.subnationalGrantsHeadlineMeta\?\.uiTileLabel \|\| provinceTransparencyFields\?\.subnationalGrantsHeadlineMeta\?\.uiModalTitle \|\| 'Transfer Payments'\}/);
    expect(app).not.toMatch(/<Award className="w-5 h-5" \/>\n\s+\{item\.subnationalGrantsHeadlineMeta/);
    expect(app).toMatch(/item\.subnationalGrantsHeadlineMeta\?\.uiScopeNote \|\| 'Official transfer payment records'/);
    expect(app).toMatch(/uiDataLevel === 'program_category' \? 'Search by program, ministry, or beneficiary category…' : 'Search by recipient, program, ministry, or type…'/);
    expect(app).toMatch(/\{item\.subnationalGrantsHeadlineMeta\?\.uiRecipientColumn \|\| 'Recipient'\}/);
  });
});
