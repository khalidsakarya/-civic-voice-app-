/**
 * CA-NS "Agriculture Funding" and CA-QC "Government Transfer Spending by Program" — grants dry-run.
 *
 * Fetches and transforms the two approved Canadian v1 datasets and validates them. It performs NO Firestore writes (it
 * only READS the target document to report what already exists). Writes a single report file
 * engine/reports/canada-ns-qc-grants-dry-run-latest.json.
 *
 * Targets (merge-only when the write script is approved): subnational_grants/CA-NS and subnational_grants/CA-QC.
 *
 * Usage:
 *   node engine/canada-ns-qc-grants-dry-run.cjs                  # both
 *   node engine/canada-ns-qc-grants-dry-run.cjs --only=CA-QC     # one
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { tryGetFirestore } = require('./firebase-admin-init.cjs');
const { hasGrantsPayload } = require('./lib/subnational-transparency-shared.cjs');

const REPORTS_DIR = path.join(__dirname, 'reports');
const RUN_AT = new Date().toISOString();

const TARGETS = {
  'CA-NS': { lib: './lib/subnational-transparency-ca-ns.cjs', datasetId: 'CV-DATA-NS-003', level: 'named_recipients', label: 'Agriculture Funding', recipientColumn: 'Recipient' },
  'CA-QC': { lib: './lib/subnational-transparency-ca-qc.cjs', datasetId: 'CV-DATA-QC-003', level: 'program_category', label: 'Government Transfer Spending by Program', recipientColumn: 'Program', tile: 'Transfer Spending' },
};

const args = process.argv.slice(2);
const bad = args.filter((a) => !/^--only=/.test(a));
if (bad.length) { console.error(`unknown argument(s): ${bad.join(' ')}`); process.exit(2); }
const onlyArg = args.find((a) => a.startsWith('--only='));
const ids = onlyArg ? onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean) : Object.keys(TARGETS);
for (const id of ids) if (!TARGETS[id]) { console.error(`unsupported jurisdiction: ${id}`); process.exit(2); }

function check(list, ok, name, detail) { list.push({ check: name, result: ok ? 'pass' : 'FAIL', detail: detail || '' }); return ok; }

async function runOne(db, id) {
  const t = TARGETS[id];
  const out = { jurisdiction_id: id, dataset_id: t.datasetId, firestore_path: `subnational_grants/${id}`, write_mode: 'merge', status: null, error: null, checks: [], warnings: [] };
  try {
    const doc = await require(t.lib).buildGrants();
    const recs = doc.records || [];
    const c = out.checks;
    check(c, hasGrantsPayload(doc), 'has records', `${recs.length} records`);
    check(c, doc.jurisdiction_id === id, 'document declares its own jurisdiction', doc.jurisdiction_id);
    check(c, doc.modal_label === t.label && doc.ui_modal_title === t.label, 'approved label', `${doc.modal_label}`);
    check(c, (doc.ui_tile_label || null) === (t.tile || null), 'tile label', `${doc.ui_tile_label || '(modal title)'}`);
    check(c, doc.ui_data_level === t.level, 'data level flag', doc.ui_data_level);
    check(c, doc.ui_recipient_column === t.recipientColumn, 'recipient column label', doc.ui_recipient_column);
    check(c, /^\d{4}-\d{4}$/.test(String(doc.fiscal_year)), 'fiscal year', doc.fiscal_year);
    check(c, !!doc.reporting_period && !!doc.data_source && !!doc.source_url && !!doc.licence_note, 'period, source, URL and licence note present');
    check(c, recs.every((r) => r.recipientName && Number.isFinite(r.rawAmount) && r.rawAmount > 0 && r.fmtAmount), 'every record has a name and a positive amount');
    check(c, recs.every((r, i) => i === 0 || recs[i - 1].rawAmount >= r.rawAmount), 'sorted by amount, descending');
    check(c, new Set(recs.map((r) => `${r.recipientName}|${r.dept}|${r.purpose}`)).size === recs.length, 'no duplicate entries');
    check(c, recs.length <= 100, 'at most 100 records stored');
    check(c, Number.isFinite(doc.total_in_source) && doc.total_in_source >= recs.length, 'total_in_source >= stored', `${doc.total_in_source}`);
    if (t.level === 'program_category') {
      check(c, recs.every((r) => r.typeLabel === 'Program'), 'every record is labelled Program (no recipient wording)');
      check(c, Math.abs(doc.total_raw_actual_transfers - doc.total_raw_budget_transfers) < doc.total_raw_budget_transfers * 0.05, 'actual vs budget totals within 5%', `${doc.fmt_total_actual_transfers} vs ${doc.fmt_total_budget_transfers}`);
    }
    out.status = out.checks.every((x) => x.result === 'pass') ? 'DRY_RUN_OK' : 'CHECKS_FAILED';
    out.fiscal_year = doc.fiscal_year;
    out.reporting_period = doc.reporting_period;
    out.source_url = doc.source_url;
    out.resource_url = doc.resource_url;
    out.licence = doc.licence;
    out.ui_data_level = doc.ui_data_level;
    out.modal_label = doc.modal_label;
    out.total_in_source = doc.total_in_source;
    out.records_stored = recs.length;
    out.fmt_total_top100 = doc.fmt_total_top100;
    out.fmt_total_fiscal_year = doc.fmt_total_fiscal_year || doc.fmt_total_actual_transfers;
    out.fields_to_write = Object.keys(doc).filter((k) => !['raw_first_rows', 'all_headers'].includes(k));
    out.top_10 = recs.slice(0, 10);
    out.warnings = doc.warnings || [];
    if (db) {
      const snap = await db.collection('subnational_grants').doc(id).get();
      out.existing_document = { existed: snap.exists, existingKeys: snap.exists ? Object.keys(snap.data() || {}) : [] };
    }
  } catch (err) {
    out.status = 'ERROR';
    out.error = String(err && err.message ? err.message : err);
  }
  return out;
}

(async () => {
  let fs0 = null;
  try { fs0 = tryGetFirestore(); } catch (_) { fs0 = null; }
  const db = fs0 ? (fs0.db || fs0) : null;
  console.log(`[canada-ns-qc-grants-dry-run] DRY RUN, no Firestore writes. ${RUN_AT}. Targets: ${ids.join(', ')}${db ? '' : ' (Firestore read unavailable)'}`);
  const results = [];
  for (const id of ids) results.push(await runOne(db, id));
  for (const r of results) {
    console.log(`\n${r.status === 'DRY_RUN_OK' ? '✓' : '✗'} ${r.jurisdiction_id} ${r.dataset_id}: ${r.status}${r.error ? ' — ' + r.error : ''}`);
    if (r.status === 'ERROR') continue;
    console.log(`  label: ${r.modal_label} | level: ${r.ui_data_level} | period: ${r.reporting_period}`);
    console.log(`  records: ${r.records_stored} of ${r.total_in_source} | top-100 total ${r.fmt_total_top100} | fiscal-year total ${r.fmt_total_fiscal_year}`);
    console.log(`  existing document: ${r.existing_document ? (r.existing_document.existed ? 'EXISTS' : 'none') : 'not read'}`);
    for (const c of r.checks) console.log(`  ${c.result === 'pass' ? 'pass' : 'FAIL'}  ${c.check}${c.detail ? ' (' + c.detail + ')' : ''}`);
    for (const w of r.warnings) console.log(`  warning: ${w}`);
  }
  if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(REPORTS_DIR, 'canada-ns-qc-grants-dry-run-latest.json'), JSON.stringify({ run_type: 'DRY_RUN', run_at: RUN_AT, results }, null, 2), 'utf8');
  console.log('\n[canada-ns-qc-grants-dry-run] done. No Firestore writes performed.');
  process.exit(results.every((r) => r.status === 'DRY_RUN_OK') ? 0 : 1);
})().catch((e) => { console.error('fatal:', e); process.exit(1); });
