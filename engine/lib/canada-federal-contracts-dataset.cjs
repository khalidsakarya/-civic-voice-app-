/**
 * Canadian federal contracts (Government Contracts section): build the managed `government_contracts` documents from
 * the Treasury Board of Canada Secretariat's "Proactive Publication - Contracts over $10,000" (open.canada.ca,
 * Open Government Licence - Canada). Deterministic; no AI; nothing here touches Firestore.
 *
 * What one disclosure row is (official schema, https://open.canada.ca/data/en/recombinant-published-schema/contracts.json):
 *   - instrument_type "C"    a contract, or a call-up against a standing offer / supply arrangement;
 *                    "A"    an amendment (amendment_value = the value of that amendment, negative for a decrease;
 *                           contract_value = the total contract value including all amendments so far);
 *                    "SOSA" a standing offer or supply arrangement AGREEMENT (usually no committed value).
 *   - reference_number is unique per disclosure ROW; procurement_id is the contract number. A contract is re-disclosed
 *     each time it is amended, so rows are grouped into contracts (same rules as engine/lib/canada-federal-contracts.cjs:
 *     procurement id + vendor + department, then the two narrow secondary passes documented there).
 *
 * Documents (collection government_contracts, jurisdiction 'CA-FED-CONTRACTS' — never 'CA', see buildContractDoc in
 * canada-federal-contracts.cjs for why):
 *   - ca-fed-contracts-summary                 one per dataset: per fiscal year, the disclosure counts and values by
 *                                              quarter, department, procurement method, commodity type and supplier,
 *                                              computed over EVERY disclosure row of that year;
 *   - ca-fed-contracts-<FY>-<part>             the largest contracts disclosed in that fiscal year (SELECTION_PER_YEAR,
 *                                              PART_SIZE per document), with their amendments disclosed that year.
 *
 * Fiscal years covered: the latest FISCAL_YEARS_IN_WINDOW years with at least one ENDED quarter; only ended quarters
 * are read. Years that leave the window are kept as they were stored (never deleted, never rebuilt).
 */
'use strict';

const crypto = require('crypto');
const C = require('./canada-federal-contracts.cjs');

const COLLECTION = 'government_contracts';
const JURISDICTION = 'CA-FED-CONTRACTS';
const OFFICIAL_SOURCE = 'tbs-proactive-contracts';
const SUMMARY_ID = 'ca-fed-contracts-summary';
const KIND_SUMMARY = 'federal_contracts_summary';
const KIND_PART = 'federal_contracts_selection';
const SELECTION_PER_YEAR = 1000;
const PART_SIZE = 500;
const FISCAL_YEARS_IN_WINDOW = 3;
const TOP_SUPPLIERS = 25;
const CKAN_ACTION = 'https://open.canada.ca/data/en/api/3/action/datastore_search';
const SCHEMA_URL = 'https://open.canada.ca/data/en/recombinant-published-schema/contracts.json';
const SEARCH_URL = 'https://search.open.canada.ca/contracts/';
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const LIMITS = { maxDocBytes: 900 * 1024, minRowsPerEndedQuarter: 1 };

/** Only the fields used; personal fields (buyer name, vendor postal code) are not read. */
const FETCH_FIELDS = ['_id', 'reference_number', 'procurement_id', 'vendor_name', 'contract_date', 'description_en', 'contract_period_start',
  'delivery_date', 'contract_value', 'original_value', 'amendment_value', 'commodity_type', 'country_of_vendor', 'solicitation_procedure',
  'limited_tendering_reason', 'standing_offer_number', 'instrument_type', 'number_of_bids', 'reporting_period', 'owner_org', 'owner_org_title'];

/** Official code labels (English), copied from the published schema (SCHEMA_URL). */
const LABELS = {
  instrument: { C: 'Contract', A: 'Amendment', SOSA: 'Standing Offer or Supply Arrangement Agreement' },
  method: {
    AC: 'Advance Contract Award Notice', OB: 'Competitive – Open Bidding (GETS)', ST: 'Competitive – Selective Tendering',
    TC: 'Competitive – Traditional', TN: 'Non-Competitive',
  },
  commodity: { C: 'Construction', G: 'Good', S: 'Service' },
  limitedTendering: {
    '05': 'No response to bid solicitation', 20: 'Goods purchased on a commodity market', 21: 'Purchases made under exceptionally advantageous conditions',
    22: 'Winner of an architectural design contest',
    23: 'Consulting services regarding matters of a confidential nature (for contracts not covered by CETA, TCA ,WTO-GPA, CPTPP, CKFTA and CUFTA)',
    24: 'Additional construction services (discontinued as of 2022-01-01)', 25: 'New construction services (discontinued as of 2022-01-01)',
    30: 'Work on a property by a contractor according to a warranty or guarantee (for contracts that are only covered by the CFTA)',
    31: 'Work on a leased building or related property performed only by the lessor (for contracts that are only covered by the CFTA)',
    32: 'Subscriptions to newspapers, magazines, or other periodicals (for contracts that are only covered by the CFTA)',
    33: 'Goods regarding matters of a confidential or privileged nature (for contracts that are only covered by the CFTA)',
    71: 'Exclusive rights', 72: 'Prototype purchase', 74: 'Additional deliveries (formerly Interchangeable Parts)', 81: 'Extreme urgency',
    85: 'Low dollar-value (discontinued as of 2022-01-01)', 86: 'Prices and/or sources fixed by government regulations (discontinued as of 2022-01-01)',
    87: 'Government objectives representing best interests/value (discontinued as of 2022-01-01)',
    90: 'Protection of human, animal, or plant Life or health (discontinued as of 2022-01-01)',
  },
};
const COMPETITIVE = ['OB', 'ST', 'TC'];

const SOURCE = {
  name: C.DATASET.name,
  publisher: C.DATASET.publisher,
  datasetUrl: C.DATASET.url,
  resourceId: C.DATASET.resourceId,
  schemaUrl: SCHEMA_URL,
  searchUrl: SEARCH_URL,
};
const LICENCE = { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' };

const round2 = (n) => Math.round(n * 100) / 100;
const str = (v) => { const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : (v == null ? '' : String(v).trim()); return t || null; };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v) => { const t = str(v); return t && DATE_RE.test(t.slice(0, 10)) ? t.slice(0, 10) : null; };
const PERIOD_RE = /^(\d{4})-(\d{4})-Q([1-4])$/;
const FY_RE = /^(\d{4})-(\d{4})$/;

/** "2025-2026-Q1" -> "2025-06-30" (Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar). */
function quarterEnd(period) {
  const m = String(period).match(PERIOD_RE);
  if (!m) throw new Error(`invalid reporting period "${period}"`);
  return { 1: `${m[1]}-06-30`, 2: `${m[1]}-09-30`, 3: `${m[1]}-12-31`, 4: `${m[2]}-03-31` }[m[3]];
}
function fiscalYearOf(d) {
  const y = d.getUTCFullYear();
  return d.getUTCMonth() >= 3 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
const prevFiscalYear = (fy) => { const [a, b] = fy.split('-').map(Number); return `${a - 1}-${b - 1}`; };

/** The fiscal years to read and, for each, its ENDED quarters (newest year first). */
function coverage(now, years = FISCAL_YEARS_IN_WINDOW) {
  const today = now.toISOString().slice(0, 10);
  const out = [];
  let fy = fiscalYearOf(now);
  for (let guard = 0; out.length < years && guard < years + 2; guard += 1, fy = prevFiscalYear(fy)) {
    const periods = C.fiscalYearPeriods(fy).filter((p) => quarterEnd(p) < today);
    if (periods.length) out.push({ fy, periods });
  }
  return out;
}

const partId = (fy, n) => `ca-fed-contracts-${fy}-${n}`;
const fyLabel = (fy) => C.fiscalYearLabels(fy).short;

/** Grouping key helpers (same identity rules as canada-federal-contracts.cjs dedupeLatestDisclosure). */
const pidOf = (r) => String(r.procurement_id || '').trim();
const key1 = (r) => `${pidOf(r)}|${C.normalizeVendor(r.vendor_name)}|${r.owner_org}`;

/**
 * Disclosure rows of one fiscal year -> contracts (each a list of rows, oldest disclosure first) and the rows rejected.
 * Rejected: no reference number, department, procurement id or vendor; or a repeated department + reference number.
 */
function groupContracts(rows) {
  const rejected = { missing_identifier: 0, duplicate_reference: 0, invalid_period: 0 };
  const seenRef = new Set();
  const clean = [];
  for (const r of rows) {
    if (!str(r.reference_number) || !str(r.owner_org) || !pidOf(r) || !str(r.vendor_name)) { rejected.missing_identifier += 1; continue; }
    if (!PERIOD_RE.test(String(r.reporting_period))) { rejected.invalid_period += 1; continue; }
    const rk = `${r.owner_org}|${String(r.reference_number).trim()}`;
    if (seenRef.has(rk)) { rejected.duplicate_reference += 1; continue; }
    seenRef.add(rk);
    clean.push(r);
  }
  // Stage 1: procurement id + vendor + department.
  const g1 = new Map();
  for (const r of clean) { const k = key1(r); if (!g1.has(k)) g1.set(k, []); g1.get(k).push(r); }
  let groups = [...g1.values()].map((list) => list.sort(C.compareDisclosure));
  const latest = (g) => g[g.length - 1];
  // Stage 2: the same contract under a different procurement-id formatting, within one department:
  // vendor + department + positive original value + award date + delivery date (of the latest disclosure).
  const merge = (keyFn, guard = () => true) => {
    const byKey = new Map();
    const out = [];
    for (const g of groups) {
      const k = keyFn(latest(g));
      if (k == null) { out.push(g); continue; }
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(g);
    }
    for (const list of byKey.values()) {
      if (list.length === 1 || !guard(list)) { out.push(...list); continue; }
      out.push(list.flat().sort(C.compareDisclosure));
    }
    return out;
  };
  groups = merge((r) => {
    const ov = C.parseMoney(r.original_value);
    if (!ov || ov <= 0 || !r.contract_date || !r.delivery_date) return null;
    return `${C.normalizeVendor(r.vendor_name)}|${r.owner_org}|${ov}|${r.contract_date}|${r.delivery_date}`;
  });
  // Stage 3: a vendor-name spelling / legal-form variant (same procurement id, department, original value, award date and
  // vendor core), only when every contract in the group was last disclosed in a DIFFERENT reporting period.
  groups = merge((r) => {
    const ov = C.parseMoney(r.original_value);
    const core = C.vendorCore(r.vendor_name);
    if (!pidOf(r) || !ov || ov <= 0 || !r.contract_date || !core) return null;
    return `${pidOf(r)}|${r.owner_org}|${ov}|${r.contract_date}|${core}`;
  }, (list) => new Set(list.map((g) => latest(g).reporting_period)).size === list.length);
  return { groups, rejected, rowsAccepted: clean.length };
}

function contractId(group, used) {
  const f = group[0];
  const base = `c${sha(`${f.owner_org}|${pidOf(f)}|${C.normalizeVendor(f.vendor_name)}`).slice(0, 12)}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

const money = (v) => { const n = C.parseMoney(v); return n == null ? null : round2(n); };
const limitedCodes = (v) => String(v || '').split(/[,;\s]+/).map((s) => s.trim()).filter((s) => s && s !== '00');

function contractRecord(group, id, alsoDisclosedBy) {
  const last = group[group.length - 1];
  const bids = /^\d+$/.test(String(last.number_of_bids || '').trim()) ? Number(last.number_of_bids) : null;
  return {
    id,
    org: last.owner_org,
    vendor: str(last.vendor_name),
    description: str(last.description_en),
    procurementId: pidOf(last),
    reference: String(last.reference_number).trim(),
    period: last.reporting_period,
    disclosures: group.length,
    firstDisclosedAs: group[0].instrument_type || null,
    awardDate: date(last.contract_date),
    startDate: date(last.contract_period_start),
    endDate: date(last.delivery_date),
    originalValue: money(last.original_value),
    totalValue: money(last.contract_value),
    amendments: group.filter((r) => r.instrument_type === 'A').map((r) => ({
      period: r.reporting_period, reference: String(r.reference_number).trim(), value: money(r.amendment_value), totalValue: money(r.contract_value),
    })),
    method: LABELS.method[last.solicitation_procedure] ? last.solicitation_procedure : null,
    limitedTendering: limitedCodes(last.limited_tendering_reason).filter((c) => LABELS.limitedTendering[c]),
    bids,
    standingOffer: str(last.standing_offer_number),
    commodity: LABELS.commodity[last.commodity_type] ? last.commodity_type : null,
    vendorCountry: /^[A-Z]{2}$/.test(String(last.country_of_vendor || '')) ? last.country_of_vendor : null,
    alsoDisclosedBy,
  };
}

const bump = (map, k, field, v = 0) => {
  const t = map.get(k) || { contracts: 0, contractValue: 0, amendments: 0, amendmentValue: 0, standingOffers: 0 };
  if (field === 'contract') { t.contracts += 1; t.contractValue += v; }
  if (field === 'amendment') { t.amendments += 1; t.amendmentValue += v; }
  if (field === 'sosa') t.standingOffers += 1;
  map.set(k, t);
};
const finish = (t) => ({ contracts: t.contracts, contractValue: round2(t.contractValue), amendments: t.amendments, amendmentValue: round2(t.amendmentValue), standingOffers: t.standingOffers });

/**
 * One fiscal year: its summary entry and its selection parts.
 * @param {{ fy: string, periods: { period: string, rows: any[] }[] }} year
 */
function buildYear(year, { selectionSize = SELECTION_PER_YEAR, partSize = PART_SIZE, topSuppliers = TOP_SUPPLIERS } = {}) {
  const all = year.periods.flatMap((p) => p.rows.filter((r) => r.reporting_period === p.period));
  const strays = year.periods.reduce((n, p) => n + p.rows.filter((r) => r.reporting_period !== p.period).length, 0);
  const { groups, rejected, rowsAccepted } = groupContracts(all);
  const deptNames = {};
  all.forEach((r) => { const n = C.englishPart(r.owner_org_title); if (r.owner_org && n) deptNames[r.owner_org] = n; });

  const rows = { total: rowsAccepted, contracts: 0, amendments: 0, standingOffers: 0, other: 0 };
  const byQuarter = new Map(year.periods.map((p) => [p.period, null]));
  const qMap = new Map(); const dMap = new Map(); const mMap = new Map(); const cMap = new Map();
  const suppliers = new Map();
  let contractCount = 0; let contractValue = 0; let rereported = 0;
  let amendmentCount = 0; let amendmentNet = 0; let increases = 0; let decreases = 0; let amendmentNoValue = 0;
  let sosaCount = 0;
  const supplier = (r) => {
    const k = C.normalizeVendor(r.vendor_name);
    const s = suppliers.get(k) || { names: new Map(), contracts: 0, value: 0 };
    const nm = str(r.vendor_name); s.names.set(nm, (s.names.get(nm) || 0) + 1);
    suppliers.set(k, s);
    return s;
  };
  for (const g of groups) {
    let firstCPeriod = null;
    for (const r of g) {
      const t = r.instrument_type;
      if (t === 'C') {
        rows.contracts += 1;
        // The same contract disclosed again as a contract in a LATER quarter is a re-disclosure: counted once. Several
        // contract rows of one quarter are counted as disclosed.
        if (firstCPeriod && r.reporting_period > firstCPeriod) { rereported += 1; continue; }
        if (!firstCPeriod) firstCPeriod = r.reporting_period;
        const v = C.parseMoney(r.contract_value) || 0;
        contractCount += 1; contractValue += v;
        bump(qMap, r.reporting_period, 'contract', v); bump(dMap, r.owner_org, 'contract', v);
        const m = LABELS.method[r.solicitation_procedure] ? r.solicitation_procedure : 'none';
        const mm = mMap.get(m) || { count: 0, value: 0 }; mm.count += 1; mm.value += v; mMap.set(m, mm);
        const c = LABELS.commodity[r.commodity_type] ? r.commodity_type : 'none';
        const cc = cMap.get(c) || { count: 0, value: 0 }; cc.count += 1; cc.value += v; cMap.set(c, cc);
        const s = supplier(r); s.contracts += 1; s.value += v;
      } else if (t === 'A') {
        rows.amendments += 1;
        const v = C.parseMoney(r.amendment_value);
        amendmentCount += 1;
        if (v == null) { amendmentNoValue += 1; continue; }
        amendmentNet += v; if (v > 0) increases += v; else decreases += v;
        bump(qMap, r.reporting_period, 'amendment', v); bump(dMap, r.owner_org, 'amendment', v);
        supplier(r).value += v;
      } else if (t === 'SOSA') {
        rows.standingOffers += 1; sosaCount += 1;
        bump(qMap, r.reporting_period, 'sosa'); bump(dMap, r.owner_org, 'sosa');
      } else {
        rows.other += 1;
      }
    }
  }

  // Same procurement id + vendor core + award date disclosed by more than one department: flagged, never merged.
  const crossKey = (g) => { const r = g[g.length - 1]; const core = C.vendorCore(r.vendor_name); return pidOf(r) && core && r.contract_date ? `${pidOf(r)}|${core}|${r.contract_date}` : null; };
  const orgsByCross = new Map();
  groups.forEach((g) => { const k = crossKey(g); if (!k) return; if (!orgsByCross.has(k)) orgsByCross.set(k, new Set()); orgsByCross.get(k).add(g[0].owner_org); });
  const used = new Set();
  const ids = new Map(groups.map((g) => [g, contractId(g, used)]));
  const also = (g) => { const k = crossKey(g); const s = k ? orgsByCross.get(k) : null; return s && s.size > 1 ? [...s].filter((o) => o !== g[0].owner_org).sort() : []; };
  const crossDepartment = groups.filter((g) => also(g).length).length;

  // Selection: the largest contracts by their latest disclosed total value in this year (positive values only).
  const ranked = groups
    .map((g) => ({ g, v: C.parseMoney(g[g.length - 1].contract_value) }))
    .filter((x) => x.v != null && x.v > 0)
    .sort((a, b) => b.v - a.v || C.compareDisclosure(b.g[b.g.length - 1], a.g[a.g.length - 1]) || (ids.get(a.g) < ids.get(b.g) ? -1 : 1))
    .slice(0, selectionSize);
  const selected = ranked.map((x, i) => ({ rank: i + 1, ...contractRecord(x.g, ids.get(x.g), also(x.g)) }));
  const parts = [];
  for (let i = 0; i < selected.length; i += partSize) parts.push(selected.slice(i, i + partSize));

  const supplierList = [...suppliers.values()].map((s) => ({
    name: [...s.names.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0], contracts: s.contracts, value: round2(s.value),
  }));
  const disclosedValue = round2(contractValue + amendmentNet);
  supplierList.sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : 1));
  const top = supplierList.slice(0, topSuppliers);
  const share = (v) => (disclosedValue > 0 ? Math.round((v / disclosedValue) * 10000) / 10000 : null);

  const entry = {
    fy: year.fy,
    label: fyLabel(year.fy),
    quarters: year.periods.map((p) => ({ period: p.period, rows: p.rows.filter((r) => r.reporting_period === p.period).length })),
    complete: year.periods.length === 4,
    rows: { ...rows, rejected, outOfPeriod: strays },
    contracts: { count: contractCount, value: round2(contractValue), reReported: rereported },
    amendments: { count: amendmentCount, netValue: round2(amendmentNet), increases: round2(increases), decreases: round2(decreases), withoutValue: amendmentNoValue },
    standingOffers: { count: sosaCount },
    disclosedValue,
    distinctContracts: groups.length,
    crossDepartmentContracts: crossDepartment,
    byQuarter: [...byQuarter.keys()].map((p) => ({ period: p, ...finish(qMap.get(p) || { contracts: 0, contractValue: 0, amendments: 0, amendmentValue: 0, standingOffers: 0 }) })),
    byDepartment: [...dMap.entries()].map(([org, t]) => ({ org, ...finish(t) }))
      .sort((a, b) => (b.contractValue + b.amendmentValue) - (a.contractValue + a.amendmentValue) || (a.org < b.org ? -1 : 1)),
    byMethod: [...mMap.entries()].map(([code, t]) => ({ code, count: t.count, value: round2(t.value) })).sort((a, b) => b.value - a.value),
    byCommodity: [...cMap.entries()].map(([code, t]) => ({ code, count: t.count, value: round2(t.value) })).sort((a, b) => b.value - a.value),
    suppliers: {
      distinct: supplierList.length,
      top: top.map((s) => ({ ...s, share: share(s.value) })),
      top10Share: share(supplierList.slice(0, 10).reduce((n, s) => n + s.value, 0)),
    },
    selection: {
      size: selected.length,
      smallestValue: selected.length ? selected[selected.length - 1].totalValue : null,
      parts: parts.map((p, i) => ({ id: partId(year.fy, i + 1), size: p.length, sha256: null })),
    },
  };
  return { entry, parts, deptNames };
}

const hashFields = (doc) => Object.fromEntries(Object.keys(doc).filter((k) => !VOLATILE_FIELDS.includes(k)).sort().map((k) => [k, doc[k]]));
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
}
/** SHA-256 of a document without its volatile fields (timestamps and refresh provenance). */
const contentHash = (doc) => sha(JSON.stringify(canonical(hashFields(doc))));

/**
 * All documents for the fiscal years read now, plus the stored summary entries of years outside the window (kept as
 * stored). Returns { summary, parts: [{ id, data }] }.
 */
function buildDocuments({ years, retrievedAt, storedSummary = null, options = {} }) {
  const built = years.map((y) => ({ y, ...buildYear(y, options) }));
  const partDocs = [];
  for (const b of built) {
    b.parts.forEach((contracts, i) => {
      const id = partId(b.y.fy, i + 1);
      const data = {
        id, jurisdiction: JURISDICTION, country: 'CA', officialSource: OFFICIAL_SOURCE, kind: KIND_PART,
        fiscalYear: b.y.fy, part: i + 1, parts: b.parts.length, firstRank: contracts[0].rank, lastRank: contracts[contracts.length - 1].rank,
        contracts, source: { ...SOURCE }, licence: { ...LICENCE }, data_source_retrieved_at: retrievedAt, last_updated: retrievedAt,
      };
      b.entry.selection.parts[i].sha256 = contentHash(data);
      partDocs.push({ id, data });
    });
  }
  const fresh = new Set(built.map((b) => b.y.fy));
  const kept = storedSummary && Array.isArray(storedSummary.fiscalYears) ? storedSummary.fiscalYears.filter((e) => e && FY_RE.test(e.fy) && !fresh.has(e.fy)) : [];
  const fiscalYears = [...built.map((b) => b.entry), ...kept].sort((a, b) => (a.fy < b.fy ? 1 : -1));
  const departments = { ...(storedSummary && storedSummary.departments ? storedSummary.departments : {}) };
  built.forEach((b) => Object.assign(departments, b.deptNames));
  const summary = {
    id: SUMMARY_ID, jurisdiction: JURISDICTION, country: 'CA', officialSource: OFFICIAL_SOURCE, kind: KIND_SUMMARY,
    fiscalYears,
    keptFromEarlierRuns: kept.map((e) => e.fy),
    departments: Object.fromEntries(Object.keys(departments).sort().map((k) => [k, departments[k]])),
    labels: LABELS, competitiveMethods: COMPETITIVE,
    selectionPerYear: options.selectionSize || SELECTION_PER_YEAR,
    source: { ...SOURCE }, licence: { ...LICENCE }, data_source_retrieved_at: retrievedAt, last_updated: retrievedAt,
  };
  return { summary, parts: partDocs };
}

/** Plan hash: SHA-256 of the sorted "<doc id>:<content SHA-256>" lines of every document built. */
function planHash(docs) {
  return sha(docs.map((d) => `${d.id}:${contentHash(d.data)}`).sort().join('\n'));
}

function validateDocuments({ summary, parts }, limits = LIMITS) {
  const errors = [];
  const bytes = (d) => Buffer.byteLength(JSON.stringify(d));
  if (summary.id !== SUMMARY_ID || summary.jurisdiction !== JURISDICTION) errors.push('summary identity');
  if (bytes(summary) > limits.maxDocBytes) errors.push(`summary is ${bytes(summary)} bytes`);
  if (!summary.fiscalYears.length) errors.push('no fiscal year');
  const partIds = new Set(parts.map((p) => p.id));
  for (const e of summary.fiscalYears) {
    if (!FY_RE.test(e.fy)) errors.push(`fiscal year ${e.fy}`);
    if (e.quarters.some((q) => !PERIOD_RE.test(q.period) || !q.period.startsWith(e.fy))) errors.push(`${e.fy}: quarter outside the year`);
    if (!summary.keptFromEarlierRuns.includes(e.fy) && e.selection.parts.some((p) => !partIds.has(p.id))) errors.push(`${e.fy}: missing selection part`);
  }
  const seenIds = new Set();
  for (const { id, data } of parts) {
    if (data.jurisdiction !== JURISDICTION || data.id !== id) errors.push(`${id}: identity`);
    if (bytes(data) > limits.maxDocBytes) errors.push(`${id}: ${bytes(data)} bytes`);
    for (const c of data.contracts) {
      const at = `${id} ${c.id}`;
      if (seenIds.has(`${data.fiscalYear}|${c.id}`)) errors.push(`${at}: duplicate contract id`);
      seenIds.add(`${data.fiscalYear}|${c.id}`);
      if (!c.org || !c.vendor || !c.procurementId || !c.reference) errors.push(`${at}: missing identifier`);
      if (!(c.totalValue > 0)) errors.push(`${at}: total value`);
      if (!PERIOD_RE.test(c.period) || !c.period.startsWith(data.fiscalYear)) errors.push(`${at}: period`);
    }
  }
  return { errors };
}

/** Changed documents between stored and fresh: create | update | unchanged per id. Pure. */
function decide(stored, fresh) {
  if (!stored) return 'create';
  return contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update';
}

const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

/**
 * Network limits for one datastore page. Each attempt (request AND reading the body) is cut off after timeoutMs; a
 * timeout, a network error, HTTP 429 or HTTP 5xx is retried after retryDelayMs * 2^(attempt-1); anything else (another
 * HTTP status, a body that is not JSON) fails at once. Worst case for one page: 3 x 90 s + 2 s + 4 s, then the run fails.
 */
const FETCH_POLICY = { timeoutMs: 90 * 1000, attempts: 3, retryDelayMs: 2000 };
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** One attempt: the timeout covers the response AND its body, even for a fetch that ignores the abort signal. */
async function attemptJson(url, fetchImpl, timeoutMs) {
  const ac = new AbortController();
  let timer;
  const timedOut = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`no complete answer within ${timeoutMs / 1000} s`);
      e.retryable = true;
      ac.abort(e);
      reject(e);
    }, timeoutMs);
  });
  const work = (async () => {
    let r;
    try {
      r = await fetchImpl(url, { headers: { 'user-agent': 'civic-voice-canada data refresh' }, signal: ac.signal });
    } catch (err) {
      // fetch rejects only on network failure (DNS, reset, TLS, abort): always worth another attempt.
      const e = new Error(`network error: ${(err && err.message) || err}${err && err.cause && err.cause.code ? ` (${err.cause.code})` : ''}`);
      e.retryable = true;
      throw e;
    }
    if (!r.ok) {
      const e = new Error(`HTTP ${r.status}`);
      e.retryable = r.status === 429 || r.status >= 500;
      throw e;
    }
    try {
      return await r.json();
    } catch (err) {
      // A connection dropped while reading is a network error; a complete body that is not JSON is not.
      const e = new Error(`${err instanceof SyntaxError ? 'invalid JSON' : 'network error while reading'}: ${(err && err.message) || err}`);
      e.retryable = !(err instanceof SyntaxError);
      throw e;
    }
  })();
  work.catch(() => {}); // the timeout may win the race; the late rejection is expected
  try {
    return await Promise.race([work, timedOut]);
  } finally {
    clearTimeout(timer);
    ac.abort(); // releases the connection of an unread error body; no effect once the body has been read
  }
}

async function getJson(url, fetchImpl, { timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, log = () => {}, label = url } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await attemptJson(url, fetchImpl, timeoutMs);
    } catch (err) {
      if (!err.retryable || attempt >= attempts) {
        throw new Error(`${label}: ${err.message} (attempt ${attempt} of ${attempts}${err.retryable ? '' : ', not retried'})`);
      }
      const wait = retryDelayMs * 2 ** (attempt - 1);
      log(`${label}: ${err.message}; retrying in ${wait / 1000} s (attempt ${attempt + 1} of ${attempts})`);
      await sleep(wait);
    }
  }
}

/** Every row of one reporting period (the API caps a page at 1,000 rows; pages until the reported total). */
async function fetchPeriodRows(period, { fetchImpl = globalThis.fetch, pageSize = 1000, log = () => {}, policy = {} } = {}) {
  const rows = [];
  let total = null;
  for (let guard = 0; guard < 1000; guard += 1) {
    const u = new URL(CKAN_ACTION);
    u.searchParams.set('resource_id', C.DATASET.resourceId);
    u.searchParams.set('limit', String(pageSize));
    u.searchParams.set('offset', String(rows.length));
    u.searchParams.set('fields', FETCH_FIELDS.join(','));
    u.searchParams.set('filters', JSON.stringify({ reporting_period: period }));
    u.searchParams.set('sort', '_id asc');
    const j = await getJson(u.toString(), fetchImpl, { ...policy, log, label: `${period} rows from ${rows.length}` });
    if (!j || !j.success || !j.result || !Array.isArray(j.result.records)) throw new Error(`${period}: the source did not answer successfully`);
    total = j.result.total;
    rows.push(...j.result.records);
    if (!j.result.records.length || rows.length >= total) break;
  }
  if (rows.length !== total) throw new Error(`${period}: received ${rows.length} of ${total} rows`);
  log(`${period}: ${rows.length} rows`);
  return rows;
}

/** Downloads the ended quarters of the covered fiscal years. Any failure throws (the stored documents are kept). */
async function fetchSources({ now, years = FISCAL_YEARS_IN_WINDOW, fetchImpl = globalThis.fetch, log = () => {}, policy = {} }) {
  const cov = coverage(now, years);
  const out = [];
  for (const y of cov) {
    const periods = [];
    for (const period of y.periods) periods.push({ period, rows: await fetchPeriodRows(period, { fetchImpl, log, policy }) });
    out.push({ fy: y.fy, periods });
  }
  return out;
}

module.exports = {
  COLLECTION, JURISDICTION, OFFICIAL_SOURCE, SUMMARY_ID, KIND_SUMMARY, KIND_PART, SELECTION_PER_YEAR, PART_SIZE, FISCAL_YEARS_IN_WINDOW,
  FETCH_FIELDS, LABELS, COMPETITIVE, SOURCE, LICENCE, VOLATILE_FIELDS, LIMITS, FETCH_POLICY,
  quarterEnd, fiscalYearOf, coverage, partId, groupContracts, buildYear, buildDocuments, contentHash, planHash, validateDocuments, decide,
  isManaged, fetchPeriodRows, fetchSources,
};
