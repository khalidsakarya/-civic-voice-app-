/**
 * Scheduled refresh of the two Canadian grants / transfers datasets (run by .github/workflows/grants-update.yml):
 *   CA-NS  "Agriculture Funding"  (named recipients, Department of Agriculture only)   engine/canada-ns-write-grants.cjs
 *   CA-QC  "Government Transfer Spending by Program"  (program/category level)         engine/canada-qc-write-grants.cjs
 *
 * It reuses those scripts' builders and approved labels and the shared guarded runner
 * (engine/lib/subnational-grants-write.cjs). For each dataset it validates the freshly built document, compares it with
 * the stored one and writes only newer-fiscal-year or revised data; unchanged data is skipped and suspicious,
 * incomplete, older or mismatched data is refused (the last good snapshot stays). Verification metadata is never
 * touched; the automated refresh is recorded in a data_refresh block. Reports go to --report-dir.
 *
 * Usage:
 *   node engine/canada-grants-scheduled-update.cjs --report-dir=<dir> --dry-run            # check only, nothing written
 *   node engine/canada-grants-scheduled-update.cjs --report-dir=<dir> [--only=CA-NS,CA-QC] # write newer or revised data
 */

'use strict';

const { runGrantsScheduled } = require('./lib/subnational-grants-write.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { TARGET: NS_TARGET } = require('./canada-ns-write-grants.cjs');
const { TARGET: QC_TARGET } = require('./canada-qc-write-grants.cjs');

const TARGETS = [NS_TARGET, QC_TARGET];

/**
 * Strict: only `--dry-run`, `--report-dir=<dir>` (required) and `--only=CA-NS[,CA-QC]` are accepted.
 * @returns {{ dryRun: boolean, reportDir: string, only: Set<string>|null }}
 */
function parseArgs(argv) {
  const { flags, values } = parseStrictArgs(argv, { flags: ['--dry-run'], values: ['--report-dir', '--only'] });
  if (!('--report-dir' in values)) throw new Error('--report-dir=<directory> is required so reports are never written into engine/reports. Nothing was run.');
  let only = null;
  if ('--only' in values) {
    const ids = values['--only'].split(',').map((s) => s.trim().toUpperCase());
    const known = new Set(TARGETS.map((t) => t.jurisdictionId));
    const bad = ids.filter((id) => !known.has(id));
    if (bad.length || ids.some((id) => !id)) {
      throw new Error(`--only contains ${bad.length ? `unknown dataset(s) ${bad.map((b) => `"${b}"`).join(', ')}` : 'an empty entry'}. Valid: ${[...known].join(', ')}. Nothing was run.`);
    }
    only = new Set(ids);
  }
  return { dryRun: flags.has('--dry-run'), reportDir: values['--report-dir'], only };
}

/** @param {Set<string>|null} only @param {{ dryRun?: boolean, reportDir: string }} opts (plus the runner's injectable options) */
function run(only, opts) {
  const targets = only ? TARGETS.filter((t) => only.has(t.jurisdictionId)) : TARGETS;
  return runGrantsScheduled(targets, opts);
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[canada-grants-scheduled-update] ${err.message}`);
    process.exit(1);
  }
  run(args.only, { dryRun: args.dryRun, reportDir: args.reportDir }).catch((err) => {
    console.error('[canada-grants-scheduled-update] fatal:', err);
    process.exit(1);
  });
}

module.exports = { TARGETS, parseArgs, run };
