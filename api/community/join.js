/**
 * POST /api/community/join — join the Civic Voice community pilot (Canada) with a server-verified invitation.
 * Headers: Authorization: Bearer <Firebase ID token>. Body: { age_ack: true, rules_ack: true, eligibility_version }.
 * See server/community/membership.cjs and docs/community-stage2.md.
 */
const { route, jsonBody } = require('../../server/community/http.cjs');
const { getDeps } = require('../../server/community/runtime.cjs');
const { authenticate } = require('../../server/community/auth.cjs');
const { join } = require('../../server/community/membership.cjs');

module.exports = route(['POST'], async (req, deps) => {
  const ctx = await authenticate(req, deps);
  return join(deps, ctx, jsonBody(req));
}, { getDeps });
