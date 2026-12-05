/**
 * READ-ONLY run: fetch the official LEGISinfo bills for one parliament-session, normalise and validate them
 * deterministically (no AI), compare them with what Firestore currently holds, and write a review package.
 *
 *   node engine/canada-legisinfo-ingest.cjs --report-dir=<dir> [--session=45-1] [--no-firestore | --admin-read] [--detail-delay-ms=200]
 *
 * It NEVER writes to Firestore: it uses no credentials and no Admin SDK. The comparison reads the public `bills` and
 * `vote_counts` collections through Firestore's public REST API, exactly as the website does. The proposal it produces is
 * applied (only after review and explicit approval) by engine/canada-legisinfo-write.cjs.
 *
 * Output files in --report-dir (public data only):
 *   legisinfo-proposed-docs.json   the exact documents that WOULD be created (what the writer consumes)
 *   legisinfo-comparison.json      per-document classification against Firestore, seeded-bill contradictions, vote ids
 *   legisinfo-run-summary.md       human summary with the plan hash to approve
 */

'use strict';

const fs = require('fs');
const path = require('path');
const L = require('./lib/legisinfo.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const USER_AGENT = 'CivicVoiceCanada-ingest/1.0';
const FIRESTORE_REST = 'https://firestore.googleapis.com/v1/projects/civic-voice-5ea94/databases/(default)/documents';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET JSON with up to 3 bounded attempts for transient failures (network, timeout, 429, 5xx). */
async function getJson(url, { fetchImpl = fetch, attempts = 3, timeoutMs = 60000, backoffMs = 1000 } = {}) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      const transient = err.transient || err.name === 'TimeoutError' || err.name === 'TypeError' || /fetch failed|ECONN|ETIMEDOUT/i.test(String(err.message));
      if (!transient || i === attempts) break;
      await sleep(backoffMs * i);
    }
  }
  throw new Error(`${url} failed: ${lastErr && lastErr.message}`);
}

async function fetchOfficial({ session, fetchImpl, detailDelayMs = 200, concurrency = 4, minBills = 20, log = () => {} }) {
  const rows = await getJson(L.listUrl(session), { fetchImpl });
  const feedErrors = L.validateFeed(rows, { session, minBills });
  if (feedErrors.length) throw new Error(`The official list feed failed validation: ${feedErrors.slice(0, 5).join('; ')}${feedErrors.length > 5 ? ` (+${feedErrors.length - 5} more)` : ''}`);
  const details = new Map();
  const failures = new Map();
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const row = rows[next++];
      try {
        const body = await getJson(L.billDetailUrl(session, row.NumberCode), { fetchImpl });
        details.set(row.NumberCode, Array.isArray(body) ? body[0] : body);
      } catch (err) {
        failures.set(row.NumberCode, err.message);
      }
      if (detailDelayMs) await sleep(detailDelayMs);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  log(`fetched ${rows.length} list rows, ${details.size} detail records, ${failures.size} detail failures`);
  return { rows, details, failures };
}

/** Builds the proposal. A bill whose detail record is missing or does not match is rejected, never guessed. */
function buildProposal({ rows, details, failures = new Map(), session, retrievedAt }) {
  const docs = [];
  const rejected = [];
  const warnings = [];
  for (const row of rows) {
    const detail = details.get(row.NumberCode) || null;
    const mismatch = L.detailMatchesRow(row, detail);
    if (mismatch.length) {
      rejected.push({ billNumber: row.NumberCode, reasons: [...mismatch, ...(failures.has(row.NumberCode) ? [failures.get(row.NumberCode)] : [])] });
      continue;
    }
    const doc = L.normalizeBill(row, detail, { session, retrievedAt });
    const { errors, warnings: w } = L.validateBillDoc(doc, { session });
    if (errors.length) { rejected.push({ billNumber: row.NumberCode, reasons: errors }); continue; }
    w.forEach((m) => warnings.push({ billNumber: row.NumberCode, message: m }));
    docs.push(doc);
  }
  docs.sort((a, b) => a.id.localeCompare(b.id));
  return { docs, rejected, warnings };
}

// ── Firestore: public, read-only REST ────────────────────────────────────────────────────────────────

function decodeValue(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decodeValue(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  return null;
}
const decodeDoc = (d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decodeValue(v)])) });

/**
 * Read-only Admin SDK variant of the two reads above, for use AFTER the proposed Firestore rules are deployed (they
 * deliberately refuse public queries for legacy Canadian bills). Reads only: get/query calls, no write method is used.
 * Requires GOOGLE_APPLICATION_CREDENTIALS; the project guard runs before the first read.
 */
async function readViaAdmin({ getDb, verifyProject }) {
  const db = getDb();
  if (!db) throw new Error('--admin-read needs Firebase credentials (GOOGLE_APPLICATION_CREDENTIALS).');
  await verifyProject();
  const bills = (await db.collection('bills').where('jurisdiction', '==', 'CA').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const votes = (await db.collection('vote_counts').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return { storedBills: bills, voteCounts: votes };
}

async function readCanadianBills(fetchImpl = fetch) {
  const res = await fetchImpl(`${FIRESTORE_REST}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'bills' }], where: { fieldFilter: { field: { fieldPath: 'jurisdiction' }, op: 'EQUAL', value: { stringValue: 'CA' } } }, limit: 1000 } }),
  });
  if (res.status === 403) throw new Error('Firestore refused the public read of Canadian bills (the restrictive rules may be deployed). Re-run with --admin-read to compare with read-only Admin credentials.');
  if (!res.ok) throw new Error(`Firestore read failed: HTTP ${res.status}`);
  return (await res.json()).filter((r) => r.document).map((r) => decodeDoc(r.document));
}

async function readVoteCounts(fetchImpl = fetch) {
  const out = [];
  let token = '';
  do {
    const res = await fetchImpl(`${FIRESTORE_REST}/vote_counts?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    if (!res.ok) throw new Error(`Firestore read failed: HTTP ${res.status}`);
    const body = await res.json();
    (body.documents || []).forEach((d) => out.push(decodeDoc(d)));
    token = body.nextPageToken || '';
  } while (token);
  return out;
}

// ── Comparison ───────────────────────────────────────────────────────────────────────────────────────

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Fields whose old and new values are shown in change reports. */
const REPORTED_BILL_FIELDS = ['status', 'statusCategory', 'latestStage', 'latestStageDate', 'royalAssentDate', 'title', 'sponsor'];

function compare({ docs, rows, storedBills, voteCounts }) {
  const byId = new Map(storedBills.map((b) => [b.id, b]));
  const officialByNumber = new Map(rows.map((r) => [r.NumberCode, r]));
  const officialByLegisId = new Map(rows.map((r) => [r.Id, r]));

  const proposed = { create: [], unchanged: [], update: [], conflicts: [] };
  for (const doc of docs) {
    const existing = byId.get(doc.id);
    if (!existing) proposed.create.push(doc.id);
    else if (existing.officialSource !== L.OFFICIAL_SOURCE) proposed.conflicts.push({ id: doc.id, reason: 'a document with this id already exists and is not a LEGISinfo record' });
    else {
      const changed = L.changedFields(existing, doc);
      if (changed.length) {
        // old -> new values for the fields a reader cares about (status updates in particular)
        const fieldChanges = Object.fromEntries(changed.filter((f) => REPORTED_BILL_FIELDS.includes(f)).map((f) => [f, { from: existing[f] ?? null, to: doc[f] ?? null }]));
        proposed.update.push({ id: doc.id, billNumber: doc.billNumber, changedFields: changed, fieldChanges });
      } else proposed.unchanged.push(doc.id);
    }
  }
  // Official records already stored but no longer in the source feed: reported only, never deleted.
  const proposedIds = new Set(docs.map((d) => d.id));
  proposed.removedFromSource = storedBills
    .filter((b) => b.officialSource === L.OFFICIAL_SOURCE && !proposedIds.has(b.id))
    .map((b) => ({ id: b.id, billNumber: b.billNumber || null, title: b.title || null }));

  const seeded = storedBills.filter((b) => /^ca-bill-/i.test(b.id)).map((b) => {
    const official = officialByNumber.get(b.sourceId);
    const titleMatches = !!official && [official.ShortTitleEn, official.LongTitleEn].some((t) => t && norm(t) === norm(b.title));
    return {
      id: b.id, billNumber: b.sourceId, storedTitle: b.title, storedStatus: b.status,
      officialCounterpart: official ? { id: L.docIdFor(`${official.ParliamentNumber}-${official.SessionNumber}`, official.NumberCode), title: official.ShortTitleEn || official.LongTitleEn, status: official.StatusNameEn } : null,
      titleMatchesOfficial: titleMatches,
      statusMatchesOfficial: !!official && norm(b.status) === norm(official.StatusNameEn),
    };
  });

  const legacy = storedBills.filter((b) => !/^ca-bill-/i.test(b.id) && b.officialSource !== L.OFFICIAL_SOURCE).map((b) => {
    const officialById = officialByLegisId.get(Number(b.id));
    return {
      id: b.id, sourceId: b.sourceId || null, title: b.title || null, introducedDate: b.introducedDate || null,
      hasGeneratedAnalysis: ['predictedOutcome', 'citizenImpactScore', 'argumentsFor', 'argumentsAgainst', 'plainLanguageSummary', 'analysis'].some((k) => k in b),
      class: officialById ? `same LEGISinfo bill as ${officialById.NumberCode} in the requested session` : 'other parliament or non-bill record',
    };
  });

  const existingVoteIds = new Set(voteCounts.map((v) => v.id));
  const seededVoteIds = seeded.map((s) => L.voteIdForDoc(s.id));
  const votes = {
    caBillVoteCountDocs: voteCounts.filter((v) => v.id.startsWith('ca-bill:')).map((v) => ({ id: v.id, support: v.support || 0, concerned: v.concerned || 0, oppose: v.oppose || 0 })),
    seededVoteIds,
    seededVoteIdsWithCounts: seededVoteIds.filter((id) => existingVoteIds.has(id)),
    proposedVoteIdCollisions: docs.map((d) => L.voteIdForDoc(d.id)).filter((id) => existingVoteIds.has(id)),
    proposedVoteIdsSeededCollisions: docs.map((d) => L.voteIdForDoc(d.id)).filter((id) => seededVoteIds.includes(id)),
  };
  return { proposed, seeded, legacy, votes };
}

// ── Reports ──────────────────────────────────────────────────────────────────────────────────────────

function summaryMarkdown({ session, docs, rejected, warnings, comparison, planSha, firestoreRead }) {
  const lines = [];
  const p = comparison && comparison.proposed;
  lines.push(`# LEGISinfo ${session} read-only run`, '');
  lines.push(`Source: ${L.listUrl(session)} (+ per-bill JSON). Deterministic: no AI. Nothing was written to Firestore.`, '');
  lines.push(`- Official bills fetched and valid: **${docs.length}**; rejected: **${rejected.length}**; warnings: ${warnings.length}`);
  lines.push(`- Plan hash (approve this exact value to apply): \`${planSha}\``);
  if (comparison) {
    lines.push(`- Against Firestore: create **${p.create.length}**, update **${p.update.length}**, unchanged **${p.unchanged.length}**, id conflicts **${p.conflicts.length}**`);
    lines.push(`- Seeded \`ca-bill-*\` documents: ${comparison.seeded.length}; whose title contradicts the official bill of the same number: **${comparison.seeded.filter((s) => !s.titleMatchesOfficial).length}**`);
    lines.push(`- Other Canadian bill documents (legacy, kept and hidden): ${comparison.legacy.length}`);
    lines.push(`- Existing \`ca-bill:\` vote_counts documents: ${comparison.votes.caBillVoteCountDocs.length}; proposed vote ids colliding with existing ones: **${comparison.votes.proposedVoteIdCollisions.length}**`);
  } else {
    lines.push(`- Firestore comparison skipped (${firestoreRead}).`);
  }
  if (rejected.length) { lines.push('', '## Rejected bills (never written)'); rejected.slice(0, 50).forEach((r) => lines.push(`- ${r.billNumber}: ${r.reasons.join('; ')}`)); }
  lines.push('', 'No document is deleted or modified by this proposal other than creating/updating the `legisinfo-*` ids listed in legisinfo-proposed-docs.json.');
  return lines.join('\n') + '\n';
}

async function run({ session = '45-1', reportDir, noFirestore = false, adminRead = false, adminDeps = null, detailDelayMs = 200, minBills = 20, fetchImpl = fetch, now = () => new Date(), log = console.log } = {}) {
  if (!reportDir) throw new Error('reportDir is required');
  L.parseSession(session);
  const retrievedAt = now().toISOString();
  const { rows, details, failures } = await fetchOfficial({ session, fetchImpl, detailDelayMs, minBills, log });
  const { docs, rejected, warnings } = buildProposal({ rows, details, failures, session, retrievedAt });
  const planSha = L.planHash(docs);

  let comparison = null;
  let firestoreRead = 'disabled by --no-firestore';
  if (!noFirestore) {
    let storedBills; let voteCounts;
    if (adminRead) {
      const deps = adminDeps || { getDb: require('./firebase-admin-init.cjs').tryGetFirestore, verifyProject: require('./lib/firestore-project-guard.cjs').verifyFirestoreProject };
      ({ storedBills, voteCounts } = await readViaAdmin(deps));
    } else {
      [storedBills, voteCounts] = await Promise.all([readCanadianBills(fetchImpl), readVoteCounts(fetchImpl)]);
    }
    comparison = compare({ docs, rows, storedBills, voteCounts });
    firestoreRead = adminRead ? 'ok (read-only Admin credentials)' : 'ok (public read)';
  }

  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'legisinfo-proposed-docs.json'), JSON.stringify({ session, retrievedAt, planSha256: planSha, rejectedCount: rejected.length, docs }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'legisinfo-comparison.json'), JSON.stringify({ session, retrievedAt, planSha256: planSha, rejected, warnings, comparison }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'legisinfo-run-summary.md'), summaryMarkdown({ session, docs, rejected, warnings, comparison, planSha, firestoreRead }));
  log(`valid ${docs.length}, rejected ${rejected.length}, warnings ${warnings.length}; plan sha256 ${planSha}`);
  return { docs, rejected, warnings, comparison, planSha };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--no-firestore', '--admin-read'], values: ['--report-dir', '--session', '--detail-delay-ms'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required so reports are never written into engine/reports. Nothing was run.');
  return { reportDir: values['--report-dir'], session: values['--session'] || '45-1', noFirestore: flags.has('--no-firestore'), adminRead: flags.has('--admin-read'), detailDelayMs: values['--detail-delay-ms'] ? Number(values['--detail-delay-ms']) : 200 };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[legisinfo-ingest] ${err.message}`); process.exit(1); }
  run(args).then((r) => process.exit(r.rejected.length ? 2 : 0)).catch((err) => { console.error('[legisinfo-ingest] fatal:', err.message); process.exit(1); });
}

module.exports = { readViaAdmin, getJson, fetchOfficial, buildProposal, readCanadianBills, readVoteCounts, decodeDoc, compare, run, parseArgs };
