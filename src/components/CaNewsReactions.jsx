import React, { useState } from 'react';
import {
  REACTION_KINDS, REACTION_INFO, reactionAriaLabel, REACTIONS_NOTE, REACTIONS_PRIVACY, REACTIONS_CLOSED,
  REACTIONS_IDENTIFIER_HELP, REACTIONS_NO_IDENTIFIER,
} from '../utils/caNewsReactions';

/**
 * Like / Concerned / Dislike on one official news card. Toggle buttons (aria-pressed): selecting your current reaction
 * removes it; selecting another switches. Counts are visitor totals, shown as "–" until loaded. A closed item (retention
 * clean-up) shows its final totals with the buttons disabled.
 */
export function ReactionBar({ itemId, title, counts, mine = null, pending = false, error = null, onReact }) {
  const closed = !!(counts && counts.closed);
  return (
    <div className="mt-3" data-testid="ca-news-reactions">
      <div role="group" aria-label={`Visitor reactions to: ${title}`} aria-busy={pending || undefined} className="flex flex-wrap gap-2">
        {REACTION_KINDS.map((k) => {
          const info = REACTION_INFO[k];
          const n = counts ? counts[k] : null;
          const on = mine === k;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              aria-label={reactionAriaLabel(k, n, on)}
              disabled={pending || closed}
              onClick={() => onReact(itemId, k)}
              data-testid={`ca-news-react-${k}`}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full border text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 ${on ? `${info.active} font-semibold` : 'bg-white border-gray-300 text-gray-700 hover:border-gray-500'}`}
            >
              <span aria-hidden="true">{info.icon}</span>
              <span>{info.label}</span>
              <span aria-hidden="true" className="tabular-nums text-gray-600">{n === null ? '–' : n}</span>
            </button>
          );
        })}
      </div>
      {closed && <p className="text-xs text-gray-500 mt-1" data-testid="ca-news-react-closed">{REACTIONS_CLOSED}</p>}
      {error && <p role="status" className="text-xs text-red-700 mt-1" data-testid="ca-news-react-error">{error}</p>}
    </div>
  );
}

/**
 * Shows this browser's anonymous reaction identifier on request (for access or deletion requests). `identifier` resolves
 * to the identifier or null and never signs in, so viewing it creates no account.
 */
export function ReactionIdentifier({ identifier }) {
  const [state, setState] = useState({ status: 'idle', uid: null });
  const [copied, setCopied] = useState(false);
  const show = async () => {
    setState({ status: 'loading', uid: null });
    try {
      setState({ status: 'done', uid: await identifier() });
    } catch (_) {
      setState({ status: 'error', uid: null });
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.uid);
      setCopied(true);
    } catch (_) { /* the identifier stays visible and can be selected by hand */ }
  };
  return (
    <div className="mt-2" data-testid="ca-news-reaction-identifier">
      {state.status !== 'done' && (
        <button type="button" onClick={show} disabled={state.status === 'loading'} className="text-blue-700 underline hover:text-blue-900 disabled:opacity-60">
          Show this browser&apos;s reaction identifier
        </button>
      )}
      {state.status === 'error' && <p role="status" className="text-red-700 mt-1">The identifier could not be read. Please try again later.</p>}
      {state.status === 'done' && state.uid && (
        <div role="status">
          <p className="mt-1">
            Reaction identifier: <code className="break-all bg-gray-100 px-1 rounded" data-testid="ca-news-reaction-uid">{state.uid}</code>{' '}
            <button type="button" onClick={copy} className="text-blue-700 underline hover:text-blue-900">{copied ? 'Copied' : 'Copy'}</button>
          </p>
          <p className="mt-1">{REACTIONS_IDENTIFIER_HELP}</p>
        </div>
      )}
      {state.status === 'done' && !state.uid && <p role="status" className="mt-1" data-testid="ca-news-reaction-no-uid">{REACTIONS_NO_IDENTIFIER}</p>}
    </div>
  );
}

/** One notice per page: what reactions are (and are not) and how they are recorded. */
export function ReactionsNotice({ identifier = null }) {
  return (
    <div className="text-xs text-gray-600 bg-white border border-gray-200 rounded px-3 py-2" data-testid="ca-news-reactions-notice">
      <p>{REACTIONS_NOTE}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-blue-700 hover:text-blue-900">How reactions are recorded</summary>
        <p className="mt-1" data-testid="ca-news-reactions-privacy">{REACTIONS_PRIVACY}</p>
        {identifier && <ReactionIdentifier identifier={identifier} />}
      </details>
    </div>
  );
}
