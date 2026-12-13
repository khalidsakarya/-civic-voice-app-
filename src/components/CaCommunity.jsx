import React, { cloneElement, useCallback, useId, useRef, useState } from 'react';
import {
  COMMUNITY_TYPES, TOPICS, ADDRESSEES, LIMITS, REACTIONS, EMPTY_DRAFT, DEMO_ITEMS,
  draftErrors, previewItem, personalInfoHints, describeSourceRef,
} from '../utils/communityPetitions';
import { HOC_PETITIONS_ABOUT_URL } from '../utils/canadianPetitions';
import CommunityAccount from './CommunityAccount';
import { newIdempotencyKey } from '../utils/communityApi';

const ext = (href, text) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:text-blue-900 underline">{text} ↗</a>;
const inputCls = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white w-full';

const NOT_OFFICIAL = 'Not a petition to Parliament';

function DemoBanner({ authEnabled, submitEnabled }) {
  if (submitEnabled) {
    return (
      <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3 mb-4" role="note" data-testid="ca-com-demo-banner">
        Invitation-only pilot preview. The items below are fictional examples. Questions and petitions sent by invited members go to
        a private review first: nothing is published until a Civic Voice reviewer approves it, and reactions are not open yet.
      </p>
    );
  }
  return (
    <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3 mb-4" role="note" data-testid="ca-com-demo-banner">
      Design preview with example content. Community questions and petitions are not open yet: nothing here is real, and nothing you
      type or choose is sent, saved or counted{authEnabled ? ' (signing in is the only thing that contacts a server)' : ''}.
    </p>
  );
}

function CommunityNote() {
  return (
    <p className="text-xs text-violet-950 bg-violet-50 border border-violet-200 rounded-lg p-3 mb-4" role="note" data-testid="ca-com-note">
      Community questions and petitions are created by Civic Voice users. <strong>They are not petitions to Parliament</strong>: the
      House of Commons does not receive or count them, and their reactions are never added to official signatures. To petition the
      House of Commons, use an official e-petition ({ext(HOC_PETITIONS_ABOUT_URL, 'how official e-petitions work')}).
    </p>
  );
}

function SourceRef({ refValue }) {
  const s = describeSourceRef(refValue);
  if (!s) return null;
  return (
    <p className="text-xs text-gray-700 mt-2 bg-gray-50 border border-gray-200 rounded px-2 py-1" data-testid="ca-com-source">
      About: <span className="font-medium">{s.kindLabel}</span> · {s.url ? ext(s.url, s.title) : s.title}
    </p>
  );
}

/** One community item. In this preview, a reaction only highlights the chosen button: no totals are shown, saved or counted. */
function CommunityCard({ item, preview = false }) {
  const [choice, setChoice] = useState(null);
  const t = COMMUNITY_TYPES[item.type];
  const reactions = REACTIONS[item.type];
  return (
    <article className="bg-white rounded-lg border border-gray-200 p-4" data-testid="ca-com-card" data-type={item.type}>
      <p className="text-xs text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-block font-semibold px-2 py-0.5 rounded border bg-violet-50 text-violet-800 border-violet-200" data-testid="ca-com-badge">{t.badge}</span>
        {item.type === 'petition' && <span className="inline-block font-semibold px-2 py-0.5 rounded border bg-white text-gray-700 border-gray-300" data-testid="ca-com-not-official">{NOT_OFFICIAL}</span>}
        <span className="inline-block font-semibold px-2 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-300" data-testid="ca-com-example">
          {preview ? 'Preview: not submitted' : 'Example'}
        </span>
        <span>· {item.topic}</span>
      </p>
      <h3 className="text-base font-semibold text-gray-900 mt-2 leading-snug">{item.title}</h3>
      <p className="text-sm text-gray-700 mt-1 whitespace-pre-line">{item.description}</p>
      {item.type === 'petition' && (
        <div className="mt-2 text-sm text-gray-800 bg-gray-50 border border-gray-200 rounded p-2" data-testid="ca-com-request">
          <span className="text-xs text-gray-600">Requested action · Addressed to: {item.addressee}</span>
          <p className="mt-0.5">{item.requestedAction}</p>
        </div>
      )}
      <SourceRef refValue={item.source_ref} />
      <p className="text-xs text-gray-500 mt-2">{preview ? 'Created by you (not submitted)' : `Example created by ${item.author}`}</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={preview ? 'Reactions (shown for preview only)' : 'Reactions (example only, not saved)'}>
        {reactions.map((r) => (
          <button key={r.key} type="button" disabled={preview} aria-pressed={choice === r.key}
            onClick={() => setChoice(choice === r.key ? null : r.key)} data-testid={`ca-com-react-${r.key}`}
            className={`text-sm px-3 py-1.5 rounded-lg border ${choice === r.key ? 'bg-violet-700 text-white border-violet-700' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'} disabled:opacity-60 disabled:cursor-not-allowed`}>
            {r.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-gray-500 mt-2" data-testid="ca-com-react-note">
        {preview
          ? 'Reactions open only after an item is approved and published.'
          : `Example only: your choice is not saved or counted, and no totals are shown in this preview.${item.type === 'petition' ? ' Supporters will be Civic Voice users, not signatures on an official petition.' : ''}`}
      </p>
    </article>
  );
}

/** A labelled form field: the label names the control; the hint, error and character count describe it. */
function Field({ label, hint, error, children, count }) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`, count && `${id}-count`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="text-sm text-gray-800">
      <label htmlFor={id} className="font-medium">{label}</label>
      {hint && <span id={`${id}-hint`} className="block text-xs text-gray-500">{hint}</span>}
      <span className="block mt-1">{cloneElement(children, { id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}</span>
      <span className="flex justify-between text-xs mt-0.5">
        <span id={`${id}-error`} className="text-red-700" role={error ? 'alert' : undefined}>{error || ''}</span>
        {count && <span id={`${id}-count`} className="text-gray-500">{count}</span>}
      </span>
    </div>
  );
}

function CreateForm({ type, draft, setDraft, onPreview, onCancel }) {
  const [tried, setTried] = useState(false);
  const errors = draftErrors(type, draft);
  const err = (k) => (tried ? errors[k] : undefined);
  const set = (k) => (ev) => setDraft({ ...draft, [k]: ev.target.value });
  const counter = (k) => `${draft[k].trim().length} / ${LIMITS[k].max}`;
  const hints = personalInfoHints(`${draft.title}\n${draft.description}\n${draft.requestedAction}`);
  const isPetition = type === 'petition';
  return (
    <form className="bg-white rounded-lg border border-gray-200 p-4 space-y-3" data-testid="ca-com-form" data-type={type} noValidate
      onSubmit={(ev) => { ev.preventDefault(); setTried(true); if (!Object.keys(errors).length) onPreview(); }}>
      <h2 className="text-lg font-semibold text-gray-900">{COMMUNITY_TYPES[type].action}</h2>
      <p className="text-xs text-gray-600">
        Write about public issues, not about private people. Do not include names of private individuals, contact details,
        health or other personal information, threats, insults or advertising. {isPetition && `${NOT_OFFICIAL}.`}
      </p>
      <Field label={isPetition ? 'Title' : 'Your question'} error={err('title')} count={counter('title')}
        hint={isPetition ? 'A short summary of what the petition asks for.' : 'Ask one clear question.'}>
        <input type="text" value={draft.title} onChange={set('title')} maxLength={LIMITS.title.max + 20} className={inputCls} data-testid="ca-com-title" />
      </Field>
      <Field label="Description" hint={isPetition ? 'Why this matters, with facts you can support.' : 'Background that helps others understand the question.'}
        error={err('description')} count={counter('description')}>
        <textarea rows={5} value={draft.description} onChange={set('description')} maxLength={LIMITS.description.max + 50} className={inputCls} data-testid="ca-com-description" />
      </Field>
      <Field label="Topic" error={err('topic')}>
        <select value={draft.topic} onChange={set('topic')} className={inputCls} data-testid="ca-com-topic">
          <option value="">Choose a topic</option>
          {TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      {isPetition && (
        <>
          <Field label="Addressed to" hint="Civic Voice does not deliver petitions; this says who the request is for." error={err('addressee')}>
            <select value={draft.addressee} onChange={set('addressee')} className={inputCls} data-testid="ca-com-addressee">
              <option value="">Choose</option>
              {ADDRESSEES.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="Requested action" hint="What exactly should be done." error={err('requestedAction')} count={counter('requestedAction')}>
            <textarea rows={3} value={draft.requestedAction} onChange={set('requestedAction')} maxLength={LIMITS.requestedAction.max + 50} className={inputCls} data-testid="ca-com-action" />
          </Field>
        </>
      )}
      {hints.map((h) => <p key={h} className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-2" data-testid="ca-com-pi-hint">{h}</p>)}
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" className="bg-violet-700 hover:bg-violet-800 text-white text-sm font-semibold px-4 py-2 rounded-lg" data-testid="ca-com-to-preview">Preview</button>
        <button type="button" onClick={onCancel} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">Cancel</button>
      </div>
    </form>
  );
}

/**
 * Sends the draft for review (Stage 2). The idempotency key belongs to this exact draft: retrying the same draft reuses it,
 * so a double click or a lost response never saves it twice; editing the draft gets a new key.
 */
function SubmitPanel({ type, draft, session, onSubmitted, onEdit, onDone }) {
  const keyRef = useRef(null);
  const draftJson = JSON.stringify([type, draft]);
  if (!keyRef.current || keyRef.current.draft !== draftJson) keyRef.current = { draft: draftJson, key: newIdempotencyKey() };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const send = async () => {
    setBusy(true); setError(null);
    try {
      const out = await session.api.submit(type, draft, keyRef.current.key);
      onSubmitted(out.submission);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const fieldErrors = error && error.fields ? Object.values(error.fields) : [];
  return (
    <>
      <p className="text-sm text-gray-800 bg-violet-50 border border-violet-200 rounded-lg p-3" role="note" data-testid="ca-com-submit-note">
        When you send it, a Civic Voice reviewer reads it before anything is published. It may be declined. You can send up to 3 in
        24 hours and follow their status under “My submissions”.
      </p>
      {error && (
        <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded p-2" role="alert" data-testid="ca-com-submit-error">
          {error.message}
          {fieldErrors.length > 0 && <ul className="list-disc ml-5 mt-1">{fieldErrors.map((m) => <li key={m}>{m}</li>)}</ul>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={busy} className="bg-violet-700 hover:bg-violet-800 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60" data-testid="ca-com-submit">
          {busy ? 'Sending…' : 'Send for review'}
        </button>
        <button type="button" onClick={onEdit} disabled={busy} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid="ca-com-edit">Edit</button>
        <button type="button" onClick={onDone} disabled={busy} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid="ca-com-discard">Discard and go back</button>
      </div>
    </>
  );
}

function PreviewStep({ type, draft, onEdit, onDone, session = null, onSubmitted }) {
  const canSubmit = !!(session && session.canSubmit);
  return (
    <div className="space-y-3" data-testid="ca-com-preview">
      <h2 className="text-lg font-semibold text-gray-900">Preview</h2>
      <p className="text-sm text-gray-700">This is how your {COMMUNITY_TYPES[type].label.toLowerCase()} would look once approved.</p>
      <CommunityCard item={previewItem(type, draft)} preview />
      <div className="bg-white rounded-lg border border-gray-200 p-4 text-sm text-gray-800" data-testid="ca-com-moderation">
        <h3 className="font-semibold">What happens when submissions open</h3>
        <ol className="list-decimal ml-5 mt-1 space-y-1 text-gray-700">
          <li>You sign in with Google or a link sent to your email. The pilot is by invitation, for people 18 and over.</li>
          <li>An automated check looks for hate, threats, harassment, personal information, spam and other abuse.</li>
          <li>A Civic Voice reviewer reads every submission. Nothing is published before it is approved, and some submissions are declined.</li>
          <li>You can follow its status under “My submissions”.</li>
        </ol>
      </div>
      {canSubmit && <SubmitPanel type={type} draft={draft} session={session} onSubmitted={onSubmitted} onEdit={onEdit} onDone={onDone} />}
      {!canSubmit && (
      <>
      <p className="text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3" role="status" data-testid="ca-com-not-sent">
        {session
          ? 'Sending is open only to invited pilot members. Nothing has been sent or published, and this draft is not saved: it disappears when you leave the page.'
          : 'Submissions are not open yet. Nothing has been sent or published, and this draft is not saved: it disappears when you leave the page.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled aria-disabled="true" className="bg-gray-300 text-gray-600 text-sm font-semibold px-4 py-2 rounded-lg cursor-not-allowed" data-testid="ca-com-submit">
          Submit for review (not available yet)
        </button>
        <button type="button" onClick={onEdit} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid="ca-com-edit">Edit</button>
        <button type="button" onClick={onDone} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid="ca-com-discard">Discard and go back</button>
      </div>
      </>
      )}
    </div>
  );
}

function SentConfirmation({ submission, onDone }) {
  return (
    <div className="bg-white rounded-lg border border-emerald-200 p-4 space-y-2" data-testid="ca-com-sent" role="status">
      <h2 className="text-lg font-semibold text-gray-900">Sent for review</h2>
      <p className="text-sm text-gray-800">
        “{submission.title}” is waiting for review. It is not public: a Civic Voice reviewer reads it first, and it is published only
        if approved. You can follow its status under “My submissions”.
      </p>
      <button type="button" onClick={onDone} className="text-sm px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid="ca-com-sent-done">Back to Community</button>
    </div>
  );
}

/**
 * Community tab of the Canadian Petitions page: DESIGN PREVIEW with example content only. No Firestore access and nothing
 * saved (see src/utils/communityPetitions.js). With authEnabled (preview only), a sign-in panel is shown (CommunityAccount).
 */
export default function CaCommunity({ authEnabled = false, submitEnabled = false, accountProps = {} }) {
  const [step, setStep] = useState('list'); // list | form | preview | sent
  const [type, setType] = useState('question');
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [session, setSession] = useState(null); // Stage 2: { canSubmit, api, refresh } from the account panel
  const [sent, setSent] = useState(null);
  const participation = authEnabled && submitEnabled;
  const onSession = useCallback((s) => setSession(s), []);
  const start = (t) => { setType(t); setDraft(EMPTY_DRAFT); setStep('form'); };
  const backToList = () => { setDraft(EMPTY_DRAFT); setSent(null); setStep('list'); };
  const onSubmitted = (submission) => {
    setSent(submission); setDraft(EMPTY_DRAFT); setStep('sent');
    if (session && session.refresh) session.refresh();
  };

  return (
    <div className="pb-28" data-testid="ca-community">{/* room above the app's fixed footer */}
      <DemoBanner authEnabled={authEnabled} submitEnabled={participation} />
      <CommunityNote />
      {authEnabled && <CommunityAccount participation={participation} onSession={participation ? onSession : null} {...accountProps} />}
      {step === 'list' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
            <button type="button" onClick={() => start('question')} data-testid="ca-com-ask"
              className="bg-violet-700 hover:bg-violet-800 text-white text-sm font-semibold px-4 py-3 rounded-lg text-left">
              Ask a public question
              <span className="block text-xs font-normal text-violet-100">Others can agree, disagree or say they need more information.</span>
            </button>
            <button type="button" onClick={() => start('petition')} data-testid="ca-com-create"
              className="bg-white hover:bg-violet-50 text-violet-800 border border-violet-300 text-sm font-semibold px-4 py-3 rounded-lg text-left">
              Create a community petition
              <span className="block text-xs font-normal text-gray-600">Others can support it. {NOT_OFFICIAL}.</span>
            </button>
          </div>
          <h2 className="text-sm font-semibold text-gray-700 mb-2">Examples</h2>
          <div className="space-y-3">
            {DEMO_ITEMS.map((item) => <CommunityCard key={item.id} item={item} />)}
          </div>
        </>
      )}
      {step === 'form' && <CreateForm type={type} draft={draft} setDraft={setDraft} onPreview={() => setStep('preview')} onCancel={backToList} />}
      {step === 'preview' && (
        <PreviewStep type={type} draft={draft} onEdit={() => setStep('form')} onDone={backToList}
          session={participation ? session : null} onSubmitted={onSubmitted} />
      )}
      {step === 'sent' && sent && <SentConfirmation submission={sent} onDone={backToList} />}
    </div>
  );
}
