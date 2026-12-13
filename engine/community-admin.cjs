#!/usr/bin/env node
'use strict';
/**
 * Founder-only tool for the Civic Voice community pilot (Canada). Runs locally with the engine's Admin credentials;
 * nothing here is reachable from the web.
 *
 * Changes are two steps: run a command without --approve-plan to see the plan and its sha256 (nothing is written), then
 * run the same command with --approve-plan=<sha256> to apply it. The plan is recomputed and must match.
 *
 *   node engine/community-admin.cjs invite --email=<address> --expires=YYYY-MM-DD [--approve-plan=<sha256>]
 *   node engine/community-admin.cjs revoke-invite --email=<address> [--approve-plan=<sha256>]
 *   node engine/community-admin.cjs suspend|reinstate|revoke --uid=<uid> --reason="<text>" [--approve-plan=<sha256>]
 *   node engine/community-admin.cjs approve --id=<submission id> --note="<private note>" [--approve-plan=<sha256>]
 *   node engine/community-admin.cjs decline --id=<submission id> --note="<private note>" [--public-note="<shown to author>"] [--approve-plan=<sha256>]
 *   node engine/community-admin.cjs list-invites | list-members | review-queue        (read only)
 *   node engine/community-admin.cjs sync-claims --uid=<uid>                            (repairs the display claim only)
 *
 * Needs CV_COMMUNITY_INVITE_HMAC_KEY (the same secret as the Vercel API) in the environment or a loaded .env file.
 * Invitations store only HMAC-SHA-256(email); this tool never prints an address in full.
 * Refuses any project other than civic-voice-5ea94, except the local emulators (FIRESTORE_EMULATOR_HOST and
 * FIREBASE_AUTH_EMULATOR_HOST set).
 */
const ops = require('../server/community/admin-ops.cjs');
const { decodeHmacKey } = require('../server/community/crypto.cjs');
const { PROJECT_ID } = require('../server/community/constants.cjs');

const CHANGE_COMMANDS = ['invite', 'revoke-invite', 'suspend', 'reinstate', 'revoke', 'approve', 'decline'];
const READ_COMMANDS = ['list-invites', 'list-members', 'review-queue', 'sync-claims'];
const ARG_NAMES = { email: 'email', expires: 'expires', uid: 'uid', reason: 'reason', id: 'id', note: 'note', 'public-note': 'publicNote', 'approve-plan': 'approvePlan' };

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = {};
  for (const a of rest) {
    const m = /^--([a-z-]+)=(.*)$/s.exec(a);
    if (!m || !ARG_NAMES[m[1]]) throw new Error(`unsupported argument "${a.split('=')[0]}"`);
    args[ARG_NAMES[m[1]]] = m[2];
  }
  return { command, args };
}

function initDeps() {
  const emulated = !!(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const admin = require('firebase-admin');
  if (emulated) {
    if (!admin.apps.length) admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-civic-community' });
  } else {
    const init = require('./firebase-admin-init.cjs');
    if (!init.tryGetFirestore()) throw new Error(`no Admin credentials (${init.describeCredentialSource()})`);
    const project = admin.app().options.projectId || (admin.app().options.credential && admin.app().options.credential.projectId);
    if (project !== PROJECT_ID) throw new Error(`refusing to run against project "${project}"; expected ${PROJECT_ID}`);
  }
  let hmacKey;
  try { hmacKey = decodeHmacKey(process.env.CV_COMMUNITY_INVITE_HMAC_KEY); } catch (err) { throw new Error(`CV_COMMUNITY_INVITE_HMAC_KEY: ${err.message}`); }
  return { db: admin.firestore(), auth: admin.auth(), hmacKey, now: () => Date.now(), emulated };
}

async function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  if (![...CHANGE_COMMANDS, ...READ_COMMANDS].includes(command)) {
    console.log(require('fs').readFileSync(__filename, 'utf8').split('*/')[0]);
    process.exitCode = command ? 2 : 0;
    return;
  }
  const deps = initDeps();
  let out;
  if (command === 'list-invites') out = await ops.listInvites(deps);
  else if (command === 'list-members') out = await ops.listMembers(deps);
  else if (command === 'review-queue') out = await ops.reviewQueue(deps);
  else if (command === 'sync-claims') out = await ops.syncClaims(deps, args.uid);
  else if (args.approvePlan) out = await ops.apply(deps, command, args, args.approvePlan);
  else {
    const p = await ops.plan(deps, command, args);
    out = { dry_run: true, ...p, next: `re-run the same command with --approve-plan=${p.plan_sha256} to apply` };
  }
  console.log(JSON.stringify({ project: deps.emulated ? 'emulator' : PROJECT_ID, command, ...(Array.isArray(out) ? { rows: out } : out) }, null, 2));
}

main().catch((err) => {
  console.error(`community-admin: ${err instanceof ops.OpError ? '' : 'error: '}${err.message}`);
  process.exitCode = 1;
});
