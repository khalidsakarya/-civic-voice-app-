/**
 * Tests for the House of Commons Question Period pipeline (engine/lib/canada-hansard.cjs and
 * engine/canada-hansard-update.cjs). Hermetic. Fixtures are real House of Commons files with every paragraph of debate
 * text replaced (engine/fixtures/hansard/): an excerpt of the Debates of sitting 182 (December 9, 2026: four Members'
 * statements and seven Question Period topics, with the chair, an interjection and Routine Proceedings left in), the
 * front of sitting 150 (no Question Period), and the 45th Parliament Members list entries of the speakers plus two
 * former Members. Firestore is an in-memory fake.
 *
 * Usage: node engine/test-hansard-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./lib/canada-hansard.cjs');
const U = require('./canada-hansard-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-hansard-'));
const NOW = new Date('2026-12-11T15:00:00.000Z');
const KEY = `${H.COLLECTION}/${H.DOC_ID}`;
const FIX = path.join(__dirname, 'fixtures', 'hansard');
const read = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const HAN182 = read('HAN182-excerpt-E.XML');
const HAN150 = read('HAN150-excerpt-E.XML');
const MEMBERS = read('members-45-excerpt.xml');
const members = () => H.parseMembers(MEMBERS, { minMembers: 1 });
const sitting182 = () => H.parseSitting(HAN182, { parliament: 45, session: 1, sitting: 182 });
// The XML export and sitting links exactly as they appear on the "latest Debates" page.
const latestPage = (n) => `<a class="btn btn-export-xml hidden-xs" href="/Content/House/451/Debates/${n}/HAN${n}-E.XML" aria-label="Export the xml version">XML</a>
  <a href="/documentviewer/en/45-1/house/sitting-${n}/hansard" aria-controls="" role="tab" aria-selected="true">Hansard</a>`;
const PID = { carney: '28286', poilievre: '25524', blanchet: '104669', davies: '59325', long: '88368' };

/** Sitting n built from the sitting-182 excerpt: its number, date (one day earlier per sitting) and ids changed. */
function sittingXml(n, { dropTopics = 0 } = {}) {
  const day = new Date(Date.UTC(2026, 11, 9) - (182 - n) * 86400000);
  let x = HAN182
    .replace(/<ExtractedItem Name="Number">No\. 182<\/ExtractedItem>/, `<ExtractedItem Name="Number">No. ${n}</ExtractedItem>`)
    .replace(/<ExtractedItem Name="MetaDateNumYear">\d+</, `<ExtractedItem Name="MetaDateNumYear">${day.getUTCFullYear()}<`)
    .replace(/<ExtractedItem Name="MetaDateNumMonth">\d+</, `<ExtractedItem Name="MetaDateNumMonth">${String(day.getUTCMonth() + 1).padStart(2, '0')}<`)
    .replace(/<ExtractedItem Name="MetaDateNumDay">\d+</, `<ExtractedItem Name="MetaDateNumDay">${String(day.getUTCDate()).padStart(2, '0')}<`)
    .replace(/<Intervention\b([^>]*)\bid="(\d+)"/g, (m, a, id) => `<Intervention${a}id="${n}${id}"`);
  for (let i = 0; i < dropTopics; i += 1) x = x.replace(/<SubjectOfBusiness id="[^"]*">(?:(?!<SubjectOfBusiness )[\s\S])*?Type="Question"(?:(?!<SubjectOfBusiness )[\s\S])*?<\/SubjectOfBusiness>/, '');
  return x;
}

function fakeSite({ latest = 182, overrides = {}, failing = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const body = (() => {
      if (failing.some((f) => url.includes(f))) return null;
      if (overrides[url] !== undefined) return overrides[url];
      if (url === H.URLS.latest) return latestPage(latest);
      if (url === H.URLS.members(45)) return MEMBERS;
      const m = url.match(/\/Content\/House\/451\/Debates\/(\d{3})\/HAN\d{3}-E\.XML$/);
      if (m && Number(m[1]) <= latest) return sittingXml(Number(m[1]));
      return undefined;
    })();
    if (body === null) return { ok: false, status: 503, url };
    if (body === undefined) return { ok: false, status: 404, url };
    return { ok: true, status: 200, url, text: async () => body };
  };
  return { fetchImpl, calls };
}

function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: (r) => r.get(), create: (r, data) => pending.push(['create', r.key, data]), set: (r, data) => pending.push(['set', r.key, data]) });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key]);
      }
    },
  };
}
const POLICY = { timeoutMs: 1000, attempts: 2, retryDelayMs: 1, pauseMs: 0 };
const run = (db, opts = {}) => {
  const site = opts.site || fakeSite(opts.siteOptions);
  return U.runUpdate({
    reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
    fetchSources: (args) => H.fetchSources({ ...args, fetchImpl: site.fetchImpl, policy: POLICY, minMembers: 1, window: 12, recheck: 2 }), ...opts,
  });
};

// ---- parsing the real Debates XML -----------------------------------------------------------------------------------

test('latest sitting: Parliament, session and number from the XML export link, checked against the sitting link', () => {
  assert.deepStrictEqual(H.parseLatest(latestPage(182)), { parliament: 45, session: 1, sitting: 182 });
  assert.throws(() => H.parseLatest(latestPage(182).replace('sitting-182', 'sitting-181')), /inconsistent/);
  // The real page also links to the previous sitting (seen on December 11, 2026), but never to a later one.
  assert.deepStrictEqual(H.parseLatest(`<a href="/documentviewer/en/45-1/house/sitting-181/hansard">Previous</a>${latestPage(182)}`), { parliament: 45, session: 1, sitting: 182 });
  assert.throws(() => H.parseLatest(`${latestPage(182)}<a href="/documentviewer/en/45-1/house/sitting-183/hansard">Next</a>`), /inconsistent/);
  assert.throws(() => H.parseLatest('<html>redesigned</html>'), /not found/);
});

test('Members list: official names, ridings and caucus; former Members keep their end date', () => {
  const m = members();
  assert.strictEqual(m.length, 19);
  assert.deepStrictEqual(m.find((x) => x.personId === PID.carney), { personId: PID.carney, first: 'Mark', last: 'Carney', riding: 'Nepean', province: 'Ontario', caucus: 'Liberal', from: '2025-04-28', to: null });
  assert.deepStrictEqual(m.filter((x) => x.to).map((x) => [x.personId, x.to]), [['88961', '2026-02-02'], ['105614', '2025-06-17']]);
  assert.throws(() => H.parseMembers('<html/>'), /not a House of Commons Members XML/);
  assert.throws(() => H.parseMembers(MEMBERS), /only 19 Members/);
});

test('speaker labels as printed in the Debates: name, riding or role, party; honorifics removed', () => {
  const p = (l) => { const r = H.parseSpeakerLabel(l); return [r.name, r.detail, r.party]; };
  assert.deepStrictEqual(p('Right Hon. Mark Carney (Prime Minister, Lib.)'), ['Mark Carney', 'Prime Minister', 'Lib.']);
  assert.deepStrictEqual(p('Mr. Don Davies (Vancouver Kingsway, NDP)'), ['Don Davies', 'Vancouver Kingsway', 'NDP']);
  assert.deepStrictEqual(p('Hon. Wayne Long (Secretary of State (Canada Revenue Agency and Financial Institutions), Lib.)'), ['Wayne Long', 'Secretary of State (Canada Revenue Agency and Financial Institutions)', 'Lib.']);
  assert.deepStrictEqual(p('Hon. Pierre Poilievre (Leader of the Opposition, CPC'), ['Pierre Poilievre', 'Leader of the Opposition', 'CPC']); // as printed in sitting 166
  assert.deepStrictEqual(p('Hon. Kody Blois'), ['Kody Blois', null, null]);
  assert.deepStrictEqual(p('The Assistant Deputy Speaker (John Nater)'), ['The Assistant Deputy Speaker', 'John Nater', null]);
});

test('sitting 182: date, sections, topics, types in source order; chair, interjections and other business left out', () => {
  const st = sitting182();
  assert.strictEqual(st.date, '2026-12-09');
  assert.strictEqual(st.has_qp, true);
  assert.strictEqual(st.has_sm, true);
  assert.deepStrictEqual(st.blocks.map((b) => `${b.section}:${b.topic}`), [
    'sm:UFCW Local 232', 'sm:Holiday Greetings', 'sm:Christmas Gifts', 'sm:Christmas Greetings',
    'qp:The Economy', 'qp:Justice', 'qp:Small Business', 'qp:Justice', 'qp:Finance', 'qp:Foreign Affairs', 'qp:Committees of the House',
  ]);
  const economy = st.blocks[4];
  assert.strictEqual(economy.time, '14:25');
  assert.deepStrictEqual(economy.interventions.slice(0, 4).map((iv) => [iv.id, iv.type, iv.speaker.name]), [
    ['13774255', 'Question', 'Pierre Poilievre'], ['13774259', 'Answer', 'Mark Carney'], ['13774261', 'Question', 'Pierre Poilievre'], ['13774264', 'Answer', 'Mark Carney'],
  ]);
  // The Bloc leader's interventions are typed "Debate" by the House; the type is kept as given, not guessed.
  assert.deepStrictEqual(st.blocks[6].interventions.map((iv) => iv.type), ['Debate', 'Answer', 'Debate', 'Answer', 'Debate', 'Answer']);
  const all = st.blocks.flatMap((b) => b.interventions);
  assert.ok(HAN182.includes('>The Speaker<') && HAN182.includes('Type="Interjection"') && HAN182.includes('Routine Proceedings'));
  assert.ok(all.every((iv) => !/Speaker|hon\. member/i.test(iv.speaker.label) && iv.type !== 'Interjection'));
  assert.strictEqual(all.length, 36);
});

test('translation: [Translation] marks French interventions; a change inside an intervention is "mixed"', () => {
  const st = sitting182();
  const lang = (id) => st.blocks.flatMap((b) => b.interventions).find((iv) => iv.id === id).lang;
  assert.strictEqual(lang('13774140'), 'mixed'); // Don Davies, statement in English and French
  assert.strictEqual(lang('13774147'), 'fr'); // Jacques Gourde
  assert.strictEqual(lang('13774150'), 'en'); // Iqra Khalid
  assert.strictEqual(lang('13774255'), 'fr'); // Poilievre's first question
  assert.strictEqual(lang('13774283'), 'en');
});

test('a sitting without Question Period or statements (sitting 150) is valid and empty', () => {
  const st = H.parseSitting(HAN150, { parliament: 45, session: 1, sitting: 150 });
  assert.deepStrictEqual([st.date, st.has_qp, st.has_sm, st.blocks.length], ['2026-10-19', false, false, 0]);
});

test('wrong sitting, Parliament or a file that is not Debates XML is refused', () => {
  assert.throws(() => H.parseSitting(HAN182, { parliament: 45, session: 1, sitting: 181 }), /the Debates say No\. 182/);
  assert.throws(() => H.parseSitting(HAN182, { parliament: 44, session: 1, sitting: 182 }), /not 44-1/);
  assert.throws(() => H.parseSitting('<html>Page not found</html>', { parliament: 45, session: 1, sitting: 182 }), /not a Debates/);
});

// ---- speaker matching -------------------------------------------------------------------------------------------------

test('speaker matching: every speaker of the excerpt maps to the right House PersonId', () => {
  const st = sitting182();
  const r = H.resolveSpeakers([st], members());
  assert.strictEqual(r.matched, 36);
  const who = (id) => st.blocks.flatMap((b) => b.interventions).find((iv) => iv.id === id).personId;
  assert.strictEqual(who('13774255'), PID.poilievre);
  assert.strictEqual(who('13774259'), PID.carney);
  assert.strictEqual(who('13774287'), PID.blanchet);
  assert.strictEqual(who('13774140'), PID.davies);
  assert.strictEqual(who('13774324'), PID.long);
  // The Debates' own speaker id is not the PersonId (Carney is 314774 in the Debates).
  assert.ok(st.blocks.flatMap((b) => b.interventions).some((iv) => iv.personId === PID.carney && iv.dbId === '314774'));
  for (const iv of st.blocks.flatMap((b) => b.interventions)) {
    const m = members().find((x) => x.personId === iv.personId);
    assert.strictEqual(H.nameKey(`${m.first} ${m.last}`), H.nameKey(iv.speaker.name), iv.id);
    if (iv.speaker.detail && /—|Kingsway|Thornhill|Nepean/.test(iv.speaker.detail) && !/Minister|Secretary|Leader/.test(iv.speaker.detail)) assert.strictEqual(iv.speaker.detail, m.riding, iv.id);
  }
});

test('speaker matching: unknown speakers, ambiguous names and conflicting ids stop the run', () => {
  const ms = members();
  assert.throws(() => H.resolveSpeakers([sitting182()], ms.filter((m) => m.personId !== PID.davies)), /Don Davies.*does not match exactly one Member/);
  // Two Members with the same name: the riding in the label decides; without a riding the run stops.
  const twin = { ...ms.find((m) => m.personId === PID.davies), personId: '999999', riding: 'Somewhere Else' };
  const st = sitting182();
  H.resolveSpeakers([st], [...ms, twin]);
  assert.ok(st.blocks.flatMap((b) => b.interventions).filter((iv) => iv.speaker.name === 'Don Davies').every((iv) => iv.personId === PID.davies));
  const carneyTwin = { ...ms.find((m) => m.personId === PID.carney), personId: '999998', riding: 'Elsewhere' };
  assert.throws(() => H.resolveSpeakers([sitting182()], [...ms, carneyTwin]), /Mark Carney.*does not match exactly one Member/);
  // The same Debates speaker id cannot point to two Members.
  const bad = sitting182();
  bad.blocks[0].interventions[0].dbId = '314774';
  assert.throws(() => H.resolveSpeakers([bad], ms), /speaker id 314774 matches two Members/);
});

// ---- the stored document ----------------------------------------------------------------------------------------------

test('document: metadata and links only; no debate text; historical party and riding or role kept per intervention', () => {
  const st = sitting182();
  H.resolveSpeakers([st], members());
  const doc = H.buildDocument({ parliament: 45, session: 1, sittings: [st], members: members(), retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(H.validateDocument(doc, { expectedSittings: 1 }), { errors: [], warnings: [] });
  assert.strictEqual(doc.jurisdiction, 'CA-HOC');
  assert.strictEqual(doc.coverage.interventions, 36);
  assert.deepStrictEqual(doc.sittings, [{ n: 182, date: '2026-12-09', qp: true, sm: true }]);
  const economy = doc.exchanges.find((e) => e.t === 'The Economy');
  assert.deepStrictEqual(economy.v[0], { i: '13774255', k: 'Question', p: PID.poilievre, pa: 'CPC', ro: doc.roles.indexOf('Leader of the Opposition'), l: 'fr' });
  assert.strictEqual(doc.ridings[doc.exchanges[0].v[0].ri], 'Vancouver Kingsway');
  assert.strictEqual(doc.people[PID.carney].name, 'Mark Carney');
  assert.strictEqual(H.URLS.passage(45, 1, 182, '13774255'), 'https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-182/hansard#Int-13774255');
  // Every stored string is a heading, name, role, riding, date, code or URL: no paragraph of the Debates.
  const strings = [];
  (function walk(v) { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(doc);
  assert.ok(!strings.some((s) => s.includes('[text omitted')), 'fixture text placeholder copied');
  const notMeta = strings.filter((s) => s.length > 120 && s !== doc.coverage.note && !Object.values(H.LICENCE).includes(s));
  assert.deepStrictEqual(notMeta, []);
  assert.ok(!JSON.stringify(doc).includes('ParaText'));
});

test('validation: size, duplicates, unknown Members and too many sittings without Question Period are errors', () => {
  const st = sitting182();
  H.resolveSpeakers([st], members());
  const doc = H.buildDocument({ parliament: 45, session: 1, sittings: [st], members: members(), retrievedAt: NOW.toISOString() });
  const bad = clone(doc);
  bad.exchanges[1].v[0].i = bad.exchanges[0].v[0].i;
  bad.exchanges[2].v[0].p = '1';
  bad.exchanges[3].v[0].pa = 'XYZ';
  bad.exchanges[4].t = '<b>The Economy</b>';
  const { errors } = H.validateDocument(bad, { expectedSittings: 1 });
  assert.ok(errors.some((e) => /intervention id/.test(e)) && errors.some((e) => /unknown Member 1/.test(e)) && errors.some((e) => /party XYZ/.test(e)) && errors.some((e) => /topic heading/.test(e)), errors.join('\n'));
  const big = clone(doc);
  big.padding = 'x'.repeat(H.MAX_BYTES);
  assert.ok(H.validateDocument(big, { expectedSittings: 1 }).errors.some((e) => /limit/.test(e)));
  const noQp = clone(doc);
  noQp.sittings = Array.from({ length: 12 }, (_, i) => ({ n: 182 - i, date: `2026-11-${String(28 - i).padStart(2, '0')}`, qp: false, sm: false }));
  assert.ok(H.validateDocument(noQp).errors.some((e) => /sittings without Question Period/.test(e)));
});

// ---- the guarded refresh ----------------------------------------------------------------------------------------------

test('first import needs the approved hash; then UNCHANGED; only its own document is written', async () => {
  const db = fakeDb();
  const check = await run(db);
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.strictEqual(check.document.action, 'create');
  assert.deepStrictEqual(check.counts, { sittings: 12, question_period_topics: 84, statements: 48, interventions: 432, members: 17 });
  assert.strictEqual(db.log.writes.length, 0);
  assert.strictEqual((await run(db, { write: true })).status, 'BLOCKED');
  assert.strictEqual((await run(db, { write: true, approvedSha256: 'a'.repeat(64) })).status, 'BLOCKED');
  const ok = await run(db, { write: true, approvedSha256: check.plan_sha256 });
  assert.strictEqual(ok.status, 'CREATED', ok.error);
  assert.deepStrictEqual(db.log.writes, [['create', KEY]]);
  const stored = db.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(H.planHash(stored), check.plan_sha256);
  const again = await run(db, { write: true });
  assert.strictEqual(again.status, 'UNCHANGED');
  assert.deepStrictEqual(again.changed.new_sittings, []);
});

test('later runs reuse stored sittings and download only the most recent and new ones', async () => {
  const db = fakeDb();
  const check = await run(db);
  await run(db, { write: true, approvedSha256: check.plan_sha256 });
  const site = fakeSite({ latest: 183 });
  const next = await run(db, { write: true, site });
  assert.strictEqual(next.status, 'UPDATED', next.error);
  assert.deepStrictEqual(next.changed.new_sittings, [183]);
  assert.deepStrictEqual(next.downloads, { ...next.downloads, sittings: 12, downloaded: 2, reused: 10, latest: 183 });
  const sittingCalls = site.calls.filter((u) => u.includes('/Debates/'));
  assert.deepStrictEqual(sittingCalls.map((u) => u.match(/HAN(\d+)/)[1]), ['183', '182']);
  const stored = db.store.get(KEY);
  assert.deepStrictEqual([stored.sittings[0].n, stored.sittings[11].n], [183, 172]);
});

test('unmanaged stored document, a dropped sitting or lost interventions BLOCK the write', async () => {
  const unmanaged = fakeDb({ [KEY]: { jurisdiction: 'CA-HOC', note: 'hand-made' } });
  const r1 = await run(unmanaged, { write: true });
  assert.strictEqual(r1.status, 'BLOCKED');
  assert.match(r1.error, /not managed by this script/);
  assert.deepStrictEqual(unmanaged.log.writes, []);
  const db = fakeDb();
  const check = await run(db);
  await run(db, { write: true, approvedSha256: check.plan_sha256 });
  const shrunk = fakeSite({ overrides: { [H.URLS.sittingXml(45, 1, 182)]: sittingXml(182, { dropTopics: 2 }) } });
  const r2 = await run(db, { write: true, site: shrunk });
  assert.strictEqual(r2.status, 'BLOCKED', r2.error);
  assert.match(r2.error, /sitting 182 would drop from 36 to 25 interventions/);
  assert.deepStrictEqual(db.log.writes, [['create', KEY]]);
});

test('an unreadable page or an unmatched speaker fails the run and writes nothing', async () => {
  const db = fakeDb();
  const down = await run(db, { write: true, siteOptions: { failing: ['/Debates/180/'] } });
  assert.strictEqual(down.status, 'FAILED');
  assert.match(down.error, /HAN180-E\.XML: HTTP 503/);
  const stranger = fakeSite({ overrides: { [H.URLS.sittingXml(45, 1, 181)]: sittingXml(181).replace('DbId="318235" Type="2">Don Davies (Vancouver Kingsway, NDP)', 'DbId="1" Type="2">Unknown Person (Vancouver Kingsway, NDP)') } });
  const unmatched = await run(db, { write: true, site: stranger });
  assert.strictEqual(unmatched.status, 'FAILED');
  assert.match(unmatched.error, /Unknown Person.*does not match exactly one Member/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('fetchText: only www.ourcommons.ca, bounded retries, no retry on 4xx, refuses off-site redirects', async () => {
  await assert.rejects(H.fetchText('https://openparliament.ca/debates/'), /refusing to fetch/);
  let calls = 0;
  const flaky = async (url) => { calls += 1; return calls < 3 ? { ok: false, status: 503, url } : { ok: true, status: 200, url, text: async () => 'ok' }; };
  assert.strictEqual(await H.fetchText(H.URLS.latest, { fetchImpl: flaky, retryDelayMs: 1 }), 'ok');
  calls = 0;
  const gone = async (url) => { calls += 1; return { ok: false, status: 404, url }; };
  await assert.rejects(H.fetchText(H.URLS.latest, { fetchImpl: gone, retryDelayMs: 1 }), /HTTP 404 .*not retried/);
  assert.strictEqual(calls, 1);
  const away = async () => ({ ok: true, status: 200, url: 'https://example.com/', text: async () => 'x' });
  await assert.rejects(H.fetchText(H.URLS.latest, { fetchImpl: away, retryDelayMs: 1 }), /redirected/);
});

test('arguments: check by default; --approved-sha256 only with --write; unknown flags refused', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null });
  assert.throws(() => U.parseArgs([`--approved-sha256=${'c'.repeat(64)}`]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /twice/);
});

test('the workflow is disabled by default, checks unless asked, and never passes an approval hash', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-hansard-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_HANSARD_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-hansard-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
