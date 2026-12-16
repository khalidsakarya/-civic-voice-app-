/**
 * Provincial / territorial bills from each legislature's official bill index, stored one document per bill in
 * subnational_bills/{CA-XX}/bills/{bill-<n>} (the collection and ids the app already reads). Updater:
 * engine/ca-provincial-bills-update.cjs.
 *
 * Nova Scotia (SRC-NS-001): the Legislature's bill status table for the current session, one request per run
 * (robots.txt asks for 10 seconds between requests; individual bill pages are not fetched). Reproduced for
 * non-commercial use under https://nslegislature.ca/legal/copyright; commercial use needs the Speaker's approval.
 * That is Civic Voice's operating decision recorded in the data source register, not permission from the Legislature.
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
    parse: parseNsIndex,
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

/**
 * Turns parsed rows into bill records keyed by document id. Rows that fail a check are listed in `rejected`
 * (any rejected row stops the update).
 */
function normalize(jId, parsed) {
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
const managedView = (doc) => Object.fromEntries(MANAGED_FIELDS.map((k) => [k, doc && doc[k] !== undefined ? doc[k] : null]));
const sameManaged = (a, b) => JSON.stringify(managedView(a)) === JSON.stringify(managedView(b));

/**
 * Checks a fresh set of bills against what is stored. Errors stop the update; nothing is written.
 * @param {Record<string, object>} fresh
 * @param {Record<string, object>} stored bill documents by id (without the _source document)
 */
function validate(jId, fresh, stored, { today }) {
  const src = SOURCES[jId];
  const errors = [];
  const warnings = [];
  const ids = Object.keys(fresh);
  if (ids.length < src.min_bills || ids.length > src.max_bills) errors.push(`${ids.length} bills in the download (expected ${src.min_bills}–${src.max_bills})`);
  for (const id of ids) {
    const b = fresh[id];
    if (b.last_action_date > today) errors.push(`${id}: last activity ${b.last_action_date} is in the future`);
    if (b.last_action_date < '2000-01-01') errors.push(`${id}: last activity ${b.last_action_date} is implausible`);
  }
  for (const [id, s] of Object.entries(stored)) {
    if (!fresh[id]) { errors.push(`${id} is stored but no longer listed by the source`); continue; }
    if (s.status === 'royal_assent' && fresh[id].status !== 'royal_assent') errors.push(`${id} had Royal Assent but the source now shows ${fresh[id].status}`);
    if (s.last_action_date && fresh[id].last_action_date < s.last_action_date) warnings.push(`${id}: last activity moved back from ${s.last_action_date} to ${fresh[id].last_action_date}`);
  }
  return { errors, warnings };
}

/**
 * Changes needed to bring the stored bills in line with the source: create new bills, update bills whose managed
 * fields differ. Never deletes. Returns ops sorted by id.
 */
function diff(fresh, stored) {
  const ops = [];
  for (const id of Object.keys(fresh).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))) {
    const s = stored[id];
    if (!s) ops.push({ id, action: 'create', fields: fresh[id] });
    else if (!sameManaged(s, fresh[id])) {
      const changed = MANAGED_FIELDS.filter((k) => JSON.stringify(s[k] === undefined ? null : s[k]) !== JSON.stringify(fresh[id][k]));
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
const contentHash = (bills) => sha(JSON.stringify(canonical(Object.keys(bills).sort().map((id) => [id, managedView(bills[id])]))));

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
    content_sha256: contentHash(bills),
    checked_at: checkedAt,
  };
}

/** Approval hash of a plan: the jurisdiction, every op and the bill content it leads to. */
const planHash = (plan) => sha(JSON.stringify(canonical({ jurisdiction: plan.jurisdiction, retrieved_at: plan.retrieved_at, content_sha256: plan.content_sha256, ops: plan.ops })));

module.exports = {
  COLLECTION, SOURCE_DOC_ID, KIND, NS_STATUS, SOURCES, MANAGED_FIELDS,
  parseLongDate, parseNsIndex, normalize, validate, diff, docHash, contentHash, sourceDoc, planHash, managedView,
};
