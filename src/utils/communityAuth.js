/**
 * Civic Voice community sign-in (Canada, Stage 1): helpers with no Firebase dependency.
 *
 * Signing in identifies a person; it does not by itself let anyone take part. Participation (submissions, reactions,
 * reports; later stages) will be allowed only by the server, after it verifies the Firebase ID token, a verified email and
 * an invitation recorded server-side. Everything the browser shows about pilot access is for display only.
 * See docs/community-auth.md.
 */
import { communityPreviewEnabled } from './communityPetitions';

/**
 * Sign-in is available only where the Community preview is, and outside development only when
 * REACT_APP_CA_COMMUNITY_AUTH is exactly 'true' (set for a Vercel Preview branch, never for Production until approved).
 * When off, the Firebase Auth SDK is never loaded.
 */
export function communityAuthEnabled(env = process.env) {
  if (!communityPreviewEnabled(env)) return false;
  return env.NODE_ENV === 'development' || env.REACT_APP_CA_COMMUNITY_AUTH === 'true';
}

/**
 * Stage 2 participation (joining with an invitation, submitting for review) appears only where sign-in is enabled and
 * REACT_APP_CA_COMMUNITY_SUBMIT is exactly 'true' (a Vercel Preview branch until approved). Showing the form allows
 * nothing by itself: the server checks the invitation, the membership and the limits on every request.
 */
export function communitySubmitEnabled(env = process.env) {
  return communityAuthEnabled(env) && env.REACT_APP_CA_COMMUNITY_SUBMIT === 'true';
}

/** Version of the pilot eligibility wording (18+ and community rules); the server will record it with the acknowledgement. */
export const ELIGIBILITY_VERSION = 'pilot-2026-12';
export const MIN_AGE = 18;

/** Query parameter added to the continue URL of an email link, so the app opens the Community tab on return. */
export const CALLBACK_PARAM = 'cv_community_signin';
const LINK_PARAMS = ['apiKey', 'oobCode', 'mode', 'lang', 'continueUrl', 'tenantId', CALLBACK_PARAM];

/** True when the page was opened from a sign-in email link (cheap check; the SDK confirms it before use). */
export function isEmailLinkCallback(href) {
  try {
    const u = new URL(href);
    return u.searchParams.get('mode') === 'signIn' && !!u.searchParams.get('oobCode');
  } catch (_) {
    return false;
  }
}

/** Where the email link returns: this page (origin and path), marked so the Community tab opens. */
export function emailLinkContinueUrl(href) {
  const u = new URL(href);
  return `${u.origin}${u.pathname}?${CALLBACK_PARAM}=1`;
}

/** The current address without the one-time sign-in parameters, for history.replaceState after completion. */
export function cleanCallbackUrl(href) {
  const u = new URL(href);
  LINK_PARAMS.forEach((p) => u.searchParams.delete(p));
  const q = u.searchParams.toString();
  return `${u.pathname}${q ? `?${q}` : ''}${u.hash}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isValidEmail = (email) => typeof email === 'string' && email.length <= 254 && EMAIL_RE.test(email.trim());

/**
 * The email address is kept in this browser only between sending the link and opening it (Firebase's recommended
 * pattern, so the same device does not ask again), for at most one hour, and removed as soon as sign-in completes or fails.
 */
export const EMAIL_STORAGE_KEY = 'cv_community_signin_email';
export const EMAIL_STORAGE_TTL_MS = 60 * 60 * 1000;

export function rememberEmail(storage, email, now = Date.now()) {
  try { storage.setItem(EMAIL_STORAGE_KEY, JSON.stringify({ email: email.trim(), at: now })); } catch (_) { /* storage unavailable: the user retypes it */ }
}

export function recallEmail(storage, now = Date.now()) {
  try {
    const v = JSON.parse(storage.getItem(EMAIL_STORAGE_KEY) || 'null');
    if (v && isValidEmail(v.email) && Number.isFinite(v.at) && now - v.at >= 0 && now - v.at <= EMAIL_STORAGE_TTL_MS) return v.email;
    if (v) storage.removeItem(EMAIL_STORAGE_KEY);
  } catch (_) { /* unreadable: ask again */ }
  return null;
}

export function forgetEmail(storage) {
  try { storage.removeItem(EMAIL_STORAGE_KEY); } catch (_) { /* nothing stored */ }
}

const MESSAGES = {
  'auth/popup-closed-by-user': 'The Google window was closed before signing in finished.',
  'auth/cancelled-popup-request': 'The Google window was closed before signing in finished.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site, or use an email link.',
  'auth/invalid-email': 'That email address does not look right.',
  'auth/missing-email': 'Enter your email address.',
  'auth/invalid-action-code': 'This sign-in link is invalid or has already been used. Request a new one.',
  'auth/expired-action-code': 'This sign-in link has expired. Request a new one.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/network-request-failed': 'Network problem. Check your connection and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not turned on yet for Civic Voice.',
  'auth/unauthorized-domain': 'Sign-in is not available on this web address yet.',
  'auth/unauthorized-continue-uri': 'Sign-in links are not available on this web address yet.',
  'auth/account-exists-with-different-credential': 'This email already uses another sign-in method. Use that method instead.',
};

/** A short, non-technical message for an Auth error; the raw code is never shown. */
export function authErrorMessage(err) {
  return MESSAGES[err && err.code] || 'Sign-in did not work. Try again in a moment.';
}

/**
 * What the Community tab shows about the signed-in person. DISPLAY ONLY: the claim comes from the person's own ID token,
 * and the server re-verifies everything before allowing any participation.
 * - signed-out: no user
 * - unverified: email not verified (cannot be invited)
 * - awaiting-invitation: signed in, no confirmed pilot invitation
 * - pilot-member: the server has granted the cv_pilot claim
 */
export function pilotStatus(user, claims = {}) {
  if (!user) return 'signed-out';
  if (!user.emailVerified) return 'unverified';
  return claims && claims.cv_pilot === true ? 'pilot-member' : 'awaiting-invitation';
}
