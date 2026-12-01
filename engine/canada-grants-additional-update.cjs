/**
 * Scheduled refresh of the Alberta, British Columbia and New Brunswick grants / payments datasets (run by
 * .github/workflows/grants-additional-update.yml):
 *   CA-AB  "Grants"           Alberta grant payments disclosure (aggregated by recipient + program)
 *   CA-BC  "Public Payments"  BC Public Accounts, payees receiving $25,000 or more
 *   CA-NB  "Public Payments"  NB combined supplier and grant payments
 *
 * Same mechanism and safeguards as engine/canada-grants-scheduled-update.cjs (NS and QC, unchanged): it validates the
 * freshly built document (including strict official-source identification and fiscal-year checks), compares it with
 * the stored one and writes only newer-fiscal-year or revised data; unchanged data is skipped and suspicious,
 * incomplete, older or mismatched data is refused (the last good snapshot stays). Downloads are retried up to 3 times
 * for transient failures. Verification metadata is never touched; the refresh is recorded in a data_refresh block.
 * Reports go to --report-dir and contain counts and labels only.
 *
 * Usage:
 *   node engine/canada-grants-additional-update.cjs --report-dir=<dir> --dry-run            # check only, nothing written
 *   node engine/canada-grants-additional-update.cjs --report-dir=<dir> [--only=CA-AB,CA-BC] # write newer or revised data
 */

'use strict';

const { runGrantsScheduled } = require('./lib/subnational-grants-write.cjs');
const { parseStrictArgs } = require('./lib/subnational-write-safeguards.cjs');
const { TARGETS } = require('./lib/grants-additional-targets.cjs');

/**
 * Strict: only `--dry-run`, `--report-dir=<dir>` (required) and `--only=CA-AB[,CA-BC,CA-NB]` are accepted.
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
  return runGrantsScheduled(targets, { logTag: '[canada-grants-additional-update]', ...opts });
}

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[canada-grants-additional-update] ${err.message}`);
    process.exit(1);
  }
  run(args.only, { dryRun: args.dryRun, reportDir: args.reportDir }).catch((err) => {
    console.error('[canada-grants-additional-update] fatal:', err);
    process.exit(1);
  });
}

module.exports = { TARGETS, parseArgs, run };
