/**
 * The managed AI-summaries document for Canadian official news: news_alerts/ca-official-news-summaries.
 *
 * Stored APART from the official document (news_alerts/ca-official-news), which it never changes: the app joins the two
 * by item id and shows a summary only when its source_url equals the official item's url. Two separate maps:
 *   - summaries: founder-approved AI summaries (editorial approval of the exact text + automated source validation).
 *   - contents_lists: Canada Gazette issue contents extracted deterministically from the official table of contents.
 *     These are NOT AI-generated (generated_by: 'none').
 * No official field (title, excerpt, url, dates, publisher) is copied; no top-level `country` field (legacy news_alerts
 * queries filter on it).
 *
 * The approved content hash covers exactly what the founder approved for each summary: canonical (key-sorted) JSON of
 * { item_id: { summary, status, status_label, source_url, source_sha256, text_origin } }. The import plan hash covers the
 * whole document except built_at / data_refresh.
 */
'use strict';

const crypto = require('crypto');
const S = require('./ca-news-summaries.cjs');

const COLLECTION = 'news_alerts';
const DOC_ID = 'ca-official-news-summaries';
const OFFICIAL_DOC = 'news_alerts/ca-official-news';
const KIND = 'ca_official_news_summaries';
const SCHEMA_VERSION = 2;
const DISCLAIMER = 'AI summaries of official publications, drafted by AI from the official text, checked against that text and approved by a Civic Voice editor. They are not official Government of Canada versions and may leave out details. Read the original for the official text.';
const CONTENTS_NOTE = 'Canada Gazette issue contents extracted from the official table of contents. Not AI-generated.';
const TEXT_ORIGINS = ['ai_model_output', 'ai_draft_editor_revised'];
const MAX_BYTES = 900 * 1024;
const MAX_LIST = 60;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const plain = (s, max) => typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= max && !/[<>]/.test(s) && ![...s].some((ch) => ch.charCodeAt(0) < 32);
const officialUrl = (u) => typeof u === 'string' && /^https:\/\/(www\.canada\.ca|www\.pm\.gc\.ca|gazette\.gc\.ca)\//.test(u);

const HASHED = ['summary', 'status', 'status_label', 'source_url', 'source_sha256', 'text_origin'];
function approvedContentHash(summaries) {
  return sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(summaries).map(([id, e]) => [id, Object.fromEntries(HASHED.map((k) => [k, e[k]]))])))));
}
function importPlanHash(doc) {
  const { built_at, data_refresh, ...rest } = doc; // eslint-disable-line no-unused-vars
  return sha(JSON.stringify(canonical(rest)));
}

/**
 * Approved rows from manual-review.json -> summaries. A row is taken only if the founder's editorial approval is recorded
 * as APPROVED, it is publication-ready, and its exact text still passes source validation now (every passage verbatim in
 * the saved official source text, no hard failure). Anything else is reported in `excluded`, never imported.
 */
function selectApproved({ review, planEntries, officialItems }) {
  const entries = new Map(planEntries.map((e) => [e.item_id, e]));
  const items = new Map(officialItems.map((i) => [i.id, i]));
  const summaries = {};
  const excluded = [];
  for (const row of review) {
    const id = row.item_id;
    const approved = row.editorial_approval && row.editorial_approval.status === 'APPROVED' && row.publication_ready === true;
    if (!approved) { excluded.push({ id, reason: row.review_status || 'not approved' }); continue; }
    const e = entries.get(id);
    const item = items.get(id);
    if (!e || !item || !e.source_text) { excluded.push({ id, reason: 'official item or saved source text missing' }); continue; }
    const out = { status: row.accepted_status, sentences: row.accepted_sentences, insufficient_source: false };
    const v = S.verify(out, { item, sourceText: e.source_text });
    const verbatim = out.sentences.every((s) => s.support.every((q) => S.norm(e.source_text).includes(S.norm(q))));
    if (v.hard.length || !verbatim) { excluded.push({ id, reason: `fails source validation now: ${v.hard.join('; ') || 'passage not verbatim'}` }); continue; }
    if (v.summary !== row.accepted_text) { excluded.push({ id, reason: 'accepted_text differs from its approved sentences' }); continue; }
    if (item.url !== e.source_url) { excluded.push({ id, reason: 'source url differs from the official item url' }); continue; }
    summaries[id] = {
      summary: row.accepted_text,
      status: row.accepted_status,
      status_label: S.STATUSES[row.accepted_status].label,
      source_url: item.url,
      source_sha256: e.source_sha256,
      text_origin: /^v2 model output/.test(row.text_origin || '') ? 'ai_model_output' : 'ai_draft_editor_revised',
      generated_by: 'ai',
      model: S.MODEL.id,
      prompt_version: S.PROMPT_VERSION,
      checks_version: S.CHECKS_VERSION,
      editorial_review: 'founder_approved',
      approved_at: row.editorial_approval.at || null,
    };
  }
  return { summaries, excluded };
}

/** Deterministic Gazette contents lists from the pilot plan (no AI). */
function selectContentsLists({ planEntries, officialItems }) {
  const items = new Map(officialItems.map((i) => [i.id, i]));
  const out = {};
  for (const e of planEntries) {
    if (!e.digest || e.digest.generated_by !== 'deterministic') continue;
    const item = items.get(e.item_id);
    if (!item || item.url !== e.source_url) continue;
    out[e.item_id] = {
      generated_by: 'none',
      method: 'extracted_from_official_table_of_contents',
      source_url: item.url,
      sections: (e.digest.sections || []).map((s) => ({ name: s.name, count: s.count })),
      proposed_regulations: e.digest.proposed_regulations || [],
      regulations: e.digest.regulations || [],
      other_instruments: e.digest.other_instruments || [],
    };
  }
  return out;
}

function buildImportDoc({ summaries, contentsLists, builtAt }) {
  const doc = {
    kind: KIND, schema_version: SCHEMA_VERSION, jurisdiction: 'CA', official_doc: OFFICIAL_DOC,
    disclaimer: DISCLAIMER, contents_note: CONTENTS_NOTE,
    approved_content_sha256: approvedContentHash(summaries),
    summary_count: Object.keys(summaries).length, contents_list_count: Object.keys(contentsLists).length,
    summaries, contents_lists: contentsLists, built_at: builtAt,
  };
  return doc;
}

function validateImportDoc(doc) {
  const errors = [];
  if (!doc || doc.kind !== KIND || doc.schema_version !== SCHEMA_VERSION || doc.jurisdiction !== 'CA') return ['wrong kind, schema or jurisdiction'];
  if (Object.prototype.hasOwnProperty.call(doc, 'country')) errors.push('top-level country field (would match legacy news queries)');
  if (Object.prototype.hasOwnProperty.call(doc, 'items')) errors.push('top-level items field (reserved for the official document)');
  const sums = doc.summaries || {};
  const lists = doc.contents_lists || {};
  if (doc.approved_content_sha256 !== approvedContentHash(sums)) errors.push('approved_content_sha256 does not match the summaries');
  if (doc.summary_count !== Object.keys(sums).length || doc.contents_list_count !== Object.keys(lists).length) errors.push('counts do not match');
  for (const [id, e] of Object.entries(sums)) {
    for (const f of S.OFFICIAL_FIELDS) if (f !== 'url' && Object.prototype.hasOwnProperty.call(e, f)) errors.push(`${id}: official field "${f}" must not be copied`);
    if (lists[id]) errors.push(`${id}: has both a summary and a contents list`);
    if (!plain(e.summary, 1000)) errors.push(`${id}: summary is not plain text`);
    else if (S.words(e.summary).length > S.WORDS.max) errors.push(`${id}: summary over ${S.WORDS.max} words`);
    if (!S.STATUSES[e.status] || e.status_label !== S.STATUSES[e.status].label) errors.push(`${id}: unknown status or label`);
    if (!officialUrl(e.source_url)) errors.push(`${id}: source_url is not an official page`);
    if (!/^[0-9a-f]{64}$/.test(e.source_sha256 || '')) errors.push(`${id}: missing source hash`);
    if (!TEXT_ORIGINS.includes(e.text_origin) || e.generated_by !== 'ai' || e.editorial_review !== 'founder_approved') errors.push(`${id}: origin or review fields invalid`);
  }
  for (const [id, c] of Object.entries(lists)) {
    if (c.generated_by !== 'none' || c.method !== 'extracted_from_official_table_of_contents') errors.push(`${id}: contents list must be marked as extracted, not generated`);
    if (!/^https:\/\/gazette\.gc\.ca\//.test(c.source_url || '')) errors.push(`${id}: contents list source is not gazette.gc.ca`);
    if (!Array.isArray(c.sections) || c.sections.some((s) => !plain(s.name, 120) || !Number.isInteger(s.count) || s.count < 0)) errors.push(`${id}: bad sections`);
    for (const k of ['proposed_regulations', 'regulations', 'other_instruments']) {
      if (!Array.isArray(c[k]) || c[k].length > MAX_LIST || c[k].some((t) => !plain(t, 400))) errors.push(`${id}: bad ${k}`);
    }
  }
  if (Buffer.byteLength(JSON.stringify(doc)) > MAX_BYTES) errors.push('document larger than 900 KB');
  return errors;
}

module.exports = {
  COLLECTION, DOC_ID, OFFICIAL_DOC, KIND, SCHEMA_VERSION, DISCLAIMER, CONTENTS_NOTE, TEXT_ORIGINS,
  approvedContentHash, importPlanHash, selectApproved, selectContentsLists, buildImportDoc, validateImportDoc,
};
