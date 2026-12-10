/**
 * Canadian federal grants and contributions (Government Ministries, Grants & Contributions): build the managed
 * `federal_departments` documents from the Treasury Board of Canada Secretariat's "Proactive Disclosure - Grants and
 * Contributions" (open.canada.ca, Open Government Licence - Canada). Deterministic; no AI; nothing here touches Firestore.
 *
 * What one source row is (official schema GRANTS_SCHEMA_URL; Guidelines on the Reporting of Grants and Contributions
 * Awards, GUIDELINES_URL, Appendix D):
 *   - an award disclosure (amendment_number 0) or an AMENDMENT of it (1, 2, ...). An amendment repeats the original
 *     disclosure, keeps its reference number (not amendable) and reports the NEW TOTAL agreement value, not the change;
 *     a termination is reported as an amendment.
 *   - so one agreement = one (owner_org, ref_number). Its value is the agreement_value of its LATEST amendment; values are
 *     never added across amendments. This is also how the official search shows a record ("current").
 *   - ref_number has the format DDD-YYYY-YYYY-QX-XXXXX: the fiscal year and quarter of the original disclosure. An
 *     agreement is attributed to that fiscal year (to the fiscal year of its start date when the reference number does
 *     not follow the format).
 *   - agreement_value is the amount stated in the agreement (a commitment), not a payment.
 *   - batch reports ("batch report | rapport en lots") aggregate many awards under $25,000 into one row (Appendix C):
 *     counted in totals, never shown as a recipient.
 *
 * Privacy: recipients of type P (individual or sole proprietorship) are stored without name, city or postal code; only
 * the province or country is kept. Postal codes, business numbers and federal ridings are never stored.
 *
 * Documents (collection federal_departments, jurisdiction 'CA-FED-GRANTS'):
 *   - ca-fed-grants-summary            per fiscal year: totals by funding type, recipient type, department, province,
 *                                      program and recipient, coverage notes, and the SHA-256 of every other document;
 *   - ca-fed-grants-<FY>-top-<n>       the largest agreements of that fiscal year across all organizations;
 *   - ca-fed-grants-org-<owner_org>    one per organization: per fiscal year its totals, programs, recipients and largest
 *                                      agreements.
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'federal_departments';
const JURISDICTION = 'CA-FED-GRANTS';
const OFFICIAL_SOURCE = 'tbs-proactive-grants';
const SUMMARY_ID = 'ca-fed-grants-summary';
const KIND_SUMMARY = 'federal_grants_summary';
const KIND_TOP = 'federal_grants_largest';
const KIND_ORG = 'federal_grants_organization';
const FISCAL_YEARS_IN_WINDOW = 3;
const TOP_PER_YEAR = 1000;
const TOP_PART_SIZE = 500;
const ORG_LIST_PER_YEAR = 400; // upper bound; reduced per organization until the document fits
const ORG_LIST_MIN = 50;
const TOP_N = 50; // programs and recipients listed nationally per year
const ORG_TOP_RECIPIENTS = 25;
const ORG_MAX_PROGRAMS = 80;
const ORG_AMENDMENTS_MIN = 25; // amendments listed per organization and year: a quarter of the awards listed, at least this
/**
 * Disclosing organizations whose GC InfoBase profile carries no Open Government code because the two publish different
 * names. Verified by name on 2026-12-08: isc-sac "Indigenous Services Canada" = GC InfoBase 348 "Department of Indigenous
 * Services"; pacifican "Pacific Economic Development Canada" = GC InfoBase 560 "Pacific Economic Development Agency of
 * Canada". The app joins a profile to its grants by this id when the profile has no code.
 */
const PROFILE_LINKS = Object.freeze({ 'isc-sac': 348, pacifican: 560 });
const TEXT = { title: 200, description: 300, purpose: 500, name: 200, program: 200, city: 60 };
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const LIMITS = { maxDocBytes: 900 * 1024, targetOrgDocBytes: 850 * 1024, minAgreementsPerYear: 1000, maxOrgDocs: 400 };

const DATASET_ID = '432527ab-7aac-45b5-81d6-7597107a7013';
const RESOURCE_ID = '1d15a62f-5656-49ad-8c88-f40ce689d831';
const NIL_RESOURCE_ID = '4e4db232-f5e8-43c7-b8b2-439eb7d55475';
const SOURCE = {
  name: 'Proactive Disclosure - Grants and Contributions',
  publisher: 'Treasury Board of Canada Secretariat',
  datasetUrl: `https://open.canada.ca/data/en/dataset/${DATASET_ID}`,
  resourceId: RESOURCE_ID,
  csvUrl: `https://open.canada.ca/data/dataset/${DATASET_ID}/resource/${RESOURCE_ID}/download/grants.csv`,
  nilCsvUrl: `https://open.canada.ca/data/dataset/${DATASET_ID}/resource/${NIL_RESOURCE_ID}/download/grants-nil.csv`,
  countUrl: `https://open.canada.ca/data/en/api/3/action/datastore_search?resource_id=${RESOURCE_ID}&limit=0`,
  schemaUrl: 'https://open.canada.ca/data/en/recombinant-published-schema/grants.json',
  guidelinesUrl: 'https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32563',
  searchUrl: 'https://search.open.canada.ca/grants/',
  publicAccountsUrl: 'https://www.tpsgc-pwgsc.gc.ca/recgen/cpc-pac/index-eng.html',
};
const LICENCE = { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' };

/** Official code labels (English), from the published schema. */
const LABELS = {
  agreementType: { G: 'Grant', C: 'Contribution', O: 'Other transfer payment' },
  recipientType: {
    A: 'Indigenous recipients', F: 'For-profit organizations', G: 'Government', I: 'International (non-government)',
    N: 'Not-for-profit organizations and charities', O: 'Other', P: 'Individual or sole proprietorships', S: 'Academia',
  },
};
const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'];

const round2 = (n) => Math.round(n * 100) / 100;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const clean = (v) => { const t = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return t || null; };
const english = (v) => clean(String(v == null ? '' : v).split('|')[0]);
const cut = (v, n) => { const t = clean(v); return t && t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
// A Canadian postal code written into a recipient name or city ("…, ON K0L 1Z0"). It is removed, with the separator
// left behind; the rest of the published text is kept. A field that held only a postal code becomes empty.
const POSTAL_CODE = '[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z][ -]?\\d[ABCEGHJ-NPRSTV-Z]\\d';
const POSTAL_TEST = new RegExp(`(?<![A-Za-z0-9])${POSTAL_CODE}(?![A-Za-z0-9])`, 'i');
const POSTAL_ALL = new RegExp(`(?<![A-Za-z0-9])${POSTAL_CODE}(?![A-Za-z0-9])`, 'gi');
const withoutPostalCode = (v) => {
  const t = clean(v);
  if (!t || !POSTAL_TEST.test(t)) return t;
  return clean(t.replace(POSTAL_ALL, ' ').replace(/[\s,;:]+$/, '').replace(/^[\s,;:]+/, '').replace(/\s+([,;:])/g, '$1'));
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const date = (v) => { const t = clean(v); return t && DATE_RE.test(t) ? t.slice(0, 10) : null; };
const FY_RE = /^\d{4}-\d{4}$/;
const OG_RE = /^[a-z0-9-]{2,40}$/;
function money(v) {
  const t = v == null ? '' : String(v).replace(/[$,\s]/g, '');
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return round2(Number(t));
}
/** Recipient grouping key: case, accents, punctuation and spacing ignored. */
const nameKey = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const isBatch = (name) => /batch report|rapport en lots/i.test(String(name || ''));
const ORG_WORDS = new RegExp(`(?:^|[^\p{L}])(?:inc|ltd|ltée|ltee|limited|corp|corporation|company|co|association|assoc|society|société|societe|council|conseil|nation|first|band|centre|center|foundation|fondation|university|université|universite|college|collège|school|école|institute|institut|city|town|village|ville|municipality|municipalité|county|district|region|government|gouvernement|ministry|ministère|ministere|department|board|club|church|federation|fédération|network|réseau|group|groupe|trust|fund|fonds|agency|agence|committee|comité|services|museum|musée|festival|cooperative|coopérative|co-op|league|union|alliance|chamber|hospital|health|santé|community|communauté)(?=$|[^\p{L}])`, 'iu');
/** A name in the form "Last, First" with no word that names an organization. */
function looksLikePersonName(name) {
  const t = String(name || '').trim();
  if (!/^[^,\d]{2,60},\s*[^,\d]{1,60}$/.test(t)) return false;
  if (t.split(/\s+/).length > 6) return false;
  return !ORG_WORDS.test(t.normalize('NFC'));
}
/** Funding type code. Most rows use the official code; some organizations spell it out ("Contribution", "GRANT", "G "). */
function agreementType(v) {
  const t = String(v == null ? '' : v).trim().toUpperCase();
  if (t === 'G' || t === 'GRANT' || t === 'SUBVENTION') return 'G';
  if (t === 'C' || t === 'CONTRIBUTION') return 'C';
  if (t === 'O' || t === 'OTHER' || t === 'OTHER TRANSFER PAYMENT' || t === 'AUTRE') return 'O';
  return null;
}

function fiscalYearOfDate(d) {
  const m = /^(\d{4})-(\d{2})/.exec(d || '');
  if (!m) return null;
  const y = Number(m[1]);
  return Number(m[2]) >= 4 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
function quarterEnd(period) {
  const m = /^(\d{4})-(\d{4})-Q([1-4])$/.exec(period);
  return m ? { 1: `${m[1]}-06-30`, 2: `${m[1]}-09-30`, 3: `${m[1]}-12-31`, 4: `${m[2]}-03-31` }[m[3]] : null;
}
const prevFy = (fy) => { const [a, b] = fy.split('-').map(Number); return `${a - 1}-${b - 1}`; };
const fyLabel = (fy) => `${fy.slice(0, 4)}–${fy.slice(7)}`;

/** The fiscal years covered and their ENDED quarters (newest first): the latest FISCAL_YEARS_IN_WINDOW with one ended. */
function coverage(now, years = FISCAL_YEARS_IN_WINDOW) {
  const today = now.toISOString().slice(0, 10);
  const out = [];
  let fy = fiscalYearOfDate(today);
  for (let guard = 0; out.length < years && guard < years + 2; guard += 1, fy = prevFy(fy)) {
    const quarters = [1, 2, 3, 4].map((q) => `${fy}-Q${q}`).filter((p) => quarterEnd(p) < today);
    if (quarters.length) out.push({ fy, quarters });
  }
  return out;
}

/**
 * The disclosure fiscal year and quarter in a reference number. The official format is DDD-YYYY-YYYY-QX-XXXXX; organizations
 * also write "Qrt1" (Indigenous Services, Crown-Indigenous Relations), underscores (NSERC: 110_2025_2026_Q1_…), a space
 * ("2024-2025 Q1"), no separator ("2018-2019Q4"), a two-digit end year ("2018-19-Q2") or "QX" (no quarter). The first
 * pair of consecutive years is used. Returns { fy, period } (period null when no quarter is given) or null.
 */
function refPeriod(ref) {
  const s = String(ref || '');
  const tokens = [...s.matchAll(/\d+/g)];
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    const a = tokens[i]; const b = tokens[i + 1];
    if (a[0].length !== 4) continue;
    const gap = s.slice(a.index + 4, b.index);
    if (!/^[-_ ]?$/.test(gap)) continue;
    const y = Number(a[0]);
    if (y < 1990 || y > 2100) continue;
    const ok = (b[0].length === 4 && Number(b[0]) === y + 1) || (b[0].length === 2 && Number(b[0]) === (y + 1) % 100);
    if (!ok) continue;
    const fy = `${y}-${y + 1}`;
    const q = /^[-_ ]*Q(?:RT|TR|T)?[-_ ]*([1-4])(?!\d)/i.exec(s.slice(b.index + b[0].length));
    return { fy, period: q ? `${fy}-Q${q[1]}` : null };
  }
  return null;
}
/** The disclosure period ("2025-2026-Q1") in a reference number, or null. */
const periodOfRef = (ref) => { const p = refPeriod(ref); return p ? p.period : null; };

/**
 * One source row -> a compact row of the window, or { excluded: reason }. Pure.
 * @param {object} r      CSV row (official column names)
 * @param {Map<string, string[]>} window  fiscal year -> ended quarters
 * @param {string} today  YYYY-MM-DD
 */
function selectRow(r, window, today, seq) {
  const org = clean(r.owner_org);
  const ref = clean(r.ref_number);
  if (!org || !ref || !OG_RE.test(org)) return { excluded: 'missing_identifier' };
  const rp = refPeriod(ref);
  const period = rp ? rp.period : null;
  const start = date(r.agreement_start_date);
  const fy = rp ? rp.fy : fiscalYearOfDate(start);
  if (!fy || !window.has(fy)) return { excluded: 'outside_window' };
  if (period && !window.get(fy).includes(period)) return { excluded: 'quarter_not_ended' };
  if (!rp && start > today) return { excluded: 'quarter_not_ended' };
  const an = clean(r.amendment_number);
  if (an !== null && !/^\d{1,4}$/.test(an)) return { excluded: 'invalid_amendment_number' };
  const name = withoutPostalCode(english(r.recipient_legal_name));
  const batch = isBatch(name);
  // Individuals: recipient type P; or, when no type is reported, a name in the "last name, first name" form the guidelines
  // prescribe for individuals.
  const individual = r.recipient_type === 'P' || (!LABELS.recipientType[r.recipient_type] && !batch && looksLikePersonName(name));
  return {
    seq, org, orgTitle: english(r.owner_org_title), ref, period, fy, fyFromRef: !!rp,
    agreementNumber: cut(r.agreement_number, 60),
    amendment: an === null ? 0 : Number(an), amendmentDate: date(r.amendment_date),
    type: agreementType(r.agreement_type),
    rtype: LABELS.recipientType[r.recipient_type] ? r.recipient_type : null,
    batch,
    recipient: individual || batch ? null : cut(name, TEXT.name),
    operating: individual || batch ? null : cut(withoutPostalCode(english(r.recipient_operating_name)), TEXT.name),
    research: individual || batch ? null : cut(withoutPostalCode(english(r.research_organization_name)), TEXT.name),
    recipientKey: individual || batch ? null : nameKey(name),
    country: /^[A-Z]{2}$/.test(String(r.recipient_country || '')) ? r.recipient_country : null,
    province: PROVINCES.includes(r.recipient_province) ? r.recipient_province : null,
    city: individual || batch ? null : cut(withoutPostalCode(english(r.recipient_city)), TEXT.city),
    program: cut(r.prog_name_en, TEXT.program),
    purpose: cut(r.prog_purpose_en, TEXT.purpose),
    title: cut(r.agreement_title_en, TEXT.title),
    description: cut(r.description_en, TEXT.description),
    value: money(r.agreement_value),
    start, end: date(r.agreement_end_date),
  };
}

/**
 * Rows of the window -> disclosure records, one per (organization, reference number), as the official search shows them
 * ("current": the latest amendment under that reference number replaces the earlier values). Pure.
 *
 * A record whose rows start at amendment 0 is an AWARD (an original disclosure). A record whose rows start at a higher
 * amendment number is an AMENDMENT DISCLOSED UNDER ITS OWN REFERENCE NUMBER: several organizations (Indigenous Services
 * Canada above all) give every amendment a new reference number, and organizations report its value either as the new
 * total of the agreement (as the guidelines require) or as the change only. Such records are listed and counted
 * separately and never added to award totals, so no agreement is counted twice.
 */
function groupAgreements(rows) {
  const rejected = { duplicate_amendment_row: 0 };
  const byKey = new Map();
  for (const r of rows) {
    const k = `${r.org}|${r.ref}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(r);
  }
  const agreements = [];
  let amendmentRecords = 0;
  for (const list of byKey.values()) {
    list.sort((a, b) => a.amendment - b.amendment || a.seq - b.seq);
    // The same amendment number disclosed twice: the later row in the file is kept (it is the corrected one).
    const kept = [];
    for (const r of list) {
      if (kept.length && kept[kept.length - 1].amendment === r.amendment) { kept[kept.length - 1] = r; rejected.duplicate_amendment_row += 1; } else kept.push(r);
    }
    const first = kept[0];
    const last = kept[kept.length - 1];
    const award = first.amendment === 0;
    if (!award) amendmentRecords += 1;
    agreements.push({ first, last, rows: kept.length, award, original: award ? first.value : null });
  }
  // The same award disclosed again under a second reference number in the same fiscal year: same organization, agreement
  // number, recipient, value, start date, program and project. The later disclosure is kept. Awards that share only the
  // organization, agreement number and recipient (organizations such as the Canada Revenue Agency use one agreement number
  // for several awards) are kept and reported as possible re-disclosures.
  rejected.duplicate_award_disclosure = 0;
  const exact = new Map(); const loose = new Map(); const dropped = new Set();
  const later = (x, y) => (String(y.first.period || '') > String(x.first.period || '') ? 1 : String(y.first.period || '') < String(x.first.period || '') ? -1 : y.last.seq - x.last.seq);
  for (const a of agreements.filter((x) => x.award && x.first.recipientKey && x.first.agreementNumber && /\d/.test(x.first.agreementNumber)).sort(later)) {
    const f = a.first;
    const base = [f.org, f.agreementNumber, f.recipientKey, f.fy].join('|');
    const k = [base, f.value, f.start, nameKey(f.program), nameKey(f.title)].join('|');
    if (exact.has(k)) { dropped.add(a); rejected.duplicate_award_disclosure += 1; continue; }
    exact.set(k, a);
    if (!loose.has(base)) loose.set(base, []);
    loose.get(base).push(a);
  }
  // Reported: every award that shares its organization, agreement number, recipient and year with another award.
  const possible = { records: 0, value: 0 };
  for (const l of loose.values()) if (l.length > 1) for (const a of l) { possible.records += 1; possible.value += a.last.value || 0; }
  const kept = agreements.filter((a) => !dropped.has(a));
  kept.sort((a, b) => (a.last.org < b.last.org ? -1 : a.last.org > b.last.org ? 1 : a.last.ref < b.last.ref ? -1 : 1));
  return { agreements: kept, rejected, amendmentRecords, possibleRedisclosures: { records: possible.records, value: round2(possible.value) } };
}

/** The fiscal year of an agreement: the one of its original disclosure (its first kept row). */
const agreementFy = (a) => a.first.fy;

function record(a, { withOrg = false } = {}) {
  const r = a.last;
  const out = {
    ref: r.ref,
    period: a.first.period,
    type: r.type,
    rtype: r.rtype,
    recipient: r.recipient,
    operating: r.operating && r.operating !== r.recipient ? r.operating : null,
    research: r.research,
    batch: r.batch || undefined,
    city: r.city,
    province: r.province,
    country: r.country,
    program: r.program,
    title: r.title && r.title !== r.ref ? r.title : null,
    description: r.description,
    value: r.value,
    originalValue: a.rows > 1 && a.original != null && a.original !== r.value ? a.original : null,
    amendments: a.rows - 1,
    amendedOn: a.rows > 1 ? r.amendmentDate : null,
    start: r.start,
    end: r.end,
    agreement: r.agreementNumber,
  };
  if (!a.award) { out.amendmentNo = r.amendment; out.amendedOn = r.amendmentDate; }
  if (withOrg) out.org = r.org;
  if (!out.batch) delete out.batch;
  return out;
}

const emptyTotals = () => ({ agreements: 0, value: 0, G: 0, C: 0, O: 0, none: 0 });
function addTo(t, a) {
  const v = a.last.value || 0;
  t.agreements += 1; t.value += v;
  t[a.last.type || 'none'] += v;
}
const finishTotals = (t) => ({ agreements: t.agreements, value: round2(t.value), byType: { G: round2(t.G), C: round2(t.C), O: round2(t.O), none: round2(t.none) } });

const byValueThenRef = (a, b) => (b.last.value || 0) - (a.last.value || 0) || (a.last.org < b.last.org ? -1 : a.last.org > b.last.org ? 1 : a.last.ref < b.last.ref ? -1 : 1);

function rankPrograms(list, { withOrg, limit, purposes }) {
  const m = new Map();
  for (const a of list) {
    const r = a.last;
    const k = `${withOrg ? r.org : ''}|${nameKey(r.program)}`;
    const p = m.get(k) || { org: r.org, names: new Map(), purposes: new Map(), agreements: 0, value: 0 };
    p.names.set(r.program || '', (p.names.get(r.program || '') || 0) + 1);
    if (r.purpose) p.purposes.set(r.purpose, (p.purposes.get(r.purpose) || 0) + 1);
    p.agreements += 1; p.value += r.value || 0;
    m.set(k, p);
  }
  const top = (mm) => [...mm.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0];
  return [...m.values()].map((p) => {
    const o = { name: top(p.names)[0] || null, agreements: p.agreements, value: round2(p.value) };
    if (withOrg) o.org = p.org;
    if (purposes) o.purpose = p.purposes.size ? top(p.purposes)[0] : null;
    return o;
  }).sort((x, y) => y.value - x.value || y.agreements - x.agreements || String(x.name).localeCompare(String(y.name)))
    .slice(0, limit);
}

function rankRecipients(list, { limit }) {
  const m = new Map();
  for (const a of list) {
    const r = a.last;
    if (!r.recipientKey) continue;
    const p = m.get(r.recipientKey) || { names: new Map(), orgs: new Set(), provinces: new Map(), agreements: 0, value: 0 };
    p.names.set(r.recipient, (p.names.get(r.recipient) || 0) + 1);
    p.orgs.add(r.org);
    if (r.province || r.country) { const loc = r.province || r.country; p.provinces.set(loc, (p.provinces.get(loc) || 0) + 1); }
    p.agreements += 1; p.value += r.value || 0;
    m.set(r.recipientKey, p);
  }
  const top = (mm) => [...mm.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0];
  const all = [...m.values()].map((p) => ({
    name: top(p.names)[0], agreements: p.agreements, value: round2(p.value), organizations: p.orgs.size, location: p.provinces.size ? top(p.provinces)[0] : null,
  })).sort((x, y) => y.value - x.value || y.agreements - x.agreements || x.name.localeCompare(y.name));
  return { distinct: all.length, top: all.slice(0, limit) };
}

/** Totals over a list of agreements: by funding type, recipient type, province, batch reports and individuals. */
function aggregate(list) {
  const t = emptyTotals();
  const rtypes = new Map(); const provinces = new Map();
  let batch = { agreements: 0, value: 0 }; let individuals = { agreements: 0, value: 0 };
  let amended = 0; let noValue = 0; let zeroOrLess = 0;
  for (const a of list) {
    addTo(t, a);
    const r = a.last; const v = r.value || 0;
    const rt = r.rtype || 'none'; const x = rtypes.get(rt) || { agreements: 0, value: 0 }; x.agreements += 1; x.value += v; rtypes.set(rt, x);
    const loc = r.country && r.country !== 'CA' ? 'outside' : (r.province || 'unknown');
    const y = provinces.get(loc) || { agreements: 0, value: 0 }; y.agreements += 1; y.value += v; provinces.set(loc, y);
    if (r.batch) { batch.agreements += 1; batch.value += v; }
    if (r.rtype === 'P') { individuals.agreements += 1; individuals.value += v; }
    if (a.rows > 1) amended += 1;
    if (r.value == null) noValue += 1; else if (r.value <= 0) zeroOrLess += 1;
  }
  const fin = (mm) => [...mm.entries()].map(([code, x]) => ({ code, agreements: x.agreements, value: round2(x.value) })).sort((p, q) => q.value - p.value || (p.code < q.code ? -1 : 1));
  batch = { agreements: batch.agreements, value: round2(batch.value) };
  individuals = { agreements: individuals.agreements, value: round2(individuals.value) };
  return { ...finishTotals(t), byRecipientType: fin(rtypes), byLocation: fin(provinces), batch, individuals, amended, withoutValue: noValue, zeroOrNegative: zeroOrLess };
}

const topPartId = (fy, n) => `ca-fed-grants-${fy}-top-${n}`;
const orgDocId = (og) => `ca-fed-grants-org-${og}`;

const hashFields = (doc) => Object.fromEntries(Object.keys(doc).filter((k) => !VOLATILE_FIELDS.includes(k)).sort().map((k) => [k, doc[k]]));
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
}
/** SHA-256 of a document without its volatile fields (timestamps and refresh provenance). */
const contentHash = (doc) => sha(JSON.stringify(canonical(hashFields(doc))));
/** Plan hash: SHA-256 of the sorted "<doc id>:<content SHA-256>" lines of every document built. */
const planHash = (docs) => sha(docs.map((d) => `${d.id}:${contentHash(d.data)}`).sort().join('\n'));
const bytesOf = (d) => Buffer.byteLength(JSON.stringify(d));

/** Nil reports ("nothing to report") of the window: fiscal year -> quarter -> organization codes. Pure. */
function nilReports(nilRows, window) {
  const out = {};
  for (const r of nilRows || []) {
    const fy = clean(r.fiscal_year); const q = clean(r.quarter); const og = clean(r.owner_org);
    if (!fy || !window.has(fy) || !/^Q[1-4]$/.test(q || '') || !og || !OG_RE.test(og)) continue;
    if (!window.get(fy).includes(`${fy}-${q}`)) continue;
    out[fy] = out[fy] || {};
    out[fy][q] = out[fy][q] || [];
    if (!out[fy][q].includes(og)) out[fy][q].push(og);
  }
  for (const fy of Object.keys(out)) for (const q of Object.keys(out[fy])) out[fy][q].sort();
  return out;
}

/**
 * Every document. Pure.
 * @param {{ rows: object[], nilRows: object[], window: {fy:string, quarters:string[]}[], stats: object, retrievedAt: string }} src
 *   rows: compact rows from selectRow (window only); stats: counts of the excluded source rows.
 */
function buildDocuments({ rows, nilRows = [], window, stats = {}, retrievedAt }, opts = {}) {
  const topPerYear = opts.topPerYear || TOP_PER_YEAR;
  const partSize = opts.partSize || TOP_PART_SIZE;
  const limits = { ...LIMITS, ...(opts.limits || {}) };
  const winMap = new Map(window.map((w) => [w.fy, w.quarters]));
  const { agreements, rejected, amendmentRecords, possibleRedisclosures } = groupAgreements(rows);
  const byFy = new Map(window.map((w) => [w.fy, []]));
  for (const a of agreements) byFy.get(agreementFy(a)).push(a);
  const rowsByFy = new Map(window.map((w) => [w.fy, 0]));
  for (const r of rows) rowsByFy.set(r.fy, rowsByFy.get(r.fy) + 1);
  const orgTitles = {};
  for (const r of rows) if (r.orgTitle) orgTitles[r.org] = r.orgTitle;
  const nil = nilReports(nilRows, winMap);
  const positive = (a) => a.last.value != null && a.last.value > 0;

  const summaryYears = [];
  const topDocs = [];
  const orgYears = new Map(); // og -> [{ fy, list }]
  for (const w of window) {
    const all = byFy.get(w.fy);
    const awards = all.filter((a) => a.award);
    const byOrg = new Map();
    for (const a of all) { const og = a.last.org; if (!byOrg.has(og)) byOrg.set(og, []); byOrg.get(og).push(a); }
    for (const [og, l] of byOrg) { if (!orgYears.has(og)) orgYears.set(og, []); orgYears.get(og).push({ fy: w.fy, list: l }); }
    const ranked = awards.filter(positive).sort(byValueThenRef).slice(0, topPerYear);
    const parts = [];
    for (let i = 0; i < ranked.length; i += partSize) parts.push(ranked.slice(i, i + partSize));
    parts.forEach((p, i) => {
      const id = topPartId(w.fy, i + 1);
      topDocs.push({ id, data: {
        id, jurisdiction: JURISDICTION, country: 'CA', officialSource: OFFICIAL_SOURCE, kind: KIND_TOP,
        fiscalYear: w.fy, part: i + 1, parts: parts.length, firstRank: i * partSize + 1, lastRank: i * partSize + p.length,
        agreements: p.map((a) => record(a, { withOrg: true })),
        source: { ...SOURCE }, licence: { ...LICENCE }, data_source_retrieved_at: retrievedAt, last_updated: retrievedAt,
      } });
    });
    const quarterAwards = Object.fromEntries(w.quarters.map((q) => [q, 0]));
    for (const a of awards) if (a.first.period && quarterAwards[a.first.period] != null) quarterAwards[a.first.period] += 1;
    summaryYears.push({
      fy: w.fy, label: fyLabel(w.fy), quarters: w.quarters, complete: w.quarters.length === 4,
      rows: rowsByFy.get(w.fy),
      agreementsByQuarter: w.quarters.map((q) => ({ period: q, agreements: quarterAwards[q] })),
      agreementsWithoutPeriod: awards.filter((a) => !a.first.period).length,
      ...aggregate(awards),
      amendmentRecords: all.length - awards.length,
      byDepartment: [...byOrg.entries()].map(([org, l]) => {
        const t = emptyTotals(); const aw = l.filter((a) => a.award); aw.forEach((a) => addTo(t, a));
        return { org, ...finishTotals(t), amendmentRecords: l.length - aw.length };
      }).sort((x, y) => y.value - x.value || y.amendmentRecords - x.amendmentRecords || (x.org < y.org ? -1 : 1)),
      programs: rankPrograms(awards, { withOrg: true, limit: TOP_N }),
      recipients: rankRecipients(awards, { limit: TOP_N }),
      nilReports: nil[w.fy] || {},
      largest: { size: ranked.length, smallestValue: ranked.length ? ranked[ranked.length - 1].last.value : null, parts: parts.map((p, i) => ({ id: topPartId(w.fy, i + 1), size: p.length, sha256: null })) },
    });
  }

  // One document per organization; the lists of largest awards and amendments shrink until the document fits.
  const orgDocs = [];
  for (const og of [...orgYears.keys()].sort()) {
    const years = orgYears.get(og).sort((a, b) => (a.fy < b.fy ? 1 : -1));
    const make = (n) => ({
      id: orgDocId(og), jurisdiction: JURISDICTION, country: 'CA', officialSource: OFFICIAL_SOURCE, kind: KIND_ORG,
      org: og, orgTitle: orgTitles[og] || null, profileOrgId: PROFILE_LINKS[og] || null,
      years: years.map(({ fy, list }) => {
        const awards = list.filter((a) => a.award);
        const amendments = list.filter((a) => !a.award);
        const ranked = awards.filter(positive).sort(byValueThenRef);
        const rankedAmendments = amendments.filter((a) => a.last.value != null && a.last.value !== 0)
          .sort((x, y) => Math.abs(y.last.value) - Math.abs(x.last.value) || byValueThenRef(x, y));
        const m = Math.max(ORG_AMENDMENTS_MIN, Math.floor(n / 4));
        return {
          fy, ...aggregate(awards),
          amendmentRecords: amendments.length,
          programs: rankPrograms(awards, { withOrg: false, limit: ORG_MAX_PROGRAMS, purposes: true }),
          programsTotal: new Set(awards.map((a) => nameKey(a.last.program))).size,
          recipients: rankRecipients(awards, { limit: ORG_TOP_RECIPIENTS }),
          largest: ranked.slice(0, n).map((a) => record(a)),
          largestOf: ranked.length,
          amendments: rankedAmendments.slice(0, m).map((a) => record(a)),
          amendmentsOf: rankedAmendments.length,
        };
      }),
      source: { ...SOURCE }, licence: { ...LICENCE }, data_source_retrieved_at: retrievedAt, last_updated: retrievedAt,
    });
    let n = ORG_LIST_PER_YEAR;
    let data = make(n);
    while (bytesOf(data) > limits.targetOrgDocBytes && n > ORG_LIST_MIN) { n = Math.max(ORG_LIST_MIN, Math.floor(n * 0.8)); data = make(n); }
    data.listedPerYear = n;
    orgDocs.push({ id: data.id, data });
  }

  for (const y of summaryYears) y.largest.parts.forEach((p) => { p.sha256 = contentHash(topDocs.find((d) => d.id === p.id).data); });
  const summary = {
    id: SUMMARY_ID, jurisdiction: JURISDICTION, country: 'CA', officialSource: OFFICIAL_SOURCE, kind: KIND_SUMMARY,
    fiscalYears: summaryYears.sort((a, b) => (a.fy < b.fy ? 1 : -1)),
    organizations: Object.fromEntries(orgDocs.map((d) => {
      const e = { id: d.id, title: d.data.orgTitle, sha256: contentHash(d.data) };
      if (d.data.profileOrgId) e.profileOrgId = d.data.profileOrgId;
      return [d.data.org, e];
    })),
    rejected: { ...rejected, ...stats.excluded },
    records: { awards: agreements.length - amendmentRecords, amendmentRecords, possibleRedisclosures },
    sourceRows: stats.sourceRows ?? null,
    labels: LABELS,
    privacy: 'Recipients of type P (individual or sole proprietorship) are shown without name or city.',
    source: { ...SOURCE }, licence: { ...LICENCE }, data_source_retrieved_at: retrievedAt, last_updated: retrievedAt,
  };
  return { summary, topDocs, orgDocs, agreements: agreements.length - amendmentRecords, amendmentRecords };
}

const allDocs = (docs) => [{ id: SUMMARY_ID, data: docs.summary }, ...docs.topDocs, ...docs.orgDocs];

/** Structural and arithmetic checks of the built documents. Pure. */
function validateDocuments(docs, limits = LIMITS) {
  const errors = [];
  const { summary, topDocs, orgDocs } = docs;
  if (summary.id !== SUMMARY_ID || summary.jurisdiction !== JURISDICTION) errors.push('summary identity');
  if (!summary.fiscalYears.length) errors.push('no fiscal year');
  if (orgDocs.length > limits.maxOrgDocs) errors.push(`${orgDocs.length} organization documents`);
  const ids = allDocs(docs).map((d) => d.id);
  if (new Set(ids).size !== ids.length) errors.push('duplicate document id');
  for (const d of allDocs(docs)) {
    if (bytesOf(d.data) > limits.maxDocBytes) errors.push(`${d.id}: ${bytesOf(d.data)} bytes`);
    if (d.data.id !== d.id || d.data.jurisdiction !== JURISDICTION || d.data.officialSource !== OFFICIAL_SOURCE) errors.push(`${d.id}: identity`);
  }
  const orgById = new Map(orgDocs.map((d) => [d.data.org, d.data]));
  for (const y of summary.fiscalYears) {
    if (!FY_RE.test(y.fy)) errors.push(`fiscal year ${y.fy}`);
    if (y.agreements < limits.minAgreementsPerYear) errors.push(`${y.fy}: only ${y.agreements} agreements`);
    const dSum = round2(y.byDepartment.reduce((n, d) => n + d.value, 0));
    const dCount = y.byDepartment.reduce((n, d) => n + d.agreements, 0);
    if (Math.abs(dSum - y.value) > 0.05 || dCount !== y.agreements) errors.push(`${y.fy}: departments do not add up to the year`);
    if (y.byDepartment.reduce((n, d) => n + d.amendmentRecords, 0) !== y.amendmentRecords) errors.push(`${y.fy}: amendment records do not add up`);
    const tSum = round2(Object.values(y.byType).reduce((n, v) => n + v, 0));
    if (Math.abs(tSum - y.value) > 0.05) errors.push(`${y.fy}: funding types do not add up`);
    for (const d of y.byDepartment) {
      const o = orgById.get(d.org);
      const oy = o && o.years.find((x) => x.fy === y.fy);
      if (!oy || oy.agreements !== d.agreements || oy.amendmentRecords !== d.amendmentRecords || Math.abs(oy.value - d.value) > 0.05) errors.push(`${y.fy} ${d.org}: organization document does not match`);
    }
    for (const p of y.largest.parts) if (!topDocs.some((t) => t.id === p.id)) errors.push(`${y.fy}: missing ${p.id}`);
  }
  const checkList = (at, list, { withOrg = false, amendments = false } = {}) => {
    const seen = new Set();
    for (const r of list) {
      const k = `${withOrg ? r.org : ''}|${r.ref}`;
      if (seen.has(k)) errors.push(`${at}: duplicate agreement ${r.ref}`);
      seen.add(k);
      const valueOk = amendments ? Number.isFinite(r.value) && r.value !== 0 : r.value > 0;
      if (!r.ref || !valueOk || (withOrg && !OG_RE.test(r.org))) errors.push(`${at} ${r.ref}: identifier or value`);
      if (amendments !== Number.isInteger(r.amendmentNo)) errors.push(`${at} ${r.ref}: ${amendments ? 'not an amendment record' : 'an amendment record among awards'}`);
      if (r.rtype === 'P' && (r.recipient || r.city)) errors.push(`${at} ${r.ref}: individual's name or city stored`);
    }
  };
  for (const t of topDocs) checkList(t.id, t.data.agreements, { withOrg: true });
  for (const o of orgDocs) {
    const refs = new Set();
    for (const y of o.data.years) {
      checkList(`${o.id} ${y.fy}`, y.largest);
      checkList(`${o.id} ${y.fy} amendments`, y.amendments, { amendments: true });
      for (const r of [...y.largest, ...y.amendments]) { if (refs.has(r.ref)) errors.push(`${o.id}: ${r.ref} in two years`); refs.add(r.ref); }
    }
  }
  return { errors };
}

function decide(stored, fresh) {
  if (!stored) return 'create';
  return contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update';
}
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

/**
 * Streaming CSV parser (RFC 4180: quoted fields, doubled quotes, newlines inside quotes). push(text) as chunks arrive,
 * then end(). onRow receives an object keyed by the header. Returns { push, end, header() }.
 */
function csvParser(onRow) {
  let header = null; let row = []; let f = ''; let q = false; let pendingQuote = false; let first = true;
  const emit = () => {
    row.push(f); f = '';
    if (!header) header = row.map((h, i) => (i === 0 ? h.replace(/^﻿/, '') : h).trim());
    else if (row.length > 1 || row[0] !== '') {
      if (row.length !== header.length) throw new Error(`a CSV row has ${row.length} fields, expected ${header.length}`);
      const o = {}; for (let i = 0; i < header.length; i += 1) o[header[i]] = row[i]; onRow(o);
    }
    row = [];
  };
  return {
    push(chunk) {
      let i = 0;
      if (first) { first = false; if (chunk.charCodeAt(0) === 0xfeff) i = 1; }
      for (; i < chunk.length; i += 1) {
        const c = chunk[i];
        if (pendingQuote) { pendingQuote = false; if (c === '"') { f += '"'; continue; } q = false; }
        if (q) { if (c === '"') pendingQuote = true; else f += c; continue; }
        if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') emit(); else if (c !== '\r') f += c;
      }
    },
    end() { if (pendingQuote) { pendingQuote = false; q = false; } if (q) throw new Error('the CSV ends inside a quoted field'); if (f || row.length) emit(); },
    header: () => header,
  };
}

const REQUIRED_COLUMNS = ['ref_number', 'amendment_number', 'amendment_date', 'agreement_type', 'recipient_type', 'recipient_legal_name',
  'recipient_operating_name', 'research_organization_name', 'recipient_country', 'recipient_province', 'recipient_city', 'prog_name_en',
  'prog_purpose_en', 'agreement_title_en', 'agreement_value', 'agreement_start_date', 'agreement_end_date', 'description_en', 'owner_org', 'owner_org_title'];

/** Streams the full CSV and keeps only the rows of the window (compact). Pure apart from the given text chunks. */
function collectRows({ window, today }) {
  const win = new Map(window.map((w) => [w.fy, w.quarters]));
  const rows = []; const excluded = {}; let sourceRows = 0; let checked = false;
  const p = csvParser((r) => {
    if (!checked) { const miss = REQUIRED_COLUMNS.filter((c) => !(c in r)); if (miss.length) throw new Error(`grants CSV: missing columns ${miss.join(', ')}`); checked = true; }
    sourceRows += 1;
    const x = selectRow(r, win, today, sourceRows);
    if (x.excluded) excluded[x.excluded] = (excluded[x.excluded] || 0) + 1; else rows.push(x);
  });
  return { push: (t) => p.push(t), end: () => { p.end(); return { rows, stats: { sourceRows, excluded } }; } };
}

/** Network limits for the 2.5 GB file: an idle cut-off and an overall cut-off per attempt, a bounded number of attempts. */
const FETCH_POLICY = { idleMs: 120 * 1000, totalMs: 60 * 60 * 1000, attempts: 3, retryDelayMs: 30 * 1000 };

async function streamCsv(url, { fetchImpl = globalThis.fetch, onText, policy = {}, log = () => {} }) {
  const pol = { ...FETCH_POLICY, ...policy };
  const ac = new AbortController();
  let idle; const total = setTimeout(() => ac.abort(new Error(`no complete file within ${pol.totalMs / 60000} min`)), pol.totalMs);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(new Error(`no data for ${pol.idleMs / 1000} s`)), pol.idleMs); };
  try {
    touch();
    const res = await fetchImpl(url, { redirect: 'follow', signal: ac.signal, headers: { 'user-agent': 'civic-voice-canada data refresh' } });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
    const ct = String(res.headers.get('content-type') || '');
    if (/html/i.test(ct)) { const e = new Error('received an HTML page instead of data'); e.retryable = false; throw e; }
    const expected = Number(res.headers.get('content-length')) || null;
    const dec = new TextDecoder('utf-8');
    let bytes = 0; let lastLog = 0;
    for await (const chunk of res.body) {
      touch();
      bytes += chunk.length;
      onText(dec.decode(chunk, { stream: true }));
      if (bytes - lastLog > 250e6) { lastLog = bytes; log(`${(bytes / 1e6).toFixed(0)} MB read`); }
    }
    onText(dec.decode());
    if (expected && bytes !== expected) { const e = new Error(`received ${bytes} of ${expected} bytes`); e.retryable = true; throw e; }
    return { bytes, expected, lastModified: res.headers.get('last-modified') || null };
  } catch (err) {
    if (err && err.retryable == null) err.retryable = true; // network errors, resets and timeouts
    throw err;
  } finally { clearTimeout(idle); clearTimeout(total); }
}

/**
 * Downloads the grants and nil-report files and keeps the window's rows. The full CSV must contain exactly the number of
 * rows the official data API reports (read before and after the download; a change in between is retried).
 * Any failure throws: the caller writes nothing and keeps the last verified documents.
 */
async function fetchSources({ now, fetchImpl = globalThis.fetch, log = () => {}, policy = {} }) {
  const pol = { ...FETCH_POLICY, ...policy };
  const window = coverage(now);
  const today = now.toISOString().slice(0, 10);
  // The row count is part of every attempt: a network failure, timeout, HTTP 429 or 5xx is retried like the download;
  // any other HTTP status, or a response without a count, fails at once.
  const apiTotal = async () => {
    let r;
    try {
      r = await fetchImpl(SOURCE.countUrl, { headers: { 'user-agent': 'civic-voice-canada data refresh' }, signal: AbortSignal.timeout(90000) });
    } catch (err) {
      const e = new Error(`row-count API: ${(err && err.message) || err}`); e.retryable = true; throw e;
    }
    if (!r.ok) { const e = new Error(`row-count API: HTTP ${r.status}`); e.retryable = r.status === 429 || r.status >= 500; throw e; }
    const j = await r.json();
    if (!j || !j.success || typeof j.result.total !== 'number') throw new Error('the data API did not report a row count');
    return j.result.total;
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      const before = await apiTotal();
      const c = collectRows({ window, today });
      const dl = await streamCsv(SOURCE.csvUrl, { fetchImpl, onText: c.push, policy: pol, log });
      const { rows, stats } = c.end();
      const after = await apiTotal();
      if (before !== after) { const e = new Error(`the dataset changed during the download (${before} -> ${after} rows)`); e.retryable = true; throw e; }
      if (stats.sourceRows !== after) { const e = new Error(`the CSV has ${stats.sourceRows} rows; the data API reports ${after}`); e.retryable = true; throw e; }
      const nilText = [];
      await streamCsv(SOURCE.nilCsvUrl, { fetchImpl, onText: (t) => nilText.push(t), policy: { ...pol, totalMs: 120000 } });
      const nilRows = []; const np = csvParser((r) => nilRows.push(r)); np.push(nilText.join('')); np.end();
      log(`grants: ${stats.sourceRows} source rows (${dl.bytes} bytes), ${rows.length} in ${window.map((w) => w.fy).join(', ')}; nil reports: ${nilRows.length}`);
      return { rows, nilRows, window, stats: { ...stats, apiTotal: after, bytes: dl.bytes, lastModified: dl.lastModified } };
    } catch (err) {
      if (!err.retryable || attempt >= pol.attempts) throw new Error(`grants source: ${err.message} (attempt ${attempt} of ${pol.attempts})`);
      log(`grants source: ${err.message}; retrying`);
      await new Promise((r) => setTimeout(r, pol.retryDelayMs));
    }
  }
}

module.exports = {
  COLLECTION, JURISDICTION, OFFICIAL_SOURCE, SUMMARY_ID, KIND_SUMMARY, KIND_TOP, KIND_ORG, FISCAL_YEARS_IN_WINDOW, TOP_PER_YEAR, TOP_PART_SIZE,
  ORG_LIST_PER_YEAR, TEXT, SOURCE, LICENCE, LABELS, VOLATILE_FIELDS, LIMITS, FETCH_POLICY, REQUIRED_COLUMNS,
  PROFILE_LINKS, money, nameKey, isBatch, looksLikePersonName, withoutPostalCode, agreementType, fiscalYearOfDate, quarterEnd, coverage, refPeriod, periodOfRef, selectRow, groupAgreements, record, aggregate, nilReports,
  topPartId, orgDocId, contentHash, planHash, allDocs, buildDocuments, validateDocuments, decide, isManaged, csvParser, collectRows,
  streamCsv, fetchSources,
};
