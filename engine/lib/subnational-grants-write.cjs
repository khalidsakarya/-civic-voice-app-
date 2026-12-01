/**
 * Shared, guarded runner for the subnational_grants write scripts
 * (engine/canada-ns-write-grants.cjs, engine/canada-qc-write-grants.cjs).
 *
 * Same approach as engine/canada-unemployment-batch-write.cjs:
 *   - parseStrictArgs: only `--dry-run` is accepted; anything else stops the run before it connects to anything
 *   - Firebase project guard: the Admin SDK must be bound to civic-voice-5ea94 before the first read or write
 *   - assertTarget: approved collection, document id CA-XX, and the built document declares that same jurisdiction
 *   - refuseUnrelatedRecord: abort if the existing document belongs to another jurisdiction
 *   - mergeTransparencyDoc: ONE get, then set(..., { merge: true }); never deletes or replaces
 *   - dry run: reads the target document only, writes nothing and leaves no report file
 *
 * Added here (data minimisation): the stored document drops the builders' diagnostic fields (sample raw rows, header
 * list, warnings), every record must contain exactly the approved record fields, and no record text may look like an
 * email address, phone number or postal code (names only, as officially published).
 *
 * Scheduled refresh (--scheduled --report-dir=<dir>, run by .github/workflows/grants-update.yml through
 * engine/canada-grants-scheduled-update.cjs; the single-dataset scripts accept the same flags): for each dataset it
 * builds and VALIDATES the document (engine/lib/grants-update-checks.cjs), compares it with the stored document and
 * writes only newer-fiscal-year or revised data; unchanged data is skipped, and suspicious, incomplete, older or
 * mismatched data is refused so the last good snapshot stays. It never creates a document, never touches
 * verification_status or cv_data_id (the original verified write keeps its meaning) and records the automated refresh in
 * a separate data_refresh block. Reports go to --report-dir (a workflow artifact), never to engine/reports.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { tryGetFirestore, describeCredentialSource } = require('../firebase-admin-init.cjs');
const { verifyFirestoreProject } = require('./firestore-project-guard.cjs');
const { parseStrictArgs, assertTarget, refuseUnrelatedRecord } = require('./subnational-write-safeguards.cjs');
const { mergeTransparencyDoc, hasGrantsPayload } = require('./subnational-transparency-shared.cjs');
const G = require('./grants-update-checks.cjs');

const COLLECTION = 'subnational_grants';
const REPORTS_DIR = path.join(__dirname, '..', 'reports');

/** Builder diagnostics that are not stored (they hold raw sample rows, which can include unlisted individuals' names). */
const STRIP_KEYS = ['raw_first_rows', 'all_headers', 'warnings'];
const RECORD_KEYS = ['recipientName', 'typeLabel', 'typeColor', 'purpose', 'dept', 'fmtAmount', 'rawAmount', 'date'];
const PERSONAL_PATTERNS = [
  [/[^\s@]+@[^\s@]+\.[^\s@]+/, 'email address'],
  [/(?:\+?1[-.\s]?)?\(?\b\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/, 'phone number'],
  [/\b[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d\b/, 'postal code'],
];

/**
 * Returns the document that would be stored; throws if it violates the guards above.
 * @param {object} built builder output
 * @param {{ jurisdictionId: string, datasetId: string, verificationId: string, label: string, level: string }} t
 */
function prepareStoredDoc(built, t) {
  if (!hasGrantsPayload(built)) throw new Error('No grants payload (records array empty): refusing to write');
  if (built.modal_label !== t.label || (t.level && built.ui_modal_title !== t.label)) { // AB, BC and NB carry modal_label only
    throw new Error(`Refusing to write: the document label is "${built.modal_label}", expected the approved label "${t.label}".`);
  }
  if (t.level && built.ui_data_level !== t.level) {
    throw new Error(`Refusing to write: ui_data_level is "${built.ui_data_level}", expected "${t.level}".`);
  }
  const doc = { ...built };
  for (const k of STRIP_KEYS) delete doc[k];
  if (t.verificationId) { // a scheduled refresh passes none: the original verification metadata stays as written
    doc.verification_status = t.verificationId;
    doc.cv_data_id = t.datasetId;
  }
  assertTarget({ collection: COLLECTION, jurisdictionId: t.jurisdictionId, doc });

  const allowed = new Set([...RECORD_KEYS, ...(t.extraRecordKeys || [])]);
  doc.records.forEach((r, i) => {
    const extra = Object.keys(r).filter((k) => !allowed.has(k));
    if (extra.length) throw new Error(`Refusing to write: record ${i} has unapproved field(s): ${extra.join(', ')}`);
    for (const k of RECORD_KEYS) {
      const v = r[k];
      if (typeof v !== 'string') continue;
      for (const [re, what] of PERSONAL_PATTERNS) {
        if (re.test(v)) throw new Error(`Refusing to write: record ${i} field "${k}" looks like a ${what}`); // the value itself is never quoted (it would end up in logs and artifacts)
      }
    }
  });
  return doc;
}

/**
 * @param {object} t target definition: { jurisdictionId, datasetId, label, level, scriptName, build: () => Promise<object> }
 * @param {string[]} argv arguments after the script name
 * @param {{ getDb?: Function, verifyProject?: Function, now?: Date }} [inject] for tests
 */
async function runGrantsWrite(t, argv, { getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, now = new Date(), reportsDir = process.env.CV_REPORTS_DIR || REPORTS_DIR, env = process.env } = {}) {
  const tag = `[${t.scriptName}]`;
  const { flags, values } = parseStrictArgs(argv, { flags: ['--dry-run', '--scheduled'], values: ['--report-dir'] });
  const dryRun = flags.has('--dry-run');
  if (flags.has('--scheduled')) {
    if (!('--report-dir' in values)) throw new Error('--scheduled requires --report-dir=<directory> so reports are never written into engine/reports. Nothing was run.');
    return runGrantsScheduled([t], { dryRun, reportDir: values['--report-dir'], getDb, verifyProject, now, env });
  }
  if ('--report-dir' in values) throw new Error('--report-dir is only supported with --scheduled (manual runs write their reports to engine/reports). Nothing was run.');
  const writeAt = now.toISOString();
  const verificationId = `CV-REC-001-${writeAt.slice(0, 10)}-${t.datasetId}`;

  console.log(`${tag} ============================================`);
  console.log(dryRun ? `${tag} DRY RUN: no Firestore writes, no report files` : `${tag} THIS RUN WILL WRITE TO FIRESTORE (${COLLECTION}/${t.jurisdictionId}, merge)`);
  console.log(`${tag} ${t.jurisdictionId} ${t.datasetId} "${t.label}"  started ${writeAt}`);
  console.log(`${tag} ============================================`);

  const db = getDb();
  if (!db && !dryRun) {
    console.error(`${tag} FATAL: Firebase credentials not found (${describeCredentialSource()}).`);
    throw new Error('Firebase credentials not found');
  }
  if (db) {
    console.log(`${tag} Firebase connected (${describeCredentialSource()})`);
    console.log(`${tag} Firebase project verified: ${await verifyProject()}`);
  } else {
    console.warn(`${tag} Dry run without Firebase credentials: the target document will NOT be read.`);
  }

  const result = {
    run_type: dryRun ? 'DRY_RUN' : 'FIRESTORE_WRITE',
    write_at: writeAt,
    dataset_id: t.datasetId,
    jurisdiction_id: t.jurisdictionId,
    firestore_path: `${COLLECTION}/${t.jurisdictionId}`,
    write_mode: 'merge',
    verification_id: verificationId,
    modal_label: t.label,
    status: null,
    error: null,
  };
  try {
    console.log(`${tag} fetching and building the document...`);
    const stored = prepareStoredDoc(await t.build(), { ...t, verificationId });
    const wr = db
      ? await mergeTransparencyDoc(db, COLLECTION, t.jurisdictionId, stored, 'grants', { dryRun, beforeWrite: refuseUnrelatedRecord(t.jurisdictionId) })
      : null;
    if (dryRun) {
      result.status = 'DRY_RUN';
      if (wr) { const { written, dryRun: _d, ...existing } = wr; result.existing_document = existing; } // eslint-disable-line no-unused-vars
      else result.existing_document = 'not checked (no Firestore credentials)';
    } else {
      if (!wr || !wr.written) throw new Error(`mergeTransparencyDoc returned written=false: ${wr && wr.reason}`);
      result.status = 'WRITTEN';
    }
    result.fiscal_year = stored.fiscal_year;
    result.reporting_period = stored.reporting_period;
    result.source_url = stored.source_url;
    result.records_stored = stored.records.length;
    result.total_in_source = stored.total_in_source;
    result.fields = Object.keys(stored).sort();
    result.payload = stored; // exact document (fetched_at is added by mergeTransparencyDoc at write time)
  } catch (err) {
    result.status = 'FAILED';
    result.error = err.message || String(err);
  }
  if (db && typeof db.terminate === 'function') await db.terminate();

  console.log(`${tag} ${dryRun ? 'DRY RUN' : 'WRITE'} ${result.status}${result.error ? ': ' + result.error : ''}`);
  if (result.status !== 'FAILED') console.log(`${tag} ${result.records_stored} of ${result.total_in_source} records, fiscal year ${result.fiscal_year}, verification ${verificationId}`);

  if (dryRun) {
    console.log(`\n${JSON.stringify(result, null, 2)}`);
  } else {
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });
    const ts = writeAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
    const slim = { ...result };
    delete slim.payload;
    fs.writeFileSync(path.join(reportsDir, `${t.reportPrefix}-${ts}.json`), JSON.stringify(slim, null, 2), 'utf8');
    fs.writeFileSync(path.join(reportsDir, `${t.reportPrefix}-latest.json`), JSON.stringify(slim, null, 2), 'utf8');
  }
  if (result.status === 'FAILED') process.exitCode = 1;
  return result;
}

// ─── Scheduled refresh (opt-in: --scheduled) ─────────────────────────────────────────────────────────────────────────

/**
 * One dataset: build, guard, validate, compare with the stored document, then (unless dry run) merge-write the data
 * fields plus data_refresh. Never throws. Statuses: WRITTEN | DRY_RUN (would write) | SKIPPED (unchanged) | FAILED.
 */
async function runGrantsScheduledOne(db, t, startedAt, { dryRun = false, now = new Date(), env = process.env } = {}) {
  const tag = `[${t.scriptName}]`;
  const rule = G.RULES[t.jurisdictionId];
  const result = {
    jurisdiction_id: t.jurisdictionId,
    dataset_id: t.datasetId,
    modal_label: t.label,
    ui_data_level: t.level || null,
    level_label: rule.levelLabel || null,
    firestore_path: `${COLLECTION}/${t.jurisdictionId}`,
    write_mode: 'merge (data fields and data_refresh; verification metadata untouched)',
    status: null,
    decision: null,
    error: null,
    fiscal_year: null,
    previous_fiscal_year: null,
    records_stored: null,
    total_in_source: null,
    total_ratio: null,
    changed_fields: [],
    validation: { errors: [], warnings: [] },
    warnings: [],
    fields_written: [],
  };
  try {
    console.log(`${tag} ${t.jurisdictionId}: fetching and building the document...`);
    const stored = prepareStoredDoc(await t.build(), { ...t, verificationId: null });
    result.fiscal_year = stored.fiscal_year;
    result.records_stored = stored.records.length;
    result.total_in_source = rule.countField ? stored[rule.countField] : stored.total_in_source;

    const v = G.validateGrantsDoc(rule, stored, { now });
    result.validation = v;
    if (v.errors.length) throw new Error(`validation failed (the stored snapshot is untouched): ${v.errors.slice(0, 6).join('; ')}${v.errors.length > 6 ? ` (+${v.errors.length - 6} more)` : ''}`);

    const snap = await db.collection(COLLECTION).doc(t.jurisdictionId).get();
    refuseUnrelatedRecord(t.jurisdictionId)(snap);
    const cmp = G.compareGrantsWithExisting(rule, snap.exists ? snap.data() || {} : null, stored);
    result.decision = cmp.decision;
    result.total_ratio = cmp.ratio;
    result.changed_fields = cmp.changedFields;
    result.warnings.push(...cmp.warnings);
    if (cmp.previous) result.previous_fiscal_year = cmp.previous.fiscal_year;
    if (cmp.decision.startsWith('refuse')) throw new Error(cmp.reason);
    if (cmp.decision === 'skip_unchanged') {
      result.status = 'SKIPPED';
      console.log(`${tag} ${t.jurisdictionId}: unchanged (fiscal year ${stored.fiscal_year}, ${result.records_stored} of ${result.total_in_source}); nothing written`);
      return result;
    }

    const payload = {
      ...G.grantsFieldsToStore(stored),
      data_refresh: G.buildGrantsDataRefresh({ decision: cmp.decision, previous: cmp.previous, doc: stored, changedFields: cmp.changedFields, refreshedAt: startedAt, countField: rule.countField, env }),
    };
    assertTarget({ collection: COLLECTION, jurisdictionId: t.jurisdictionId, doc: payload });
    result.fields_written = Object.keys(payload);
    if (dryRun) {
      result.status = 'DRY_RUN';
    } else {
      const wr = await mergeTransparencyDoc(db, COLLECTION, t.jurisdictionId, payload, 'grants', { beforeWrite: refuseUnrelatedRecord(t.jurisdictionId) });
      if (!wr.written) throw new Error(`mergeTransparencyDoc returned written=false: ${wr.reason}`);
      result.status = 'WRITTEN';
    }
    console.log(`${tag} ${t.jurisdictionId}: ${dryRun ? 'would write' : 'WRITTEN'} (${cmp.decision}) fiscal year ${stored.fiscal_year}, previously ${result.previous_fiscal_year}`);
  } catch (err) {
    result.status = 'FAILED';
    result.error = err.message || String(err);
    console.log(`${tag} ${t.jurisdictionId}: FAILED (${result.error.slice(0, 200)}); the stored snapshot is unchanged`);
  }
  return result;
}

/**
 * @param {object[]} targets target definitions (see runGrantsWrite)
 * @param {{ dryRun?: boolean, reportDir: string, getDb?: Function, verifyProject?: Function, now?: Date, env?: object }} opts
 */
async function runGrantsScheduled(targets, { dryRun = false, reportDir, getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, now = new Date(), env = process.env, logTag = '[canada-grants-scheduled-update]' } = {}) {
  if (!reportDir) throw new Error('a report directory is required for a scheduled run');
  const startedAt = now.toISOString();
  const tag = logTag;
  console.log(`${tag} ============================================`);
  console.log(dryRun ? `${tag} SCHEDULED CHECK: validate and compare only, no Firestore writes` : `${tag} SCHEDULED UPDATE: newer or revised data will be merge-written`);
  console.log(`${tag} Datasets in this run: ${targets.map((t) => t.jurisdictionId).join(', ')}`);
  console.log(`${tag} Started: ${startedAt}`);
  console.log(`${tag} ============================================`);

  const db = getDb();
  if (!db) throw new Error(`Firebase credentials not found (a scheduled run always reads the stored documents). Credential source: ${describeCredentialSource()}`);
  console.log(`${tag} Firebase connected (${describeCredentialSource()})`);
  // Refuses (throws) unless the SDK is bound to civic-voice-5ea94; runs before the first read or write.
  const projectId = await verifyProject();
  console.log(`${tag} Firebase project verified: ${projectId}`);

  const results = [];
  for (const t of targets) {
    // Sequential; one failing dataset never blocks the other (runGrantsScheduledOne never throws).
    // eslint-disable-next-line no-await-in-loop
    results.push(await runGrantsScheduledOne(db, t, startedAt, { dryRun, now, env }));
  }
  if (typeof db.terminate === 'function') await db.terminate();

  const report = {
    run_type: dryRun ? 'SCHEDULED_CHECK' : 'SCHEDULED_UPDATE',
    started_at: startedAt,
    firebase_project: projectId,
    scope: 'Grants and transfers only (subnational_grants): CA-NS Agriculture Funding (named recipients) and CA-QC Government Transfer Spending by Program (program/category level); merge-only; verification metadata untouched',
    workflow_run: env.GITHUB_RUN_ID ? { id: String(env.GITHUB_RUN_ID), attempt: env.GITHUB_RUN_ATTEMPT ? String(env.GITHUB_RUN_ATTEMPT) : null, event: env.GITHUB_EVENT_NAME || null } : null,
    datasets_attempted: targets.map((t) => t.jurisdictionId),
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
  fs.writeFileSync(path.join(reportDir, 'grants-run-report.json'), JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(path.join(reportDir, 'grants-run-summary.md'), G.renderGrantsSummaryMarkdown(report), 'utf8');

  console.log(`\n${tag} ============ SCHEDULED RUN SUMMARY ============`);
  for (const r of results) {
    console.log(`  ${r.status === 'FAILED' ? '✗' : '✓'} ${r.jurisdiction_id.padEnd(6)} ${r.status.padEnd(8)} ${r.decision || ''}${r.fiscal_year ? `  FY ${r.fiscal_year}` : ''}${r.error ? `  — ${r.error.slice(0, 140)}` : ''}`);
  }
  const s = report.summary;
  console.log(`\n  written ${s.written} · would write ${s.would_write} · unchanged ${s.skipped_unchanged} · failed ${s.failed}`);
  console.log(`  Reports: ${path.join(reportDir, 'grants-run-report.json')}, grants-run-summary.md`);
  if (s.failed) process.exitCode = 1;
  return report;
}

module.exports = { COLLECTION, STRIP_KEYS, RECORD_KEYS, PERSONAL_PATTERNS, prepareStoredDoc, runGrantsWrite, runGrantsScheduled, runGrantsScheduledOne };
