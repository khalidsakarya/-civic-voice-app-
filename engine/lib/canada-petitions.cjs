/**
 * House of Commons of Canada: e-petitions open for signature, from the public petitions website. Deterministic, no AI.
 *
 * Sources (www.ourcommons.ca only; no CAPTCHA token is ever requested or sent):
 *   - /petitions/en/Petition/SearchAsync?category=Open: the unfiltered "Petitions open for signature" list, page by page,
 *     exactly as the public search page loads it. The site asks for reCAPTCHA only for filtered searches and the
 *     XML/CSV exports, which are never used here.
 *   - /petitions/en/Petition/Details?Petition=e-NNNN: each petition's public page.
 * The documented Open Data "Petitions" XML needs a reCAPTCHA token, so it cannot be used by an automated refresh. A
 * request for documented access is drafted in docs/petitions-data-access-request.md.
 *
 * What is kept (factual metadata and links only): petition number, subject category and House keywords, opening and
 * closing times, validated signature total, signatures by province or territory as published, and the sponsoring Member
 * (House PersonId, name, riding, caucus, province). Never stored: the petition text, the petitioner's name or place,
 * and government responses.
 *
 * Completeness (fail closed): every page of the list is read; the number of rows equals the "N results found" header and
 * the E-petition count; no number appears twice; every petition's page is read and agrees with the list (closing time,
 * sponsor, signatures within a small live-signing margin); the whole list is read again at the end and must list exactly
 * the same petition numbers.
 */
'use strict';

const crypto = require('crypto');

const SITE = 'https://www.ourcommons.ca';
const COLLECTION = 'member_recent_activity';
const DOC_ID = 'ca-hoc-petitions';
const KIND = 'hoc_petitions';
const JURISDICTION = 'CA-HOC';
const OFFICIAL_SOURCE = 'ourcommons-petitions';
const PARSER_VERSION = 1;
const PAGE_SIZE = 20;
const MIN_OPEN = 10; // fewer open petitions means a dissolution or a changed site: checked by hand
const MAX_OPEN = 600;
const MAX_BYTES = 900000;
const CERTIFICATION_THRESHOLD = 500; // e-petitions need at least 500 valid signatures to be certified
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const FETCH_POLICY = Object.freeze({ timeoutMs: 60000, attempts: 3, retryDelayMs: 5000, pauseMs: 1500 });

const URLS = Object.freeze({
  openPage: `${SITE}/petitions/en/Petition/Search?category=Open`,
  listing: (page) => `${SITE}/petitions/en/Petition/SearchAsync?category=Open&RPP=${PAGE_SIZE}&order=Recent&Page=${page}`,
  details: (num) => `${SITE}/petitions/en/Petition/Details?Petition=${encodeURIComponent(num)}`,
  memberPage: (personId) => `${SITE}/members/en/${personId}`,
  openData: `${SITE}/en/open-data`,
  notices: `${SITE}/en/important-notices`,
  about: `${SITE}/petitions/en/Home/About`,
});

const PROVINCES = Object.freeze({
  Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL',
  'Northwest Territories': 'NT', 'Nova Scotia': 'NS', Nunavut: 'NU', Ontario: 'ON', 'Prince Edward Island': 'PE',
  Quebec: 'QC', Saskatchewan: 'SK', Yukon: 'YT',
});

const LICENCE = Object.freeze({
  publisher: 'House of Commons of Canada',
  terms_url: URLS.notices,
  stored: 'Petition number, subject category and House keywords, opening and closing times, validated signature total and signatures by province or territory, and the sponsoring Member (House PersonId, name, riding, caucus, province).',
  not_stored: 'Petition text, the petitioner\'s name or place, government responses.',
  note: 'The House of Commons names no licence for its open data; the Speaker\'s permission excludes commercial purposes or financial gain. Civic Voice stores factual metadata and links only while the reuse terms are reviewed (docs/petitions-data-access-request.md). Petitions are signed only on ourcommons.ca.',
});

// ---- text helpers ----------------------------------------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ocirc: 'ô', icirc: 'î', times: '×' };
function decode(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n] !== undefined ? ENTITIES[n] : m));
}
const plain = (html) => decode(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const MARKUP = /<\/?[a-z!?]/i;
const NUM_RE = /^e-\d{1,6}$/;
const nameKey = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/**
 * "April 9, 2027, at 1:12 p.m. (EDT)" -> "2027-04-09 13:12", the Ottawa wall-clock time exactly as published (the site
 * labels every time "(EDT)", in winter too, so no UTC offset is derived from the label). null when not in that form.
 */
function parseHocTime(raw) {
  const m = String(raw || '').trim().match(/^([A-Za-z]+) (\d{1,2}), (\d{4}), at (\d{1,2}):(\d{2}) ([ap])\.m\.(?: \([A-Z]{3}\))?$/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  let hour = Number(m[4]);
  const minute = Number(m[5]);
  const day = Number(m[2]);
  if (month < 0 || day < 1 || day > 31 || hour < 1 || hour > 12 || minute > 59) return null;
  if (m[6] === 'p' && hour !== 12) hour += 12;
  if (m[6] === 'a' && hour === 12) hour = 0;
  const p2 = (n) => String(n).padStart(2, '0');
  return `${m[3]}-${p2(month + 1)}-${p2(day)} ${p2(hour)}:${p2(minute)}`;
}

// ---- list ------------------------------------------------------------------------------------------------------------

/** One page of the "open for signature" list (the JSON the public search page receives). */
function parseListing(body) {
  let html;
  try { html = JSON.parse(body).html; } catch (e) { throw new Error('petition list: not the expected JSON'); }
  if (typeof html !== 'string' || !html.includes('id="Results"')) throw new Error('petition list: the results table was not found');
  const total = html.match(/(\d+) results? found/);
  if (!total) throw new Error('petition list: the "results found" header was not found');
  const typeCount = html.match(/class="Epet-refiner">E-petition<\/div>\s*<\/div>\s*<div class="ro-count">(\d+)<\/div>/);
  const rows = [...html.matchAll(/<tr class="Pub" data-id="\d+">([\s\S]*?)<\/tr>/g)].map((m) => {
    const tds = [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((x) => x[1]);
    if (tds.length !== 6) throw new Error(`petition list: a row has ${tds.length} cells instead of 6`);
    const num = plain((tds[0].match(/<span class="spTitle">([\s\S]*?)<\/span>/) || [])[1]);
    const status = tds[3].match(/<span class="spOpenFSign">\s*Open for signature\s*<\/span>\s*<br>\s*<span>until <\/span>([\s\S]*)$/);
    const row = { number: num, status: status ? 'open' : plain(tds[3]), until: status ? plain(status[1]) : null, member: plain(tds[4]), signatures: /^\d+$/.test(plain(tds[5])) ? Number(plain(tds[5])) : null };
    if (!NUM_RE.test(row.number) || row.status !== 'open' || !parseHocTime(row.until) || !row.member || row.signatures === null) throw new Error(`petition list: unexpected row ${JSON.stringify(row).slice(0, 200)}`);
    return row;
  });
  return { total: Number(total[1]), eTotal: typeCount ? Number(typeCount[1]) : null, rows };
}

// ---- one petition ----------------------------------------------------------------------------------------------------

/** The public petition page: number, category, keywords, type, history, sponsoring Member and signatures. */
function parseDetails(html, expected) {
  const s = String(html || '');
  const h1 = s.match(/<h1 data-cachedDateTime="[^"]*">([\s\S]*?)<\/h1>/);
  if (!h1) throw new Error(`${expected}: petition heading not found`);
  const heading = plain(h1[1]).match(/^(e-\d+) \((.+)\)$/);
  if (!heading || heading[1] !== expected) throw new Error(`${expected}: unexpected heading "${plain(h1[1]).slice(0, 120)}"`);
  const keywords = [...s.matchAll(/<li class="indexDetails">\s*<a [^>]*>([\s\S]*?)<\/a>/g)].map((x) => plain(x[1]));
  const type = plain((s.match(/<div class="icon">([\s\S]*?)<\/div>/) || [])[1]);
  const hist = (s.match(/<div class="panel-body history-section">\s*<dl>([\s\S]*?)<\/dl>/) || [])[1];
  if (!hist) throw new Error(`${expected}: history not found`);
  const history = [...hist.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((x) => ({ event: plain(x[1]), value: plain(x[2]) }));
  const md = s.match(/<div class="member-details" id="DetailsMember">\s*<div>([\s\S]*?)<\/div>\s*<div>([^<]*)<\/div>\s*<div>([^<]*)<\/div>\s*<div>([^<]*)<\/div>/);
  if (!md) throw new Error(`${expected}: sponsoring Member not found`);
  const link = md[1].match(/href="https?:\/\/www\.ourcommons\.ca\/Parliamentarians\/en\/members\/[^"(]*\((\d+)\)"/);
  const lines = md.slice(1, 5).map(plain);
  const sig = s.match(/<h2 class="pet-table-col">\s*(\d+) signatures?\s*<\/h2>/);
  const byProvince = {};
  for (const x of s.matchAll(/<tr class=" epetition-table-tr">\s*<td>([^<]+)<\/td>\s*<td>(\d+)<\/td>\s*<\/tr>/g)) {
    const code = PROVINCES[decode(x[1]).trim()];
    if (!code) throw new Error(`${expected}: unknown province or territory "${x[1].trim()}"`);
    if (byProvince[code] !== undefined) throw new Error(`${expected}: ${code} listed twice`);
    byProvince[code] = Number(x[2]);
  }
  const ev = (re) => history.find((h) => re.test(h.event));
  return {
    number: heading[1], category: heading[2], keywords, type, history,
    opened: ev(/^Open for signature$/) ? parseHocTime(ev(/^Open for signature$/).value) : null,
    closesRaw: ev(/^Closed for signature$/) ? ev(/^Closed for signature$/).value : null,
    presented: !!ev(/^Presented/), response: !!ev(/response/i),
    sponsor: { personId: link ? link[1] : null, name: lines[0] || null, riding: lines[1] || null, caucus: lines[2] || null, province: lines[3] || null },
    signatures: sig ? Number(sig[1]) : null,
    byProvince,
  };
}

/** List row + petition page -> the stored petition (throws when they disagree or a field is missing). */
function mergePetition(row, d) {
  const where = row.number;
  if (d.type !== 'E-petition') throw new Error(`${where}: type "${d.type}"`);
  if (d.presented || d.response) throw new Error(`${where}: listed as open but its page shows a later stage`);
  if (!d.opened) throw new Error(`${where}: no opening time`);
  if (!d.closesRaw || d.closesRaw !== row.until) throw new Error(`${where}: closing time differs (list "${row.until}", page "${d.closesRaw}")`);
  if (!d.category || d.category.length > 120 || !d.keywords.length) throw new Error(`${where}: category or keywords missing`);
  const sp = d.sponsor;
  if (!sp.personId || !sp.name || !sp.riding || !sp.caucus || !sp.province) throw new Error(`${where}: sponsoring Member incomplete`);
  if (nameKey(sp.name) !== nameKey(row.member)) throw new Error(`${where}: sponsor differs (list "${row.member}", page "${sp.name}")`);
  if (!Number.isInteger(d.signatures)) throw new Error(`${where}: no signature total`);
  const margin = Math.max(10, Math.ceil(row.signatures * 0.02)); // people keep signing between the two requests
  if (Math.abs(d.signatures - row.signatures) > margin) throw new Error(`${where}: signatures differ (list ${row.signatures}, page ${d.signatures})`);
  const provSum = Object.values(d.byProvince).reduce((a, b) => a + b, 0);
  if (provSum > d.signatures) throw new Error(`${where}: provinces add up to ${provSum}, more than the total ${d.signatures}`);
  return {
    petition: {
      number: d.number, category: d.category, keywords: d.keywords, opened: d.opened, closes: parseHocTime(d.closesRaw),
      signatures: d.signatures, by_province: d.byProvince, sponsor: sp.personId,
    },
    member: { name: sp.name, riding: sp.riding, caucus: sp.caucus, province: sp.province },
  };
}

// ---- document --------------------------------------------------------------------------------------------------------

const numOf = (n) => Number(String(n).slice(2));

function buildDocument({ merged, retrievedAt }) {
  const petitions = merged.map((m) => m.petition).sort((a, b) => numOf(b.number) - numOf(a.number));
  const people = {};
  for (const m of merged) {
    const prev = people[m.petition.sponsor];
    if (prev && JSON.stringify(prev) !== JSON.stringify(m.member)) throw new Error(`Member ${m.petition.sponsor} is shown differently on two petitions`);
    people[m.petition.sponsor] = m.member;
  }
  return {
    id: DOC_ID, kind: KIND, jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, parser_version: PARSER_VERSION,
    chamber: 'House of Commons of Canada', scope: 'e-petitions open for signature',
    petitions, people,
    coverage: {
      open: petitions.length,
      signatures: petitions.reduce((n, p) => n + p.signatures, 0),
      sponsors: Object.keys(people).length,
      categories: new Set(petitions.map((p) => p.category)).size,
      certification_threshold: CERTIFICATION_THRESHOLD,
      note: 'E-petitions open for signature on the House of Commons petitions website. Times are Ottawa time as published. Signatures by province or territory are as published and can add up to less than the total. Petitions are read and signed only on ourcommons.ca.',
    },
    sources: [
      { key: 'open_list', label: 'House of Commons e-petitions: petitions open for signature', url: URLS.openPage },
      { key: 'about', label: 'About petitions (House of Commons)', url: URLS.about },
      { key: 'open_data', label: 'House of Commons Open Data', url: URLS.openData },
    ],
    licence: LICENCE,
    data_source_retrieved_at: retrievedAt,
  };
}

const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
function validateDocument(doc) {
  const errors = [];
  const warnings = [];
  const pets = Array.isArray(doc.petitions) ? doc.petitions : [];
  if (doc.id !== DOC_ID || doc.kind !== KIND || doc.jurisdiction !== JURISDICTION || doc.officialSource !== OFFICIAL_SOURCE) errors.push('identity fields');
  if (pets.length < MIN_OPEN || pets.length > MAX_OPEN) errors.push(`${pets.length} open petitions (expected ${MIN_OPEN} to ${MAX_OPEN})`);
  const seen = new Set();
  for (const p of pets) {
    const w = p && p.number;
    if (!NUM_RE.test(w || '') || seen.has(w)) errors.push(`petition number ${w}`);
    seen.add(w);
    if (!p.category || MARKUP.test(p.category) || p.category.length > 120) errors.push(`${w}: category`);
    if (!Array.isArray(p.keywords) || !p.keywords.length || p.keywords.some((k) => !k || k.length > 200 || MARKUP.test(k))) errors.push(`${w}: keywords`);
    if (!TIME_RE.test(p.opened || '') || !TIME_RE.test(p.closes || '') || p.opened >= p.closes) errors.push(`${w}: opening or closing time`);
    if (!Number.isInteger(p.signatures) || p.signatures < 0) errors.push(`${w}: signatures`);
    const prov = p.by_province || {};
    const codes = Object.values(PROVINCES);
    if (Object.entries(prov).some(([k, v]) => !codes.includes(k) || !Number.isInteger(v) || v < 0)) errors.push(`${w}: signatures by province`);
    if (Object.values(prov).reduce((a, b) => a + b, 0) > p.signatures) errors.push(`${w}: provinces exceed the total`);
    if (!doc.people || !doc.people[p.sponsor]) errors.push(`${w}: unknown sponsor ${p.sponsor}`);
    if (Object.keys(p).some((k) => !['number', 'category', 'keywords', 'opened', 'closes', 'signatures', 'by_province', 'sponsor'].includes(k))) errors.push(`${w}: unexpected field`);
  }
  for (const [pid, m] of Object.entries(doc.people || {})) {
    if (!/^\d+$/.test(pid)) errors.push(`Member id ${pid}`);
    for (const f of ['name', 'riding', 'caucus', 'province']) if (!m[f] || m[f].length > 120 || MARKUP.test(m[f])) errors.push(`Member ${pid}: ${f}`);
  }
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_BYTES) errors.push(`document is ${bytes} bytes (limit ${MAX_BYTES})`);
  return { errors, warnings };
}

/**
 * Changes against the stored document that need a person to look: most open petitions gone at once (e.g. a dissolution
 * or a site change), several petitions gone before their closing time, or a petition losing many signatures.
 */
function regressions(stored, fresh, { now = new Date() } = {}) {
  if (!stored || !Array.isArray(stored.petitions)) return { blocked: [], warnings: [] };
  const blocked = [];
  const warnings = [];
  const before = stored.petitions.length;
  const after = fresh.petitions.length;
  if (before >= 20 && after < before * 0.5) blocked.push(`open petitions would drop from ${before} to ${after}`);
  const nowLocal = ottawaNow(now);
  const freshBy = new Map(fresh.petitions.map((p) => [p.number, p]));
  const vanished = stored.petitions.filter((p) => !freshBy.has(p.number) && p.closes > nowLocal).map((p) => p.number);
  if (vanished.length > 3) blocked.push(`${vanished.length} petitions left the list before their closing time (${vanished.slice(0, 8).join(', ')})`);
  else if (vanished.length) warnings.push(`left the list before their closing time: ${vanished.join(', ')}`);
  for (const p of stored.petitions) {
    const f = freshBy.get(p.number);
    if (f && p.signatures >= 100 && f.signatures < p.signatures * 0.9) blocked.push(`${p.number}: signatures would drop from ${p.signatures} to ${f.signatures}`);
  }
  return { blocked, warnings };
}

/** The current Ottawa wall-clock time as "YYYY-MM-DD HH:MM" (comparable with the stored times). */
function ottawaNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
const planHash = (doc) => sha(`${DOC_ID}:${contentHash(doc)}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download --------------------------------------------------------------------------------------------------------

/**
 * One request with a time limit and bounded retries on network errors, 429 and 5xx. Only www.ourcommons.ca is fetched.
 * POST is used only for the list, with the same form value the public page sends for an unfiltered list (no token).
 */
async function fetchText(url, { method = 'GET', fetchImpl = globalThis.fetch, timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, log = () => {} } = {}) {
  if (!url.startsWith(`${SITE}/petitions/`)) throw new Error(`refusing to fetch ${url}`);
  const init = method === 'POST'
    ? { method: 'POST', headers: { 'user-agent': 'civic-voice-canada data refresh', accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest' }, body: 'reCaptchaAction=SEARCH' }
    : { method: 'GET', headers: { 'user-agent': 'civic-voice-canada data refresh', accept: 'text/html' } };
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: ac.signal, redirect: 'follow' });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
      if (res.url && !String(res.url).startsWith(`${SITE}/petitions/`)) { const e = new Error(`redirected to ${res.url}`); e.retryable = false; throw e; }
      return await res.text();
    } catch (err) {
      const retryable = err.retryable === true || (err.retryable !== false && (err.name === 'TypeError' || err.name === 'AbortError'));
      if (!retryable || attempt >= attempts) throw new Error(`${url}: ${err.message} (attempt ${attempt} of ${attempts}${retryable ? '' : ', not retried'})`);
      log(`retrying ${url} after ${err.message}`);
      await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Reads every page of the open list. Each page must report the same total and the expected number of rows, and every
 * petition number must appear exactly once. With expectTotal, a different total on the first page means the list
 * changed since it was first read.
 */
async function readList({ opts, pause, expectTotal = null }) {
  let requests = 0;
  const first = parseListing(await fetchText(URLS.listing(1), { ...opts, method: 'POST' })); requests += 1;
  const total = first.total;
  if (expectTotal !== null && total !== expectTotal) throw new Error(`petition list changed during the run (${expectTotal} then ${total} results); run again`);
  if (first.eTotal !== null && first.eTotal !== total) throw new Error(`petition list: ${total} results but ${first.eTotal} e-petitions`);
  if (total > MAX_OPEN) throw new Error(`petition list: ${total} results`);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rows = [...first.rows];
  if (first.rows.length !== Math.min(PAGE_SIZE, total)) throw new Error(`petition list page 1: ${first.rows.length} rows`);
  for (let page = 2; page <= pages; page += 1) {
    await pause();
    const p = parseListing(await fetchText(URLS.listing(page), { ...opts, method: 'POST' })); requests += 1;
    if (p.total !== total) throw new Error(`petition list changed while it was read (${total} then ${p.total} results)`);
    const want = page < pages ? PAGE_SIZE : total - PAGE_SIZE * (pages - 1);
    if (p.rows.length !== want) throw new Error(`petition list page ${page}: ${p.rows.length} rows instead of ${want}`);
    rows.push(...p.rows);
  }
  const numbers = new Set(rows.map((r) => r.number));
  if (numbers.size !== total || rows.length !== total) throw new Error(`petition list: ${rows.length} rows, ${numbers.size} distinct numbers, ${total} results`);
  return { total, pages, rows, numbers, requests };
}

/**
 * Reads the whole open list, every petition's page, then the whole list again: the second reading must list exactly the
 * same petition numbers (a petition leaving while another enters keeps the total but changes the set). Any gap or
 * difference stops the run.
 */
async function fetchSources({ fetchImpl = globalThis.fetch, log = () => {}, policy = FETCH_POLICY } = {}) {
  const opts = { fetchImpl, log, timeoutMs: policy.timeoutMs, attempts: policy.attempts, retryDelayMs: policy.retryDelayMs };
  const pause = () => new Promise((r) => setTimeout(r, policy.pauseMs));
  const list = await readList({ opts, pause });
  const { total, pages, rows } = list;
  let requests = list.requests;
  const merged = [];
  for (const row of rows) {
    await pause();
    merged.push(mergePetition(row, parseDetails(await fetchText(URLS.details(row.number), opts), row.number))); requests += 1;
    if (merged.length % 25 === 0) log(`${merged.length} of ${total} petition pages read`);
  }
  await pause();
  const again = await readList({ opts, pause, expectTotal: total });
  requests += again.requests;
  const left = [...list.numbers].filter((n) => !again.numbers.has(n));
  const entered = [...again.numbers].filter((n) => !list.numbers.has(n));
  if (left.length || entered.length) {
    throw new Error(`petition list changed during the run (left: ${left.join(', ') || 'none'}; entered: ${entered.join(', ') || 'none'}); run again`);
  }
  log(`${total} open e-petitions, ${pages} list pages (read twice), ${requests} requests`);
  return { merged, stats: { open: total, list_pages: pages, requests } };
}

module.exports = {
  SITE, COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, PARSER_VERSION, PAGE_SIZE, MIN_OPEN, MAX_OPEN, MAX_BYTES,
  CERTIFICATION_THRESHOLD, URLS, PROVINCES, LICENCE, FETCH_POLICY, VOLATILE_FIELDS,
  decode, parseHocTime, parseListing, parseDetails, mergePetition, buildDocument, validateDocument, regressions, ottawaNow,
  contentHash, planHash, decide, isManaged, fetchText, fetchSources,
};
