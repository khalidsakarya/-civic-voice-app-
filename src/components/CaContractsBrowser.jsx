import React, { useMemo, useState } from 'react';
import {
  CA_CONTRACT_VALUE_BANDS, filterContracts, departmentOptions, methodGroups, officialSearchUrl, quarterLabel, fyLabel, formatCad, pct,
} from '../utils/canadianContracts';

const PAGE = 25;
const Ext = ({ href, children, testId }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline" data-testid={testId}>{children} ↗</a>
);
const Card = ({ label, value, note, testId }) => (
  <div className="bg-white rounded-lg border border-gray-200 p-4" data-testid={testId}>
    <p className="text-xs text-gray-500">{label}</p>
    <p className="text-xl font-bold text-gray-800 mt-1">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-1">{note}</p>}
  </div>
);
const Section = ({ title, children, testId }) => (
  <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sm:p-5 mb-4" data-testid={testId}>
    <h2 className="text-lg font-bold text-gray-800 mb-3">{title}</h2>
    {children}
  </section>
);
const n = (x) => (typeof x === 'number' ? x.toLocaleString('en-CA') : '');

/** What the figures are and are not. Shown above every view of the section. */
function Limitations({ entry, selectionPerYear }) {
  return (
    <details className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4 text-sm text-gray-700" data-testid="ca-contracts-limitations">
      <summary className="font-medium cursor-pointer">What these figures cover, and what they do not</summary>
      <ul className="list-disc pl-5 mt-2 space-y-1">
        <li>They come only from the federal proactive disclosure of contracts over $10,000, as reported by each department to the Treasury Board of Canada Secretariat. They are not all federal procurement: contracts of $10,000 or less, contracts withheld for security or privacy reasons, and organizations that do not report are not included.</li>
        <li>A disclosed value is the value of a contract or amendment when it was entered into, not money actually paid. Spending is reported separately in the Public Accounts of Canada.</li>
        <li>Contracts, amendments and standing offers are counted separately. A standing offer or supply arrangement is a framework, usually with no value; purchases under it are disclosed as call-ups (contracts).</li>
        <li>Amendments are counted in the year they were disclosed, including amendments to contracts awarded in earlier years. A contract disclosed again as a contract in a later quarter is counted once.</li>
        <li>Some contracts are disclosed by more than one department under the same procurement number{entry && entry.crossDepartmentContracts ? ` (${n(entry.crossDepartmentContracts)} contract records in ${fyLabel(entry.fy)})` : ''}. They are shown as each department reported them and are not merged, so totals may count them more than once.</li>
        <li>Supplier totals group disclosures by the supplier name exactly as reported (ignoring case and punctuation). The same company reported under different names is counted separately.</li>
        <li>The contract list shows, for each fiscal year, the {n(selectionPerYear || 1000)} largest contracts with a disclosure in that year (a new contract or an amendment), ranked by their total value as last disclosed. It therefore includes contracts awarded in earlier years and amended during the year. Every other contract can be found in the official search.</li>
        <li>No figure here is an assessment of value for money, waste or wrongdoing.</li>
      </ul>
    </details>
  );
}

function Overview({ entry, competitive }) {
  const g = methodGroups(entry, competitive);
  const qs = entry.quarters.map((q) => quarterLabel(q.period).split(' ')[0]).join(', ');
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4" data-testid="ca-contracts-overview">
        <Card label="Contracts disclosed" value={n(entry.contracts.count)} note={`Original value ${formatCad(entry.contracts.value)}`} testId="ca-contracts-card-contracts" />
        <Card label="Amendments disclosed" value={n(entry.amendments.count)} note={`Net change ${formatCad(entry.amendments.netValue)}`} testId="ca-contracts-card-amendments" />
        <Card label="Standing offers and supply arrangements" value={n(entry.standingOffers.count)} note="Frameworks; usually no value" />
        <Card label="Total disclosed value" value={formatCad(entry.disclosedValue)} note="Contracts plus net amendments" testId="ca-contracts-card-total" />
      </div>
      <p className="text-xs text-gray-500 mb-4">
        {fyLabel(entry.fy)}{entry.complete ? '' : ` (partial year: ${qs} disclosed so far)`}: {n(entry.rows.total)} disclosure records
        from {n(entry.byDepartment.length)} federal organizations, {n(entry.suppliers.distinct)} supplier names.
        {entry.contracts.reReported ? ` ${n(entry.contracts.reReported)} contracts disclosed again in a later quarter are counted once.` : ''}
      </p>
      <Section title="Competitive and non-competitive contracts" testId="ca-contracts-competition">
        <p className="text-sm text-gray-600 mb-3">Contracts (not amendments) by the solicitation procedure the department recorded.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            ['Competitive (open bidding, selective or traditional tendering)', g.competitive],
            ['Non-competitive', g.nonCompetitive],
            ['Advance Contract Award Notice (ACAN)', g.acan],
            ['Procedure not recorded', g.none],
          ].filter(([, v]) => v.count > 0).map(([label, v]) => (
            <div key={label} className="border border-gray-100 rounded p-3">
              <p className="text-sm text-gray-700">{label}</p>
              <p className="text-sm font-semibold text-gray-800">{n(v.count)} contracts · {formatCad(v.value)} <span className="text-gray-500 font-normal">({pct(v.value, entry.contracts.value)} of value)</span></p>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-2">An ACAN is a public notice of intent to award to a named supplier; other suppliers may challenge it. It is shown separately rather than counted as competitive or non-competitive.</p>
      </Section>
    </>
  );
}

function Analysis({ entry, departments, labels, onDepartment }) {
  const [allDepts, setAllDepts] = useState(false);
  const depts = allDepts ? entry.byDepartment : entry.byDepartment.slice(0, 15);
  return (
    <>
      <Section title="By reporting quarter" testId="ca-contracts-by-quarter">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b">
              <th className="py-2 pr-3 font-medium">Quarter</th><th className="py-2 pr-3 font-medium">Contracts</th><th className="py-2 pr-3 font-medium">Contract value</th>
              <th className="py-2 pr-3 font-medium">Amendments</th><th className="py-2 font-medium">Net amendments</th>
            </tr></thead>
            <tbody>{entry.byQuarter.map((q) => (
              <tr key={q.period} className="border-b last:border-0">
                <td className="py-2 pr-3">{quarterLabel(q.period)}</td><td className="py-2 pr-3">{n(q.contracts)}</td><td className="py-2 pr-3">{formatCad(q.contractValue)}</td>
                <td className="py-2 pr-3">{n(q.amendments)}</td><td className="py-2">{formatCad(q.amendmentValue)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Section>

      <Section title="By department or agency" testId="ca-contracts-by-department">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b">
              <th className="py-2 pr-3 font-medium">Organization</th><th className="py-2 pr-3 font-medium">Contracts</th><th className="py-2 pr-3 font-medium">Contract value</th>
              <th className="py-2 pr-3 font-medium">Net amendments</th><th className="py-2 font-medium">Total disclosed</th>
            </tr></thead>
            <tbody>{depts.map((d) => (
              <tr key={d.org} className="border-b last:border-0">
                <td className="py-2 pr-3">
                  <button type="button" className="text-left text-blue-700 hover:underline" onClick={() => onDepartment(d.org)}>{departments[d.org] || d.org}</button>
                </td>
                <td className="py-2 pr-3">{n(d.contracts)}</td><td className="py-2 pr-3">{formatCad(d.contractValue)}</td>
                <td className="py-2 pr-3">{formatCad(d.amendmentValue)}</td><td className="py-2">{formatCad(d.contractValue + d.amendmentValue)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {entry.byDepartment.length > 15 && (
          <button type="button" className="mt-3 text-sm text-blue-700 hover:underline" onClick={() => setAllDepts(!allDepts)}>
            {allDepts ? 'Show the 15 largest' : `Show all ${entry.byDepartment.length} organizations`}
          </button>
        )}
        <p className="text-xs text-gray-500 mt-2">Select an organization to list its largest contracts.</p>
      </Section>

      <Section title="Suppliers with the largest disclosed values" testId="ca-contracts-suppliers">
        <p className="text-sm text-gray-600 mb-3">
          The 10 largest supplier names account for <strong>{pct(entry.suppliers.top10Share, 1)}</strong> of the total disclosed value of {fyLabel(entry.fy)}
          ({n(entry.suppliers.distinct)} supplier names in all). Values include net amendments disclosed in the year.
        </p>
        <ol className="space-y-1 text-sm">
          {entry.suppliers.top.map((s, i) => (
            <li key={s.name} className="flex justify-between gap-3 border-b border-gray-50 py-1">
              <span><span className="text-gray-400 mr-2">{i + 1}.</span>{s.name}</span>
              <span className="text-gray-700 whitespace-nowrap">{formatCad(s.value)} <span className="text-gray-400">({pct(s.share, 1)})</span></span>
            </li>
          ))}
        </ol>
      </Section>

      {entry.byCommodity.length > 0 && (
        <Section title="By commodity type" testId="ca-contracts-by-commodity">
          <ul className="text-sm space-y-1">
            {entry.byCommodity.map((c) => (
              <li key={c.code}>{(labels.commodity && labels.commodity[c.code]) || 'Not recorded'}: {n(c.count)} contracts, {formatCad(c.value)}</li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function ContractList({ contracts, departments, labels, competitive, onOpen, org, setOrg, query, setQuery, entry, selectionPerYear }) {
  const [method, setMethod] = useState('all');
  const [value, setValue] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const depts = useMemo(() => {
    const d = departmentOptions(contracts, departments);
    // An organization chosen elsewhere (its page, the analysis table) stays selectable even with no contract in this list.
    if (org !== 'all' && !d.some((x) => x.org === org)) d.push({ org, name: departments[org] || org });
    return d;
  }, [contracts, departments, org]);
  const list = useMemo(() => filterContracts(contracts, { query, org, method, value, departments }), [contracts, query, org, method, value, departments]);
  const reset = (fn) => (v) => { fn(v); setShown(PAGE); };
  const methodLabel = (c) => {
    if (!c.method) return 'Procedure not recorded';
    if (competitive.includes(c.method)) return 'Competitive';
    return c.method === 'TN' ? 'Non-competitive' : (labels.method && labels.method[c.method]) || c.method;
  };
  return (
    <div data-testid="ca-contracts-list">
      <label htmlFor="ca-contract-search" className="block text-sm font-medium text-gray-700 mb-1">Search the largest contracts of {fyLabel(entry.fy)}</label>
      <input id="ca-contract-search" type="search" value={query} onChange={(e) => reset(setQuery)(e.target.value)}
        placeholder="Supplier, department, description or contract number" className="w-full border border-gray-300 rounded-lg px-3 py-2 mb-3 text-sm" />
      <div className="flex flex-wrap gap-3 mb-3 text-sm">
        <label className="flex items-center gap-2"><span>Department</span>
          <select value={org} onChange={(e) => reset(setOrg)(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 max-w-xs" data-testid="ca-contracts-filter-org">
            <option value="all">All departments</option>
            {depts.map((d) => <option key={d.org} value={d.org}>{d.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2"><span>Procedure</span>
          <select value={method} onChange={(e) => reset(setMethod)(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5" data-testid="ca-contracts-filter-method">
            <option value="all">Any procedure</option>
            {Object.entries(labels.method || {}).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            <option value="none">Not recorded</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><span>Value</span>
          <select value={value} onChange={(e) => reset(setValue)(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5" data-testid="ca-contracts-filter-value">
            {CA_CONTRACT_VALUE_BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
      </div>
      <p className="text-sm text-gray-500 mb-3" role="status">
        Showing {Math.min(shown, list.length)} of {list.length}: the {n(contracts.length)} largest contracts with a disclosure in {fyLabel(entry.fy)}, by total value as last disclosed (from {formatCad(entry.selection.smallestValue)} up).{' '}
        <Ext href={officialSearchUrl({ query, org: org === 'all' ? null : org })} testId="ca-contracts-official-search">Search all disclosed contracts on open.canada.ca</Ext>
      </p>
      <div className="space-y-3">
        {list.slice(0, shown).map((c) => (
          <button key={c.id} type="button" onClick={() => onOpen(c)} data-testid="ca-contract-card"
            className="w-full text-left bg-white rounded-lg shadow-sm border border-gray-200 p-4 hover:border-orange-500 hover:shadow-md transition">
            <span className="flex justify-between gap-3">
              <span className="text-xs text-gray-500">#{c.rank} · {departments[c.org] || c.org}</span>
              <span className="text-xs text-gray-500 whitespace-nowrap">{methodLabel(c)}</span>
            </span>
            <span className="block text-lg font-bold text-gray-800 mt-1">{c.vendor}</span>
            {c.description && <span className="block text-sm text-gray-700 mt-1">{c.description}</span>}
            <span className="block text-sm mt-2">
              <span className="font-semibold text-gray-800">{formatCad(c.totalValue)}</span>
              {c.originalValue != null && c.originalValue !== c.totalValue
                ? <span className="text-gray-500"> total after amendments (original {formatCad(c.originalValue)})</span>
                : <span className="text-gray-500"> contract value</span>}
              {c.awardDate && <span className="text-gray-500"> · contract date {c.awardDate}</span>}
              {c.firstDisclosedAs === 'A' && <span className="text-gray-500"> · amended in {fyLabel(c.fiscalYear)}</span>}
            </span>
          </button>
        ))}
      </div>
      {list.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-6">
          No contract in this list matches. It lists only the {n(selectionPerYear || contracts.length)} largest of the year; try the{' '}
          <Ext href={officialSearchUrl({ query, org: org === 'all' ? null : org })}>official search</Ext>.
        </p>
      )}
      {shown < list.length && (
        <div className="text-center mt-4">
          <button type="button" onClick={() => setShown(shown + PAGE)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm hover:border-orange-500">Show more</button>
        </div>
      )}
    </div>
  );
}

/**
 * Government Contracts: the federal proactive disclosure of contracts over $10,000. Counts and values are computed over
 * every disclosure record of the fiscal year; the list holds the largest contracts. Nothing is estimated or rated.
 */
export default function CaContractsBrowser({ summary, status, fy, onFy, contracts, contractsStatus, onOpen, retrievedLabel, initialOrg = 'all', onOrgChange, initialQuery = '', onQueryChange }) {
  const [tab, setTab] = useState('contracts');
  const [org, setOrgState] = useState(initialOrg);
  const setOrg = (o) => { setOrgState(o); if (onOrgChange) onOrgChange(o); };
  // The contract search is kept here (not in the list) so it survives a fiscal-year change; global search can set it.
  const [query, setQueryState] = useState(initialQuery);
  const setQuery = (q) => { setQueryState(q); if (onQueryChange) onQueryChange(q); };
  if (status === 'loading' || status === 'idle') {
    return <p className="text-sm text-gray-500 italic py-8 text-center" role="status">Loading official data…</p>;
  }
  if (!summary) {
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-6 text-center" data-testid="ca-contracts-unavailable">
        <p className="text-gray-700 font-medium mb-2">Official contract data is not available right now.</p>
        <p className="text-sm text-gray-500">
          Federal contracts over $10,000 are published by the Treasury Board of Canada Secretariat.{' '}
          <Ext href={officialSearchUrl()}>Search proactively disclosed contracts on open.canada.ca</Ext>
        </p>
      </div>
    );
  }
  const entry = summary.years.find((e) => e.fy === fy) || summary.years.find((e) => e.complete) || summary.years[0];
  const showDepartment = (o) => { setOrg(o); setTab('contracts'); };
  return (
    <div data-testid="ca-contracts-browser">
      <div className="bg-white rounded-lg border border-gray-200 p-4 sm:p-5 mb-4">
        <p className="text-sm text-gray-700">
          Contracts over $10,000 awarded by federal departments and agencies, as proactively disclosed to the Treasury Board of Canada Secretariat.
          Values are in Canadian dollars as disclosed.
        </p>
        {retrievedLabel && <p className="text-xs text-gray-500 mt-1">Official data last retrieved {retrievedLabel}.</p>}
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <label className="text-sm text-gray-700 flex items-center gap-2"><span>Fiscal year</span>
            <select value={entry.fy} onChange={(e) => { onFy(e.target.value); setOrg('all'); }} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" data-testid="ca-contracts-fy">
              {summary.years.map((e) => <option key={e.fy} value={e.fy}>{fyLabel(e.fy)}{e.complete ? '' : ' (partial)'}</option>)}
            </select>
          </label>
        </div>
      </div>

      <Limitations entry={entry} selectionPerYear={summary.selectionPerYear} />
      <Overview entry={entry} competitive={summary.competitive} />

      <div className="flex gap-2 mb-4" role="tablist" aria-label="Contracts views">
        {[['contracts', 'Largest contracts'], ['analysis', 'Departments, quarters and suppliers']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`text-sm px-3 py-1.5 rounded-full border ${tab === id ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-gray-700 border-gray-300 hover:border-orange-400'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'analysis' && <Analysis entry={entry} departments={summary.departments} labels={summary.labels} onDepartment={showDepartment} />}
      {tab === 'contracts' && (contractsStatus === 'ready' && contracts ? (
        <ContractList contracts={contracts} departments={summary.departments} labels={summary.labels} competitive={summary.competitive}
          onOpen={onOpen} org={org} setOrg={setOrg} query={query} setQuery={setQuery} entry={entry} selectionPerYear={summary.selectionPerYear} />
      ) : contractsStatus === 'error' ? (
        <p className="text-sm text-gray-500 text-center py-6" data-testid="ca-contracts-list-unavailable">
          The contract list for {fyLabel(entry.fy)} could not be loaded. <Ext href={officialSearchUrl()}>Search the official records</Ext>
        </p>
      ) : (
        <p className="text-sm text-gray-500 italic py-6 text-center" role="status">Loading contracts…</p>
      ))}

      <p className="text-xs text-gray-500 mt-4" data-testid="ca-contracts-attribution">
        Source: Treasury Board of Canada Secretariat, <Ext href={summary.source.datasetUrl || 'https://open.canada.ca/data/en/dataset/d8f85d91-7dec-4fd1-8055-483b77225d8b'}>Proactive Publication – Contracts over $10,000</Ext>
        {retrievedLabel ? `, retrieved ${retrievedLabel}` : ''}. Contains information licensed under the{' '}
        {summary.licence ? <Ext href={summary.licence.url}>{summary.licence.name}</Ext> : 'Open Government Licence – Canada'}. Not an official version.
      </p>
    </div>
  );
}
