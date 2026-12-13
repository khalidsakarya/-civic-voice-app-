'use strict';
/** Small HTTP helpers for the community API (Vercel Node functions). */

class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const MAX_BODY_BYTES = 16 * 1024;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

/** The JSON body (Vercel parses application/json into req.body). Refuses other types and oversized bodies. */
function jsonBody(req) {
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (!type.startsWith('application/json')) throw new ApiError(415, 'unsupported_media_type', 'Send JSON.');
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { throw new ApiError(400, 'invalid_json', 'The request body is not valid JSON.'); }
  }
  if (body === undefined || body === null) body = {};
  if (JSON.stringify(body).length > MAX_BODY_BYTES) throw new ApiError(413, 'too_large', 'The request is too large.');
  return body;
}

/**
 * Wraps a handler: method check, then JSON responses for ApiError, and a generic 500 for anything else (details go to the
 * function log only, without tokens or request bodies).
 */
function route(methods, handler, { getDeps }) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', methods.join(', '));
        throw new ApiError(405, 'method_not_allowed', 'Method not allowed.');
      }
      const deps = await getDeps();
      const out = await handler(req, deps);
      sendJson(res, out.status || 200, out.body);
    } catch (err) {
      if (err instanceof ApiError) {
        sendJson(res, err.status, { error: { code: err.code, message: err.message, ...err.extra } });
      } else {
        console.error('[community-api] unexpected error:', err && err.code ? err.code : '', err && err.message ? err.message : err);
        sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong. Try again in a moment.' } });
      }
    }
  };
}

module.exports = { ApiError, sendJson, jsonBody, route, MAX_BODY_BYTES };
