/**
 * ============================================================================
 * ⚠️  THIS SCRIPT WRITES TO FIRESTORE WHEN EXECUTED.  ⚠️
 * ============================================================================
 *
 * Batch unemployment write for all 11 provinces/territories whose StatCan
 * fetch was confirmed working via the WDS reliability helper
 * (engine/lib/subnational-unemployment-monthly.cjs, statcanWdsPostJson —
 * see engine/reports/statcan-wds-reliability-test-latest.json) but whose
 * Firestore write is still pending because the project's Firestore quota was
 * exhausted (RESOURCE_EXHAUSTED) at the time each was dry-run tested.
 *
 * PREPARED IN ADVANCE — NOT RUN YET. Do not execute this script until the
 * Firestore quota has been confirmed clear (e.g. via a single lightweight
 * read probe). See engine/reports/canada-pending-write-queue-latest.json
 * for the full context this script was built from.
 *
 * Jurisdictions written (CV-DATA-XX-001, target
 * subnational_economic_social_stats/CA-XX, merge-only):
 *   CA-AB, CA-QC, CA-SK, CA-MB, CA-NS, CA-NB, CA-NL, CA-PE  (Table 14-10-0287-01)
 *   CA-YT, CA-NT, CA-NU                                     (Table 14-10-0292-01, territorial)
 *
 * Safety:
 *   - This module does NOT execute on require()/import — main() only runs
 *     when this file is invoked directly (`node engine/canada-unemployment-batch-write.cjs`).
 *   - Each jurisdiction's fetch+write is independently wrapped: a failure
 *     (fetch error, ECONNRESET recurrence, Firestore error, etc.) marks that
 *     jurisdiction FAILED and the batch continues to the next one — one bad
 *     jurisdiction never aborts the whole run.
 *   - merge-only writes via mergeTransparencyDoc(..., 'economic') — never
 *     overwrites unrelated fields already on each CA-XX economic doc (e.g.
 *     any existing non-unemployment fields), and never writes charities or
 *     grants collections.
 *
 * Usage (only after Firestore quota is confirmed clear):
 *   node engine/canada-unemployment-batch-write.cjs
 *
 * Optional: restrict to a subset for a smaller/safer first batch, e.g. after
 * confirming quota with a single write:
 *   node engine/canada-unemployment-batch-write.cjs --only=CA-YT
 *   node engine/canada-unemployment-batch-write.cjs --only=CA-AB,CA-QC,CA-SK
 *
 * Rehearsal (fetch + validate + read ONLY each target document; writes nothing and leaves no report files):
 *   node engine/canada-unemployment-batch-write.cjs --dry-run --only=CA-YT
 *
 * Scheduled refresh (GitHub Actions, .github/workflows/unemployment-update.yml): --scheduled
 *   node engine/canada-unemployment-batch-write.cjs --scheduled --report-dir=<dir> [--dry-run] [--only=CA-XX,...]
 *   Covers all 13 jurisdictions. For each one it builds and VALIDATES the new series, compares it with the stored
 *   document and writes only if the data is newer (or revised); unchanged data is skipped and OLDER data is refused.
 *   It never creates a document, and it writes only the unemployment_* fields plus a data_refresh provenance block, so
 *   cv_data_id, verification_status, licence_note and other datasets sharing a document (Ontario) are untouched.
 *   Provincial monthly rates and territorial three-month moving averages are validated as separate shapes. A failure
 *   in one jurisdiction keeps its last good Firestore data and fails the run; the others still proceed. Reports go to
 *   --report-dir (a workflow artifact), never to engine/reports. --dry-run checks and reports without writing.
 *
 * Safeguards (engine/lib/subnational-write-safeguards.cjs, engine/lib/firestore-project-guard.cjs):
 *   - arguments other than --dry-run and --only=<ids> are rejected before anything runs, and so is any
 *     --only id that is not one of the 11 jurisdictions below (no silent typos);
 *   - the Admin SDK must be bound to Firebase project civic-voice-5ea94 before the first read or write;
 *   - each target is validated (approved collection, id CA-XX, built document declares that same CA-XX);
 *   - writes are merge-only and abort for a jurisdiction whose existing document belongs to another
 *     jurisdiction; nothing is ever deleted or replaced wholesale.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { tryGetFirestore, describeCredentialSource } = require('./firebase-admin-init.cjs');
const { mergeTransparencyDoc, hasEconomicPayload } = require('./lib/subnational-transparency-shared.cjs');
const { parseStrictArgs, assertTarget, refuseUnrelatedRecord } = require('./lib/subnational-write-safeguards.cjs');
const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
const U = require('./lib/unemployment-update-checks.cjs');

const REPORTS_DIR = path.join(__dirname, 'reports');
const COLLECTION = 'subnational_economic_social_stats';
const VERIFICATION_DATE = '2026-11-29';

/**
 * One entry per jurisdiction. `mod` is lazily required inside runOne() so
 * that importing this file never triggers any of the province/territory
 * modules' own module-load side effects beyond a plain require() (none of
 * them have any — this is just extra caution).
 */
const JURISDICTIONS = [
  { id: 'CA-AB', code: 'AB', modPath: './lib/subnational-transparency-ca-ab.cjs', datasetId: 'CV-DATA-AB-001', table: '14-10-0287-01' },
  { id: 'CA-QC', code: 'QC', modPath: './lib/subnational-transparency-ca-qc.cjs', datasetId: 'CV-DATA-QC-001', table: '14-10-0287-01' },
  { id: 'CA-SK', code: 'SK', modPath: './lib/subnational-transparency-ca-sk.cjs', datasetId: 'CV-DATA-SK-001', table: '14-10-0287-01' },
  { id: 'CA-MB', code: 'MB', modPath: './lib/subnational-transparency-ca-mb.cjs', datasetId: 'CV-DATA-MB-001', table: '14-10-0287-01' },
  { id: 'CA-NS', code: 'NS', modPath: './lib/subnational-transparency-ca-ns.cjs', datasetId: 'CV-DATA-NS-001', table: '14-10-0287-01' },
  { id: 'CA-NB', code: 'NB', modPath: './lib/subnational-transparency-ca-nb.cjs', datasetId: 'CV-DATA-NB-001', table: '14-10-0287-01' },
  { id: 'CA-NL', code: 'NL', modPath: './lib/subnational-transparency-ca-nl.cjs', datasetId: 'CV-DATA-NL-001', table: '14-10-0287-01' },
  { id: 'CA-PE', code: 'PE', modPath: './lib/subnational-transparency-ca-pe.cjs', datasetId: 'CV-DATA-PE-001', table: '14-10-0287-01' },
  { id: 'CA-YT', code: 'YT', modPath: './lib/subnational-transparency-ca-yt.cjs', datasetId: 'CV-DATA-YT-001', table: '14-10-0292-01' },
  { id: 'CA-NT', code: 'NT', modPath: './lib/subnational-transparency-ca-nt.cjs', datasetId: 'CV-DATA-NT-001', table: '14-10-0292-01' },
  { id: 'CA-NU', code: 'NU', modPath: './lib/subnational-transparency-ca-nu.cjs', datasetId: 'CV-DATA-NU-001', table: '14-10-0292-01' },
];

/**
 * Ontario and British Columbia already have unemployment series (written earlier by other scripts; the Ontario document
 * also carries budget, GDP, crime and other datasets). They are refreshed ONLY by --scheduled mode, which writes just the
 * unemployment_* fields, so the manual full-document batch above never touches them.
 */
const REFRESH_ONLY_JURISDICTIONS = [
  { id: 'CA-ON', code: 'ON', modPath: './lib/subnational-transparency-ca-on.cjs', datasetId: 'CV-DATA-002', table: '14-10-0287-01' },
  { id: 'CA-BC', code: 'BC', modPath: './lib/subnational-transparency-ca-bc.cjs', datasetId: 'CV-DATA-BC-001', table: '14-10-0287-01' },
];
const SCHEDULED_JURISDICTIONS = [...JURISDICTIONS, ...REFRESH_ONLY_JURISDICTIONS];

/**
 * Strict: only `--dry-run` and `--only=CA-XX[,CA-YY…]` are accepted. Unknown arguments, repeated flags, an
 * empty list and ids that are not in JURISDICTIONS all throw, so nothing runs on a typo.
 * @returns {{ dryRun: boolean, only: Set<string>|null }}
 */
function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--dry-run', '--scheduled'], values: ['--only', '--report-dir'] });
  const scheduled = flags.has('--scheduled');
  if (!scheduled && '--report-dir' in values) throw new Error('--report-dir is only supported with --scheduled (manual runs write their reports to engine/reports). Nothing was run.');
  if (scheduled && !('--report-dir' in values)) throw new Error('--scheduled requires --report-dir=<directory> so reports are never written into engine/reports. Nothing was run.');
  let only = null;
  if ('--only' in values) {
    const ids = values['--only'].split(',').map((s) => s.trim().toUpperCase());
    const known = new Set((scheduled ? SCHEDULED_JURISDICTIONS : JURISDICTIONS).map((j) => j.id));
    const bad = ids.filter((id) => !known.has(id));
    if (bad.length || ids.some((id) => !id)) {
      throw new Error(`--only contains ${bad.length ? `unknown jurisdiction(s) ${bad.map((b) => `"${b}"`).join(', ')}` : 'an empty entry'}. Valid: ${[...known].join(', ')}. Nothing was run.`);
    }
    only = new Set(ids);
  }
  const base = { dryRun: flags.has('--dry-run'), only };
  return scheduled ? { ...base, scheduled: true, reportDir: values['--report-dir'] } : base;
}

/**
 * Fetch + merge-write one jurisdiction's unemployment doc. Never throws —
 * always returns a result object with status WRITTEN or FAILED, so the
 * caller's batch loop never needs its own try/catch.
 */
async function runOne(db, entry, writeAt, { dryRun = false, loadModule = (p) => require(p) } = {}) {
  const result = {
    dry_run: dryRun,
    dataset_id: entry.datasetId,
    jurisdiction_id: entry.id,
    dataset_name: `Statistics Canada — ${entry.id} Unemployment (Table ${entry.table})`,
    verification_id: `CV-REC-001-${VERIFICATION_DATE}-${entry.datasetId}`,
    firestore_path: `${COLLECTION}/${entry.id}`,
    write_mode: 'merge',
    write_at: writeAt,
    statcan_table: entry.table,
    coordinate: null,
    source_url: null,
    status: null,
    error: null,
    reporting_period: null,
    records_written: null,
    latest_rate: null,
    latest_period: null,
    fields_written: [],
    sample_written: [],
    warnings: [],
    ui_renderable: true,
  };

  try {
    const mod = loadModule(entry.modPath);
    const coordKey = `STATCAN_${entry.code}_COORD`;
    result.coordinate = mod[coordKey] || null;

    console.log(`[canada-unemployment-batch-write] ${entry.id} (${entry.datasetId}): fetching coord ${result.coordinate} (Table ${entry.table})…`);
    const doc = await mod.buildEconomic();

    const notes = doc?.data_status?.notes || [];
    if (notes.length) result.warnings.push(...notes);

    if (!hasEconomicPayload(doc)) {
      throw new Error(`No economic payload (unemployment series empty) — refusing to write. Notes: ${notes.join('; ') || 'none'}`);
    }

    doc.verification_status = result.verification_id;
    doc.licence_note = `Statistics Canada Open Licence. Attribution: "Statistics Canada. Table ${entry.table}."`;
    doc.cv_data_id = entry.datasetId;

    assertTarget({ collection: COLLECTION, jurisdictionId: entry.id, doc });

    if (dryRun && !db) {
      result.status = 'DRY_RUN';
      result.existing_document = 'not checked (no Firestore credentials available in this dry run)';
    } else {
      console.log(`[canada-unemployment-batch-write] ${entry.id} (${entry.datasetId}): ${dryRun ? 'DRY RUN — reading the target document only (no write)' : 'writing to Firestore (merge)…'}`);
      const wr = await mergeTransparencyDoc(db, COLLECTION, entry.id, doc, 'economic', { dryRun, beforeWrite: refuseUnrelatedRecord(entry.id) });
      if (dryRun) {
        result.status = 'DRY_RUN';
        const { written, dryRun: _d, ...existing } = wr; // eslint-disable-line no-unused-vars
        result.existing_document = existing;
      } else {
        if (!wr.written) throw new Error(`mergeTransparencyDoc returned written=false: ${wr.reason}`);
        result.status = 'WRITTEN';
      }
    }
    result.reporting_period = doc.unemployment_reporting_period || doc.reporting_period || null;
    result.source_url = doc.unemployment_source_url || mod.SOURCES?.unemployment || null;
    result.latest_rate = doc.unemployment_latest_rate ?? null;
    result.latest_period = doc.unemployment_latest_period ?? null;

    const series = doc.unemployment_series_monthly || doc.unemployment_series_rolling_3_month || [];
    result.records_written = dryRun ? 0 : series.length;
    if (dryRun) result.records_that_would_be_written = series.length;
    result.sample_written = series.slice(-3);
    result.fields_written = Object.keys(doc).filter((k) => doc[k] != null);

    console.log(`[canada-unemployment-batch-write] ${entry.id} ${dryRun ? 'DRY RUN (nothing written)' : 'WRITTEN'} — ${result.latest_rate}% (${result.latest_period}), ${series.length} monthly points.`);
  } catch (err) {
    result.status = 'FAILED';
    result.error = err.message || String(err);
    console.log(`[canada-unemployment-batch-write] ${entry.id} FAILED — ${result.error.slice(0, 160)}`);
  }

  return result;
}

/**
 * @param {Set<string>|null} only
 * @param {{ dryRun?: boolean, getDb?: Function, verifyProject?: Function, loadModule?: Function }} [opts]  injectable for tests
 */
async function runBatch(only, { dryRun = false, getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, loadModule } = {}) {
  const writeAt = new Date().toISOString();
  const targets = only ? JURISDICTIONS.filter((j) => only.has(j.id)) : JURISDICTIONS;

  console.log('[canada-unemployment-batch-write] ============================================');
  console.log(dryRun
    ? '[canada-unemployment-batch-write] DRY RUN — no Firestore writes, no report files'
    : '[canada-unemployment-batch-write] ⚠️  THIS RUN WILL WRITE TO FIRESTORE  ⚠️');
  console.log(`[canada-unemployment-batch-write] Jurisdictions in this run: ${targets.map((t) => t.id).join(', ')}`);
  console.log(`[canada-unemployment-batch-write] Started: ${writeAt}`);
  console.log('[canada-unemployment-batch-write] ============================================');

  const db = getDb();
  if (!db && !dryRun) {
    console.error('[canada-unemployment-batch-write] FATAL: Firebase credentials not found.');
    console.error('[canada-unemployment-batch-write] Credential source:', describeCredentialSource());
    process.exit(1);
  }
  if (db) {
    console.log(`[canada-unemployment-batch-write] Firebase connected (${describeCredentialSource()})`);
    // Refuses (throws) unless the SDK is bound to civic-voice-5ea94; runs before the first read or write.
    const projectId = await verifyProject();
    console.log(`[canada-unemployment-batch-write] Firebase project verified: ${projectId}`);
  } else {
    console.warn('[canada-unemployment-batch-write] Dry run without Firebase credentials: target documents will NOT be read.');
  }

  const results = [];
  for (const entry of targets) {
    // Sequential, not Promise.all — keeps StatCan WDS load gentle and keeps
    // per-jurisdiction console output readable; a slow/failed jurisdiction
    // never blocks the others since runOne() never throws.
    // eslint-disable-next-line no-await-in-loop
    results.push(await runOne(db, entry, writeAt, { dryRun, loadModule }));
  }

  if (db) await db.terminate();

  const report = {
    run_type: dryRun ? 'DRY_RUN' : 'FIRESTORE_WRITE_BATCH',
    write_at: writeAt,
    scope: 'Unemployment only (subnational_economic_social_stats), merge-only, all provinces/territories confirmed working via the StatCan WDS reliability helper',
    jurisdictions_attempted: targets.map((t) => t.id),
    datasets: results,
    summary: {
      total_attempted: results.length,
      written: results.filter((r) => r.status === 'WRITTEN').length,
      dry_run_ok: results.filter((r) => r.status === 'DRY_RUN').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      warnings_total: results.reduce((s, r) => s + (r.warnings?.length || 0), 0),
    },
  };

  if (dryRun) {
    // A dry run leaves no files behind and never touches the committed write reports.
    console.log('\n[canada-unemployment-batch-write] ============ DRY RUN SUMMARY ============');
    for (const r of results) {
      console.log(`  ${r.status === 'DRY_RUN' ? '✓' : '✗'} ${r.jurisdiction_id.padEnd(6)} ${r.dataset_id}  ${r.status}${r.latest_rate != null ? `  ${r.latest_rate}% (${r.latest_period})` : ''}${r.error ? `  — ${r.error.slice(0, 100)}` : ''}`);
    }
    console.log(`\n  OK: ${report.summary.dry_run_ok}/${report.summary.total_attempted} · Firestore writes: 0`);
    console.log(`\n${JSON.stringify(report, null, 2)}`);
    if (report.summary.failed) process.exitCode = 1;
    return report;
  }

  if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const ts = writeAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const reportPath = path.join(REPORTS_DIR, `canada-unemployment-batch-write-${ts}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  const latestPath = path.join(REPORTS_DIR, 'canada-unemployment-batch-write-latest.json');
  fs.writeFileSync(latestPath, JSON.stringify(report, null, 2), 'utf8');

  console.log('\n[canada-unemployment-batch-write] ============ BATCH SUMMARY ============');
  for (const r of results) {
    const icon = r.status === 'WRITTEN' ? '✓' : '✗';
    console.log(`  ${icon} ${r.jurisdiction_id.padEnd(6)} ${r.dataset_id}  ${r.status}${r.latest_rate != null ? `  ${r.latest_rate}% (${r.latest_period})` : ''}${r.error ? `  — ${r.error.slice(0, 100)}` : ''}`);
  }
  console.log(`\n  Written: ${report.summary.written}/${report.summary.total_attempted}`);
  console.log(`  Report: ${reportPath}`);
  console.log(`  Latest: ${latestPath}`);
  console.log('\n[canada-unemployment-batch-write] done.');
  if (report.summary.failed) process.exitCode = 1;

  return report;
}

// ─── Scheduled refresh (opt-in: --scheduled) ─────────────────────────────────────────────────────────────────────────

/**
 * One jurisdiction: build, validate, compare with the stored document, then (unless dry run) merge-write only the
 * unemployment fields. Never throws. Statuses: WRITTEN | DRY_RUN (would write) | SKIPPED (unchanged) | FAILED.
 */
async function runScheduledOne(db, entry, startedAt, { dryRun = false, loadModule = (m) => require(m), now = new Date(), env = process.env } = {}) {
  const shape = U.shapeFor(entry);
  const result = {
    jurisdiction_id: entry.id,
    dataset_id: entry.datasetId,
    kind: shape.kind,
    measure: shape.kind === 'territorial' ? 'three-month moving average (seasonally adjusted)' : 'monthly rate (seasonally adjusted)',
    statcan_table: entry.table,
    firestore_path: `${COLLECTION}/${entry.id}`,
    write_mode: 'merge (unemployment_* fields and data_refresh only)',
    status: null,
    decision: null,
    error: null,
    latest_rate: null,
    latest_period: null,
    previous_latest_rate: null,
    previous_latest_period: null,
    series_points: null,
    changed_points: null,
    validation: { errors: [], warnings: [] },
    warnings: [],
    fields_written: [],
  };
  try {
    const mod = loadModule(entry.modPath);
    const built = await mod.buildEconomic();
    const notes = built?.data_status?.notes || [];
    if (notes.length) result.warnings.push(...notes);
    if (!hasEconomicPayload(built)) throw new Error(`No unemployment series returned. Notes: ${notes.join('; ') || 'none'}`);

    const v = U.validateUnemploymentDoc(entry, built, { now });
    result.validation = { errors: v.errors, warnings: v.warnings };
    result.latest_rate = built.unemployment_latest_rate ?? null;
    result.latest_period = built.unemployment_latest_period ?? null;
    result.series_points = Array.isArray(built[shape.seriesField]) ? built[shape.seriesField].length : null;
    if (v.errors.length) throw new Error(`validation failed (the stored data is untouched): ${v.errors.slice(0, 6).join('; ')}${v.errors.length > 6 ? ` (+${v.errors.length - 6} more)` : ''}`);
    assertTarget({ collection: COLLECTION, jurisdictionId: entry.id, doc: built });

    const snap = await db.collection(COLLECTION).doc(entry.id).get();
    if (!snap.exists) throw new Error('the target document does not exist; the first write for a jurisdiction is a manual, verified write');
    refuseUnrelatedRecord(entry.id)(snap);
    const existing = snap.data() || {};
    const cmp = U.compareWithExisting(existing, built, shape);
    result.decision = cmp.decision;
    result.changed_points = cmp.changedPoints ?? null;
    if (cmp.previous) { result.previous_latest_period = cmp.previous.label; result.previous_latest_rate = cmp.previous.rate; }
    if (cmp.decision.startsWith('refuse')) throw new Error(cmp.reason);
    if (cmp.decision === 'skip_unchanged') {
      result.status = 'SKIPPED';
      console.log(`[canada-unemployment-batch-write] ${entry.id}: unchanged (${result.latest_rate}%, ${result.latest_period}); nothing written`);
      return result;
    }

    const stored = {
      ...U.unemploymentFieldsOnly(built),
      data_refresh: U.buildDataRefresh({ decision: cmp.decision, previous: cmp.previous, latestPeriod: built.unemployment_latest_period, shape, refreshedAt: startedAt, env }),
    };
    assertTarget({ collection: COLLECTION, jurisdictionId: entry.id, doc: stored });
    result.fields_written = Object.keys(stored);
    if (dryRun) {
      result.status = 'DRY_RUN';
    } else {
      const wr = await mergeTransparencyDoc(db, COLLECTION, entry.id, stored, 'economic', { beforeWrite: refuseUnrelatedRecord(entry.id) });
      if (!wr.written) throw new Error(`mergeTransparencyDoc returned written=false: ${wr.reason}`);
      result.status = 'WRITTEN';
    }
    console.log(`[canada-unemployment-batch-write] ${entry.id}: ${dryRun ? 'would write' : 'WRITTEN'} (${cmp.decision}) ${result.latest_rate}% (${result.latest_period}), previously ${result.previous_latest_period}`);
  } catch (err) {
    result.status = 'FAILED';
    result.error = err.message || String(err);
    console.log(`[canada-unemployment-batch-write] ${entry.id}: FAILED (${result.error.slice(0, 200)}); the stored document is unchanged`);
  }
  return result;
}

/**
 * @param {Set<string>|null} only
 * @param {{ dryRun?: boolean, reportDir: string, getDb?: Function, verifyProject?: Function, loadModule?: Function, now?: Date, env?: object }} opts
 */
async function runScheduledUpdate(only, { dryRun = false, reportDir, getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, loadModule, now = new Date(), env = process.env } = {}) {
  if (!reportDir) throw new Error('a report directory is required for a scheduled run');
  const startedAt = now.toISOString();
  const targets = only ? SCHEDULED_JURISDICTIONS.filter((j) => only.has(j.id)) : SCHEDULED_JURISDICTIONS;

  console.log('[canada-unemployment-batch-write] ============================================');
  console.log(dryRun
    ? '[canada-unemployment-batch-write] SCHEDULED CHECK: validate and compare only, no Firestore writes'
    : '[canada-unemployment-batch-write] SCHEDULED UPDATE: newer or revised data will be merge-written');
  console.log(`[canada-unemployment-batch-write] Jurisdictions in this run: ${targets.map((t) => t.id).join(', ')}`);
  console.log(`[canada-unemployment-batch-write] Started: ${startedAt}`);
  console.log('[canada-unemployment-batch-write] ============================================');

  const db = getDb();
  if (!db) throw new Error(`Firebase credentials not found (a scheduled run always reads the stored documents). Credential source: ${describeCredentialSource()}`);
  console.log(`[canada-unemployment-batch-write] Firebase connected (${describeCredentialSource()})`);
  // Refuses (throws) unless the SDK is bound to civic-voice-5ea94; runs before the first read or write.
  const projectId = await verifyProject();
  console.log(`[canada-unemployment-batch-write] Firebase project verified: ${projectId}`);

  const results = [];
  for (const entry of targets) {
    // Sequential: gentle on the Statistics Canada service; one failure never blocks the others (runScheduledOne never throws).
    // eslint-disable-next-line no-await-in-loop
    results.push(await runScheduledOne(db, entry, startedAt, { dryRun, loadModule, now, env }));
  }
  if (db) await db.terminate();

  const report = {
    run_type: dryRun ? 'SCHEDULED_CHECK' : 'SCHEDULED_UPDATE',
    started_at: startedAt,
    firebase_project: projectId,
    scope: 'Unemployment only (subnational_economic_social_stats); provincial monthly rates and territorial three-month moving averages kept separate; merge-only, unemployment_* fields and data_refresh only',
    workflow_run: env.GITHUB_RUN_ID ? { id: String(env.GITHUB_RUN_ID), attempt: env.GITHUB_RUN_ATTEMPT ? String(env.GITHUB_RUN_ATTEMPT) : null, event: env.GITHUB_EVENT_NAME || null } : null,
    jurisdictions_attempted: targets.map((t) => t.id),
    datasets: results,
    summary: {
      total_attempted: results.length,
      written: results.filter((r) => r.status === 'WRITTEN').length,
      would_write: results.filter((r) => r.status === 'DRY_RUN').length,
      skipped_unchanged: results.filter((r) => r.status === 'SKIPPED').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      warnings_total: results.reduce((s, r) => s + (r.warnings?.length || 0) + (r.validation?.warnings?.length || 0), 0),
    },
  };

  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'unemployment-run-report.json'), JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(path.join(reportDir, 'unemployment-run-summary.md'), U.renderSummaryMarkdown(report), 'utf8');

  console.log('\n[canada-unemployment-batch-write] ============ SCHEDULED RUN SUMMARY ============');
  for (const r of results) {
    console.log(`  ${r.status === 'FAILED' ? '✗' : '✓'} ${r.jurisdiction_id.padEnd(6)} ${r.status.padEnd(8)} ${r.decision || ''}${r.latest_rate != null ? `  ${r.latest_rate}% (${r.latest_period})` : ''}${r.error ? `  — ${r.error.slice(0, 120)}` : ''}`);
  }
  const s = report.summary;
  console.log(`\n  written ${s.written} · would write ${s.would_write} · unchanged ${s.skipped_unchanged} · failed ${s.failed}`);
  console.log(`  Reports: ${path.join(reportDir, 'unemployment-run-report.json')}, unemployment-run-summary.md`);
  if (s.failed) process.exitCode = 1;
  return report;
}

// Only executes when run directly (`node engine/canada-unemployment-batch-write.cjs`).
// require()-ing this module elsewhere never triggers a Firestore write.
if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[canada-unemployment-batch-write] ${err.message}`);
    process.exit(1);
  }
  (args.scheduled ? runScheduledUpdate(args.only, { dryRun: args.dryRun, reportDir: args.reportDir }) : runBatch(args.only, { dryRun: args.dryRun })).catch((err) => {
    console.error('[canada-unemployment-batch-write] fatal:', err);
    process.exit(1);
  });
}

module.exports = { runBatch, runOne, runScheduledUpdate, runScheduledOne, parseArgs, JURISDICTIONS, REFRESH_ONLY_JURISDICTIONS, SCHEDULED_JURISDICTIONS, COLLECTION };
