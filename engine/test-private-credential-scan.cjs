/**
 * Tests for the private-credential safeguard (engine/lib/private-credential-scan.cjs) and a live check that the
 * repository's own browser-shipped code (src/, public/) is clean.
 *
 * Synthetic secrets are assembled from fragments so no real-looking credential is ever stored in this file.
 *
 * Usage: node engine/test-private-credential-scan.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanText, scanSource, scanBundle } = require('./lib/private-credential-scan.cjs');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`);
  }
}
const SRC = { source: true, bundle: false };
const BUNDLE = { source: false, bundle: true };
const rules = (text, opts = SRC) => scanText('x.js', text, opts).map((f) => f.rule);

const fakeAnthropic = 'sk-' + 'ant-' + 'api03-' + 'A'.repeat(40);
const fakeOpenAI = 'sk-' + 'proj-' + 'B'.repeat(40);
const fakePem = '-----BEGIN ' + 'PRIVATE KEY-----';
const fakeFirebaseKey = 'AIza' + 'SyD-0000000000000000000000000000000';

test('flags a private provider key in a REACT_APP variable', () => {
  assert.ok(rules('const k = process.env.REACT_APP_ANTHROPIC_API_KEY;').includes('private-provider-REACT_APP-variable'));
  assert.ok(rules('process.env.REACT_APP_OPENAI_API_KEY').includes('private-provider-REACT_APP-variable'));
  assert.ok(rules('process.env.REACT_APP_NEWS_API_KEY').includes('private-provider-REACT_APP-variable'));
  assert.ok(rules('process.env.REACT_APP_SOMETHING_SECRET').includes('private-provider-REACT_APP-variable'));
  assert.ok(rules('process.env.REACT_APP_SERVICE_ACCOUNT_JSON').includes('private-provider-REACT_APP-variable'));
});

test("does NOT flag Firebase's intentionally public web API key or non-secret settings", () => {
  assert.deepStrictEqual(rules('apiKey: process.env.REACT_APP_FIREBASE_API_KEY,'), []);
  assert.deepStrictEqual(rules('authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,'), []);
  assert.deepStrictEqual(rules('const v = process.env.REACT_APP_VERSION; process.env.REACT_APP_FIRESTORE_DEBUG'), []);
  assert.deepStrictEqual(rules(`const a = "${fakeFirebaseKey}";`), []);
  assert.deepStrictEqual(rules(`const a = "${fakeFirebaseKey}";`, BUNDLE), []);
});

test('flags the browser-direct Anthropic header and literal secrets', () => {
  assert.ok(rules("'anthropic-dangerous-direct-browser-calls': 'true'").includes('anthropic-browser-direct-header'));
  assert.ok(rules(`const k = "${fakeAnthropic}";`).includes('anthropic-api-key-literal'));
  assert.ok(rules(`const k = "${fakeOpenAI}";`).includes('openai-api-key-literal'));
  assert.ok(rules(fakePem).includes('private-key-block'));
  assert.ok(rules('"type": "service_account",').includes('service-account-json'));
});

test('bundle scan flags provider endpoints and headers that must never ship', () => {
  assert.ok(rules('fetch("https://api.anthropic.com/v1/messages")', BUNDLE).includes('anthropic-endpoint-in-bundle'));
  assert.ok(rules('headers:{"anthropic-version":"2023-06-01"}', BUNDLE).includes('anthropic-version-header-in-bundle'));
  assert.ok(rules(`const k = "${fakeAnthropic}";`, BUNDLE).includes('anthropic-api-key-literal'));
});

test('findings never contain the matched text', () => {
  const f = scanText('x.js', `const k = "${fakeAnthropic}";`, SRC);
  assert.ok(f.length >= 1);
  assert.ok(!JSON.stringify(f).includes('api03'));
});

test('scanBundle / scanSource work on a temporary tree and report the files scanned', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-scan-'));
  try {
    fs.mkdirSync(path.join(dir, 'static'));
    fs.writeFileSync(path.join(dir, 'static', 'main.js'), 'fetch("https://api.anthropic.com/v1/messages")');
    fs.writeFileSync(path.join(dir, 'static', 'ok.js'), 'console.log(1)');
    const r = scanBundle(dir);
    assert.strictEqual(r.filesScanned, 2);
    assert.strictEqual(r.findings.length, 1);
    assert.strictEqual(scanSource([dir]).findings.length, 0); // the endpoint rule is bundle-only
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the repository's own src/ and public/ contain no private provider credential", () => {
  const root = path.resolve(__dirname, '..');
  const r = scanSource([path.join(root, 'src'), path.join(root, 'public')]);
  assert.ok(r.filesScanned > 50, `scanned ${r.filesScanned} files`);
  assert.deepStrictEqual(r.findings.map((f) => `${path.relative(root, f.file)}:${f.line} ${f.rule}`), []);
});

test('the app no longer contains a browser-to-Anthropic call', () => {
  const app = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'App.js'), 'utf8');
  assert.ok(!/api\.anthropic\.com/i.test(app), 'App.js must not call Anthropic');
  assert.ok(!/callAiSummary/.test(app), 'callAiSummary must stay removed');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
