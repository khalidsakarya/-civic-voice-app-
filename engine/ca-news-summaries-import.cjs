/**
 * Initial import of the founder-approved AI summaries: news_alerts/ca-official-news-summaries (see
 * engine/lib/ca-news-summaries-doc.cjs). Never touches news_alerts/ca-official-news. No AI API calls. No scheduling.
 *
 * Modes (anything else is refused):
 *   node engine/ca-news-summaries-import.cjs build --review=<manual-review.json> --pilot-plan=<plan.json> --official=<official-news-proposed.json> --out=<dir>
 *       LOCAL ONLY (no Firestore, no network). Takes the rows whose editorial approval is APPROVED and publication-ready,
 *       re-validates each exact text against its saved official source, adds the deterministic Gazette contents lists,
 *       and writes <out>/ca-official-news-summaries.proposed.json with its approved content hash and import plan hash.
 *   node engine/ca-news-summaries-import.cjs check --doc=<proposed.json>
 *       Two reads, no write: the official document (every item must exist there with the same url) and the summaries
 *       document (must not exist yet).
 *   node engine/ca-news-summaries-import.cjs write --doc=<proposed.json> --approved-sha256=<import plan hash>
 *       FIRST IMPORT ONLY: the same checks, then one transaction that creates the document (refuses if it exists).
 *
 * Every mode refuses a document that fails validation. Updates after the first import need a separate, approved process.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const D = require('./lib/ca-news-summaries-doc.cjs');

const MANAGED_BY = 'civic-voice-app engine/ca-news-summaries-import.cjs';
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function parseArgs(argv) {
  const [mode, ...rest] = argv;
  if (!['build', 'check', 'write'].includes(mode)) throw new Error('first argument must be build, check or write');
  const out = { mode };
  const allowed = { build: ['--review', '--pilot-plan', '--official', '--out'], check: ['--doc'], write: ['--doc', '--approved-sha256'] }[mode];
  for (const a of rest) {
    const i = a.indexOf('=');
    const key = i > 0 ? a.slice(0, i) : a;
    const val = i > 0 ? a.slice(i + 1) : '';
    if (!allowed.includes(key) || !val) throw new Error(`unsupported argument "${a}" for ${mode} (allowed: ${allowed.join(', ')})`);
    if (out[key]) throw new Error(`argument given twice: ${key}`);
    out[key] = key === '--approved-sha256' ? val : path.resolve(val);
  }
  for (const k of allowed) if (!out[k]) throw new Error(`${mode} needs ${k}`);
  if (mode === 'write' && !/^[0-9a-f]{64}$/.test(out['--approved-sha256'])) throw new Error('--approved-sha256 must be 64 hex characters');
  return out;
}

function build({ review, pilotPlan, official, builtAt = new Date().toISOString() }) {
  const officialItems = official.items || [];
  const { summaries, excluded } = D.selectApproved({ review, planEntries: pilotPlan.entries, officialItems });
  const contentsLists = D.selectContentsLists({ planEntries: pilotPlan.entries, officialItems });
  const doc = D.buildImportDoc({ summaries, contentsLists, builtAt });
  const errors = D.validateImportDoc(doc);
  if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
  return { doc, excluded, approved_content_sha256: doc.approved_content_sha256, import_plan_sha256: D.importPlanHash(doc) };
}

/** Pre-write checks against Firestore (two reads). Returns a list of reasons to block. */
async function preflight(db, doc) {
  const blocked = [];
  const [offSnap, sumSnap] = await Promise.all([
    db.collection(D.COLLECTION).doc('ca-official-news').get(),
    db.collection(D.COLLECTION).doc(D.DOC_ID).get(),
  ]);
  if (!offSnap.exists) blocked.push('news_alerts/ca-official-news does not exist');
  else {
    const urls = new Map((offSnap.data().items || []).map((i) => [i.id, i.url]));
    for (const [id, e] of [...Object.entries(doc.summaries), ...Object.entries(doc.contents_lists)]) {
      if (!urls.has(id)) blocked.push(`${id} is not in the official document`);
      else if (urls.get(id) !== e.source_url) blocked.push(`${id}: url differs from the official document`);
    }
  }
  if (sumSnap.exists) blocked.push(`${D.COLLECTION}/${D.DOC_ID} already exists; the first import never overwrites`);
  return blocked;
}

async function run({
  mode, docFile, approvedSha256 = null, now = new Date(),
  getDb = () => require('./firebase-admin-init.cjs').tryGetFirestore(),
  verifyProject = () => require('./lib/firestore-project-guard.cjs').verifyFirestoreProject(),
}) {
  const r = { mode, status: null, firebase_project: null, import_plan_sha256: null, approved_content_sha256: null, summaries: 0, contents_lists: 0, blocked: [], written: 0, error: null };
  let db = null;
  try {
    const doc = readJson(docFile);
    const errors = D.validateImportDoc(doc);
    if (errors.length) throw new Error(`validation failed: ${errors.slice(0, 10).join('; ')}`);
    r.import_plan_sha256 = D.importPlanHash(doc);
    r.approved_content_sha256 = doc.approved_content_sha256;
    r.summaries = doc.summary_count;
    r.contents_lists = doc.contents_list_count;
    if (mode === 'write' && approvedSha256 !== r.import_plan_sha256) r.blocked.push(`--approved-sha256 does not equal the import plan hash ${r.import_plan_sha256}`);
    db = getDb();
    if (!db) throw new Error('no Firebase credentials; nothing read or written');
    r.firebase_project = await verifyProject();
    r.blocked.push(...await preflight(db, doc));
    if (r.blocked.length) { r.status = 'BLOCKED'; r.error = `${r.blocked.join('; ')}. Nothing was written.`; return r; }
    if (mode === 'check') { r.status = 'DRY_RUN'; return r; }
    const ref = db.collection(D.COLLECTION).doc(D.DOC_ID);
    const fields = { ...doc, data_refresh: { managed_by: MANAGED_BY, mode: 'manual-first-import', refreshed_at: now.toISOString(), import_plan_sha256: r.import_plan_sha256 } };
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (again.exists) throw new Error(`${D.DOC_ID} appeared after it was checked; not written`);
      tx.create(ref, fields);
    });
    r.written = 1;
    r.status = 'CREATED';
  } catch (err) {
    r.status = 'FAILED';
    r.error = String((err && err.message) || err).slice(0, 900);
  } finally {
    if (db && typeof db.terminate === 'function') await db.terminate().catch(() => {});
  }
  return r;
}

if (require.main === module) {
  (async () => {
    let a;
    try { a = parseArgs(process.argv.slice(2)); } catch (err) { console.error(`[news-summaries-import] ${err.message}`); process.exit(2); }
    if (a.mode === 'build') {
      try {
        const res = build({ review: readJson(a['--review']), pilotPlan: readJson(a['--pilot-plan']), official: readJson(a['--official']) });
        fs.mkdirSync(a['--out'], { recursive: true });
        const file = path.join(a['--out'], 'ca-official-news-summaries.proposed.json');
        fs.writeFileSync(file, `${JSON.stringify(res.doc, null, 2)}\n`, 'utf8');
        fs.writeFileSync(path.join(a['--out'], 'import-build-report.json'), `${JSON.stringify({ file, summaries: res.doc.summary_count, contents_lists: res.doc.contents_list_count, approved_content_sha256: res.approved_content_sha256, import_plan_sha256: res.import_plan_sha256, excluded: res.excluded }, null, 2)}\n`, 'utf8');
        console.log(`[news-summaries-import] build: ${res.doc.summary_count} summaries, ${res.doc.contents_list_count} contents lists, ${res.excluded.length} excluded`);
        console.log(`[news-summaries-import] approved content ${res.approved_content_sha256}`);
        console.log(`[news-summaries-import] import plan     ${res.import_plan_sha256}`);
        process.exit(0);
      } catch (err) { console.error(`[news-summaries-import] ${err.message}`); process.exit(1); }
    }
    const r = await run({ mode: a.mode, docFile: a['--doc'], approvedSha256: a['--approved-sha256'] || null });
    console.log(`[news-summaries-import] ${r.mode}: ${r.status} (project ${r.firebase_project || 'n/a'}, plan ${r.import_plan_sha256 || 'n/a'}, written ${r.written})`);
    if (r.error) console.error(`[news-summaries-import] ${r.error}`);
    process.exit(['FAILED', 'BLOCKED'].includes(r.status) ? 1 : 0);
  })();
}

module.exports = { MANAGED_BY, parseArgs, build, preflight, run };
