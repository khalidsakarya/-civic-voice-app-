import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCommunityAuthClient } from '../auth/communityAuthClient';
import {
  authErrorMessage, cleanCallbackUrl, isEmailLinkCallback, isValidEmail, pilotStatus, recallEmail, ELIGIBILITY_VERSION, MIN_AGE,
} from '../utils/communityAuth';
import { createCommunityApi, SUBMISSION_STATUS_TEXT } from '../utils/communityApi';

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

const SERVER_STATUS_TEXT = {
  active: 'Pilot access: active. You can send public questions and community petitions for review.',
  suspended: 'Your pilot access is not active. Contact Civic Voice if you think this is a mistake.',
  revoked: 'Your pilot access is not active. Contact Civic Voice if you think this is a mistake.',
  email_mismatch: 'Your pilot access belongs to a different email address. Sign in with the address you were invited with.',
};

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

function MySubmissions({ server }) {
  const left = Math.max(0, server.rate.limit - server.rate.used);
  return (
    <div className="border border-gray-200 rounded p-3" data-testid="ca-com-my-submissions">
      <h3 className="text-sm font-medium text-gray-900">My submissions</h3>
      <p className="text-xs text-gray-600 mt-1" data-testid="ca-com-allowance">
        {left > 0
          ? `You can send ${left} more in the next ${server.rate.window_hours} hours.`
          : `You have reached the limit of ${server.rate.limit} in ${server.rate.window_hours} hours${server.rate.next_available_at ? `; you can send again after ${new Date(server.rate.next_available_at).toLocaleString('en-CA')}` : ''}.`}
      </p>
      {server.submissions.length === 0
        ? <p className="text-xs text-gray-600 mt-2">Nothing sent yet. Everything you send is reviewed by a person before it is published.</p>
        : (
          <ul className="mt-2 space-y-1">
            {server.submissions.map((s) => (
              <li key={s.id} className="text-sm text-gray-800" data-testid="ca-com-my-item" data-status={s.status}>
                <span className="font-medium">{s.title}</span>
                <span className="block text-xs text-gray-600">
                  {s.kind === 'petition' ? 'Community petition' : 'Public question'} · {fmtDate(s.created_at)} · {SUBMISSION_STATUS_TEXT[s.status] || s.status}
                  {s.decision_note ? ` · ${s.decision_note}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

/**
 * Sign-in panel of the Community tab: Google or a passwordless email link, sign-out, and the pilot's 18+ acknowledgement.
 *
 * Stage 1 (participation off): signing in does nothing else, and nothing is saved.
 * Stage 2 (participation on, preview only): the panel asks the community API for the person's pilot status. An invited
 * person can join (the server checks the invitation and records the acknowledgement), and members see their own
 * submissions. The browser never writes to Firestore; onSession tells the Community tab whether the server allows submitting.
 */
export default function CommunityAccount({
  client: clientProp = null, api: apiProp = null, participation = false, onSession = null,
  location = window.location, history = window.history, storage = window.localStorage,
}) {
  const client = useMemo(() => clientProp || createCommunityAuthClient(), [clientProp]);
  const api = useMemo(() => apiProp || createCommunityApi({ getIdToken: (force) => client.getIdToken(force) }), [apiProp, client]);
  const [server, setServer] = useState(undefined); // Stage 2: undefined = not loaded, otherwise the /me response
  const [serverError, setServerError] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);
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

  const loadServer = useCallback(async () => {
    setServerError('');
    try {
      const data = await api.me();
      if (data.refresh_token) { // the server just changed the display claim: pick it up
        await client.getIdToken(true).catch(() => {});
      }
      setServer(data);
      return data;
    } catch (err) {
      setServer(null);
      setServerError(err.message || 'Pilot access could not be checked. Try again in a moment.');
      return null;
    }
  }, [api, client]);

  const verified = !!(user && user.emailVerified);
  useEffect(() => {
    if (!participation) return;
    if (verified) loadServer(); else setServer(undefined);
  }, [participation, verified, user && user.uid, loadServer]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!participation || !onSession) return;
    onSession(verified && server ? { canSubmit: server.can_submit === true, api, refresh: loadServer } : null);
  }, [participation, onSession, verified, server, api, loadServer]);

  const joinPilot = async () => {
    setJoining(true); setJoinError('');
    try {
      await api.join();
      await client.getIdToken(true).catch(() => {});
      await loadServer();
    } catch (err) {
      setJoinError(err.message || 'Joining did not work. Try again in a moment.');
    } finally {
      setJoining(false);
    }
  };

  const status = pilotStatus(user, claims);
  const busy = phase === 'busy';
  const member = participation && server ? server.member : null;
  const serverText = member && SERVER_STATUS_TEXT[member.status];

  return (
    <section className="bg-white border border-violet-200 rounded-lg p-4 mb-4" aria-labelledby="ca-com-account-h" data-testid="ca-com-account">
      <h2 id="ca-com-account-h" className="text-sm font-semibold text-gray-900">Pilot account</h2>
      <p className="text-xs text-gray-600 mt-1">
        {participation
          ? `You can read everything without an account. Sending questions and petitions is open only to people invited to the pilot, aged ${MIN_AGE} and over. A person reviews everything before it is published.`
          : `You can read everything without an account. Signing in will be needed only to submit, react or report once the invitation-only pilot for people ${MIN_AGE} and over opens. In this preview, signing in does nothing else.`}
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
          {!participation && (
            <p className={`text-sm rounded p-2 border ${status === 'pilot-member' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-gray-50 border-gray-200 text-gray-800'}`} data-testid="ca-com-auth-status" data-status={status}>
              {STATUS_TEXT[status]}
            </p>
          )}
          {participation && !verified && (
            <p className="text-sm rounded p-2 border bg-gray-50 border-gray-200 text-gray-800" data-testid="ca-com-auth-status" data-status="unverified">{STATUS_TEXT.unverified}</p>
          )}
          {participation && verified && server === undefined && !serverError && (
            <p className="text-sm text-gray-600" data-testid="ca-com-server-loading">Checking your pilot access…</p>
          )}
          {participation && serverError && (
            <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded p-2" role="alert" data-testid="ca-com-server-error">
              {serverError} <button type="button" className="underline" onClick={loadServer}>Try again</button>
            </p>
          )}
          {participation && verified && server && (
            <p className={`text-sm rounded p-2 border ${server.can_submit ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-gray-50 border-gray-200 text-gray-800'}`}
              data-testid="ca-com-auth-status" data-status={member ? member.status : 'awaiting-invitation'}>
              {serverText || STATUS_TEXT['awaiting-invitation']}
            </p>
          )}
          {participation && server && server.can_submit && <MySubmissions server={server} />}
          {(!participation || (verified && server && !member)) && (
          <fieldset className="border border-gray-200 rounded p-3" data-testid="ca-com-eligibility">
            <legend className="text-sm font-medium text-gray-900 px-1">Pilot eligibility</legend>
            <label className="flex items-start gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" data-testid="ca-com-eligibility-ack" />
              <span>I confirm that I am {MIN_AGE} or older and that I will follow the community rules.</span>
            </label>
            {participation ? (
              <>
                <p className="text-xs text-gray-600 mt-2" data-testid="ca-com-eligibility-note">
                  This is a self-declaration: Civic Voice does not ask for your date of birth or check ID. When you join, it is recorded
                  with your invitation (wording {ELIGIBILITY_VERSION}). Joining works only for an address Civic Voice has invited.
                </p>
                {joinError && <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded p-2 mt-2" role="alert" data-testid="ca-com-join-error">{joinError}</p>}
                <button type="button" onClick={joinPilot} disabled={!ack || joining} className={`${btnPrimary} mt-2`} data-testid="ca-com-join">
                  {joining ? 'Checking your invitation…' : 'Join the pilot'}
                </button>
              </>
            ) : (
              <p className="text-xs text-gray-600 mt-2" data-testid="ca-com-eligibility-note">
                {ack ? 'Thank you. ' : ''}This is a self-declaration: Civic Voice does not ask for your date of birth or check ID. In this
                preview it is not saved; when invitations open, it will be recorded with your invitation (wording {ELIGIBILITY_VERSION}).
              </p>
            )}
          </fieldset>
          )}
          <button type="button" onClick={signOut} disabled={busy} className={btnSecondary} data-testid="ca-com-auth-signout">Sign out</button>
        </div>
      )}
    </section>
  );
}
