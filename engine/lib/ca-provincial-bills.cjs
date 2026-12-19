/**
 * Provincial / territorial bills from each legislature's official bill index, stored one document per bill in
 * subnational_bills/{CA-XX}/bills/{bill-<n>} (the collection and ids the app already reads). Updater:
 * engine/ca-provincial-bills-update.cjs.
 *
 * Nova Scotia (SRC-NS-001): the Legislature's bill status table for the current session, one request per run
 * (robots.txt asks for 10 seconds between requests; individual bill pages are not fetched). Reproduced for
 * non-commercial use under https://nslegislature.ca/legal/copyright; commercial use needs the Speaker's approval.
 * That is Civic Voice's operating decision recorded in the data source register, not permission from the Legislature.
 *
 * Northwest Territories (SRC-NT-001): the Legislative Assembly's paginated bills index, filtered by session (20 bills a
 * page): the current session and the three closed sessions already stored. Each row gives the number, title, link and
 * the completion date of each step (First Reading, Second Reading, Committee Review, Third Reading, Assent). The stage is
 * the furthest completed step; the page's "Current step" label is not used (it reads "Committee Review" on every bill).
 * Factual legislative metadata only, with attribution and a not-official notice: the Assembly publishes no reuse terms
 * (founder decision 2026-12-16; register entry Needs Review). Bill texts and descriptions are never fetched.
 *
 * Nunavut (SRC-NU-001): the Legislative Assembly's single "Bills and Legislation" page (bills currently before the
 * Assembly, 7th Assembly) with a dated column per step: notice, first and second reading, report from standing
 * committee, report from Committee of the Whole, third reading, assent. The stage is the furthest dated step. The page
 * gives no session number, so session is left empty. Bill numbers restart each session, so a stored bill whose first
 * reading date changes, that disappears, or that loses Royal Assent stops the update for review (a new session may be
 * reusing the number). Factual metadata only, with attribution (founder decision 2026-12-17; Needs Review).
 *
 * Newfoundland and Labrador (SRC-NL-001): the House of Assembly's "Progress of Bills" table for the current session
 * (51st General Assembly, 1st Session) with a dated column per step: first and second reading, Committee of the Whole,
 * third reading, Royal Assent. The bills index is read first: a session newer than the configured one stops the update
 * (bill numbers restart each session). Links are kept exactly as published (one is misspelled on the official site and
 * the corrected spelling is an error page); a bill without a link points to the session page. Factual metadata only,
 * with attribution, under the Speaker's published permission (non-commercial; founder decision 2026-12-17; Needs Review).
 *
 * British Columbia (SRC-BC-001): the Legislative Assembly's public JSON feed behind its "Progress of Bills" page
 * (api.lims.leg.bc.ca), two requests: the session list (one read-only GraphQL query, POST) and the session's bills.
 * The configured session is the 43rd Parliament's 2nd Session, which ended at dissolution (2026-09-22): its bills are
 * historical records, and a bill without Royal Assent is "not_passed". Any newer session (the 44th Parliament has none
 * yet) stops the update for review. Every field read is type-checked; an unexpected shape stops the update. Links are
 * built only from the document paths in the feed. Ids: government bills bill-<n>, members' bills bill-m<n>, private
 * bills bill-pr<n>. Factual metadata only (founder decision 2026-12-17; Needs Review): no Act chapter numbers, no sponsors.
 *
 * Ontario (SRC-ON-001): the Legislative Assembly's "Current bills" page (ola.org), which lists every bill of the session
 * on one page with its dated event history (date, stage, event, outcome, committee). ola.org refuses automated requests,
 * so this source is never downloaded: a person saves the official page from a browser and the updater reads that file
 * (--from-file). The page's session note must read exactly "The 44th Parliament, 1st Session began on April 14, 2025."
 * and every bill link must be in that session; anything else (prorogation, a new session, dissolution) stops the update
 * for a reviewed decision. A saved page is checked for completeness: every bill block must parse and public bill numbers
 * must run from 1 without gaps (private bill numbers have gaps on the official page). Stage: Royal Assent; ruled out of
 * order; defeated (latest event a vote that was lost); in committee (latest event names a committee); otherwise the
 * furthest reading. Ids: public bills bill-<n>, private bills bill-pr<n>. Factual metadata only, with attribution, under
 * the Speaker's published permission for non-commercial excerpts (founder decision 2026-12-17; Needs Review): no sponsors.
 *
 * New Brunswick (SRC-NB-001): the Legislative Assembly's bills list filtered to the current session (61st Legislature,
 * 3rd Session; 20 bills a page) and each bill's own page, whose "Progression Timeline" dates every stage. robots.txt
 * asks for 10 seconds between requests (about 23 requests a run). The session selector's newest entry must be the
 * configured session with its open-ended label "(2026-)"; a newer session, or the session closing, stops the update
 * for a reviewed decision. The list's status gives the stage ("Second Reading (Motion Defeated)" is defeated); dates
 * come from the timeline, and the list's introduced date must equal the timeline's First Reading date. Factual metadata
 * only, with attribution and a not-official notice under the Assembly's published disclaimer (founder decision
 * 2026-12-18; Needs Review): no sponsors, no bill types.
 *
 * Alberta (SRC-AB-001): two requests to the Legislative Assembly of Alberta. First the "Bills by Legislature" page,
 * whose selected (newest) session must be "Legislature 31, Session 2" with no later session linked; a new session stops
 * the update for a reviewed decision. Then the session's Assembly Dashboard, one page listing every bill with its dated
 * readings (1R, 2R, CW, 3R, RA; "CF" coming-into-force entries are not dates and are ignored). Bill numbers restart
 * every session (government 1…, private members' 201…, private Pr1…), and each series must be complete. Titles drop the
 * page's legend markers ("*" amendment passed, "($)" money bill). Sponsors are cleared: the 2026-05-31 legacy records
 * carried them, and only factual metadata is kept (founder decision 2026-12-18; Needs Review; commercial use needs the
 * Speaker's written approval).
 *
 * Quebec (SRC-QC-001): two requests to the Assemblée nationale du Québec, 10 seconds apart. First the English bills
 * list for the session (44th Legislature, 1st Session): its session selector's first entry must be the configured
 * session marked "Current session", and that entry must be the page shown; a new session stops the update for a
 * reviewed decision. The list gives each bill's number, the Assembly's English title, its stage page and the last stage
 * completed. Then the French bill-progress report ("Cheminement des projets de loi") for the same session, which dates
 * every stage of every bill on one page. Every bill must appear in both; the list's last stage completed must be in the
 * report, followed only by committee sittings still under way; every stage name must be a known one (anything else,
 * such as a withdrawal, stops the update for review); stages must be dated and in date order (only a final committee
 * stage naming a committee that has not sat yet may be undated). A bill carried over from an earlier session links to
 * that session's pages and stops the update for review. The status is the latest stage: introduced, committee
 * (consultations and detailed study), adoption in principle, report stage, passed, Royal Assent. Factual metadata only, with attribution and a not-official notice under the Assembly's terms
 * (non-commercial, unmodified, credited; commercial use needs the Assembly's permission; founder decision 2026-12-18;
 * Needs Review): no sponsors, no bill types, no chapter numbers.
 *
 * Saskatchewan (SRC-SK-001): two requests to the Legislative Assembly of Saskatchewan, 10 seconds apart. First the
 * Bills page: the link under "Current Bills before the Assembly" to the Progress of Bills PDF, and the newest session in
 * the list of previous sessions (a new session stops the update for review). Then the PDF itself, read by position: each
 * date is placed in the column whose heading it sits under (1st Reading, Royal Recommendation, committee, 2nd Reading,
 * committee report, amendment, 3rd Reading, Royal Assent). Every page must carry the configured session heading and the
 * expected column headings; an unknown entry, a missing date, stages out of order, a gap in the numbering, a private bill
 * or a bill without its own link in the PDF stops the update. The Royal Recommendation date and the coming-into-force
 * code are read but not stored. Each bill links to its PDF on docs.legassembly.sk.ca (never fetched). Titles are the
 * English title (a bilingual bill's French title after " / " is dropped). Factual metadata only, with attribution and a
 * not-official notice: the Assembly publishes no reuse terms (register entry Needs Review). saskatchewan.ca is never
 * requested (its robots.txt excludes AI agents).
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'subnational_bills';
const SOURCE_DOC_ID = '_source';
const KIND = 'ca_provincial_bills_source';

/** Stage keys used in the Nova Scotia status table (legend on the bills page). */
const NS_STATUS = Object.freeze({
  1: 'first_reading',
  2: 'second_reading',
  LA: 'law_amendments_committee',
  PB: 'public_bills_committee',
  PL: 'private_local_bills_committee',
  WH: 'committee_of_the_whole_house',
  3: 'third_reading',
  RA: 'royal_assent',
});

const SOURCES = Object.freeze({
  'CA-NS': Object.freeze({
    id: 'SRC-NS-001',
    legislature_name: 'Nova Scotia Legislature',
    index_url: 'https://nslegislature.ca/legislative-business/bills-statutes/bills',
    fetch_hosts: ['nslegislature.ca'],
    terms_url: 'https://nslegislature.ca/legal/copyright',
    attribution: 'Bill titles, numbers, stages and dates from the Nova Scotia Legislature (nslegislature.ca). Reproduced for non-commercial use; not an official version.',
    legislature: 65,
    session: 1,
    session_label: 'Assembly 65, Session 1',
    bill_path: '/legislative-business/bills-statutes/bills/assembly-65-session-1/bill-',
    status_map: NS_STATUS,
    min_bills: 250,
    max_bills: 1500,
    id_pattern: /^bill-\d+$/,
    parse: parseNsIndex,
  }),
  'CA-NT': Object.freeze({
    id: 'SRC-NT-001',
    legislature_name: 'Legislative Assembly of the Northwest Territories',
    index_url: 'https://www.ntlegislativeassembly.ca/documents-proceedings/bills',
    fetch_hosts: ['www.ntlegislativeassembly.ca'],
    terms_url: null,
    attribution: 'Bill numbers, titles, stages and stage dates from the Legislative Assembly of the Northwest Territories (ntlegislativeassembly.ca). Factual information only; not an official version.',
    session_label: '20th Assembly, 1st Session (current); closed sessions 19(2), 19(1), 18(3)',
    // The current session is refreshed; the closed sessions hold bills already stored and are re-read for their final stages.
    sessions: Object.freeze([
      { key: '134', label: '1st Session (20th)', suffix: '20(1)', legislature: 20, session: 1, current: true },
      { key: '132', label: '2nd Session (19th)', suffix: '19(2)', legislature: 19, session: 2 },
      { key: '130', label: '1st Session (19th)', suffix: '19(1)', legislature: 19, session: 1 },
      { key: '129', label: '3rd Session (18th)', suffix: '18(3)', legislature: 18, session: 3 },
    ]),
    // Every session option the index offered on 2026-12-16; a new one (a new session or assembly) stops the update for review.
    known_session_keys: Object.freeze(['134', '144', '133', '132', '130', '129', '128', '127', '126', '125', '124', '123', '122', '121', '120', '119', '118', '117', '135']),
    // Most bills link to /documents-proceedings/bills/<slug>; a few older pages are /content/<slug> (both served by the Assembly).
    bill_path_prefixes: Object.freeze(['/documents-proceedings/bills/', '/content/']),
    max_pages: 15,
    pause_ms: 5000,
    min_bills: 150,
    max_bills: 2000,
    id_pattern: /^bill-\d+_-_\d+_\d+_$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-NL': Object.freeze({
    id: 'SRC-NL-001',
    legislature_name: 'House of Assembly of Newfoundland and Labrador',
    index_url: 'https://www.assembly.nl.ca/HouseBusiness/Bills/',
    session_path: 'ga51session1',
    fetch_hosts: ['www.assembly.nl.ca'],
    terms_url: 'https://www.assembly.nl.ca/CopyrightPrivacyStatement.aspx',
    attribution: 'Bill titles, numbers, stages and dates from the House of Assembly of Newfoundland and Labrador (assembly.nl.ca). Reproduced for non-commercial use; not an official version.',
    session_label: '51st General Assembly, 1st Session',
    legislature: 51,
    session: 1,
    min_bills: 1,
    max_bills: 300,
    id_pattern: /^bill-\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-BC': Object.freeze({
    id: 'SRC-BC-001',
    legislature_name: 'Legislative Assembly of British Columbia',
    index_url: 'https://www.leg.bc.ca/parliamentary-business/overview/43rd-parliament/2nd-session/bills/progress-of-bills',
    sessions_url: 'https://api.lims.leg.bc.ca/graphql',
    feed_url: 'https://api.lims.leg.bc.ca/pdms/bills/progress-of-bills/206',
    session_id: 206,
    session_end: '2026-09-22',
    doc_path: '/ldp/43rd2nd/',
    link_base: 'https://www.leg.bc.ca/parliamentary-business/overview/43rd-parliament/2nd-session/bills/',
    fetch_hosts: ['api.lims.leg.bc.ca'],
    terms_url: 'https://www.leg.bc.ca/copyright',
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of British Columbia (leg.bc.ca). Factual information only; not an official version (the printed version is official).',
    session_label: '43rd Parliament, 2nd Session (February 12 – September 22, 2026; ended at dissolution)',
    legislature: 43,
    session: 2,
    min_bills: 40,
    max_bills: 60,
    id_pattern: /^bill-(m|pr)?\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-ON': Object.freeze({
    id: 'SRC-ON-001',
    legislature_name: 'Legislative Assembly of Ontario',
    index_url: 'https://www.ola.org/en/legislative-business/bills/current',
    // Never downloaded: ola.org refuses automated requests. The updater reads a page saved from a browser (--from-file).
    manual_file: true,
    fetch_hosts: [],
    session_note: 'The 44th Parliament, 1st Session began on April 14, 2025.',
    bill_path: '/en/legislative-business/bills/parliament-44/session-1/',
    link_base: 'https://www.ola.org',
    terms_url: 'https://www.ola.org/en/office-assembly/copyright-privacy',
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of Ontario (ola.org). Reproduced for non-commercial use; not an official version.',
    session_label: '44th Parliament, 1st Session (began April 14, 2025)',
    legislature: 44,
    session: 1,
    min_bills: 234,
    max_bills: 499,
    id_pattern: /^bill-(pr)?\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-AB': Object.freeze({
    id: 'SRC-AB-001',
    legislature_name: 'Legislative Assembly of Alberta',
    index_url: 'https://www.assembly.ab.ca/assembly-business/bills/bills-by-legislature',
    dashboard_url: 'https://www.assembly.ab.ca/assembly-business/assembly-dashboard?legl=31&session=2&sectionb=d',
    session_text: 'Legislature 31, Session 2',
    bill_url: 'https://www.assembly.ab.ca/assembly-business/bills/bill?billinfoid=',
    request_gap_ms: 5000,
    fetch_hosts: ['www.assembly.ab.ca'],
    terms_url: 'https://www.assembly.ab.ca/disclaimer',
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of Alberta. Not an official version; not affiliated with or endorsed by the Assembly.',
    session_label: '31st Legislature, 2nd Session (opened October 23, 2025)',
    legislature: 31,
    session: 2,
    min_bills: 66,
    max_bills: 400,
    id_pattern: /^bill-(pr)?\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'sponsor', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-QC': Object.freeze({
    id: 'SRC-QC-001',
    legislature_name: 'National Assembly of Québec',
    index_url: 'https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projets-loi-44-1.html',
    report_url: 'https://www.assnat.qc.ca/fr/travaux-parlementaires/projets-loi/rapport/projets-loi-44-1.html',
    session_option: 'Current session - 44th Legislature, 1st Session (December 1, 2026 - )',
    report_session_text: '44e législature, 1re session (1 décembre 2026 - )',
    bill_path: '/en/travaux-parlementaires/projets-loi/projet-loi-',
    bill_suffix: '-44-1.html',
    link_base: 'https://www.assnat.qc.ca',
    request_gap_ms: 10000,
    fetch_hosts: ['www.assnat.qc.ca'],
    terms_url: 'https://www.assnat.qc.ca/en/propos-site/droits-propriete-intellectuelle.html',
    attribution: 'Bill numbers, titles, stages and dates from the National Assembly of Québec (assnat.qc.ca). Factual information only; not an official version.',
    session_label: '44th Legislature, 1st Session (opened December 1, 2026)',
    legislature: 44,
    session: 1,
    min_bills: 9,
    max_bills: 400,
    id_pattern: /^bill-\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-SK': Object.freeze({
    id: 'SRC-SK-001',
    legislature_name: 'Legislative Assembly of Saskatchewan',
    index_url: 'https://www.legassembly.sk.ca/legislative-business/bills/',
    session_heading: '30th Legislature 3rd Session',
    previous_session_text: '2nd Session 30th Legislature',
    bill_pdf_base: 'https://docs.legassembly.sk.ca/legdocs/Bills/30L3S/Bill30-',
    request_gap_ms: 10000,
    fetch_hosts: ['www.legassembly.sk.ca'],
    terms_url: null,
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of Saskatchewan (legassembly.sk.ca). Factual information only; not an official version.',
    session_label: '30th Legislature, 3rd Session',
    legislature: 30,
    session: 3,
    min_bills: 38,
    max_bills: 400,
    id_pattern: /^bill-\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-MB': Object.freeze({
    id: 'SRC-MB-001',
    legislature_name: 'Legislative Assembly of Manitoba',
    // Never downloaded: www.gov.mb.ca excludes AI agents in robots.txt, and web2.gov.mb.ca is treated the same way
    // (CV-ISS-032). The updater reads two files saved from a browser (--from-file twice): the session's bills page and
    // the Status of Bills PDF.
    manual_file: true,
    manual_file_count: 2,
    index_url: 'https://web2.gov.mb.ca/bills/43-4/index.php',
    status_pdf_url: 'https://www.gov.mb.ca/legislature/business/billstatus.pdf',
    list_heading: 'Fourth Session, Forty-third Legislature',
    list_session: '43 - 4',
    pdf_heading: 'FOURTHSESSION,FORTY-THIRDLEGISLATURE',
    bill_page_base: 'https://web2.gov.mb.ca/bills/43-4/',
    terms_url: 'https://www.gov.mb.ca/legislature/copyright.html',
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of Manitoba. Reproduced for non-commercial use; not an official version.',
    session_label: '43rd Legislature, 4th Session (opened November 17, 2026)',
    legislature: 43,
    session: 4,
    min_bills: 33,
    max_bills: 400,
    id_pattern: /^bill-\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-NB': Object.freeze({
    id: 'SRC-NB-001',
    legislature_name: 'Legislative Assembly of New Brunswick',
    index_url: 'https://www.legnb.ca/en/legislation/bills?legsession=36',
    session_value: '36',
    session_option: '61st Legislature - 3rd Session (2026-)',
    session_text: '61st Legislature - 3rd Session',
    bill_path: '/en/legislation/bills/61/3/',
    link_base: 'https://www.legnb.ca',
    request_gap_ms: 10000,
    fetch_hosts: ['www.legnb.ca'],
    terms_url: 'https://www.legnb.ca/en/disclaimer',
    attribution: 'Bill numbers, titles, stages and dates from the Legislative Assembly of New Brunswick (legnb.ca). Factual information only; not an official version.',
    session_label: '61st Legislature, 3rd Session (opened October 20, 2026)',
    legislature: 61,
    session: 3,
    min_bills: 1,
    max_bills: 200,
    id_pattern: /^bill-\d+$/,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
  'CA-NU': Object.freeze({
    id: 'SRC-NU-001',
    legislature_name: 'Legislative Assembly of Nunavut',
    index_url: 'https://www.assembly.nu.ca/bills-and-legislation',
    fetch_hosts: ['www.assembly.nu.ca'],
    terms_url: null,
    attribution: 'Bill numbers, titles, stages and stage dates from the Legislative Assembly of Nunavut (assembly.nu.ca). Factual information only; not an official version.',
    session_label: '7th Legislative Assembly (bills currently before the Assembly; session number not published)',
    legislature: 7,
    session: null,
    min_bills: 1,
    max_bills: 200,
    id_pattern: /^bill-\d+$/,
    parse: parseNuIndex,
    managed_fields: Object.freeze(['bill_number', 'title', 'status', 'last_action_date', 'introduced_date', 'jurisdiction', 'legislature', 'session', 'source_url']),
  }),
});

const decode = (s) => String(s)
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const clean = (s) => decode(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "March 9, 2026" → "2026-03-09", or null. */
function parseLongDate(text) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(String(text).trim());
  if (!m) return null;
  const mo = MONTHS.indexOf(m[1].toLowerCase());
  if (mo < 0) return null;
  const iso = `${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[2]) ? null : iso;
}

/**
 * Parses the Nova Scotia bill status page. Returns the session label from the page title and one raw row per bill;
 * throws when the page does not have the expected structure.
 */
function parseNsIndex(html) {
  const page = String(html || '');
  const title = /<title>([^<]*)<\/title>/i.exec(page);
  const session = title ? clean(title[1]).replace(/^Nova Scotia Legislature\s*-\s*/, '') : '';
  const tables = page.match(/<table[^>]*class="[^"]*views-table[^"]*"[\s\S]*?<\/table>/gi) || [];
  if (tables.length !== 1) throw new Error(`expected one bill table, found ${tables.length}`);
  const body = /<tbody>([\s\S]*?)<\/tbody>/i.exec(tables[0]);
  if (!body) throw new Error('bill table has no body');
  const rows = [];
  for (const tr of body[1].match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = tr.match(/<td[\s\S]*?<\/td>/gi) || [];
    if (cells.length !== 5) throw new Error(`bill row has ${cells.length} cells (5 expected)`);
    const link = /<a href="([^"]+)">([\s\S]*?)<\/a>/i.exec(cells[0]);
    const type = cells[0].split(/<br\s*\/?>/i)[1];
    const status = /<span class="bill-status-key">([^<]*)<\/span>/i.exec(cells[2]);
    rows.push({
      href: link ? decode(link[1]) : '',
      title: link ? clean(link[2]) : '',
      bill_type: type !== undefined ? clean(type) : '',
      number: clean(cells[1]),
      status_key: status ? clean(status[1]) : '',
      last_activity: clean(cells[3]),
    });
  }
  return { session, rows };
}

const NT_STEPS = ['First Reading', 'Second Reading', 'Committee Review', 'Third Reading', 'Assent'];
const NT_STATUS = Object.freeze({ 'First Reading': 'first_reading', 'Second Reading': 'second_reading', 'Committee Review': 'committee_review', 'Third Reading': 'third_reading', Assent: 'royal_assent' });

/** One page of the Northwest Territories bills index: the session options (and which is selected) and the bill rows. */
function parseNtPage(html) {
  const page = String(html || '');
  const select = /<select[^>]*name="assembly_session"[\s\S]*?<\/select>/i.exec(page);
  if (!select) throw new Error('bills page has no session filter');
  const options = [...select[0].matchAll(/<option value="([^"]+)"( selected="selected")?>([^<]*)<\/option>/g)].map((m) => ({ value: m[1], selected: !!m[2], label: clean(m[3]) }));
  const selected = (options.find((o) => o.selected) || {}).value || null;
  if (/<div class="view-empty">/.test(page) && !/<tbody/.test(page)) return { options, selected, rows: [] };
  const body = /<tbody>([\s\S]*?)<\/tbody>/i.exec(page);
  if (!body) throw new Error('bills page has neither a bill table nor an empty-result notice');
  const rows = body[1].split(/<tr[^>]*>/).slice(1).map((tr) => {
    const num = /views-field-field-bill-number">([^<]*)</.exec(tr);
    const link = /<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(tr);
    const steps = {};
    for (const m of tr.matchAll(/<br>\s*([A-Za-z ]+?) -\s*(Completed on ([A-Za-z]+ \d{1,2}, \d{4})|Not completed)/g)) steps[m[1].trim()] = m[3] || null;
    return { number: num ? clean(num[1]) : '', href: link ? decode(link[1]) : '', title: link ? clean(link[2]) : '', steps };
  });
  return { options, selected, rows };
}

/** Downloads every page of each configured session (pausing between requests). Throws on any unexpected page. */
async function fetchNt(src, { fetchText, sleep }) {
  const out = { options: null, sessions: [] };
  let first = true;
  for (const def of src.sessions) {
    const rows = [];
    for (let p = 0; ; p += 1) {
      if (p >= src.max_pages) throw new Error(`session ${def.suffix}: more than ${src.max_pages} pages`);
      if (!first) await sleep(src.pause_ms);
      first = false;
      const page = parseNtPage(await fetchText(`${src.index_url}?assembly_session=${def.key}&page=${p}`));
      if (page.selected !== def.key) throw new Error(`session ${def.suffix}: the page did not apply the session filter`);
      if (!out.options) out.options = page.options;
      if (!page.rows.length) break;
      rows.push(...page.rows);
    }
    if (!rows.length) throw new Error(`session ${def.suffix}: no bills listed`);
    out.sessions.push({ def, rows });
  }
  return out;
}

/** Downloads and parses a jurisdiction's index. */
// Nunavut columns (the table's header ids), in step order; the notice column is read but is not a stage.
const NU_STEPS = Object.freeze([
  ['field-first-reading', 'first_reading'],
  ['field-second-reading', 'second_reading'],
  ['field-reported', 'committee_review'],
  ['field-reported-whole', 'committee_of_the_whole_house'],
  ['field-third-reading', 'third_reading'],
  ['field-date-of-assent', 'royal_assent'],
]);

/** The Nunavut bills page: one row per bill with the displayed date of each step (null when blank). */
function parseNuIndex(html) {
  const page = String(html || '');
  const table = /<table class="views-table[\s\S]*?<\/table>/i.exec(page);
  if (!table) throw new Error('bills page has no bill table');
  const cols = [...table[0].matchAll(/<th id="view-([a-z-]+)-table-column"/g)].map((m) => m[1]);
  const need = ['title', 'field-date-of-notice', ...NU_STEPS.map(([c]) => c)];
  if (need.some((c) => !cols.includes(c))) throw new Error(`bill table columns changed (${cols.join(', ')})`);
  const body = /<tbody>([\s\S]*?)<\/tbody>/i.exec(table[0]);
  if (!body) throw new Error('bill table has no rows');
  const rows = body[1].split(/<tr[^>]*>/).slice(1).map((tr) => {
    const cell = {};
    for (const m of tr.matchAll(/<td headers="view-([a-z-]+)-table-column"[^>]*>([\s\S]*?)<\/td>/g)) cell[m[1]] = m[2];
    const t = cell.title || '';
    const link = /<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(t);
    const dates = {};
    for (const c of need.slice(1)) {
      const v = clean(cell[c] || '');
      dates[c] = v || null;
    }
    return { number: clean((/<strong>\s*([^<]*)<br/i.exec(t) || [])[1] || ''), href: link ? decode(link[1]) : '', title: link ? clean(link[2]) : '', dates };
  });
  return { rows };
}

function normalizeNu(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const warnings = [];
  parsed.rows.forEach((r, i) => {
    const where = `row ${i + 1}`;
    const m = /^BILL (\d{1,4})$/i.exec(r.number);
    if (!m) { rejected.push(`${where}: bill number "${r.number}"`); return; }
    const n = Number(m[1]);
    const id = `bill-${n}`;
    if (!/^\/sites\/default\/files\/[^\s"<>?#]+$/.test(r.href)) { rejected.push(`${where}: link ${r.href}`); return; }
    if (!r.title || r.title.length > 400 || /[<>]/.test(r.title)) { rejected.push(`${where}: title`); return; }
    const dates = {};
    for (const [c, k] of [['field-date-of-notice', 'notice'], ...NU_STEPS]) {
      if (r.dates[c] === null) continue;
      const d = parseLongDate(r.dates[c]);
      if (!d) { rejected.push(`${where}: ${c} date "${r.dates[c]}"`); return; }
      dates[k] = d;
    }
    const done = NU_STEPS.map(([, k]) => k).filter((k) => dates[k]);
    // A bill with notice only has not been introduced yet: listed as notice given, no introduction date.
    const status = done.length ? done[done.length - 1] : (dates.notice ? 'notice_given' : null);
    if (!status) { rejected.push(`${where}: no dated step`); return; }
    const order = NU_STEPS.map(([, k]) => k);
    const gaps = order.slice(0, order.indexOf(status)).filter((k) => !dates[k] && !['committee_review', 'committee_of_the_whole_house'].includes(k));
    if (gaps.length) warnings.push(`${id}: ${status} dated but no date for ${gaps.join(', ')}`);
    if (bills[id]) { rejected.push(`${where}: bill ${n} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${n}`,
      title: r.title,
      status,
      last_action_date: Object.values(dates).sort().pop(),
      introduced_date: dates.first_reading || '',
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `https://${src.fetch_hosts[0]}${r.href}`,
    };
  });
  return { bills, rejected, warnings };
}

// Newfoundland and Labrador columns after "No." and "Bill", in order; "Amendments" and "Act" are read but not stored.
const NL_COLS = Object.freeze(['first_reading', 'second_reading', 'committee_of_the_whole_house', 'amendments', 'third_reading', 'royal_assent', 'act']);
const NL_STEPS = Object.freeze(['first_reading', 'second_reading', 'committee_of_the_whole_house', 'third_reading', 'royal_assent']);

/** Session directories listed on the Newfoundland and Labrador bills index (e.g. ga51session1). */
function parseNlIndex(html) {
  const keys = [...new Set([...String(html || '').matchAll(/href="(?:\/HouseBusiness\/Bills\/)?(ga(\d+)session(\d+))\/"/gi)].map((m) => m[1].toLowerCase()))];
  if (!keys.length) throw new Error('bills index lists no sessions');
  const order = (k) => { const m = /^ga(\d+)session(\d+)$/.exec(k); return Number(m[1]) * 100 + Number(m[2]); };
  return keys.sort((a, b) => order(a) - order(b));
}

/**
 * The Newfoundland and Labrador session table. The published HTML omits most opening <tr> tags, so rows are split on
 * </tr>. Rows with no bill number (the empty template row) are skipped.
 */
function parseNlSession(html) {
  const page = String(html || '');
  const table = /<table class="bills[\s\S]*?<\/table>/i.exec(page);
  if (!table) throw new Error('session page has no bill table');
  const head = (/<thead>([\s\S]*?)<\/thead>/i.exec(table[0]) || [])[1] || '';
  const ths = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => clean(m[1]).toLowerCase());
  const want = ['no.', 'bill', 'first reading', 'second reading', 'committee*', 'amendments', 'third reading', 'royal assent', 'act'];
  if (ths.join('|') !== want.join('|')) throw new Error(`bill table columns changed (${ths.join(', ')})`);
  const rows = [];
  for (const chunk of table[0].replace(/<thead>[\s\S]*?<\/thead>/i, '').split(/<\/tr>/i)) {
    const cells = [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 9) continue;
    const number = clean(cells[0]);
    if (!number) continue;
    const link = /<a\s[^>]*href="([^"]+)"/i.exec(cells[1]);
    const row = { number, href: link ? decode(link[1]) : '', title: clean(cells[1]), dates: {} };
    NL_COLS.forEach((k, i) => { row.dates[k] = clean(cells[i + 2]) || null; });
    rows.push(row);
  }
  return { rows };
}

async function fetchNl(src, { fetchText, sleep }) {
  const sessions = parseNlIndex(await fetchText(src.index_url));
  const latest = sessions[sessions.length - 1];
  if (!sessions.includes(src.session_path)) throw new Error(`bills index no longer lists ${src.session_path}`);
  if (latest !== src.session_path) throw new Error(`a newer session (${latest}) is listed; the stored bills need a reviewed decision before updating`);
  await sleep(3000);
  return parseNlSession(await fetchText(`${src.index_url}${src.session_path}/`));
}

function normalizeNl(jId, parsed) {
  const src = SOURCES[jId];
  const base = `${src.index_url}${src.session_path}/`;
  const bills = {};
  const rejected = [];
  const warnings = [];
  parsed.rows.forEach((r, i) => {
    const where = `row ${i + 1}`;
    const m = /^(\d{1,4})\.?$/.exec(r.number);
    if (!m) { rejected.push(`${where}: bill number "${r.number}"`); return; }
    const n = Number(m[1]);
    const id = `bill-${n}`;
    if (r.href && !/^[A-Za-z0-9_-]+\.htm$/.test(r.href)) { rejected.push(`${where}: link ${r.href}`); return; }
    if (!r.title || r.title.length > 400 || /[<>]/.test(r.title)) { rejected.push(`${where}: title`); return; }
    const dates = {};
    for (const k of NL_STEPS) {
      if (r.dates[k] === null) continue;
      // One known misspelling on the official page ("Novemeber"); any other unreadable date still rejects the run.
      const text = r.dates[k].replace(/^Novemeber /, 'November ');
      if (text !== r.dates[k]) warnings.push(`${id}: official date "${r.dates[k]}" read as "${text}"`);
      const d = parseLongDate(text);
      if (!d) { rejected.push(`${where}: ${k} date "${r.dates[k]}"`); return; }
      dates[k] = d;
    }
    const done = NL_STEPS.filter((k) => dates[k]);
    const status = done.length ? done[done.length - 1] : 'notice_given';
    const gaps = NL_STEPS.slice(0, NL_STEPS.indexOf(status)).filter((k) => !dates[k]);
    if (done.length && gaps.length) warnings.push(`${id}: ${status} dated but no date for ${gaps.join(', ')}`);
    if (!r.href) warnings.push(`${id}: no link on the official page; the session page is used`);
    if (bills[id]) { rejected.push(`${where}: bill ${n} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${n}`,
      title: r.title,
      status,
      last_action_date: done.length ? Object.values(dates).sort().pop() : '',
      introduced_date: dates.first_reading || '',
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: r.href ? `${base}${r.href}` : base,
    };
  });
  return { bills, rejected, warnings };
}

// British Columbia ---------------------------------------------------------------------------------------------
const BC_STEPS = Object.freeze(['firstReading', 'secondReading', 'committeeReading', 'reportReading', 'thirdReading', 'royalAssent']);
const BC_TYPES = Object.freeze({ 1: { id: '', label: '' }, 2: { id: 'm', label: 'M ' }, 3: { id: 'pr', label: 'Pr ' } });
const BC_SESSIONS_QUERY = '{ allSessions(orderBy: START_DATE_DESC, first: 1) { nodes { id number parliamentId startDate endDate } } }';
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const bcShape = (msg) => new Error(`unexpected data from the BC Legislature feed: ${msg}`);

/** The newest session in the Legislature's session list. */
function parseBcSessions(text) {
  let j;
  try { j = JSON.parse(text); } catch (_) { throw bcShape('session list is not JSON'); }
  const nodes = j && j.data && j.data.allSessions && j.data.allSessions.nodes;
  if (!Array.isArray(nodes) || nodes.length !== 1) throw bcShape('session list');
  const n = nodes[0];
  if (!n || !Number.isInteger(n.id) || !Number.isInteger(n.number) || !Number.isInteger(n.parliamentId) || !isDay(n.startDate) || !(n.endDate === null || isDay(n.endDate))) throw bcShape('session record');
  return n;
}

/** Bills from the session feed, every field read type-checked. */
function parseBcFeed(text) {
  let rows;
  try { rows = JSON.parse(text); } catch (_) { throw bcShape('bills feed is not JSON'); }
  if (!Array.isArray(rows)) throw bcShape('bills feed is not a list');
  return {
    rows: rows.map((r, i) => {
      const where = `bill row ${i + 1}`;
      if (!r || typeof r !== 'object') throw bcShape(where);
      if (!Number.isInteger(r.billNumber) || r.billNumber < 1 || r.billNumber > 9999) throw bcShape(`${where}: billNumber`);
      if (!Object.prototype.hasOwnProperty.call(BC_TYPES, r.billTypeId)) throw bcShape(`${where}: billTypeId ${r.billTypeId}`);
      if (typeof r.title !== 'string') throw bcShape(`${where}: title`);
      for (const k of BC_STEPS) if (!(r[k] === null || isDay(r[k]))) throw bcShape(`${where}: ${k}`);
      if (typeof r.ruledOutOfOrder !== 'boolean') throw bcShape(`${where}: ruledOutOfOrder`);
      const nodes = r.files && r.files.nodes;
      if (!Array.isArray(nodes) || nodes.some((x) => !x || typeof x.path !== 'string')) throw bcShape(`${where}: files`);
      return {
        type: r.billTypeId,
        number: r.billNumber,
        title: r.title.replace(/\s+/g, ' ').trim(),
        dates: Object.fromEntries(BC_STEPS.map((k) => [k, r[k]])),
        out_of_order: r.ruledOutOfOrder,
        paths: nodes.map((x) => x.path),
      };
    }),
  };
}

async function fetchBc(src, { fetchText, sleep }) {
  const latest = parseBcSessions(await fetchText(src.sessions_url, { expect: 'json', body: { query: BC_SESSIONS_QUERY } }));
  if (latest.id !== src.session_id) throw new Error(`a newer session (session ${latest.number}, parliament id ${latest.parliamentId}, session id ${latest.id}) is listed; the stored bills need a reviewed decision before updating`);
  if (latest.endDate !== src.session_end) throw new Error(`session ${src.session_id} end date is ${latest.endDate || 'not set'}, expected ${src.session_end}; review before updating`);
  await sleep(3000);
  return parseBcFeed(await fetchText(src.feed_url, { expect: 'json' }));
}

const BC_DOC_ORDER = Object.freeze({ '1st_read': 1, amend: 2, '3rd_read': 3 });

function normalizeBc(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const warnings = [];
  const prefix = src.doc_path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const linkRe = new RegExp(`^${prefix}(1st_read|amend|3rd_read)/((?:gov|m|pr)\\d{1,4}-\\d)\\.htm$`);
  parsed.rows.forEach((r, i) => {
    const where = `row ${i + 1}`;
    const t = BC_TYPES[r.type];
    const id = `bill-${t.id}${r.number}`;
    if (!r.title || r.title.length > 400 || /[<>]/.test(r.title)) { rejected.push(`${where}: title`); return; }
    const done = BC_STEPS.filter((k) => r.dates[k]);
    if (!done.length) { rejected.push(`${where}: no dated stage`); return; }
    const furthest = done[done.length - 1];
    const gaps = BC_STEPS.slice(0, BC_STEPS.indexOf(furthest)).filter((k) => !r.dates[k] && k !== 'reportReading');
    if (gaps.length) warnings.push(`${id}: ${furthest} dated but no date for ${gaps.join(', ')}`);
    // The configured session ended at dissolution: a bill without Royal Assent did not pass.
    const status = furthest === 'royalAssent' ? 'royal_assent' : 'not_passed';
    if (r.out_of_order) warnings.push(`${id}: ruled out of order (shown as not passed)`);
    const bad = r.paths.find((p) => !linkRe.test(p));
    if (bad) { rejected.push(`${where}: unexpected document path ${bad}`); return; }
    // Link: the furthest reading document in the feed, at the address the official page links it to.
    const best = r.paths.map((p) => linkRe.exec(p)).sort((a, b) => BC_DOC_ORDER[a[1]] - BC_DOC_ORDER[b[1]]).pop();
    if (!best) warnings.push(`${id}: no document in the feed; the Progress of Bills page is used`);
    if (bills[id]) { rejected.push(`${where}: bill ${id} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${t.label}${r.number}`,
      title: r.title,
      status,
      last_action_date: done.map((k) => r.dates[k]).sort().pop(),
      introduced_date: r.dates.firstReading || '',
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: best ? `${src.link_base}${best[1]}/${best[2]}.htm` : src.index_url,
    };
  });
  return { bills, rejected, warnings };
}

// New Brunswick ------------------------------------------------------------------------------------------------
const nbText = (s) => clean(String(s).replace(/<sup>/gi, ''));

/** The bills list: the newest session in the selector, the page count and one entry per bill. */
function parseNbList(html) {
  const s = String(html);
  const select = /<select[^>]*id="LegislativeSessionId"[^>]*>([\s\S]*?)<\/select>/i.exec(s);
  const first = select && /<option value="(\d+)">([\s\S]*?)<\/option>/i.exec(select[1]);
  const pages = [...s.matchAll(/[?&;]page=(\d+)/g)].map((m) => Number(m[1]));
  const items = [...s.matchAll(/<article class="list-item bill-list-item">([\s\S]*?)<\/article>/g)].map((m) => {
    const a = m[1];
    const meta = Object.fromEntries([...a.matchAll(/<li>\s*<span>(?:<i[^>]*><\/i>)?([^<:]+):<\/span>\s*<span>([\s\S]*?)<\/span>\s*<\/li>/g)].map((x) => [x[1].trim(), nbText(x[2])]));
    return {
      href: decode((/<a href="([^"]*)"/.exec(a) || [])[1] || ''),
      number: nbText((/<span class="bill-number">([\s\S]*?)<\/span>/.exec(a) || [])[1] || ''),
      session: nbText((/<div class="bill-list-item-content">\s*<span>([\s\S]*?)<\/span>/.exec(a) || [])[1] || ''),
      title: nbText((/<span class="bill-title">([\s\S]*?)<\/span>/.exec(a) || [])[1] || ''),
      introduced: meta.Introduced || '',
      status: meta.Status || '',
    };
  });
  return { newest_session: first ? { value: first[1], label: nbText(first[2]) } : null, last_page: pages.length ? Math.max(...pages) : 1, items };
}

/** A bill page's "Progression Timeline": one entry per stage with its dated events and their actions. */
function parseNbTimeline(html) {
  const s = String(html);
  const start = s.indexOf('id="legislation-timeline"');
  if (start < 0) return null;
  return s.slice(start).split('class="timeline-segment"').slice(1).map((seg) => ({
    stage: nbText((/<h4>([\s\S]*?)<\/h4>/.exec(seg) || [])[1] || ''),
    events: [...seg.matchAll(/timeline-segment-event-date">\s*<span>([^<]*)<\/span>[\s\S]*?timeline-segment-event-actions">([\s\S]*?)<\/div>/g)]
      .map((m) => ({ date: nbText(m[1]), actions: [...m[2].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((x) => nbText(x[1])) })),
  }));
}

async function fetchNb(src, { fetchText, sleep }) {
  const first = parseNbList(await fetchText(src.index_url));
  const newest = first.newest_session;
  if (!newest || newest.value !== src.session_value || newest.label !== src.session_option) {
    throw new Error(`the newest session listed is "${newest ? newest.label : 'none'}" (${newest ? newest.value : '-'}), not "${src.session_option}"; a new session or the session closing needs a reviewed decision before updating`);
  }
  if (first.last_page > 15) throw new Error(`${first.last_page} list pages for one session is implausible`);
  const items = [...first.items];
  for (let p = 2; p <= first.last_page; p += 1) {
    await sleep(src.request_gap_ms);
    items.push(...parseNbList(await fetchText(`${src.index_url}&page=${p}`)).items);
  }
  const rows = [];
  for (const it of items) {
    await sleep(src.request_gap_ms);
    // Only links inside the configured session are followed.
    const timeline = it.href.startsWith(src.bill_path) && /^[a-z0-9/-]+$/.test(it.href) ? parseNbTimeline(await fetchText(`${src.link_base}${it.href}`)) : null;
    rows.push({ ...it, timeline });
  }
  return { rows };
}

/** "12/8/2026" (the list's month/day/year) → "2026-12-08", or null. */
function parseUsDate(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text).trim());
  if (!m) return null;
  return parseLongDate(`${MONTHS[Number(m[1]) - 1] || 'x'} ${m[2]}, ${m[3]}`);
}

const NB_STATUS = [
  [/^Royal Assent$/, 'royal_assent'],
  [/Defeated/i, 'defeated'],
  [/^First Reading$/, 'first_reading'],
  [/^Second Reading$/, 'second_reading'],
  [/^Third Reading$/, 'third_reading'],
  [/Committee/i, 'committee'],
];

function normalizeNb(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const warnings = [];
  const path = src.bill_path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hrefRe = new RegExp(`^${path}(\\d{1,4})/[a-z0-9-]+$`);
  parsed.rows.forEach((r, i) => {
    const where = `bill entry ${i + 1}`;
    const h = hrefRe.exec(r.href);
    if (!h) { rejected.push(`${where}: link ${r.href || 'missing'} is not a bill of ${src.session_label}`); return; }
    const n = Number(h[1]);
    const id = `bill-${n}`;
    if (r.number !== `Bill No. ${n}` || r.session !== src.session_text) { rejected.push(`${id}: number or session label does not match its link`); return; }
    if (!r.title || r.title.length > 400 || /[<>]|&[a-z]+;/i.test(r.title)) { rejected.push(`${id}: title`); return; }
    const rule = NB_STATUS.find(([re]) => re.test(r.status));
    if (!rule) { rejected.push(`${id}: unknown status "${r.status}"`); return; }
    const status = rule[1];
    if (!r.timeline || !r.timeline.length) { rejected.push(`${id}: no progression timeline on the bill page`); return; }
    const events = [];
    for (const seg of r.timeline) {
      for (const e of seg.events) {
        const date = parseLongDate(e.date);
        if (!date) { rejected.push(`${id}: timeline date "${e.date}"`); return; }
        events.push({ stage: seg.stage, date, actions: e.actions });
      }
    }
    const firstReading = events.filter((e) => e.stage === 'First Reading').map((e) => e.date).sort()[0];
    if (!firstReading || parseUsDate(r.introduced) !== firstReading) { rejected.push(`${id}: introduced "${r.introduced}" does not match the First Reading date ${firstReading || 'none'}`); return; }
    const assent = events.some((e) => e.stage === 'Royal Assent');
    if ((status === 'royal_assent') !== assent) { rejected.push(`${id}: status "${r.status}" and the timeline disagree on Royal Assent`); return; }
    if (status === 'defeated' && !events.some((e) => e.actions.includes('Defeated'))) { rejected.push(`${id}: status "${r.status}" but no defeat in the timeline`); return; }
    if (bills[id]) { rejected.push(`${where}: bill ${n} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${n}`,
      title: r.title,
      status,
      last_action_date: events.map((e) => e.date).sort().pop(),
      introduced_date: firstReading,
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `${src.link_base}${r.href}`,
    };
  });
  return { bills, rejected, warnings };
}

// Alberta ------------------------------------------------------------------------------------------------------
const abText = (s) => clean(String(s).replace(/&nbsp;/gi, ' '));
const SHORT_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Oct 23, 2025 pm" → "2025-10-23"; null when there is no date. */
function parseAbDate(text) {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\b/.exec(abText(text));
  const mo = m ? SHORT_MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return mo < 0 ? null : parseLongDate(`${MONTHS[mo]} ${m[2]}, ${m[3]}`);
}

/** Bills by Legislature: the selected (newest) session and every session linked. */
function parseAbSessions(html) {
  const s = String(html);
  return {
    selected: abText((/<div class="lao-selected">([\s\S]*?)<\/div>/.exec(s) || [])[1] || ''),
    linked: [...s.matchAll(/bills-by-legislature\?legl=(\d+)&(?:amp;)?session=(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]),
  };
}

/** The session's Assembly Dashboard: one entry per bill with its readings. */
function parseAbDashboard(html) {
  const s = String(html);
  const start = s.indexOf('id="accordionBill"');
  if (start < 0) return null;
  const parts = s.slice(start).split(/<a id="g(\d+)"><\/a>/);
  const bills = [];
  for (let i = 1; i < parts.length; i += 2) {
    const b = parts[i + 1];
    bills.push({
      billinfoid: parts[i],
      number: abText((/data-target="#h\d+">([\s\S]*?)<\/a>/.exec(b) || [])[1] || ''),
      title: abText((/<\/a><\/div>\s*<div>([\s\S]*?)<\/div>/.exec(b) || [])[1] || ''),
      session: abText((/<div>Legislature<\/div>\s*<div>([\s\S]*?)<\/div>/.exec(b) || [])[1] || ''),
      events: [...b.matchAll(/<div class="b_entry b_(\w+)">[\s\S]*?<div class="b_date">([\s\S]*?)<\/div>\s*<div class="b_status">([\s\S]*?)<\/div>/g)]
        .map((m) => ({ reading: m[1], date: abText(m[2]), result: abText(m[3]) })),
    });
  }
  return bills;
}

async function fetchAb(src, { fetchText, sleep }) {
  const sessions = parseAbSessions(await fetchText(src.index_url));
  const later = sessions.linked.filter(([l, n]) => l > src.legislature || (l === src.legislature && n > src.session));
  if (!sessions.selected.startsWith(`${src.session_text} (`) || later.length) {
    throw new Error(`the newest session listed is "${sessions.selected || 'none'}"${later.length ? ` and Legislature ${later[0][0]}, Session ${later[0][1]} is linked` : ''}, not "${src.session_text}"; a new session needs a reviewed decision before updating`);
  }
  await sleep(src.request_gap_ms);
  const bills = parseAbDashboard(await fetchText(src.dashboard_url));
  if (!bills) throw new Error('the Assembly Dashboard has no bills list; the page format may have changed');
  return { bills };
}

const AB_READINGS = { '1R': 'first_reading', '2R': 'second_reading', CW: 'committee_of_the_whole', '3R': 'third_reading' };

function normalizeAb(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const series = { '': [], pr: [], pmb: [] };
  parsed.bills.forEach((r, i) => {
    const m = /^Bill (Pr)?(\d{1,3})$/.exec(r.number);
    if (!m || !/^\d{3,7}$/.test(r.billinfoid)) { rejected.push(`bill entry ${i + 1}: number "${r.number}"`); return; }
    const n = Number(m[2]);
    const id = `bill-${m[1] ? 'pr' : ''}${n}`;
    if (r.session !== src.session_text) { rejected.push(`${id}: listed under "${r.session}"`); return; }
    // The page's legend markers are not part of the title: "*" amendment passed, "($)" money bill.
    const title = r.title.replace(/\s*\(\$\)/g, '').replace(/\s*\*+$/, '').trim();
    if (!title || title.length > 400 || /[<>*$]|&[a-z]+;/i.test(title)) { rejected.push(`${id}: title "${r.title}"`); return; }
    const events = r.events.filter((e) => e.reading !== 'CF');
    if (!events.length || events[0].reading !== '1R') { rejected.push(`${id}: no First Reading`); return; }
    if (events.some((e) => !AB_READINGS[e.reading] && e.reading !== 'RA')) { rejected.push(`${id}: unknown stage ${events.find((e) => !AB_READINGS[e.reading] && e.reading !== 'RA').reading}`); return; }
    const dates = events.map((e) => parseAbDate(e.date));
    if (dates.some((d) => !d)) { rejected.push(`${id}: undated ${events[dates.indexOf(null)].reading} entry`); return; }
    const last = events[events.length - 1];
    let status;
    if (events.some((e) => e.reading === 'RA')) status = 'royal_assent';
    else if (events.some((e) => /^defeated\b/i.test(e.result))) status = 'defeated';
    else if (events.some((e) => /^withdrawn\b/i.test(e.result))) status = 'withdrawn';
    else if (/\breferred to (the )?Standing Committee\b/i.test(last.result)) status = 'committee';
    else {
      const passed = events.filter((e) => /\bpassed\b|\bproceeded with\b/i.test(e.result)).map((e) => e.reading);
      const furthest = ['3R', 'CW', '2R', '1R'].find((k) => passed.includes(k));
      if (!furthest) { rejected.push(`${id}: no reading has passed`); return; }
      status = AB_READINGS[furthest];
    }
    if (bills[id]) { rejected.push(`${id}: listed twice`); return; }
    (m[1] ? series.pr : n >= 201 ? series.pmb : series['']).push(n);
    bills[id] = {
      bill_number: `Bill ${m[1] ? 'Pr' : ''}${n}`,
      title,
      status,
      last_action_date: [...dates].sort().pop(),
      introduced_date: dates[0],
      sponsor: '',
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `${src.bill_url}${r.billinfoid}&from=bills`,
    };
  });
  // Every series is numbered from its first number without gaps; a gap means a bill was not read.
  for (const [name, nums, first] of [['government', series[''], 1], ["private members'", series.pmb, 201], ['private', series.pr, 1]]) {
    const sorted = [...nums].sort((a, b) => a - b);
    sorted.forEach((n, k) => { if (n !== first + k) rejected.push(`${name} bills: ${first + k} is missing`); });
  }
  return { bills, rejected: [...new Set(rejected)], warnings: [] };
}

// Quebec -------------------------------------------------------------------------------------------------------
const FR_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** "3 décembre 2026" / "1er décembre 2026" → "2026-12-03"; null otherwise. */
function parseFrDate(text) {
  const m = /^(\d{1,2})(?:er)? ([a-zéû]+) (\d{4})$/.exec(clean(text).toLowerCase());
  const mo = m ? FR_MONTHS.indexOf(m[2]) : -1;
  return mo < 0 ? null : parseLongDate(`${MONTHS[mo]} ${m[1]}, ${m[3]}`);
}

/** Known stage names of the French progress report, in order, with the status each one gives. */
const QC_STAGES = Object.freeze([
  ['Présentation', 'introduced'],
  ['Consultations particulières', 'committee'],
  ['Consultation générale', 'committee'],
  ['Dépôt du rapport de commission - Consultation', 'committee'],
  ['Adoption du principe', 'adoption_in_principle'],
  ['Étude détaillée en commission', 'committee'],
  ['Dépôt du rapport de commission - Étude détaillée', 'committee'],
  ['Dépôt du rapport de commission', 'committee'],
  ['Prise en considération du rapport de commission', 'report_stage'],
  ['Adoption', 'passed'],
  ['Sanction', 'royal_assent'],
]);
/** Report rows that are not stages (the Act's chapter and coming into force). */
const QC_INFO_ROWS = Object.freeze(['Chapitre dans le Recueil annuel des lois du Québec', "Mode d'entrée en vigueur"]);

/** English bills list: the session selector's entries and the bills table (number, title, stage page, last stage). */
function parseQcList(html) {
  const s = String(html);
  const select = /<select[^>]*id="ctl00_ColCentre_ContenuColonneGauche_ddlChoixSession"[^>]*>([\s\S]*?)<\/select>/.exec(s);
  const options = select ? [...select[1].matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].map((m) => ({
    value: decode((/value="([^"]*)"/.exec(m[1]) || [])[1] || ''), selected: /\bselected\b/.test(m[1]), label: clean(m[2]),
  })) : [];
  const start = s.indexOf('id="tblListeProjetLoi"');
  const body = start < 0 ? null : s.slice(s.indexOf('<tbody>', start), s.indexOf('</tbody>', start));
  const rows = body === null ? null : body.split('<tr>').slice(1).map((r) => {
    const td = [...r.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    return {
      number: clean(td[0] || ''),
      title: clean((/<span style="display:none;">([\s\S]*?)<\/span>/.exec(td[1] || '') || [])[1] || ''),
      href: decode((/<a href='(\/en\/[^']*)'/.exec(td[1] || '') || [])[1] || ''),
      last_stage: clean(td[3] || ''),
    };
  });
  return { options, rows };
}

/** French progress report: the session shown and, per bill, its number and dated stages. */
function parseQcReport(html) {
  const s = String(html);
  const start = s.indexOf('id="listeProjetLoi"');
  if (start < 0) return null;
  const heading = clean(s.slice(0, start)).match(/cheminement des projets de loi présentés à l'Assemblée nationale du Québec (.*?\)) Choisir une autre session/i);
  const bills = s.slice(start).split('<tr style="width:100%;">').slice(1).map((b) => ({
    number: clean((/N&deg;([^<]*)</.exec(b) || [])[1] || ''),
    stages: [...b.matchAll(/<th[^>]*scope="row">([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)]
      .map((m) => ({ name: clean(m[1]).replace(/(\s*:)+$/, ''), value: clean(m[2]) })),
  }));
  return { session: heading ? heading[1].replace(/\s+/g, ' ').replace(/(\d+) (e|re) /g, '$1$2 ') : '', bills };
}

async function fetchQc(src, { fetchText, sleep }) {
  const list = parseQcList(await fetchText(src.index_url));
  const first = list.options[0];
  const shown = list.options.find((o) => o.selected);
  if (!first || first.label !== src.session_option || first.value !== src.index_url || !shown || shown.value !== src.index_url) {
    throw new Error(`the newest session listed is "${first ? first.label : 'none'}", not "${src.session_option}"; a new session needs a reviewed decision before updating`);
  }
  if (!list.rows) throw new Error('the bills list has no bills table; the page format may have changed');
  await sleep(src.request_gap_ms);
  const report = parseQcReport(await fetchText(src.report_url));
  if (!report) throw new Error('the progress report has no bills list; the page format may have changed');
  if (report.session !== src.report_session_text) throw new Error(`the progress report shows "${report.session || 'no session'}", not "${src.report_session_text}"`);
  return { rows: list.rows, report: report.bills };
}

function normalizeQc(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const stageNames = QC_STAGES.map(([n]) => n);
  const warnings = [];
  const report = new Map();
  for (const b of parsed.report) {
    if (!/^\d{1,4}$/.test(b.number) || report.has(b.number)) { rejected.push(`progress report: bill number "${b.number}"`); continue; }
    report.set(b.number, b);
  }
  parsed.rows.forEach((r, i) => {
    if (!/^\d{1,4}$/.test(r.number)) { rejected.push(`bill entry ${i + 1}: number "${r.number}"`); return; }
    const n = Number(r.number);
    const id = `bill-${n}`;
    if (r.href !== `${src.bill_path}${n}${src.bill_suffix}`) { rejected.push(`${id}: link ${r.href || 'missing'} is not a bill of ${src.session_label}`); return; }
    if (!r.title || r.title.length > 400 || /[<>]|&[a-z]+;/i.test(r.title)) { rejected.push(`${id}: title`); return; }
    const rep = report.get(r.number);
    if (!rep) { rejected.push(`${id}: not in the progress report`); return; }
    report.delete(r.number);
    const stages = rep.stages.filter((st) => !QC_INFO_ROWS.includes(st.name));
    const unknown = stages.find((st) => !stageNames.includes(st.name));
    if (unknown) { rejected.push(`${id}: unknown stage "${unknown.name}"`); return; }
    if (!stages.length || stages[0].name !== 'Présentation') { rejected.push(`${id}: no Présentation (introduction) date`); return; }
    const dates = [];
    let previous = '';
    for (const [j, st] of stages.entries()) {
      // A stage cell holds one or more sittings ("3 décembre 2026", "Commission des institutions le 10 juin 2026").
      const found = [...st.value.matchAll(/\b\d{1,2}(?:er)? [a-zéû]+ \d{4}\b/gi)].map((m) => parseFrDate(m[0]));
      // A bill sent to a committee that has not sat on it yet: the committee is named with no date ("Commission … le").
      const pending = !found.length && j === stages.length - 1 && QC_STAGES[stageNames.indexOf(st.name)][1] === 'committee' && /^Commission [^0-9]+ le$/.test(st.value);
      if (pending) { warnings.push(`${id}: ${st.name} not yet dated (${st.value})`); continue; }
      if (!found.length || found.includes(null)) { rejected.push(`${id}: ${st.name} has no valid date ("${st.value.slice(0, 60)}")`); return; }
      // The report lists stages as they happened; their order varies (consultations may follow adoption in principle).
      if (found[0] < previous) { rejected.push(`${id}: ${st.name} (${found[0]}) is dated before the stage listed above it`); return; }
      previous = found[0];
      dates.push(...found);
    }
    const last = stages[stages.length - 1].name;
    // The list gives the last stage completed; a committee still sitting appears in the report after it.
    const done = stages.findIndex((st) => st.name === r.last_stage);
    if (done < 0 || stages.slice(done + 1).some((st) => QC_STAGES[stageNames.indexOf(st.name)][1] !== 'committee')) { rejected.push(`${id}: the list's last stage "${r.last_stage}" does not match the report (last "${last}")`); return; }
    if (bills[id]) { rejected.push(`${id}: listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${n}`,
      title: r.title,
      status: QC_STAGES[stageNames.indexOf(last)][1],
      last_action_date: [...dates].sort().pop(),
      introduced_date: dates[0],
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `${src.link_base}${r.href}`,
    };
  });
  for (const num of report.keys()) rejected.push(`bill-${num}: in the progress report but not in the bills list`);
  return { bills, rejected: [...new Set(rejected)], warnings };
}

// Saskatchewan -------------------------------------------------------------------------------------------------
const skText = (s) => decode(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Bills page: the current Progress of Bills link and the newest previous session listed. */
function parseSkBillsPage(html) {
  const s = String(html);
  const cur = s.indexOf('Current Bills before the Assembly');
  const prev = s.indexOf('Progress of Bills charts from previous sessions');
  if (cur < 0 || prev < cur) return null;
  const link = /<a href="([^"]+\.pdf)"[^>]*>\s*Progress of Bills\s*<\/a>/i.exec(s.slice(cur, prev));
  const first = /<a href="[^"]+\.pdf"[^>]*>([\s\S]*?)<\/a>/i.exec(s.slice(prev));
  return { pdf: link ? link[1] : null, previous: first ? skText(first[1]) : '' };
}

/** Text items of each PDF page with their positions (pdf-parse, already a dependency). */
async function readSkPdf(buffer) {
  const pdf = require('pdf-parse/lib/pdf-parse.js');
  const pages = [];
  // pdf.js reads the whole underlying memory of the buffer, so it gets its own copy (small Buffers share a pool).
  await pdf(new Uint8Array(buffer), {
    pagerender: async (pg) => {
      const tc = await pg.getTextContent();
      pages.push(tc.items.map((i) => ({ s: String(i.str).replace(/\s+/g, ' ').trim(), x: i.transform[4], y: i.transform[5], w: i.width })).filter((i) => i.s));
      return '';
    },
  });
  const text = Buffer.from(buffer).toString('latin1');
  const links = [...text.matchAll(/\/URI ?\((https:\/\/docs\.legassembly\.sk\.ca\/[^)\s]+\.pdf)\)/g)].map((m) => m[1]);
  return { pages, links };
}

async function fetchSk(src, { fetchText, sleep }) {
  const page = parseSkBillsPage(await fetchText(src.index_url));
  if (!page || !page.pdf) throw new Error('the Bills page has no current Progress of Bills link; the page format may have changed');
  if (page.previous !== src.previous_session_text) throw new Error(`the newest previous session listed is "${page.previous || 'none'}", not "${src.previous_session_text}"; a new session needs a reviewed decision before updating`);
  const url = new URL(page.pdf, src.index_url).toString();
  await sleep(src.request_gap_ms);
  return readSkPdf(await fetchText(url, { expect: 'pdf' }));
}

// The committee named after 2nd Reading and its report date share the second "Comm." column; the first "Comm." column
// (a referral after 1st Reading) has not been used this session and stops the update if a date appears in it.
const SK_COLUMNS = ['first_reading', 'royal_recommendation', 'first_committee', 'second_reading', 'committee_report', 'amendment', 'third_reading', 'royal_assent', 'force'];
const SK_HEADINGS = [/^Reading$/, /^Rec\.$/, /^Comm\.$/, /^Reading$/, /^Comm\.$/, /^Date$/, /^(3rd )?Reading$/, /^Assent$/, /^Force On$/];
const SK_SECTIONS = { 'Government Bills': 'government', "Private Members' Public Bills": 'members', 'Private Bills': 'private' };
const SK_COMMITTEES = new Set(['CF', 'CW', 'CCA', 'ECO', 'HOS', 'HUS', 'IAJ', 'PBC', 'PAC']);
const SK_DATE = /^([A-Z][a-z]{2}) (\d{2}), (\d{4})$/;
function parseSkDate(text) {
  const m = SK_DATE.exec(text);
  const mo = m ? SHORT_MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return mo < 0 ? null : parseLongDate(`${MONTHS[mo]} ${Number(m[2])}, ${m[3]}`);
}

/** Rows of every page: number, section, English title and the entries under each column heading. */
function skRows(pdf, src) {
  const rows = [];
  const problems = [];
  pdf.pages.forEach((items, p) => {
    const where = `page ${p + 1}`;
    const no = items.find((i) => i.s === 'No.');
    const top = items.filter((i) => !no || i.y > no.y + 15).map((i) => i.s).join(' ').replace(/\s+/g, ' ');
    if (!top.includes(src.session_heading)) { problems.push(`${where} is not headed "${src.session_heading}"`); return; }
    if (!no) { problems.push(`${where} has no table heading`); return; }
    const section = Object.keys(SK_SECTIONS).find((k) => items.some((i) => i.s === k && i.y > no.y));
    if (!section) { problems.push(`${where} names no known section`); return; }
    const member = items.find((i) => i.s === 'Member' && Math.abs(i.y - no.y) <= 12);
    const star = items.find((i) => i.s === '*' && Math.abs(i.y - no.y) <= 12);
    const headings = member ? items.filter((i) => Math.abs(i.y - no.y) <= 2 && i.x > member.x + 20).sort((a, b) => a.x - b.x) : [];
    if (!member || headings.length !== SK_HEADINGS.length || headings.some((h, k) => !SK_HEADINGS[k].test(h.s))) { problems.push(`${where}: the column headings changed (${headings.map((h) => h.s).join(', ')})`); return; }
    const centres = headings.map((h) => h.x + h.w / 2);
    const firstCol = headings[0].x - 8;
    const footer = items.filter((i) => /^Page \d+ of \d+$/.test(i.s)).map((i) => i.y)[0];
    const nums = items.filter((i) => /^\d{1,4}$/.test(i.s) && i.x < no.x + 25 && i.y < no.y - 5 && (footer === undefined || i.y > footer + 5)).sort((a, b) => b.y - a.y);
    nums.forEach((n, k) => {
      const low = k + 1 < nums.length ? nums[k + 1].y + 3 : (footer === undefined ? -1 : footer + 5);
      const band = items.filter((i) => i.y <= n.y + 3 && i.y > low && i !== n).sort((a, b) => b.y - a.y || a.x - b.x);
      // Title lines are left-aligned in their column (after the EN and * markers, before the member's name); pieces of
      // one line that touch (a word split around an apostrophe) are joined without a space.
      const inTitle = band.filter((i) => i.x > (star ? star.x + 4 : no.x + 55) && i.x < member.x - 10);
      const left = Math.min(...inTitle.map((i) => i.x));
      const lines = [];
      for (const i of inTitle.sort((a, b) => b.y - a.y || a.x - b.x)) {
        const line = lines.find((l) => Math.abs(l.y - i.y) <= 2);
        if (line) line.items.push(i); else lines.push({ y: i.y, items: [i] });
      }
      const title = lines.filter((l) => Math.abs(Math.min(...l.items.map((i) => i.x)) - left) <= 4).map((l) => {
        // Only the run of touching pieces from the column's left edge (the member's name is further right). The PDF
        // drops the space after a closing apostrophe: "Employees’" + "Pension" → "Employees’ Pension".
        const run = [];
        for (const i of l.items.sort((a, b) => a.x - b.x)) { if (run.length && i.x - (run[run.length - 1].x + run[run.length - 1].w) > 4) break; if (run.length || Math.abs(i.x - left) <= 4) run.push(i); }
        return run.reduce((acc, i, k) => {
          const prev = run[k - 1];
          const space = k && (i.x - (prev.x + prev.w) > 1.5 || (/’$/.test(prev.s) && /^[A-Z(]/.test(i.s)));
          return acc + (space ? ' ' : '') + i.s;
        }, '');
      }).join(' ');
      const cells = Object.fromEntries([...SK_COLUMNS, 'committee'].map((c) => [c, []]));
      const used = new Set();
      for (const i of band.filter((t) => t.x >= firstCol)) {
        if (used.has(i)) continue;
        let s = i.s;
        let x = i.x + i.w / 2;
        if (/^[A-Z][a-z]{2} \d{2},$/.test(s)) {
          // A date split over two lines ("Dec 09," above "2026").
          const year = band.find((t) => !used.has(t) && /^\d{4}$/.test(t.s) && t.y < i.y && i.y - t.y < 16 && Math.abs(t.x - i.x) < 14);
          if (year) { used.add(year); s = `${s} ${year.s}`; x = i.x + i.w / 2; }
        }
        let col = 0;
        centres.forEach((c, k2) => { if (Math.abs(c - x) < Math.abs(centres[col] - x)) col = k2; });
        if (Math.abs(centres[col] - x) > 28) { problems.push(`${where}, bill ${n.s}: "${s}" is not under a column heading`); continue; }
        if (/^[A-Z]{2,4}$/.test(s) && /committee/.test(SK_COLUMNS[col])) cells.committee.push(s);
        else cells[SK_COLUMNS[col]].push(s);
      }
      rows.push({ number: n.s, section: SK_SECTIONS[section], title, cells });
    });
  });
  return { rows, problems };
}

function normalizeSk(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const { rows, problems } = skRows(parsed, src);
  const rejected = [...problems];
  const series = { government: [], members: [] };
  const STAGES = ['first_reading', 'second_reading', 'committee_report', 'amendment', 'third_reading', 'royal_assent'];
  for (const r of rows) {
    const n = Number(r.number);
    const id = `bill-${n}`;
    if (r.section === 'private') { rejected.push(`${id}: private bills need a reviewed decision before they are imported`); continue; }
    const title = r.title.split(' / ')[0].replace(/\s+/g, ' ').trim();
    if (!title || title.length > 400 || /[<>]|&[a-z]+;/i.test(title) || !/^The /.test(title)) { rejected.push(`${id}: title "${r.title}"`); continue; }
    const dates = {};
    let bad = false;
    if (r.cells.committee.length > 1 || r.cells.committee.some((x) => !SK_COMMITTEES.has(x))) { rejected.push(`${id}: committee entry "${r.cells.committee.join(' ')}"`); continue; }
    for (const c of SK_COLUMNS) {
      const v = r.cells[c];
      if (c === 'force') { if (v.some((x) => !/^[A-Z]{1,2}(-[A-Z]{1,2})?$/.test(x))) { rejected.push(`${id}: coming-into-force entry "${v.join(' ')}"`); bad = true; } continue; }
      if (c === 'first_committee') { if (v.length) { rejected.push(`${id}: an entry under the first committee column ("${v.join(' ')}") needs a reviewed decision`); bad = true; } continue; }
      if (v.length > 1) { rejected.push(`${id}: two entries under ${c}`); bad = true; continue; }
      if (v.length) {
        const d = parseSkDate(v[0]);
        if (!d) { rejected.push(`${id}: ${c} entry "${v[0]}" is not a date`); bad = true; continue; }
        dates[c] = d;
      }
    }
    if (bad) continue;
    if (!dates.first_reading) { rejected.push(`${id}: no First Reading date`); continue; }
    const done = STAGES.filter((s) => dates[s]);
    if (done.some((s, k) => k > 0 && dates[s] < dates[done[k - 1]])) { rejected.push(`${id}: stage dates out of order`); continue; }
    if ((dates.royal_assent && !dates.third_reading) || (dates.third_reading && !dates.second_reading) || ((dates.committee_report || r.cells.committee.length) && !dates.second_reading)) { rejected.push(`${id}: a stage is dated without the stage before it`); continue; }
    let status = 'first_reading';
    if (dates.royal_assent) status = 'royal_assent';
    else if (dates.third_reading) status = 'third_reading';
    else if (dates.committee_report || dates.amendment) status = 'report_stage';
    else if (r.cells.committee.length) status = 'committee';
    else if (dates.second_reading) status = 'second_reading';
    const link = `${src.bill_pdf_base}${n}.pdf`;
    if (!parsed.links.includes(link)) { rejected.push(`${id}: no link to ${link} in the PDF`); continue; }
    if (bills[id]) { rejected.push(`${id}: listed twice`); continue; }
    series[r.section].push(n);
    bills[id] = {
      bill_number: `Bill ${n}`,
      title,
      status,
      last_action_date: done.map((s) => dates[s]).sort().pop(),
      introduced_date: dates.first_reading,
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: link,
    };
  }
  // Each series is numbered without gaps (Saskatchewan numbers bills through the whole Legislature).
  for (const [name, nums] of [['government', series.government], ["private members'", series.members]]) {
    const sorted = [...nums].sort((a, b) => a - b);
    sorted.forEach((v, k) => { if (k && v !== sorted[k - 1] + 1) rejected.push(`${name} bills: ${sorted[k - 1] + 1} is missing`); });
  }
  return { bills, rejected: [...new Set(rejected)], warnings: [] };
}

// Manitoba -----------------------------------------------------------------------------------------------------
/** Largest saved file accepted (the bills page is about 25 KB, the Status of Bills PDF about 200 KB). */
const MB_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** The session's saved bills page: heading, session, and per bill its number, English title and page link. */
function parseMbList(html, src) {
  const s = String(html);
  const text = clean(s);
  const heading = text.includes(src.list_heading);
  const current = new RegExp(`Current Session:\\s*${src.list_session.replace(/ /g, '\\s*')}\\b`).test(text);
  const rows = [];
  for (const tr of s.split(/<tr[^>]*>/i).slice(1)) {
    const cells = tr.split(/<td[^>]*>/i).slice(1).map(clean);
    if (!/^\d{1,4}$/.test(cells[0] || '')) continue;
    const links = [...tr.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]);
    rows.push({ number: Number(cells[0]), title: (cells[2] || '').replace(/\s*[—–]\s*/g, ' — '), links });
  }
  return { heading, current, rows };
}

const MB_COLUMNS = ['first_reading', 'second_reading', 'committee', 'amended', 'report_stage', 'third_reading', 'royal_assent', 'in_effect'];
// Heading words that mark where each column starts (the two "Reading" words sit on the "No." line).
const MB_HEADINGS = ['Reading', 'Reading', 'Committee/', 'Amended', 'Report', 'Concurrence', 'Royal', 'In'];
const MB_SECTIONS = { GOVERNMENTBILLS: 'government', "PRIVATEMEMBERS'-PUBLICBILLS": 'members', "PRIVATEMEMBERS'-PRIVATEBILLS": 'private' };
const squash = (t) => t.replace(/\s+/g, '').replace(/[’‘]/g, "'").replace(/[–—]/g, '-').toUpperCase();
/** "Nov. 19, 2026", "Dec 1, 2026", "Sept. 4, 2026" → ISO date; null otherwise. */
function parseMbDate(text) {
  const m = /^([A-Z][a-z]{2})[a-z]?\.? (\d{1,2}), (\d{4})$/.exec(String(text).replace(/\s+/g, ' ').trim());
  const mo = m ? SHORT_MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return mo < 0 ? null : parseLongDate(`${MONTHS[mo]} ${Number(m[2])}, ${m[3]}`);
}

/** Rows of the Status of Bills PDF: number, section and the text under each column heading. */
function mbRows(pdf, src) {
  const rows = [];
  const problems = [];
  const updated = new Set();
  let section = null;
  pdf.pages.forEach((items, p) => {
    const where = `page ${p + 1}`;
    const lines = [];
    for (const i of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const line = lines.find((l) => Math.abs(l.y - i.y) <= 2);
      if (line) line.items.push(i); else lines.push({ y: i.y, items: [i] });
    }
    lines.forEach((l) => { l.text = l.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' '); });
    const no = items.find((i) => i.s === 'No.');
    if (!no) { problems.push(`${where} has no table heading`); return; }
    if (p === 0 && !squash(lines.filter((l) => l.y > no.y + 15).map((l) => l.text).join('')).includes(src.pdf_heading)) { problems.push(`page 1 is not headed "${src.list_heading}"`); return; }
    const near = items.filter((i) => i.y >= no.y - 2 && i.y <= no.y + 15 && i.x > no.x + 100);
    const sponsor = items.find((i) => i.s === 'Sponsor' && i.y >= no.y - 2 && i.y <= no.y + 45);
    const readings = near.filter((i) => i.s === 'Reading' && Math.abs(i.y - no.y) <= 2).sort((a, b) => a.x - b.x);
    const others = MB_HEADINGS.slice(2).map((h) => near.filter((i) => i.s === h));
    if (!sponsor || readings.length !== 2 || others.some((o) => o.length !== 1)) { problems.push(`${where}: the column headings changed`); return; }
    const starts = [...readings, ...others.map((o) => o[0])].map((i) => i.x);
    if (starts.some((x, k) => k && x <= starts[k - 1]) || sponsor.x >= starts[0]) { problems.push(`${where}: the column headings are out of order`); return; }
    const footer = lines.find((l) => /Last updated:/.test(l.text));
    if (!footer) { problems.push(`${where} has no "Last updated" footer`); return; }
    const up = /Last updated:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(footer.text);
    if (!up || !parseLongDate(up[1])) { problems.push(`${where}: the "Last updated" date is unreadable`); return; }
    updated.add(parseLongDate(up[1]));
    // Section headings and the key at the end close the bill above them.
    const marks = lines.map((l) => ({ y: l.y, sec: MB_SECTIONS[squash(l.text)], key: /^KEY:/.test(l.text) })).filter((m) => m.sec || m.key);
    const nums = items.filter((i) => /^\d{1,4}$/.test(i.s) && Math.abs(i.x - no.x) < 10 && i.y < no.y - 5 && i.y > footer.y + 5).sort((a, b) => b.y - a.y);
    const stops = [...nums.map((n) => n.y), ...marks.map((m) => m.y), footer.y].sort((a, b) => b - a);
    for (const m of marks.filter((mk) => mk.sec && mk.y > (nums[0] ? nums[0].y : -1))) section = m.sec;
    nums.forEach((n) => {
      for (const m of marks.filter((mk) => mk.sec && mk.y > n.y)) section = m.sec;
      const low = stops.find((y) => y < n.y - 1);
      const band = items.filter((i) => i.y <= n.y + 3 && i.y > low && i.x >= starts[0] - 3).sort((a, b) => b.y - a.y || a.x - b.x);
      const cells = Object.fromEntries(MB_COLUMNS.map((c) => [c, []]));
      for (const i of band) {
        let col = 0;
        starts.forEach((x, k) => { if (i.x + 3 >= x) col = k; });
        cells[MB_COLUMNS[col]].push(i.s);
      }
      rows.push({ number: Number(n.s), section, cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v.join(' ').replace(/\s+/g, ' ').trim()])) });
    });
  });
  if (updated.size !== 1) problems.push(`the pages give ${updated.size ? 'different' : 'no'} "Last updated" dates`);
  return { rows, problems, updated: [...updated][0] || null };
}

/** The two saved files (any order): the session's bills page (HTML) and the Status of Bills PDF. */
async function parseMbFiles(files, src) {
  if (!Array.isArray(files) || files.length !== 2) throw new Error('Manitoba needs two saved files: the session\'s bills page and the Status of Bills PDF');
  if (files.some((f) => f.buffer.length > MB_MAX_FILE_BYTES)) throw new Error('a saved file is larger than expected');
  const pdfFile = files.find((f) => f.buffer.slice(0, 5).toString('latin1') === '%PDF-');
  const htmlFile = files.find((f) => f !== pdfFile && /<html/i.test(f.buffer.slice(0, 4096).toString('utf8')));
  if (!pdfFile || !htmlFile) throw new Error('expected one saved web page and one PDF');
  return { list: parseMbList(htmlFile.buffer.toString('utf8'), src), pdf: await readSkPdf(pdfFile.buffer) };
}

function normalizeMb(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const warnings = [];
  const { list } = parsed;
  const rejected = [];
  if (!list.heading || !list.current) rejected.push(`the saved bills page is not the ${src.list_heading} (${src.list_session}) page`);
  const { rows, problems, updated } = mbRows(parsed.pdf, src);
  rejected.push(...problems);
  if (rejected.length) return { bills, rejected, warnings };
  if (updated) warnings.push(`Status of Bills last updated ${updated}`);
  // The formal first bill (not printed, no stages) is not imported.
  const formal = new Set(list.rows.filter((r) => /FORMAL BILL/.test(r.title)).map((r) => r.number));
  const listed = new Map(list.rows.filter((r) => !formal.has(r.number)).map((r) => [r.number, r]));
  const inPdf = rows.filter((r) => !formal.has(r.number));
  if (list.rows.length !== new Set(list.rows.map((r) => r.number)).size) rejected.push('the saved bills page lists a bill twice');
  for (const r of inPdf) if (!listed.has(r.number)) rejected.push(`bill-${r.number} is in the PDF but not on the saved bills page`);
  for (const n of listed.keys()) if (!inPdf.some((r) => r.number === n)) rejected.push(`bill-${n} is on the saved bills page but not in the PDF`);
  const STAGES = ['first_reading', 'second_reading', 'committee', 'report_stage', 'third_reading', 'royal_assent'];
  for (const r of inPdf) {
    const id = `bill-${r.number}`;
    const l = listed.get(r.number);
    if (!l) continue;
    if (r.section === 'private') { rejected.push(`${id}: private bills need a reviewed decision before they are imported`); continue; }
    if (!r.section) { rejected.push(`${id}: no section heading above it`); continue; }
    if (bills[id]) { rejected.push(`${id}: listed twice`); continue; }
    const title = l.title;
    if (!title || title.length > 400 || /[<>]|&[a-z]+;/i.test(title) || !/^The /.test(title)) { rejected.push(`${id}: title "${title}"`); continue; }
    const page = `b${String(r.number).padStart(3, '0')}e.php`;
    if (!l.links.includes(page)) { rejected.push(`${id}: no link to ${page} on the saved bills page`); continue; }
    const c = r.cells;
    const dates = {};
    let bad = false;
    for (const k of ['first_reading', 'second_reading', 'report_stage', 'third_reading', 'royal_assent']) {
      if (!c[k]) continue;
      const d = parseMbDate(c[k]);
      if (!d) { rejected.push(`${id}: ${k} entry "${c[k]}" is not a date`); bad = true; } else dates[k] = d;
    }
    // Committee column: the committee's name, then the date it reported.
    let committeeNamed = false;
    if (c.committee) {
      const m = /^(.*?)\s*([A-Z][a-z]{2,3}\.? \d{1,2}, \d{4})?$/.exec(c.committee);
      committeeNamed = !!(m && m[1]);
      if (!committeeNamed || /\d/.test(m[1])) { rejected.push(`${id}: committee entry "${c.committee}"`); bad = true; } else if (m[2]) {
        const d = parseMbDate(m[2]);
        if (!d) { rejected.push(`${id}: committee date "${m[2]}"`); bad = true; } else dates.committee = d;
      }
    }
    if (c.amended && !/^(Yes|No)$/.test(c.amended)) { rejected.push(`${id}: amended entry "${c.amended}"`); bad = true; }
    if (bad) continue;
    if (!dates.first_reading) { rejected.push(`${id}: no First Reading date`); continue; }
    const done = STAGES.filter((st) => dates[st]);
    if (done.some((st, k) => k > 0 && dates[st] < dates[done[k - 1]])) { rejected.push(`${id}: stage dates out of order`); continue; }
    if ((dates.royal_assent && !dates.third_reading) || (dates.third_reading && !dates.second_reading) || ((committeeNamed || dates.report_stage) && !dates.second_reading)) { rejected.push(`${id}: a stage is dated without the stage before it`); continue; }
    let status = 'first_reading';
    if (dates.royal_assent) status = 'royal_assent';
    else if (dates.third_reading) status = 'third_reading';
    else if (dates.report_stage || dates.committee) status = 'report_stage';
    else if (committeeNamed) status = 'committee';
    else if (dates.second_reading) status = 'second_reading';
    bills[id] = {
      bill_number: `Bill ${r.number}`,
      title,
      status,
      last_action_date: Object.values(dates).sort().pop(),
      introduced_date: dates.first_reading,
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `${src.bill_page_base}${page}`,
    };
  }
  return { bills, rejected: [...new Set(rejected)], warnings };
}

// Ontario ------------------------------------------------------------------------------------------------------
const ON_STAGES = Object.freeze(['First Reading', 'Second Reading', 'Third Reading', 'Royal Assent']);
const ON_STATUS = Object.freeze({ 'First Reading': 'first_reading', 'Second Reading': 'second_reading', 'Third Reading': 'third_reading', 'Royal Assent': 'royal_assent' });
/** Largest saved page accepted (the official page is about 2 MB). */
const ON_MAX_FILE_BYTES = 25 * 1024 * 1024;

/**
 * Parses a saved copy of the official "Current bills" page (either "HTML only" or "complete" browser saves). Returns
 * the session note, the number of bill blocks on the page and, per block, the bill link, heading and event rows.
 */
function parseOnPage(html) {
  const text = String(html);
  const note = /field--name-field-contextual-note[^>]*>([\s\S]*?)<\/div>/i.exec(text);
  const blocks = text.split(/<div class="views-row">/i).slice(1);
  const rows = blocks.map((b) => {
    const link = /<h2[^>]*>\s*<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
    const table = /<table[\s\S]*?<\/table>/i.exec(b);
    // The Assembly's own HTML leaves table rows unclosed (no </tr>; browsers add it), so rows are split on <tr>.
    const events = table ? table[0].split(/<tr\b[^>]*>/i).slice(1)
      .map((chunk) => [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => clean(c[1])))
      .filter((cells) => cells.length) : [];
    // A "complete" browser save may turn the site's relative links into absolute ones.
    return { href: link ? decode(link[1]).replace(/^https:\/\/(www\.)?ola\.org(?=\/)/i, '') : '', heading: link ? clean(link[2]) : '', events };
  });
  return { session_note: note ? clean(note[1]) : '', blocks: blocks.length, rows };
}

function normalizeOn(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const warnings = [];
  if (parsed.session_note !== src.session_note) {
    rejected.push(`the saved page says "${parsed.session_note || 'no session note'}", not "${src.session_note}"; a new session, prorogation or dissolution needs a reviewed decision before it is imported`);
    return { bills, rejected, warnings };
  }
  const path = src.bill_path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hrefRe = new RegExp(`^${path}bill-(pr)?(\\d{1,4})$`);
  parsed.rows.forEach((r, i) => {
    const where = `bill block ${i + 1}`;
    const h = hrefRe.exec(r.href);
    if (!h) { rejected.push(`${where}: link ${r.href || 'missing'} is not a bill of ${src.session_label}`); return; }
    const id = `bill-${h[1] || ''}${Number(h[2])}`;
    const head = /^Bill (PR)?(\d{1,4}), (.+)$/.exec(r.heading);
    if (!head || !!head[1] !== !!h[1] || Number(head[2]) !== Number(h[2])) { rejected.push(`${where}: heading "${r.heading.slice(0, 80)}" does not match ${r.href}`); return; }
    const title = head[3].trim();
    if (!title || title.length > 400 || /[<>]|&[a-z]+;/i.test(title)) { rejected.push(`${where}: title`); return; }
    if (!r.events.length) { rejected.push(`${id}: no events`); return; }
    const ev = [];
    for (const cells of r.events) {
      const date = cells.length === 5 ? parseLongDate(cells[0]) : null;
      if (!date || !ON_STAGES.includes(cells[1])) { rejected.push(`${id}: event "${cells.join(' | ').slice(0, 100)}"`); return; }
      ev.push({ date, stage: cells[1], event: cells[2], outcome: cells[3], committee: cells[4] });
    }
    // The page lists events newest first; the first row is the latest event.
    if (ev.some((e, k) => k && e.date > ev[k - 1].date)) { rejected.push(`${id}: events are not newest first`); return; }
    if (ev.some((e) => /withdr|lapse|negatived/i.test(`${e.event} ${e.outcome}`))) { rejected.push(`${id}: event outcome needs review (${ev[0].event})`); return; }
    const firstReading = ev.filter((e) => e.stage === 'First Reading').map((e) => e.date).sort()[0];
    if (!firstReading) { rejected.push(`${id}: no First Reading date`); return; }
    const latest = ev[0];
    const furthest = ev.map((e) => ON_STAGES.indexOf(e.stage)).reduce((a, b) => Math.max(a, b), 0);
    let status = ON_STATUS[ON_STAGES[furthest]];
    if (status !== 'royal_assent') {
      if (ev.some((e) => /^Ruled out of order$/i.test(e.event))) status = 'ruled_out_of_order';
      else if (/^Lost\b/i.test(latest.outcome)) status = 'defeated';
      else if (latest.committee && latest.committee !== '-' && !/Third Reading/i.test(latest.event)) status = 'committee';
    }
    if (bills[id]) { rejected.push(`${where}: bill ${id} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${h[1] ? 'PR' : ''}${Number(h[2])}`,
      title,
      status,
      last_action_date: latest.date,
      introduced_date: firstReading,
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `${src.link_base}${r.href}`,
    };
  });
  // Completeness of a saved page: every bill block parsed, and public bills numbered 1..N without gaps.
  if (parsed.rows.length !== parsed.blocks || !parsed.blocks) rejected.push(`${parsed.blocks} bill blocks but ${parsed.rows.length} parsed`);
  const pub = Object.keys(bills).filter((k) => /^bill-\d+$/.test(k)).map((k) => Number(k.slice(5)));
  const top = pub.reduce((a, b) => Math.max(a, b), 0);
  if (pub.length !== top) rejected.push(`public bills 1–${top} are not all on the saved page (${top - pub.length} missing); the save may be filtered or incomplete`);
  return { bills, rejected, warnings };
}

/** Reads a saved official page (Manitoba: the two saved files, as [{ name, buffer }]) for a source that is never downloaded. */
function parseFile(jId, text) {
  const src = SOURCES[jId];
  if (!src || !src.manual_file) throw new Error(`${jId} is read from its official source, not from a file`);
  if (jId === 'CA-MB') return parseMbFiles(text, src);
  if (Buffer.byteLength(String(text), 'utf8') > ON_MAX_FILE_BYTES) throw new Error('the saved page is larger than expected');
  return parseOnPage(text);
}

async function fetchParsed(jId, { fetchText, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const src = SOURCES[jId];
  if (src.manual_file) throw new Error(`${jId} is never downloaded (the legislature refuses automated requests); use --from-file with a page saved from a browser`);
  if (jId === 'CA-NT') return fetchNt(src, { fetchText, sleep });
  if (jId === 'CA-NL') return fetchNl(src, { fetchText, sleep });
  if (jId === 'CA-BC') return fetchBc(src, { fetchText, sleep });
  if (jId === 'CA-NB') return fetchNb(src, { fetchText, sleep });
  if (jId === 'CA-AB') return fetchAb(src, { fetchText, sleep });
  if (jId === 'CA-QC') return fetchQc(src, { fetchText, sleep });
  if (jId === 'CA-SK') return fetchSk(src, { fetchText, sleep });
  return src.parse(await fetchText(src.index_url));
}

function normalizeNt(jId, parsed) {
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  const warnings = [];
  const unknown = (parsed.options || []).filter((o) => o.value !== 'All' && !src.known_session_keys.includes(o.value));
  if (unknown.length) {
    rejected.push(`the index lists session(s) not seen before (${unknown.map((o) => o.label).join(', ')}); a new session needs review before it is imported`);
    return { bills, rejected, warnings };
  }
  for (const { def, rows } of parsed.sessions) {
    rows.forEach((r, i) => {
      const where = `${def.suffix} row ${i + 1}`;
      const m = /^(\d{1,4}) - (\d{1,2})\((\d)\)$/.exec(r.number);
      if (!m || `${m[2]}(${m[3]})` !== def.suffix) { rejected.push(`${where}: bill number "${r.number}"`); return; }
      const id = `bill-${r.number.replace(/[ ()]/g, '_')}`;
      if (!src.bill_path_prefixes.some((p) => r.href.startsWith(p) && r.href.length > p.length) || r.href.length > 400 || /[\s"?#<>]/.test(r.href)) { rejected.push(`${where}: link ${r.href}`); return; }
      if (!r.title || r.title.length > 400 || /[<>]/.test(r.title)) { rejected.push(`${where}: title`); return; }
      const names = Object.keys(r.steps);
      if (names.length !== NT_STEPS.length || !NT_STEPS.every((k) => names.includes(k))) { rejected.push(`${where}: stages ${names.join(', ') || 'missing'}`); return; }
      const dates = {};
      for (const k of NT_STEPS) {
        if (r.steps[k] === null) continue;
        const d = parseLongDate(r.steps[k]);
        if (!d) { rejected.push(`${where}: ${k} date "${r.steps[k]}"`); return; }
        dates[k] = d;
      }
      const done = NT_STEPS.filter((k) => dates[k]);
      if (!done.length) { rejected.push(`${where}: no completed stage`); return; }
      const furthest = done[done.length - 1];
      // A missing earlier date is left empty (never filled in); committee review is often skipped.
      const gaps = NT_STEPS.slice(0, NT_STEPS.indexOf(furthest)).filter((k) => !dates[k] && k !== 'Committee Review');
      if (gaps.length) warnings.push(`${id}: ${furthest} completed but no date for ${gaps.join(', ')}`);
      let status = NT_STATUS[furthest];
      if (!def.current && status !== 'royal_assent') status = 'not_passed';
      if (bills[id]) { rejected.push(`${where}: bill ${r.number} listed twice`); return; }
      bills[id] = {
        bill_number: r.number,
        title: r.title,
        status,
        last_action_date: done.map((k) => dates[k]).sort().pop(),
        introduced_date: dates['First Reading'] || '',
        jurisdiction: jId,
        legislature: def.legislature,
        session: def.session,
        source_url: `https://${src.fetch_hosts[0]}${r.href}`,
      };
    });
  }
  return { bills, rejected, warnings };
}

/**
 * Turns parsed rows into bill records keyed by document id. Rows that fail a check are listed in `rejected`
 * (any rejected row stops the update).
 */
function normalize(jId, parsed) {
  if (jId === 'CA-NT') return normalizeNt(jId, parsed);
  if (jId === 'CA-NU') return normalizeNu(jId, parsed);
  if (jId === 'CA-NL') return normalizeNl(jId, parsed);
  if (jId === 'CA-BC') return normalizeBc(jId, parsed);
  if (jId === 'CA-ON') return normalizeOn(jId, parsed);
  if (jId === 'CA-NB') return normalizeNb(jId, parsed);
  if (jId === 'CA-AB') return normalizeAb(jId, parsed);
  if (jId === 'CA-QC') return normalizeQc(jId, parsed);
  if (jId === 'CA-SK') return normalizeSk(jId, parsed);
  if (jId === 'CA-MB') return normalizeMb(jId, parsed);
  const src = SOURCES[jId];
  const bills = {};
  const rejected = [];
  if (parsed.session !== src.session_label) {
    rejected.push(`the bills page shows "${parsed.session}", not ${src.session_label}; a new session needs review before it is imported`);
    return { bills, rejected };
  }
  parsed.rows.forEach((r, i) => {
    const where = `row ${i + 1}`;
    if (!/^\d{1,4}$/.test(r.number)) { rejected.push(`${where}: bill number "${r.number}"`); return; }
    const n = Number(r.number);
    const id = `bill-${n}`;
    // The site sometimes adds a "-0" style suffix to a bill's address (bill 120 is .../bill-120-0); keep its own link.
    if (!r.href.startsWith(`${src.bill_path}${n}`) || !/^(-\d{1,2})?$/.test(r.href.slice(src.bill_path.length + String(n).length))) { rejected.push(`${where}: link ${r.href} does not match bill ${n}`); return; }
    if (!r.title || r.title.length > 400 || /[<>]/.test(r.title)) { rejected.push(`${where}: title`); return; }
    const status = Object.prototype.hasOwnProperty.call(src.status_map, r.status_key) ? src.status_map[r.status_key] : null;
    if (!status) { rejected.push(`${where}: unknown stage "${r.status_key}"`); return; }
    const date = parseLongDate(r.last_activity);
    if (!date) { rejected.push(`${where}: date "${r.last_activity}"`); return; }
    if (bills[id]) { rejected.push(`${where}: bill ${n} listed twice`); return; }
    bills[id] = {
      bill_number: `Bill ${n}`,
      title: r.title,
      status,
      last_action_date: date,
      jurisdiction: jId,
      legislature: src.legislature,
      session: src.session,
      source_url: `https://${src.fetch_hosts[0]}${r.href}`,
    };
  });
  return { bills, rejected };
}

/** Fields this script owns on a bill document; any other stored field (sponsor, introduced_date, …) is kept as is. */
const MANAGED_FIELDS = ['bill_number', 'title', 'status', 'last_action_date', 'jurisdiction', 'legislature', 'session', 'source_url'];
/** The fields a jurisdiction's adapter owns (Northwest Territories also sets introduced_date from the First Reading date). */
const fieldsFor = (jId) => (SOURCES[jId] && SOURCES[jId].managed_fields) || MANAGED_FIELDS;
const managedView = (doc, fields = MANAGED_FIELDS) => Object.fromEntries(fields.map((k) => [k, doc && doc[k] !== undefined ? doc[k] : null]));
const sameManaged = (a, b, fields) => JSON.stringify(managedView(a, fields)) === JSON.stringify(managedView(b, fields));

/**
 * Checks a fresh set of bills against what is stored. Errors stop the update; nothing is written.
 * @param {Record<string, object>} fresh
 * @param {Record<string, object>} stored bill documents by id (without the _source document)
 */
function validate(jId, fresh, stored, { today, refresh = false }) {
  const src = SOURCES[jId];
  const errors = [];
  const warnings = [];
  const ids = Object.keys(fresh);
  if (ids.length < src.min_bills || ids.length > src.max_bills) errors.push(`${ids.length} bills in the download (expected ${src.min_bills}–${src.max_bills})`);
  for (const id of ids) {
    const b = fresh[id];
    if (b.last_action_date > today) errors.push(`${id}: last activity ${b.last_action_date} is in the future`);
    // A bill with notice only (no dated step yet, Newfoundland and Labrador) has no last activity.
    if (!(b.status === 'notice_given' && b.last_action_date === '') && b.last_action_date < '2000-01-01') errors.push(`${id}: last activity ${b.last_action_date} is implausible`);
  }
  for (const [id, s] of Object.entries(stored)) {
    if (!fresh[id]) { errors.push(`${id} is stored but no longer listed by the source`); continue; }
    if (s.status === 'royal_assent' && fresh[id].status !== 'royal_assent') errors.push(`${id} had Royal Assent but the source now shows ${fresh[id].status}`);
    // After the first import, a changed first reading date means a different bill under the same id (e.g. a new session
    // restarting the numbering): stop for review rather than overwrite it.
    if (refresh && fieldsFor(jId).includes('introduced_date') && s.introduced_date && fresh[id].introduced_date !== s.introduced_date) errors.push(`${id}: first reading changed from ${s.introduced_date} to ${fresh[id].introduced_date || 'none'}; a new session may be reusing the bill number`);
    if (s.last_action_date && fresh[id].last_action_date < s.last_action_date) warnings.push(`${id}: last activity moved back from ${s.last_action_date} to ${fresh[id].last_action_date}`);
  }
  return { errors, warnings };
}

/**
 * Changes needed to bring the stored bills in line with the source: create new bills, update bills whose managed
 * fields differ. Never deletes. Returns ops sorted by id.
 */
function diff(fresh, stored, fields = MANAGED_FIELDS) {
  const ops = [];
  const order = (a, b) => (parseInt(a.slice(5), 10) - parseInt(b.slice(5), 10)) || (a < b ? -1 : a > b ? 1 : 0);
  for (const id of Object.keys(fresh).sort(order)) {
    const s = stored[id];
    if (!s) ops.push({ id, action: 'create', fields: fresh[id] });
    else if (!sameManaged(s, fresh[id], fields)) {
      const changed = fields.filter((k) => JSON.stringify(s[k] === undefined ? null : s[k]) !== JSON.stringify(fresh[id][k]));
      ops.push({ id, action: 'update', changed, fields: Object.fromEntries(changed.map((k) => [k, fresh[id][k]])), before_sha256: docHash(s) });
    }
  }
  return ops;
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
/** Hash of a stored bill document (used to refuse a write when it changed after the plan was made). */
const docHash = (doc) => sha(JSON.stringify(canonical(doc || null)));
/** Hash of the content of a set of bills, for the _source document. */
const contentHash = (bills, fields = MANAGED_FIELDS) => sha(JSON.stringify(canonical(Object.keys(bills).sort().map((id) => [id, managedView(bills[id], fields)]))));

/** The _source document: provenance only. It has no status or last_action_date, so the app's bill queries skip it. */
function sourceDoc(jId, bills, { checkedAt }) {
  const src = SOURCES[jId];
  const values = Object.values(bills);
  return {
    kind: KIND,
    jurisdiction: jId,
    source_id: src.id,
    legislature_name: src.legislature_name,
    index_url: src.index_url,
    terms_url: src.terms_url,
    attribution: src.attribution,
    session_label: src.session_label,
    bill_count: values.length,
    royal_assent_count: values.filter((b) => b.status === 'royal_assent').length,
    content_sha256: contentHash(bills, fieldsFor(jId)),
    checked_at: checkedAt,
  };
}

/** Approval hash of a plan: the jurisdiction, every op and the bill content it leads to. */
const planHash = (plan) => sha(JSON.stringify(canonical({ jurisdiction: plan.jurisdiction, retrieved_at: plan.retrieved_at, content_sha256: plan.content_sha256, ops: plan.ops })));

module.exports = {
  COLLECTION, SOURCE_DOC_ID, KIND, NS_STATUS, NT_STATUS, NT_STEPS, NU_STEPS, NL_STEPS, BC_STEPS, ON_STAGES, SOURCES, MANAGED_FIELDS,
  parseLongDate, parseOnPage, parseFile, parseNbList, parseNbTimeline, parseAbSessions, parseAbDashboard, parseQcList, parseQcReport, parseFrDate, parseSkBillsPage, readSkPdf, parseSkDate, parseMbList, parseMbDate, parseMbFiles, parseNsIndex, parseNtPage, parseNuIndex, parseNlIndex, parseNlSession, parseBcSessions, parseBcFeed, fetchParsed, fieldsFor, normalize, validate, diff, docHash, contentHash, sourceDoc, planHash, managedView,
};
