/**
 * READ-ONLY readiness / verification probe for the Firestore rules change. It deploys nothing and writes nothing.
 *
 *   node engine/check-rules-readiness.cjs --phase=pre  [--live-rules]      # before deploying: is the world as the proposal assumes?
 *   node engine/check-rules-readiness.cjs --phase=post                     # after deploying: do the new rules behave as intended?
 *
 * Probes use Firestore's public REST API exactly like the website (unauthenticated queries and document reads).
 * `--live-rules` additionally reads the DEPLOYED ruleset with the Admin SDK (read-only, project-guarded) and requires it to be
 * byte-identical (line endings aside) to docs/firestore-rules-proposal/firestore.rules.baseline-deployed, i.e. that nobody
 * changed the rules in the console since the proposal was prepared (the rollback copy is only trustworthy if so).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const BASE = 'https://firestore.googleapis.com/v1/projects/civic-voice-5ea94/databases/(default)/documents';
const BASELINE = path.join(__dirname, '..', 'docs', 'firestore-rules-proposal', 'firestore.rules.baseline-deployed');
const PROPOSED = path.join(__dirname, '..', 'docs', 'firestore-rules-proposal', 'firestore.rules.proposed');
const MIN_OFFICIAL_BILLS = 205;

const sha = (text) => crypto.createHash('sha256').update(text.split('\r\n').join('\n')).digest('hex');
const eq = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } });
const and = (...f) => (f.length === 1 ? f[0] : { compositeFilter: { op: 'AND', filters: f } });

async function runQuery(fetchImpl, where, limit = 1000) {
  const res = await fetchImpl(`${BASE}:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'bills' }], where, limit } }) });
  if (!res.ok) return { status: res.status, count: 0 };
  return { status: res.status, count: (await res.json()).filter((r) => r.document).length };
}
async function getStatus(fetchImpl, url) { return (await fetchImpl(url)).status; }

/** @returns {Promise<{name:string, ok:boolean, detail:string}[]>} */
async function probe({ phase, fetchImpl = fetch, liveRules = null }) {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });
  const post = phase === 'post';

  // What the app does today (must work before AND after).
  const official = await runQuery(fetchImpl, and(eq('country', 'CA'), eq('officialSource', 'legisinfo')), 500);
  check('app query for official Canadian bills returns all bills', official.status === 200 && official.count >= MIN_OFFICIAL_BILLS, `HTTP ${official.status}, ${official.count} documents (need >= ${MIN_OFFICIAL_BILLS})`);
  for (const j of ['US', 'UK', 'AU']) {
    const r = await runQuery(fetchImpl, eq('jurisdiction', j));
    check(`${j} bills query still works (HTTP 200; the count is informational, AU currently holds none)`, r.status === 200, `HTTP ${r.status}, ${r.count} documents`);
  }
  const vc = await fetchImpl(`${BASE}/vote_counts?pageSize=5`);
  check('vote_counts list (app start-up read) still works', vc.status === 200, `HTTP ${vc.status}`);
  check('official bill document is readable', (await getStatus(fetchImpl, `${BASE}/bills/legisinfo-45-1-c-5`)) === 200, 'GET bills/legisinfo-45-1-c-5');
  const cv = await getStatus(fetchImpl, `${BASE}/citizen_votes?pageSize=1`);
  check('citizen_votes stays unreadable by clients', cv === 403, `HTTP ${cv}`);

  // What must differ.
  const old = await runQuery(fetchImpl, eq('country', 'CA'), 30);
  const seeded = await getStatus(fetchImpl, `${BASE}/bills/ca-bill-c2-2025`);
  const caAll = await runQuery(fetchImpl, eq('jurisdiction', 'CA'));
  if (post) {
    check('old Canadian query (country == CA, limit 30) is now refused', old.status === 403, `HTTP ${old.status}`);
    check('seeded bill ca-bill-c2-2025 is no longer readable', seeded === 403, `HTTP ${seeded}`);
    check('jurisdiction == CA query is now refused', caAll.status === 403, `HTTP ${caAll.status}`);
  } else {
    check('(pre) the seeded bill is still present and readable today (so the change is observable)', seeded === 200, `HTTP ${seeded}`);
    check('(pre) legacy Canadian documents are untouched: 31 non-official + 205 official under jurisdiction == CA', caAll.status === 200 && caAll.count === 236, `HTTP ${caAll.status}, ${caAll.count} documents (expected 236)`);
  }

  if (liveRules) {
    const live = sha(liveRules.live);
    const want = sha(post ? fs.readFileSync(PROPOSED, 'utf8') : fs.readFileSync(BASELINE, 'utf8'));
    check(post ? 'deployed ruleset equals the proposal (ignoring the banner comment lines)' : 'deployed ruleset equals the frozen baseline (rollback copy is trustworthy)', post ? stripBanner(liveRules.live) === stripBanner(fs.readFileSync(PROPOSED, 'utf8')) : live === want, `live ${live.slice(0, 12)}, expected ${want.slice(0, 12)}, ruleset ${liveRules.name || '?'}`);
  }
  return results;
}

/** The only lines a promotion may edit: the version/status banner at the top. */
function stripBanner(text) {
  return text.split('\r\n').join('\n').split('\n').filter((l) => !/^\/\/ (Version:|Changes vs 1\.0)/.test(l)).join('\n');
}

async function readLiveRules() {
  const { tryGetFirestore } = require('./firebase-admin-init.cjs');
  const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
  const admin = require('firebase-admin');
  if (!tryGetFirestore()) throw new Error('--live-rules needs Firebase credentials.');
  await verifyFirestoreProject();
  const rs = await admin.securityRules().getFirestoreRuleset(); // read-only
  return { live: rs.source[0].content, name: rs.name.split('/').pop() };
}

function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--live-rules'], values: ['--phase'] });
  const phase = values['--phase'];
  if (!['pre', 'post'].includes(phase)) throw new Error('--phase=pre or --phase=post is required. Nothing was run.');
  return { phase, liveRules: flags.has('--live-rules') };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const live = args.liveRules ? await readLiveRules() : null;
  const results = await probe({ phase: args.phase, liveRules: live });
  results.forEach((r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.detail}]`));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed (${args.phase}-deployment). Read-only: nothing was deployed or written.`);
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error(`[rules-readiness] ${e.message}`); process.exit(1); });

module.exports = { probe, parseArgs, stripBanner, sha, BASELINE, PROPOSED, MIN_OFFICIAL_BILLS };
