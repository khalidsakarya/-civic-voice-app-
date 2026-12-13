import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createCommunityAuthClient } from '../auth/communityAuthClient';
import {
  authErrorMessage, cleanCallbackUrl, isEmailLinkCallback, isValidEmail, pilotStatus, recallEmail, ELIGIBILITY_VERSION, MIN_AGE,
} from '../utils/communityAuth';

const btn = 'text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60 disabled:cursor-not-allowed';
const btnPrimary = `${btn} bg-violet-700 hover:bg-violet-800 text-white`;
const btnSecondary = `${btn} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
const inputCls = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white w-full max-w-sm';

const STATUS_TEXT = {
  unverified: 'Your email address is not verified, so pilot access cannot be confirmed.',
  'awaiting-invitation': 'Pilot access: not confirmed. Taking part will need an invitation that Civic Voice confirms on its server.',
  'pilot-member': 'Pilot access: invitation confirmed.',
};

function EmailForm({ label, submitLabel, busy, onSubmit, testid }) {
  const [email, setEmail] = useState('');
  const [tried, setTried] = useState(false);
  const bad = tried && !isValidEmail(email);
  return (
    <form className="flex flex-col gap-2" noValidate data-testid={testid}
      onSubmit={(ev) => { ev.preventDefault(); setTried(true); if (isValidEmail(email)) onSubmit(email.trim()); }}>
      <label htmlFor={`${testid}-email`} className="text-sm font-medium text-gray-800">{label}</label>
      <input id={`${testid}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
        aria-invalid={bad || undefined} aria-describedby={bad ? `${testid}-err` : undefined} className={inputCls} data-testid={`${testid}-input`} />
      {bad && <span id={`${testid}-err`} className="text-xs text-red-700">Enter a valid email address.</span>}
      <div><button type="submit" disabled={busy} className={btnSecondary} data-testid={`${testid}-submit`}>{submitLabel}</button></div>
    </form>
  );
}

/**
 * Sign-in panel of the Community tab (Stage 1): Google or a passwordless email link, sign-out, and the pilot's 18+
 * acknowledgement. Signing in does not let anyone submit, react or report: those features do not exist yet, and later
 * they will be allowed only after the server verifies the invitation. Nothing here is written to Firestore.
 */
export default function CommunityAccount({ client: clientProp = null, location = window.location, history = window.history, storage = window.localStorage }) {
  const client = useMemo(() => clientProp || createCommunityAuthClient(), [clientProp]);
  const [user, setUser] = useState(undefined); // undefined while loading
  const [claims, setClaims] = useState({});
  const [phase, setPhase] = useState('idle'); // idle | busy | sent | confirm-email
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [ack, setAck] = useState(false);
  const linkHref = useRef(isEmailLinkCallback(location.href) ? location.href : null);

  useEffect(() => {
    let unsub = () => {};
    let alive = true;
    client.onUserChanged(async (u) => {
      const c = u ? await client.claims(u).catch(() => ({})) : {};
      if (!alive) return;
      setClaims(c); // set with the user, so the status never flashes the wrong state
      setUser(u || null);
      setAck(false);
    }).then((fn) => { unsub = fn; }).catch((err) => { if (alive) { setUser(null); setError(authErrorMessage(err)); } });
    return () => { alive = false; unsub(); };
  }, [client]);

  const finishLink = async (email) => {
    const href = linkHref.current;
    setPhase('busy'); setError('');
    try {
      await client.completeEmailLink(email, href);
      setPhase('idle');
    } catch (err) {
      setError(authErrorMessage(err));
      setPhase('idle');
    } finally {
      linkHref.current = null;
      try { history.replaceState(null, '', cleanCallbackUrl(href)); } catch (_) { /* address bar unchanged */ }
    }
  };

  // Returning from a sign-in email: finish with the address stored on this device, or ask for it.
  useEffect(() => {
    const href = linkHref.current;
    if (!href) return;
    client.isSignInLink(href).then((ok) => {
      if (!ok) { linkHref.current = null; return; }
      const email = recallEmail(storage);
      if (email) finishLink(email); else setPhase('confirm-email');
    }).catch((err) => setError(authErrorMessage(err)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn) => async (...args) => {
    setPhase('busy'); setError('');
    try { await fn(...args); } catch (err) { setError(authErrorMessage(err)); setPhase('idle'); }
  };
  const google = run(async () => { await client.signInWithGoogle(); setPhase('idle'); });
  const sendLink = run(async (email) => { await client.sendEmailLink(email); setSentTo(email); setPhase('sent'); });
  const signOut = run(async () => { await client.signOut(); setPhase('idle'); });

  const status = pilotStatus(user, claims);
  const busy = phase === 'busy';

  return (
    <section className="bg-white border border-violet-200 rounded-lg p-4 mb-4" aria-labelledby="ca-com-account-h" data-testid="ca-com-account">
      <h2 id="ca-com-account-h" className="text-sm font-semibold text-gray-900">Pilot account</h2>
      <p className="text-xs text-gray-600 mt-1">
        You can read everything without an account. Signing in will be needed only to submit, react or report once the
        invitation-only pilot for people {MIN_AGE} and over opens. In this preview, signing in does nothing else.
      </p>
      {error && <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded p-2 mt-3" role="alert" data-testid="ca-com-auth-error">{error}</p>}

      {user === undefined && <p className="text-sm text-gray-600 mt-3" data-testid="ca-com-auth-loading">Checking sign-in…</p>}

      {user === null && phase === 'confirm-email' && (
        <div className="mt-3" data-testid="ca-com-auth-confirm">
          <p className="text-sm text-gray-700 mb-2">To finish signing in on this device, confirm the email address the link was sent to.</p>
          <EmailForm label="Email address" submitLabel="Finish signing in" busy={busy} onSubmit={finishLink} testid="ca-com-confirm" />
        </div>
      )}

      {user === null && phase === 'sent' && (
        <p className="text-sm text-gray-800 bg-violet-50 border border-violet-200 rounded p-3 mt-3" role="status" data-testid="ca-com-auth-sent">
          Check your inbox at <strong>{sentTo}</strong> and open the link on this device. It works once and expires.
          <button type="button" className="block text-xs text-blue-700 underline mt-1" onClick={() => setPhase('idle')}>Use a different address</button>
        </p>
      )}

      {user === null && (phase === 'idle' || phase === 'busy') && (
        <div className="mt-3 space-y-3" data-testid="ca-com-auth-signed-out">
          <button type="button" onClick={google} disabled={busy} className={btnPrimary} data-testid="ca-com-auth-google">Continue with Google</button>
          <EmailForm label="Or get a sign-in link by email (no password)" submitLabel="Email me a sign-in link" busy={busy} onSubmit={sendLink} testid="ca-com-link" />
          <p className="text-[11px] text-gray-500">
            Signing in creates a Civic Voice account with Google Firebase Authentication: your email address and, with Google, your
            name and profile picture. It is used only to identify you. Civic Voice does not ask for your date of birth.
          </p>
        </div>
      )}

      {user && (
        <div className="mt-3 space-y-3" data-testid="ca-com-auth-signed-in">
          <p className="text-sm text-gray-800">Signed in as <strong data-testid="ca-com-auth-email">{user.email || 'your account'}</strong></p>
          <p className={`text-sm rounded p-2 border ${status === 'pilot-member' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-gray-50 border-gray-200 text-gray-800'}`} data-testid="ca-com-auth-status" data-status={status}>
            {STATUS_TEXT[status]}
          </p>
          <fieldset className="border border-gray-200 rounded p-3" data-testid="ca-com-eligibility">
            <legend className="text-sm font-medium text-gray-900 px-1">Pilot eligibility</legend>
            <label className="flex items-start gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" data-testid="ca-com-eligibility-ack" />
              <span>I confirm that I am {MIN_AGE} or older and that I will follow the community rules.</span>
            </label>
            <p className="text-xs text-gray-600 mt-2" data-testid="ca-com-eligibility-note">
              {ack ? 'Thank you. ' : ''}This is a self-declaration: Civic Voice does not ask for your date of birth or check ID. In this
              preview it is not saved; when invitations open, it will be recorded with your invitation (wording {ELIGIBILITY_VERSION}).
            </p>
          </fieldset>
          <button type="button" onClick={signOut} disabled={busy} className={btnSecondary} data-testid="ca-com-auth-signout">Sign out</button>
        </div>
      )}
    </section>
  );
}
