/**
 * CI safeguard: no private AI / provider credential (or browser-direct provider call) may ship in the public app.
 *
 *   node engine/check-no-private-credentials.cjs                  # scans src/ and public/
 *   node engine/check-no-private-credentials.cjs --bundle build   # additionally scans the production build output
 *
 * Output is file:line and rule name only; matched text is never printed. Exit code 1 on any finding.
 * Firebase's public web API key is intentionally allowed (see engine/lib/private-credential-scan.cjs).
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { scanSource, scanBundle } = require('./lib/private-credential-scan.cjs');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const bundleIdx = args.indexOf('--bundle');
const bundleDir = bundleIdx >= 0 ? path.resolve(root, args[bundleIdx + 1] || '') : null;

const results = [];
results.push(['source (src/, public/)', scanSource([path.join(root, 'src'), path.join(root, 'public')])]);

if (bundleDir) {
  if (!fs.existsSync(bundleDir)) {
    console.error(`Bundle directory not found: ${path.relative(root, bundleDir)}. Run the production build first.`);
    process.exit(1);
  }
  const b = scanBundle(bundleDir);
  if (b.filesScanned === 0) {
    console.error('The bundle directory contains no scannable files; refusing to report a pass.');
    process.exit(1);
  }
  results.push([`bundle (${path.relative(root, bundleDir)}/)`, b]);
}

let failed = false;
for (const [label, { findings, filesScanned }] of results) {
  console.log(`${label}: ${filesScanned} files scanned, ${findings.length} finding(s)`);
  for (const f of findings) {
    failed = true;
    console.log(`  ${path.relative(root, f.file).split(path.sep).join('/')}:${f.line}  ${f.rule}`);
  }
}
if (failed) {
  console.error('\nPrivate credential safeguard FAILED. Private AI/provider keys must live only in server-side or CI secrets, never in REACT_APP_* variables or browser code.');
  process.exit(1);
}
console.log('Private credential safeguard passed.');
