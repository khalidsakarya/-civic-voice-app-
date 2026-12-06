/**
 * Prime Minister profile sources (Canada). Pure parsing, validation and document builders, plus thin fetchers.
 * Used by engine/canada-pm-profile-update.cjs. Importing this file never fetches or writes anything.
 *
 * Three documents of `leader_profile_data` (read by the app's existing per-leader query, member_name == 'Mark Carney'):
 *   ca-carney-senior-advisors    section senior_advisors     GEDS open data, Prime Minister's Office (PMO-CPM) entries
 *   ca-carney-ethics-disclosures section ethics_disclosures  Conflict of Interest and Ethics Commissioner public registry
 *   ca-carney-recent-activity    section recent_activity     pm.gc.ca news (Drupal JSON:API)
 *
 * Every value is copied from the official source as published. Nothing is summarised, inferred or generated.
 */

'use strict';

const crypto = require('crypto');

const COLLECTION = 'leader_profile_data';
const MEMBER_NAME = 'Mark Carney';
const SLUG = 'mark-carney';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 CivicVoiceCanada/1.0';

const DOC_IDS = { advisors: 'ca-carney-senior-advisors', ethics: 'ca-carney-ethics-disclosures', activity: 'ca-carney-recent-activity' };

const GEDS = {
  zipUrl: 'https://api.geds-sage.gc.ca/GEDS20/dist/opendata/gedsOpenData.zip',
  datasetUrl: 'https://open.canada.ca/data/en/dataset/8ec4a9df-b76b-4a67-8f93-cdbc2e040098',
  department: 'PMO-CPM',
  licence: 'Open Government Licence - Canada',
};
const CIEC = {
  base: 'https://www.ethicscanada.ca',
  registryUrl: 'https://www.ethicscanada.ca/en/public-registry',
  searchUrl: 'https://www.ethicscanada.ca/en/public-registry?q=Mark%20Carney',
  cardsUrl: (page) => `https://www.ethicscanada.ca/en/public-registry/Cards?q=Mark%20Carney&p=${page}`,
  maxPages: 25,
};
const PM_NEWS = {
  base: 'https://www.pm.gc.ca',
  apiUrl: 'https://www.pm.gc.ca/en/jsonapi/node/article?sort=-created&page%5Blimit%5D=30',
  newsUrl: 'https://www.pm.gc.ca/en/news',
  keep: 15,
  maxAgeDays: 45,
};

// ── text helpers ──────────────────────────────────────────────────────────────────────────────────────────────────
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', thinsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', ocirc: 'ô' };
function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => (Object.prototype.hasOwnProperty.call(NAMED, n.toLowerCase()) ? NAMED[n.toLowerCase()] : m));
}
const clean = (s) => decodeEntities(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
function cutAtWord(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[\s,;:.]+$/, '')}…`;
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "November 9, 2026" → "2026-11-09" (null if not a valid date). */
function isoFromLongDate(s) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})$/.exec(String(s).trim());
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1].toLowerCase());
  const d = Number(m[2]);
  if (mi < 0 || d < 1 || d > 31) return null;
  const iso = `${m[3]}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Canonical JSON (sorted keys; Firestore Timestamps as ISO strings) for fingerprints and plan hashes. */
function canonical(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v.toDate === 'function') return JSON.stringify(v.toDate().toISOString());
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
/** Fingerprint of a stored document (null when missing). */
const fingerprintStored = (data) => (data ? sha256(canonical(data)) : null);
/** Fingerprint of the published content only (ignores retrieval time and provenance), to skip unchanged refreshes. */
const VOLATILE = ['retrieved_at', 'last_updated', 'data_refresh', 'source_file_last_modified'];
const contentFingerprint = (data) => sha256(canonical(Object.fromEntries(Object.entries(data || {}).filter(([k]) => !VOLATILE.includes(k)))));

const base = (section) => ({ member_name: MEMBER_NAME, politician_slug: SLUG, jurisdiction: 'CA', section, data_status: 'ok' });

// ── 1. GEDS: senior staff of the Prime Minister's Office ─────────────────────────────────────────────────────────────
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i += 1; } else q = !q;
    } else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Rows of the GEDS CSV whose Department Acronym is PMO-CPM. Only those lines are parsed (the file is ~250 MB). */
function parseGedsPmoRows(csvText) {
  const lines = String(csvText).split(/\r?\n/);
  const headers = splitCsvLine(lines[0] || '');
  const need = ['Surname', 'GivenName', 'Title (EN)', 'Department Acronym', 'Organization Acronym', 'Organization Name (EN)'];
  const missing = need.filter((h) => !headers.includes(h));
  if (missing.length) throw new Error(`GEDS CSV is missing column(s): ${missing.join(', ')}`);
  const idx = Object.fromEntries(need.map((h) => [h, headers.indexOf(h)]));
  const marker = `"${GEDS.department}"`;
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (!lines[i].includes(marker)) continue;
    const c = splitCsvLine(lines[i]);
    if (c[idx['Department Acronym']] !== GEDS.department) continue;
    rows.push({ givenName: c[idx.GivenName], surname: c[idx.Surname], title: c[idx['Title (EN)']], unitCode: c[idx['Organization Acronym']], unit: c[idx['Organization Name (EN)']] });
  }
  return rows;
}

/** Selection rule, recorded with the document so the list is reproducible. */
const SENIOR_RULE = 'GEDS Prime Minister\'s Office (PMO-CPM) entries whose English title is Chief of Staff, Deputy Chief of Staff, Principal Secretary, Chief ..., Principal Advisor, Senior Advisor, Senior Special Advisor, Strategic Advisor, Parliamentary Secretary to the Prime Minister or Director ..., or any entry of the "Senior Advisors" unit; excluding the Ministers\' Regional Offices and human-resources roles.';
const SENIOR_TITLE = /^(Chief of Staff|Deputy Chief of Staff|Principal Secretary|Chief\b|Principal Advisor|Senior Advisor|Senior Special Advisor|Strategic Advisor|Parliamentary Secretary to the Prime Minister|Director\b)/;
const RANK = [/^Chief of Staff$/, /^Principal Secretary/, /^Deputy Chief of Staff/, /^Chief\b/, /^Principal Advisor/, /^Senior Advisor/, /^Senior Special Advisor/, /^Strategic Advisor/, /^Parliamentary Secretary/, /^Director of Communications/, /^Director of Policy/, /^Director\b/];
const rankOf = (title) => { const i = RANK.findIndex((r) => r.test(title)); return i < 0 ? RANK.length : i; };

function selectSeniorStaff(rows) {
  return rows
    .filter((r) => r.unitCode !== 'PMO-CPM') // the Prime Minister's own entry
    .filter((r) => r.unitCode !== 'MRO-BRM' && !/human resources/i.test(r.title))
    .filter((r) => SENIOR_TITLE.test(r.title) || r.unitCode === 'SA-CP')
    .map((r) => ({ name: `${r.givenName} ${r.surname}`.replace(/\s+/g, ' ').trim(), title: r.title, unit: r.unit }))
    .sort((a, b) => rankOf(a.title) - rankOf(b.title) || a.title.localeCompare(b.title) || a.name.localeCompare(b.name));
}

function buildAdvisorsDoc({ staff, retrievedAt, lastModified }) {
  return {
    ...base('senior_advisors'),
    advisors: staff,
    source_dataset: 'geds',
    source_name: 'Government Electronic Directory Services (GEDS) open data: Prime Minister\'s Office',
    source_url: GEDS.datasetUrl,
    source_file_url: GEDS.zipUrl,
    source_file_last_modified: lastModified || null,
    licence: GEDS.licence,
    selection_rule: SENIOR_RULE,
    retrieved_at: retrievedAt,
  };
}

function validateAdvisorsDoc(d) {
  const e = [];
  const a = Array.isArray(d.advisors) ? d.advisors : [];
  if (a.length < 3 || a.length > 80) e.push(`${a.length} senior staff selected (expected 3-80)`);
  if (!a.some((x) => x.title === 'Chief of Staff')) e.push('no Chief of Staff in the GEDS PMO entries');
  a.forEach((x, i) => {
    if (!x.name || !x.title || !x.unit) e.push(`entry ${i}: name, title and unit are required`);
    if (/�/.test(`${x.name}${x.title}${x.unit}`)) e.push(`entry ${i}: undecodable characters`);
  });
  if (new Set(a.map((x) => `${x.name}|${x.title}`)).size !== a.length) e.push('duplicate entries');
  return e;
}

// ── 2. Ethics Commissioner public registry ─────────────────────────────────────────────────────────────────────────
/** One page of registry cards → { total, pages, declarations: [...] } (person-profile cards are skipped). */
function parseCiecCards(html) {
  const t = String(html);
  const total = Number((/(\d[\d,]*)\s+Result\(s\)/.exec(t) || [])[1]?.replace(/,/g, '') ?? NaN);
  const pages = Number((/page\s+\d+\s+of\s+(\d+)/.exec(t) || [])[1] ?? NaN);
  const declarations = [];
  for (const chunk of t.split('<div class="col-12 mb-3">').slice(1)) {
    const link = /href="\/en\/public-registry\/Details\?declarationId=([A-Za-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/.exec(chunk);
    if (!link) continue; // a person card, not a declaration
    const person = /card-body-title">\s*<a href="\/en\/client\?clientId=([A-Za-z0-9-]+)"><strong>([\s\S]*?)<\/strong>/.exec(chunk);
    const fields = [];
    const dl = /<dl[^>]*>([\s\S]*?)<\/dl>/.exec(chunk);
    if (dl) {
      for (const m of dl[1].matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
        const raw = clean(m[2]);
        // The listing shows long texts as a preview ending in "Show more"; keep the preview and flag it as an excerpt.
        const excerpt = /\s*Show more$/.test(raw);
        fields.push(excerpt ? { label: clean(m[1]), value: raw.replace(/\s*Show more$/, ''), excerpt: true } : { label: clean(m[1]), value: raw });
      }
    }
    const act = /font-style:italic;">\s*<div>([\s\S]*?)<\/div>/.exec(chunk);
    const dated = /(Disclosed|Modified|Published|Posted) on\s+([A-Za-z]+ \d{1,2}, \d{4})/.exec(chunk);
    declarations.push({
      id: link[1].toUpperCase(),
      type: clean(link[2]),
      person: person ? clean(person[2]) : null,
      client_id: person ? person[1].toUpperCase() : null,
      law: act ? clean(act[1]) : null,
      fields,
      date_label: dated ? dated[1] : null,
      date: dated ? isoFromLongDate(dated[2]) : null,
      url: `${CIEC.base}/en/public-registry/Details?declarationId=${link[1]}`,
    });
  }
  return { total, pages, declarations };
}

/** Keeps the declarations of Mark Carney (one registry client id); newest first. */
function selectCarneyDeclarations(all) {
  const own = all.filter((d) => d.person === MEMBER_NAME);
  const ids = [...new Set(own.map((d) => d.client_id))];
  const seen = new Set();
  const out = own.filter((d) => (seen.has(d.id) ? false : seen.add(d.id)));
  out.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.id.localeCompare(b.id));
  return { declarations: out, clientIds: ids };
}

function buildEthicsDoc({ declarations, clientId, retrievedAt }) {
  return {
    ...base('ethics_disclosures'),
    declarations: declarations.map(({ id, type, law, fields, date_label: dateLabel, date, url }) => ({ id, type, law, fields, date_label: dateLabel, date, url })),
    registry_client_id: clientId,
    source_name: 'Office of the Conflict of Interest and Ethics Commissioner: Public Registry',
    source_url: CIEC.searchUrl,
    retrieved_at: retrievedAt,
  };
}

function validateEthicsDoc(d, { clientIds = [], expectedTotal = null, today } = {}) {
  const e = [];
  const list = Array.isArray(d.declarations) ? d.declarations : [];
  if (clientIds.length !== 1) e.push(`declarations belong to ${clientIds.length} registry client ids (expected exactly 1)`);
  if (list.length < 1) e.push('no declarations parsed');
  if (expectedTotal != null && Number.isFinite(expectedTotal) && list.length > expectedTotal) e.push(`${list.length} declarations parsed but the registry reports ${expectedTotal} results`);
  list.forEach((x, i) => {
    if (!/^[A-Z0-9-]{8,}$/.test(x.id)) e.push(`declaration ${i}: bad id`);
    if (!x.type) e.push(`declaration ${i}: no type`);
    if (!isIsoDate(x.date)) e.push(`declaration ${i} (${x.id}): no valid date`);
    else if (today && x.date > today) e.push(`declaration ${x.id}: date ${x.date} is in the future`);
    if (!x.url.startsWith(`${CIEC.base}/en/public-registry/Details?declarationId=`)) e.push(`declaration ${i}: unexpected link`);
  });
  return e;
}

// ── 3. pm.gc.ca news ───────────────────────────────────────────────────────────────────────────────────────────────
function newsCategory(alias) {
  if (/\/news-releases\//.test(alias)) return 'news_release';
  if (/\/statements\//.test(alias)) return 'statement';
  if (/\/readouts\//.test(alias)) return 'readout';
  if (/\/speeches\//.test(alias)) return 'speech';
  if (/\/media-advisories\//.test(alias)) return 'media_advisory';
  if (/\/backgrounders\//.test(alias)) return 'backgrounder';
  return 'news';
}

/** JSON:API response → newest-first items (English pages only). */
function parsePmNews(json) {
  const items = [];
  for (const node of (json && json.data) || []) {
    const a = node.attributes || {};
    const alias = (a.path && a.path.alias) || '';
    const date = String(a.field_date_released || a.created || '').slice(0, 10);
    const title = clean(a.title);
    if (!title || !alias || (a.langcode && a.langcode !== 'en')) continue;
    items.push({
      id: String(node.id),
      title,
      date,
      category: newsCategory(alias),
      // The published body rather than the hand-entered summary field, which can be clipped.
      description: cutAtWord(clean((a.body && (a.body.processed || a.body.value || a.body.summary)) || ''), 320),
      source_url: `${PM_NEWS.base}${alias.startsWith('/en/') ? alias : `/en${alias}`}`,
    });
  }
  items.sort((x, y) => y.date.localeCompare(x.date) || x.id.localeCompare(y.id));
  return items;
}

function buildActivityDoc({ items, retrievedAt }) {
  return {
    ...base('recent_activity'),
    items: items.slice(0, PM_NEWS.keep),
    source_name: 'Office of the Prime Minister: pm.gc.ca news',
    source_url: PM_NEWS.newsUrl,
    retrieved_at: retrievedAt,
  };
}

function validateActivityDoc(d, { today } = {}) {
  const e = [];
  const items = Array.isArray(d.items) ? d.items : [];
  if (items.length < 5) e.push(`${items.length} news items (at least 5 expected)`);
  items.forEach((x, i) => {
    if (!x.title) e.push(`item ${i}: no title`);
    if (!isIsoDate(x.date)) e.push(`item ${i}: bad date ${JSON.stringify(x.date)}`);
    else if (today && x.date > today) e.push(`item ${i}: date ${x.date} is in the future`);
    if (!/^https:\/\/www\.pm\.gc\.ca\/en\//.test(x.source_url)) e.push(`item ${i}: link is not on www.pm.gc.ca/en`);
    if (/&[a-z]+;|&#\d+;|<[a-z]/i.test(`${x.title} ${x.description}`)) e.push(`item ${i}: undecoded HTML`);
  });
  if (items[0] && today && isIsoDate(items[0].date)) {
    const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${items[0].date}T00:00:00Z`)) / 86400000;
    if (age > PM_NEWS.maxAgeDays) e.push(`stale source: newest item is ${age} days old (at most ${PM_NEWS.maxAgeDays})`);
  }
  return e;
}

// ── fetchers (network) ─────────────────────────────────────────────────────────────────────────────────────────────
async function httpGet(url, { accept = '*/*', timeoutMs = 60000, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: accept }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
}

async function fetchAdvisors({ retrievedAt, fetchImpl } = {}) {
  const res = await httpGet(GEDS.zipUrl, { timeoutMs: 180000, fetchImpl });
  const buf = Buffer.from(await res.arrayBuffer());
  const zip = require('xlsx').CFB.read(buf, { type: 'buffer' });
  const entry = zip.FileIndex.find((f) => /\.csv$/i.test(f.name));
  if (!entry || !entry.content) throw new Error('the GEDS archive has no CSV file');
  const rows = parseGedsPmoRows(Buffer.from(entry.content).toString('latin1')); // the GEDS CSV is Windows-1252/Latin-1
  return buildAdvisorsDoc({ staff: selectSeniorStaff(rows), retrievedAt, lastModified: res.headers.get('last-modified') });
}

async function fetchEthics({ retrievedAt, fetchImpl } = {}) {
  const all = [];
  let total = null;
  let pages = 1;
  for (let p = 1; p <= Math.min(pages, CIEC.maxPages); p += 1) {
    const page = parseCiecCards(await (await httpGet(CIEC.cardsUrl(p), { accept: 'text/html', fetchImpl })).text());
    if (p === 1) { total = page.total; pages = Number.isFinite(page.pages) ? page.pages : 1; }
    all.push(...page.declarations);
  }
  if (pages > CIEC.maxPages) throw new Error(`the registry reports ${pages} pages (more than ${CIEC.maxPages}); not truncating silently`);
  const { declarations, clientIds } = selectCarneyDeclarations(all);
  return { doc: buildEthicsDoc({ declarations, clientId: clientIds[0] || null, retrievedAt }), clientIds, total };
}

async function fetchActivity({ retrievedAt, fetchImpl } = {}) {
  const json = await (await httpGet(PM_NEWS.apiUrl, { accept: 'application/vnd.api+json', fetchImpl })).json();
  return buildActivityDoc({ items: parsePmNews(json), retrievedAt });
}

module.exports = {
  COLLECTION, MEMBER_NAME, DOC_IDS, GEDS, CIEC, PM_NEWS, SENIOR_RULE,
  decodeEntities, clean, isoFromLongDate, canonical, sha256, fingerprintStored, contentFingerprint,
  parseGedsPmoRows, selectSeniorStaff, buildAdvisorsDoc, validateAdvisorsDoc,
  parseCiecCards, selectCarneyDeclarations, buildEthicsDoc, validateEthicsDoc,
  parsePmNews, buildActivityDoc, validateActivityDoc,
  fetchAdvisors, fetchEthics, fetchActivity,
};
