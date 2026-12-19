/**
 * Provincial / territorial Bills, New Laws and News tabs: ordering, official links and freshness.
 *
 * Records come from `subnational_bills/{CA-XX}/bills`. Many lack `introduced_date` (Nova Scotia, Northwest Territories),
 * so ordering uses the latest valid legislative date and then the bill number, never a Firestore orderBy on a field that
 * may be empty. Links are shown only when they point at the jurisdiction's own legislature; otherwise the legislature's
 * bills page is offered instead. Nothing here invents a date, a status or a link.
 */

/**
 * Official pages per jurisdiction: bills list, government news, and the hosts a bill link may point at.
 * `billsUpdated`: bills are refreshed from the official index (engine/ca-provincial-bills-update.cjs), which records each
 * check in subnational_bills/{CA-XX}/bills/_source; `billsTerms` is the legislature's reuse terms page (none is published
 * for the Northwest Territories or Nunavut, so their notice says factual information only).
 */
export const CA_PROVINCE_OFFICIAL = {
  'CA-ON': { legislature: 'Legislative Assembly of Ontario', bills: 'https://www.ola.org/en/legislative-business/bills/current', news: 'https://news.ontario.ca/en', newsName: 'Ontario Newsroom', hosts: ['ola.org'], billsUpdated: true, billsTerms: 'https://www.ola.org/en/office-assembly/copyright-privacy' },
  'CA-QC': { legislature: 'National Assembly of Québec', bills: 'https://www.assnat.qc.ca/fr/travaux-parlementaires/projets-loi/index.html', news: 'https://www.quebec.ca/nouvelles', newsName: 'Québec.ca — Nouvelles', hosts: ['assnat.qc.ca'], billsUpdated: true, billsTerms: 'https://www.assnat.qc.ca/en/propos-site/droits-propriete-intellectuelle.html' },
  'CA-BC': { legislature: 'Legislative Assembly of British Columbia', bills: 'https://www.leg.bc.ca/parliamentary-business/bills-and-legislation', news: 'https://news.gov.bc.ca/', newsName: 'BC Gov News', hosts: ['leg.bc.ca'], billsUpdated: true,
    // Historical session (founder decision 2026-12-17): shown with the bills so it is not read as the current session.
    billsSessionNote: 'These are the bills of the 43rd Parliament’s 2nd Session (February 12 – September 22, 2026), which ended when the Legislature was dissolved. Bills without Royal Assent did not pass. The 44th Parliament has not yet held a session.' },
  'CA-AB': { legislature: 'Legislative Assembly of Alberta', bills: 'https://www.assembly.ab.ca/assembly-business/bills/bills-by-legislature', news: 'https://www.alberta.ca/news', newsName: 'Alberta news', hosts: ['assembly.ab.ca'], billsUpdated: true, billsTerms: 'https://www.assembly.ab.ca/disclaimer' },
  'CA-MB': { legislature: 'Legislative Assembly of Manitoba', bills: 'https://web2.gov.mb.ca/bills/', news: 'https://news.gov.mb.ca/news/index.html', newsName: 'Manitoba news releases', hosts: ['web2.gov.mb.ca', 'gov.mb.ca'], billsUpdated: true, billsTerms: 'https://www.gov.mb.ca/legislature/copyright.html' },
  'CA-SK': { legislature: 'Legislative Assembly of Saskatchewan', bills: 'https://www.legassembly.sk.ca/legislative-business/bills/', news: 'https://www.saskatchewan.ca/government/news-and-media', newsName: 'Saskatchewan news and media', hosts: ['legassembly.sk.ca'], billsUpdated: true },
  'CA-NS': { legislature: 'Nova Scotia Legislature', bills: 'https://nslegislature.ca/legislative-business/bills-statutes/bills', news: 'https://news.novascotia.ca/', newsName: 'Nova Scotia news', hosts: ['nslegislature.ca'], billsUpdated: true, billsTerms: 'https://nslegislature.ca/legal/copyright' },
  'CA-NB': { legislature: 'Legislative Assembly of New Brunswick', bills: 'https://www.legnb.ca/en/legislation/bills', news: 'https://www.gnb.ca/news', newsName: 'Government of New Brunswick news', hosts: ['legnb.ca'], billsUpdated: true, billsTerms: 'https://www.legnb.ca/en/disclaimer' },
  'CA-NL': { legislature: 'House of Assembly of Newfoundland and Labrador', bills: 'https://www.assembly.nl.ca/HouseBusiness/Bills/', news: 'https://www.gov.nl.ca/releases/', newsName: 'Government of Newfoundland and Labrador news releases', hosts: ['assembly.nl.ca'], billsUpdated: true, billsTerms: 'https://www.assembly.nl.ca/CopyrightPrivacyStatement.aspx' },
  'CA-PE': { legislature: 'Legislative Assembly of Prince Edward Island', bills: 'https://www.assembly.pe.ca/legislative-business/house-records/bills', news: 'https://www.princeedwardisland.ca/en/news', newsName: 'Government of Prince Edward Island news', hosts: ['assembly.pe.ca'] },
  'CA-YT': { legislature: 'Yukon Legislative Assembly', bills: 'https://yukonassembly.ca/house-business/progress-bills', news: 'https://yukon.ca/en/news', newsName: 'Government of Yukon news', hosts: ['yukonassembly.ca'] },
  'CA-NT': { legislature: 'Legislative Assembly of the Northwest Territories', bills: 'https://www.ntlegislativeassembly.ca/documents-proceedings/bills', billsUpdated: true, news: 'https://www.gnwt.ca/newsroom', newsName: 'GNWT newsroom', hosts: ['ntlegislativeassembly.ca', 'ntassembly.ca'] },
  'CA-NU': { legislature: 'Legislative Assembly of Nunavut', bills: 'https://www.assembly.nu.ca/bills-and-legislation', billsUpdated: true, news: 'https://www.gov.nu.ca/', newsName: 'Government of Nunavut', hosts: ['assembly.nu.ca'] },
};

export const officialFor = (jId) => CA_PROVINCE_OFFICIAL[jId] || null;

/** A snapshot older than this is labelled as an old snapshot rather than as recent. */
export const FRESH_DAYS = 14;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' when `v` is a real calendar date in that form, else null. */
export function validDay(v) {
  if (typeof v !== 'string') return null;
  const m = ISO_DAY.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? v.trim() : null;
}

/** The record's latest legislative date and what it is: last activity first, then introduction. */
export function billActivity(b) {
  const last = validDay(b && b.last_action_date);
  const intro = validDay(b && b.introduced_date);
  if (last && (!intro || last >= intro)) return { date: last, kind: 'last_activity' };
  if (intro) return { date: intro, kind: 'introduced' };
  return { date: null, kind: null };
}

/** Leading bill number for ordering ("Bill 213" → 213, "67 - 20(1)" → 67, "Pr2" → 2); null when none. */
export function billNumberValue(b) {
  const m = /(\d+)/.exec(String((b && b.bill_number) || ''));
  return m ? Number(m[1]) : null;
}

/** Newest legislative date first; undated records after dated ones, highest bill number first. Does not mutate. */
export function sortBills(bills) {
  return [...(Array.isArray(bills) ? bills : [])].sort((a, b) => {
    const da = billActivity(a).date;
    const db = billActivity(b).date;
    if (da !== db) return da && db ? (da < db ? 1 : -1) : (da ? -1 : 1);
    const na = billNumberValue(a);
    const nb = billNumberValue(b);
    if (na !== nb) return na == null ? 1 : nb == null ? -1 : nb - na;
    return 0;
  });
}

/** The bill's own link when it is an https page on the jurisdiction's legislature; otherwise null. */
export function officialBillUrl(jId, url) {
  const o = officialFor(jId);
  if (!o || typeof url !== 'string') return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    return o.hosts.some((d) => h === d || h.endsWith(`.${d}`)) ? u.href : null;
  } catch (_) {
    return null;
  }
}

const STATUS_LABELS = {
  royal_assent: 'Royal Assent',
  in_progress: 'In progress',
  first_reading: 'First Reading',
  second_reading: 'Second Reading',
  third_reading: 'Third Reading',
  committee_of_the_whole: 'Committee of the Whole',
  not_passed: 'Did not pass (session ended)',
};

/** Display label for a stored status; null when the record has none. */
export function billStatusLabel(s) {
  if (typeof s !== 'string' || !s.trim()) return null;
  const k = s.trim().toLowerCase();
  if (STATUS_LABELS[k]) return STATUS_LABELS[k];
  if (k.includes('committee')) return 'In committee';
  return k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * When the records were collected and whether that is recent: the updater's last check (`source.checked_at`, from the
 * _source document) when there is one, otherwise the newest valid `last_updated` among the records.
 * @returns {{ collectedAt: string|null, stale: boolean }}
 */
export function snapshotFreshness(records, now = new Date(), source = null) {
  const checked = source && typeof source.checked_at === 'string' ? Date.parse(source.checked_at) : NaN;
  if (!Number.isNaN(checked)) return { collectedAt: new Date(checked).toISOString(), stale: now.getTime() - checked > FRESH_DAYS * 86400000 };
  let newest = null;
  for (const r of Array.isArray(records) ? records : []) {
    const t = r && typeof r.last_updated === 'string' ? Date.parse(r.last_updated) : NaN;
    if (!Number.isNaN(t) && (newest === null || t > newest)) newest = t;
  }
  if (newest === null) return { collectedAt: null, stale: true };
  return { collectedAt: new Date(newest).toISOString(), stale: now.getTime() - newest > FRESH_DAYS * 86400000 };
}

export function formatDay(isoOrDay) {
  const day = validDay(isoOrDay) || (typeof isoOrDay === 'string' ? isoOrDay.slice(0, 10) : null);
  if (!validDay(day)) return null;
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
