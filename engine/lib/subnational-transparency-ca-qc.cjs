/**
 * CA-QC (Québec) — official economic sources.
 *
 * unemployment  → subnational_economic_social_stats/CA-QC
 * CRA Charities → subnational_tax_exempt_entities/CA-QC
 * QC Transfers  → subnational_grants/CA-QC
 */

'use strict';

const {
  MAX_RECORDS,
  INDUSTRY_BADGE,
  trim,
  fmtCompact,
  fetchText,
  fetchJson,
  parseCsv,
} = require('./subnational-transparency-shared.cjs');
const {
  statcanProvincialUnemployment,
  STATCAN_CA_COORD,
} = require('./subnational-unemployment-monthly.cjs');

const JURISDICTION_ID = 'CA-QC';

// Statistics Canada Table 14-10-0287-01 — Québec geography dimension = 6
const STATCAN_QC_COORD = '6.7.1.1.1.1.0.0.0.0';

// Données Québec CKAN base URL
const QC_CKAN_BASE = 'https://www.donneesquebec.ca/recherche/api/3/action';

const SOURCES = {
  unemployment: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701',
  // CRA Charities — same package as all provinces, filtered to QC
  charities: 'https://open.canada.ca/data/en/dataset/51c68b86-33f0-46fe-9b51-0a786d0088f5',
  charitiesCkanPkg:
    'https://open.canada.ca/data/api/3/action/package_show?id=51c68b86-33f0-46fe-9b51-0a786d0088f5',
  // Québec transfer expenses — discovered dynamically from données Québec CKAN
  qcCkanSearch: `${QC_CKAN_BASE}/package_search`,
  qcCkanBase: QC_CKAN_BASE,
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
      STATCAN_QC_COORD,
      STATCAN_CA_COORD,
      'Quebec',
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
  return require('./cra-list-of-charities-2024.cjs').buildCharitiesDoc({ jurisdictionId: 'CA-QC', ...opts });
}

// ─── Transfer expenses (Comptes publics du Québec — Volume 2) ────────────────

/**
 * Returns true if the resource URL and format indicate an actual CSV file.
 */
function isActualCsvResource(r) {
  const url = trim(r.url).toLowerCase();
  const fmt = trim(r.format).toUpperCase();
  if (/\.(xlsx?|zip|pdf|ods|json|xml|kml|geojson|tif|tiff|shp|gdb)$/i.test(url)) return false;
  return url.endsWith('.csv') || fmt === 'CSV' || fmt === 'TEXT/CSV';
}

/**
 * Québec's Ministère des Finances CSVs use `;` delimiters (French/European
 * convention), not `,`. The shared parseCsv() assumes comma-delimited files, so
 * this module uses its own delimiter-aware parser instead of touching the
 * shared helper (which is relied on by CA-ON/CA-BC/CA-AB and CRA charities).
 */
function parseSemicolonCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return { headers: [], rows: [] };
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else inQ = !inQ;
      } else if (ch === ';' && !inQ) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const headers = splitLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitLine(lines[i]);
    if (!cols.length || cols.every((c) => !trim(c))) continue;
    const row = {};
    for (let j = 0; j < headers.length; j += 1) row[headers[j]] = cols[j] ?? '';
    rows.push(row);
  }
  return { headers, rows };
}

/** Québec amounts use plain ASCII spaces as thousands separators, e.g. "2 590 002 000". */
function parseQcMoney(s) {
  const t = trim(s).replace(/[\u2212\u2013]/g, '-').replace(/[^0-9.-]/g, '');
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Discover the Québec "Comptes publics du gouvernement – Volume 2" package (Ministère des Finances du Québec) on
 * données Québec CKAN and pick the LATEST fiscal year's "Dépenses de transfert – YYYY-YYYY" CSV (the program-level file;
 * the older "par bénéficiaires" / "par objets d'aide" files are different, category-only shapes and are not used).
 * Fails closed: if no such resource exists, or the publisher is not the Ministère des Finances, it throws.
 */
async function discoverQcTransfersSource() {
  const searches = [
    { q: 'comptes publics volume 2', label: 'comptes publics volume 2' },
    { q: 'comptes publics gouvernement Québec dépenses de transfert', label: 'comptes publics transfert' },
  ];
  const allSearchResults = [];
  const allCsvCandidates = [];

  for (const search of searches) {
    const searchUrl = `${QC_CKAN_BASE}/package_search?q=${encodeURIComponent(search.q)}&rows=15&sort=score+desc`;
    let searchRes;
    try {
      searchRes = await fetchJson(searchUrl);
    } catch (err) {
      continue;
    }
    const packages = searchRes?.result?.results || [];
    for (const p of packages) {
      allSearchResults.push({ id: p.id, name: p.name, title: p.title, org: p.organization?.title || '', query: search.label });
    }
    for (const pkg of packages) {
      const orgTitle = trim(pkg.organization?.title || '');
      if (!/finances/i.test(orgTitle) || !/qu[ée]bec/i.test(orgTitle)) continue;
      if (!/comptes publics/i.test(trim(pkg.title)) || !/volume\s*2/i.test(trim(pkg.title))) continue;
      for (const r of pkg.resources || []) {
        if (!isActualCsvResource(r) || !trim(r.url)) continue;
        // "Dépenses de transfert – 2025-2026" exactly (soft hyphens / dash variants normalised)
        const name = trim(r.name).replace(/­/g, '').replace(/[–—]/g, '-');
        const m = name.match(/^d[ée]penses de transfert\s*-\s*(\d{4})\s*-\s*(\d{4})$/i);
        if (!m) continue;
        allCsvCandidates.push({ pkg, resource: r, startYear: Number(m[1]), endYear: Number(m[2]), searchLabel: search.label, searchQuery: search.q });
      }
    }
    if (allCsvCandidates.length > 0) break;
  }

  if (!allCsvCandidates.length) {
    throw new Error(
      'QC Transfers: no "Dépenses de transfert – YYYY-YYYY" CSV found in the Ministère des Finances du Québec ' +
      `"Comptes publics du gouvernement – Volume 2" package after ${searches.length} CKAN searches ` +
      `(${allSearchResults.length} packages seen). Not falling back to older files.`,
    );
  }
  allCsvCandidates.sort((a, b) => b.startYear - a.startYear);
  const best = allCsvCandidates[0];
  const licence = trim(best.pkg.license_title) || trim(best.pkg.license_id) || 'Unknown';
  return {
    pkg: best.pkg,
    resource: best.resource,
    resourceUrl: trim(best.resource.url),
    resourceName: trim(best.resource.name || ''),
    fiscalYear: `${best.startYear}-${best.endYear}`,
    packageTitle: trim(best.pkg.title),
    packageId: trim(best.pkg.id || best.pkg.name),
    packageUrl: `https://www.donneesquebec.ca/recherche/dataset/${trim(best.pkg.name || best.pkg.id)}`,
    licence,
    licenceUrl: trim(best.pkg.license_url || ''),
    organization: trim(best.pkg.organization?.title || ''),
    searchQuery: best.searchQuery,
    note: `Discovered via CKAN search "${best.searchLabel}": publisher ${trim(best.pkg.organization?.title || '')}, ` +
      `latest fiscal year ${best.startYear}-${best.endYear} "Dépenses de transfert" CSV (program-level file).`,
    allSearchResults,
    allCsvCandidates: allCsvCandidates.map((c) => ({
      title: c.pkg.title, id: c.pkg.id, org: c.pkg.organization?.title,
      resourceName: trim(c.resource.name), resourceUrl: trim(c.resource.url), searchLabel: c.searchLabel,
    })),
  };
}

const QC_NAME_NORM = (s) => trim(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * "Government Transfer Spending by Program" — approved for Canadian v1 (2026-11-29). Program / category level ONLY:
 * the source has no recipient names. The 2025-2026 file holds ministry portfolio × program × beneficiary CATEGORY rows
 * for the fiscal year's actual results ("Résultats de l'exercice") plus program-level budget rows ("Budget"). This
 * builder sums the ACTUAL-results rows per portfolio × program, keeps the top MAX_RECORDS by amount and records the
 * largest beneficiary category of each program. Budget rows are summed into document-level totals only.
 */
async function buildGrants() {
  const discovered = await discoverQcTransfersSource();
  const csvText = await fetchText(discovered.resourceUrl, 10 * 1024 * 1024);
  const { headers, rows } = parseSemicolonCsv(csvText);

  const col = (re) => headers.find((h) => re.test(QC_NAME_NORM(h)));
  const portfolioCol = col(/^portefeuille$/);
  const sourceCol = col(/^source_donnee$/);
  const programCol = col(/^programme$/);
  const catCol = col(/^regrp_beneficaires$|^regrp_beneficiaires$/);
  const amountCol = col(/^somme de montant$|^montant$/);
  if (!portfolioCol || !sourceCol || !programCol || !catCol || !amountCol) {
    throw new Error(
      `QC Transfers CSV: expected columns (Portefeuille, Source_Donnee, Programme, Regrp_Beneficaires, Somme de Montant) not found. ` +
      `Headers: ${headers.join(', ')}. Source: ${discovered.resourceUrl}`,
    );
  }

  const isActual = (r) => /^resultats/.test(QC_NAME_NORM(r[sourceCol]));
  const isBudget = (r) => /^budget/.test(QC_NAME_NORM(r[sourceCol]));
  const actualRows = rows.filter(isActual);
  const budgetRows = rows.filter(isBudget);
  if (!actualRows.length) {
    throw new Error(`QC Transfers CSV: no "Résultats de l'exercice" rows in ${discovered.resourceName}. Source: ${discovered.resourceUrl}`);
  }

  const groups = new Map();
  let actualTotal = 0;
  for (const r of actualRows) {
    const amt = parseQcMoney(r[amountCol]);
    actualTotal += amt;
    const portfolio = trim(r[portfolioCol]) || 'Gouvernement du Québec';
    const program = trim(r[programCol]) || 'Programme non précisé';
    const key = `${portfolio}\u0000${program}`;
    const g = groups.get(key) || { portfolio, program, amount: 0, cats: new Map() };
    g.amount += amt;
    const cat = trim(r[catCol]) || 'Non précisé';
    g.cats.set(cat, (g.cats.get(cat) || 0) + amt);
    groups.set(key, g);
  }
  const budgetTotal = budgetRows.reduce((s, r) => s + parseQcMoney(r[amountCol]), 0);

  const positive = [...groups.values()].filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount || a.program.localeCompare(b.program));
  const excludedNonPositive = groups.size - positive.length;
  const top = positive.slice(0, MAX_RECORDS);
  let topRaw = 0;
  const records = top.map((g) => {
    topRaw += g.amount;
    const cats = [...g.cats.entries()].sort((a, b) => b[1] - a[1]);
    const share = cats[0] && g.amount > 0 ? Math.round((cats[0][1] / g.amount) * 100) : null;
    return {
      recipientName: g.program.replace(/^\d+\.\s*/, ''),
      typeLabel: 'Program',
      typeColor: 'bg-green-100 text-green-700',
      purpose: cats[0] ? `Largest beneficiary category: ${cats[0][0]}${share != null ? ` (${share}%)` : ''}` : 'Dépense de transfert',
      dept: g.portfolio,
      fmtAmount: fmtCompact(g.amount),
      rawAmount: Math.round(g.amount),
      date: discovered.fiscalYear,
    };
  });

  const warnings = [
    'DATA LEVEL: program / beneficiary-CATEGORY spending (ministry portfolio x program). The source names no individual ' +
    'recipient. Must be displayed as "Government Transfer Spending by Program", never as grants to named recipients.',
    'Amounts are the fiscal year\'s ACTUAL results (Résultats de l\'exercice), not the budget. Program names and categories are the official French labels.',
  ];
  if (excludedNonPositive > 0) warnings.push(`${excludedNonPositive} program(s) with a zero or negative net total were not listed.`);

  return {
    jurisdiction_id: JURISDICTION_ID,
    fiscal_year: discovered.fiscalYear,
    modal_label: 'Government Transfer Spending by Program',
    ui_modal_title: 'Government Transfer Spending by Program',
    ui_tile_label: 'Transfer Spending',
    ui_recipient_column: 'Program',
    ui_data_level: 'program_category',
    ui_scope_note: 'Program-level spending from the Québec Public Accounts (Volume 2). It shows programs and categories of beneficiaries, not named recipients.',
    reporting_period: `Québec Public Accounts, Volume 2 — transfer expenses, fiscal year ${discovered.fiscalYear} (actual results), by program`,
    data_source: `${discovered.organization} — ${discovered.packageTitle} (${discovered.resourceName}). Licence ${discovered.licence}.`,
    data_source_fr: `${discovered.organization} — ${discovered.packageTitle} (${discovered.resourceName})`,
    data_source_en: 'Ministère des Finances du Québec — Public Accounts of the Government, Volume 2 — Transfer expenses',
    source_url: discovered.packageUrl,
    resource_url: discovered.resourceUrl,
    discovery_note: discovered.note,
    licence: discovered.licence,
    licence_url: discovered.licenceUrl,
    licence_note: `Licence ${discovered.licence}. Source: Ministère des Finances du Québec, Comptes publics du gouvernement – Volume 2.`,
    note: `${records.length === positive.length ? `All ${records.length}` : `Top ${records.length} of ${positive.length}`} Québec transfer-spending programs for fiscal year ${discovered.fiscalYear}, ` +
      'by actual amount. Program and beneficiary-category level; no individual recipients are named.',
    total_rows_in_source: rows.length,
    actual_result_rows: actualRows.length,
    budget_rows: budgetRows.length,
    total_in_source: positive.length,
    programs_not_listed_non_positive: excludedNonPositive,
    total_after_filter: positive.length,
    records_stored: records.length,
    total_raw_top100: topRaw,
    fmt_total_top100: fmtCompact(topRaw),
    total_raw_actual_transfers: Math.round(actualTotal),
    fmt_total_actual_transfers: fmtCompact(actualTotal),
    total_raw_budget_transfers: Math.round(budgetTotal),
    fmt_total_budget_transfers: fmtCompact(budgetTotal),
    detected_columns: {
      portfolio: portfolioCol,
      source: sourceCol,
      program: programCol,
      beneficiary_category: catCol,
      amount: amountCol,
    },
    all_headers: headers.slice(0, 30),
    raw_first_rows: rows.slice(0, 5).map((r) => Object.fromEntries(headers.map((h) => [h, trim(r[h])]))),
    warnings,
    records,
  };
}

module.exports = {
  JURISDICTION_ID,
  STATCAN_QC_COORD,
  SOURCES,
  buildEconomic,
  buildTax,
  buildGrants,
  discoverQcTransfersSource,
};
