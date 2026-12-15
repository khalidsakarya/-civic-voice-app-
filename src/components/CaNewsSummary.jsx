import React from 'react';
import { siteName } from '../utils/caOfficialNews';

const Ext = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:text-blue-900 underline">{children} ↗</a>
);

/** Collapsed by default; the official title, excerpt, date and links on the card are unchanged. */
export function AiSummary({ summary }) {
  return (
    <details className="mt-2 rounded border border-violet-200 bg-violet-50/40" data-testid="ca-news-ai-summary">
      <summary className="cursor-pointer select-none px-3 py-1.5 text-sm font-semibold text-violet-900">
        AI summary <span className="font-normal text-xs text-violet-800">· not an official version</span>
      </summary>
      <div className="px-3 pb-3 text-sm text-gray-800 space-y-2">
        <p className="text-xs"><span className="inline-block px-1.5 py-0.5 rounded border border-violet-300 bg-white text-violet-900" data-testid="ca-news-ai-status">{summary.statusLabel}</span></p>
        <p data-testid="ca-news-ai-text">{summary.summary}</p>
        <p className="text-xs text-gray-600" data-testid="ca-news-ai-attribution">
          Drafted by AI (Anthropic Claude) from the official text, checked against that text and approved by a Civic Voice
          editor. This is not an official Government of Canada version and may leave out details.{' '}
          <Ext href={summary.sourceUrl}>Read the original on {siteName(summary.sourceUrl)}</Ext>
        </p>
      </div>
    </details>
  );
}

/** Canada Gazette issue contents, extracted from the official table of contents (not AI). */
export function GazetteContents({ contents, sourceUrl }) {
  const lists = [['Proposed regulations', contents.proposedRegulations], ['Regulations', contents.regulations], ['Other statutory instruments', contents.otherInstruments]].filter(([, l]) => l.length);
  return (
    <details className="mt-2 rounded border border-gray-200 bg-gray-50" data-testid="ca-news-contents">
      <summary className="cursor-pointer select-none px-3 py-1.5 text-sm font-semibold text-gray-800">Contents of this issue</summary>
      <div className="px-3 pb-3 text-sm text-gray-800 space-y-2">
        <ul className="list-disc pl-5">
          {contents.sections.map((s) => <li key={s.name}>{s.name}: {s.count}</li>)}
        </ul>
        {lists.map(([label, l]) => (
          <div key={label}>
            <p className="font-medium">{label}</p>
            <ul className="list-disc pl-5">{l.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        ))}
        <p className="text-xs text-gray-600" data-testid="ca-news-contents-note">
          Extracted from the official table of contents. Not AI-generated. <Ext href={sourceUrl}>Issue on {siteName(sourceUrl)}</Ext>
        </p>
      </div>
    </details>
  );
}
