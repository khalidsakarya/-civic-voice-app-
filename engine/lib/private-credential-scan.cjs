/**
 * Detects private AI / provider credentials (and code paths that would expose them) in browser-shipped code.
 *
 * Create React App inlines every REACT_APP_* variable into the public JavaScript bundle, so a private key placed in one
 * is published to every visitor. This scanner is the CI safeguard against that. It reports file, line and rule name only
 * and NEVER prints the matched text (a match may be a real secret).
 *
 * Deliberately NOT flagged: Firebase's web API key (REACT_APP_FIREBASE_API_KEY, values beginning "AIza"). It is an
 * identifier that is public by design; access is controlled by Firestore security rules and API restrictions.
 *
 * Two scans:
 *   scanSource(dirs)  - src/ and public/ : private REACT_APP_* names, the browser-direct Anthropic header, literal secrets
 *   scanBundle(dir)   - build/           : literal secrets, direct provider endpoints and headers in the shipped bundle
 */
'use strict';

const fs = require('fs');
const path = require('path');

/** REACT_APP_* names that are public by design (the allowlist is the ONLY way a *_KEY / *_SECRET / *_TOKEN name passes). */
const PUBLIC_ENV_ALLOWLIST = new Set([
  'REACT_APP_FIREBASE_API_KEY', // Firebase web API key: public identifier, protected by Firestore rules
  'REACT_APP_FEC_API_KEY', // free US-government (api.data.gov) key used only by a dormant US module; rate-limit key, not a secret
]);

const PRIVATE_PROVIDER_WORDS = /ANTHROPIC|OPENAI|CLAUDE|GEMINI|MISTRAL|COHERE|NEWS_API|GNEWS|SERVICE_ACCOUNT|PRIVATE|SECRET|PASSWORD|CREDENTIAL|WEBHOOK/;

/** Rules applied to source files. `name` is what is reported. */
const SOURCE_RULES = [
  {
    name: 'private-provider-REACT_APP-variable',
    // Any REACT_APP_ name that mentions a provider/secret word, or ends in _KEY/_SECRET/_TOKEN, unless allowlisted.
    test: (line) => {
      const names = line.match(/REACT_APP_[A-Z0-9_]+/g) || [];
      return names.some((n) => !PUBLIC_ENV_ALLOWLIST.has(n) && (PRIVATE_PROVIDER_WORDS.test(n) || /_(KEY|SECRET|TOKEN)$/.test(n)));
    },
  },
  { name: 'anthropic-browser-direct-header', test: (line) => /anthropic-dangerous-direct-browser/i.test(line) },
];

/** Literal credentials. Applied to both source and bundle. Patterns are assembled so this file does not match itself. */
const LITERAL_RULES = [
  { name: 'anthropic-api-key-literal', re: new RegExp('sk-' + 'ant-[A-Za-z0-9_-]{20,}') },
  { name: 'openai-api-key-literal', re: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/ },
  { name: 'private-key-block', re: new RegExp('-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE ' + 'KEY-----') },
  { name: 'service-account-json', re: /["']type["']\s*:\s*["']service_account["']/ },
  { name: 'github-token-literal', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'aws-access-key-literal', re: /\bAKIA[0-9A-Z]{16}\b/ },
];

/** Rules applied to the built bundle only (these strings never belong in browser-shipped code). */
const BUNDLE_RULES = [
  { name: 'anthropic-endpoint-in-bundle', re: /api\.anthropic\.com/ },
  { name: 'anthropic-browser-direct-header', re: /anthropic-dangerous-direct-browser/i },
  { name: 'anthropic-version-header-in-bundle', re: /["']anthropic-version["']/ },
  { name: 'openai-endpoint-in-bundle', re: /api\.openai\.com/ },
];

const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.html', '.htm', '.env', '.map', '.txt', '.md', '.css']);
const SKIP_DIRS = new Set(['node_modules', '.git', '__snapshots__']);

function* walk(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (TEXT_EXT.has(path.extname(e.name).toLowerCase()) || e.name.startsWith('.env')) yield full;
  }
}

/** @returns {{file:string,line:number,rule:string}[]} never includes matched text */
function scanText(file, text, { source, bundle }) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const add = (rule) => findings.push({ file, line: i + 1, rule });
    if (source) SOURCE_RULES.forEach((r) => { if (r.test(line)) add(r.name); });
    LITERAL_RULES.forEach((r) => { if (r.re.test(line)) add(r.name); });
    if (bundle) BUNDLE_RULES.forEach((r) => { if (r.re.test(line)) add(r.name); });
  });
  return findings;
}

function scanTree(dirs, opts) {
  const findings = [];
  let filesScanned = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      filesScanned += 1;
      findings.push(...scanText(file, fs.readFileSync(file, 'utf8'), opts));
    }
  }
  return { findings, filesScanned };
}

const scanSource = (dirs) => scanTree(dirs, { source: true, bundle: false });
const scanBundle = (dir) => scanTree([dir], { source: false, bundle: true });

module.exports = { scanText, scanSource, scanBundle, PUBLIC_ENV_ALLOWLIST, SOURCE_RULES, LITERAL_RULES, BUNDLE_RULES };
