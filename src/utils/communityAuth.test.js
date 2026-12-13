import {
  communityAuthEnabled, isEmailLinkCallback, emailLinkContinueUrl, cleanCallbackUrl, isValidEmail, rememberEmail, recallEmail,
  forgetEmail, authErrorMessage, pilotStatus, EMAIL_STORAGE_KEY, EMAIL_STORAGE_TTL_MS, CALLBACK_PARAM,
} from './communityAuth';
import { createCommunityAuthClient } from '../auth/communityAuthClient';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const LINK = 'https://preview.example.vercel.app/?cv_community_signin=1&apiKey=AIzaFAKE&oobCode=abc123&mode=signIn&lang=en';

test('sign-in is off in production unless both preview flags are exactly "true"; on in development', () => {
  expect(communityAuthEnabled({ NODE_ENV: 'production' })).toBe(false);
  expect(communityAuthEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: 'true' })).toBe(false);
  expect(communityAuthEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_AUTH: 'true' })).toBe(false);
  expect(communityAuthEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: 'true', REACT_APP_CA_COMMUNITY_AUTH: '1' })).toBe(false);
  expect(communityAuthEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: 'true', REACT_APP_CA_COMMUNITY_AUTH: 'true' })).toBe(true);
  expect(communityAuthEnabled({ NODE_ENV: 'development' })).toBe(true);
  expect(communityAuthEnabled({ NODE_ENV: 'test' })).toBe(false);
});

test('email-link URLs: detection, continue URL on the same page, and removal of the one-time parameters', () => {
  expect(isEmailLinkCallback(LINK)).toBe(true);
  expect(isEmailLinkCallback('https://x.test/?mode=signIn')).toBe(false);
  expect(isEmailLinkCallback('https://x.test/?oobCode=1&mode=resetPassword')).toBe(false);
  expect(isEmailLinkCallback('not a url')).toBe(false);
  expect(emailLinkContinueUrl('https://preview.example.vercel.app/some/path?x=1#h')).toBe(`https://preview.example.vercel.app/some/path?${CALLBACK_PARAM}=1`);
  expect(cleanCallbackUrl(`${LINK}&keep=yes#top`)).toBe('/?keep=yes#top');
  expect(cleanCallbackUrl(LINK)).toBe('/');
});

test('the email address is kept for at most one hour, only until the link is used', () => {
  const s = memoryStorage();
  rememberEmail(s, ' person@example.ca ', 1000);
  expect(recallEmail(s, 1000 + EMAIL_STORAGE_TTL_MS)).toBe('person@example.ca');
  expect(recallEmail(s, 1001 + EMAIL_STORAGE_TTL_MS)).toBeNull();
  expect(s.m.has(EMAIL_STORAGE_KEY)).toBe(false); // expired value removed
  rememberEmail(s, 'person@example.ca', 5);
  forgetEmail(s);
  expect(recallEmail(s, 5)).toBeNull();
  s.setItem(EMAIL_STORAGE_KEY, '{broken');
  expect(recallEmail(s)).toBeNull();
  expect(isValidEmail('a@b.ca')).toBe(true);
  expect(isValidEmail('a@b')).toBe(false);
});

test('errors become short messages; raw codes are never shown', () => {
  expect(authErrorMessage({ code: 'auth/expired-action-code' })).toMatch(/expired/);
  expect(authErrorMessage({ code: 'auth/popup-blocked' })).toMatch(/blocked/);
  expect(authErrorMessage({ code: 'auth/operation-not-allowed' })).toMatch(/not turned on/);
  expect(authErrorMessage({ code: 'auth/something-new' })).not.toMatch(/auth\//);
  expect(authErrorMessage(null)).toMatch(/Try again/);
});

test('pilot status is display only: invitation needs a verified email and the server-granted claim', () => {
  expect(pilotStatus(null)).toBe('signed-out');
  expect(pilotStatus({ emailVerified: false }, { cv_pilot: true })).toBe('unverified');
  expect(pilotStatus({ emailVerified: true }, {})).toBe('awaiting-invitation');
  expect(pilotStatus({ emailVerified: true }, { cv_pilot: 'true' })).toBe('awaiting-invitation');
  expect(pilotStatus({ emailVerified: true }, { cv_pilot: true })).toBe('pilot-member');
});

describe('auth client (fake SDK)', () => {
  const fakeSdk = () => {
    const calls = [];
    class GoogleAuthProvider { setCustomParameters(p) { this.params = p; } }
    const m = {
      GoogleAuthProvider,
      onAuthStateChanged: (auth, cb) => { calls.push(['onAuthStateChanged']); cb(null); return () => {}; },
      signInWithPopup: async (auth, p) => { calls.push(['popup', p.params]); return { user: {} }; },
      sendSignInLinkToEmail: async (auth, email, settings) => { calls.push(['send', email, settings]); },
      isSignInWithEmailLink: (auth, href) => href === LINK,
      signInWithEmailLink: async (auth, email, href) => { calls.push(['complete', email, href]); if (email === 'bad@example.ca') throw Object.assign(new Error('x'), { code: 'auth/invalid-action-code' }); return {}; },
      signOut: async () => { calls.push(['signOut']); },
    };
    const load = jest.fn(async () => ({ m, auth: {} }));
    return { calls, load };
  };

  test('the SDK is loaded on first use only', async () => {
    const { load } = fakeSdk();
    const client = createCommunityAuthClient({ load, storage: memoryStorage(), location: { href: 'https://p.test/' } });
    expect(load).not.toHaveBeenCalled();
    await client.signOut();
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('Google uses the account chooser; the email link returns to this page and is completed in the app', async () => {
    const { calls, load } = fakeSdk();
    const storage = memoryStorage();
    const client = createCommunityAuthClient({ load, storage, location: { href: 'https://p.test/app?x=1' } });
    await client.signInWithGoogle();
    expect(calls[0]).toEqual(['popup', { prompt: 'select_account' }]);
    await client.sendEmailLink(' person@example.ca ');
    expect(calls[1]).toEqual(['send', 'person@example.ca', { url: `https://p.test/app?${CALLBACK_PARAM}=1`, handleCodeInApp: true }]);
    expect(recallEmail(storage)).toBe('person@example.ca');
    expect(await client.isSignInLink(LINK)).toBe(true);
    await client.completeEmailLink('person@example.ca', LINK);
    expect(recallEmail(storage)).toBeNull();
  });

  test('a failed email-link sign-in still removes the stored address', async () => {
    const { load } = fakeSdk();
    const storage = memoryStorage();
    const client = createCommunityAuthClient({ load, storage, location: { href: 'https://p.test/' } });
    rememberEmail(storage, 'bad@example.ca');
    await expect(client.completeEmailLink('bad@example.ca', LINK)).rejects.toMatchObject({ code: 'auth/invalid-action-code' });
    expect(storage.m.has(EMAIL_STORAGE_KEY)).toBe(false);
  });
});
