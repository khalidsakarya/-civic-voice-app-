/**
 * Monthly updater for ONE document: `social_stats/CA_unemploymentRate` (national Canadian unemployment rate).
 * Workflow: .github/workflows/federal-unemployment-update.yml. Setup and safeguards: docs/federal-unemployment-update.md.
 *
 * DRY RUN BY DEFAULT. Only `--write` writes. Arguments: `--write`, `--report-dir=<dir>`; anything else is refused.
 *
 *   node engine/canada-federal-unemployment-update.cjs                  # dry run: fetch, validate, compare; no write
 *   node engine/canada-federal-unemployment-update.cjs --write          # write if newer or revised
 *
 * Source: Statistics Canada Table 14-10-0287-01 (monthly, seasonally adjusted), reusing the existing fetch, series
 * identity check and document builder (engine/lib/canada-federal-unemployment.cjs). It never uses the sibling engine's
 * canonical social_stats uploader (that one deletes the whole collection).
 *
 * Order of a run:
 *  1. Fetch and VALIDATE (no Firestore yet). Invalid or stale data stops the run before any Firestore access.
 *  2. Verify the Firebase project (civic-voice-5ea94) before the first read.
 *  3. Read: other documents with the same country/statName (refused: the card keeps one value per statName) and the
 *     target document. A missing target, an unrelated or legacy-table document, or data OLDER than what is stored is
 *     refused: the first write (and the legacy-table conversion) stays the approval-gated bootstrap
 *     engine/canada-federal-unemployment-write.cjs.
 *  4. Unchanged: nothing is written. Newer month or a Statistics Canada revision: (write mode only) local backup of the
 *     stored document, then a transaction that re-reads the target, refuses if it changed since step 3, and merge-sets
 *     the builder's fields plus a `data_refresh` provenance block. Nothing else is ever written; nothing is deleted.
 *
 * Importing this file never runs anything (main() is guarded).
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('util');

const F = require('./lib/canada-federal-unemployment.cjs');
const { formatMonthLabel } = require('./lib/subnational-unemployment-monthly.cjs');
const { fingerprintExistingDocument } = require('./canada-federal-unemployment-write.cjs');

const COLLECTION = 'social_stats';
const MANAGED_BY = 'civic-voice-app engine/canada-federal-unemployment-update.cjs';
/** The latest month may be at most this many months behind the current month (LFS: month M is released early in M+1). */
const MAX_AGE_MONTHS = 2;
const MIN_POINTS = F.TREND_POINTS + 1;
const RATE_RANGE = [1, 25];
const WARN_JUMP = 1.0;
/** Every field a write may carry: the builder's fields plus the provenance block. */
const WRITABLE_FIELDS = ['country', 'statName', 'value', 'updated', 'trend', 'trend_periods', 'sub', 'source', 'sourceUrl', 'table', 'coordinate', 'verified_series', 'latest_period', 'last_updated', 'statcan_release_time', 'data_refresh'];

function parseArgs(argv) {
  const out = { write: false, reportDir: null };
  const seen = [];
  for (const a of argv) {
    const key = a.split('=')[0];
    if (seen.includes(key)) throw new Error(`argument given twice: ${key}`);
    seen.push(key);
    if (a === '--write') out.write = true;
    else if (a.startsWith('--report-dir=') && a.length > '--report-dir='.length) out.reportDir = path.resolve(a.slice('--report-dir='.length));
    else throw new Error(`unsupported argument "${a}" (allowed: --write, --report-dir=<dir>)`);
  }
  return out;
}

const monthIndex = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return Number(m[1]) * 12 + (Number(m[2]) - 1);
};
const consecutive = (periods) => periods.every((p, i) => monthIndex(p) != null && (i === 0 || monthIndex(p) === monthIndex(periods[i - 1]) + 1));

/**
 * Validate a fetched document (output of fetchFederalUnemploymentDoc). Pure. `errors` block the run; `warnings` are reported.
 * @returns {{ errors: string[], warnings: string[] }}
 */
function validateFetched(fetched, { now = new Date() } = {}) {
  const errors = [];
  const warnings = [];
  if (!fetched || !fetched.data) return { errors: ['no document was built'], warnings };
  const d = fetched.data;
  if (fetched.id !== F.DOC_ID) errors.push(`document id "${fetched.id}", expected "${F.DOC_ID}"`);
  if (!fetched.identity || fetched.identity.ok !== true) errors.push('the Statistics Canada series identity was not verified');
  const fixed = { country: F.COUNTRY, statName: F.STAT_NAME, table: F.TABLE_ID, coordinate: F.COORDINATE, source: F.SOURCE_LABEL, sourceUrl: F.SOURCE_URL, verified_series: F.EXPECTED_MEMBERS.join(' · ') };
  for (const [k, v] of Object.entries(fixed)) if (d[k] !== v) errors.push(`${k} is ${JSON.stringify(d[k])}, expected ${JSON.stringify(v)}`);

  const points = Array.isArray(fetched.points) ? fetched.points : [];
  if (points.length < MIN_POINTS) errors.push(`${points.length} monthly points fetched, at least ${MIN_POINTS} required`);
  if (!consecutive(points.map((p) => p.period))) errors.push('the fetched months are not consecutive (gap, duplicate or bad period)');
  points.forEach((p) => {
    if (typeof p.value !== 'number' || !Number.isFinite(p.value) || p.value < RATE_RANGE[0] || p.value > RATE_RANGE[1]) errors.push(`${p.period}: rate ${p.value} is outside ${RATE_RANGE[0]}-${RATE_RANGE[1]}`);
    else if (Math.round(p.value * 10) / 10 !== p.value) errors.push(`${p.period}: rate ${p.value} has more than one decimal (Statistics Canada publishes one)`);
  });

  const last = points[points.length - 1];
  const tail = points.slice(-F.TREND_POINTS);
  if (!Array.isArray(d.trend) || d.trend.length !== F.TREND_POINTS || !util.isDeepStrictEqual(d.trend, tail.map((p) => p.value))) errors.push(`trend must be the last ${F.TREND_POINTS} fetched values`);
  if (!Array.isArray(d.trend_periods) || !util.isDeepStrictEqual(d.trend_periods, tail.map((p) => p.period))) errors.push('trend_periods must be the last fetched periods');
  if (last) {
    if (d.latest_period !== last.period) errors.push(`latest_period ${d.latest_period} is not the last fetched period ${last.period}`);
    if (d.value !== `${last.value.toFixed(1)}%`) errors.push(`value ${JSON.stringify(d.value)} does not match the last point (${last.value})`);
    if (d.updated !== formatMonthLabel(last.period)) errors.push(`updated ${JSON.stringify(d.updated)} does not match ${last.period}`);
    const cubeEnd = String(fetched.cubeEndDate || '').slice(0, 7);
    if (cubeEnd !== last.period) errors.push(`the series ends ${last.period} but the table's latest period is ${cubeEnd || 'unknown'}`);
    const nowIdx = now.getUTCFullYear() * 12 + now.getUTCMonth();
    const lastIdx = monthIndex(last.period);
    if (lastIdx != null && lastIdx > nowIdx) errors.push(`the latest period ${last.period} is in the future`);
    if (lastIdx != null && nowIdx - lastIdx > MAX_AGE_MONTHS) errors.push(`stale source: the latest period ${last.period} is ${nowIdx - lastIdx} months old (at most ${MAX_AGE_MONTHS} allowed)`);
    const prev = points[points.length - 2];
    if (prev && Math.abs(last.value - prev.value) > WARN_JUMP + 1e-9) warnings.push(`large one-month change: ${prev.value}% to ${last.value}%`);
  }
  const rt = d.statcan_release_time;
  if (!rt) warnings.push('Statistics Canada did not report a release time');
  else if (Number.isNaN(Date.parse(rt))) errors.push(`release time ${JSON.stringify(rt)} is not a date`);
  else if (Date.parse(rt) > now.getTime() + 24 * 3600 * 1000) errors.push(`release time ${rt} is in the future`);
  return { errors, warnings };
}

/**
 * Compare the stored document with the fetched one. Pure.
 * Decisions: write_newer | write_revised | skip_unchanged | refuse_no_baseline | refuse_unrelated | refuse_legacy_baseline |
 * refuse_other_owner | refuse_older.
 */
function compareWithStored(existing, fetched) {
  const bootstrap = 'the first write is the approval-gated bootstrap: node engine/canada-federal-unemployment-write.cjs';
  if (!existing) return { decision: 'refuse_no_baseline', reason: `${COLLECTION}/${F.DOC_ID} does not exist; ${bootstrap}` };
  if (existing.country !== F.COUNTRY || existing.statName !== F.STAT_NAME) {
    return { decision: 'refuse_unrelated', reason: `the stored document has country=${JSON.stringify(existing.country)}, statName=${JSON.stringify(existing.statName)}; not touching it` };
  }
  const owner = existing.data_refresh && existing.data_refresh.managed_by;
  if (owner && owner !== MANAGED_BY) return { decision: 'refuse_other_owner', reason: `the stored document is managed by ${JSON.stringify(owner)}` };
  if (existing.table !== F.TABLE_ID || existing.coordinate !== F.COORDINATE || monthIndex(existing.latest_period) == null) {
    return { decision: 'refuse_legacy_baseline', reason: `the stored document is not from Table ${F.TABLE_ID} coordinate ${F.COORDINATE} (source ${JSON.stringify(existing.source ?? null)}, value ${JSON.stringify(existing.value ?? null)}); ${bootstrap} --approve-overwrite=<fingerprint>` };
  }
  const previous = { latest_period: existing.latest_period, value: existing.value ?? null };
  const d = fetched.data;
  if (d.latest_period > existing.latest_period) return { decision: 'write_newer', previous };
  if (d.latest_period < existing.latest_period) return { decision: 'refuse_older', previous, reason: `the source ends ${d.latest_period}, older than the stored ${existing.latest_period}; keeping the stored document` };
  const same = existing.value === d.value && util.isDeepStrictEqual(existing.trend, d.trend) && util.isDeepStrictEqual(existing.trend_periods, d.trend_periods);
  return { decision: same ? 'skip_unchanged' : 'write_revised', previous };
}

/** The exact fields a write carries. Throws if anything outside WRITABLE_FIELDS or an undefined value slips in. */
function fieldsToWrite(fetched, cmp, { startedAt, env = process.env }) {
  const event = env.GITHUB_EVENT_NAME;
  const refresh = {
    managed_by: MANAGED_BY,
    mode: event === 'schedule' ? 'scheduled' : event === 'workflow_dispatch' ? 'manual_dispatch' : 'script',
    refreshed_at: startedAt,
    decision: cmp.decision,
    latest_period: fetched.data.latest_period,
    previous_latest_period: (cmp.previous && cmp.previous.latest_period) || null,
  };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) {
    refresh.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  }
  const out = { ...fetched.data, data_refresh: refresh };
  for (const [k, v] of Object.entries(out)) {
    if (!WRITABLE_FIELDS.includes(k)) throw new Error(`refusing to write unexpected field ${k}`);
    if (v === undefined) throw new Error(`refusing to write undefined field ${k}`);
  }
  return out;
}

function renderSummary(r) {
  const lines = [
    `## National unemployment (social_stats/${F.DOC_ID}): ${r.write ? 'write run' : 'dry run (nothing written)'}`,
    '',
    `Result: **${r.status}**${r.decision ? ` (${r.decision})` : ''} · project \`${r.firebase_project || 'n/a'}\` · started ${r.started_at}`,
    '',
    `Source: ${r.latest ? `${r.latest.value} for ${r.latest.period}` : 'n/a'} · stored: ${r.previous ? `${r.previous.value} for ${r.previous.latest_period}` : 'n/a'}`,
  ];
  if (r.error) lines.push('', `**${r.error.replace(/\|/g, '/')}**`);
  const notes = [...(r.validation?.errors || []), ...(r.validation?.warnings || [])];
  if (notes.length) lines.push('', ...notes.map((n) => `- ${n}`));
  if (['FAILED', 'REFUSED'].includes(r.status)) lines.push('', 'The stored document is unchanged.');
  return `${lines.join('\n')}\n`;
}

/**
 * @param {{ write?: boolean, reportDir?: string, now?: Date, env?: object, getDb?: Function, verifyProject?: Function,
 *   fetchDoc?: Function, backupWriter?: Function }} opts
 * @returns {Promise<object>} the report (status WRITTEN | DRY_RUN | SKIPPED | NOT_COMPARED | REFUSED | FAILED)
 */
async function runUpdate({
  write = false,
  reportDir = path.join(os.tmpdir(), 'cv-federal-unemployment'),
  now = new Date(),
  env = process.env,
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
  fetchDoc = F.fetchFederalUnemploymentDoc,
  backupWriter = (args) => require('./lib/firestore-doc-backup.cjs').createLocalBackupWriter()(args),
} = {}) {
  const startedAt = now.toISOString();
  const r = { target: `${COLLECTION}/${F.DOC_ID}`, write, started_at: startedAt, status: null, decision: null, error: null, firebase_project: null, latest: null, previous: null, validation: null, backup: null, fields_written: [] };
  let db = null;
  try {
    const fetched = await fetchDoc({ nowIso: startedAt });
    r.latest = { period: fetched.data && fetched.data.latest_period, value: fetched.data && fetched.data.value };
    r.validation = validateFetched(fetched, { now });
    if (r.validation.errors.length) { r.status = 'FAILED'; r.error = `validation failed: ${r.validation.errors.slice(0, 5).join('; ')}`; return r; }

    db = getDb();
    if (!db) {
      if (write) throw new Error('no Firebase credentials; nothing written');
      r.status = 'NOT_COMPARED';
      r.error = 'no Firebase credentials: fetched and validated only';
      return r;
    }
    r.firebase_project = await verifyProject();

    const sameStat = await db.collection(COLLECTION).where('country', '==', F.COUNTRY).where('statName', '==', F.STAT_NAME).get();
    const others = sameStat.docs.map((x) => x.id).filter((id) => id !== F.DOC_ID);
    if (others.length) { r.status = 'REFUSED'; r.error = `other ${COLLECTION} document(s) with the same country/statName: ${others.join(', ')}`; return r; }
    const ref = db.collection(COLLECTION).doc(F.DOC_ID);
    const snap = await ref.get();
    const existing = snap.exists ? snap.data() || {} : null;
    const cmp = compareWithStored(existing, fetched);
    r.decision = cmp.decision;
    if (cmp.previous) r.previous = cmp.previous;
    if (cmp.decision.startsWith('refuse')) { r.status = 'REFUSED'; r.error = cmp.reason; return r; }
    if (cmp.decision === 'skip_unchanged') { r.status = 'SKIPPED'; return r; }

    const fields = fieldsToWrite(fetched, cmp, { startedAt, env });
    r.fields_written = Object.keys(fields);
    if (!write) { r.status = 'DRY_RUN'; return r; }

    r.backup = await backupWriter({ collection: COLLECTION, docId: F.DOC_ID, data: existing, projectId: r.firebase_project });
    const seen = fingerprintExistingDocument(F.DOC_ID, existing);
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (!again.exists || fingerprintExistingDocument(F.DOC_ID, again.data() || {}) !== seen) throw new Error('the stored document changed after it was compared; nothing written');
      tx.set(ref, fields, { merge: true });
    });
    r.status = 'WRITTEN';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 500);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
    r.finished_at = new Date().toISOString();
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, 'federal-unemployment-report.json'), `${JSON.stringify(r, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(reportDir, 'federal-unemployment-summary.md'), renderSummary(r), 'utf8');
  }
  return r;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[federal-unemployment] ${err.message}`);
    process.exit(1);
  }
  console.log(args.write ? `[federal-unemployment] WRITE mode: ${COLLECTION}/${F.DOC_ID} is written if newer or revised` : '[federal-unemployment] dry run: nothing is written (pass --write to write)');
  runUpdate({ write: args.write, ...(args.reportDir && { reportDir: args.reportDir }) }).then((r) => {
    console.log(`[federal-unemployment] ${r.status}${r.decision ? ` (${r.decision})` : ''}: source ${r.latest ? `${r.latest.value} ${r.latest.period}` : 'n/a'}; stored ${r.previous ? `${r.previous.value} ${r.previous.latest_period}` : 'n/a'}`);
    if (r.error) console.log(`[federal-unemployment] ${r.error}`);
    for (const w of (r.validation && r.validation.warnings) || []) console.log(`[federal-unemployment] warning: ${w}`);
    if (['FAILED', 'REFUSED'].includes(r.status)) process.exitCode = 1;
  });
}

module.exports = { COLLECTION, MANAGED_BY, MAX_AGE_MONTHS, WRITABLE_FIELDS, parseArgs, validateFetched, compareWithStored, fieldsToWrite, renderSummary, runUpdate };
