/**
 * Supreme Court of Canada: official facts for the Canadian court page (supreme_court_cases/ca-scc-overview).
 *
 * Sources (all on www.scc-csc.ca, the Court's own site):
 *   - List of current and former judges: names, appointment and departure dates, biography links.
 *   - /data/scheduled-hearings.json: the file behind the Court's "Scheduled hearings" page.
 *   - /en/sitemap.xml: the complete list of Case in Brief pages (one per judgment with reasons).
 *   - Each Case in Brief page: neutral citation, judgment date, docket numbers, court appealed from, official links.
 *   - Each judgment's case information page (docket): the panel and the outcome recorded in the
 *     "Judgment on the appeal rendered" entry.
 *
 * COPYRIGHT SAFEGUARD. Only factual metadata and links are kept: names, dates, citations, docket numbers, the court
 * appealed from, the panel and the one-line outcome recorded by the Registry ("Allowed", "Dismissed, without costs").
 * No Case in Brief text, judgment text, biography, portrait or other summary is stored.
 * decisions.scc-csc.ca (full judgments) is linked, never downloaded.
 *
 * Pure parsers and builders; the network is used only by fetchText/fetchSources.
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'supreme_court_cases';
const DOC_ID = 'ca-scc-overview';
const KIND = 'scc_overview';
/** Not 'CA': the legacy page queries jurisdiction == 'CA', so this document never mixes with the 61 legacy records. */
const JURISDICTION = 'CA-SCC';
const OFFICIAL_SOURCE = 'scc-csc';
/** Bump when parsing changes; stored judgments are reused only when the stored document has the same version. */
const PARSER_VERSION = 1;
const FIRST_YEAR = 2024;
const SITE = 'https://www.scc-csc.ca';
const URLS = Object.freeze({
  judges: `${SITE}/about-apropos/judges-juges/list-liste/`,
  hearingsJson: `${SITE}/data/scheduled-hearings.json`,
  hearingsPage: `${SITE}/cases-dossiers/hearings-audiences/scheduled-prevues/`,
  sitemap: `${SITE}/en/sitemap.xml`,
  judgments: `${SITE}/judgments-jugements/`,
  decisions: 'https://decisions.scc-csc.ca/scc-csc/scc-csc/en/nav_date.do',
  terms: `${SITE}/resources-ressources/terms-avis/`,
});
const docketUrl = (n) => `${SITE}/cases-dossiers/search-recherche/${n}/`;
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const FETCH_POLICY = Object.freeze({ timeoutMs: 60000, attempts: 3, retryDelayMs: 4000, pauseMs: 400 });
const MAX_BYTES = 900000;

/**
 * Panel abbreviations used in the Registry's docket entries ("CJ Côt Row Kas Ob Mor Jo"), mapped to the judges' official
 * page slugs. "CJ" is the Chief Justice on the judgment date. An abbreviation that is not listed here stops the run.
 */
const PANEL_ABBREVIATIONS = Object.freeze({
  Br: 'russell-brown',
  Ka: 'andromache-karakatsanis',
  'Côt': 'suzanne-cote',
  Row: 'malcolm-rowe',
  Mar: 'sheilah-l-martin',
  Kas: 'nicholas-kasirer',
  Ja: 'mahmud-jamal',
  Ob: 'michelle-obonsawin',
  Mor: 'mary-t-moreau',
  Jo: 'glenn-d-joyal',
});

/** Outcome wording accepted from the Registry entry; anything else is stored as "not stated". */
const OUTCOMES = Object.freeze([
  { category: 'allowed_in_part', re: /^Allowed in part\b/i },
  { category: 'allowed', re: /^Allowed\b/i },
  { category: 'dismissed', re: /^Dismissed\b/i },
]);

const LICENCE = Object.freeze({
  publisher: 'Supreme Court of Canada',
  terms_url: URLS.terms,
  stored: 'Factual metadata and links only (names, dates, citations, docket numbers, panels and the outcome line recorded by the Registry).',
  not_stored: 'No Case in Brief text, judgment text, biography, portrait or other summary is copied.',
  note: 'Not an official version. The Supreme Court of Canada is the source; see its terms for reproduction (non-commercial reproduction is permitted with attribution; commercial redistribution needs the Court\'s written permission).',
});

// ---- text helpers --------------------------------------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', ccedil: 'ç', ocirc: 'ô', ecirc: 'ê', icirc: 'î' };
function decode(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n] !== undefined ? ENTITIES[n] : m));
}
const text = (html) => decode(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function longDateToIso(s) {
  const m = oneLine(s).match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const mi = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (mi < 0) return null;
  return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

// ---- judges ----------------------------------------------------------------------------------------------------------

function cleanJudgeName(raw) {
  return oneLine(decode(raw))
    .replace(/^The (Right )?Honourable /, '')
    .replace(/, Chief Justice of Canada$/, '')
    .replace(/(, (P\.C\.|C\.P\.|C\.C\.|C\.D\.|O\.C\.))+$/, '')
    .trim();
}

function tableRows(html) {
  return [...String(html).matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1])).filter((cells) => cells.length);
}

function judgeFromCells(cells) {
  const link = cells[0].match(/<a href="(\/about-apropos\/judges-juges\/list-liste\/([a-z0-9-]+)\/)">([\s\S]*?)<\/a>/);
  if (!link) throw new Error('judges list: a row has no biography link');
  const dates = (cells[1].match(/\d{4}-\d{2}-\d{2}/g) || []);
  const isChief = /Chief Justice of Canada/.test(decode(link[3]));
  return { slug: link[2], name: cleanJudgeName(link[3]), raw: oneLine(decode(link[3])), dates, isChief, bio_url: `${SITE}${link[1]}`, departed: cells[2] ? (cells[2].match(/\d{4}-\d{2}-\d{2}/) || [null])[0] : null };
}

/** Current judges and the former judges who left on or after `formerSince` (the panels of judgments in the window). */
function parseJudges(html, { formerSince = `${FIRST_YEAR - 1}-01-01` } = {}) {
  const s = String(html || '');
  const cur = s.indexOf('id="current-judges"');
  const former = s.indexOf('id="former-judges"');
  if (cur < 0 || former < cur) throw new Error('judges list: the "Current judges" and "Former judges" tables were not found');
  if (!/List of current Supreme Court of Canada judges/.test(s.slice(cur, former))) throw new Error('judges list: current judges caption changed');
  const current = tableRows(s.slice(cur, former)).map(judgeFromCells).map((j) => {
    if (!j.dates.length) throw new Error(`judges list: ${j.slug} has no appointment date`);
    if (j.isChief && j.dates.length !== 2) throw new Error(`judges list: the Chief Justice row should have two dates (${j.slug})`);
    return {
      slug: j.slug, name: j.name, role: j.isChief ? 'Chief Justice of Canada' : 'Puisne judge',
      appointed: j.dates[0], chief_justice_since: j.isChief ? j.dates[1] : null, bio_url: j.bio_url,
    };
  });
  const formerEnd = s.indexOf('</table>', former);
  const formerAll = tableRows(s.slice(former, formerEnd)).map(judgeFromCells);
  const formerRecent = formerAll.filter((j) => j.departed && j.departed >= formerSince).map((j) => ({
    slug: j.slug, name: j.name, appointed: j.dates[0], departed: j.departed, bio_url: j.bio_url,
  })).sort((a, b) => (a.departed < b.departed ? 1 : -1));
  return { current, former: formerRecent };
}

// ---- hearings --------------------------------------------------------------------------------------------------------

// The Court's hearing status separates its notes with HTML line breaks, e.g.
// "Scheduled for 9:30 a.m.<br />(Publication ban in case)<br />(Sealing order)". Stored text is plain:
// "Scheduled for 9:30 a.m. (Publication ban in case) (Sealing order)". Line breaks in any form (<br>, <br/>, <br />,
// <BR>, with attributes, or HTML-encoded) become a space; any other markup stops the run.
const LINE_BREAK = /<br\b[^>]*>/gi;
const MARKUP = /<\/?[a-z!?]/i; // a tag, closing tag, comment or declaration (not a bare "<" in text)
function hasMarkup(s) {
  return MARKUP.test(String(s || ''));
}
function hearingStatus(raw, docket) {
  if (raw === undefined || raw === null || raw === '') return null;
  const withoutBreaks = String(raw).replace(LINE_BREAK, ' ');
  const decoded = decode(withoutBreaks).replace(LINE_BREAK, ' ');
  const plain = oneLine(decoded);
  if (hasMarkup(withoutBreaks) || hasMarkup(plain)) {
    throw new Error(`scheduled hearings: unexpected markup in the status of ${docket}: ${JSON.stringify(String(raw).slice(0, 200))}`);
  }
  return plain || null;
}

/** Hearings ending on or after `today` (YYYY-MM-DD), from the Court's scheduled-hearings.json. */
function parseHearings(json, { today }) {
  const list = json && Array.isArray(json.scheduled_hearings) ? json.scheduled_hearings : null;
  if (!list) throw new Error('scheduled hearings: no scheduled_hearings list');
  return list.map((h) => {
    const docket = String(h.case_no || '').trim();
    const nameEn = h.case_name && h.case_name.en;
    const statusEn = h.status && h.status.en;
    const webcastEn = h.webcast_info && h.webcast_info.en;
    if (!/^\d{4,6}$/.test(docket) || !ISO_DATE.test(h.start_date || '') || !ISO_DATE.test(h.end_date || '') || h.end_date < h.start_date || !nameEn) {
      throw new Error(`scheduled hearings: unexpected entry ${JSON.stringify(h).slice(0, 200)}`);
    }
    const name = oneLine(decode(nameEn)).replace(new RegExp(`\\s*${docket}$`), '');
    const descriptor = (name.match(/((?:\s*\([^()]+\))+)$/) || ['', ''])[1].trim();
    return {
      docket, start_date: h.start_date, end_date: h.end_date,
      case_name: descriptor ? name.slice(0, name.length - descriptor.length).trim() : name,
      descriptor: descriptor || null,
      status: hearingStatus(statusEn, docket),
      webcast: webcastEn ? oneLine(decode(webcastEn)) : null,
      broadcast_live: h.broadcast_live === true,
      case_url: docketUrl(docket),
    };
  }).filter((h) => h.end_date >= today).sort((a, b) => (a.start_date + a.docket < b.start_date + b.docket ? -1 : 1));
}

// ---- sitemap and Case in Brief ---------------------------------------------------------------------------------------

/** Case in Brief pages for judgments from `firstYear` on (Case Pre-Briefs, "-p", are excluded). */
function parseSitemap(xml, { firstYear = FIRST_YEAR } = {}) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<url>\s*<loc>([^<]+)<\/loc>([\s\S]*?)<\/url>/g)) {
    const u = m[1].trim().match(/^https:\/\/www\.scc-csc\.ca\/judgments-jugements\/cb\/(\d{4})\/(\d+(?:-\d+)*)\/$/);
    if (!u || Number(u[1]) < firstYear) continue;
    out.push({ year: Number(u[1]), slug: u[2], url: m[1].trim(), lastmod: ((m[2].match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1] || '').slice(0, 10) || null });
  }
  return out.sort((a, b) => (a.year - b.year) || (a.slug < b.slug ? -1 : 1));
}

function liField(html, label) {
  const m = String(html).match(new RegExp(`<strong>${label}</strong>\\s*:\\s*([\\s\\S]*?)</li>`));
  return m ? oneLine(text(m[1])) : null;
}

/** Facts from one Case in Brief page. The summary and the "Breakdown of the decision" text are not read. */
function parseCaseInBrief(html, { url }) {
  const s = String(html || '');
  if (!/<h1>Case in Brief<\/h1>/.test(s)) throw new Error(`${url}: not a Case in Brief page`);
  const title = oneLine(text((s.match(/<h1>Case in Brief<\/h1>[\s\S]*?<h2>([\s\S]*?)<\/h2>/) || [])[1]));
  const decision = (s.match(/<a href="(https:\/\/decisions\.scc-csc\.ca\/scc-csc\/scc-csc\/en\/item\/\d+\/index\.do)">\s*See full decision\s*<\/a>/) || [])[1] || null;
  const date = longDateToIso(liField(s, 'Date'));
  const citation = liField(s, 'Neutral citation');
  const appealFrom = oneLine(text((s.match(/<li>\s*(On appeal from[^<]*?)\s*<\/li>/) || [])[1])) || null;
  // One docket: "Case information (42331)"; joined appeals: a "Case information" list of docket links.
  const dockets = [...new Set([...s.matchAll(/<a href="\/cases-dossiers\/search-recherche\/(\d+)\/">\s*(?:Case information \(\d+\)|\d+)\s*<\/a>/g)].map((m) => m[1]))];
  const slugDockets = (String(url).match(/\/cb\/\d{4}\/([\d-]+)\/$/) || [, ''])[1].split('-').filter(Boolean);
  if (slugDockets.some((d) => !dockets.includes(d))) throw new Error(`${url}: docket numbers on the page (${dockets.join(', ')}) do not match the address`);
  if (!title || !date || !citation || !/^\d{4} SCC \d+$/.test(citation) || !dockets.length) {
    throw new Error(`${url}: missing ${[!title && 'title', !date && 'date', !(citation && /^\d{4} SCC \d+$/.test(citation)) && 'neutral citation', !dockets.length && 'docket'].filter(Boolean).join(', ')}`);
  }
  return { title, date, citation, dockets, appeal_from: appealFrom ? appealFrom.replace(/^On appeal from /, '') : null, decision_url: decision };
}

/**
 * Judges linked in the "Breakdown of the decision" (page slugs only; the text is not read). Used only to cross-check the
 * docket panel: every judge named there must sit on the panel. Not stored.
 */
function caseInBriefJudges(html) {
  const s = String(html || '');
  const i = s.indexOf('<strong>Breakdown of the decision</strong>');
  if (i < 0) return [];
  const block = s.slice(i, s.indexOf('</ul>', i));
  return [...new Set([...block.matchAll(/\/about-apropos\/judges-juges\/list-liste\/([a-z0-9-]+)\/?"/g)].map((m) => m[1]))];
}

// ---- docket (case information) ---------------------------------------------------------------------------------------

/** Proceedings of one case information page: [{date, cells: [proceeding html]}]. */
function docketProceedings(html) {
  const s = String(html || '');
  const start = s.indexOf('<caption>List of proceedings</caption>');
  if (start < 0) throw new Error('case information: list of proceedings not found');
  const end = s.indexOf('</table>', start);
  return tableRows(s.slice(start, end)).map((cells) => ({ date: oneLine(text(cells[0])), proceeding: cells[1] || '' })).filter((r) => ISO_DATE.test(r.date));
}

/**
 * Docket entries that record a judgment, in order of preference: the judgment itself ("Judgment on the appeal
 * rendered", "Judgment on re-hearing rendered"), then the written reasons that follow an oral judgment (the Case in
 * Brief is dated on the day those reasons were rendered).
 */
const JUDGMENT_ENTRIES = [/^Judgment on (?:the )?[a-z -]*rendered\b/i, /^Written reasons rendered after oral judgment\b/i];

/**
 * The judgment entry of the given date: panel abbreviations and the outcome line, which the Registry records as the
 * last line of the entry ("Allowed", "Dismissed, without costs"). Returns null when no judgment entry has that date.
 */
function parseDocketJudgment(html, { date, docket }) {
  const s = String(html || '');
  const no = (s.match(/<h2 id="case-no">\s*(\d+)\s*<\/h2>/) || [])[1];
  if (no !== String(docket)) throw new Error(`case information ${docket}: page is for ${no || 'an unknown case'}`);
  const sameDay = docketProceedings(s).filter((r) => r.date === date);
  let rows = [];
  for (const re of JUDGMENT_ENTRIES) {
    rows = sameDay.filter((r) => re.test(oneLine(text(r.proceeding))));
    if (rows.length) break;
  }
  if (!rows.length) return null;
  const entry = text(rows[0].proceeding);
  const firstLine = entry.split('\n')[0];
  const parts = firstLine.split(',').map((x) => x.trim());
  const panel = /^(CJ|[A-ZÀ-Ý][a-zà-ÿ]{1,3})( (CJ|[A-ZÀ-Ý][a-zà-ÿ]{1,3}))*$/.test(parts[1] || '') ? parts[1].split(' ') : null;
  const lines = entry.split('\n').map((x) => x.trim()).filter(Boolean);
  const last = lines.length > 1 ? lines[lines.length - 1] : '';
  const outcome = OUTCOMES.find((o) => o.re.test(last));
  return {
    panel_abbreviations: panel,
    outcome: outcome && last.length <= 120 ? { category: outcome.category, text: last } : null,
    entries_that_day: rows.length,
  };
}

/** Panel abbreviations -> judge slugs. Throws on an abbreviation that is not known or a judge not in the judges list. */
function resolvePanel(abbreviations, { date, judges }) {
  if (!abbreviations) return null;
  const known = new Set([...judges.current, ...judges.former].map((j) => j.slug));
  const chief = judges.current.find((j) => j.chief_justice_since && j.chief_justice_since <= date);
  return abbreviations.map((a) => {
    const slug = a === 'CJ' ? chief && chief.slug : PANEL_ABBREVIATIONS[a];
    if (!slug) throw new Error(`panel abbreviation "${a}" on ${date} is not known; add it to PANEL_ABBREVIATIONS after checking the docket`);
    if (!known.has(slug)) throw new Error(`panel judge ${slug} (${a}) on ${date} is not in the official judges list`);
    return slug;
  });
}

// ---- document --------------------------------------------------------------------------------------------------------

function buildJudgment({ page, cb, docket, judges }) {
  const [year, number] = cb.citation.split(' SCC ').map(Number);
  return {
    citation: cb.citation, year, number, date: cb.date, title: cb.title, dockets: cb.dockets,
    appeal_from: cb.appeal_from,
    panel: docket ? resolvePanel(docket.panel_abbreviations, { date: cb.date, judges }) : null,
    outcome: docket ? docket.outcome : null,
    links: { case_in_brief: page.url, decision: cb.decision_url, case_information: docketUrl(cb.dockets[0]) },
    source_lastmod: page.lastmod,
  };
}

function citationGaps(judgments, { firstYear = FIRST_YEAR, lastYear }) {
  const gaps = {};
  for (let y = firstYear; y <= lastYear; y += 1) {
    const nums = judgments.filter((j) => j.year === y).map((j) => j.number);
    if (!nums.length) { gaps[y] = []; continue; }
    const have = new Set(nums);
    const missing = [];
    for (let n = 1; n <= Math.max(...nums); n += 1) if (!have.has(n)) missing.push(n);
    gaps[y] = missing;
  }
  return gaps;
}

/** The document. `judgments` are built judgment entries; throws on duplicates. */
function buildDocument({ judges, hearings, judgments, retrievedAt }) {
  const seen = new Set();
  for (const j of judgments) {
    if (seen.has(j.citation)) throw new Error(`${j.citation} appears twice`);
    seen.add(j.citation);
  }
  const sorted = [...judgments].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.year - a.year || b.number - a.number));
  const lastYear = Number(String(retrievedAt).slice(0, 4));
  const byYear = {};
  for (let y = FIRST_YEAR; y <= lastYear; y += 1) byYear[y] = sorted.filter((j) => j.year === y).length;
  return {
    id: DOC_ID, kind: KIND, jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, court: 'Supreme Court of Canada',
    parser_version: PARSER_VERSION,
    justices: judges.current,
    former_justices: judges.former,
    judgments: sorted,
    hearings,
    coverage: {
      first_year: FIRST_YEAR,
      judgments_by_year: byYear,
      citation_gaps: citationGaps(sorted, { lastYear }),
      outcomes_stated: sorted.filter((j) => j.outcome).length,
      panels_recorded: sorted.filter((j) => j.panel).length,
      note: 'Judgments are listed from the Court\'s Case in Brief pages. A neutral citation missing from this list has no Case in Brief page; it can be found in the Court\'s full list of judgments.',
    },
    sources: [
      { key: 'judges', label: 'List of current and former judges', url: URLS.judges },
      { key: 'hearings', label: 'Scheduled hearings', url: URLS.hearingsPage },
      { key: 'judgments', label: 'Cases in Brief and judgments', url: URLS.judgments },
      { key: 'decisions', label: 'Judgments of the Supreme Court of Canada (full text)', url: URLS.decisions },
    ],
    licence: { ...LICENCE },
    data_source_retrieved_at: retrievedAt,
  };
}

const DATE_RE = ISO_DATE;
/** Problems that must stop a write. Pure. */
function validateDocument(doc) {
  const errors = [];
  const warnings = [];
  if (!doc || doc.id !== DOC_ID || doc.kind !== KIND || doc.jurisdiction !== JURISDICTION || doc.officialSource !== OFFICIAL_SOURCE) return { errors: ['not the Supreme Court document'], warnings };
  const js = doc.justices || [];
  if (js.length < 7 || js.length > 9) errors.push(`expected 7 to 9 current judges, found ${js.length}`);
  else if (js.length !== 9) warnings.push(`${js.length} current judges (vacancy)`);
  if (js.filter((j) => j.role === 'Chief Justice of Canada').length !== 1) errors.push('expected exactly one Chief Justice');
  if (new Set(js.map((j) => j.slug)).size !== js.length) errors.push('duplicate judge');
  js.forEach((j) => { if (!j.name || !DATE_RE.test(j.appointed || '') || !/^https:\/\/www\.scc-csc\.ca\/about-apropos\/judges-juges\/list-liste\/[a-z0-9-]+\/$/.test(j.bio_url || '')) errors.push(`judge ${j.slug}: name, date or link`); });
  (doc.former_justices || []).forEach((j) => { if (!j.name || !DATE_RE.test(j.departed || '')) errors.push(`former judge ${j.slug}: name or departure date`); });

  const jd = doc.judgments || [];
  const lastYear = Number(String(doc.data_source_retrieved_at || '').slice(0, 4));
  for (let y = FIRST_YEAR; y < lastYear; y += 1) if (jd.filter((j) => j.year === y).length < 20) errors.push(`only ${jd.filter((j) => j.year === y).length} judgments for ${y}`);
  const cites = new Set();
  jd.forEach((j, i) => {
    const where = j.citation || `judgment ${i}`;
    if (!/^\d{4} SCC \d+$/.test(j.citation || '') || cites.has(j.citation)) errors.push(`${where}: citation missing or repeated`);
    cites.add(j.citation);
    if (!DATE_RE.test(j.date || '') || Number(j.date.slice(0, 4)) !== j.year) errors.push(`${where}: date ${j.date} not in ${j.year}`);
    if (!j.title || !Array.isArray(j.dockets) || !j.dockets.length || j.dockets.some((d) => !/^\d{4,6}$/.test(d))) errors.push(`${where}: title or docket`);
    if (!j.links || !/^https:\/\/www\.scc-csc\.ca\/judgments-jugements\/cb\/\d{4}\/[\d-]+\/$/.test(j.links.case_in_brief || '') || !/^https:\/\/www\.scc-csc\.ca\/cases-dossiers\/search-recherche\/\d+\/$/.test(j.links.case_information || '')) errors.push(`${where}: links`);
    if (j.links && j.links.decision && !/^https:\/\/decisions\.scc-csc\.ca\/scc-csc\/scc-csc\/en\/item\/\d+\/index\.do$/.test(j.links.decision)) errors.push(`${where}: decision link`);
    if (j.outcome && (!OUTCOMES.some((o) => o.category === j.outcome.category && o.re.test(j.outcome.text)) || j.outcome.text.length > 120)) errors.push(`${where}: outcome`);
    if (j.panel && (j.panel.length < 3 || j.panel.length > 9 || new Set(j.panel).size !== j.panel.length)) errors.push(`${where}: panel of ${j.panel.length}`);
    if (i > 0 && j.date > jd[i - 1].date) errors.push(`${where}: judgments not in date order`);
  });
  (doc.hearings || []).forEach((h) => {
    if (!/^\d{4,6}$/.test(h.docket || '') || !DATE_RE.test(h.start_date || '') || !DATE_RE.test(h.end_date || '') || !h.case_name) errors.push(`hearing ${h.docket}: fields`);
    if (hasMarkup(h.status)) errors.push(`hearing ${h.docket}: status contains markup`);
  });
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_BYTES) errors.push(`document is ${bytes} bytes (limit ${MAX_BYTES})`);
  const noPanel = jd.filter((j) => !j.panel).length;
  if (noPanel) warnings.push(`${noPanel} judgments without a recorded panel`);
  return { errors, warnings };
}

/** Judgments in the stored document that would disappear (a citation never goes away once listed). Pure. */
function judgmentRegressions(stored, doc) {
  if (!stored || !Array.isArray(stored.judgments)) return [];
  const now = new Set((doc.judgments || []).map((j) => j.citation));
  return stored.judgments.filter((j) => j.year >= FIRST_YEAR && !now.has(j.citation)).map((j) => `${j.citation} would be removed`);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
const planHash = (doc) => sha(`${DOC_ID}:${contentHash(doc)}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download ------------------------------------------------------------------------------------------------------

/** One GET with a time limit and bounded retries on network errors, 429 and 5xx. Only www.scc-csc.ca is fetched. */
async function fetchText(url, { fetchImpl = globalThis.fetch, timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, log = () => {} } = {}) {
  if (!url.startsWith(`${SITE}/`)) throw new Error(`refusing to fetch ${url}`);
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': 'civic-voice-canada data refresh', accept: '*/*' }, signal: ac.signal, redirect: 'follow' });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
      if (res.url && !String(res.url).startsWith(`${SITE}/`)) { const e = new Error(`redirected to ${res.url}`); e.retryable = false; throw e; }
      return await res.text();
    } catch (err) {
      const retryable = err.retryable === true || (err.retryable !== false && (err.name === 'TypeError' || err.name === 'AbortError'));
      if (!retryable || attempt >= attempts) throw new Error(`${url}: ${err.message} (attempt ${attempt} of ${attempts}${retryable ? '' : ', not retried'})`);
      log(`${url}: ${err.message}; retrying`);
      await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Downloads and parses everything; any failure throws (nothing is written). A judgment already in `stored` is reused
 * without downloading when the stored document has the same parser version, its Case in Brief page has the same
 * sitemap date, and it was complete (panel and Case in Brief facts); otherwise its two pages are fetched.
 */
async function fetchSources({ stored = null, today, fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const opts = { fetchImpl, log, ...policy };
  const pause = () => new Promise((r) => setTimeout(r, policy.pauseMs !== undefined ? policy.pauseMs : FETCH_POLICY.pauseMs));
  const judges = parseJudges(await fetchText(URLS.judges, opts));
  let hearingsJson;
  try { hearingsJson = JSON.parse(await fetchText(URLS.hearingsJson, opts)); } catch (err) { throw new Error(`scheduled hearings: ${err.message}`); }
  const hearings = parseHearings(hearingsJson, { today });
  const pages = parseSitemap(await fetchText(URLS.sitemap, opts));
  const reusable = new Map();
  if (stored && stored.parser_version === PARSER_VERSION && Array.isArray(stored.judgments)) {
    for (const j of stored.judgments) if (j.panel && j.links && j.source_lastmod) reusable.set(j.links.case_in_brief, j);
  }
  const judgments = [];
  let fetched = 0;
  for (const page of pages) {
    const old = reusable.get(page.url);
    if (old && old.source_lastmod === page.lastmod) { judgments.push(old); continue; }
    await pause();
    const cbHtml = await fetchText(page.url, opts);
    const cb = parseCaseInBrief(cbHtml, { url: page.url });
    if (Number(cb.citation.slice(0, 4)) !== page.year) throw new Error(`${page.url}: citation ${cb.citation} is not from ${page.year}`);
    await pause();
    const docket = parseDocketJudgment(await fetchText(docketUrl(cb.dockets[0]), opts), { date: cb.date, docket: cb.dockets[0] });
    const judgment = buildJudgment({ page, cb, docket, judges });
    if (judgment.panel) {
      const missing = caseInBriefJudges(cbHtml).filter((slug) => !judgment.panel.includes(slug));
      if (missing.length) throw new Error(`${cb.citation}: judges named in the Case in Brief (${missing.join(', ')}) are not on the docket panel`);
    }
    judgments.push(judgment);
    fetched += 1;
    if (fetched % 10 === 0) log(`${fetched} judgments downloaded`);
  }
  log(`${judges.current.length} judges, ${hearings.length} hearings, ${pages.length} Case in Brief pages (${fetched} downloaded, ${pages.length - fetched} reused)`);
  return { judges, hearings, judgments, stats: { pages: pages.length, downloaded: fetched, reused: pages.length - fetched } };
}

module.exports = {
  COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, PARSER_VERSION, FIRST_YEAR, URLS, LICENCE, PANEL_ABBREVIATIONS, OUTCOMES,
  FETCH_POLICY, VOLATILE_FIELDS, MAX_BYTES, docketUrl, decode, longDateToIso, cleanJudgeName, parseJudges, hearingStatus, parseHearings, parseSitemap,
  parseCaseInBrief, caseInBriefJudges, parseDocketJudgment, resolvePanel, buildJudgment, citationGaps, buildDocument, validateDocument,
  judgmentRegressions, contentHash, planHash, decide, isManaged, fetchText, fetchSources,
};
