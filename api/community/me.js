/**
 * GET /api/community/me — the signed-in person's pilot membership, their own submissions and their submission allowance.
 * Headers: Authorization: Bearer <Firebase ID token>. See server/community/submissions.cjs.
 */
const { route } = require('../../server/community/http.cjs');
const { getDeps } = require('../../server/community/runtime.cjs');
const { authenticate } = require('../../server/community/auth.cjs');
const { status } = require('../../server/community/submissions.cjs');

module.exports = route(['GET'], async (req, deps) => {
  const ctx = await authenticate(req, deps);
  return status(deps, ctx);
}, { getDeps });
