import React, { useMemo, useState } from 'react';
import {
  CA_ORG_GROUPS, filterOrganizations, groupCounts, portfolioOptions, latestPublicAccounts, matchMinisters, formatCad, fyLabel,
} from '../utils/canadianOrganizations';

const PAGE = 30;

/**
 * Government Ministries: browse the official federal organizations (GC InfoBase). Every figure shown is from the
 * Public Accounts of Canada for the stated fiscal year; nothing is estimated or rated.
 */
export default function CaMinistriesBrowser({ data, status, ministry, onOpen, retrievedLabel }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('departments');
  const [portfolio, setPortfolio] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const orgs = useMemo(() => (data ? data.orgs : []), [data]);
  const counts = useMemo(() => groupCounts(orgs), [orgs]);
  const portfolios = useMemo(() => portfolioOptions(orgs), [orgs]);
  const list = useMemo(() => filterOrganizations(orgs, { query, group, portfolio }), [orgs, query, group, portfolio]);

  if (status === 'loading' || status === 'idle') {
    return <p className="text-sm text-gray-500 italic py-8 text-center" role="status">Loading official data…</p>;
  }
  if (!data) {
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-6 text-center" data-testid="ca-orgs-unavailable">
        <p className="text-gray-700 font-medium mb-2">Official organization data is not available right now.</p>
        <p className="text-sm text-gray-500">
          The list of federal departments and agencies is published by the Treasury Board of Canada Secretariat on{' '}
          <a className="text-blue-600 underline" href="https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html" target="_blank" rel="noopener noreferrer">GC InfoBase ↗</a>{' '}
          and on <a className="text-blue-600 underline" href="https://www.canada.ca/en/government/dept.html" target="_blank" rel="noopener noreferrer">Canada.ca ↗</a>.
        </p>
      </div>
    );
  }
  const pa = data.years.publicAccounts;
  const reset = (fn) => (v) => { fn(v); setShown(PAGE); };

  return (
    <div data-testid="ca-orgs-browser">
      <div className="bg-white rounded-lg border border-gray-200 p-4 sm:p-5 mb-4">
        <p className="text-sm text-gray-700">
          Federal departments, agencies, departmental corporations, Crown corporations and agents of Parliament, as listed by the
          Treasury Board of Canada Secretariat (GC InfoBase, {data.years.organizations}). Spending figures are from the Public Accounts of Canada{pa ? ` for ${fyLabel(pa)}` : ''}.
        </p>
        {retrievedLabel && <p className="text-xs text-gray-500 mt-1">Official data last retrieved {retrievedLabel}.</p>}
      </div>

      <label htmlFor="ca-org-search" className="block text-sm font-medium text-gray-700 mb-1">Find a department or agency</label>
      <input
        id="ca-org-search"
        type="search"
        value={query}
        onChange={(e) => reset(setQuery)(e.target.value)}
        placeholder="Name, acronym, portfolio or minister title"
        className="w-full border border-gray-300 rounded-lg px-3 py-2 mb-3 text-sm"
      />
      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter by type of organization">
        {[{ id: 'all', label: 'All' }, ...CA_ORG_GROUPS].map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={group === g.id}
            onClick={() => reset(setGroup)(g.id)}
            className={`text-sm px-3 py-1.5 rounded-full border ${group === g.id ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-gray-700 border-gray-300 hover:border-orange-400'}`}
          >
            {g.label} <span className="opacity-75">({g.id === 'all' ? orgs.length : counts[g.id]})</span>
          </button>
        ))}
      </div>
      {portfolios.length > 1 && (
        <label className="block text-sm text-gray-700 mb-4">
          <span className="mr-2">Portfolio</span>
          <select value={portfolio} onChange={(e) => reset(setPortfolio)(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
            <option value="all">All portfolios</option>
            {portfolios.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      )}

      <p className="text-sm text-gray-500 mb-3" role="status">Showing {Math.min(shown, list.length)} of {list.length}</p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {list.slice(0, shown).map((o) => {
          const latest = latestPublicAccounts(o);
          const people = matchMinisters(o.ministerTitles, ministry).filter((m) => m.person);
          return (
            <button
              key={o.orgId}
              type="button"
              onClick={() => onOpen(o)}
              className="text-left bg-white rounded-lg shadow-sm border border-gray-200 p-4 hover:border-orange-500 hover:shadow-md transition"
              data-testid="ca-org-card"
            >
              <span className="block text-xs text-gray-500 mb-1">{o.formLabel}{o.ministry ? ` · ${o.ministry} portfolio` : ''}</span>
              <span className="block text-lg font-bold text-gray-800">{o.name}{o.abbr ? <span className="text-gray-400 font-normal text-sm"> ({o.abbr})</span> : null}</span>
              {people.length > 0 && (
                <span className="block text-sm text-gray-700 mt-1">{people.map((m) => `${m.person.name} (${m.title})`).join(' · ')}</span>
              )}
              <span className="block text-sm mt-2">
                {latest
                  ? <span className="text-gray-700">Spent {formatCad(latest.expenditures)} in {fyLabel(latest.fy)} <span className="text-gray-400">(Public Accounts)</span></span>
                  : <span className="text-gray-400">No appropriations recorded in the Public Accounts for the last five years</span>}
              </span>
            </button>
          );
        })}
      </div>
      {list.length === 0 && <p className="text-sm text-gray-500 text-center py-6">No organization matches. Try another name or clear the filters.</p>}
      {shown < list.length && (
        <div className="text-center mt-4">
          <button type="button" onClick={() => setShown(shown + PAGE)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm hover:border-orange-500">Show more</button>
        </div>
      )}
    </div>
  );
}
