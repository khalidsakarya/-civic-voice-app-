/**
 * Firebase access for Canadian news reactions.
 *
 * Writes go through a separate Firebase app instance ('cv-news-reactions') with its own Auth state, so an anonymous
 * reaction identity never appears as a Community sign-in and a Community account is never used for reactions. The Auth
 * SDK and that instance load on the first reaction only, and anonymous sign-in happens only then: reading the page
 * signs no one in. Counts are public and read through the app's default Firestore instance.
 */
import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore, runTransaction, doc, increment, serverTimestamp, collection, query, where, documentId, getDocs,
} from 'firebase/firestore';
import app, { db as defaultDb } from '../firebase';
import { submitReaction, fetchReactionCounts } from '../utils/caNewsReactions';

export const REACTIONS_APP_NAME = 'cv-news-reactions';
const writeFs = { runTransaction, doc, increment, serverTimestamp };
const readFs = { collection, query, where, documentId, getDocs };

let loaded = null;
async function sdk() {
  if (!loaded) {
    loaded = import('firebase/auth').then(async (m) => {
      const named = getApps().find((a) => a.name === REACTIONS_APP_NAME) || initializeApp(app.options, REACTIONS_APP_NAME);
      const auth = m.getAuth(named);
      await auth.authStateReady(); // restore this browser's earlier anonymous identity before creating a new one
      return { m, auth, db: getFirestore(named) };
    });
    loaded.catch(() => { loaded = null; });
  }
  return loaded;
}

export function createCaNewsReactionsClient({ load = sdk, readDb = defaultDb } = {}) {
  return {
    /** Cast, switch or retract (same choice again). Signs in anonymously on the first reaction. */
    async react(itemId, choice) {
      const { m, auth, db } = await load();
      const user = auth.currentUser || (await m.signInAnonymously(auth)).user;
      return submitReaction(writeFs, db, { itemId, uid: user.uid, choice });
    },
    /**
     * This browser's anonymous reaction identifier, or null if it has none. Never signs in: viewing the identifier
     * does not create an account.
     */
    async identifier() {
      const { auth } = await load();
      return auth.currentUser ? auth.currentUser.uid : null;
    },
    /** Public counts for the given item ids (zeros where nobody reacted). */
    counts(ids) {
      return fetchReactionCounts(readFs, readDb, ids);
    },
  };
}

let shared = null;
export function caNewsReactionsClient() {
  if (!shared) shared = createCaNewsReactionsClient();
  return shared;
}
