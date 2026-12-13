/**
 * POST /api/community/submit — send a public question or community petition for review (never published directly).
 * Headers: Authorization: Bearer <Firebase ID token>, Idempotency-Key: <16–128 chars>. Body: the draft fields.
 * See server/community/submissions.cjs and docs/community-stage2.md.
 */
const { route, jsonBody } = require('../../server/community/http.cjs');
const { getDeps } = require('../../server/community/runtime.cjs');
const { authenticate } = require('../../server/community/auth.cjs');
const { submit } = require('../../server/community/submissions.cjs');

module.exports = route(['POST'], async (req, deps) => {
  const ctx = await authenticate(req, deps);
  return submit(deps, ctx, req.headers['idempotency-key'], jsonBody(req));
}, { getDeps });
