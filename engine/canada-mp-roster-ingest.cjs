/**
 * READ-ONLY run: download the official House of Commons roster, normalise and validate it deterministically, compare it with
 * Firestore and write a review package. It NEVER writes to Firestore.
 *
 *   node engine/canada-mp-roster-ingest.cjs --report-dir=<dir> [--admin-read]
 *
 * Firestore is read through the public REST API (members of Canada, vote counters). `--admin-read` uses read-only Admin
 * credentials instead and also reads the `politicianId` field of `citizen_votes` (not readable by clients), so every existing
 * MP vote identifier can be checked against the proposed `voteId`s. The proposal is applied, only after review and explicit
 * approval, by engine/canada-mp-roster-write.cjs.
 *
 * Output (public data and vote-identifier counts only): mp-roster-proposed-docs.json, mp-roster-comparison.json,
 * mp-roster-run-summary.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const R = require('./lib/mp-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const USER_AGENT = 'CivicVoiceCanada-ingest/1.0';
const FIRESTORE_REST = 'https://firestore.googleapis.com/v1/projects/civic-voice-5ea94/databases/(default)/documents';

async function fetchRosterXml(fetchImpl = fetch) {
  let last;
  for (let i = 1; i <= 3; i += 1) {
    try {
      const res = await fetchImpl(R.ROSTER_URL, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml' } });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      last = err;
      if (!err.transient && !/fetch failed|ECONN|ETIMEDOUT/i.test(String(err.message)) && err.name !== 'TypeError') break;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw new Error(`official roster download failed: ${last && last.message}`);
}

/** Download, parse, normalise and validate. Throws if the feed as a whole is unfit. */
function buildProposal({ xml, legacyDocs, retrievedAt }) {
  const rows = R.parseRosterXml(xml);
  const legacy = R.legacyNameIndex(legacyDocs);
  const docs = [];
  const rejected = [];
  const warnings = [];
  for (const row of rows) {
    const doc = R.normalizeMember(row, { retrievedAt, legacy });
    const { errors, warnings: w } = R.validateMemberDoc(doc);
    if (errors.length) rejected.push({ personId: row.PersonId, reasons: errors });
    else docs.push(doc);
    w.forEach((message) => warnings.push({ personId: row.PersonId, message }));
  }
  const feedErrors = R.validateRoster(rows, docs);
  if (feedErrors.length) throw new Error(`The official roster failed validation: ${feedErrors.slice(0, 5).join('; ')}`);
  docs.sort((a, b) => a.personId - b.personId);
  return { rows, docs, rejected, warnings, legacy };
}

// ── Firestore reads (read-only) ──────────────────────────────────────────────────────────────────────

function decodeValue(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decodeValue(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  return null;
}
const decodeDoc = (d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decodeValue(v)])) });

async function readPublic(fetchImpl = fetch) {
  const res = await fetchImpl(`${FIRESTORE_REST}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'members' }], where: { fieldFilter: { field: { fieldPath: 'jurisdiction' }, op: 'EQUAL', value: { stringValue: 'CA' } } }, limit: 2000 } }),
  });
  if (!res.ok) throw new Error(`Firestore members read failed: HTTP ${res.status}`);
  const members = (await res.json()).filter((r) => r.document).map((r) => decodeDoc(r.document));
  const votes = [];
  let token = '';
  do {
    const vr = await fetchImpl(`${FIRESTORE_REST}/vote_counts?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    if (!vr.ok) throw new Error(`Firestore vote_counts read failed: HTTP ${vr.status}`);
    const body = await vr.json();
    (body.documents || []).forEach((d) => votes.push(decodeDoc(d).id));
    token = body.nextPageToken || '';
  } while (token);
  return { members, voteCountIds: votes, citizenVoteIds: null };
}

/** Read-only Admin variant: project guard first, get() calls only, two fields of citizen_votes. */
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
const REPORTED_MP_FIELDS = ['name', 'riding', 'province', 'party', 'honorific', 'startDate', 'status'];

function compare({ docs, members, voteCountIds, citizenVoteIds, legacy }) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const proposed = { create: [], update: [], unchanged: [], conflicts: [] };
  for (const d of docs) {
    const ex = byId.get(d.id);
    if (!ex) proposed.create.push(d.id);
    else if (ex.officialSource !== R.OFFICIAL_SOURCE) proposed.conflicts.push({ id: d.id, reason: 'existing document is not an official roster record' });
    else {
      const changed = R.changedFields(ex, d);
      if (changed.length) {
        const fieldChanges = Object.fromEntries(changed.filter((f) => REPORTED_MP_FIELDS.includes(f)).map((f) => [f, { from: ex[f] ?? null, to: d[f] ?? null }]));
        proposed.update.push({ id: d.id, name: d.name, changedFields: changed, fieldChanges });
      } else proposed.unchanged.push(d.id);
    }
  }
  // Official records already stored but no longer on the roster (resignation, death, appointment): reported only, never
  // deleted; their voteId and votes stay untouched.
  const rosterIds = new Set(docs.map((x) => x.id));
  proposed.removedFromRoster = members
    .filter((m) => m.officialSource === R.OFFICIAL_SOURCE && !rosterIds.has(m.id))
    .map((m) => ({ id: m.id, name: m.name || null, riding: m.riding || null, voteId: m.voteId || null }));
  const legacyDocs = members.filter((m) => R.isLegacyMemberDoc(m)); // official Senate records are not legacy MPs
  const docByKey = new Map(docs.map((d) => [`${R.nameKey(d.name)}#${R.fold(d.riding)}`, d]));
  const legacyRows = legacyDocs.map((m) => {
    const d = docByKey.get(`${R.nameKey(m.name)}#${R.fold(m.district || m.riding)}`);
    return { id: m.id, name: m.name || null, riding: m.district || m.riding || null, party: m.party || null, matchedPersonId: d ? d.personId : null, sameParty: d ? R.fold(d.party) === R.fold(m.party) : null };
  });
  const perPerson = legacyRows.filter((r) => r.matchedPersonId).reduce((a, r) => { (a[r.matchedPersonId] = a[r.matchedPersonId] || []).push(r.id); return a; }, {});
  const voteIdByDoc = new Map(docs.map((d) => [d.voteId, d.id]));
  const existing = {};
  voteCountIds.filter((id) => id.startsWith('ca-mp:')).forEach((id) => { existing[id] = { voteCounts: true, citizenVotes: 0 }; });
  Object.entries(citizenVoteIds || {}).filter(([id]) => id.startsWith('ca-mp:')).forEach(([id, n]) => { existing[id] = { ...(existing[id] || { voteCounts: false }), citizenVotes: n }; });
  const existingVoteIds = Object.entries(existing).map(([voteId, v]) => ({ voteId, ...v, mappedTo: voteIdByDoc.get(voteId) || null }));
  return {
    proposed,
    seats: R.seatSummary(docs),
    legacy: {
      documents: legacyDocs.length,
      matchedToCurrentMps: legacyRows.filter((r) => r.matchedPersonId).length,
      distinctMpsCovered: Object.keys(perPerson).length,
      duplicateGroups: Object.entries(perPerson).filter(([, ids]) => ids.length > 1).map(([personId, ids]) => ({ personId: Number(personId), ids })),
      unmatched: legacyRows.filter((r) => !r.matchedPersonId),
      partyDiffers: legacyRows.filter((r) => r.matchedPersonId && r.sameParty === false),
      ambiguousNames: [...legacy.entries()].filter(([, v]) => v.ambiguous).map(([k, v]) => ({ key: k, ids: v.ids })),
    },
    officialWithoutLegacyRecord: docs.filter((d) => !perPerson[d.personId]).length,
    voteIds: {
      keptFromLegacy: docs.filter((d) => d.voteIdSource === 'legacy-record').map((d) => ({ id: d.id, voteId: d.voteId, officialNameForm: R.toVoteId('ca-mp', d.name) })),
      differingFromOfficialName: docs.filter((d) => d.voteId !== R.toVoteId('ca-mp', d.name)).length,
      existingMpVoteIds: existingVoteIds,
      existingUnmapped: existingVoteIds.filter((v) => !v.mappedTo),
      citizenVotesChecked: citizenVoteIds != null,
    },
  };
}

function summaryMarkdown({ docs, rejected, warnings, cmp, planSha, readMode }) {
  const p = cmp.proposed;
  return [
    '# Canadian MP roster: read-only run',
    '',
    `Source: ${R.ROSTER_URL}. Deterministic; nothing was written to Firestore. Firestore read: ${readMode}.`,
    '',
    `- Official sitting MPs: **${docs.length}**; rejected: **${rejected.length}**; warnings: ${warnings.length}`,
    `- Seats: ${cmp.seats.totalSeats}; vacant: **${cmp.seats.vacant}** (${Object.entries(cmp.seats.vacantByProvince).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'})`,
    `- Plan hash (approve this exact value to apply): \`${planSha}\``,
    `- Proposed: create **${p.create.length}**, update **${p.update.length}**, unchanged **${p.unchanged.length}**, id conflicts **${p.conflicts.length}**`,
    `- Legacy documents (kept, untouched): ${cmp.legacy.documents}; matched to current MPs: ${cmp.legacy.matchedToCurrentMps} (${cmp.legacy.distinctMpsCovered} distinct MPs, ${cmp.legacy.duplicateGroups.length} with more than one copy); unmatched: ${cmp.legacy.unmatched.length}`,
    `- Official MPs with no legacy record: ${cmp.officialWithoutLegacyRecord}`,
    `- voteIds kept from legacy records: ${cmp.voteIds.keptFromLegacy.length} (differ from the official-name form: ${cmp.voteIds.differingFromOfficialName}); existing ca-mp vote ids: ${cmp.voteIds.existingMpVoteIds.length}, unmapped: **${cmp.voteIds.existingUnmapped.length}**${cmp.voteIds.citizenVotesChecked ? '' : ' (citizen_votes not checked: run with --admin-read)'}`,
    '',
    'No document is deleted or modified by this proposal other than creating/updating the `members/ca-mp-<PersonId>` ids listed in mp-roster-proposed-docs.json.',
    '',
  ].join('\n');
}

async function run({ reportDir, adminRead = false, adminDeps = null, fetchImpl = fetch, now = () => new Date(), log = console.log } = {}) {
  if (!reportDir) throw new Error('reportDir is required');
  const retrievedAt = now().toISOString();
  let fsData;
  if (adminRead) {
    const deps = adminDeps || { getDb: require('./firebase-admin-init.cjs').tryGetFirestore, verifyProject: require('./lib/firestore-project-guard.cjs').verifyFirestoreProject };
    fsData = await readViaAdmin(deps);
  } else {
    fsData = await readPublic(fetchImpl);
  }
  const xml = await fetchRosterXml(fetchImpl); // revalidated immediately before the plan is prepared
  const { docs, rejected, warnings, legacy } = buildProposal({ xml, legacyDocs: fsData.members, retrievedAt });
  const planSha = R.planHash(docs);
  const cmp = compare({ docs, members: fsData.members, voteCountIds: fsData.voteCountIds, citizenVoteIds: fsData.citizenVoteIds, legacy });
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'mp-roster-proposed-docs.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejectedCount: rejected.length, seats: cmp.seats, docs }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'mp-roster-comparison.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejected, warnings, comparison: cmp }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'mp-roster-run-summary.md'), summaryMarkdown({ docs, rejected, warnings, cmp, planSha, readMode: adminRead ? 'read-only Admin (incl. citizen_votes ids)' : 'public REST' }));
  log(`sitting ${docs.length}, rejected ${rejected.length}, warnings ${warnings.length}; plan sha256 ${planSha}`);
  return { docs, rejected, warnings, comparison: cmp, planSha };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--admin-read'], values: ['--report-dir'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required. Nothing was run.');
  return { reportDir: values['--report-dir'], adminRead: flags.has('--admin-read') };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[mp-roster-ingest] ${err.message}`); process.exit(1); }
  run(args).then((r) => process.exit(r.rejected.length ? 2 : 0)).catch((err) => { console.error('[mp-roster-ingest] fatal:', err.message); process.exit(1); });
}

module.exports = { fetchRosterXml, buildProposal, readPublic, readViaAdmin, compare, run, parseArgs };
