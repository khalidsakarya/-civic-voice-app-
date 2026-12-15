#!/usr/bin/env node
/**
 * PILOT: AI summaries of official Canadian news items. Local files only; never writes to Firestore (this script does
 * not load firebase-admin) and never modifies the official record news_alerts/ca-official-news.
 *
 *   prepare  (default) Fetch the full official text of the selected items (official hosts, read-only), remove contact
 *            details, hash, build the exact API requests and the Gazette digests, and write a plan + read-only report.
 *            No API key is read and no AI API is called.
 *   execute  --plan <plan.json> --approve <plan sha256>
 *            Sends the planned requests to the Anthropic API, within the hard spending cap, verifies every output and
 *            writes results, a manual review sheet and the PROPOSED summaries document (local JSON, not imported).
 *            Requires a separate approval: the plan hash must be given explicitly.
 *   tally    --review <manual-review.json>   Checks that every pilot output has a complete manual review.
 *
 * Usage: node engine/ca-news-summaries-pilot.cjs [prepare|execute|tally] [--snapshot f] [--out dir] ...
 * See docs/ca-news-summaries-pilot.md.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const S = require('./lib/ca-news-summaries.cjs');
const N = require('./lib/canada-official-news.cjs');

const ROOT = path.join(__dirname, '..');
const SELECTION = path.join(__dirname, 'data', 'ca-news-summaries-pilot-selection.json');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const planSha = (plan) => S.sha(JSON.stringify(canonical({ ...plan, plan_sha256: undefined })));
const usd = (x) => `$${x.toFixed(4)}`;
const writeJson = (f, o) => fs.writeFileSync(f, `${JSON.stringify(o, null, 2)}\n`);

function args(argv) {
  const a = { cmd: 'prepare' };
  const rest = argv.slice(2);
  if (rest[0] && !rest[0].startsWith('--')) a.cmd = rest.shift();
  for (let i = 0; i < rest.length; i += 1) {
    const k = rest[i].replace(/^--/, '');
    a[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[(i += 1)] : true;
  }
  return a;
}

function loadSnapshot(file, selection) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const hash = N.contentHash(doc);
  if (hash !== selection.snapshot_content_sha256) throw new Error(`snapshot content hash ${hash.slice(0, 16)}… does not match the selection (${selection.snapshot_content_sha256.slice(0, 16)}…)`);
  return doc;
}

// ---- prepare -------------------------------------------------------------------------------------------------------

async function prepare({ snapshotFile, outDir, selectionFile = SELECTION, now = new Date(), fetchImpl = globalThis.fetch, pauseMs = 1500, log = console.log }) {
  const selection = JSON.parse(fs.readFileSync(selectionFile, 'utf8'));
  const doc = loadSnapshot(snapshotFile, selection);
  const byId = new Map(doc.items.map((i) => [i.id, i]));
  const chosen = [...selection.ai.map((s) => ({ ...s, want: 'ai' })), ...selection.digest.map((s) => ({ ...s, want: 'digest' }))];
  if (selection.ai.length > S.PILOT.max_items) throw new Error(`selection has ${selection.ai.length} AI items (pilot maximum ${S.PILOT.max_items})`);
  const pause = () => new Promise((r) => setTimeout(r, pauseMs));

  const pmoItems = chosen.map((c) => byId.get(c.id)).filter((i) => i && i.source === 'pmo');
  let pmoBodies = new Map();
  if (pmoItems.length) {
    const since = pmoItems.map((i) => i.published_date).sort()[0];
    const sinceDate = new Date(Date.parse(`${since}T00:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10);
    ({ byPath: pmoBodies } = await S.fetchPmoBodies({ sinceDate, fetchImpl, pause }));
  }

  const entries = [];
  for (const c of chosen) {
    const item = byId.get(c.id);
    if (!item) throw new Error(`${c.id} is not in the snapshot`);
    const route = S.route(item);
    if (route !== c.want) throw new Error(`${c.id}: selection says ${c.want} but the item routes to ${route}`);
    if (item.source !== 'pmo') await pause();
    const retrievedAt = new Date().toISOString();
    const src = await S.fetchSource(item, { fetchImpl, pmoBodies });
    const e = { item_id: item.id, category: c.category, why: c.why, route, kind: item.kind, source: item.source, source_url: item.url, source_retrieved_at: retrievedAt };
    if (src.error) { entries.push({ ...e, status: 'no_full_text', reason: src.error }); log(`  ${item.id}: no full text (${src.error})`); continue; }
    e.channel = src.channel;
    e.removed = src.removed;
    e.source_words = S.words(src.text).length;
    e.source_sha256 = S.sourceHash(src.text);
    if (route === 'digest') {
      e.digest = src.digest || null;
      e.status = e.digest && e.digest.sections.length ? 'digest_ready' : 'no_digest';
    } else if (e.source_words < S.MIN_SOURCE_WORDS) {
      e.status = 'no_full_text';
      e.reason = `only ${e.source_words} words of source text (minimum ${S.MIN_SOURCE_WORDS})`;
    } else {
      e.status = 'ready';
      e.source_text = src.text;
      e.cache_key = S.cacheKey(e.source_sha256);
      e.request = S.buildRequest(item, src.text);
      e.estimated_input_tokens = S.estimateTokens(JSON.stringify(e.request.system) + JSON.stringify(e.request.messages));
      e.worst_case_usd = S.worstCaseUsd(e.request);
    }
    entries.push(e);
    log(`  ${item.id}: ${e.status}${e.source_words ? ` (${e.source_words} words${e.worst_case_usd ? `, worst case ${usd(e.worst_case_usd)}` : ''})` : ''}`);
  }

  const ready = entries.filter((e) => e.status === 'ready');
  const plan = {
    kind: 'ca_news_summaries_pilot_plan',
    created_at: now.toISOString(),
    snapshot_content_sha256: selection.snapshot_content_sha256,
    model: S.MODEL, prompt_version: S.PROMPT_VERSION, checks_version: S.CHECKS_VERSION, cap_usd: S.PILOT.cap_usd,
    worst_case_total_usd: ready.reduce((s, e) => s + e.worst_case_usd, 0),
    counts: { ai_ready: ready.length, no_full_text: entries.filter((e) => e.status === 'no_full_text').length, digests: entries.filter((e) => e.status === 'digest_ready').length, no_digest: entries.filter((e) => e.status === 'no_digest').length },
    entries,
  };
  if (plan.worst_case_total_usd > plan.cap_usd) throw new Error(`worst case ${usd(plan.worst_case_total_usd)} exceeds the ${usd(plan.cap_usd)} cap`);
  plan.plan_sha256 = planSha(plan);
  fs.mkdirSync(outDir, { recursive: true });
  writeJson(path.join(outDir, 'plan.json'), plan);
  // The exact cleaned official text each request contains, for reviewers to inspect locally (not committed).
  fs.mkdirSync(path.join(outDir, 'sources'), { recursive: true });
  for (const e of entries.filter((x) => x.source_text)) fs.writeFileSync(path.join(outDir, 'sources', `${e.item_id}.txt`), `${e.source_text}\n`);
  fs.writeFileSync(path.join(outDir, 'plan-report.md'), planReport(plan, byId));
  return plan;
}

function planReport(plan, byId) {
  const L = [];
  L.push('# AI summaries pilot: plan (read-only; no AI API called)', '');
  L.push(`- Plan SHA-256: \`${plan.plan_sha256}\``, `- Created: ${plan.created_at}`, `- Model: \`${plan.model.id}\` (effort ${plan.model.effort}, max_tokens ${plan.model.max_tokens}); prices checked ${plan.model.prices_checked}: $${plan.model.price.input}/$${plan.model.price.output} per million input/output tokens`);
  L.push(`- Prompt ${plan.prompt_version}; checks ${plan.checks_version}`, `- Hard cap ${usd(plan.cap_usd)}; worst case for all ready items ${usd(plan.worst_case_total_usd)} (input over-estimated at 2.5 characters per token and billed as cache writes; every allowed output token billed). These are upper bounds, not measured costs.`);
  L.push(`- Ready for AI: ${plan.counts.ai_ready}; no full text: ${plan.counts.no_full_text}; Gazette digests (no AI): ${plan.counts.digests}`, '');
  L.push('| Item | Category | Route | Status | Source words | Removed before sending | Worst case |', '|---|---|---|---|---|---|---|');
  for (const e of plan.entries) {
    const r = e.removed ? Object.entries(e.removed).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing' : '';
    L.push(`| ${e.item_id} | ${e.category} | ${e.route} | ${e.status}${e.reason ? ` (${e.reason})` : ''} | ${e.source_words || ''} | ${r} | ${e.worst_case_usd ? usd(e.worst_case_usd) : ''} |`);
  }
  L.push('', '## Gazette issue contents (deterministic, no AI)', '');
  for (const e of plan.entries.filter((x) => x.digest)) {
    const it = byId.get(e.item_id);
    L.push(`**${it.title}** — ${e.digest.sections.map((s) => `${s.name} ${s.count}`).join(' · ')}`);
    if (e.digest.proposed_regulations.length) L.push(`- Proposed regulations: ${e.digest.proposed_regulations.join('; ')}`);
    if (e.digest.regulations.length) L.push(`- Regulations: ${e.digest.regulations.join('; ')}`);
    if ((e.digest.other_instruments || []).length) L.push(`- Other statutory instruments: ${e.digest.other_instruments.join('; ')}`);
    L.push('');
  }
  L.push('## Execution', '', 'Not run. Needs your separate approval of this plan hash and an API credential. The command would be:', '', '```', `node engine/ca-news-summaries-pilot.cjs execute --plan <this folder>/plan.json --approve ${plan.plan_sha256}`, '```', '');
  return `${L.join('\n')}\n`;
}

// ---- execute (separately approved only) ----------------------------------------------------------------------------

async function execute({ planFile, approve, outDir, client, snapshotFile, selectionFile = SELECTION, maxCalls = 18, now = new Date(), log = console.log }) {
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (!approve || approve !== plan.plan_sha256 || planSha(plan) !== plan.plan_sha256) throw new Error('refusing to execute: --approve must equal the plan SHA-256 and the plan must be unmodified');
  const ageH = (now - Date.parse(plan.created_at)) / 3600000;
  if (!(ageH >= 0 && ageH <= S.PILOT.plan_max_age_hours)) throw new Error(`refusing to execute: plan is ${ageH.toFixed(1)} h old (maximum ${S.PILOT.plan_max_age_hours} h); prepare a fresh one`);
  if (plan.model.id !== S.MODEL.id || plan.prompt_version !== S.PROMPT_VERSION) throw new Error('refusing to execute: plan was made for a different model or prompt version');
  const selection = JSON.parse(fs.readFileSync(selectionFile, 'utf8'));
  if (selection.snapshot_content_sha256 !== plan.snapshot_content_sha256) throw new Error('refusing to execute: plan was made from a different snapshot');
  const byId = new Map(loadSnapshot(snapshotFile, selection).items.map((i) => [i.id, i]));
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk'); // eslint-disable-line global-require
    // No automatic retries: a failed paid call is never repeated without a new approval. A project-specific variable
    // (CA_NEWS_SUMMARIES_ANTHROPIC_KEY) keeps this key separate from Claude Code's own ANTHROPIC_API_KEY sign-in;
    // without it the SDK's standard credential resolution applies. The key is never logged or written.
    const opts = { maxRetries: 0, timeout: 120000 };
    if (process.env.CA_NEWS_SUMMARIES_ANTHROPIC_KEY) opts.apiKey = process.env.CA_NEWS_SUMMARIES_ANTHROPIC_KEY;
    client = new (Anthropic.default || Anthropic)(opts);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const cacheFile = path.join(outDir, 'cache.json');
  const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
  let spent = 0;
  let calls = 0;
  const tokens = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0, thinking_tokens: 0 };
  const results = [];
  for (const e of plan.entries) {
    const item = byId.get(e.item_id);
    const base = { item_id: e.item_id, route: e.route, category: e.category, source_url: e.source_url, source_retrieved_at: e.source_retrieved_at, source_sha256: e.source_sha256, cache_key: e.cache_key };
    if (e.route === 'digest') { results.push({ ...base, outcome: e.status, digest: e.digest }); continue; }
    if (e.status !== 'ready') { results.push({ ...base, outcome: 'fallback_no_summary', reason: e.reason }); continue; }
    if (S.sourceHash(e.source_text) !== e.source_sha256) throw new Error(`${e.item_id}: source text does not match its hash`);
    // Only official text and the fixed prompt may leave this machine: the request must equal one rebuilt from the
    // official snapshot record and the hashed source text (no visitor, identity or app data can be added).
    if (JSON.stringify(canonical(S.buildRequest(item, e.source_text))) !== JSON.stringify(canonical(e.request))) throw new Error(`${e.item_id}: planned request differs from one rebuilt from official text`);

    let response = cache[e.cache_key];
    let cost = 0;
    let fromCache = !!response;
    if (!response) {
      if (calls >= maxCalls) { results.push({ ...base, outcome: 'skipped_call_limit', reason: `${maxCalls} API calls already made` }); log(`  ${e.item_id}: skipped (call limit)`); continue; }
      if (!S.withinCap(spent, e.worst_case_usd)) { results.push({ ...base, outcome: 'skipped_cap', reason: `spent ${usd(spent)}; next worst case ${usd(e.worst_case_usd)}` }); log(`  ${e.item_id}: skipped (cap)`); continue; }
      try {
        const msg = await client.messages.create(e.request);
        cost = S.actualUsd(msg.usage);
        response = { stop_reason: msg.stop_reason, stop_details: msg.stop_details || null, content: (msg.content || []).filter((b) => b.type === 'text'), usage: msg.usage, model: msg.model, id: msg.id, received_at: new Date().toISOString() };
        cache[e.cache_key] = response;
        writeJson(cacheFile, cache);
      } catch (err) {
        calls += 1;
        results.push({ ...base, outcome: 'api_error', reason: `${err.constructor && err.constructor.name}: ${err.status || ''} ${String(err.message).slice(0, 200)}` });
        log(`  ${e.item_id}: API error`);
        continue;
      }
      spent += cost;
      const u = response.usage || {};
      for (const k of ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']) tokens[k] += u[k] || 0;
      tokens.thinking_tokens += (u.output_tokens_details && u.output_tokens_details.thinking_tokens) || 0;
      calls += 1;
      fromCache = false;
    }
    const read = S.readResponse(response);
    if (read.error) { results.push({ ...base, outcome: 'fallback_no_summary', reason: read.error, cost_usd: cost, from_cache: fromCache }); continue; }
    const check = S.verify(read.output, { item, sourceText: e.source_text });
    const outcome = { pass: 'summary_checks_passed', review: 'summary_flagged_for_review', reject: 'fallback_no_summary', insufficient: 'insufficient_source_no_summary' }[check.verdict];
    results.push({ ...base, outcome, output: read.output, check, usage: response.usage, cost_usd: cost, from_cache: fromCache, generated_at: response.received_at });
    log(`  ${e.item_id}: ${outcome} (${check.words} words, ${usd(cost)})`);
  }

  const proposed = S.buildSummariesDoc(results, { generatedAt: now.toISOString() });
  const docErrors = S.validateSummariesDoc(proposed);
  const run = {
    kind: 'ca_news_summaries_pilot_results', plan_sha256: plan.plan_sha256, executed_at: now.toISOString(),
    model: S.MODEL.id, prompt_version: S.PROMPT_VERSION, checks_version: S.CHECKS_VERSION, prices_usd_per_mtok: S.MODEL.price,
    api_calls: calls, tokens, spent_usd: spent, cap_usd: S.PILOT.cap_usd,
    publishable: false, publication_rule: 'Nothing here may be published: summaries need passing checks AND an approved manual review, and import needs separate approval.',
    results, proposed_doc_errors: docErrors,
  };
  writeJson(path.join(outDir, 'results.json'), run);
  writeJson(path.join(outDir, `${S.SUMMARIES_DOC.id}.PROPOSED-NOT-IMPORTED.json`), proposed);
  writeJson(path.join(outDir, 'manual-review.json'), reviewTemplate(results));
  fs.writeFileSync(path.join(outDir, 'review.md'), reviewSheet(run, byId, plan));
  return run;
}

const REVIEW_QUESTIONS = ['factual_accuracy', 'neutrality', 'omissions', 'legal_status', 'personal_details'];
function reviewTemplate(results) {
  return results.filter((r) => r.route === 'ai').map((r) => ({
    item_id: r.item_id, automated_outcome: r.outcome, reviewer: null, reviewed_at: null,
    ...Object.fromEntries(REVIEW_QUESTIONS.map((q) => [q, null])), decision: null, notes: '',
  }));
}

function reviewSheet(run, byId, plan) {
  const L = ['# AI summaries pilot: manual review sheet', '', '**Every AI summary below is UNVERIFIED until a person approves it here. Nothing may be published from this file.**', '',
    `Plan \`${run.plan_sha256}\` · executed ${run.executed_at} · model \`${run.model}\` · prompt ${run.prompt_version} · checks ${run.checks_version}`,
    `API calls ${run.api_calls} · tokens: input ${run.tokens.input_tokens}, cache write ${run.tokens.cache_creation_input_tokens}, cache read ${run.tokens.cache_read_input_tokens}, output ${run.tokens.output_tokens} (of which thinking ${run.tokens.thinking_tokens}) · cost ${usd(run.spent_usd)} of ${usd(run.cap_usd)} (computed from the API's usage figures at the listed prices).`,
    'The exact official text sent for each item is in ./sources/<item id>.txt; the original page is linked under each title.', '',
    'For every item, record in manual-review.json: factual_accuracy, neutrality, omissions, legal_status, personal_details as "ok" or "issue", then decision "approve" | "revise" | "reject", with notes. Compare against the original page, not only the passages.', ''];
  for (const r of run.results) {
    const it = byId.get(r.item_id);
    const e = plan.entries.find((x) => x.item_id === r.item_id) || {};
    L.push(`## ${it.title}`, '', `Official record (unchanged): ${it.publisher} · ${it.published_date} · ${it.kind} · <${it.url}>${it.url_fr ? ` · French: <${it.url_fr}>` : ''}`);
    if (it.excerpt) L.push('', `> Official excerpt: ${it.excerpt}`);
    L.push('', `Category: ${r.category} · Outcome: **${r.outcome}**${r.reason ? ` (${r.reason})` : ''}${e.removed ? ` · removed before sending: ${JSON.stringify(e.removed)}` : ''}`);
    if (r.digest) L.push('', `Contents (no AI): ${r.digest.sections.map((s) => `${s.name} ${s.count}`).join(' · ')}`);
    if (r.output && !r.output.insufficient_source) {
      const mark = r.check && r.check.verdict === 'reject' ? '⛔ FAILED AUTOMATED CHECKS — NOT PUBLISHABLE' : '⚠️ UNVERIFIED — not reviewed by a person; not publishable until manual review approves it';
      L.push('', `**${mark}**`);
      L.push('', `**AI summary** (${S.STATUSES[r.output.status] ? S.STATUSES[r.output.status].label : r.output.status}; ${r.check.words} words): ${r.check.summary}`, '');
      r.output.sentences.forEach((s, i) => L.push(`${i + 1}. ${s.text}`, ...s.support.map((q) => `   - source: "${q}"`)));
    }
    if (r.check && (r.check.hard.length || r.check.soft.length)) L.push('', `Automated checks — rejected: ${r.check.hard.join('; ') || 'none'} · flagged: ${r.check.soft.join('; ') || 'none'}`);
    L.push('', `Manual: factual accuracy ☐ · neutrality ☐ · omissions ☐ · legal status ☐ · personal details ☐ · decision ☐`, '');
  }
  return `${L.join('\n')}\n`;
}

// ---- tally ---------------------------------------------------------------------------------------------------------

/**
 * Re-verifies saved model outputs with the current checks. Reads only local files: no API call, no cost.
 * Used to test new checks against real outputs from an earlier run (the outputs themselves do not change).
 */
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
function recheck({ planFile, resultsFile, snapshotFile, outFile }) {
  const plan = readJson(planFile);
  const run = readJson(resultsFile);
  const items = new Map(readJson(snapshotFile).items.map((i) => [i.id, i]));
  const entries = new Map(plan.entries.map((e) => [e.item_id, e]));
  const rows = [];
  for (const r of run.results) {
    if (!r.output) continue;
    const item = items.get(r.item_id);
    const e = entries.get(r.item_id);
    if (!item || !e || !e.source_text) throw new Error(`${r.item_id}: missing snapshot record or saved source text`);
    const now = S.verify(r.output, { item, sourceText: e.source_text });
    rows.push({ item_id: r.item_id, status: r.output.status, words: now.words, sentences: (r.output.sentences || []).length,
      before: { verdict: r.check && r.check.verdict, hard: (r.check && r.check.hard) || [] }, after: { verdict: now.verdict, hard: now.hard, soft: now.soft } });
  }
  const out = { kind: 'ca_news_summaries_recheck', checks_version: S.CHECKS_VERSION, rechecked_from: path.basename(resultsFile), plan_sha256: plan.plan_sha256, api_calls: 0, rows };
  if (outFile) writeJson(outFile, out);
  return out;
}

function tally(reviewFile) {
  const rows = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
  const incomplete = rows.filter((r) => !r.reviewer || !r.decision || REVIEW_QUESTIONS.some((q) => !['ok', 'issue'].includes(r[q])));
  const issues = Object.fromEntries(REVIEW_QUESTIONS.map((q) => [q, rows.filter((r) => r[q] === 'issue').length]));
  const decisions = rows.reduce((m, r) => ((m[r.decision || 'pending'] = (m[r.decision || 'pending'] || 0) + 1), m), {});
  return { total: rows.length, incomplete: incomplete.map((r) => r.item_id), issues, decisions };
}

async function main() {
  const a = args(process.argv);
  const snapshotFile = path.resolve(ROOT, a.snapshot || JSON.parse(fs.readFileSync(SELECTION, 'utf8')).snapshot_file);
  const stamp = new Date().toISOString().slice(0, 10);
  const outDir = path.resolve(ROOT, a.out || path.join('engine', 'reports', 'ca-news-summaries-pilot', stamp));
  if (a.cmd === 'prepare') {
    console.log('Preparing pilot plan (official sources only; no AI API call; no Firestore access)…');
    const plan = await prepare({ snapshotFile, outDir });
    console.log(`\nReady ${plan.counts.ai_ready}, no full text ${plan.counts.no_full_text}, digests ${plan.counts.digests}. Worst case ${usd(plan.worst_case_total_usd)} (cap ${usd(plan.cap_usd)}).`);
    console.log(`Plan: ${path.relative(ROOT, path.join(outDir, 'plan.json'))}\nPlan SHA-256: ${plan.plan_sha256}`);
  } else if (a.cmd === 'execute') {
    if (!a.plan || !a.approve) throw new Error('execute needs --plan <plan.json> --approve <plan sha256>');
    const run = await execute({ planFile: path.resolve(ROOT, a.plan), approve: a.approve, outDir: path.dirname(path.resolve(ROOT, a.plan)), snapshotFile, maxCalls: Number(a['max-calls'] || 18) });
    console.log(`\nSpent ${usd(run.spent_usd)} of ${usd(run.cap_usd)}. Results, review sheet and the PROPOSED (not imported) summaries document are in ${path.relative(ROOT, path.dirname(path.resolve(ROOT, a.plan)))}.`);
  } else if (a.cmd === 'recheck') {
    if (!a.plan || !a.results) throw new Error('recheck needs --plan <plan.json> --results <results.json>');
    const out = recheck({ planFile: path.resolve(ROOT, a.plan), resultsFile: path.resolve(ROOT, a.results), snapshotFile, outFile: a.write ? path.resolve(ROOT, a.write) : null });
    for (const r of out.rows) console.log(`${r.item_id.padEnd(34)} ${String(r.before.verdict).padEnd(7)} → ${r.after.verdict.padEnd(7)} ${r.after.hard.join(' | ').slice(0, 300)}`);
  } else if (a.cmd === 'tally') {
    console.log(JSON.stringify(tally(path.resolve(ROOT, a.review)), null, 2));
  } else {
    throw new Error(`unknown command ${a.cmd}`);
  }
}

if (require.main === module) main().catch((err) => { console.error(`ERROR: ${err.message}`); process.exit(1); });

module.exports = { prepare, execute, recheck, tally, planSha, reviewTemplate, REVIEW_QUESTIONS };
