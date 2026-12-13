'use strict';
/**
 * Server-side validation of community submissions. The browser form checks the same rules for convenience only.
 */
const { KINDS, TOPICS, ADDRESSEES, LIMITS } = require('./constants.cjs');
const { sha256Hex } = require('./crypto.cjs');

// C0/C1 control characters except tab and newline, plus bidi overrides and zero-width characters that can disguise text.
const BAD_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g;

/** NFC, unsafe characters removed, line endings unified, spaces collapsed, at most two consecutive line breaks. */
function normalizeText(value, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  let s = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(BAD_CHARS, '');
  if (multiline) {
    s = s.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n');
  } else {
    s = s.replace(/\s+/g, ' ');
  }
  return s.trim();
}

/** Length in user-perceived characters (code points), as people count them. */
const charLength = (s) => [...s].length;

const FIELDS = Object.freeze(['kind', 'title', 'description', 'topic', 'addressee', 'requestedAction']);

/**
 * Validates and normalises a submission. Returns { ok: true, value } or { ok: false, errors } where errors maps a field to
 * a short message. Unknown fields are refused, so nothing unexpected is ever stored.
 */
function validateSubmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: { body: 'Expected a JSON object.' } };
  const unknown = Object.keys(input).filter((k) => !FIELDS.includes(k));
  if (unknown.length) return { ok: false, errors: { body: `Unexpected field: ${unknown.slice(0, 3).join(', ')}` } };

  const errors = {};
  const kind = input.kind;
  if (!KINDS.includes(kind)) return { ok: false, errors: { kind: 'Choose a question or a petition.' } };

  const value = {
    kind,
    title: normalizeText(input.title),
    description: normalizeText(input.description, { multiline: true }),
    topic: typeof input.topic === 'string' ? input.topic : '',
    addressee: null,
    requestedAction: null,
  };
  const check = (k, name) => {
    const n = charLength(value[k]);
    const { min, max } = LIMITS[k];
    if (n < min) errors[k] = `${name} needs at least ${min} characters.`;
    else if (n > max) errors[k] = `${name} can have at most ${max} characters.`;
  };
  check('title', kind === 'question' ? 'The question' : 'The title');
  check('description', 'The description');
  if (!TOPICS.includes(value.topic)) errors.topic = 'Choose a topic.';

  if (kind === 'petition') {
    value.addressee = typeof input.addressee === 'string' ? input.addressee : '';
    value.requestedAction = normalizeText(input.requestedAction, { multiline: true });
    if (!ADDRESSEES.includes(value.addressee)) errors.addressee = 'Choose who the petition is addressed to.';
    check('requestedAction', 'The requested action');
  } else if ((input.addressee !== undefined && input.addressee !== null && input.addressee !== '')
    || (input.requestedAction !== undefined && input.requestedAction !== null && input.requestedAction !== '')) {
    errors.body = 'A question has no addressee or requested action.';
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/** Idempotency key chosen by the browser for one draft: 16–128 characters of [A-Za-z0-9_-] (a UUID fits). */
const IDEMPOTENCY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const isValidIdempotencyKey = (k) => typeof k === 'string' && IDEMPOTENCY_RE.test(k);

/** Stable fingerprint of a validated submission, to tell a retry (same content) from a reused key (different content). */
function submissionFingerprint(value) {
  return sha256Hex(JSON.stringify(FIELDS.map((k) => [k, value[k] === undefined ? null : value[k]])));
}

/** Document id of a submission: derived from the account and the key, so a retry can only ever find its own record. */
const submissionId = (uid, idempotencyKey) => sha256Hex(`submission\n${uid}\n${idempotencyKey}`).slice(0, 40);

module.exports = { normalizeText, charLength, validateSubmission, isValidIdempotencyKey, submissionFingerprint, submissionId };
