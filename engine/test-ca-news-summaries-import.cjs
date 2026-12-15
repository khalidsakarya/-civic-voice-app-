/**
 * Tests for the AI-summaries import (engine/lib/ca-news-summaries-doc.cjs, engine/ca-news-summaries-import.cjs).
 * Hermetic: synthetic review rows and a fake Firestore. No network, no API key. The last test also rebuilds the real
 * local review package when it is present (engine/reports is never committed) and is skipped otherwise.
 *
 * Usage: node engine/test-ca-news-summaries-import.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('./lib/ca-news-summaries-doc.cjs');
const I = require('./ca-news-summaries-import.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- fixtures ------------------------------------------------------------------------------------------------------

const URL_A = 'https://www.canada.ca/en/competition-bureau/news/2026/12/bureau-seeks-to-block-example-acquisition.html';
const URL_G = 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html';
const SOURCE_A = [
  'December 10, 2026 – Gatineau, Quebec – Competition Bureau',
  'The Competition Bureau has filed an application with the Competition Tribunal to block the proposed acquisition of Example Uniforms Inc. by Sample Rentals Corp.',
  'The Bureau has concluded that the proposed transaction is likely to substantially lessen competition in the supply of uniform rental services in Canada.',
  'The Bureau is also asking the Tribunal to prevent the companies from closing the transaction until the Tribunal issues its decision on the merits of the case.',
  'The final decision on the transaction rests with the Competition Tribunal, which is an independent adjudicative body.',
].join('\n');
const SENTENCES_A = [
  { text: 'The Competition Bureau has filed an application with the Competition Tribunal to block the proposed acquisition of Example Uniforms Inc. by Sample Rentals Corp.', support: ['The Competition Bureau has filed an application with the Competition Tribunal to block the proposed acquisition of Example Uniforms Inc. by Sample Rentals Corp.'] },
  { text: 'The Bureau has concluded that the proposed transaction is likely to substantially lessen competition in the supply of uniform rental services in Canada.', support: ['The Bureau has concluded that the proposed transaction is likely to substantially lessen competition in the supply of uniform rental services in Canada.'] },
  { text: 'The final decision rests with the Competition Tribunal.', support: ['The final decision on the transaction rests with the Competition Tribunal'] },
];
const TEXT_A = SENTENCES_A.map((s) => s.text).join(' ');
const OFFICIAL = {
  items: [
    { id: 'canada_ca-aaaa', kind: 'news_release', source: 'canada_ca', publisher: 'Competition Bureau Canada', title: 'Competition Bureau seeks to block Example acquisition', excerpt: 'The Bureau filed an application.', published_date: '2026-12-10', url: URL_A },
    { id: 'canada_ca-bbbb', kind: 'news_release', source: 'canada_ca', publisher: 'X', title: 'Pending item', excerpt: null, published_date: '2026-12-10', url: 'https://www.canada.ca/en/x/news/2026/12/pending.html' },
    { id: 'canada_gazette-gggg', kind: 'gazette_part1', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part I, December 12, 2026', excerpt: null, published_date: '2026-12-12', url: URL_G },
  ],
};
const PLAN = {
  entries: [
    { item_id: 'canada_ca-aaaa', source_url: URL_A, source_text: SOURCE_A, source_sha256: 'a'.repeat(64) },
    { item_id: 'canada_ca-bbbb', source_url: OFFICIAL.items[1].url, source_text: SOURCE_A, source_sha256: 'b'.repeat(64) },
    { item_id: 'canada_gazette-gggg', source_url: URL_G, digest: { type: 'gazette_issue_contents', generated_by: 'deterministic', sections: [{ name: 'Commissions', count: 10 }, { name: 'Proposed Regulations', count: 1 }], proposed_regulations: ['By-law Amending the Example By-law'], regulations: [], other_instruments: [] } },
  ],
};
const approvedRow = (over = {}) => ({
  item_id: 'canada_ca-aaaa', review_status: 'APPROVED (editorial) — PUBLICATION-READY', publication_ready: true,
  editorial_approval: { status: 'APPROVED', by: 'founder (editorial decision in chat)', at: '2026-12-15T01:40:54.330Z' },
  text_origin: 'v2 model output, unchanged', accepted_text: TEXT_A, accepted_status: 'legal_proceeding', accepted_sentences: SENTENCES_A,
  human_checklist: { factual_accuracy: null, status: 'NOT CONFIRMED' }, ...over,
});
const REVIEW = [
  approvedRow(),
  approvedRow({ item_id: 'canada_ca-bbbb', publication_ready: false, editorial_approval: { status: 'PENDING — revision 3 awaiting founder confirmation' }, review_status: 'PENDING' }),
  { item_id: 'canada_ca-cccc', review_status: 'RETAINED — FAILED AUTOMATED CHECKS' },
];
const built = () => I.build({ review: clone(REVIEW), pilotPlan: clone(PLAN), official: clone(OFFICIAL), builtAt: '2026-12-15T02:00:00.000Z' });

function fakeDb({ official = { items: OFFICIAL.items }, existing = null } = {}) {
  const store = { 'news_alerts/ca-official-news': official, 'news_alerts/ca-official-news-summaries': existing };
  const writes = [];
  const ref = (c, d) => ({ key: `${c}/${d}`, get: async () => ({ exists: store[`${c}/${d}`] != null, data: () => clone(store[`${c}/${d}`]) }) });
  return {
    writes,
    collection: (c) => ({ doc: (d) => ref(c, d) }),
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      create: (r, data) => { writes.push({ op: 'create', key: r.key, data }); store[r.key] = data; },
      set: (r) => { throw new Error(`set is never used (${r.key})`); },
      update: (r) => { throw new Error(`update is never used (${r.key})`); },
    }),
  };
}
const tmpDoc = (doc) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cv-sumimp-')), 'doc.json'); fs.writeFileSync(f, JSON.stringify(doc)); return f; };
const runWith = (doc, opts = {}, args = {}) => I.run({ mode: 'write', docFile: tmpDoc(doc), approvedSha256: D.importPlanHash(doc), getDb: () => opts.db || fakeDb(opts), verifyProject: async () => 'demo-project', ...args });

// ---- tests ---------------------------------------------------------------------------------------------------------

test('build includes only editorially approved, publication-ready, still-valid summaries', () => {
  const r = built();
  assert.deepStrictEqual(Object.keys(r.doc.summaries), ['canada_ca-aaaa']);
  assert.deepStrictEqual(r.excluded.map((e) => e.id).sort(), ['canada_ca-bbbb', 'canada_ca-cccc']);
  const e = r.doc.summaries['canada_ca-aaaa'];
  assert.strictEqual(e.summary, TEXT_A);
  assert.strictEqual(e.source_url, URL_A);
  assert.strictEqual(e.text_origin, 'ai_model_output');
  assert.strictEqual(e.editorial_review, 'founder_approved');
  for (const f of ['title', 'excerpt', 'published_date', 'publisher', 'url']) assert.ok(!(f in e), `copied official field ${f}`);
  assert.ok(!('country' in r.doc) && !('items' in r.doc));
  assert.deepStrictEqual(D.validateImportDoc(r.doc), []);
});

test('Gazette contents lists are kept separately and marked as extracted, not AI-generated', () => {
  const c = built().doc.contents_lists['canada_gazette-gggg'];
  assert.strictEqual(c.generated_by, 'none');
  assert.strictEqual(c.method, 'extracted_from_official_table_of_contents');
  assert.deepStrictEqual(c.proposed_regulations, ['By-law Amending the Example By-law']);
  assert.ok(!built().doc.summaries['canada_gazette-gggg']);
});

test('content hash covers the approved text only, is stable, and changes with any text edit', () => {
  const a = built();
  const b = I.build({ review: clone(REVIEW), pilotPlan: clone(PLAN), official: clone(OFFICIAL), builtAt: '2027-01-01T00:00:00.000Z' });
  assert.strictEqual(a.approved_content_sha256, b.approved_content_sha256);
  assert.strictEqual(a.import_plan_sha256, b.import_plan_sha256, 'built_at must not change the plan hash');
  const edited = clone(a.doc);
  edited.summaries['canada_ca-aaaa'].summary += ' Extra.';
  assert.notStrictEqual(D.approvedContentHash(edited.summaries), a.approved_content_sha256);
  assert.ok(D.validateImportDoc(edited).some((x) => /approved_content_sha256/.test(x)));
});

test('a row whose approved text no longer matches its sentences or source is excluded', () => {
  const review = clone(REVIEW);
  review[0].accepted_text = `${TEXT_A} Unreviewed words.`;
  assert.match(D.selectApproved({ review, planEntries: PLAN.entries, officialItems: OFFICIAL.items }).excluded[0].reason, /differs/);
  const review2 = clone(REVIEW);
  review2[0].accepted_sentences[2].support = ['The Tribunal has already blocked the deal.'];
  assert.match(D.selectApproved({ review: review2, planEntries: PLAN.entries, officialItems: OFFICIAL.items }).excluded[0].reason, /fails source validation/);
});

test('validation rejects copied official fields and contents lists claiming AI', () => {
  const d = clone(built().doc);
  d.summaries['canada_ca-aaaa'].title = 'x';
  d.contents_lists['canada_gazette-gggg'].generated_by = 'ai';
  d.approved_content_sha256 = D.approvedContentHash(d.summaries);
  const errs = D.validateImportDoc(d);
  assert.ok(errs.some((x) => /official field "title"/.test(x)));
  assert.ok(errs.some((x) => /extracted, not generated/.test(x)));
});

test('write creates only the summaries document, never the official one', async () => {
  const db = fakeDb();
  const r = await runWith(built().doc, { db });
  assert.strictEqual(r.status, 'CREATED', r.error);
  assert.deepStrictEqual(db.writes.map((w) => `${w.op} ${w.key}`), ['create news_alerts/ca-official-news-summaries']);
  assert.strictEqual(db.writes[0].data.data_refresh.managed_by, I.MANAGED_BY);
});

test('write is blocked by a wrong hash, an existing document, or an item missing from the official document', async () => {
  const doc = built().doc;
  let r = await runWith(doc, {}, { approvedSha256: 'f'.repeat(64) });
  assert.strictEqual(r.status, 'BLOCKED'); assert.match(r.error, /import plan hash/);
  r = await runWith(doc, { existing: { kind: 'x' } });
  assert.strictEqual(r.status, 'BLOCKED'); assert.match(r.error, /already exists/);
  r = await runWith(doc, { official: { items: OFFICIAL.items.slice(1) } });
  assert.strictEqual(r.status, 'BLOCKED'); assert.match(r.error, /canada_ca-aaaa is not in the official document/);
  const db = fakeDb();
  r = await I.run({ mode: 'check', docFile: tmpDoc(doc), getDb: () => db, verifyProject: async () => 'demo-project' });
  assert.strictEqual(r.status, 'DRY_RUN'); assert.strictEqual(db.writes.length, 0);
});

test('arguments: only build, check and write; write needs a 64-hex hash', () => {
  assert.throws(() => I.parseArgs(['import']), /first argument/);
  assert.throws(() => I.parseArgs(['write', '--doc=x.json']), /needs --approved-sha256/);
  assert.throws(() => I.parseArgs(['write', '--doc=x.json', '--approved-sha256=abc']), /64 hex/);
  assert.throws(() => I.parseArgs(['check', '--doc=x.json', '--schedule=1']), /unsupported/);
  assert.strictEqual(I.parseArgs(['check', '--doc=x.json']).mode, 'check');
});

test('local review package (when present): only approved items, retained failures and fallbacks excluded', () => {
  const dir = path.join(__dirname, 'reports', 'ca-news-summaries-pilot', '2026-12-15');
  const off = path.join(__dirname, '..', '.claude', 'news-review-2026-12-13', 'official-news-proposed.json');
  if (!fs.existsSync(path.join(dir, 'manual-review.json')) || !fs.existsSync(off)) return 'skipped';
  const review = JSON.parse(fs.readFileSync(path.join(dir, 'manual-review.json'), 'utf8'));
  const r = I.build({ review, pilotPlan: JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')), official: JSON.parse(fs.readFileSync(off, 'utf8')) });
  const approved = review.filter((x) => x.editorial_approval && x.editorial_approval.status === 'APPROVED' && x.publication_ready).map((x) => x.item_id).sort();
  assert.deepStrictEqual(Object.keys(r.doc.summaries).sort(), approved);
  for (const x of review.filter((y) => /RETAINED|NO SUMMARY/.test(y.review_status || ''))) assert.ok(!r.doc.summaries[x.item_id], x.item_id);
  assert.strictEqual(r.doc.contents_list_count, 2);
  return undefined;
});

(async () => {
  for (const { name, fn } of queue) {
    try {
      const r = await fn();
      passed += 1;
      console.log(`  ok   ${name}${r === 'skipped' ? ' (skipped: local review files absent)' : ''}`);
    } catch (err) {
      failed += 1;
      console.log(`  FAIL ${name}\n       ${err.message.split('\n').join('\n       ')}`);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
