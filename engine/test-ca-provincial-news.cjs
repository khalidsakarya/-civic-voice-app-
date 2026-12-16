/**
 * Tests for provincial government news (engine/lib/ca-provincial-news*.cjs, engine/ca-provincial-news-update.cjs):
 * parser correctness on recorded official responses, duplicate prevention, merging, change detection and guarded writes.
 * Recorded fixtures and an in-memory database only: zero network, zero Firestore.
 *
 *   node engine/test-ca-provincial-news.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const S = require('./lib/ca-provincial-news-sources.cjs');
const P = require('./lib/ca-provincial-news.cjs');
const U = require('./ca-provincial-news-update.cjs');

const FX = path.join(__dirname, 'fixtures', 'ca-provincial-news');
const ON = fs.readFileSync(path.join(FX, 'ontario-newsroom-api-2026-12-15.json'), 'utf8');
const BC = fs.readFileSync(path.join(FX, 'bc-gov-news-feed-2026-12-15.xml'), 'utf8');
const SK = fs.readFileSync(path.join(FX, 'saskatchewan-news-feed-2026-12-15.xml'), 'utf8');
const BODY = { 'CA-ON': ON, 'CA-BC': BC, 'CA-SK': SK };
const NOW = new Date('2026-12-16T00:00:00Z');
const RETRIEVED = NOW.toISOString();

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const fixtureFetch = (overrides = {}) => async (j) => {
  if (overrides[j] instanceof Error) throw overrides[j];
  const raw = S.SOURCES[j].parse([overrides[j] !== undefined ? overrides[j] : BODY[j]]);
  return { raw, requests: 1 };
};
const build = (j, stored = null, body = BODY[j], at = RETRIEVED) => {
  const norm = P.normalize(j, S.SOURCES[j].parse([body]), { retrievedAt: at });
  return P.buildDocument(j, { fresh: norm.items, stored, retrievedAt: at }).doc;
};

function fakeDb(initial = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  const log = [];
  const snap = (id) => ({ exists: id in store, data: () => JSON.parse(JSON.stringify(store[id])) });
  const ref = (id) => ({ id, get: async () => snap(id) });
  return {
    store, log,
    collection: (name) => { assert.strictEqual(name, 'news_alerts'); return { doc: ref }; },
    runTransaction: async (fn) => {
      const ops = [];
      await fn({
        get: async (r) => snap(r.id),
        create: (r, d) => ops.push(['create', r.id, d]),
        set: (r, d) => ops.push(['set', r.id, d]),
        update: (r, u) => ops.push(['update', r.id, u]),
      });
      for (const [op, id, d] of ops) {
        if (op === 'create') { if (id in store) throw new Error('exists'); store[id] = JSON.parse(JSON.stringify(d)); }
        if (op === 'set') store[id] = JSON.parse(JSON.stringify(d));
        if (op === 'update') for (const [k, v] of Object.entries(d)) { const [a, b] = k.split('.'); if (b) store[id][a][b] = v; else store[id][a] = v; }
        log.push([op, id, op === 'update' ? Object.keys(d) : null]);
      }
    },
    terminate: async () => {},
  };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-prov-news-'));
const run = (db, args = {}, extra = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94',
  fetchSource: fixtureFetch(), backupWriter: async () => {}, ...args, ...extra,
});
/** Stored managed document, as a first import would leave it. */
const managed = (j, doc, refreshedAt = '2026-12-15T23:00:00.000Z') => U.withProvenance(doc, { startedAt: refreshedAt, env: {} });

// ---- parsers ---------------------------------------------------------------------------------------------------------

test('Ontario: keeps releases, statements and backgrounders; leaves out advisories, bulletins and court bulletins', () => {
  const raw = S.parseOntario([ON]);
  assert.deepStrictEqual([...new Set(raw.map((r) => r.type))].sort(), ['backgrounder', 'news_release', 'statement']);
  assert.strictEqual(raw.length, 8);
  for (const r of raw) {
    assert.match(r.url, S.SOURCES['CA-ON'].item_url);
    assert.match(r.url_fr, S.SOURCES['CA-ON'].item_url_fr);
    assert.ok(!/<|&[a-z]+;/i.test(`${r.title} ${r.excerpt}`), 'plain text only');
    assert.strictEqual(r.publisher, 'Government of Ontario');
    assert.ok(typeof r.department === 'string' && r.department.length > 0);
  }
  assert.ok(!raw.some((r) => /Convict|Fined/i.test(r.title)), 'no court bulletins');
});

test('Ontario: wall-clock release times get the Toronto offset (standard and daylight time)', () => {
  assert.strictEqual(S.zonedWallTimeToIso('2026-12-15 14:15:00', 'America/Toronto'), '2026-12-15T14:15:00-05:00');
  assert.strictEqual(S.zonedWallTimeToIso('2026-07-02 10:00:00', 'America/Toronto'), '2026-07-02T10:00:00-04:00');
  assert.strictEqual(S.zonedWallTimeToIso('2026-12-15', 'America/Toronto'), null);
});

test('BC: every feed item parsed with its ministry, Pacific offset and official link', () => {
  const raw = S.parseBritishColumbia([BC]);
  assert.strictEqual(raw.length, 10);
  for (const r of raw) {
    assert.match(r.url, S.SOURCES['CA-BC'].item_url);
    assert.match(r.published_at, /-07:00$/);
    assert.ok(r.department);
  }
  assert.ok(raw.some((r) => r.department === 'Office of the Premier'));
});

test('Saskatchewan: UTC clock times labelled -0600 are corrected (including across midnight)', () => {
  assert.deepStrictEqual(S.saskatchewanPubDate('Tue, 15 Dec 2026 20:21:00 -0600'), { published_at: '2026-12-15T14:21:00-06:00', published_date: '2026-12-15' });
  assert.deepStrictEqual(S.saskatchewanPubDate('Wed, 16 Dec 2026 03:00:00 -0600'), { published_at: '2026-12-15T21:00:00-06:00', published_date: '2026-12-15' });
  assert.strictEqual(S.saskatchewanPubDate('Tue, 15 Dec 2026 20:21:00 -0500'), null, 'a different offset is a format change, not silently accepted');
  const raw = S.parseSaskatchewan([SK]);
  assert.strictEqual(raw.length, 20);
  assert.ok(raw.every((r) => Date.parse(r.published_at) <= Date.parse('2026-12-15T23:10:00Z')), 'none in the future at retrieval time');
});

test('Saskatchewan conditions: no excerpts, Crown copyright credit, items about identifiable individuals withheld', () => {
  const norm = P.normalize('CA-SK', S.parseSaskatchewan([SK]), { retrievedAt: RETRIEVED });
  assert.strictEqual(norm.withheld, 2);
  assert.ok(!norm.items.some((i) => /Inquest|Compensation Order/.test(i.title)), 'inquest and enforcement items withheld');
  assert.ok(norm.items.every((i) => i.excerpt === null), 'no excerpts stored');
  const doc = build('CA-SK');
  assert.strictEqual(doc.source.attribution, '© 2026, Government of Saskatchewan');
  const withExcerpt = JSON.parse(JSON.stringify(doc));
  withExcerpt.items[0].excerpt = 'Copied text';
  assert.ok(P.validateDocument('CA-SK', withExcerpt).errors.some((e) => /excerpt/.test(e)));
  const named = JSON.parse(JSON.stringify(doc));
  named.items[0].title = 'Inquest Into the Death of A Person';
  assert.ok(P.validateDocument('CA-SK', named).errors.some((e) => /identifiable individual/.test(e)));
  assert.ok(P.validateDocument('CA-SK', { ...doc, source: { ...doc.source, attribution: null } }).errors.includes('source attribution'));
  assert.strictEqual(build('CA-ON').source.attribution, '© King’s Printer for Ontario, 2026');
});

test('Ontario: inquest and death-investigation notices withheld; other releases naming people kept', () => {
  const re = S.SOURCES['CA-ON'].withhold_title;
  for (const t of [
    'Inquest into the Death of Ricardo Miraballes Announced',
    'Date Announced for the Inquest into the Death of Seyed-Amir Hashemi',
    'Inquest into the Death of Tina Ashford announced',
    'Inquest into the Death of Clarence Strong Announced',
    'Joint Inquest into the Deaths of Two Workers Announced',
    'Coroner’s Inquest Scheduled in Thunder Bay',
  ]) assert.ok(re.test(t), t);
  for (const t of [
    'Premier Ford Issues Statement on Changes to Cabinet',
    'Ontario Premier Doug Ford and Unifor National President Lana Payne: Companies that build in Canada with Canadian Workers Should Get Every Advantage to Succeed',
    'Minister Jones to Hold a Press Conference',
    'Ontario Marks the National Day of Remembrance and Action on Violence Against Women',
    'Ontario Appoints New Chief Coroner',
    'Ontario Investing in Mental Health Supports to Protect Public Safety Personnel',
  ]) assert.ok(!re.test(t), t);
});

test('Ontario refresh drops the four stored inquest records and keeps every other record and id', () => {
  const base = build('CA-ON');
  const inquests = [
    ['1008376', 'inquest-into-the-death-of-ricardo-miraballes-announced', 'Inquest into the Death of Ricardo Miraballes Announced'],
    ['1008375', 'date-announced-for-the-inquest-into-the-death-of-seyed-amir-hashemi', 'Date Announced for the Inquest into the Death of Seyed-Amir Hashemi'],
    ['1008374', 'inquest-into-the-death-of-tina-ashford-announced', 'Inquest into the Death of Tina Ashford announced'],
    ['1008305', 'inquest-into-the-death-of-clarence-strong-announced', 'Inquest into the Death of Clarence Strong Announced'],
  ].map(([n, slug, title], i) => {
    const url = `https://news.ontario.ca/en/release/${n}/${slug}`;
    return { ...base.items[0], id: P.itemId('CA-ON', url), title, excerpt: 'A coroner’s inquest will examine the circumstances of the death.', department: 'Ministry of the Solicitor General', published_at: `2026-12-0${i + 1}T10:00:00-05:00`, published_date: `2026-12-0${i + 1}`, url, url_fr: null };
  });
  // The stored document as imported on 2026-12-15 (inquests included), and a feed that still lists them.
  const stored = JSON.parse(JSON.stringify(managed('CA-ON', { ...base, items: [...base.items, ...inquests].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)) })));
  const fresh = [...P.normalize('CA-ON', S.parseOntario([ON]), { retrievedAt: RETRIEVED }).items];
  const withInquestsInFeed = P.normalize('CA-ON', [...S.parseOntario([ON]), ...inquests.map((x) => ({ ...x, type: 'news_release' }))], { retrievedAt: RETRIEVED });
  assert.strictEqual(withInquestsInFeed.withheld, 4);
  assert.deepStrictEqual(withInquestsInFeed.items.map((i) => i.id), fresh.map((i) => i.id));
  const built = P.buildDocument('CA-ON', { fresh: withInquestsInFeed.items, stored, retrievedAt: RETRIEVED });
  const ids = built.doc.items.map((i) => i.id);
  for (const x of inquests) assert.ok(!ids.includes(x.id), `${x.title} removed`);
  assert.deepStrictEqual([...ids].sort(), base.items.map((i) => i.id).sort(), 'every other record and id preserved');
  assert.deepStrictEqual(P.validateDocument('CA-ON', built.doc).errors, []);
  assert.ok(P.validateDocument('CA-ON', stored).errors.some((e) => /identifiable individual/.test(e)), 'the old document no longer validates');
  assert.notStrictEqual(P.contentHash(built.doc), P.contentHash(stored), 'so the refresh writes');
});

test('structure changes throw instead of producing partial data', () => {
  assert.throws(() => S.parseOntario(['{"items":[]}']), /unexpected structure/);
  assert.throws(() => S.parseOntario([JSON.stringify({ data: [{ id: 1 }], meta: {} })]), /without clean_title/);
  assert.throws(() => S.parseBritishColumbia(['<feed></feed>']), /not an RSS 2.0 feed/);
  assert.throws(() => S.parseSaskatchewan(['<html><body>Verifying your browser</body></html>']), /not an RSS 2.0 feed/);
});

// ---- normalization, duplicates, merging ---------------------------------------------------------------------------

test('ids come from the canonical link; the same release twice in a feed is stored once', () => {
  const raw = S.parseBritishColumbia([BC]);
  const twice = [...raw, { ...raw[0], url: `${raw[0].url}?utm=x` }];
  const norm = P.normalize('CA-BC', twice, { retrievedAt: RETRIEVED });
  const { doc } = P.buildDocument('CA-BC', { fresh: norm.items, retrievedAt: RETRIEVED });
  assert.strictEqual(doc.items.length, 10);
  assert.strictEqual(new Set(doc.items.map((i) => i.id)).size, 10);
  assert.strictEqual(doc.items[0].id, P.itemId('CA-BC', doc.items[0].url));
});

test('same title, date and publisher under a second link is kept once', () => {
  const raw = S.parseSaskatchewan([SK]);
  const copy = { ...raw[0], url: raw[0].url.replace(/[a-z]+$/, 'copy') };
  const norm = P.normalize('CA-SK', [...raw, copy], { retrievedAt: RETRIEVED });
  const built = P.buildDocument('CA-SK', { fresh: norm.items, retrievedAt: RETRIEVED });
  assert.strictEqual(built.doc.items.length, 18);
  assert.strictEqual(built.merged.duplicates, 1);
});

test('links off the source, missing titles or times are rejected (and fail the run for that source)', () => {
  const raw = S.parseBritishColumbia([BC]);
  const bad = [{ ...raw[0], url: 'https://example.com/releases/x' }, { ...raw[1], title: '' }, { ...raw[2], published_at: null }];
  const norm = P.normalize('CA-BC', bad, { retrievedAt: RETRIEVED });
  assert.strictEqual(norm.items.length, 0);
  assert.strictEqual(norm.rejected.length, 3);
});

test('merging keeps stored items the feed no longer lists, refreshes changed ones, and ages out old ones', () => {
  const first = build('CA-SK');
  const stored = JSON.parse(JSON.stringify(first));
  const old = { ...stored.items[0], url: 'https://www.saskatchewan.ca/government/news-and-media/2026/september/01/old-item', title: 'Old item', published_at: '2026-09-01T10:00:00-06:00', published_date: '2026-09-01' };
  old.id = P.itemId('CA-SK', old.url);
  const gone = { ...stored.items[1], url: 'https://www.saskatchewan.ca/government/news-and-media/2026/december/01/dropped-from-feed', title: 'Dropped from the feed', published_at: '2026-12-01T10:00:00-06:00', published_date: '2026-12-01' };
  gone.id = P.itemId('CA-SK', gone.url);
  stored.items.push(gone, old);
  stored.items.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  const changedTitle = SK.replace('Province Expands Supportive Housing in Saskatoon', 'Province Expands Supportive Housing in Saskatoon (updated)');
  const norm = P.normalize('CA-SK', S.parseSaskatchewan([changedTitle]), { retrievedAt: RETRIEVED });
  const built = P.buildDocument('CA-SK', { fresh: norm.items, stored, retrievedAt: RETRIEVED });
  const titles = built.doc.items.map((i) => i.title);
  assert.ok(titles.includes('Dropped from the feed'), 'kept while inside the window');
  assert.ok(!titles.includes('Old item'), 'older than 60 days leaves');
  assert.ok(titles.includes('Province Expands Supportive Housing in Saskatoon (updated)'));
  assert.ok(!titles.includes('Province Expands Supportive Housing in Saskatoon'), 'downloaded version replaces the stored one');
  assert.strictEqual(built.merged.kept_from_stored, 1);
  assert.strictEqual(built.merged.aged_out, 1);
  assert.deepStrictEqual(P.validateDocument('CA-SK', built.doc).errors, []);
});

test('validation: stale sources fail; legacy-style fields are refused', () => {
  const doc = build('CA-BC');
  const later = { ...doc, data_source_retrieved_at: '2027-01-20T00:00:00.000Z' };
  assert.ok(P.validateDocument('CA-BC', later).errors.some((e) => /stale source|older than/.test(e)));
  assert.ok(P.validateDocument('CA-BC', { ...doc, country: 'CA-BC' }).errors.some((e) => /"country"/.test(e)));
  assert.deepStrictEqual(P.validateDocument('CA-BC', doc).errors, []);
});

// ---- the updater: dry run, first import, refresh, change detection, failures ---------------------------------------

test('check mode reads only, writes nothing, and saves a plan with its hash', async () => {
  const db = fakeDb();
  const dir = tmp();
  const r = await run(db, { reportDir: dir });
  assert.strictEqual(r.mode, 'check');
  assert.deepStrictEqual(Object.keys(r.jurisdictions), ['CA-ON', 'CA-SK'], 'BC is not in default runs');
  assert.deepStrictEqual(Object.values(r.jurisdictions).map((x) => [x.status, x.action]), [['DRY_RUN', 'create'], ['DRY_RUN', 'create']]);
  assert.strictEqual(db.log.length, 0);
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'provincial-news-proposed.json'), 'utf8'));
  assert.strictEqual(plan.plan_sha256, U.combinedPlanHash(plan.docs));
  assert.deepStrictEqual(Object.keys(plan.docs).sort(), ['CA-ON', 'CA-SK']);
  assert.ok(fs.readFileSync(path.join(dir, 'provincial-news-summary.md'), 'utf8').includes('| CA-ON | DRY_RUN | create |'));
});

test('--write without a reviewed plan never creates a document', async () => {
  const db = fakeDb();
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.strictEqual(db.log.length, 0);
});

test('first import: exactly the reviewed plan, only with its hash; refused if a document exists', async () => {
  const dir = tmp();
  await run(fakeDb(), { reportDir: dir });
  const planFile = path.join(dir, 'provincial-news-proposed.json');
  const { plan_sha256: hash } = JSON.parse(fs.readFileSync(planFile, 'utf8'));

  const wrong = fakeDb();
  const bad = await run(wrong, { write: true, plan: planFile, approvedSha256: 'f'.repeat(64) });
  assert.strictEqual(bad.status, 'FAILED');
  assert.strictEqual(wrong.log.length, 0);

  const db = fakeDb();
  const ok = await run(db, { write: true, plan: planFile, approvedSha256: hash }, { fetchSource: async () => { throw new Error('must not download'); } });
  assert.strictEqual(ok.status, 'OK');
  assert.deepStrictEqual(db.log.map((l) => l.slice(0, 2)), [['create', 'ca-provincial-news-on'], ['create', 'ca-provincial-news-sk']]);
  assert.strictEqual(db.store['ca-provincial-news-on'].data_refresh.managed_by, U.MANAGED_BY);

  const again = await run(db, { write: true, plan: planFile, approvedSha256: hash });
  assert.strictEqual(again.status, 'BLOCKED');
  assert.strictEqual(db.log.length, 2);
});

test('refresh: unchanged content → no write; after 12 hours only checked_at is updated', async () => {
  const doc = build('CA-ON');
  const db = fakeDb({ 'ca-provincial-news-on': managed('CA-ON', doc, '2026-12-15T23:00:00.000Z') });
  const r1 = await run(db, { write: true, only: ['CA-ON'] });
  assert.strictEqual(r1.jurisdictions['CA-ON'].status, 'UNCHANGED');
  assert.strictEqual(db.log.length, 0);
  const r2 = await run(db, { write: true, only: ['CA-ON'] }, { now: new Date('2026-12-16T12:00:00Z') });
  assert.strictEqual(r2.jurisdictions['CA-ON'].status, 'CHECKED');
  assert.deepStrictEqual(db.log, [['update', 'ca-provincial-news-on', ['data_refresh.checked_at']]]);
  assert.strictEqual(db.store['ca-provincial-news-on'].data_refresh.refreshed_at, '2026-12-15T23:00:00.000Z');
});

test('refresh: new items → backup then one full write; stored items are not lost', async () => {
  const older = build('CA-SK', null, SK.replace(/<item>[\s\S]*?<\/item>/, ''));
  assert.strictEqual(older.items.length, 17);
  const db = fakeDb({ 'ca-provincial-news-sk': managed('CA-SK', older) });
  const backups = [];
  const r = await run(db, { write: true, only: ['CA-SK'] }, { backupWriter: async (b) => backups.push(b.docId) });
  assert.strictEqual(r.jurisdictions['CA-SK'].status, 'UPDATED');
  assert.strictEqual(r.jurisdictions['CA-SK'].new_items, 1);
  assert.deepStrictEqual(backups, ['ca-provincial-news-sk']);
  assert.strictEqual(db.store['ca-provincial-news-sk'].items.length, 18);
  for (const it of older.items) assert.ok(db.store['ca-provincial-news-sk'].items.some((x) => x.id === it.id));
});

test('one failing source writes nothing for it, the others still refresh, and the run reports FAILED', async () => {
  const docs = {};
  for (const j of ['CA-ON', 'CA-SK']) docs[S.SOURCES[j].docId] = managed(j, build(j, null, j === 'CA-SK' ? SK.replace(/<item>[\s\S]*?<\/item>/, '') : BODY[j]));
  const db = fakeDb(docs);
  const r = await run(db, { write: true }, { fetchSource: fixtureFetch({ 'CA-ON': new Error('HTTP 503') }) });
  assert.strictEqual(r.status, 'FAILED');
  assert.deepStrictEqual(Object.keys(r.jurisdictions), ['CA-ON', 'CA-SK']);
  assert.strictEqual(r.jurisdictions['CA-ON'].status, 'FAILED');
  assert.match(r.jurisdictions['CA-ON'].error, /503/);
  assert.strictEqual(r.jurisdictions['CA-SK'].status, 'UPDATED');
  assert.deepStrictEqual(db.log.map((l) => l[1]), ['ca-provincial-news-sk']);
});

test('BC: check mode only — never in default runs or plans, and --write is refused before any read', async () => {
  assert.deepStrictEqual(P.APPROVED, ['CA-ON', 'CA-SK']);
  const dry = await run(fakeDb(), { only: ['CA-BC'] });
  assert.strictEqual(dry.jurisdictions['CA-BC'].status, 'DRY_RUN');
  assert.strictEqual(dry.plan_sha256, null, 'no plan for an unapproved source');
  const db = fakeDb({ 'ca-provincial-news-bc': managed('CA-BC', build('CA-BC')) });
  const w = await run(db, { write: true, only: ['CA-BC'] });
  assert.strictEqual(w.jurisdictions['CA-BC'].status, 'BLOCKED');
  assert.match(w.jurisdictions['CA-BC'].error, /not approved/);
  assert.strictEqual(db.log.length, 0);
  const dir = tmp();
  const planFile = path.join(dir, 'plan.json');
  fs.writeFileSync(planFile, JSON.stringify({ kind: 'ca_provincial_news_plan', docs: { 'CA-BC': build('CA-BC') } }));
  assert.throws(() => U.loadPlan(planFile, { now: NOW }), /not approved/);
});

test('a document not written by this script is never touched', async () => {
  const db = fakeDb({ 'ca-provincial-news-on': { title: 'something else', items: [] } });
  const r = await run(db, { write: true, only: ['CA-ON'] });
  assert.strictEqual(r.jurisdictions['CA-ON'].status, 'BLOCKED');
  assert.strictEqual(db.log.length, 0);
});

test('a document changed between comparison and write is not overwritten', async () => {
  const older = build('CA-SK', null, SK.replace(/<item>[\s\S]*?<\/item>/, ''));
  const db = fakeDb({ 'ca-provincial-news-sk': managed('CA-SK', older) });
  const r = await run(db, { write: true, only: ['CA-SK'] }, { backupWriter: async () => { db.store['ca-provincial-news-sk'].title = 'edited meanwhile'; } });
  assert.strictEqual(r.jurisdictions['CA-SK'].status, 'FAILED');
  assert.match(r.jurisdictions['CA-SK'].error, /changed after it was compared/);
  assert.strictEqual(db.store['ca-provincial-news-sk'].title, 'edited meanwhile');
});

test('downloads stay on each source’s official host (redirects included)', async () => {
  const ok = await P.fetchSource('CA-SK', { fetchImpl: async () => ({ status: 200, ok: true, url: 'https://www.saskatchewan.ca/Feeds/NewsFeed.ashx', headers: { get: () => null }, text: async () => SK }) });
  assert.strictEqual(ok.raw.length, 20);
  await assert.rejects(P.fetchSource('CA-SK', { policy: { attempts: 1 }, fetchImpl: async () => ({ status: 302, ok: false, headers: { get: () => 'https://evil.example/feed' }, text: async () => '' }) }), /redirected to https:\/\/evil\.example/);
  await assert.rejects(P.fetchSource('CA-BC', { fetchImpl: async () => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => BC.replace(/<item>[\s\S]*<\/item>/, '') }) }), /0 items in the download/);
});

test('arguments: only the documented ones; unknown jurisdictions are refused', () => {
  assert.deepStrictEqual(U.parseArgs(['--only=CA-ON,CA-SK']).only, ['CA-ON', 'CA-SK']);
  assert.throws(() => U.parseArgs(['--only=CA-QC']), /no news source adapter for CA-QC/);
  assert.throws(() => U.parseArgs(['--force']), /unsupported/);
  assert.throws(() => U.parseArgs(['--plan=x']), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', '--plan=x']), /needs both/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
