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
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { tryGetFirestore, describeCredentialSource } = require('../firebase-admin-init.cjs');
const { verifyFirestoreProject } = require('./firestore-project-guard.cjs');
const { parseStrictArgs, assertTarget, refuseUnrelatedRecord } = require('./subnational-write-safeguards.cjs');
const { mergeTransparencyDoc, hasGrantsPayload } = require('./subnational-transparency-shared.cjs');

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
  if (built.modal_label !== t.label || built.ui_modal_title !== t.label) {
    throw new Error(`Refusing to write: the document label is "${built.modal_label}", expected the approved label "${t.label}".`);
  }
  if (built.ui_data_level !== t.level) {
    throw new Error(`Refusing to write: ui_data_level is "${built.ui_data_level}", expected "${t.level}".`);
  }
  const doc = { ...built };
  for (const k of STRIP_KEYS) delete doc[k];
  doc.verification_status = t.verificationId;
  doc.cv_data_id = t.datasetId;
  assertTarget({ collection: COLLECTION, jurisdictionId: t.jurisdictionId, doc });

  const allowed = new Set(RECORD_KEYS);
  doc.records.forEach((r, i) => {
    const extra = Object.keys(r).filter((k) => !allowed.has(k));
    if (extra.length) throw new Error(`Refusing to write: record ${i} has unapproved field(s): ${extra.join(', ')}`);
    for (const k of RECORD_KEYS) {
      const v = r[k];
      if (typeof v !== 'string') continue;
      for (const [re, what] of PERSONAL_PATTERNS) {
        if (re.test(v)) throw new Error(`Refusing to write: record ${i} field "${k}" looks like a ${what}: "${v.slice(0, 40)}"`);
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
async function runGrantsWrite(t, argv, { getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, now = new Date(), reportsDir = process.env.CV_REPORTS_DIR || REPORTS_DIR } = {}) {
  const tag = `[${t.scriptName}]`;
  const { flags } = parseStrictArgs(argv, { flags: ['--dry-run'] });
  const dryRun = flags.has('--dry-run');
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

module.exports = { COLLECTION, STRIP_KEYS, RECORD_KEYS, PERSONAL_PATTERNS, prepareStoredDoc, runGrantsWrite };
