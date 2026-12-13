import React from 'react';
import { REACTION_KINDS, REACTION_INFO, reactionAriaLabel, REACTIONS_NOTE, REACTIONS_PRIVACY } from '../utils/caNewsReactions';

/**
 * Like / Concerned / Dislike on one official news card. Toggle buttons (aria-pressed): selecting your current reaction
 * removes it; selecting another switches. Counts are visitor totals, shown as "–" until loaded.
 */
export function ReactionBar({ itemId, title, counts, mine = null, pending = false, error = null, onReact }) {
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
              disabled={pending}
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
      {error && <p role="status" className="text-xs text-red-700 mt-1" data-testid="ca-news-react-error">{error}</p>}
    </div>
  );
}

/** One notice per page: what reactions are (and are not) and how they are recorded. */
export function ReactionsNotice() {
  return (
    <div className="text-xs text-gray-600 bg-white border border-gray-200 rounded px-3 py-2" data-testid="ca-news-reactions-notice">
      <p>{REACTIONS_NOTE}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-blue-700 hover:text-blue-900">How reactions are recorded</summary>
        <p className="mt-1" data-testid="ca-news-reactions-privacy">{REACTIONS_PRIVACY}</p>
      </details>
    </div>
  );
}
