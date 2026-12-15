/**
 * Tests for the AI-summaries pilot (engine/lib/ca-news-summaries.cjs, engine/ca-news-summaries-pilot.cjs).
 * Hermetic: synthetic pages with the same structure as www.canada.ca, pm.gc.ca and gazette.gc.ca, a fake fetch and a
 * fake Anthropic client. No network, no API key, no Firestore.
 *
 * Usage: node engine/test-ca-news-summaries.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/ca-news-summaries.cjs');
const N = require('./lib/canada-official-news.cjs');
const P = require('./ca-news-summaries-pilot.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-sum-'));
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- fixtures ------------------------------------------------------------------------------------------------------

const CANADA_PAGE = `<!DOCTYPE html><html><head><title>x</title><script>var a=1;</script></head><body>
<nav>Menu Jobs Immigration</nav>
<main property="mainContentOfPage">
<h1>Bureau seeks feedback on proposed fee changes</h1>
<p>From: <a href="#">Example Bureau</a></p><p>News release</p>
<p>December 3, 2026 – GATINEAU (Québec), Example Bureau</p>
<p>The Bureau is inviting Canadians to share their views on changes to the fees charged for its reviews.</p>
<p>The Bureau is proposing to replace the current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of the review:</p>
<ul><li>$50,000 for a non-complex review; and</li><li>$160,000 for a complex review</li></ul>
<p>Interested Canadians are invited to submit feedback on the potential changes by January 15, 2027.</p>
<p>The new filing fees are expected to take effect on April 1, 2027.</p>
<p>The Bureau received 237 filings in the 2025-2026 fiscal year.</p>
<h2>Quotes</h2>
<p>“This is a historic step that will make reviews fairer for everyone.”</p>
<p>The Honourable Jane Example, Minister of Examples</p>
<h2>Quick facts</h2>
<ul><li>Since 2018, the filing fee has been subject to an annual Consumer Price Index adjustment.</li></ul>
<h2>Contacts</h2>
<p>Pat Doe<br>Director of Communications<br>pat.doe@example-bureau.gc.ca<br>613-555-0199</p>
<h2>Search for related information by keyword:</h2><p>Fees | Bureau</p>
<section id="wb-dtmd"><dl><dt>Date modified:</dt><dd>2026-12-03</dd></dl></section>
</main><footer>Terms</footer></body></html>`;

const GAZETTE_REG = `<html><body><main><h1>Regulations Amending the Example Regulations: SOR/2026-999</h1>
<p>SOR/2026-999 November 20, 2026</p>
<p>The approach distance increases from 200 metres to 1 000 metres.</p>
<p>These Regulations come into force on the day on which they are registered.</p>
<h2>REGULATORY IMPACT ANALYSIS STATEMENT</h2><p>Text about the regulations, at length, for the review.</p>
<h2>Contact</h2><p>Robin Roe<br>Director<br>200 Kent Street<br>Ottawa, Ontario<br>Email: robin.roe@dfo-mpo.gc.ca</p>
</main></body></html>`;

const P2_INDEX = `<main><ul class="lst-spcd list-unstyled">
<li> <a href="sor-dors245-eng.html"> Example Exemption Order&nbsp;&mdash;&nbsp;Regulations Repealing the <br> An Example Act </a> <br> SOR/2026-245 <br> 20/11/26 </li>
<li> <a href="si-tr77-eng.html"> Order Fixing the Day <br> Another Act </a> <br> SI/2026-77 <br> 21/11/26 </li>
</ul></main>`;

const P1_TEXT = ['Canada Gazette, Part I, Volume 160, Number 50: Index', 'Commissions', 'Canada Border Services Agency', '• Steel racks — Decisions', '• Cables — Decisions',
  'Government notices', '• Notice A', 'Proposed Regulations', 'Canada Deposit Insurance Corporation Act', '• By-law Amending the Differential Premiums By-law footnote *'].join('\n');

const SOURCE = S.minimise(S.extractCanadaCa(CANADA_PAGE)).text;
const ITEM = { id: 'canada_ca-0000000000000001', kind: 'news_release', source: 'canada_ca', publisher: 'Example Bureau', title: 'Bureau seeks feedback on proposed fee changes', published_date: '2026-12-03', url: 'https://www.canada.ca/en/example/news/2026/12/fees.html', excerpt: 'The Bureau is inviting Canadians to share their views.', published_at: '2026-12-03T10:00:00-05:00', url_fr: null };

const GOOD = {
  status: 'proposed_change',
  insufficient_source: false,
  sentences: [
    { text: 'The Example Bureau is proposing to replace its current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of a review.', support: ['The Bureau is proposing to replace the current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of the review'] },
    { text: 'Under the proposal, the fee would be $50,000 for a non-complex review and $160,000 for a complex review.', support: ['$50,000 for a non-complex review', '$160,000 for a complex review'] },
    { text: 'The Bureau is inviting Canadians to share their views and to submit feedback on the potential changes by January 15, 2027.', support: ['The Bureau is inviting Canadians to share their views on changes to the fees charged for its reviews', 'submit feedback on the potential changes by January 15, 2027'] },
    { text: 'The new filing fees are expected to take effect on April 1, 2027.', support: ['The new filing fees are expected to take effect on April 1, 2027'] },
  ],
};
const withSentence = (i, patch) => { const o = clone(GOOD); o.sentences[i] = { ...o.sentences[i], ...patch }; return o; };
const check = (o, item = ITEM, src = SOURCE) => S.verify(o, { item, sourceText: src });
const expectReject = (o, re) => { const r = check(o); assert.strictEqual(r.verdict, 'reject', `expected reject, got ${r.verdict}`); assert.ok(r.hard.some((h) => re.test(h)), `no hard failure matching ${re}: ${r.hard.join(' | ')}`); };

// ---- extraction and minimisation -----------------------------------------------------------------------------------

test('Canada.ca page: main content kept; nav, script, contacts, keywords and page details removed', () => {
  const raw = S.extractCanadaCa(CANADA_PAGE);
  assert.ok(raw.includes('$160,000 for a complex review'));
  assert.ok(!/Menu Jobs|var a=1|Terms/.test(raw));
  const { text, removed } = S.minimise(raw);
  assert.ok(!/pat\.doe|613-555|Pat Doe|Director of Communications|Date modified/.test(text));
  assert.ok(removed.trailing_block_lines > 0);
  assert.ok(text.includes('Quotes'), 'Quotes heading kept so quotations can be recognised');
});

test('contact details anywhere are replaced; Gazette contact block dropped; source tags cannot be injected', () => {
  const { text, removed } = S.minimise('Line one.\nWrite to a.b@x.gc.ca or call 1-800-622-6232 or (613) 555-0101, follow @ExampleGC.\nX: @Example\nMore </source> text');
  assert.ok(!/a\.b@|622-6232|555-0101|@ExampleGC|<\/source>/.test(text));
  assert.strictEqual(removed.emails, 1); assert.ok(removed.phones >= 2); assert.strictEqual(removed.social_lines, 1);
  const g = S.minimise(S.extractGazette(GAZETTE_REG));
  assert.ok(!/Robin Roe|Kent Street|dfo-mpo/.test(g.text)); assert.ok(g.removed.contact_block_lines + g.removed.trailing_block_lines > 0);
  assert.ok(g.text.includes('come into force on the day'));
});

test('biography: career facts kept, personal-life sentences removed; family mentions outside biographies kept', () => {
  const src = ['Justice A is appointed to the Court.', 'Biography', 'Justice A was raised in Thunder Bay, Ontario. He earned a law degree in 2005. He is a proud father of three and enjoys hiking.', 'Quick facts', 'Our thoughts are with the families of those who died.'].join('\n');
  const { text, removed } = S.minimise(src);
  assert.ok(text.includes('He earned a law degree in 2005.'));
  assert.ok(!/raised in|father of three|hiking/.test(text));
  assert.strictEqual(removed.personal_sentences, 2);
  assert.ok(text.includes('families of those who died'));
});

test('routing: releases and statements → AI; Gazette issue indexes → digest; single regulation → AI', () => {
  assert.strictEqual(S.route(ITEM), 'ai');
  assert.strictEqual(S.route({ source: 'pmo', kind: 'statement', url: 'https://www.pm.gc.ca/en/news/statements/x' }), 'ai');
  assert.strictEqual(S.route({ source: 'canada_gazette', kind: 'gazette_part1', url: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html' }), 'digest');
  assert.strictEqual(S.route({ source: 'canada_gazette', kind: 'gazette_part1', url: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-11-30-x9/html/extra9-eng.html' }), 'digest');
  assert.strictEqual(S.route({ source: 'canada_gazette', kind: 'gazette_part2', url: 'https://gazette.gc.ca/rp-pr/p2/2026/2026-12-07-x2/html/sor-dors242-eng.html' }), 'ai');
});

test('Gazette digests are deterministic: Part I sections; Part II regulations vs other instruments', () => {
  const d1 = S.gazetteDigest(P1_TEXT);
  assert.deepStrictEqual(d1.sections, [{ name: 'Commissions', count: 2 }, { name: 'Government notices', count: 1 }, { name: 'Proposed Regulations', count: 1 }]);
  assert.deepStrictEqual(d1.proposed_regulations, ['By-law Amending the Differential Premiums By-law']);
  assert.strictEqual(d1.generated_by, 'deterministic');
  const d2 = S.gazettePart2Digest(P2_INDEX);
  assert.deepStrictEqual(d2.regulations, ['Regulations Repealing the Example Exemption Order (SOR/2026-245, registered 2026-11-20)']);
  assert.deepStrictEqual(d2.other_instruments, ['Order Fixing the Day (SI/2026-77, registered 2026-11-21)']);
  assert.strictEqual(S.gazettePart2Digest('<p>nothing</p>'), null);
});

// ---- request, schema, cache, cost ----------------------------------------------------------------------------------

test('request: Haiku 5.5, low effort, JSON schema, cached fixed system prompt, source delimited, no sampling params', () => {
  const r = S.buildRequest(ITEM, SOURCE);
  assert.strictEqual(r.model, 'claude-haiku-5-5');
  assert.strictEqual(r.output_config.effort, 'low');
  assert.strictEqual(r.output_config.format.type, 'json_schema');
  assert.deepStrictEqual(r.system[0].cache_control, { type: 'ephemeral' });
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'tools', 'tool_choice', 'fallbacks']) assert.ok(!(k in r), `${k} must not be sent`);
  assert.ok(r.messages[0].content.includes(`<source>\n${SOURCE}\n</source>`));
  assert.ok(!/\d{4}-\d{2}-\d{2}|20\d\d/.test(S.SYSTEM_PROMPT), 'system prompt has no dates (stays cacheable)');
  assert.ok(r.messages[0].content.includes(`Title: ${ITEM.title}`));
});

test('output schema uses only features structured outputs supports', () => {
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'object') { assert.strictEqual(node.additionalProperties, false); assert.deepStrictEqual([...node.required].sort(), Object.keys(node.properties).sort()); }
    for (const bad of ['minLength', 'maxLength', 'maxItems', 'minimum', 'maximum', 'oneOf', 'not', 'pattern']) assert.ok(!(bad in node), `${bad} not allowed`);
    if ('minItems' in node) assert.ok(node.minItems <= 1);
    Object.values(node).forEach(walk);
  };
  walk(S.OUTPUT_SCHEMA);
});

test('cache key depends on source text, model and prompt version only; source hash ignores whitespace and quote style', () => {
  const h = S.sourceHash('A “quoted”  text.\n');
  assert.strictEqual(h, S.sourceHash('A "quoted" text.'));
  const k = S.cacheKey(h);
  assert.strictEqual(k, S.cacheKey(h));
  assert.notStrictEqual(k, S.cacheKey(S.sourceHash('Other text.')));
  assert.notStrictEqual(k, S.cacheKey(h, 'claude-sonnet-5-5'));
  assert.notStrictEqual(k, S.cacheKey(h, S.MODEL.id, 'ca-news-summary-v1'));
});

test('cost: worst case bounds a realistic call; hard cap; >100k-token prompts refused', () => {
  const r = S.buildRequest(ITEM, SOURCE);
  const worst = S.worstCaseUsd(r);
  const realistic = S.actualUsd({ input_tokens: 400, cache_creation_input_tokens: 700, cache_read_input_tokens: 0, output_tokens: 900 });
  assert.ok(worst > realistic, `${worst} > ${realistic}`);
  assert.ok(Math.abs(S.actualUsd({ input_tokens: 10000, output_tokens: 0 }) - 0.001) < 1e-12);
  assert.ok(Math.abs(S.actualUsd({ input_tokens: 0, output_tokens: 10000 }) - 0.005) < 1e-12);
  assert.ok(Math.abs(S.actualUsd({ cache_creation_input_tokens: 10000, cache_read_input_tokens: 10000 }) - 0.00135) < 1e-12);
  assert.ok(S.withinCap(1.99, 0.01)); assert.ok(!S.withinCap(1.995, 0.01));
  assert.throws(() => S.worstCaseUsd(S.buildRequest(ITEM, 'x'.repeat(300000))), /too large/);
  assert.throws(() => S.actualUsd({ input_tokens: 90000, cache_read_input_tokens: 20000 }), /100k/);
});

// ---- verification: meaning and context, not only numbers -------------------------------------------------------

test('a faithful, attributed, correctly labelled summary passes', () => {
  const r = check(GOOD);
  assert.deepStrictEqual(r.hard, []);
  assert.ok(['pass', 'review'].includes(r.verdict));
  assert.ok(r.words >= 60 && r.words <= 100, `${r.words} words`);
});

test('rejects invented or altered facts', () => {
  expectReject(withSentence(1, { text: 'Under the proposal, the fee would be $50,000 for a non-complex review and $175,000 for a complex review.' }), /figure "175000"/);
  expectReject(withSentence(2, { text: 'The Bureau is inviting Canadians to share their views and to submit feedback on the potential changes by January 31, 2027.' }), /date|figure/);
  expectReject(withSentence(3, { support: ['The new fees were approved by Parliament'] }), /not found word for word/);
});

test('context binding: a true number taken from an unrelated passage is rejected', () => {
  // 237 is in the source, but not in this sentence's own passage: the fact is attached to the wrong claim.
  expectReject(withSentence(1, { text: 'Under the proposal, the fee would be $50,000 for a non-complex review and $160,000 for 237 complex reviews.' }), /figure "237" is not in its supporting passages/);
});

test('rejects a sentence whose meaning is not carried by its passages', () => {
  expectReject(withSentence(3, { text: 'Businesses and consumer groups broadly opposed the higher charge for difficult merger cases.', support: ['$160,000 for a complex review'] }), /content words appear/);
});

test('rejects legal-status errors: proposal presented as in force, "would" turned into "will", wrong status for kind', () => {
  expectReject(withSentence(1, { text: 'The fee is now $50,000 for a non-complex review and $160,000 for a complex review, in force since the announcement.' }), /legal effect|in force/);
  expectReject(withSentence(1, { text: 'The fee will be $50,000 for a non-complex review and $160,000 for a complex review under the proposal.', support: ['The Bureau is proposing to replace the current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of the review', '$50,000 for a non-complex review', '$160,000 for a complex review'] }), /"will"/);
  expectReject({ ...GOOD, status: 'regulation_in_force' }, /not allowed for kind/);
  const noProposal = clone(GOOD);
  noProposal.sentences = noProposal.sentences.map((s) => ({ ...s, text: s.text.replace(/propos\w*/gi, 'plan').replace(/would/g, 'will').replace(/feedback/g, 'input') }));
  noProposal.sentences[0].text = 'The Example Bureau has a plan to replace its current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of a review.';
  assert.ok(check(noProposal).hard.some((h) => /does not say it is a proposal|"will"/.test(h)));
  expectReject(withSentence(3, { text: 'The fees received Royal Assent and are expected to take effect on April 1, 2027.' }), /Royal Assent/);
});

test('rejects invented names; accepts names composed of source words', () => {
  expectReject(withSentence(0, { text: 'Bureau Commissioner Alex Smith is proposing to replace the current flat fee of $90,198.19 with a two-tier fee structure based on the complexity of the review.' }), /has words not in the source: .*alex, smith/);
  assert.deepStrictEqual(check(GOOD).hard, []);
});

test('rejects opinion, first person and unattributed ministerial quotation', () => {
  expectReject(withSentence(3, { text: 'In a welcome move, the new filing fees are expected to take effect on April 1, 2027.' }), /welcome/);
  expectReject(withSentence(3, { text: 'We expect the new filing fees to take effect on April 1, 2027.' }), /first-person/);
  expectReject(withSentence(3, { text: 'The change will make reviews fairer for everyone.', support: ['will make reviews fairer for everyone'] }), /quotation without attributing/);
  const attributed = withSentence(3, { text: 'The minister said the change will make reviews fairer for everyone.', support: ['will make reviews fairer for everyone'] });
  assert.ok(!check(attributed).hard.some((h) => /quotation without attributing/.test(h)));
});

test('length: over 100 words rejected; under 30 rejected; 30-59 flagged for review (no padding required)', () => {
  const long = withSentence(0, { text: `${GOOD.sentences[0].text} ${'The Bureau is inviting Canadians to share their views on changes to the fees charged for its reviews. '.repeat(3)}`, support: [GOOD.sentences[0].support[0], 'The Bureau is inviting Canadians to share their views on changes to the fees charged for its reviews'] });
  expectReject(long, /maximum 100/);
  const tiny = { ...GOOD, sentences: [GOOD.sentences[3]] };
  expectReject(tiny, /below 30/);
  const short = { ...GOOD, sentences: [GOOD.sentences[0], GOOD.sentences[3]] };
  const r = check(short);
  assert.deepStrictEqual(r.hard, []); assert.strictEqual(r.verdict, 'review'); assert.ok(r.soft.some((s) => /target/.test(s)));
});

test('insufficient source → no summary; contradictory insufficient output rejected', () => {
  assert.strictEqual(check({ status: 'statement', insufficient_source: true, sentences: [] }, { ...ITEM, kind: 'statement' }).verdict, 'insufficient');
  assert.strictEqual(check({ ...GOOD, insufficient_source: true }).verdict, 'reject');
});

test('contact details in a summary are rejected', () => {
  expectReject(withSentence(3, { text: 'The new filing fees are expected to take effect on April 1, 2027; contact pat.doe@example-bureau.gc.ca.' }), /contact details/);
});

test('model responses: refusal, cut-off output and invalid JSON fall back to no summary', () => {
  assert.strictEqual(S.readResponse({ stop_reason: 'refusal', content: [] }).error, 'refusal');
  assert.match(S.readResponse({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"sta' }] }).error, /max_tokens/);
  assert.match(S.readResponse({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sure! Here' }] }).error, /not valid JSON/);
  assert.deepStrictEqual(S.readResponse({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(GOOD) }] }).output, GOOD);
});

// ---- the proposed separate document --------------------------------------------------------------------------------

test('summaries document: separate, no official fields, no country, rejected outputs excluded', () => {
  const base = { route: 'ai', source_url: ITEM.url, source_retrieved_at: '2026-12-13T00:00:00Z', source_sha256: 'a'.repeat(64), cache_key: 'b'.repeat(64), generated_at: '2026-12-13T00:00:00Z' };
  const doc = S.buildSummariesDoc([
    { ...base, item_id: 'x1', output: GOOD, check: check(GOOD) },
    { ...base, item_id: 'x2', output: GOOD, check: { verdict: 'reject', summary: 'bad' } },
    { route: 'digest', item_id: 'g1', digest: S.gazetteDigest(P1_TEXT) },
  ], { generatedAt: '2026-12-13T00:00:00Z' });
  assert.deepStrictEqual(Object.keys(doc.items), ['x1']);
  assert.deepStrictEqual(Object.keys(doc.digests), ['g1']);
  assert.deepStrictEqual(S.validateSummariesDoc(doc), []);
  assert.strictEqual(doc.items.x1.status_label, 'Proposed change — open for comment');
  assert.match(doc.disclaimer, /not official versions/);
  assert.ok(S.validateSummariesDoc({ ...doc, country: 'CA' }).some((e) => /country/.test(e)));
  const bad = clone(doc); bad.items.x1.title = 'changed';
  assert.ok(S.validateSummariesDoc(bad).some((e) => /official field "title"/.test(e)));
});

// ---- pilot CLI: prepare with fake fetch, execute with fake client ------------------------------------------------

// ---- v2: classification, names with punctuation, words judged in context, four-sentence prompt -------------------

const hardFor = (text, support, src, { status = 'other', item = { ...ITEM, title: 'Example', kind: 'news_release' } } = {}) => S.verify({ status, insufficient_source: false, sentences: [{ text, support }] }, { item, sourceText: src });

test('v2 prompt: 60–85 words, at most four sentences, no title repetition, background or conclusions; sanctions and consultation statuses', () => {
  assert.strictEqual(S.PROMPT_VERSION, 'ca-news-summary-v2');
  for (const t of ['60 to 85 words', 'at most four short sentences', 'Do not repeat or reword the title', 'Leave out background', 'Do not add conclusions', 'sanctions_imposed:', 'Never use it for sanctions']) assert.ok(S.SYSTEM_PROMPT.includes(t), t);
  for (const st of ['sanctions_imposed', 'consultation', 'call_for_applications', 'enforcement_outcome', 'appointment', 'policy_announcement', 'regulation_in_force']) assert.ok(S.OUTPUT_SCHEMA.properties.status.enum.includes(st), st);
  assert.deepStrictEqual([S.WORDS.target_max, S.WORDS.max, S.WORDS.max_sentences], [85, 100, 4]);
  const five = clone(GOOD); five.sentences.push(clone(GOOD.sentences[3]));
  expectReject(five, /5 sentences \(maximum 4\)/);
});

test('classification: a sanctions announcement cannot be labelled funding; calls, consultations, appointments, fines, strategies and in-force regulations are checked', () => {
  const c = (st, title, src, kind = 'news_release') => S.classificationIssues(st, { title, kind }, src);
  const sanc = ['Minister Anand announces additional sanctions against Iranian individuals and entities', 'The Minister today announced sanctions against five individuals under the Special Economic Measures (Iran) Regulations.'];
  assert.ok(c('funding_announcement', ...sanc).some((m) => /labels a sanctions announcement as funding/.test(m)));
  assert.ok(c('measure_in_effect', ...sanc).some((m) => /expected sanctions_imposed/.test(m)));
  assert.deepStrictEqual(c('sanctions_imposed', ...sanc), []);
  const call = ['Minister Valdez announces call for proposals to prevent and address gender-based violence', 'announced a new call for proposals of up to $70 million'];
  assert.ok(c('funding_announcement', ...call).some((m) => /expected call_for_applications/.test(m)));
  assert.deepStrictEqual(c('call_for_applications', ...call), []);
  const cons = ['Government of Canada launches consultations on the Canada Creative Credit', 'Canadian Heritage will consult artists. An online questionnaire is open.'];
  assert.ok(c('policy_announcement', ...cons).length);
  assert.deepStrictEqual(c('consultation', ...cons), []);
  assert.deepStrictEqual(c('proposed_change', ...cons), []);
  assert.ok(c('statement', 'Minister announces a judicial appointment in Nova Scotia', 'is appointed as a Judge').length);
  assert.ok(c('legal_proceeding', 'Company Ltd. fined $800,000 for offences', 'The company was fined $800,000 and pleaded guilty.').length);
  assert.deepStrictEqual(c('enforcement_outcome', 'Company Ltd. fined $800,000 for offences', 'The company was fined $800,000 and pleaded guilty.'), []);
  assert.ok(c('enforcement_outcome', 'Bureau seeks to block an acquisition', 'The Bureau has asked the Tribunal to block the acquisition.').length, 'an undecided proceeding is not an outcome');
  assert.ok(c('statement', 'Prime Minister launches Canada’s Intelligence Strategy', 'launched the Strategy').length);
  assert.ok(c('funding_announcement', 'Minister announces new program', 'The program opens in January.').some((m) => /no funding or amount/.test(m)));
  const reg = 'These Regulations come into force on the day on which they are registered.';
  assert.ok(c('regulation_registered_not_yet_in_force', 'Canada Gazette - Part II', reg, 'gazette_part2').some((m) => /comes into force on the day it is registered/.test(m)));
  assert.deepStrictEqual(c('regulation_in_force', 'Canada Gazette - Part II', reg, 'gazette_part2'), []);
  // The guard runs inside verify, so a mislabelled output is rejected end to end.
  const out = { status: 'funding_announcement', insufficient_source: false, sentences: [{ text: 'The Minister announced sanctions against five individuals under the Special Economic Measures (Iran) Regulations.', support: [sanc[1]] }] };
  assert.ok(S.verify(out, { item: { ...ITEM, title: sanc[0] }, sourceText: sanc[1] }).hard.some((m) => /sanctions/.test(m)));
});

test('names: apostrophes, quote styles, dashes and initials match; invented names are still rejected', () => {
  const src = 'At 3:37 p.m., 3rd Battalion, Princess Patricia’s Canadian Light Infantry reported casualties on Range 15. Justice Heerema replaces Justice A. E. Smith (Halifax).';
  const nameFail = (r) => r.hard.filter((m) => /has words not in the source/.test(m));
  assert.deepStrictEqual(nameFail(hardFor("At 3:37 p.m., 3rd Battalion, Princess Patricia's Canadian Light Infantry reported casualties on Range 15.", ['At 3:37 p.m., 3rd Battalion, Princess Patricia’s Canadian Light Infantry reported casualties on Range 15.'], src)), []);
  assert.deepStrictEqual(nameFail(hardFor('Justice Heerema replaces Justice A.E. Smith of Halifax.', ['Justice Heerema replaces Justice A. E. Smith (Halifax).'], src)), []);
  assert.ok(/margaret/.test(nameFail(hardFor("At 3:37 p.m., 3rd Battalion, Princess Margaret's Canadian Light Infantry reported casualties on Range 15.", ['At 3:37 p.m., 3rd Battalion, Princess Patricia’s Canadian Light Infantry reported casualties on Range 15.'], src)).join(' ')));
  assert.ok(/smyth/.test(nameFail(hardFor('Justice Heerema replaces Justice A.E. Smyth of Halifax.', ['Justice Heerema replaces Justice A. E. Smith (Halifax).'], src)).join(' ')));
});

test('words judged in context: descriptive "deliver", "welcomed", "aims to strengthen", "critical minerals" pass; opinion and claimed effects are rejected', () => {
  const src = ['The Ontario Ministry of Agriculture will deliver the Agri-food Trade Resilience Fund.', 'The plan delivers results for families.',
    'Leaders welcomed the conclusion of negotiations toward a trade agreement.', 'The Strategy aims to strengthen intelligence cooperation with partners.',
    'The funding will strengthen communities across the province.', 'Canada and India will expand cooperation on critical minerals.',
    'This is a critical step for the economy.', 'Funding can be used to purchase equipment to improve productivity.'].join('\n');
  const opinion = (r) => r.hard.filter((m) => /^sentence 1: "|evaluative/.test(m));
  const ok = (t) => assert.deepStrictEqual(opinion(hardFor(t, [t], src)), [], t);
  const bad = (t, re, sup = [t]) => { const h = opinion(hardFor(t, sup, src)); assert.ok(h.some((m) => re.test(m)), `${t} → ${h.join(' | ')}`); };
  ok('The Ontario Ministry of Agriculture will deliver the Agri-food Trade Resilience Fund.');
  ok('Leaders welcomed the conclusion of negotiations toward a trade agreement.');
  ok('The Strategy aims to strengthen intelligence cooperation with partners.');
  ok('Canada and India will expand cooperation on critical minerals.');
  ok('Funding can be used to purchase equipment to improve productivity.');
  bad('The plan delivers results for families.', /deliver/);
  bad('The conclusion of negotiations is a welcome step toward a trade agreement.', /welcome/, ['Leaders welcomed the conclusion of negotiations toward a trade agreement.']);
  bad('The funding will strengthen communities across the province.', /strengthen/);
  bad('This is a critical step for the economy.', /critical/);
  bad('The funding will boost communities across the province.', /boost/, ['The funding will strengthen communities across the province.']);
  bad('The historic funding will support communities across the province.', /evaluative/, ['The funding will strengthen communities across the province.']);
  // Attributed, the same claim is not rejected but goes to review.
  const att = hardFor('The release says the funding will strengthen communities across the province.', ['The funding will strengthen communities across the province.'], src);
  assert.deepStrictEqual(opinion(att), []); assert.ok(att.soft.some((m) => /attributed: "strengthen"/.test(m)));
});

test('v2.1 dates: "January 2027" is a month and year, not "January 20"; invented or altered dates still fail', () => {
  const src = 'Guidelines and information on how to apply will be available in January, 2027 . The questionnaire will be open until January 15, 2027. The order took effect on 17 October 2026.';
  const dateFail = (t, sup) => hardFor(t, sup, src).hard.filter((m) => /date "/.test(m));
  const sup1 = ['Guidelines and information on how to apply will be available in January, 2027 .'];
  assert.deepStrictEqual(dateFail('Guidelines and application information will be available in January 2027.', sup1), []);
  assert.deepStrictEqual(dateFail('Guidelines and application information will be available in January, 2027.', sup1), []);
  // Must still fail: wrong month, wrong year, an invented day, a date taken from another passage.
  assert.ok(dateFail('Guidelines and application information will be available in February 2027.', sup1).some((m) => /february 2027/.test(m)));
  assert.ok(hardFor('Guidelines and application information will be available in January 2028.', sup1, src).hard.some((m) => /2028/.test(m)));
  assert.ok(dateFail('Guidelines and application information will be available on January 20, 2027.', sup1).some((m) => /january 20/.test(m)));
  assert.ok(dateFail('Guidelines and application information will be available on January 15, 2027.', sup1).some((m) => /january 15/.test(m)), 'a true date from an unrelated passage is still rejected');
  assert.deepStrictEqual(dateFail('The questionnaire will be open until January 15, 2027.', ['The questionnaire will be open until January 15, 2027.']), []);
  assert.deepStrictEqual(dateFail('The order took effect on 17 October 2026.', ['The order took effect on 17 October 2026.']), []);
});

test('v2.1 context: "improve" in a list of eligible project activities passes; claimed outcomes still fail', () => {
  const src = ['These could include initiatives that promote healthy relationships and improve responses to intimate partner violence, coercive control and femicide.',
    'The funding will improve responses to intimate partner violence.'].join('\n');
  const eligible = 'These could include initiatives that promote healthy relationships and improve responses to intimate partner violence, coercive control and femicide.';
  const ctx = (t, sup) => hardFor(t, sup, src).hard.filter((m) => /"improve/.test(m));
  assert.deepStrictEqual(ctx('These could include projects that promote healthy relationships and improve responses to intimate partner violence, coercive control and femicide.', [eligible]), []);
  assert.deepStrictEqual(ctx('Eligible projects include initiatives that improve responses to intimate partner violence, coercive control and femicide.', ['Eligible projects include initiatives that improve responses to intimate partner violence, coercive control and femicide.']), []);
  // Must still fail: the same words as a claimed outcome, an eligibility frame the passages do not use, a past result.
  assert.ok(ctx('The funding will improve responses to intimate partner violence.', ['The funding will improve responses to intimate partner violence.']).length);
  assert.ok(ctx('These could include projects that improve responses to intimate partner violence.', ['The funding will improve responses to intimate partner violence.']).length, 'frame must be in the passages too');
  assert.ok(ctx('The program improved responses to intimate partner violence, coercive control and femicide.', [eligible]).length);
  assert.ok(ctx('Projects improve responses to intimate partner violence, coercive control and femicide.', [eligible]).length);
});

test('recheck re-verifies saved outputs with current checks and makes no API call', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const five = clone(GOOD); five.sentences.push(clone(GOOD.sentences[3]));
  await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: f.dir, client: fakeClient([okMessage(five)]), snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  const out = P.recheck({ planFile: path.join(f.dir, 'plan.json'), resultsFile: path.join(f.dir, 'results.json'), snapshotFile: f.snapshotFile, outFile: path.join(f.dir, 'recheck.json') });
  assert.strictEqual(out.api_calls, 0); assert.strictEqual(out.rows.length, 1);
  assert.ok(out.rows[0].after.hard.some((m) => /5 sentences/.test(m)));
  assert.ok(fs.existsSync(path.join(f.dir, 'recheck.json')));
  assert.ok(!/client|messages\.create/.test(P.recheck.toString()));
});

function pilotFixture() {
  const dir = tmp();
  const items = [
    ITEM,
    { ...ITEM, id: 'canada_ca-0000000000000002', title: 'Short note', url: 'https://www.canada.ca/en/example/news/2026/12/short.html' },
    { id: 'canada_gazette-0000000000000003', kind: 'gazette_part2', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part II, index', published_date: '2026-12-02', published_at: '2026-12-02T00:00:00-05:00', url: 'https://gazette.gc.ca/rp-pr/p2/2026/2026-12-02/html/index-eng.html', excerpt: null, url_fr: null },
  ];
  const snapshot = { kind: 'ca_official_news', items };
  const snapshotFile = path.join(dir, 'snapshot.json');
  fs.writeFileSync(snapshotFile, JSON.stringify(snapshot));
  const selectionFile = path.join(dir, 'selection.json');
  fs.writeFileSync(selectionFile, JSON.stringify({ snapshot_content_sha256: N.contentHash(snapshot), ai: [{ id: items[0].id, category: 'proposal', why: 't' }, { id: items[1].id, category: 'short', why: 't' }], digest: [{ id: items[2].id, category: 'digest', why: 't' }] }));
  const pages = { [items[0].url]: CANADA_PAGE, [items[1].url]: '<main><p>Thanks.</p><h2>Contacts</h2><p>a@b.gc.ca</p></main>', [items[2].url]: P2_INDEX };
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (!pages[url]) return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
    return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => pages[url] };
  };
  return { dir, items, snapshotFile, selectionFile, fetchImpl, requested };
}

function fakeClient(responses) {
  const calls = [];
  return { calls, messages: { create: async (req) => { calls.push(req); const r = responses.shift(); if (r instanceof Error) throw r; return r; } } };
}
const okMessage = (output = GOOD) => ({ id: 'msg_1', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(output) }], usage: { input_tokens: 300, cache_creation_input_tokens: 700, cache_read_input_tokens: 0, output_tokens: 800 } });

test('prepare: official hosts only, no API, short sources fall back, digest built, plan hashed', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  assert.ok(f.requested.every((u) => /^https:\/\/(www\.canada\.ca|gazette\.gc\.ca)\//.test(u)));
  assert.deepStrictEqual(plan.counts, { ai_ready: 1, no_full_text: 1, digests: 1, no_digest: 0 });
  const e = plan.entries[0];
  assert.ok(!/pat\.doe|613-555/.test(e.source_text));
  assert.strictEqual(e.cache_key, S.cacheKey(S.sourceHash(e.source_text)));
  assert.strictEqual(plan.plan_sha256, P.planSha(plan));
  assert.ok(plan.worst_case_total_usd < plan.cap_usd);
  assert.ok(fs.readFileSync(path.join(f.dir, 'plan-report.md'), 'utf8').includes('no AI API called'));
  assert.ok(!JSON.stringify(plan).includes('ANTHROPIC'));
});

test('prepare refuses a snapshot that is not the approved one, and off-host URLs', async () => {
  const f = pilotFixture();
  const snap = JSON.parse(fs.readFileSync(f.snapshotFile, 'utf8')); snap.items[0].title = 'Edited';
  fs.writeFileSync(f.snapshotFile, JSON.stringify(snap));
  await assert.rejects(P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} }), /does not match/);
  const r = await S.fetchSource({ ...ITEM, url: 'https://evil.example.com/x.html' }, { fetchImpl: f.fetchImpl });
  assert.match(r.error, /refusing to fetch/);
});

test('execute: needs the exact plan hash, a fresh unmodified plan; never loads firebase-admin', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const planFile = path.join(f.dir, 'plan.json');
  const client = fakeClient([okMessage()]);
  const common = { planFile, outDir: f.dir, client, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} };
  await assert.rejects(P.execute({ ...common, approve: undefined }), /--approve must equal/);
  await assert.rejects(P.execute({ ...common, approve: 'f'.repeat(64) }), /--approve must equal/);
  await assert.rejects(P.execute({ ...common, approve: plan.plan_sha256, now: new Date(Date.parse(plan.created_at) + 73 * 3600000) }), /hours? old|h old/);
  const edited = clone(plan); edited.entries[0].request.model = 'claude-opus-5-5';
  fs.writeFileSync(path.join(f.dir, 'edited.json'), JSON.stringify(edited));
  await assert.rejects(P.execute({ ...common, planFile: path.join(f.dir, 'edited.json'), approve: plan.plan_sha256 }), /--approve must equal/);
  assert.strictEqual(client.calls.length, 0, 'no API call before approval checks pass');
  assert.ok(!Object.keys(require.cache).some((k) => /firebase-admin/.test(k)), 'firebase-admin is never loaded');
});

test('execute: verifies, writes results + review sheet + PROPOSED document; cache prevents paying twice', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const planFile = path.join(f.dir, 'plan.json');
  const client = fakeClient([okMessage()]);
  const run = await P.execute({ planFile, approve: plan.plan_sha256, outDir: f.dir, client, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(client.calls.length, 1);
  assert.deepStrictEqual(client.calls[0], plan.entries[0].request, 'sends exactly the planned request');
  const byId = Object.fromEntries(run.results.map((r) => [r.item_id, r]));
  assert.ok(['summary_checks_passed', 'summary_flagged_for_review'].includes(byId[f.items[0].id].outcome));
  assert.strictEqual(byId[f.items[1].id].outcome, 'fallback_no_summary');
  assert.ok(byId[f.items[2].id].digest);
  assert.ok(run.spent_usd > 0 && run.spent_usd < 0.01);
  assert.deepStrictEqual(run.proposed_doc_errors, []);
  const proposed = JSON.parse(fs.readFileSync(path.join(f.dir, 'ca-official-news-summaries.PROPOSED-NOT-IMPORTED.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(proposed.items), [f.items[0].id]);
  const review = JSON.parse(fs.readFileSync(path.join(f.dir, 'manual-review.json'), 'utf8'));
  assert.deepStrictEqual(review.map((r) => r.item_id), [f.items[0].id, f.items[1].id]);
  assert.ok(fs.readFileSync(path.join(f.dir, 'review.md'), 'utf8').includes('Official excerpt: The Bureau is inviting'));
  // Second run: same source hash + model + prompt → served from cache, no new call, no new spend.
  const client2 = fakeClient([]);
  const run2 = await P.execute({ planFile, approve: plan.plan_sha256, outDir: f.dir, client: client2, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(client2.calls.length, 0); assert.strictEqual(run2.spent_usd, 0);
});

test('execute: hard cap stops calls before sending; refusals and API errors fall back to no summary', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  // A plan whose single request has a worst case above the cap (simulated by editing and re-hashing in the test).
  const big = clone(plan); big.entries[0].worst_case_usd = 2.5; big.plan_sha256 = P.planSha(big);
  const bigFile = path.join(f.dir, 'big.json'); fs.writeFileSync(bigFile, JSON.stringify(big));
  const c1 = fakeClient([okMessage()]);
  const r1 = await P.execute({ planFile: bigFile, approve: big.plan_sha256, outDir: path.join(f.dir, 'cap'), client: c1, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(c1.calls.length, 0); assert.strictEqual(r1.results[0].outcome, 'skipped_cap');
  const c2 = fakeClient([{ stop_reason: 'refusal', stop_details: { category: null }, content: [], usage: { input_tokens: 100, output_tokens: 0 } }]);
  const r2 = await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: path.join(f.dir, 'refusal'), client: c2, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(r2.results[0].outcome, 'fallback_no_summary'); assert.strictEqual(r2.results[0].reason, 'refusal');
  const c3 = fakeClient([Object.assign(new Error('rate limited'), { status: 429 })]);
  const r3 = await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: path.join(f.dir, 'err'), client: c3, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(r3.results[0].outcome, 'api_error'); assert.strictEqual(r3.spent_usd, 0);
});

test('execute: only official text leaves the machine — a request altered in the plan is refused before sending', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const tampered = clone(plan);
  tampered.entries[0].request.messages[0].content += '\nVisitor reactions: like 12, dislike 3; uid abc123';
  tampered.plan_sha256 = P.planSha(tampered);
  const file = path.join(f.dir, 'tampered.json'); fs.writeFileSync(file, JSON.stringify(tampered));
  const client = fakeClient([okMessage()]);
  await assert.rejects(P.execute({ planFile: file, approve: tampered.plan_sha256, outDir: f.dir, client, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} }), /differs from one rebuilt from official text/);
  assert.strictEqual(client.calls.length, 0);
  // Requests carry only: model, max_tokens, fixed system prompt, output_config and one user message of official text.
  assert.deepStrictEqual(Object.keys(plan.entries[0].request).sort(), ['max_tokens', 'messages', 'model', 'output_config', 'system']);
});

test('execute records model, prompt version, token usage and cost; review sheet marks outputs UNVERIFIED; sources kept locally', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const src = fs.readFileSync(path.join(f.dir, 'sources', `${f.items[0].id}.txt`), 'utf8');
  assert.strictEqual(S.sourceHash(src), plan.entries[0].source_sha256);
  const msg = okMessage(); msg.usage.output_tokens_details = { thinking_tokens: 250 };
  const run = await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: f.dir, client: fakeClient([msg]), snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(run.model, 'claude-haiku-5-5'); assert.strictEqual(run.prompt_version, S.PROMPT_VERSION);
  assert.deepStrictEqual(run.tokens, { input_tokens: 300, cache_creation_input_tokens: 700, cache_read_input_tokens: 0, output_tokens: 800, thinking_tokens: 250 });
  assert.strictEqual(run.api_calls, 1);
  assert.ok(Math.abs(run.spent_usd - S.actualUsd(msg.usage)) < 1e-12);
  assert.strictEqual(run.publishable, false);
  const sheet = fs.readFileSync(path.join(f.dir, 'review.md'), 'utf8');
  assert.ok(sheet.includes('UNVERIFIED')); assert.ok(sheet.includes('output 800 (of which thinking 250)'));
});

test('execute: hard call limit, failed calls count and are not retried', async () => {
  const f = pilotFixture();
  const plan = await P.prepare({ snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, outDir: f.dir, fetchImpl: f.fetchImpl, pauseMs: 0, log: () => {} });
  const c = fakeClient([okMessage()]);
  const r = await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: path.join(f.dir, 'limit'), client: c, maxCalls: 0, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(c.calls.length, 0); assert.strictEqual(r.results[0].outcome, 'skipped_call_limit');
  const c2 = fakeClient([Object.assign(new Error('overloaded'), { status: 529 }), okMessage()]);
  const r2 = await P.execute({ planFile: path.join(f.dir, 'plan.json'), approve: plan.plan_sha256, outDir: path.join(f.dir, 'noretry'), client: c2, snapshotFile: f.snapshotFile, selectionFile: f.selectionFile, log: () => {} });
  assert.strictEqual(c2.calls.length, 1, 'the failed call is not repeated'); assert.strictEqual(r2.results[0].outcome, 'api_error'); assert.strictEqual(r2.api_calls, 1);
  assert.ok(/maxRetries: 0/.test(fs.readFileSync(path.join(__dirname, 'ca-news-summaries-pilot.cjs'), 'utf8')));
});

test('tally: every pilot output needs a complete manual review', () => {
  const dir = tmp();
  const rows = P.reviewTemplate([{ route: 'ai', item_id: 'a', outcome: 'summary_checks_passed' }, { route: 'ai', item_id: 'b', outcome: 'fallback_no_summary' }]);
  Object.assign(rows[0], { reviewer: 'JR', decision: 'approve', factual_accuracy: 'ok', neutrality: 'ok', omissions: 'issue', legal_status: 'ok', personal_details: 'ok' });
  fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(rows));
  const t = P.tally(path.join(dir, 'r.json'));
  assert.deepStrictEqual(t.incomplete, ['b']); assert.strictEqual(t.issues.omissions, 1); assert.deepStrictEqual(t.decisions, { approve: 1, pending: 1 });
});

// ---- optional: the reviewed design examples against their real official sources (local review files only) ------

const DESIGN = path.join(__dirname, '..', '.claude', 'news-summaries-design-2026-12-13');
test('design examples (real sources, if present locally) pass the stricter per-sentence checks', () => {
  if (!fs.existsSync(path.join(DESIGN, 'examples.json'))) return 'skipped';
  const ex = JSON.parse(fs.readFileSync(path.join(DESIGN, 'examples.json'), 'utf8')).examples;
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude', 'news-review-2026-12-13', 'official-news-proposed.json'), 'utf8'));
  for (const e of ex) {
    const item = snap.items.find((i) => i.id === e.item_id);
    const src = fs.readFileSync(path.join(DESIGN, 'sources', `${e.item_id}.txt`), 'utf8');
    // The design examples have one passage list per summary; give every sentence the full list (looser than the pilot).
    const sentences = e.summary.split(/(?<=\.)\s+(?=[A-Z])/).map((t) => ({ text: t, support: e.support }));
    const r = S.verify({ status: e.status, insufficient_source: false, sentences }, { item, sourceText: src });
    // The design examples predate the v2 four-sentence cap (and are split heuristically here), so that one rule is excluded.
    const hard = r.hard.filter((h) => !/sentences \(maximum/.test(h));
    assert.deepStrictEqual(hard, [], `${e.item_id}: ${hard.join(' | ')}`);
  }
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
