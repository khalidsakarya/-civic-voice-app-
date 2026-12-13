/**
 * Canadian global search (Canada v1): one index built from data the app has already loaded or cached in this browser.
 * It never reads Firestore itself. Matching is by whole words and word beginnings (so "petition" does not match
 * "Competition"), with exact bill numbers ("C-5", "c5", "C 5") ranked first.
 *
 * Items carry an `action` descriptor instead of a callback, so App.js decides how to navigate and this module stays
 * testable: { kind: 'mp' | 'senator' | 'bill' | 'org', ref } · { kind: 'view', view } · { kind: 'qp', topic, section }
 * · { kind: 'petition', number } · { kind: 'contracts', query }.
 */

export const CA_SEARCH_CATEGORIES = ['Politicians', 'Bills', 'Departments', 'Question Period', 'Petitions', 'Court Cases'];
export const CA_SEARCH_GROUP_LIMIT = 5;
export const CA_SEARCH_HINTS = ['Carney', 'C-5', 'Health Canada', 'Treasury Board'];
export const CA_SEARCH_MIN_LENGTH = 2;

/** Lower case, accents removed, every run of other characters turned into one space. */
export function normalizeText(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const words = (s) => normalizeText(s).split(' ').filter(Boolean);

/** "C-5", "c5", "C 5", "c-05" -> "C-5"; Senate bills "S-209" likewise. Anything else -> null. */
export function parseBillNumber(q) {
  const m = /^\s*([cs])\s*-?\s*(\d{1,4})\s*$/i.exec(String(q || ''));
  return m ? `${m[1].toUpperCase()}-${Number(m[2])}` : null;
}

function item(base, nameText, otherTexts) {
  const nameWords = words(nameText);
  const otherWords = otherTexts.flatMap(words);
  return { ...base, _name: normalizeText(nameText), _nameWords: nameWords, _allWords: [...nameWords, ...otherWords] };
}

/**
 * @param {object} d
 * @param {Array} [d.mps]        official House of Commons roster (prepareOfficialMps)
 * @param {Array} [d.senators]   official Senate roster (prepareOfficialSenators), only when already loaded
 * @param {Array} [d.bills]      official LEGISinfo bills
 * @param {Array} [d.orgs]       federal organizations (prepareOrganizations(...).orgs)
 * @param {Array} [d.qpItems]    qpSearchItems(doc)
 * @param {Array} [d.petitionItems] petitionSearchItems(doc)
 * @param {Array} [d.courtItems] courtSearchItems(doc)
 * @param {object} [d.primeMinister] { name } shown as a leader entry linking to the Prime Minister page
 */
export function buildCanadianSearchIndex({ mps = [], senators = [], bills = [], orgs = [], qpItems = [], petitionItems = [], courtItems = [], primeMinister = null } = {}) {
  const out = [];
  if (primeMinister && primeMinister.name) {
    out.push(item({ id: 'ca-pm', category: 'Politicians', name: primeMinister.name, type: 'Prime Minister', desc: 'Prime Minister of Canada', action: { kind: 'view', view: 'canada-pm-detail' } },
      primeMinister.name, ['Prime Minister', 'PM']));
  }
  for (const mp of mps || []) {
    if (!mp || !mp.name) continue;
    out.push(item({ id: `mp-${mp.id || mp.name}`, category: 'Politicians', name: mp.name, type: 'Member of Parliament',
      desc: [mp.riding, mp.party].filter(Boolean).join(' · '), action: { kind: 'mp', ref: mp } },
    mp.name, [mp.riding, mp.party, mp.province, 'MP']));
  }
  for (const s of senators || []) {
    if (!s || !s.name) continue;
    out.push(item({ id: `sen-${s.senatorId || s.id || s.name}`, category: 'Politicians', name: s.name, type: 'Senator',
      desc: [s.province, s.affiliationName || s.affiliation].filter(Boolean).join(' · '), action: { kind: 'senator', ref: s } },
    s.name, [s.province, s.affiliationName, s.affiliation, 'Senator']));
  }
  for (const b of bills || []) {
    if (!b) continue;
    const number = parseBillNumber(b.billNumber);
    const title = b.shortTitle || b.title || b.longTitle || '';
    if (!number && !title) continue;
    out.push(item({ id: `bill-${b.id || number}`, category: 'Bills', name: [number, title].filter(Boolean).join(' · '), type: 'Bill',
      desc: b.status || b.latestStage || '', billNumber: number, action: { kind: 'bill', ref: b } },
    [number, title].filter(Boolean).join(' '), [b.title, b.longTitle, b.sponsor && (b.sponsor.name || b.sponsor)].filter((x) => typeof x === 'string')));
  }
  for (const o of orgs || []) {
    if (!o || !o.name) continue;
    out.push(item({ id: `org-${o.orgId}`, category: 'Departments', name: o.name, type: o.formLabel || 'Federal organization',
      desc: o.ministry ? `${o.ministry} portfolio` : (o.formLabel || ''), action: { kind: 'org', ref: o } },
    [o.name, o.abbr].filter(Boolean).join(' '), [o.legalTitle, o.ministry]));
  }
  for (const t of qpItems || []) {
    out.push(item({ id: `qp-${t.id}`, category: 'Question Period', name: t.name, type: 'House of Commons', desc: t.desc,
      action: { kind: 'qp', topic: t.name, section: t.section } }, t.name, []));
  }
  for (const p of petitionItems || []) {
    out.push(item({ id: `pet-${p.id}`, category: 'Petitions', name: p.name, type: 'House of Commons e-petition', desc: p.desc,
      action: { kind: 'petition', number: p.number } }, p.name, [p.desc]));
  }
  for (const c of courtItems || []) {
    out.push(item({ id: `scc-${c.id}`, category: 'Court Cases', name: c.name, type: 'Supreme Court of Canada', desc: c.desc,
      action: { kind: 'view', view: 'supreme-court' } }, c.name, [c.citation]));
  }
  return out;
}

const startsAny = (list, t) => list.some((w) => w.startsWith(t));
const equalsAny = (list, t) => list.some((w) => w === t);

/** Score one item; 0 = no match. Every query word must start a word of the item. */
export function scoreItem(it, qNorm, qWords, billNumber) {
  if (billNumber && it.billNumber === billNumber) return 1000;
  // A bill-number query matches bills by number only ("C-5" must not list C-50 to C-59).
  if (billNumber && it.billNumber) return 0;
  if (!qWords.length) return 0;
  if (!qWords.every((t) => startsAny(it._allWords, t))) return 0;
  if (it._name === qNorm) return 500;
  if (it._name.startsWith(qNorm)) return 400;
  if (qWords.every((t) => equalsAny(it._nameWords, t))) return 300;
  if (qWords.every((t) => startsAny(it._nameWords, t))) return 200;
  if (qWords.every((t) => equalsAny(it._allWords, t))) return 100;
  return 50;
}

/**
 * Search the index. Returns { query, billNumber, total, groups: [{ category, items, total }] } with groups in
 * CA_SEARCH_CATEGORIES order and items best first (ties keep index order). Queries shorter than two characters
 * return no groups.
 */
export function searchCanadian(index, query) {
  const qNorm = normalizeText(query);
  const billNumber = parseBillNumber(query);
  if (qNorm.replace(/ /g, '').length < CA_SEARCH_MIN_LENGTH && !billNumber) return { query: qNorm, billNumber: null, total: 0, groups: [] };
  const qWords = qNorm.split(' ').filter(Boolean);
  const scored = [];
  (index || []).forEach((it, i) => {
    const s = scoreItem(it, qNorm, qWords, billNumber);
    if (s > 0) scored.push({ it, s, i });
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const seen = new Set();
  // Groups follow their best match (an exact department name comes before bills that merely contain it); ties keep
  // CA_SEARCH_CATEGORIES order.
  const groups = CA_SEARCH_CATEGORIES.map((category, order) => {
    const hits = scored.filter((x) => x.it.category === category && !seen.has(x.it.id) && seen.add(x.it.id));
    return { category, items: hits.map((x) => x.it), total: hits.length, best: hits.length ? hits[0].s : 0, order };
  }).filter((g) => g.total > 0)
    .sort((a, b) => b.best - a.best || a.order - b.order)
    .map(({ category, items, total }) => ({ category, items, total }));
  return { query: qNorm, billNumber, total: groups.reduce((n, g) => n + g.total, 0), groups };
}

/** The items shown for each group (first CA_SEARCH_GROUP_LIMIT unless expanded), flattened for keyboard navigation. */
export function visibleResults(result, expanded = {}) {
  const groups = result.groups.map((g) => ({ ...g, shown: expanded[g.category] ? g.items : g.items.slice(0, CA_SEARCH_GROUP_LIMIT) }));
  return { groups, flat: groups.flatMap((g) => g.shown) };
}

/**
 * The state of each searchable dataset, so the overlay can tell "no matching records" from "not loaded yet" and
 * "not available". state: 'ready' | 'loading' | 'not-loaded' | 'unavailable'.
 */
export function datasetStatuses({ mpsStatus, mpsCount, senatorsStatus, senatorsCount, billsCount, orgsStatus, qpStatus, petitionsStatus, courtStatus }) {
  const roster = (status, count, label, page) => {
    if (count > 0) return { key: label, label, state: 'ready' };
    if (status === 'loading' || status === 'idle') return { key: label, label, state: status === 'loading' ? 'loading' : 'not-loaded', note: page };
    if (status === 'pending') return { key: label, label, state: 'unavailable', note: 'not published yet' };
    return { key: label, label, state: 'unavailable', note: 'not available right now' };
  };
  // Single managed documents: 'ready' (state or this browser's cache), 'unavailable' (read, but not published), else not loaded.
  const doc = (status, label, page) => (status === 'ready' ? { key: label, label, state: 'ready' }
    : status === 'loading' ? { key: label, label, state: 'loading' }
      : status === 'unavailable' ? { key: label, label, state: 'unavailable', note: 'not published yet' }
        : { key: label, label, state: 'not-loaded', note: page });
  return [
    roster(mpsStatus, mpsCount, 'MPs', 'open Parliament to load'),
    roster(senatorsStatus, senatorsCount, 'Senators', 'open the Senate page to load'),
    billsCount > 0 ? { key: 'Bills', label: 'Bills', state: 'ready' } : { key: 'Bills', label: 'Bills', state: 'unavailable', note: 'not available right now' },
    orgsStatus === 'ready' ? { key: 'Departments', label: 'Departments', state: 'ready' }
      : orgsStatus === 'loading' ? { key: 'Departments', label: 'Departments', state: 'loading' }
        : orgsStatus === 'unavailable' ? { key: 'Departments', label: 'Departments', state: 'unavailable', note: 'not available right now' }
          : { key: 'Departments', label: 'Departments', state: 'not-loaded', note: 'open Government Ministries to load' },
    doc(qpStatus, 'Question Period', 'open Question Period to load'),
    doc(petitionsStatus, 'Petitions', 'open Petitions to load'),
    doc(courtStatus, 'Supreme Court', 'open the Supreme Court page to load'),
  ];
}
