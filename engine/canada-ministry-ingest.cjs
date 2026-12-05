/**
 * READ-ONLY run: download the official federal ministry (House of Commons Current Ministry XML + the Prime Minister's
 * Cabinet and Secretaries of State pages), cross-check and validate it deterministically, compare it with Firestore and
 * write a review package. It NEVER writes to Firestore.
 *
 *   node engine/canada-ministry-ingest.cjs --report-dir=<dir>
 *
 * Firestore is read with read-only Admin credentials (the `ministers` collection is not publicly readable until its proposed
 * rule is deployed): the project guard runs first, then only get() calls on `ministers`, the official MP records in
 * `members`, the legacy Canadian `department_heads` (reported, never changed), `vote_counts` ids and the `politicianId` field
 * of `citizen_votes`. The proposal is applied, only after review and explicit approval of its plan hash, by
 * engine/canada-ministry-write.cjs.
 *
 * Ministers who leave the ministry are never deleted: the plan proposes only `status: 'former'` for them.
 *
 * Output (public data and vote-identifier counts only): ministry-proposed-docs.json, ministry-comparison.json,
 * ministry-run-summary.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const M = require('./lib/ministry-roster.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const USER_AGENT = 'CivicVoiceCanada-ingest/1.0';
const SOURCE_URLS = Object.freeze([M.HOC_MINISTRY_XML_URL, M.PM_CABINET_URL, M.PM_SOS_URL]);

async function fetchText(url, fetchImpl = fetch) {
  let last;
  for (let i = 1; i <= 3; i += 1) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: url.endsWith('/xml') ? 'application/xml' : 'text/html' } });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      last = err;
      if (!err.transient && !/fetch failed|ECONN|ETIMEDOUT/i.test(String(err.message)) && err.name !== 'TypeError') break;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw new Error(`official ministry download failed (${url}): ${last && last.message}`);
}

/** Downloads the three official sources (sequentially; three requests per run). */
async function fetchSources(fetchImpl = fetch) {
  const xml = await fetchText(M.HOC_MINISTRY_XML_URL, fetchImpl);
  const cabinetHtml = await fetchText(M.PM_CABINET_URL, fetchImpl);
  const sosHtml = await fetchText(M.PM_SOS_URL, fetchImpl);
  return { xml, cabinetHtml, sosHtml };
}

/** Pure: sources -> proposal. Throws if the sources disagree about who is in the ministry (no partial plans). */
function buildProposal({ xml, cabinetHtml, sosHtml, retrievedAt, today }) {
  const rows = M.parseMinistryXml(xml);
  const cabinet = M.parsePmListPage(cabinetHtml, 'Cabinet');
  const secretaries = M.parsePmListPage(sosHtml, 'Secretaries of State');
  return { rows, cabinet, secretaries, ...M.buildMinistry({ rows, cabinet, secretaries, retrievedAt, today }) };
}

// ── Firestore reads (read-only) ──────────────────────────────────────────────────────────────────────

/** Project guard first, get() calls only, one field of citizen_votes. */
async function readViaAdmin({ getDb, verifyProject }) {
  const db = getDb();
  if (!db) throw new Error('Firebase credentials are needed for the read-only comparison.');
  await verifyProject();
  const ministers = (await db.collection(M.COLLECTION).where('jurisdiction', '==', 'CA').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const members = (await db.collection('members').where('officialSource', '==', 'ourcommons').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const departmentHeads = (await db.collection('department_heads').where('jurisdiction', '==', 'CA').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const voteCountIds = (await db.collection('vote_counts').get()).docs.map((d) => d.id);
  const cv = (await db.collection('citizen_votes').select('politicianId').get()).docs.map((d) => d.data().politicianId);
  const citizenVoteIds = cv.reduce((a, id) => { a[id] = (a[id] || 0) + 1; return a; }, {});
  return { ministers, members, departmentHeads, voteCountIds, citizenVoteIds };
}

// ── Comparison ───────────────────────────────────────────────────────────────────────────────────────

/** Fields whose old and new values are shown in change reports. */
const REPORTED_FIELDS = ['name', 'honorific', 'province', 'role', 'inCabinet', 'title', 'titleHoc', 'precedence', 'hocOrder', 'titleStart', 'status'];

function compare({ docs, ministers = [], members = [], departmentHeads = [], voteCountIds = [], citizenVoteIds = null }) {
  const byId = new Map(ministers.map((m) => [m.id, m]));
  const proposed = { create: [], update: [], unchanged: [], conflicts: [] };
  for (const d of docs) {
    const ex = byId.get(d.id);
    if (!ex) proposed.create.push(d.id);
    else if (ex.officialSource !== M.OFFICIAL_SOURCE) proposed.conflicts.push({ id: d.id, reason: 'existing document is not an official ministry record' });
    else if (ex.personId !== d.personId) proposed.conflicts.push({ id: d.id, reason: `existing document holds personId ${ex.personId}` });
    else {
      const changed = M.changedFields(ex, d);
      if (changed.length) {
        const fieldChanges = Object.fromEntries(changed.filter((f) => REPORTED_FIELDS.includes(f)).map((f) => [f, { from: ex[f] ?? null, to: d[f] ?? null }]));
        proposed.update.push({ id: d.id, name: d.name, changedFields: changed, fieldChanges });
      } else proposed.unchanged.push(d.id);
    }
  }
  // Stray documents in the collection that are not official ministry records are reported (never touched).
  const strays = ministers.filter((m) => m.officialSource !== M.OFFICIAL_SOURCE && !docs.some((d) => d.id === m.id)).map((m) => m.id);
  const listed = new Set(docs.map((d) => d.id));
  const storedOfficial = ministers.filter((m) => m.officialSource === M.OFFICIAL_SOURCE);
  const departures = storedOfficial.filter((m) => !listed.has(m.id) && m.status !== 'former').map(M.departureEntry);
  const alreadyFormer = storedOfficial.filter((m) => !listed.has(m.id) && m.status === 'former').map((m) => m.id);

  // Identity cross-check against the official MP records (same PersonId). A different name is a conflict; a missing or
  // non-sitting record is a warning (a minister may, rarely, sit in the Senate).
  const memberById = new Map(members.map((m) => [m.id, m]));
  const memberLinks = docs.map((d) => {
    const mp = memberById.get(d.memberId);
    if (!mp) return { id: d.id, memberId: d.memberId, status: 'missing' };
    if (M.nameKey(mp.name) !== M.nameKey(d.name)) proposed.conflicts.push({ id: d.id, reason: `official MP record ${d.memberId} is "${mp.name}", the ministry says "${d.name}"` });
    return { id: d.id, memberId: d.memberId, status: mp.status === 'sitting' ? 'sitting' : `status ${mp.status}`, mpVoteId: mp.voteId || null };
  });
  const memberWarnings = memberLinks.filter((l) => l.status !== 'sitting').map((l) => ({ personId: Number(l.memberId.slice(6)), message: `official MP record ${l.memberId}: ${l.status}` }));

  // Legacy Canadian department_heads (read only; kept unchanged): which entries are not in the official ministry.
  const officialKeys = new Map(docs.map((d) => [M.nameKey(d.name), d]));
  const legacy = departmentHeads.map((h) => {
    const off = officialKeys.get(M.nameKey(String(h.name || '').replace(/^The (Right )?Honourable\s+/, '')));
    return { id: h.id, name: h.name || null, title: h.title || null, inOfficialMinistry: !!off, officialTitle: off ? off.title : null, titleMatches: off ? M.titleKey(off.title) === M.titleKey(h.title || '') : null };
  });

  // Vote identifiers: ministers get none. Report the existing Prime Minister office id and any minister-like ids.
  const ids = new Set([...(voteCountIds || []), ...Object.keys(citizenVoteIds || {})]);
  const ministerLike = [...ids].filter((id) => /^ca-(min|minister|cabinet)/.test(id));
  return {
    proposed: { ...proposed, departures, alreadyFormer, strays },
    summary: M.ministrySummary(docs),
    memberLinks,
    memberWarnings,
    legacyDepartmentHeads: {
      total: legacy.length,
      inOfficialMinistry: legacy.filter((l) => l.inOfficialMinistry).length,
      notInOfficialMinistry: legacy.filter((l) => !l.inOfficialMinistry),
      titleDiffers: legacy.filter((l) => l.inOfficialMinistry && !l.titleMatches),
    },
    voteIds: {
      proposedNew: 0,
      primeMinister: { voteId: 'ca-pm', voteCounts: (voteCountIds || []).includes('ca-pm'), citizenVotes: citizenVoteIds ? (citizenVoteIds['ca-pm'] || 0) : null },
      ministerLikeExisting: ministerLike,
      citizenVotesChecked: citizenVoteIds != null,
    },
  };
}

function summaryMarkdown({ docs, rejected, warnings, sourceComparison, cmp, planSha, retrievedAt }) {
  const p = cmp.proposed;
  const s = cmp.summary;
  const roleLabel = { prime_minister: 'Prime Minister', minister: 'Minister', secretary_of_state: 'Secretary of State' };
  const rows = [...sourceComparison].sort((a, b) => (a.inCabinet === b.inCabinet ? a.precedence - b.precedence : a.inCabinet ? -1 : 1));
  return [
    '# Federal ministry: read-only run',
    '',
    `Retrieved ${retrievedAt}. Sources: ${SOURCE_URLS.join(', ')}. Deterministic; nothing was written to Firestore (read-only Admin reads).`,
    '',
    `- Ministry: **${s.total}** (cabinet **${s.cabinet}**: Prime Minister ${s.primeMinister}, ministers ${s.ministers}; Secretaries of State **${s.secretariesOfState}**); rejected: **${rejected.length}**; warnings: ${warnings.length + cmp.memberWarnings.length}`,
    `- Plan hash (approve this exact value to apply): \`${planSha}\``,
    `- Proposed: create **${p.create.length}**, update **${p.update.length}**, unchanged **${p.unchanged.length}**, conflicts **${p.conflicts.length}**, departures (status -> former, never deleted) **${p.departures.length}**`,
    `- Vote ids: new **0** (ministers carry no vote id); \`ca-pm\` kept${cmp.voteIds.citizenVotesChecked ? ` (${cmp.voteIds.primeMinister.citizenVotes} citizen votes)` : ''}; existing minister-like ids: ${cmp.voteIds.ministerLikeExisting.length}`,
    `- Legacy \`department_heads\` (CA, unchanged): ${cmp.legacyDepartmentHeads.total} documents; not in the official ministry: ${cmp.legacyDepartmentHeads.notInOfficialMinistry.map((l) => `${l.name} (${l.title})`).join('; ') || 'none'}`,
    '',
    '## Warnings',
    ...(warnings.length + cmp.memberWarnings.length ? [...warnings, ...cmp.memberWarnings].map((w) => `- ${w.name || w.personId}: ${w.message}`) : ['- none']),
    '',
    '## Source comparison (display order)',
    '',
    '| Group | # | PersonId | Name (House) | pm.gc.ca name | Role | Title (pm.gc.ca, displayed) | Title (House) | Check |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.inCabinet ? 'Cabinet' : 'Secretary of State'} | ${r.precedence} | ${r.personId} | ${r.name} | ${r.pmListedName} | ${roleLabel[r.role]} | ${r.title} | ${r.titleHoc} | ${r.titleCheck} |`),
    '',
    'No document is deleted. The writer may only create or merge the `ministers/ca-min-<PersonId>` ids listed in ministry-proposed-docs.json.',
    '',
  ].join('\n');
}

async function run({ reportDir, adminDeps = null, fetchImpl = fetch, now = () => new Date(), log = console.log } = {}) {
  if (!reportDir) throw new Error('reportDir is required');
  const retrievedAt = now().toISOString();
  const deps = adminDeps || { getDb: require('./firebase-admin-init.cjs').tryGetFirestore, verifyProject: require('./lib/firestore-project-guard.cjs').verifyFirestoreProject };
  const fsData = await readViaAdmin(deps);
  const sources = await fetchSources(fetchImpl);
  const { docs, rejected, warnings, sourceComparison } = buildProposal({ ...sources, retrievedAt, today: retrievedAt.slice(0, 10) });
  const cmp = compare({ docs, ...fsData });
  const departures = cmp.proposed.departures;
  const planSha = M.planHash(docs, departures);
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'ministry-proposed-docs.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejectedCount: rejected.length, conflictCount: cmp.proposed.conflicts.length, summary: cmp.summary, docs, departures }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'ministry-comparison.json'), JSON.stringify({ retrievedAt, planSha256: planSha, rejected, warnings, sourceComparison, comparison: cmp }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'ministry-run-summary.md'), summaryMarkdown({ docs, rejected, warnings, sourceComparison, cmp, planSha, retrievedAt }));
  log(`ministry ${docs.length} (cabinet ${cmp.summary.cabinet}, secretaries of state ${cmp.summary.secretariesOfState}), rejected ${rejected.length}, conflicts ${cmp.proposed.conflicts.length}, departures ${departures.length}; plan sha256 ${planSha}`);
  return { docs, departures, rejected, warnings, sourceComparison, comparison: cmp, planSha };
}

function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, { flags: [], values: ['--report-dir'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required. Nothing was run.');
  return { reportDir: values['--report-dir'] };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[ministry-ingest] ${err.message}`); process.exit(1); }
  run(args).then((r) => process.exit(r.rejected.length || r.comparison.proposed.conflicts.length ? 2 : 0)).catch((err) => { console.error('[ministry-ingest] fatal:', err.message); process.exit(1); });
}

module.exports = { USER_AGENT, SOURCE_URLS, fetchText, fetchSources, buildProposal, readViaAdmin, compare, run, parseArgs, REPORTED_FIELDS };
