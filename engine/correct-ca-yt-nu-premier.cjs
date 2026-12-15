/**
 * Correct the Yukon and Nunavut premier records in `subnational_jurisdictions` (CA-YT, CA-NU).
 *
 * Verified by the founder against official sources on 2026-12-15:
 *   Yukon   — Currie Dixon, sworn in 2025-11-22  https://yukon.ca/en/news/currie-dixon-sworn-yukons-12th-premier
 *   Nunavut — John Main, sworn in 2025-11-20     https://www.gov.nu.ca/en/department-executive-and-intergovernmental-affairs/our-minister
 *
 * Changes, per document (field-level update; the document ID and every other field are kept):
 *   leader_since             → the verified date
 *   leader_since_source_url  → the official page above (new field, provenance only)
 *   needs_manual_review      → drops "leader_name" and "leader_since" (now verified); other entries kept
 *   leader_bio               → removed, only when it describes the former premier (Ranj Pillai / P.J. Akeeagok)
 *   leader_party_short       → removed for Yukon, only when it is the former premier's "Lib"
 * `--dates-only` limits the run to the first three. Nothing is changed if a document's leader_name is not the expected premier.
 *
 * Usage:
 *   node engine/correct-ca-yt-nu-premier.cjs                       dry run: 2 reads, no writes; prints the changes + plan SHA-256
 *   node engine/correct-ca-yt-nu-premier.cjs --dates-only          dry run of the narrower plan
 *   node engine/correct-ca-yt-nu-premier.cjs --write --expect-plan-sha256=<hash> [--dates-only] [--backup-dir=<dir>]
 *
 * --write re-reads both documents inside one transaction and writes only if the plan still has the approved hash;
 * it saves the full documents as they were beforehand (default: ~/civic-voice-backups, outside the repository) and
 * reads both back afterwards. Running it again after a successful write finds nothing to change.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const COLLECTION = 'subnational_jurisdictions';
const VERIFIED_FIELDS = ['leader_name', 'leader_since'];

const CORRECTIONS = {
  'CA-YT': {
    leader_name: 'Currie Dixon',
    leader_since: '2025-11-22',
    source_url: 'https://yukon.ca/en/news/currie-dixon-sworn-yukons-12th-premier',
    stale_bio: /\bRanj Pillai\b/,
    stale_party_short: 'Lib',
  },
  'CA-NU': {
    leader_name: 'John Main',
    leader_since: '2025-11-20',
    source_url: 'https://www.gov.nu.ca/en/department-executive-and-intergovernmental-affairs/our-minister',
    stale_bio: /\bAkeeagok\b/,
    stale_party_short: null,
  },
};
const IDS = Object.keys(CORRECTIONS);

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {Record<string, object|null>} docs current document data by id (null when missing)
 * @returns {{ ops: Array<{id,field,action:'set'|'delete',from,to?}>, problems: string[], notes: string[] }}
 */
function buildPlan(docs, { datesOnly = false } = {}) {
  const ops = [];
  const problems = [];
  const notes = [];
  for (const id of IDS) {
    const c = CORRECTIONS[id];
    const d = docs[id];
    if (!d) { problems.push(`${id}: document not found`); continue; }
    if (d.leader_name !== c.leader_name) {
      problems.push(`${id}: leader_name is ${JSON.stringify(d.leader_name)}, expected "${c.leader_name}" — nothing changed for this document`);
      continue;
    }
    const set = (field, to) => { if (!sameJson(d[field], to)) ops.push({ id, field, action: 'set', from: d[field] === undefined ? null : d[field], to }); };
    set('leader_since', c.leader_since);
    set('leader_since_source_url', c.source_url);
    if (Array.isArray(d.needs_manual_review)) {
      set('needs_manual_review', d.needs_manual_review.filter((k) => !VERIFIED_FIELDS.includes(k)));
    }
    if (datesOnly) continue;
    if (typeof d.leader_bio === 'string') {
      if (c.stale_bio.test(d.leader_bio)) ops.push({ id, field: 'leader_bio', action: 'delete', from: d.leader_bio });
      else notes.push(`${id}: leader_bio does not name the former premier — left as is`);
    }
    if (c.stale_party_short && d.leader_party_short !== undefined) {
      if (d.leader_party_short === c.stale_party_short) ops.push({ id, field: 'leader_party_short', action: 'delete', from: d.leader_party_short });
      else notes.push(`${id}: leader_party_short is ${JSON.stringify(d.leader_party_short)} — left as is`);
    }
  }
  return { ops, problems, notes };
}

const planSha256 = (ops) => crypto.createHash('sha256').update(JSON.stringify(ops)).digest('hex');

/** Firestore update object for one document's ops. */
function updateFor(ops, id, FieldValue) {
  const u = {};
  for (const op of ops) if (op.id === id) u[op.field] = op.action === 'delete' ? FieldValue.delete() : op.to;
  return u;
}

function parseArgs(argv) {
  const known = /^--(write|dates-only|expect-plan-sha256=[0-9a-f]{64}|backup-dir=.+)$/;
  const bad = argv.filter((a) => !known.test(a));
  if (bad.length) throw new Error(`unsupported argument(s): ${bad.join(' ')}`);
  const val = (k) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || null;
  return {
    write: argv.includes('--write'),
    datesOnly: argv.includes('--dates-only'),
    expectSha: val('expect-plan-sha256'),
    backupDir: val('backup-dir') || path.join(os.homedir(), 'civic-voice-backups'),
  };
}

async function readDocs(getter) {
  const docs = {};
  for (const id of IDS) {
    const snap = await getter(id);
    docs[id] = snap.exists ? snap.data() : null;
  }
  return docs;
}

function printPlan(plan, sha, log) {
  log(`\nProposed changes (${plan.ops.length}):`);
  for (const op of plan.ops) {
    const show = (v) => { const s = JSON.stringify(v); return s.length > 140 ? `${s.slice(0, 140)}…"` : s; };
    log(op.action === 'delete' ? `  ${op.id}  ${op.field}: ${show(op.from)} → (field removed)` : `  ${op.id}  ${op.field}: ${show(op.from)} → ${show(op.to)}`);
  }
  for (const n of plan.notes) log(`  note: ${n}`);
  for (const p of plan.problems) log(`  PROBLEM: ${p}`);
  log(`\nplan SHA-256: ${sha}`);
}

async function run({ args, db, FieldValue, verifyProject, log = console.log, now = new Date() }) {
  await verifyProject();
  const col = db.collection(COLLECTION);
  const before = await readDocs((id) => col.doc(id).get());
  const plan = buildPlan(before, args);
  const sha = planSha256(plan.ops);
  log(`[correct-ca-yt-nu-premier] Mode: ${args.write ? 'WRITE' : 'DRY RUN (no writes)'}${args.datesOnly ? ', dates only' : ''}`);
  printPlan(plan, sha, log);
  if (plan.problems.length) throw new Error('problems found; nothing written');
  if (!plan.ops.length) { log('Nothing to change.'); return { written: false, sha, ops: [] }; }
  if (!args.write) { log('Dry run only. To apply exactly these changes: --write --expect-plan-sha256=' + sha + (args.datesOnly ? ' --dates-only' : '')); return { written: false, sha, ops: plan.ops }; }
  if (args.expectSha !== sha) throw new Error('--expect-plan-sha256 does not match the current plan; nothing written');

  fs.mkdirSync(args.backupDir, { recursive: true });
  const backup = path.join(args.backupDir, `ca-yt-nu-premier-before-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(backup, `${JSON.stringify({ collection: COLLECTION, saved_at: now.toISOString(), plan_sha256: sha, documents: before }, null, 2)}\n`, 'utf8');
  log(`Backup of both documents: ${backup}`);

  await db.runTransaction(async (tx) => {
    const fresh = await readDocs((id) => tx.get(col.doc(id)));
    const again = buildPlan(fresh, args);
    if (again.problems.length || planSha256(again.ops) !== sha) throw new Error('documents changed since the plan was made; nothing written');
    for (const id of IDS) {
      const u = updateFor(again.ops, id, FieldValue);
      if (Object.keys(u).length) tx.update(col.doc(id), u);
    }
  });

  const after = await readDocs((id) => col.doc(id).get());
  const remaining = buildPlan(after, args);
  const untouched = IDS.every((id) => Object.keys(before[id]).every((k) => plan.ops.some((o) => o.id === id && o.field === k) || sameJson(before[id][k], after[id][k])));
  log(`Read-back: ${remaining.ops.length === 0 && !remaining.problems.length ? 'all changes present' : 'MISMATCH'}; other fields ${untouched ? 'unchanged' : 'CHANGED'}`);
  if (remaining.ops.length || remaining.problems.length || !untouched) throw new Error('read-back verification failed — compare with the backup');
  return { written: true, sha, ops: plan.ops, backup };
}

if (require.main === module) {
  (async () => {
    const args = parseArgs(process.argv.slice(2));
    const { tryGetFirestore } = require('./firebase-admin-init.cjs');
    const db = tryGetFirestore();
    if (!db) throw new Error('no Firebase credentials');
    const { FieldValue } = require('firebase-admin/firestore');
    const { verifyFirestoreProject } = require('./lib/firestore-project-guard.cjs');
    await run({ args, db, FieldValue, verifyProject: verifyFirestoreProject });
    await db.terminate();
  })().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
}

module.exports = { COLLECTION, CORRECTIONS, VERIFIED_FIELDS, buildPlan, planSha256, updateFor, parseArgs, run };
