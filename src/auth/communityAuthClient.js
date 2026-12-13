/**
 * Firebase Authentication for the Community tab (Stage 1). The Auth SDK is imported on first use only, so it is never
 * downloaded or initialized where community sign-in is off (see communityAuthEnabled). Reusable by later stages, which
 * will send getIdToken() to the server for every participation request.
 *
 * Methods: Google (pop-up) and passwordless email link. No passwords, no anonymous accounts.
 */
import app from '../firebase';
import { emailLinkContinueUrl, rememberEmail, forgetEmail } from '../utils/communityAuth';

let loaded = null;

async function sdk() {
  if (!loaded) {
    loaded = import('firebase/auth').then((m) => {
      const auth = m.getAuth(app);
      auth.useDeviceLanguage(); // sign-in emails and Google pages in the browser's language
      return { m, auth };
    });
  }
  return loaded;
}

const defaultStorage = () => (typeof window !== 'undefined' ? window.localStorage : null);

export function createCommunityAuthClient({ load = sdk, storage = defaultStorage(), location = typeof window !== 'undefined' ? window.location : null } = {}) {
  return {
    /** Calls cb(user or null) now and on every change; returns an unsubscribe function. */
    async onUserChanged(cb) {
      const { m, auth } = await load();
      return m.onAuthStateChanged(auth, cb);
    },

    /** Claims from the user's own ID token (display only; the server verifies tokens itself). */
    async claims(user) {
      const r = await user.getIdTokenResult();
      return r.claims || {};
    },

    async signInWithGoogle() {
      const { m, auth } = await load();
      const provider = new m.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return m.signInWithPopup(auth, provider);
    },

    /** Sends a one-time sign-in link that returns to this page. */
    async sendEmailLink(email) {
      const { m, auth } = await load();
      await m.sendSignInLinkToEmail(auth, email.trim(), { url: emailLinkContinueUrl(location.href), handleCodeInApp: true });
      if (storage) rememberEmail(storage, email);
    },

    async isSignInLink(href) {
      const { m, auth } = await load();
      return m.isSignInWithEmailLink(auth, href);
    },

    /** Completes an email-link sign-in; the stored address is removed whether it succeeds or fails. */
    async completeEmailLink(email, href) {
      const { m, auth } = await load();
      try {
        return await m.signInWithEmailLink(auth, email.trim(), href);
      } finally {
        if (storage) forgetEmail(storage);
      }
    },

    /** The signed-in person's ID token for the community API (forceRefresh after the server changes their claims). */
    async getIdToken(forceRefresh = false) {
      const { auth } = await load();
      if (!auth.currentUser) return null;
      return auth.currentUser.getIdToken(forceRefresh);
    },

    async signOut() {
      const { m, auth } = await load();
      return m.signOut(auth);
    },
  };
}
