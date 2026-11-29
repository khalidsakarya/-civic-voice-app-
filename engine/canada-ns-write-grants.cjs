/**
 * CA-NS (Nova Scotia) — CV-DATA-NS-003 "Agriculture Funding" write ONLY.
 *
 * Writes the Department of Agriculture "Agriculture Funding Programs Details" dataset (data.novascotia.ca, fiscal year
 * 2025-2026) to subnational_grants/CA-NS, merge-only. Named recipients exactly as officially published (including
 * individuals); no addresses, contact details or other personal information are stored. Displayed as
 * "Agriculture Funding": Department of Agriculture funding only, NOT comprehensive provincial grants.
 *
 * Approved 2026-11-29. Guarded the same way as engine/canada-unemployment-batch-write.cjs (see
 * engine/lib/subnational-grants-write.cjs). Does NOT touch any other jurisdiction or dataset.
 *
 * Usage:
 *   node engine/canada-ns-write-grants.cjs --dry-run   # fetch, validate, read the target document; writes nothing
 *   node engine/canada-ns-write-grants.cjs             # the guarded write (only after approval)
 */

'use strict';

const { runGrantsWrite } = require('./lib/subnational-grants-write.cjs');
const caNs = require('./lib/subnational-transparency-ca-ns.cjs');

const TARGET = {
  scriptName: 'canada-ns-write-grants',
  jurisdictionId: 'CA-NS',
  datasetId: 'CV-DATA-NS-003',
  label: 'Agriculture Funding',
  level: 'named_recipients',
  reportPrefix: 'canada-ns-write-grants',
  build: () => caNs.buildGrants(),
};

if (require.main === module) {
  runGrantsWrite(TARGET, process.argv.slice(2)).catch((err) => {
    console.error(`[${TARGET.scriptName}] stopped: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { TARGET };
