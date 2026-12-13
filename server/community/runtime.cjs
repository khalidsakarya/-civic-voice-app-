'use strict';
/**
 * Runtime dependencies of the community API, created once per function instance.
 *
 * Environment (Vercel, Preview branch scope only until Production is approved):
 * - CV_COMMUNITY_API_ENABLED='true'          kill switch; anything else answers 503.
 * - CV_FIREBASE_ADMIN_CLIENT_EMAIL           dedicated, least-privilege service account of civic-voice-5ea94.
 * - CV_FIREBASE_ADMIN_PRIVATE_KEY            its private key (Sensitive); "\n" sequences are accepted.
 * - CV_COMMUNITY_INVITE_HMAC_KEY             invitation HMAC secret, at least 32 bytes ("base64:…", "hex:…" or raw).
 * - CV_COMMUNITY_SCREENING_PROVIDER          optional, default 'manual'.
 * - CV_COMMUNITY_REQUIRE_APP_CHECK='true'    optional; refuse requests without a valid App Check token.
 *
 * Always refuses to run on a Vercel Production deployment (VERCEL_ENV or VERCEL_TARGET_ENV 'production'). There is no
 * environment-variable override: enabling Production needs a reviewed code change, not just a dashboard setting.
 * In emulator tests (FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST set) no service account is needed.
 */
const { ApiError } = require('./http.cjs');
const { decodeHmacKey } = require('./crypto.cjs');
const { getScreener } = require('./screening.cjs');
const { PROJECT_ID } = require('./constants.cjs');

const APP_NAME = 'cv-community-api';
let cached = null;

function notAvailable(reason) {
  console.error(`[community-api] not available: ${reason}`);
  const err = new ApiError(503, 'not_available', 'Community participation is not available right now.');
  err.reason = reason; // server-side only; never sent to the browser
  return err;
}

function createDeps(env = process.env) {
  if (env.CV_COMMUNITY_API_ENABLED !== 'true') throw notAvailable('CV_COMMUNITY_API_ENABLED is not true');
  if (env.VERCEL_ENV === 'production' || env.VERCEL_TARGET_ENV === 'production') throw notAvailable('production deployments are not enabled');

  let hmacKey;
  try { hmacKey = decodeHmacKey(env.CV_COMMUNITY_INVITE_HMAC_KEY); } catch (err) { throw notAvailable(err.message); }

  const emulated = !!(env.FIRESTORE_EMULATOR_HOST && env.FIREBASE_AUTH_EMULATOR_HOST);
  const admin = require('firebase-admin');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  const { getAppCheck } = require('firebase-admin/app-check');

  let app = admin.apps.find((a) => a && a.name === APP_NAME);
  if (!app) {
    if (emulated) {
      app = admin.initializeApp({ projectId: env.GCLOUD_PROJECT || 'demo-civic-community' }, APP_NAME);
    } else {
      const clientEmail = env.CV_FIREBASE_ADMIN_CLIENT_EMAIL;
      const privateKey = (env.CV_FIREBASE_ADMIN_PRIVATE_KEY || '').replace(/\\n/g, '\n');
      if (!clientEmail || !privateKey.includes('PRIVATE KEY')) throw notAvailable('service account is not configured');
      if (!clientEmail.endsWith(`@${PROJECT_ID}.iam.gserviceaccount.com`)) throw notAvailable('service account is not from the Civic Voice project');
      app = admin.initializeApp({ credential: admin.credential.cert({ projectId: PROJECT_ID, clientEmail, privateKey }), projectId: PROJECT_ID }, APP_NAME);
    }
  }

  let screener;
  try { screener = getScreener(env); } catch (err) { throw notAvailable(err.message); }

  return {
    db: getFirestore(app),
    auth: getAuth(app),
    appCheck: getAppCheck(app),
    hmacKey,
    screener,
    requireAppCheck: env.CV_COMMUNITY_REQUIRE_APP_CHECK === 'true',
    now: () => Date.now(),
  };
}

/** Cached per instance; a failed start is not cached, so fixing the environment takes effect on the next request. */
async function getDeps() {
  if (!cached) cached = createDeps(process.env);
  return cached;
}

/** Tests only. */
function setDepsForTests(deps) { cached = deps; }

module.exports = { getDeps, createDeps, setDepsForTests };
