/**
 * READ-ONLY run: download the official Senate of Canada roster (list + each senator's official page for the stable
 * senatorId), normalise and validate it deterministically, compare it with Firestore and write a review package.
 * It NEVER writes to Firestore.
 *
 *   node engine/canada-senate-roster-ingest.cjs --report-dir=<dir> [--admin-read]
 *
 * Firestore is read through the public REST API (Canadian `members` documents and vote counters). `--admin-read` uses
 * read-only Admin credentials instead and also reads the `politicianId` field of `citizen_votes`, so every existing vote
 * identifier is checked against the proposed `ca-senator:<senatorId>` identifiers. The proposal is applied, only after
 * review and explicit approval of its plan hash, by engine/canada-senate-roster-write.cjs.
 *
 * Senators no longer on the official list are never deleted: the plan proposes only `status: 'former'` for them.
 *
 * Output (public data and vote-identifier counts only): senate-roster-proposed-docs.json, senate-roster-comparison.json,
 * senate-roster-run-summary.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const S = require('./lib/senate-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const mpIngest = require('./canada-mp-roster-ingest.cjs'); // shared read-only Firestore REST reader (members + vote_counts)

const USER_AGENT = 'CivicVoiceCanada-ingest/1.0';
const PROFILE_DELAY_MS = 750; // polite pacing: ~95 page requests per run

async function fetchText(url, fetchImpl = fetch) {
  let last;
  for (let i = 1; i <= 3; i += 1) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' } });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      last = err;
      if (!err.transient && !/fetch failed|ECONN|ETIMEDOUT/i.test(String(err.message)) && err.name !== 'TypeError') break;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw new Error(`official Senate download failed (${url}): ${last && last.message}`);
}

const fetchRosterHtml = (fetchImpl = fetch) => fetchText(S.ROSTER_URL, fetchImpl);

/**
 * Parse the list, read each senator's official page for the senatorId, normalise and validate. Throws if the roster as a
 * whole is unfit or any senator page cannot be read (no partial plans).
 */
async function buildProposal({ html, retrievedAt, fetchImpl = fetch, delayMs = PROFILE_DELAY_MS, today }) {
  const { rows, groups } = S.parseRosterHtml(html);
  const docs = [];
  const rejected = [];
  const warnings = [];
  for (const row of rows) {
    let senatorId = null;
    const pre = [];
    if (row.slug && S.SLUG_RE.test(row.slug)) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const page = await fetchText(S.PROFILE_URL(row.slug), fetchImpl);
      senatorId = S.parseSenatorId(page);
      const n = S.splitListName(row.listName || '');
      if (n && !S.fold(S.profileTitle(page)).includes(S.fold(n.lastName))) pre.push(`the senator page title "${S.profileTitle(page)}" does not name ${n.lastName}`);
    }
    const { doc, errors } = S.normalizeSenator(row, { senatorId, groups, retrievedAt });
    const all = [...pre, ...errors];
    if (!all.length) {
      const v = S.validateSenatorDoc(doc, { today });
      all.push(...v.errors);
      v.warnings.forEach((message) => warnings.push({ slug: row.slug, message }));
    }
    if (all.length) rejected.push({ slug: row.slug, listName: row.listName, reasons: all });
    else docs.push(doc);
  }
  const rosterErrors = S.validateRoster(rows, docs);
  if (rosterErrors.length) throw new Error(`The official Senate roster failed validation: ${rosterErrors.slice(0, 5).join('; ')}`);
  docs.sort((a, b) => a.senatorId - b.senatorId);
  return { rows, groups, docs, rejected, warnings };
}

// ── Firestore reads (read-only) ──────────────────────────────────────────────────────────────────────

/** Read-only Admin variant: project guard first, get() calls only, one field of citizen_votes. */
async function readViaAdmin({ getDb, verifyProject }) {
  const db = getDb();
  if (!db) throw new Error('--admin-read needs Firebase credentials.');
  await verifyProject();
  const members = (await db.collection('members').where('jurisdiction', '==', 'CA').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const voteCountIds = (await db.collection('vote_counts').get()).docs.map((d) => d.id);
  const cv = (await db.collection('citizen_votes').select('politicianId').get()).docs.map((d) => d.data().politicianId);
  const citizenVoteIds = cv.reduce((a, id) => { a[id] = (a[id] || 0) + 1; return a; }, {});
  return { members, voteCountIds, citizenVoteIds };
}

// ── Comparison ───────────────────────────────────────────────────────────────────────────────────────

/** Fields whose old and new values are shown in change reports. voteId is not listed: it never changes. */
const REPORTED_FIELDS = ['name', 'slug', 'province', 'affiliation', 'nominationDate', 'retirementDate', 'advisedBy', 'postNominal', 'status'];

function compare({ docs, members, voteCountIds, citizenVoteIds }) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const proposed = { create: [], update: [], unchanged: [], conflicts: [] };
  for (const d of docs) {
    const ex = byId.get(d.id);
    if (!ex) proposed.create.push(d.id);
    else if (ex.officialSource !== S.OFFICIAL_SOURCE) proposed.conflicts.push({ id: d.id, reason: 'existing document is not an official Senate record' });
    else if (ex.voteId && ex.voteId !== d.voteId) proposed.conflicts.push({ id: d.id, reason: `existing voteId ${ex.voteId} differs; voteIds never change` });
    else {
      const changed = S.changedFields(ex, d);
      if (changed.length) {
        const fieldChanges = Object.fromEntries(changed.filter((f) => REPORTED_FIELDS.includes(f)).map((f) => [f, { from: ex[f] ?? null, to: d[f] ?? null }]));
        proposed.update.push({ id: d.id, name: d.name, changedFields: changed, fieldChanges });
      } else proposed.unchanged.push(d.id);
    }
  }
  // Official records stored but no longer on the list (retirement, resignation, death): kept; only status -> 'former'.
  const listed = new Set(docs.map((d) => d.id));
  const storedOfficial = members.filter((m) => m.officialSource === S.OFFICIAL_SOURCE);
  const departures = storedOfficial.filter((m) => !listed.has(m.id) && m.status !== 'former').map(S.departureEntry);
  const alreadyFormer = storedOfficial.filter((m) => !listed.has(m.id) && m.status === 'former').map((m) => m.id);

  // Vote identifiers: every proposed voteId must be new or already this senator's; none may equal another member's voteId.
  const otherMemberVoteIds = new Map(members.filter((m) => m.voteId && !(m.officialSource === S.OFFICIAL_SOURCE && listed.has(m.id))).map((m) => [m.voteId, m.id]));
  const collisions = docs.filter((d) => otherMemberVoteIds.has(d.voteId) && otherMemberVoteIds.get(d.voteId) !== d.id).map((d) => ({ voteId: d.voteId, proposedFor: d.id, usedBy: otherMemberVoteIds.get(d.voteId) }));
  const proposedVoteIds = new Map(docs.map((d) => [d.voteId, d.id]));
  const existing = {};
  (voteCountIds || []).filter((id) => id.startsWith('ca-senator:')).forEach((id) => { existing[id] = { voteCounts: true, citizenVotes: 0 }; });
  Object.entries(citizenVoteIds || {}).filter(([id]) => id.startsWith('ca-senator:')).forEach(([id, n]) => { existing[id] = { ...(existing[id] || { voteCounts: false }), citizenVotes: n }; });
  const existingSenatorVoteIds = Object.entries(existing).map(([voteId, v]) => ({ voteId, ...v, mappedTo: proposedVoteIds.get(voteId) || null }));
  return {
    proposed: { ...proposed, departures, alreadyFormer },
    seats: S.seatSummary(docs),
    groups: S.groupCounts(docs),
    voteIds: {
      collisions,
      existingSenatorVoteIds,
      existingUnmapped: existingSenatorVoteIds.filter((v) => !v.mappedTo),
      citizenVotesChecked: citizenVoteIds != null,
    },
  };
}

function summaryMarkdown({ docs, rejected, warnings, cmp, planSha, readMode }) {
  const p = cmp.proposed;
  return [
    '# Senate of Canada roster: read-only run',
    '',
    `Source: ${S.SENATORS_PAGE} (list ${S.ROSTER_URL} and each senator's official page). Deterministic; nothing was written to Firestore. Firestore read: ${readMode}.`,
    '',
    `- Sitting senators: **${docs.length}**; rejected: **${rejected.length}**; warnings: ${warnings.length}`,
    `- Seats: ${cmp.seats.totalSeats}; vacant: **${cmp.seats.vacant}** (${Object.entries(cmp.seats.vacantByProvince).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'})`,
    `- Groups: ${Object.entries(cmp.groups).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `- Plan hash (approve this exact value to apply): \`${planSha}\``,
    `- Proposed: create **${p.create.length}**, update **${p.update.length}**, unchanged **${p.unchanged.length}**, conflicts **${p.conflicts.length}**, departures (status -> former, never deleted) **${p.departures.length}**`,
    `- Vote ids: collisions **${cmp.voteIds.collisions.length}**; existing ca-senator ids ${cmp.voteIds.existingSenatorVoteIds.length}, unmapped **${cmp.voteIds.existingUnmapped.length}**${cmp.voteIds.citizenVotesChecked ? '' : ' (citizen_votes not checked: run with --admin-read)'}`,
    '',
    'No document is deleted. The writer may only create or merge the `members/ca-sen-<senatorId>` ids listed in senate-roster-proposed-docs.json.',
    '',
  ].join('\n');
}

async function run({ reportDir, adminRead = false, adminDeps = null, fetchImpl = fetch, now = () => new Date(), delayMs = PROFILE_DELAY_MS, log = console.log } = {}) {
  if (!reportDir) throw new Error('reportDir is required');
  const at = now();
  const retrievedAt = at.toISOString();
  let fsData;
  if (adminRead) {
    const deps = adminDeps || { getDb: require('./firebase-admin-init.cjs').tryGetFirestore, verifyProject: require('./lib/firestore-project-guard.cjs').verifyFirestoreProject };
    fsData = await readViaAdmin(deps);
  } else {
    fsData = await mpIngest.readPublic(fetchImpl);
  }
  const html = await fetchRosterHtml(fetchImpl);
  const { docs, rejected, warnings } = await buildProposal({ html, retrievedAt, fetchImpl, delayMs, today: retrievedAt.slice(0, 10) });
  const cmp = compare({ docs, members: fsData.members, voteCountIds: fsData.voteCountIds, citizenVoteIds: fsData.citizenVoteIds });
  const departures = cmp.proposed.departures;
  const planSha = S.planHash(docs, departures);
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'senate-roster-proposed-docs.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejectedCount: rejected.length, conflictCount: cmp.proposed.conflicts.length, seats: cmp.seats, groups: cmp.groups, docs, departures }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'senate-roster-comparison.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejected, warnings, comparison: cmp }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'senate-roster-run-summary.md'), summaryMarkdown({ docs, rejected, warnings, cmp, planSha, readMode: adminRead ? 'read-only Admin (incl. citizen_votes ids)' : 'public REST' }));
  log(`sitting ${docs.length}, rejected ${rejected.length}, warnings ${warnings.length}, departures ${departures.length}; plan sha256 ${planSha}`);
  return { docs, departures, rejected, warnings, comparison: cmp, planSha };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--admin-read'], values: ['--report-dir'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required. Nothing was run.');
  return { reportDir: values['--report-dir'], adminRead: flags.has('--admin-read') };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[senate-roster-ingest] ${err.message}`); process.exit(1); }
  run(args).then((r) => process.exit(r.rejected.length ? 2 : 0)).catch((err) => { console.error('[senate-roster-ingest] fatal:', err.message); process.exit(1); });
}

module.exports = { USER_AGENT, fetchText, fetchRosterHtml, buildProposal, readViaAdmin, compare, run, parseArgs, REPORTED_FIELDS };
