/**
 * Tests for Canadian Government Statistics (engine/lib/canada-federal-statistics.cjs and
 * engine/canada-federal-statistics-update.cjs). Hermetic: the Statistics Canada answers are small in-memory objects
 * shaped like the Web Data Service responses (same field names), generated from the indicator list; Firestore is an
 * in-memory fake.
 *
 * Usage: node engine/test-federal-statistics-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/canada-federal-statistics.cjs');
const U = require('./canada-federal-statistics-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-statistics-'));
const NOW = new Date('2026-12-10T14:30:00.000Z');
const KEY = `${S.COLLECTION}/${S.DOC_ID}`;
const FREQ_CODE = { 18100004: 6, 36100104: 9, 17100009: 21, 18100205: 6, 13100373: 18, 37100130: 18 };
const TITLES = {
  13100114: 'Life expectancy and other elements of the complete life table, three-year estimates, Canada, all provinces except Prince Edward Island',
  14100353: 'Homeless Shelter Capacity in Canada from 2016 to 2025, Housing, Infrastructure and Communities Canada (HICC)',
};
const FOOTNOTES = {
  17100009: { 3: 'Estimates are final postcensal from July 1, 2021 to July 1, 2023, updated postcensal from October 1, 2023 to April 1, 2026 and preliminary postcensal from July 1, 2026.' },
  13100114: { 14: 'Life tables for the periods 2021/2023 and 2022/2024 are considered “preliminary”. These tables will be updated later.' },
  17100008: { 6: 'The number of immigrants is final up to 2024/2025 and preliminary for 2025/2026.' },
};

// Table metadata built from the indicator list (titles from each regex's literal text, members from the coordinates).
function metadata() {
  const out = new Map();
  for (const ind of S.INDICATORS) {
    const title = TITLES[ind.pid] || ind.titleRe.source.replace(/^\^|\$$/g, '').replace(/\\/g, '');
    const m = out.get(ind.pid) || {
      productId: String(ind.pid), cubeTitleEn: title, archiveStatusEn: 'CURRENT - a cube available to the public and that is current', frequencyCode: FREQ_CODE[ind.pid] || 12,
      dimension: ind.members.map((_, i) => ({ dimensionPositionId: i + 1, dimensionNameEn: `Dimension ${i + 1}`, member: [] })),
      footnote: [],
    };
    ind.coordinate.split('.').map(Number).forEach((id, i) => {
      const last = i === ind.members.length - 1;
      if (!m.dimension[i].member.some((x) => x.memberId === id)) m.dimension[i].member.push({ memberId: id, memberNameEn: ind.members[i], memberUomCode: last ? ind.uom : null });
    });
    for (const id of [...ind.notes, ...(ind.preliminary ? [ind.preliminary.footnote] : [])]) {
      if (!m.footnote.some((f) => f.footnoteId === id)) m.footnote.push({ footnoteId: id, footnotesEn: (FOOTNOTES[ind.pid] || {})[id] || `Note ${id} for <b>${ind.key}</b>.` });
    }
    out.set(ind.pid, m);
  }
  return [...out.values()];
}

// Reference periods ending at the given latest period, by indicator kind.
function periods(ind, n) {
  const step = { month: 1, quarter: 3, date: 3 }[ind.period];
  const out = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    if (step) {
      const end = ind.period === 'month' ? new Date(Date.UTC(2026, 9, 1)) : new Date(Date.UTC(2026, 6, 1));
      end.setUTCMonth(end.getUTCMonth() - i * step);
      out.push({ refPer: end.toISOString().slice(0, 10) });
    } else {
      const last = { year: 2025, threeYear: 2022, cycle: 2024, julyJune: 2025 }[ind.period];
      const y = last - i * (ind.period === 'cycle' ? 2 : 1);
      out.push({ refPer: `${y}-01-01`, refPerRaw: ind.period === 'julyJune' ? `${y}-07-01` : `${y}-01-01` });
    }
  }
  return out;
}
const mid = (ind) => (ind.range[0] + ind.range[1]) / 2;
function series({ mutate = null } = {}) {
  const out = S.INDICATORS.map((ind) => {
    const ps = periods(ind, ind.latestN);
    return {
      productId: ind.pid, coordinate: S.fullCoordinate(ind.coordinate), vectorId: 1000 + ind.pid % 1000,
      vectorDataPoint: ps.map((p, i) => ({
        ...p, value: ind.derive ? Number((150 * 1.02 ** (i / 12)).toFixed(1)) : mid(ind),
        scalarFactorCode: ind.scalar, decimals: ind.decimals, symbolCode: 0, statusCode: 0, releaseTime: `${p.refPer.slice(0, 4)}-12-01T08:30`,
      })),
    };
  });
  if (mutate) mutate(out);
  return out;
}
const sources = (opts) => ({ metas: metadata(), series: series(opts) });
const find = (s, key) => { const ind = S.INDICATORS.find((x) => x.key === key); return s.find((x) => x.productId === ind.pid && x.coordinate === S.fullCoordinate(ind.coordinate)); };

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
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => sources(), ...opts,
});

test('the indicator list: 14 national series, no unemployment, no self-reported obesity, shelters labelled as capacity', () => {
  assert.strictEqual(S.INDICATORS.length, 14);
  assert.strictEqual(new Set(S.INDICATORS.map((i) => i.key)).size, 14);
  assert.ok(!S.INDICATORS.some((i) => /unemploy/i.test(i.key)));
  S.INDICATORS.forEach((i) => assert.strictEqual(i.members[0], 'Canada', i.key));
  const obesity = S.INDICATORS.find((i) => i.key === 'obesityMeasured');
  assert.match(obesity.titleRe.source, /measured body mass index/);
  assert.match(obesity.definition, /not self-reported/);
  const beds = S.INDICATORS.find((i) => i.key === 'emergencyShelterBeds');
  assert.match(beds.definition, /not of people experiencing homelessness/);
  assert.ok(!/homeless/i.test(beds.label));
  assert.ok(S.INDICATORS.find((i) => i.key === 'povertyRate').members.includes('Market basket measure, 2023 base'));
  assert.match(S.INDICATORS.find((i) => i.key === 'immigrants').definition, /July 1 to June 30/);
  assert.strictEqual(S.tableId(18100004), '18-10-0004-01');
  assert.strictEqual(S.fullCoordinate('1.3'), '1.3.0.0.0.0.0.0.0.0');
});

test('period labels follow each series\' reference period; rounding is half-up on the decimal value', () => {
  assert.strictEqual(S.periodLabel('month', '2026-10-01'), 'October 2026');
  assert.strictEqual(S.periodLabel('quarter', '2026-07-01'), 'Q3 2026');
  assert.strictEqual(S.periodLabel('date', '2026-07-01'), 'July 1, 2026');
  assert.strictEqual(S.periodLabel('threeYear', '2022-01-01'), '2022 to 2024');
  assert.strictEqual(S.periodLabel('julyJune', '2025-01-01', '2025-07-01'), 'July 1, 2025 to June 30, 2026');
  assert.throws(() => S.periodLabel('julyJune', '2025-01-01', '2025-01-01'), /does not start on July 1/);
  assert.strictEqual(S.roundHalfUp(3.05, 1), 3.1);
  assert.strictEqual(S.roundHalfUp(-0.25, 1), -0.3);
  assert.strictEqual(S.roundHalfUp((170.4 / 165.3 - 1) * 100, 1), 3.1); // October 2026 CPI, as published in The Daily
});

test('the document keeps every series with its own period, status, release date and notes', () => {
  const d = S.buildDocument({ ...sources(), retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(S.validateDocument(d).errors, []);
  assert.deepStrictEqual(d.indicators.map((x) => x.key), S.INDICATORS.map((i) => i.key));
  const by = Object.fromEntries(d.indicators.map((x) => [x.key, x]));
  assert.strictEqual(by.cpiInflation.observations.length, 13);
  assert.strictEqual(by.cpiInflation.latest.label, 'October 2026');
  assert.strictEqual(by.cpiInflation.derived, 'twelveMonthChange');
  assert.ok(Number.isFinite(by.cpiInflation.latest.index) && Number.isFinite(by.cpiInflation.latest.indexYearEarlier));
  assert.strictEqual(by.population.latest.label, 'July 1, 2026');
  assert.strictEqual(by.population.latest.status, 'preliminary'); // from the table footnote
  assert.strictEqual(by.population.observations[by.population.observations.length - 2].status, null);
  assert.strictEqual(by.lifeExpectancy.latest.status, 'preliminary');
  assert.strictEqual(by.lifeExpectancy.observations[by.lifeExpectancy.observations.length - 3].status, null);
  assert.strictEqual(by.immigrants.latest.label, 'July 1, 2025 to June 30, 2026');
  assert.strictEqual(by.immigrants.latest.status, 'preliminary');
  assert.strictEqual(by.immigrants.observations[by.immigrants.observations.length - 2].status, null);
  assert.strictEqual(by.realGdpGrowth.latest.label, 'Q3 2026');
  assert.strictEqual(by.newHousingPriceIndex.indexBase, 'December 2016 = 100');
  assert.strictEqual(by.giniCoefficient.source.url, 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1110013401');
  assert.ok(by.giniCoefficient.notes.every((n) => !/<b>/.test(n.text))); // markup removed
  d.indicators.forEach((x) => assert.ok(x.latest.released && x.frequency, x.key));
  assert.strictEqual(S.planHash(d), S.planHash(S.buildDocument({ ...sources(), retrievedAt: 'another time' }))); // deterministic
});

test('Statistics Canada preliminary and revised symbols and quality letters are kept', () => {
  const d = S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { const p = find(s, 'povertyRate').vectorDataPoint; p[p.length - 1].symbolCode = 1; p[p.length - 2].symbolCode = 3; p[p.length - 2].statusCode = 4; } }), retrievedAt: 'x' });
  const pov = d.indicators.find((x) => x.key === 'povertyRate');
  assert.strictEqual(pov.latest.status, 'preliminary');
  assert.strictEqual(pov.observations[pov.observations.length - 2].status, 'revised');
  assert.strictEqual(pov.observations[pov.observations.length - 2].quality, 'B');
});

test('leading periods without data are dropped; a gap after the first value stops the build', () => {
  const lead = S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { const p = find(s, 'povertyRate').vectorDataPoint; p[0].value = null; p[0].statusCode = 1; } }), retrievedAt: 'x' });
  assert.strictEqual(lead.indicators.find((x) => x.key === 'povertyRate').observations.length, 9);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { const p = find(s, 'homicideRate').vectorDataPoint; p[5].value = null; p[5].statusCode = 1; } }), retrievedAt: 'x' }), /value not usable|not available/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { find(s, 'homicideRate').vectorDataPoint[5].statusCode = 8; } }), retrievedAt: 'x' }), /not usable \(status 8\)/);
});

test('a changed table, member, unit, scale or frequency, a missing series or an implausible value stops the build', () => {
  const m1 = metadata(); m1.find((m) => m.productId === '11100135').dimension[2].member[0].memberNameEn = 'Market basket measure, 2018 base';
  assert.throws(() => S.buildDocument({ metas: m1, series: series(), retrievedAt: 'x' }), /not "Market basket measure, 2023 base"/);
  const m2 = metadata(); m2.find((m) => m.productId === '13100373').cubeTitleEn = 'Overweight and obesity based on self-reported body mass index';
  assert.throws(() => S.buildDocument({ metas: m2, series: series(), retrievedAt: 'x' }), /unexpected table title/);
  const m3 = metadata(); m3.find((m) => m.productId === '18100205').dimension[1].member[0].memberUomCode = 17;
  assert.throws(() => S.buildDocument({ metas: m3, series: series(), retrievedAt: 'x' }), /unit code 17/);
  const m4 = metadata(); m4.find((m) => m.productId === '35100026').archiveStatusEn = 'ARCHIVED';
  assert.throws(() => S.buildDocument({ metas: m4, series: series(), retrievedAt: 'x' }), /not current/);
  const m5 = metadata(); m5.find((m) => m.productId === '17100009').footnote = m5.find((m) => m.productId === '17100009').footnote.map((f) => (f.footnoteId === 3 ? { ...f, footnotesEn: 'Reworded.' } : f));
  assert.throws(() => S.buildDocument({ metas: m5, series: series(), retrievedAt: 'x' }), /preliminary periods changed/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { find(s, 'population').vectorDataPoint[0].scalarFactorCode = 3; } }), retrievedAt: 'x' }), /unexpected scale/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => s.splice(s.indexOf(find(s, 'giniCoefficient')), 1) }), retrievedAt: 'x' }), /giniCoefficient: series missing/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { find(s, 'homicideRate').vectorDataPoint[9].value = 250; } }), retrievedAt: 'x' }), /outside 0 to 10/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => s.push(clone(s[0])) }), retrievedAt: 'x' }), /returned twice/);
  assert.throws(() => S.buildDocument({ metas: metadata(), series: series({ mutate: (s) => { const p = find(s, 'cpiInflation').vectorDataPoint; p.splice(0, 13); } }), retrievedAt: 'x' }), /only \d+ observations/);
});

test('check mode reads the one document and writes nothing; the first import needs the approved hash', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.document.action, 'create');
  assert.strictEqual(r.indicators.length, 14);
  assert.strictEqual(db.log.reads, 1);
  assert.deepStrictEqual(db.log.writes, []);
  const blocked = await run(fakeDb(), { write: true });
  assert.strictEqual(blocked.status, 'BLOCKED');
  assert.match(blocked.error, /first import needs --approved-sha256/);
  const wrong = await run(fakeDb(), { write: true, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  const db2 = fakeDb();
  const ok = await run(db2, { write: true, approvedSha256: r.plan_sha256 });
  assert.strictEqual(ok.status, 'CREATED');
  assert.deepStrictEqual(db2.log.writes, [['create', KEY]]);
  const stored = db2.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(stored.data_refresh.content_sha256, S.contentHash(stored));
  const again = await run(db2, { write: true });
  assert.strictEqual(again.status, 'UNCHANGED');
  assert.deepStrictEqual(again.changed, []);
});

test('a new release of one indicator updates the document after a backup; older data and foreign documents are BLOCKED', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  let backups = 0;
  const newer = () => sources({ mutate: (s) => { const p = find(s, 'homicideRate').vectorDataPoint; p.push({ ...p[p.length - 1], refPer: '2026-01-01', refPerRaw: '2026-01-01', releaseTime: '2027-07-22T08:30' }); p.shift(); } });
  const upd = await run(db, { write: true, backupWriter: async () => { backups += 1; }, fetchSources: async () => newer() });
  assert.strictEqual(upd.status, 'UPDATED');
  assert.deepStrictEqual(upd.changed, ['homicideRate']);
  assert.strictEqual(backups, 1);
  assert.strictEqual(db.store.get(KEY).indicators.find((x) => x.key === 'homicideRate').latest.period, '2026-01-01');
  const back = await run(db, { write: true }); // the older answer again
  assert.strictEqual(back.status, 'BLOCKED');
  assert.match(back.error, /homicideRate: latest period would go back from 2026-01-01 to 2025-01-01/);
  const foreign = fakeDb({ [KEY]: { jurisdiction: 'CA', name: 'hand-entered' } });
  const f = await run(foreign, { write: true, approvedSha256: first.plan_sha256 });
  assert.strictEqual(f.status, 'BLOCKED');
  assert.deepStrictEqual(foreign.log.writes, []);
});

test('one unreadable indicator fails the whole run: no partial update, no database touched', async () => {
  let touched = false;
  const r = await U.runUpdate({
    reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); },
    fetchSources: async () => sources({ mutate: (s) => { find(s, 'tertiaryAttainment').vectorDataPoint[9].value = null; } }),
  });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /tertiaryAttainment/);
  assert.strictEqual(touched, false);
  const r2 = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); }, fetchSources: async () => { throw new Error('getCubeMetadata: HTTP 503 (attempt 3 of 3)'); } });
  assert.strictEqual(r2.status, 'FAILED');
  assert.strictEqual(touched, false);
});

test('arguments are strict; the WDS client retries only what can recover and refuses incomplete answers', async () => {
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--force']), /unsupported argument/);
  let calls = 0;
  const flaky = async () => { calls += 1; if (calls === 1) return { ok: false, status: 503 }; return { ok: true, text: async () => JSON.stringify([{ status: 'SUCCESS', object: { a: 1 } }]) }; };
  assert.deepStrictEqual(await S.wdsPost('getCubeMetadata', [{}], { fetchImpl: flaky, retryDelayMs: 1 }), [{ a: 1 }]);
  assert.strictEqual(calls, 2);
  calls = 0;
  const bad = async () => { calls += 1; return { ok: false, status: 404 }; };
  await assert.rejects(S.wdsPost('getCubeMetadata', [{}], { fetchImpl: bad, retryDelayMs: 1 }), /HTTP 404 \(attempt 1 of 3, not retried\)/);
  const partial = async () => ({ ok: true, text: async () => JSON.stringify([{ status: 'SUCCESS', object: { a: 1 } }, { status: 'FAILED', object: 'Invalid' }]) });
  await assert.rejects(S.wdsPost('x', [{}, {}], { fetchImpl: partial, retryDelayMs: 1 }), /without complete data/);
  const short = async () => ({ ok: true, text: async () => JSON.stringify([{ status: 'SUCCESS', object: { a: 1 } }]) });
  await assert.rejects(S.wdsPost('x', [{}, {}], { fetchImpl: short, retryDelayMs: 1 }), /without complete data/);
});

test('the workflow is disabled by default, checks unless asked, and never passes an approval hash', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-statistics-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_STATISTICS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-statistics-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.doesNotMatch(yml, /functions/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
