/**
 * One-off privacy cleanup (approved 2026-12-01): remove the unnecessary raw/debug fields that the first AB, BC and NB
 * grants writes left in subnational_grants/CA-AB, /CA-BC and /CA-NB:
 *
 *   raw_first_rows   sample rows copied straight from the source file (can contain individuals' names)
 *   all_headers      the source file's column names
 *   warnings         the builder's diagnostic messages
 *
 * Nothing the app displays or attributes is touched: records, recipients, amounts, source URLs, data source, licence
 * and attribution text, reporting period, fiscal year, labels, counts, verification metadata and the other fields are
 * all left exactly as they are.
 *
 * Method: Firestore FIELD DELETION (FieldValue.delete()) in one update() per document, with a lastUpdateTime
 * precondition (the update fails if the document changed since it was read). It is not a replacement and not a merge
 * of new data. Before the update the script fingerprints every OTHER field; after the update it reads the document
 * back and the fingerprint must be identical and the three fields absent, otherwise the run reports a failure.
 *
 * The output and any report contain field names, element counts and sizes only; the removed contents are never
 * printed, logged or copied anywhere.
 *
 * Usage:
 *   node engine/canada-grants-raw-field-cleanup.cjs --dry-run     # shows exactly which fields would be removed; no write
 *   node engine/canada-grants-raw-field-cleanup.cjs               # the guarded cleanup (only after the dry run is reviewed)
 *   (optional) --only=CA-AB,CA-BC,CA-NB
 */

'use strict';

const crypto = require('crypto');

const { tryGetFirestore, describeCredentialSource } = require('./firebase-admin-init.cjs');
const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');

const COLLECTION = 'subnational_grants';
const TARGET_IDS = ['CA-AB', 'CA-BC', 'CA-NB'];
/** The ONLY fields this script can remove. */
const DELETE_FIELDS = ['raw_first_rows', 'all_headers', 'warnings'];
/** Fields that must exist after the cleanup exactly as before (a sanity guard: none may ever be in DELETE_FIELDS). */
const PROTECTED_FIELDS = ['records', 'records_stored', 'source_url', 'resource_url', 'data_source', 'licence', 'licence_note', 'reporting_period', 'fiscal_year', 'modal_label', 'verification_status', 'cv_data_id', 'jurisdiction_id', 'fetched_at'];

if (DELETE_FIELDS.some((f) => PROTECTED_FIELDS.includes(f))) throw new Error('a protected field is in the delete list');

const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
};
const fingerprint = (obj) => crypto.createHash('sha256').update(stable(obj)).digest('hex').slice(0, 16);
const without = (obj, keys) => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));
const sizeOf = (v) => Buffer.byteLength(stable(v), 'utf8');
const countOf = (v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v == null ? 0 : 1);

/**
 * @returns {{ dryRun: boolean, only: Set<string> }}
 */
function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--dry-run'], values: ['--only'] });
  let only = new Set(TARGET_IDS);
  if ('--only' in values) {
    const ids = values['--only'].split(',').map((s) => s.trim().toUpperCase());
    const bad = ids.filter((id) => !TARGET_IDS.includes(id));
    if (bad.length || ids.some((id) => !id)) throw new Error(`--only contains ${bad.length ? `unsupported document(s) ${bad.map((b) => `"${b}"`).join(', ')}` : 'an empty entry'}. Valid: ${TARGET_IDS.join(', ')}. Nothing was run.`);
    only = new Set(ids);
  }
  return { dryRun: flags.has('--dry-run'), only };
}

/** Per-document plan from a snapshot's data: which fields exist, how big they are, what is kept. Contents are never included. */
function planFor(data) {
  const present = DELETE_FIELDS.filter((f) => f in data);
  const kept = Object.keys(data).filter((k) => !DELETE_FIELDS.includes(k));
  return {
    fields_to_remove: present.map((f) => ({ field: f, kind: Array.isArray(data[f]) ? 'array' : typeof data[f], elements: countOf(data[f]), bytes: sizeOf(data[f]) })),
    fields_kept: kept.length,
    protected_present: PROTECTED_FIELDS.filter((f) => f in data),
    protected_missing: PROTECTED_FIELDS.filter((f) => !(f in data)),
    records: Array.isArray(data.records) ? data.records.length : null,
    records_fingerprint: fingerprint(data.records),
    other_fields_fingerprint: fingerprint(without(data, DELETE_FIELDS)),
  };
}

async function runCleanup({ dryRun = false, only = new Set(TARGET_IDS), getDb = tryGetFirestore, verifyProject = verifyFirestoreProject, deleteField = () => require('firebase-admin').firestore.FieldValue.delete(), now = new Date() } = {}) {
  const tag = '[canada-grants-raw-field-cleanup]';
  console.log(`${tag} ============================================`);
  console.log(dryRun ? `${tag} DRY RUN: no Firestore writes` : `${tag} THIS RUN WILL DELETE THE LISTED FIELDS (${DELETE_FIELDS.join(', ')}) FROM ${[...only].join(', ')}`);
  console.log(`${tag} started ${now.toISOString()}; contents are never printed`);
  console.log(`${tag} ============================================`);
  const db = getDb();
  if (!db) throw new Error(`Firebase credentials not found (${describeCredentialSource()})`);
  console.log(`${tag} Firebase connected (${describeCredentialSource()})`);
  console.log(`${tag} Firebase project verified: ${await verifyProject()}`);

  const results = [];
  for (const id of TARGET_IDS.filter((x) => only.has(x))) {
    const r = { id, path: `${COLLECTION}/${id}`, status: null, error: null, plan: null, removed: [], verified: null };
    try {
      const ref = db.collection(COLLECTION).doc(id);
      // eslint-disable-next-line no-await-in-loop
      const snap = await ref.get();
      if (!snap.exists) throw new Error('the document does not exist');
      const data = snap.data() || {};
      if (data.jurisdiction_id !== id) throw new Error(`the document declares jurisdiction "${data.jurisdiction_id}", expected "${id}"`);
      r.plan = planFor(data);
      if (r.plan.protected_missing.length) r.plan.note = `protected fields not present (not deleted, informational): ${r.plan.protected_missing.join(', ')}`;
      if (!r.plan.fields_to_remove.length) {
        r.status = 'NOTHING_TO_REMOVE';
      } else if (dryRun) {
        r.status = 'DRY_RUN';
      } else {
        const update = Object.fromEntries(r.plan.fields_to_remove.map((f) => [f.field, deleteField()]));
        // eslint-disable-next-line no-await-in-loop
        await ref.update(update, { lastUpdateTime: snap.updateTime }); // fails if the document changed since it was read
        // eslint-disable-next-line no-await-in-loop
        const after = (await ref.get()).data() || {};
        const absent = DELETE_FIELDS.every((f) => !(f in after));
        const sameOthers = fingerprint(after) === r.plan.other_fields_fingerprint;
        const sameRecords = fingerprint(after.records) === r.plan.records_fingerprint;
        r.verified = { removed_fields_absent: absent, other_fields_identical: sameOthers, records_identical: sameRecords, fields_after: Object.keys(after).length };
        r.removed = r.plan.fields_to_remove.map((f) => f.field);
        if (!(absent && sameOthers && sameRecords)) throw new Error('read-back does not match the plan (see the verification flags)');
        r.status = 'CLEANED';
      }
    } catch (err) {
      r.status = 'FAILED';
      r.error = err.message || String(err);
    }
    results.push(r);
    console.log(`${tag} ${id}: ${r.status}${r.error ? ` (${r.error})` : ''}${r.plan ? `; remove ${r.plan.fields_to_remove.map((f) => `${f.field}[${f.kind}, ${f.elements} element(s), ${f.bytes} bytes]`).join(', ') || 'nothing'}; keep ${r.plan.fields_kept} fields incl. ${r.plan.records} records` : ''}`);
  }
  if (typeof db.terminate === 'function') await db.terminate();
  const report = { run_type: dryRun ? 'DRY_RUN' : 'CLEANUP', started_at: now.toISOString(), delete_fields: DELETE_FIELDS, results };
  if (results.some((r) => r.status === 'FAILED')) process.exitCode = 1;
  return report;
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[canada-grants-raw-field-cleanup] ${err.message}`);
    process.exit(1);
  }
  runCleanup(args).then((report) => {
    console.log(`\n${JSON.stringify(report, null, 2)}`);
  }).catch((err) => {
    console.error('[canada-grants-raw-field-cleanup] fatal:', err.message || err);
    process.exit(1);
  });
}

module.exports = { COLLECTION, TARGET_IDS, DELETE_FIELDS, PROTECTED_FIELDS, parseArgs, planFor, runCleanup, fingerprint };
