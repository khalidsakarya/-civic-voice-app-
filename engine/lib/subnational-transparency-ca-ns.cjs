/**
 * CA-NS (Nova Scotia) — official economic sources.
 *
 * unemployment  → subnational_economic_social_stats/CA-NS
 * CRA Charities → subnational_tax_exempt_entities/CA-NS
 * NS Grants     → subnational_grants/CA-NS — PARTIAL, see buildGrants() note.
 */

'use strict';

const {
  MAX_RECORDS,
  INDUSTRY_BADGE,
  trim,
  fmtCompact,
  parseMoneyish,
  fetchText,
  fetchJson,
  parseCsv,
} = require('./subnational-transparency-shared.cjs');
const {
  statcanProvincialUnemployment,
  STATCAN_CA_COORD,
} = require('./subnational-unemployment-monthly.cjs');

const JURISDICTION_ID = 'CA-NS';

// Statistics Canada Table 14-10-0287-01 — Nova Scotia geography dimension = 4
const STATCAN_NS_COORD = '4.7.1.1.1.1.0.0.0.0';

// Nova Scotia Open Data Portal (Socrata) base
const NS_SOCRATA_DOMAIN = 'data.novascotia.ca';
const NS_SOCRATA_CATALOG = 'https://api.us.socrata.com/api/catalog/v1';

const SOURCES = {
  unemployment: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701',
  // CRA Charities — same package as all provinces, filtered to NS
  charities: 'https://open.canada.ca/data/en/dataset/51c68b86-33f0-46fe-9b51-0a786d0088f5',
  charitiesCkanPkg:
    'https://open.canada.ca/data/api/3/action/package_show?id=51c68b86-33f0-46fe-9b51-0a786d0088f5',
  // Nova Scotia's Department of Agriculture funding-by-recipient dataset — the
  // most substantial, actively-maintained, named-recipient grants dataset found
  // on data.novascotia.ca. See buildGrants() for why this is used and why it is
  // NOT a comprehensive whole-of-government source.
  agricultureFundingDataset: 'https://data.novascotia.ca/Business-and-Industry/Agriculture-Funding-Programs-Details/jv92-pedy',
  agricultureFundingSodaCsv: 'https://data.novascotia.ca/resource/jv92-pedy.csv',
};

// ─── Economic (Statistics Canada LFS unemployment) ────────────────────────────

async function buildEconomic() {
  const out = {
    jurisdiction_id: JURISDICTION_ID,
    reporting_period: 'Monthly provincial unemployment (Statistics Canada LFS)',
  };
  const notes = [];

  try {
    const unemp = await statcanProvincialUnemployment(
      STATCAN_NS_COORD,
      STATCAN_CA_COORD,
      'Nova Scotia',
      'CA Average',
      24,
    );
    if (unemp) Object.assign(out, unemp);
  } catch (err) {
    notes.push(`unemployment: ${err.message}`);
  }

  out.data_status = { notes };
  return out;
}

// ─── Tax / Charities (CRA Charities Registry) ─────────────────────────────────

/** Map CRA category-of-activity text to existing INDUSTRY_BADGE keys. */
function industryFromCraCat(category) {
  const c = trim(category).toLowerCase();
  if (/educ/i.test(c)) return { label: 'Education', color: INDUSTRY_BADGE.Education };
  if (/health|santé|sante|medical/i.test(c)) return { label: 'Health', color: INDUSTRY_BADGE.Health };
  if (/relig/i.test(c)) return { label: 'Religion', color: INDUSTRY_BADGE.Religion };
  if (/environ/i.test(c)) return { label: 'Environment', color: INDUSTRY_BADGE.Environment };
  if (/art|cultur/i.test(c)) return { label: 'Arts/Culture', color: INDUSTRY_BADGE['Arts/Culture'] };
  if (/service|human|social|welfare|community/i.test(c))
    return { label: 'Human Services', color: INDUSTRY_BADGE['Human Services'] };
  return { label: 'Other', color: INDUSTRY_BADGE.Other };
}

/**
 * SUPERSEDED (2026-10-26). The original builder read CRA package 51c68b86-… ("1998 List of charities"), kept the
 * first 100 rows in file order and stored rawValue 0 as a placeholder. It now delegates to the shared CRA 2024
 * module (engine/lib/cra-list-of-charities-2024.cjs), so no script that calls it can restore the obsolete data.
 */
async function buildTax(opts = {}) {
  // eslint-disable-next-line global-require
  return require('./cra-list-of-charities-2024.cjs').buildCharitiesDoc({ jurisdictionId: 'CA-NS', ...opts });
}

// ─── Grants — PARTIAL (single-department dataset) ─────────────────────────────

/**
 * Nova Scotia has no CKAN-based open data portal — it runs a Socrata-powered
 * open data platform (data.novascotia.ca, ~1,277 datasets), a different
 * platform than BC/AB/Québec's CKAN portals.
 *
 * A thorough search of the Nova Scotia Socrata catalog (search API scoped to
 * domains=data.novascotia.ca, plus browsing category facets) found NO
 * comprehensive, whole-of-government grants/payments/public-accounts dataset
 * comparable to BC's supplier payments, Alberta's grant disclosure, Ontario's
 * detailed schedule of payments, or even Québec's category-level Public
 * Accounts Volume 2. Search terms tried: "grants payments", "public accounts",
 * "transfer payments", "supplier payments", "vendor payments", "expenditure",
 * "detailed schedule of payments", "proactive disclosure", "disclosure of
 * contracts", "sunshine list", "salary disclosure", "compensation disclosure",
 * "public accounts volume" — none returned a comprehensive government-wide
 * payments/grants dataset.
 *
 * What DOES exist is a set of narrow, single-program grant-recipient datasets,
 * each covering only one department's funding program(s):
 *   - Agriculture Funding Programs Details (jv92-pedy) — Department of
 *     Agriculture, 6,324 rows, real recipient names + payment amounts,
 *     actively maintained (a separate id, hp9q-92dp, is an [ARCHIVED] older
 *     version and was not used).
 *   - Nova Scotia Mineral Resources Development Fund (MRDF) Grant Recipients
 *     (iz26-kkmn) — Natural Resources, mining-sector grants only.
 *   - Age-Friendly Communities Grant Funding Recipients (izys-5emb) — single
 *     grant program.
 *   - Applicants and Recipients of Small Business Impact Grant / Small
 *     Business Reopening and Support Grant (xaty-cfpq) — one-time COVID-era
 *     programs.
 *   - Operating Grant Assistance to University and NSCC (jivi-kv67) —
 *     post-secondary institutional operating grants only.
 *
 * Decision (2026-11-29): the Agriculture Funding dataset is approved for Canadian v1 and is published as
 * "Agriculture Funding" (single department, not all provincial grants); see buildGrants() below.
 */
/**
 * "Agriculture Funding" (Nova Scotia Department of Agriculture) — approved for Canadian v1 (2026-11-29) as a
 * SINGLE-DEPARTMENT dataset, shown as "Agriculture Funding", NOT as comprehensive provincial grants.
 *
 * Source: data.novascotia.ca (Socrata) "Agriculture Funding Programs Details" (jv92-pedy), named recipients and
 * payment amounts, Nova Scotia Open Government Licence. The dataset holds one row per payment; this builder keeps the
 * LATEST fiscal year in the file, sums the rows for the same recipient and program, and stores the top MAX_RECORDS by
 * amount. Rows with no recipient name or a non-positive amount are excluded (counted in the document).
 *
 * Other narrow Nova Scotia recipient datasets (mineral resources, age-friendly communities, small-business grants,
 * university operating grants) are intentionally NOT combined here; that remains a separate product decision.
 */
const NS_ORG_WORDS = /\b(ltd|limited|inc|incorporated|corp|corporation|co|farm|farms|farming|society|association|assoc|winery|vineyard|vineyards|orchard|orchards|growers|producers|cooperative|co-op|council|federation|institute|university|college|company|holdings|enterprises|apiary|apiaries|nursery|greenhouse|greenhouses|dairy|poultry|berries|bees|fur|sod|market|packers|processing|foods|brewing|cidery|distillery|estate|estates|acres|ranch|group|ns|nova scotia)\b/i;

/** Heuristic only: how many stored names look like an individual's name (First Last), for the privacy note. */
function looksLikeIndividual(name) {
  const n = trim(name);
  if (!n || NS_ORG_WORDS.test(n) || /[&0-9]/.test(n)) return false;
  return /^[A-ZÀ-Ý][a-zà-ÿ'’.-]+(?: [A-ZÀ-Ý][a-zà-ÿ'’.-]+){1,2}$/.test(n);
}

async function buildGrants() {
  const csvText = await fetchText(SOURCES.agricultureFundingSodaCsv + '?$limit=50000', 20 * 1024 * 1024);
  const { headers, rows } = parseCsv(csvText);

  const deptCol = headers.find((h) => /^department$/i.test(trim(h))) || headers[0];
  const divisionCol = headers.find((h) => /^division$/i.test(trim(h)));
  const programCol = headers.find((h) => /program.name/i.test(trim(h)));
  const clientCol = headers.find((h) => /client.name/i.test(trim(h)));
  const amountCol = headers.find((h) => /payment.amount/i.test(trim(h)));
  const yearCol = headers.find((h) => /fiscal.year/i.test(trim(h)));

  if (!clientCol || !amountCol || !yearCol) {
    throw new Error(
      `NS Agriculture Funding CSV: expected columns not found. Headers: ${headers.join(', ')}. ` +
      `Source: ${SOURCES.agricultureFundingSodaCsv}`,
    );
  }

  const years = [...new Set(rows.map((r) => trim(r[yearCol])).filter((y) => /^\d{4}-\d{4}$/.test(y)))].sort();
  if (!years.length) throw new Error('NS Agriculture Funding CSV: no fiscal_year values of the form YYYY-YYYY found.');
  const latestFy = years[years.length - 1];

  const totalRows = rows.length;
  const fyRows = rows.filter((r) => trim(r[yearCol]) === latestFy);
  const withClient = fyRows.filter((r) => trim(r[clientCol]));
  const blankClientCount = fyRows.length - withClient.length;

  // One entry per recipient + program (rows are payments; a few recipients have more than one row per program).
  const groups = new Map();
  let nonPositiveCount = 0;
  for (const row of withClient) {
    const amt = parseMoneyish(row[amountCol] || '');
    if (!(amt > 0)) { nonPositiveCount += 1; continue; }
    const client = trim(row[clientCol]);
    const program = (programCol && trim(row[programCol])) || 'Agriculture Funding Program';
    const key = `${client}\u0000${program}`;
    const g = groups.get(key) || { client, program, amount: 0, payments: 0 };
    g.amount += amt;
    g.payments += 1;
    groups.set(key, g);
  }
  const all = [...groups.values()].sort((a, b) => b.amount - a.amount || a.client.localeCompare(b.client));
  const fyTotalRaw = all.reduce((s, g) => s + g.amount, 0);

  const top = all.slice(0, MAX_RECORDS);
  let totalRaw = 0;
  const records = top.map((g) => {
    totalRaw += g.amount;
    return {
      recipientName: g.client,
      typeLabel: 'Funding',
      typeColor: 'bg-green-100 text-green-700',
      purpose: g.program,
      dept: 'Agriculture',
      fmtAmount: fmtCompact(g.amount),
      rawAmount: Math.round(g.amount * 100) / 100,
      date: latestFy,
    };
  });

  const individualsInTop = top.filter((g) => looksLikeIndividual(g.client)).length;
  const warnings = [
    'SCOPE: Nova Scotia Department of Agriculture funding programs ONLY. Must be displayed as "Agriculture Funding", ' +
    'never as comprehensive provincial grants.',
  ];
  if (blankClientCount > 0) warnings.push(`${blankClientCount} row(s) had no recipient name and were excluded.`);
  if (nonPositiveCount > 0) warnings.push(`${nonPositiveCount} row(s) had a zero or negative amount and were excluded.`);
  warnings.push(
    `PRIVACY NOTE: the source publishes recipient names exactly as the Province does, including some individuals ` +
    `(farmers). A name-pattern heuristic flags ${individualsInTop} of the ${top.length} stored records as possibly ` +
    `individuals (not verified). Reviewer decision: keep as published, or show organizations only.`,
  );

  return {
    jurisdiction_id: JURISDICTION_ID,
    fiscal_year: latestFy,
    modal_label: 'Agriculture Funding',
    ui_modal_title: 'Agriculture Funding',
    ui_recipient_column: 'Recipient',
    ui_data_level: 'named_recipients',
    ui_scope_note: 'Nova Scotia Department of Agriculture funding programs only. This is not a list of all provincial grants.',
    reporting_period: `Nova Scotia Department of Agriculture — Agriculture Funding Programs, fiscal year ${latestFy}`,
    data_source: 'Government of Nova Scotia — Department of Agriculture — Agriculture Funding Programs Details. Nova Scotia Open Government Licence.',
    data_source_scope_note: 'Department of Agriculture funding programs only — not a whole-of-government dataset.',
    source_url: SOURCES.agricultureFundingDataset,
    resource_url: SOURCES.agricultureFundingSodaCsv,
    licence: 'Nova Scotia Open Government Licence',
    licence_url: 'http://novascotia.ca/opendata/licence.asp',
    licence_note: 'Contains information licensed under the Nova Scotia Open Government Licence. Source: Government of Nova Scotia, Department of Agriculture.',
    note: `Top ${records.length} Nova Scotia Department of Agriculture funding recipients for fiscal year ${latestFy}, by amount ` +
      '(payments to the same recipient and program are added together). Single-department dataset, not all provincial grants.',
    total_rows_in_source: totalRows,
    rows_in_fiscal_year: fyRows.length,
    total_in_source: all.length,
    blank_recipient_rows_excluded: blankClientCount,
    non_positive_rows_excluded: nonPositiveCount,
    total_after_filter: all.length,
    records_stored: records.length,
    total_raw_top100: totalRaw,
    fmt_total_top100: fmtCompact(totalRaw),
    total_raw_fiscal_year: Math.round(fyTotalRaw * 100) / 100,
    fmt_total_fiscal_year: fmtCompact(fyTotalRaw),
    fiscal_years_in_source: years,
    detected_columns: {
      department: deptCol || null,
      division: divisionCol || null,
      program: programCol || null,
      recipient: clientCol || null,
      amount: amountCol || null,
      fiscal_year: yearCol || null,
    },
    all_headers: headers.slice(0, 30),
    raw_first_rows: rows.slice(0, 5).map((r) => Object.fromEntries(
      headers.map((h) => [h, trim(r[h])]),
    )),
    warnings,
    records,
  };
}

module.exports = {
  JURISDICTION_ID,
  STATCAN_NS_COORD,
  SOURCES,
  buildEconomic,
  buildTax,
  buildGrants,
};
