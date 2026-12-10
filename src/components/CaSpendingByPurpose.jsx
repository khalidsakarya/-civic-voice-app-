import React from 'react';
import { formatCad } from '../utils/canadianOrganizations';
import { formatPct } from '../utils/canadianBudget';
import { functionsForFy, functionsYears, isManagedFunctionsDoc } from '../utils/canadianFunctions';

const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline">{children} ↗</a>;
const TABLE_URL = 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1010002401';
const fyLabel = (fy) => String(fy || '').replace('-', '–');

/**
 * Spending by purpose: Statistics Canada's functions of government for the federal government (table 10-10-0024-01).
 * A separate panel on a separate accounting basis: its figures are never added to or compared with the Public Accounts.
 * `fy` is the fiscal year chosen on the page ("2025-26"); Statistics Canada's reference year is shown beside it.
 */
export default function CaSpendingByPurpose({ doc = null, status = 'idle', fy = null }) {
  const data = functionsForFy(doc, fy);
  const managed = isManagedFunctionsDoc(doc);
  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4" data-testid="ca-money-purpose">
      <h2 className="text-lg font-bold text-gray-800 mb-1">Spending by purpose (Statistics Canada)</h2>
      {data ? (
        <p className="text-sm text-gray-700 mb-3" data-testid="ca-money-purpose-year">
          Reference year {data.referenceYear}, which is the federal fiscal year {fyLabel(data.fy)}
          {data.status && <span className="ml-1 text-xs px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">{data.status}</span>}
        </p>
      ) : null}
      <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded p-3 mb-3" role="note" data-testid="ca-money-purpose-basis">
        <strong>A separate measure.</strong> Statistics Canada's government finance statistics for the federal government,
        grouped by what the spending is for (the functions of government). They are prepared on a different basis from the
        Public Accounts figures above, so the two are never added together or compared, and their totals differ.
      </p>
      {data ? (
        <>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500"><th className="py-1 font-medium">Purpose</th><th className="py-1 font-medium text-right">Expense</th><th className="py-1 font-medium text-right w-20">Share</th></tr></thead>
            <tbody>
              {data.functions.map((f) => (
                <tr key={f.code} className="border-t border-gray-100 align-top" data-testid="ca-money-purpose-row">
                  <td className="py-1.5 pr-2">
                    <details>
                      <summary className="cursor-pointer text-gray-800">{f.name}</summary>
                      <ul className="mt-1 mb-1 pl-4 text-xs text-gray-600 space-y-0.5">
                        {f.subfunctions.map((s) => <li key={s.code} className="flex justify-between gap-2"><span>{s.name}</span><span className="whitespace-nowrap">{formatCad(s.value)}</span></li>)}
                      </ul>
                    </details>
                    <div className="h-2 bg-gray-100 rounded mt-1" aria-hidden="true"><div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.max(0, Math.min(1, f.share)) * 100}%` }} /></div>
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap">{formatCad(f.value)}</td>
                  <td className="py-1.5 text-right">{formatPct(f.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-gray-500 mt-2" data-testid="ca-money-purpose-sum">
            Shares are of the sum of the ten purposes, {formatCad(data.sumOfFunctions)}, calculated by Civic Voice: Statistics
            Canada publishes no total for this table. Values are published in millions of dollars; sub-categories may not
            add exactly to their purpose because of rounding.
          </p>
          <ul className="list-disc pl-5 mt-3 space-y-1 text-xs text-gray-600">
            <li>Reference year {data.referenceYear} is the fiscal year ending closest to December 31, {data.referenceYear}: for the federal government, April {data.referenceYear} to March {data.referenceYear + 1}.</li>
            <li>Excludes acquisitions of non-financial assets (such as buildings and equipment) and the consumption of fixed capital.</li>
            <li>Not consolidated: transactions between levels of government are not removed; they are classified by purpose like other spending.</li>
            <li>All interest on the public debt is counted under General public services.</li>
            <li>Government business enterprises are excluded.</li>
          </ul>
        </>
      ) : (
        <p className="text-sm text-gray-600" data-testid="ca-money-purpose-unavailable">
          {status === 'loading' || status === 'idle'
            ? 'Loading Statistics Canada figures…'
            : managed
              ? `Statistics Canada figures for fiscal year ${fyLabel(fy)} are not available in Civic Voice (available: ${functionsYears(doc).map(fyLabel).join(', ')}).`
              : 'Statistics Canada figures are not available in Civic Voice right now.'}
          {' '}See <Ext href={TABLE_URL}>table 10-10-0024-01</Ext>.
        </p>
      )}
      {managed && (
        <details className="mt-3 text-xs text-gray-600" data-testid="ca-money-purpose-notes">
          <summary className="cursor-pointer">Statistics Canada's notes on this table</summary>
          <ul className="list-disc pl-5 mt-1 space-y-1">{(doc.notes || []).map((n) => <li key={n.id}>{n.text}</li>)}</ul>
        </details>
      )}
      <p className="text-xs text-gray-500 mt-3" data-testid="ca-money-purpose-source">
        Adapted from Statistics Canada, <Ext href={(doc && doc.table && doc.table.url) || TABLE_URL}>Table 10-10-0024-01, Canadian classification of functions of government, by general government component</Ext>, federal government, Canada
        {doc && doc.table && doc.table.released ? ` (released ${doc.table.released})` : ''}.
        {' '}This does not constitute an endorsement by Statistics Canada of this product. <Ext href={(doc && doc.licence && doc.licence.url) || 'https://www.statcan.gc.ca/en/terms-conditions/open-licence'}>Statistics Canada Open Licence</Ext>.
      </p>
    </section>
  );
}
