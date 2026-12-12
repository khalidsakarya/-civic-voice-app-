/**
 * House of Commons of Canada: Question Period and Members' statements of the most recent sittings, from the official
 * Debates (Hansard) XML. Deterministic, no AI.
 *
 * Sources (www.ourcommons.ca only):
 *   - /documentviewer/en/house/latest/hansard: the latest sitting (its XML link gives Parliament, session and number).
 *   - /Content/House/{PS}/Debates/{NNN}/HAN{NNN}-E.XML: the Debates of one sitting (Open Data "Debates (Hansards)").
 *   - /members/en/search/xml?parliament={P}: every Member of the Parliament, including those who left (PersonId).
 *
 * What is kept (metadata and links only, while the reuse terms are under review): for each topic of "Oral Questions"
 * and "Statements by Members", its heading, the Hansard time marker, and for each intervention its official id, the
 * intervention type exactly as the House labels it (Question, Answer, Debate, ...), the speaker (House PersonId), the
 * party and riding or role shown in the Debates on that day, and whether it was spoken in French (the English Debates
 * mark it "[Translation]"). Debate text is never stored. Questions and answers are not paired: the House labels some
 * interventions and not others, so the speakers of a topic are kept in the order of the Debates.
 *
 * Speakers: the Debates identify speakers by an internal id that is not the House PersonId, so each speaker is matched
 * to the Members list by official name (and riding when needed). A speaker that cannot be matched to exactly one
 * Member stops the run. The chair (Speaker, Deputy and Assistant Deputy Speakers) and interjections are left out.
 */
'use strict';

const crypto = require('crypto');

const SITE = 'https://www.ourcommons.ca';
const COLLECTION = 'member_recent_activity';
const DOC_ID = 'ca-hoc-question-period';
const KIND = 'hoc_question_period';
const JURISDICTION = 'CA-HOC';
const OFFICIAL_SOURCE = 'ourcommons-hansard';
const PARSER_VERSION = 1;
const SITTINGS = 50; // most recent sittings kept
const RECHECK = 5; // most recent stored sittings downloaded again on every run (corrections)
const MAX_BYTES = 900000;
const MAX_SITTINGS_WITHOUT_QP = 8; // e.g. short or special sittings; more means the structure changed
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const FETCH_POLICY = Object.freeze({ timeoutMs: 60000, attempts: 3, retryDelayMs: 4000, pauseMs: 400 });

const ps = (parliament, session) => `${parliament}${session}`;
const pad3 = (n) => String(n).padStart(3, '0');
const URLS = Object.freeze({
  latest: `${SITE}/documentviewer/en/house/latest/hansard`,
  members: (parliament) => `${SITE}/members/en/search/xml?parliament=${parliament}&caucusId=all&province=all&gender=all`,
  sittingXml: (p, s, n) => `${SITE}/Content/House/${ps(p, s)}/Debates/${pad3(n)}/HAN${pad3(n)}-E.XML`,
  sittingPage: (p, s, n) => `${SITE}/documentviewer/en/${p}-${s}/house/sitting-${n}/hansard`,
  passage: (p, s, n, id) => `${SITE}/documentviewer/en/${p}-${s}/house/sitting-${n}/hansard#Int-${id}`,
  memberPage: (personId) => `${SITE}/members/en/${personId}`,
  openData: `${SITE}/en/open-data`,
  notices: `${SITE}/en/important-notices`,
});

const SECTIONS = Object.freeze({ 'oral questions': 'qp', 'statements by members': 'sm' });
const PARTIES = Object.freeze({ CPC: 'Conservative', 'Lib.': 'Liberal', BQ: 'Bloc Québécois', NDP: 'NDP', GP: 'Green Party', 'Ind.': 'Independent' });
const CHAIR = /^(?:The (?:Speaker|Deputy Speaker|Assistant Deputy Speaker|Acting Speaker|Chair|Chairman|Chairperson)\b|Some hon\. members?\b|An hon\. member\b)/i;
const HONORIFIC = /^(?:(?:Right Hon\.|Hon\.|Mr\.|Mrs\.|Ms\.|Miss|Dr\.)\s+)+/;

const LICENCE = Object.freeze({
  publisher: 'House of Commons of Canada',
  terms_url: URLS.notices,
  stored: 'Sitting numbers and dates, topic headings, Hansard time markers, intervention ids and types, speakers (House PersonId) with the party and riding or role shown in the Debates, and whether the intervention was spoken in French.',
  not_stored: 'Debate text, quotations, summaries, video.',
  note: 'The Speaker\'s permission allows accurate reproduction of the proceedings, not presented as official, and not for commercial purposes or financial gain; other uses need the written authorization of the Office of the Speaker. Civic Voice stores metadata and links only while the reuse terms are reviewed.',
});

// ---- text helpers ----------------------------------------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
function decode(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n] !== undefined ? ENTITIES[n] : m));
}
const plain = (xml) => decode(String(xml || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Name comparison key: accents and case kept apart from punctuation differences (apostrophes, dashes, spaces). */
const nameKey = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[’‘`´]/g, "'").replace(/[‐-―−]/g, '-').replace(/\s+/g, ' ').trim();
const MARKUP = /<\/?[a-z!?]/i;

// ---- latest sitting and Members --------------------------------------------------------------------------------------

/** The latest sitting from the "latest Debates" page: its XML link and its own document-viewer link must agree. */
function parseLatest(html) {
  const s = String(html || '');
  const xml = s.match(/\/Content\/House\/(\d{2,3})(\d)\/Debates\/(\d{3})\/HAN(\d{3})-E\.XML/);
  if (!xml) throw new Error('latest Debates page: the XML link was not found');
  const out = { parliament: Number(xml[1]), session: Number(xml[2]), sitting: Number(xml[3]) };
  // The page also links to neighbouring sittings; a link to the sitting of the XML export must be among them.
  const pages = [...s.matchAll(/\/documentviewer\/en\/(\d{2,3})-(\d)\/house\/sitting-(\d+)\/hansard/g)].map((m) => m.slice(1).map(Number));
  const same = pages.some(([p, se, n]) => p === out.parliament && se === out.session && n === out.sitting);
  const later = pages.some(([p, se, n]) => p === out.parliament && se === out.session && n > out.sitting);
  if (xml[3] !== xml[4] || !same || later) throw new Error(`latest Debates page: inconsistent links (${xml[0]}; sittings linked: ${[...new Set(pages.map((x) => x[2]))].join(', ') || 'none'})`);
  return out;
}

/** Every Member of a Parliament (the House "search" XML), including those who left (ToDateTime set). */
function parseMembers(xml, { minMembers = 300 } = {}) {
  const s = String(xml || '');
  if (!/<ArrayOfMemberOfParliament[\s>]/.test(s)) throw new Error('Members list: not a House of Commons Members XML');
  const field = (block, tag) => {
    const m = block.match(new RegExp(`<${tag}(?: [^>]*)?(?:/>|>([^<]*)</${tag}>)`));
    return m && m[1] !== undefined ? decode(m[1]).trim() : null;
  };
  const rows = [...s.matchAll(/<MemberOfParliament>([\s\S]*?)<\/MemberOfParliament>/g)].map((m) => {
    const b = m[1];
    const r = {
      personId: field(b, 'PersonId'), first: field(b, 'PersonOfficialFirstName'), last: field(b, 'PersonOfficialLastName'),
      riding: field(b, 'ConstituencyName'), province: field(b, 'ConstituencyProvinceTerritoryName'), caucus: field(b, 'CaucusShortName'),
      from: (field(b, 'FromDateTime') || '').slice(0, 10) || null, to: (field(b, 'ToDateTime') || '').slice(0, 10) || null,
    };
    if (!/^\d+$/.test(r.personId || '') || !r.first || !r.last || !r.riding) throw new Error(`Members list: incomplete entry ${JSON.stringify(r)}`);
    return r;
  });
  if (rows.length < minMembers) throw new Error(`Members list: only ${rows.length} Members`);
  if (new Set(rows.map((r) => r.personId)).size !== rows.length) throw new Error('Members list: a PersonId appears twice');
  return rows;
}

// ---- one sitting ------------------------------------------------------------------------------------------------------

/** "Hon. Pierre Poilievre (Leader of the Opposition, CPC)" -> { name, detail, party }; no parentheses -> detail/party null. */
function parseSpeakerLabel(raw) {
  const label = plain(raw).replace(/:\s*$/, '').trim();
  // Details follow the first " (": roles can contain parentheses ("Secretary of State (Seniors), Lib.") and the closing
  // parenthesis is occasionally missing in the Debates ("... (Leader of the Opposition, CPC").
  const open = label.indexOf(' (');
  const name = (open >= 0 ? label.slice(0, open) : label).replace(HONORIFIC, '').trim();
  let detail = null;
  let party = null;
  if (open >= 0) {
    let inner = label.slice(open + 2).trim();
    if (inner.endsWith(')') && (inner.match(/\(/g) || []).length < (inner.match(/\)/g) || []).length) inner = inner.slice(0, -1).trim();
    const cut = inner.lastIndexOf(', ');
    const tail = cut >= 0 ? inner.slice(cut + 2).trim() : inner;
    if (PARTIES[tail]) { party = tail; detail = cut >= 0 ? inner.slice(0, cut).trim() : null; } else detail = inner;
  }
  return { label, name, detail, party };
}

const META = (xml, name) => { const m = String(xml).match(new RegExp(`<ExtractedItem Name="${name}">([\\s\\S]*?)</ExtractedItem>`)); return m ? plain(m[1]) : null; };

/**
 * One sitting's Debates XML -> sitting facts and the topics of Question Period and Members' statements.
 * Walks the document in order, tracking the section, the topic, the last time marker and the floor language.
 */
function parseSitting(xml, { parliament, session, sitting }) {
  const s = String(xml || '');
  if (!/<Hansard[\s>]/.test(s) || !/<HansardBody[\s>]/.test(s)) throw new Error(`sitting ${sitting}: not a Debates (Hansard) XML`);
  const num = (META(s, 'Number') || '').match(/^No\. (\d+)$/);
  const parl = (META(s, 'Parliament') || '').match(/^(\d+)(?:st|nd|rd|th) PARLIAMENT$/i);
  const sess = (META(s, 'Session') || '').match(/^(\d+)(?:st|nd|rd|th) SESSION$/i);
  if (!num || Number(num[1]) !== sitting) throw new Error(`sitting ${sitting}: the Debates say ${META(s, 'Number')}`);
  if (!parl || Number(parl[1]) !== parliament || !sess || Number(sess[1]) !== session) throw new Error(`sitting ${sitting}: not ${parliament}-${session} (${META(s, 'Parliament')}, ${META(s, 'Session')})`);
  const y = META(s, 'MetaDateNumYear'); const mo = META(s, 'MetaDateNumMonth'); const d = META(s, 'MetaDateNumDay');
  const date = /^\d{4}$/.test(y || '') && /^\d{2}$/.test(mo || '') && /^\d{2}$/.test(d || '') ? `${y}-${mo}-${d}` : null;
  if (!date || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error(`sitting ${sitting}: no valid date`);

  const body = s.slice(s.indexOf('<HansardBody'));
  const token = /<OrderOfBusinessTitle>([\s\S]*?)<\/OrderOfBusinessTitle>|<SubjectOfBusinessTitle>([\s\S]*?)<\/SubjectOfBusinessTitle>|<(SubjectOfBusiness)[\s>]|<Timestamp Hr="(\d{1,2})" Mn="(\d{1,2})"|<FloorLanguage language="([A-Z]{2})"|<Intervention\b([^>]*)>([\s\S]*?)<\/Intervention>/g;
  let section = null;
  let seenSections = new Set();
  let block = null;
  let time = null;
  let lang = null; // floor language: null until the first marker
  const blocks = [];
  const startBlock = () => { block = { section, topic: null, time, interventions: [] }; blocks.push(block); };
  for (const t of body.matchAll(token)) {
    if (t[1] !== undefined) {
      const title = plain(t[1]).toLowerCase();
      section = SECTIONS[title] || null;
      if (section) seenSections.add(section);
      block = null;
    } else if (t[3]) {
      if (section) startBlock();
    } else if (t[2] !== undefined) {
      if (section) { if (!block) startBlock(); block.topic = plain(t[2]); }
    } else if (t[4] !== undefined) {
      time = `${t[4].padStart(2, '0')}:${t[5].padStart(2, '0')}`;
    } else if (t[6]) {
      lang = t[6] === 'FR' ? 'fr' : t[6] === 'EN' ? 'en' : lang;
    } else if (t[7] !== undefined) {
      const attrs = t[7];
      const inner = t[8];
      // Floor language: the language in force when the intervention starts, and any change inside it.
      const inside = [...inner.matchAll(/<FloorLanguage language="([A-Z]{2})"/g)].map((m) => (m[1] === 'FR' ? 'fr' : 'en'));
      const firstMarker = inner.search(/<FloorLanguage /);
      const textBefore = firstMarker < 0 || /<ParaText[\s>]/.test(inner.slice(0, firstMarker));
      const langs = new Set(inside);
      if (textBefore && lang) langs.add(lang);
      const ivLang = langs.size === 1 ? [...langs][0] : langs.size > 1 ? 'mixed' : null;
      if (inside.length) lang = inside[inside.length - 1];
      const startTime = time;
      const marks = [...inner.matchAll(/<Timestamp Hr="(\d{1,2})" Mn="(\d{1,2})"/g)];
      if (marks.length) { const last = marks[marks.length - 1]; time = `${last[1].padStart(2, '0')}:${last[2].padStart(2, '0')}`; }
      if (!section) continue;
      const type = (attrs.match(/\bType="([^"]*)"/) || [, ''])[1];
      const id = (attrs.match(/\bid="(\d+)"/) || [])[1];
      const aff = inner.match(/<PersonSpeaking>\s*<Affiliation DbId="(\d*)" Type="(\d*)">([\s\S]*?)<\/Affiliation>/);
      if (!aff) continue; // no speaker (procedural text)
      const speaker = parseSpeakerLabel(aff[3]);
      if (type === 'Interjection' || CHAIR.test(speaker.label)) continue;
      if (!id) throw new Error(`sitting ${sitting}: an intervention has no id`);
      if (!block) startBlock();
      block.interventions.push({ id, type: type || null, dbId: aff[1] || null, speaker, lang: ivLang, time: startTime });
    }
  }
  const kept = blocks.filter((b) => b.interventions.length);
  for (const b of kept) {
    b.time = b.interventions[0].time; // the time marker in force when the first listed intervention starts
    if (!b.topic) throw new Error(`sitting ${sitting}: a ${b.section === 'qp' ? 'Question Period' : 'statements'} topic has no heading (intervention ${b.interventions[0].id})`);
    if (MARKUP.test(b.topic) || b.topic.length > 200) throw new Error(`sitting ${sitting}: unexpected topic heading ${JSON.stringify(b.topic.slice(0, 80))}`);
  }
  return { parliament, session, sitting, date, has_qp: seenSections.has('qp'), has_sm: seenSections.has('sm'), blocks: kept };
}

// ---- speakers ---------------------------------------------------------------------------------------------------------

/**
 * Matches every speaker to exactly one Member (House PersonId): by official name, then by riding when two Members share
 * a name or the Debates use another first name, then by the speaker id of the Debates when another intervention of the
 * same speaker was matched. A speaker id that would point to two Members, or a speaker that stays unmatched, is an error.
 */
function resolveSpeakers(sittings, members) {
  const byName = new Map();
  const byRiding = new Map();
  for (const m of members) {
    const k = nameKey(`${m.first} ${m.last}`);
    byName.set(k, [...(byName.get(k) || []), m]);
    const r = nameKey(m.riding);
    byRiding.set(r, [...(byRiding.get(r) || []), m]);
  }
  const ridingKeys = new Set(byRiding.keys());
  const dbToPerson = new Map();
  const errors = [];
  const direct = (sp) => {
    const named = byName.get(nameKey(sp.name)) || [];
    const detailIsRiding = sp.detail && ridingKeys.has(nameKey(sp.detail));
    if (named.length === 1) return named[0];
    if (named.length > 1) {
      const pick = detailIsRiding ? named.filter((m) => nameKey(m.riding) === nameKey(sp.detail)) : [];
      return pick.length === 1 ? pick[0] : null;
    }
    if (detailIsRiding) {
      const last = nameKey(sp.name).split(' ').pop();
      const pick = (byRiding.get(nameKey(sp.detail)) || []).filter((m) => nameKey(m.last).split(' ').pop() === last || nameKey(sp.name).endsWith(` ${nameKey(m.last)}`));
      return pick.length === 1 ? pick[0] : null;
    }
    return null;
  };
  const all = sittings.flatMap((st) => st.blocks.flatMap((b) => b.interventions.map((iv) => ({ st, iv }))));
  for (const { iv } of all) {
    const m = direct(iv.speaker);
    if (!m) continue;
    iv.personId = m.personId;
    if (iv.dbId) {
      const prev = dbToPerson.get(iv.dbId);
      if (prev && prev !== m.personId) errors.push(`speaker id ${iv.dbId} matches two Members (${prev}, ${m.personId})`);
      dbToPerson.set(iv.dbId, m.personId);
    }
  }
  for (const { st, iv } of all) {
    if (iv.personId) continue;
    const viaDb = iv.dbId && dbToPerson.get(iv.dbId);
    if (viaDb) iv.personId = viaDb;
    else errors.push(`sitting ${st.sitting}: speaker "${iv.speaker.label}" (intervention ${iv.id}) does not match exactly one Member`);
  }
  if (errors.length) throw new Error(`speaker matching: ${[...new Set(errors)].slice(0, 8).join('; ')}${errors.length > 8 ? ` (+${errors.length - 8} more)` : ''}`);
  return { matched: all.length, speakers: new Set(all.map((x) => x.iv.personId)).size, debate_ids: dbToPerson.size };
}

// ---- the document -----------------------------------------------------------------------------------------------------

/**
 * Builds the stored document from resolved sittings (newest first). Strings repeated across interventions (roles,
 * ridings) are kept once in tables; interventions refer to them by index.
 */
function buildDocument({ parliament, session, sittings, members, retrievedAt }) {
  const sorted = [...sittings].sort((a, b) => b.sitting - a.sitting);
  const memberById = new Map(members.map((m) => [m.personId, m]));
  const roles = [];
  const ridings = [];
  const idx = (table, v) => { let i = table.indexOf(v); if (i < 0) { table.push(v); i = table.length - 1; } return i; };
  const ridingKeys = new Set(members.map((m) => nameKey(m.riding)));
  const people = {};
  const exchanges = [];
  const seen = new Set();
  for (const st of sorted) {
    for (const b of st.blocks) {
      const v = b.interventions.map((iv) => {
        if (!iv.personId) throw new Error(`sitting ${st.sitting}: intervention ${iv.id} has no Member`);
        if (seen.has(iv.id)) throw new Error(`intervention ${iv.id} appears twice`);
        seen.add(iv.id);
        const m = memberById.get(iv.personId);
        if (!m) throw new Error(`PersonId ${iv.personId} is not in the Members list`);
        if (!people[m.personId]) {
          people[m.personId] = { name: `${m.first} ${m.last}`, riding: m.riding, province: m.province, caucus: m.caucus, ...(m.to ? { left: m.to } : {}) };
        }
        const out = { i: iv.id, k: iv.type || 'Unlabelled', p: m.personId };
        if (iv.speaker.party) out.pa = iv.speaker.party;
        if (iv.speaker.detail) {
          if (ridingKeys.has(nameKey(iv.speaker.detail))) out.ri = idx(ridings, iv.speaker.detail);
          else out.ro = idx(roles, iv.speaker.detail);
        }
        if (iv.lang) out.l = iv.lang;
        return out;
      });
      const ex = { s: st.sitting, sec: b.section, t: b.topic, v };
      if (b.time) ex.h = b.time;
      exchanges.push(ex);
    }
  }
  const qp = exchanges.filter((e) => e.sec === 'qp');
  const sm = exchanges.filter((e) => e.sec === 'sm');
  return {
    id: DOC_ID, kind: KIND, jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, parser_version: PARSER_VERSION,
    chamber: 'House of Commons of Canada', parliament, session,
    sittings: sorted.map((st) => ({ n: st.sitting, date: st.date, qp: st.has_qp, sm: st.has_sm })),
    people, roles, ridings, exchanges,
    coverage: {
      sittings: sorted.length,
      first: sorted.length ? { n: sorted[sorted.length - 1].sitting, date: sorted[sorted.length - 1].date } : null,
      last: sorted.length ? { n: sorted[0].sitting, date: sorted[0].date } : null,
      question_period_topics: qp.length,
      statements: sm.length,
      interventions: exchanges.reduce((n, e) => n + e.v.length, 0),
      speakers: Object.keys(people).length,
      sittings_without_question_period: sorted.filter((st) => !st.has_qp).map((st) => st.sitting),
      note: 'Question Period and Members\' statements of the most recent sittings of the current session. Interventions keep the type the House gives them; questions and answers are not paired. The chair and interjections are not listed.',
    },
    sources: [
      { key: 'debates', label: 'House of Commons Debates (Hansard), XML', url: URLS.sittingXml(parliament, session, sorted.length ? sorted[0].sitting : 1) },
      { key: 'members', label: 'House of Commons Members of the Parliament (XML)', url: URLS.members(parliament) },
      { key: 'open_data', label: 'House of Commons Open Data', url: URLS.openData },
    ],
    licence: LICENCE,
    data_source_retrieved_at: retrievedAt,
  };
}

/** Back from the stored document to resolved sittings, so sittings that are not downloaded again can be reused. */
function storedSittings(stored) {
  if (!stored || !Array.isArray(stored.sittings) || !Array.isArray(stored.exchanges)) return new Map();
  const out = new Map(stored.sittings.map((st) => [st.n, { parliament: stored.parliament, session: stored.session, sitting: st.n, date: st.date, has_qp: !!st.qp, has_sm: !!st.sm, blocks: [] }]));
  for (const e of stored.exchanges) {
    const st = out.get(e.s);
    if (!st) continue;
    st.blocks.push({
      section: e.sec, topic: e.t, time: e.h || null,
      interventions: e.v.map((x) => ({
        id: x.i, type: x.k === 'Unlabelled' ? null : x.k, dbId: null, personId: x.p, lang: x.l || null, time: e.h || null,
        speaker: { label: null, name: null, party: x.pa || null, detail: x.ri !== undefined ? stored.ridings[x.ri] : x.ro !== undefined ? stored.roles[x.ro] : null },
      })),
    });
  }
  return out;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validateDocument(doc, { expectedSittings = SITTINGS } = {}) {
  const errors = [];
  const warnings = [];
  const sit = doc.sittings || [];
  if (sit.length < Math.min(expectedSittings, 10)) errors.push(`only ${sit.length} sittings`);
  for (let i = 0; i < sit.length; i += 1) {
    if (!Number.isInteger(sit[i].n) || !DATE_RE.test(sit[i].date || '')) errors.push(`sitting ${sit[i].n}: number or date`);
    if (i > 0 && (sit[i].n !== sit[i - 1].n - 1 || sit[i].date > sit[i - 1].date)) errors.push(`sittings not consecutive at ${sit[i].n}`);
  }
  const withoutQp = sit.filter((s) => !s.qp).length;
  if (withoutQp > MAX_SITTINGS_WITHOUT_QP) errors.push(`${withoutQp} sittings without Question Period`);
  const sittingNos = new Set(sit.map((s) => s.n));
  const ids = new Set();
  const perSitting = new Map();
  for (const e of doc.exchanges || []) {
    if (!sittingNos.has(e.s)) errors.push(`topic of unknown sitting ${e.s}`);
    if (!['qp', 'sm'].includes(e.sec)) errors.push(`sitting ${e.s}: section ${e.sec}`);
    if (!e.t || e.t.length > 200 || MARKUP.test(e.t)) errors.push(`sitting ${e.s}: topic heading`);
    if (e.h !== undefined && !/^\d{2}:\d{2}$/.test(e.h)) errors.push(`sitting ${e.s}: time ${e.h}`);
    if (!Array.isArray(e.v) || !e.v.length) errors.push(`sitting ${e.s}: topic "${e.t}" without interventions`);
    perSitting.set(`${e.s}:${e.sec}`, (perSitting.get(`${e.s}:${e.sec}`) || 0) + 1);
    for (const x of e.v || []) {
      if (!/^\d+$/.test(x.i || '') || ids.has(x.i)) errors.push(`intervention id ${x.i}`);
      ids.add(x.i);
      if (!doc.people || !doc.people[x.p]) errors.push(`intervention ${x.i}: unknown Member ${x.p}`);
      if (x.pa !== undefined && !PARTIES[x.pa]) errors.push(`intervention ${x.i}: party ${x.pa}`);
      if (x.ri !== undefined && !(doc.ridings || [])[x.ri]) errors.push(`intervention ${x.i}: riding index`);
      if (x.ro !== undefined && !(doc.roles || [])[x.ro]) errors.push(`intervention ${x.i}: role index`);
      if (x.l !== undefined && !['en', 'fr', 'mixed'].includes(x.l)) errors.push(`intervention ${x.i}: language ${x.l}`);
      if (typeof x.k !== 'string' || !/^[A-Za-z]{2,20}$/.test(x.k)) errors.push(`intervention ${x.i}: type ${x.k}`);
    }
  }
  for (const s of sit) {
    if (s.qp && (perSitting.get(`${s.n}:qp`) || 0) < 5) errors.push(`sitting ${s.n}: only ${perSitting.get(`${s.n}:qp`) || 0} Question Period topics`);
    if (s.sm && (perSitting.get(`${s.n}:sm`) || 0) < 3) warnings.push(`sitting ${s.n}: only ${perSitting.get(`${s.n}:sm`) || 0} Members' statements`);
  }
  for (const [pid, p] of Object.entries(doc.people || {})) if (!/^\d+$/.test(pid) || !p.name || !p.riding) errors.push(`Member ${pid}: name or riding`);
  for (const t of [...(doc.roles || []), ...(doc.ridings || [])]) if (!t || t.length > 300 || MARKUP.test(t)) errors.push(`role or riding ${JSON.stringify(String(t).slice(0, 60))}`);
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_BYTES) errors.push(`document is ${bytes} bytes (limit ${MAX_BYTES})`);
  return { errors, warnings };
}

/** Stored sittings still inside the new window must keep their interventions (corrections may add, not drop, many). */
function sittingRegressions(stored, fresh) {
  if (!stored || !Array.isArray(stored.exchanges) || stored.parliament !== fresh.parliament || stored.session !== fresh.session) return [];
  const oldest = Math.min(...fresh.sittings.map((s) => s.n));
  const count = (doc) => { const m = new Map(); for (const e of doc.exchanges) m.set(e.s, (m.get(e.s) || 0) + e.v.length); return m; };
  const before = count(stored);
  const after = count(fresh);
  const out = [];
  for (const s of stored.sittings) {
    if (s.n < oldest) continue; // rolled out of the window
    const b = before.get(s.n) || 0;
    const a = after.get(s.n) || 0;
    if (!fresh.sittings.some((f) => f.n === s.n)) out.push(`sitting ${s.n} would be removed`);
    else if (b > 0 && a < b * 0.9) out.push(`sitting ${s.n} would drop from ${b} to ${a} interventions`);
  }
  return out;
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
const planHash = (doc) => sha(`${DOC_ID}:${contentHash(doc)}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download --------------------------------------------------------------------------------------------------------

/** One GET with a time limit and bounded retries on network errors, 429 and 5xx. Only www.ourcommons.ca is fetched. */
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
      log(`retrying ${url} after ${err.message}`);
      await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Downloads the latest sitting number, the Members list and the sittings of the window. Stored sittings older than the
 * RECHECK most recent are reused when the parser version, Parliament and session are unchanged.
 */
async function fetchSources({ stored = null, fetchImpl = globalThis.fetch, log = () => {}, policy = FETCH_POLICY, minMembers = 300, window = SITTINGS, recheck = RECHECK } = {}) {
  const opts = { fetchImpl, log, timeoutMs: policy.timeoutMs, attempts: policy.attempts, retryDelayMs: policy.retryDelayMs };
  const pause = () => new Promise((r) => setTimeout(r, policy.pauseMs));
  const latest = parseLatest(await fetchText(URLS.latest, opts));
  const { parliament, session } = latest;
  const members = parseMembers(await fetchText(URLS.members(parliament), opts), { minMembers });
  const reusable = stored && stored.parser_version === PARSER_VERSION && stored.parliament === parliament && stored.session === session ? storedSittings(stored) : new Map();
  const first = Math.max(1, latest.sitting - window + 1);
  const sittings = [];
  let downloaded = 0;
  for (let n = latest.sitting; n >= first; n -= 1) {
    const keep = reusable.get(n);
    if (keep && n <= latest.sitting - recheck) { sittings.push(keep); continue; }
    await pause();
    sittings.push(parseSitting(await fetchText(URLS.sittingXml(parliament, session, n), opts), { parliament, session, sitting: n }));
    downloaded += 1;
    if (downloaded % 10 === 0) log(`${downloaded} sittings downloaded`);
  }
  const fresh = sittings.filter((st) => st.blocks.every((b) => b.interventions.every((iv) => !iv.personId)));
  const speakers = resolveSpeakers(fresh, members);
  log(`${parliament}-${session}: sittings ${first} to ${latest.sitting} (${downloaded} downloaded, ${sittings.length - downloaded} reused); ${members.length} Members; ${speakers.matched} interventions matched to ${speakers.speakers} Members`);
  return { parliament, session, sittings, members, stats: { sittings: sittings.length, downloaded, reused: sittings.length - downloaded, latest: latest.sitting, speakers } };
}

module.exports = {
  SITE, COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, PARSER_VERSION, SITTINGS, RECHECK, MAX_BYTES, URLS, PARTIES, LICENCE,
  FETCH_POLICY, VOLATILE_FIELDS, decode, nameKey, parseLatest, parseMembers, parseSpeakerLabel, parseSitting, resolveSpeakers,
  buildDocument, storedSittings, validateDocument, sittingRegressions, contentHash, planHash, decide, isManaged, fetchText, fetchSources,
};
