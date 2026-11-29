/**
 * CA-QC (Québec) — CV-DATA-QC-003 "Government Transfer Spending by Program" write ONLY.
 *
 * Writes the Québec Public Accounts, Volume 2 transfer expenses for the latest fiscal year (2025-2026, actual results,
 * by ministry portfolio x program; Données Québec, Ministère des Finances, CC-BY 4.0) to subnational_grants/CA-QC,
 * merge-only. PROGRAM / CATEGORY level: the source names no individual recipient, and the document says so. Official
 * French program names are preserved. Tile label "Transfer Spending"; modal heading "Government Transfer Spending by
 * Program".
 *
 * Approved 2026-11-29. Guarded the same way as engine/canada-unemployment-batch-write.cjs (see
 * engine/lib/subnational-grants-write.cjs). Does NOT touch any other jurisdiction or dataset.
 *
 * Usage:
 *   node engine/canada-qc-write-grants.cjs --dry-run   # fetch, validate, read the target document; writes nothing
 *   node engine/canada-qc-write-grants.cjs             # the guarded write (only after approval)
 */

'use strict';

const { runGrantsWrite } = require('./lib/subnational-grants-write.cjs');
const caQc = require('./lib/subnational-transparency-ca-qc.cjs');

const TARGET = {
  scriptName: 'canada-qc-write-grants',
  jurisdictionId: 'CA-QC',
  datasetId: 'CV-DATA-QC-003',
  label: 'Government Transfer Spending by Program',
  level: 'program_category',
  reportPrefix: 'canada-qc-write-grants',
  build: () => caQc.buildGrants(),
};

if (require.main === module) {
  runGrantsWrite(TARGET, process.argv.slice(2)).catch((err) => {
    console.error(`[${TARGET.scriptName}] stopped: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { TARGET };
