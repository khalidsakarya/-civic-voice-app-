'use strict';
/**
 * Civic Voice community pilot (Canada), Stage 2: values shared by the server API and the founder tool.
 *
 * The topic, addressee and length lists mirror src/utils/communityPetitions.js (the browser form). The server never trusts
 * the browser's checks: it validates everything again with these values. server/community/__tests__/unit.test.cjs checks
 * that both lists stay identical.
 */

const PROJECT_ID = 'civic-voice-5ea94';

/** Version of the eligibility wording (18+ and community rules). Must match src/utils/communityAuth.js. */
const ELIGIBILITY_VERSION = 'pilot-2026-12';

const KINDS = Object.freeze(['question', 'petition']);

const TOPICS = Object.freeze([
  'Health', 'Housing', 'Cost of living', 'Economy and jobs', 'Environment and climate', 'Education', 'Immigration',
  'Indigenous affairs', 'Justice and public safety', 'Transportation and infrastructure', 'Democracy and government', 'Other',
]);

const ADDRESSEES = Object.freeze(['Government of Canada', 'House of Commons', 'A federal department or agency', 'Other']);

const LIMITS = Object.freeze({
  title: Object.freeze({ min: 10, max: 120 }),
  description: Object.freeze({ min: 30, max: 2000 }),
  requestedAction: Object.freeze({ min: 15, max: 500 }),
});

/** At most 3 submissions per account in any rolling 24 hours (server-enforced, in the same transaction as the write). */
const SUBMISSION_RATE = Object.freeze({ max: 3, windowMs: 24 * 60 * 60 * 1000 });

/** Invitations: single use, and must expire within this many days of being recorded. */
const INVITE_MAX_DAYS = 60;

const COLLECTIONS = Object.freeze({
  invites: 'community_invites',
  members: 'community_members',
  submissions: 'community_submissions',
  items: 'community_items',
  moderationLog: 'community_moderation_log',
  rateLimits: 'community_rate_limits',
});

/** Membership status. Only 'active' may take part; the membership record is the source of truth, not the claim. */
const MEMBER_STATUS = Object.freeze({ active: 'active', suspended: 'suspended', revoked: 'revoked' });

/**
 * Submission status:
 * - pending_screening: saved, automated screening not finished (the founder can still review it);
 * - pending_review: screened, waiting for the founder;
 * - approved: published as community_items/{same id};
 * - declined: not published.
 */
const SUBMISSION_STATUS = Object.freeze({
  pendingScreening: 'pending_screening', pendingReview: 'pending_review', approved: 'approved', declined: 'declined',
});

/** The custom claim the browser reads for display. Never used by the server to allow anything. */
const PILOT_CLAIM = 'cv_pilot';

module.exports = {
  PROJECT_ID, ELIGIBILITY_VERSION, KINDS, TOPICS, ADDRESSEES, LIMITS, SUBMISSION_RATE, INVITE_MAX_DAYS, COLLECTIONS,
  MEMBER_STATUS, SUBMISSION_STATUS, PILOT_CLAIM,
};
