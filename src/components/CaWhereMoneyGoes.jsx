import React, { useEffect, useMemo, useState } from 'react';
import { formatCad } from '../utils/canadianOrganizations';
import { formatCadExact, formatPct } from '../utils/canadianBudget';
import { officialSearchUrl as officialContractsSearchUrl } from '../utils/canadianContracts';
import { officialGrantsSearchUrl } from '../utils/canadianGrants';
import CaSpendingByPurpose from './CaSpendingByPurpose';
import {
  actualYears, governmentSpending, byPortfolio, topContractors, topGrantRecipients, longFiscalYear, shortFyLabel,
} from '../utils/canadianSpending';

const Ext = ({ href, children, testId }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline" data-testid={testId}>{children} ↗</a>
);
const Section = ({ title, children, testId }) => (
  <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4" data-testid={testId}>
    <h2 className="text-lg font-bold text-gray-800 mb-3">{title}</h2>
    {children}
  </section>
);
const Note = ({ children, testId }) => <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded p-3" role="note" data-testid={testId}>{children}</p>;
const Figure = ({ label, value, note, testId }) => (
  <div className="rounded-lg border border-gray-200 p-3" data-testid={testId}>
    <p className="text-xs text-gray-500">{label}</p>
    <p className="text-lg font-semibold text-gray-800">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}
  </div>
);
const Bar = ({ share, color = 'bg-emerald-600' }) => (
  <div className="h-2 bg-gray-100 rounded" aria-hidden="true"><div className={`h-2 rounded ${color}`} style={{ width: `${Math.max(0, Math.min(1, share || 0)) * 100}%` }} /></div>
);
const count = (n) => Number(n || 0).toLocaleString('en-CA');
const ORG_PAGE = 15;

const ANNUAL_FINANCIAL_REPORT = 'https://www.canada.ca/en/department-finance/services/publications/annual-financial-report.html';
const PUBLIC_ACCOUNTS = 'https://www.canada.ca/en/public-services-procurement/services/payments-accounting/public-accounts.html';

/**
 * Where the Money Goes (Canada, federal). Built only from verified documents already in Firestore:
 * - `loadBudget(fy)`: utils/canadianBudget.loadBudget (Public Accounts via GC InfoBase; at most two reads, cached 24 h);
 * - `contractsSummary` / `grantsSummary`: the prepared Government Contracts and Grants & Contributions summaries;
 * - `orgs`: the organization profiles (names, portfolios) and `onOpenOrg` to open one;
 * - `functionsDoc` / `functionsStatus`: Statistics Canada spending by purpose, its own panel on its own basis (no panel
 *   when `functionsStatus` is not given).
 * Actual expenditures are the only figures added up. Authorities are shown beside them; contract and grant values are
 * commitments listed as "who receives", never added to spending or to each other.
 */
export default function CaWhereMoneyGoes({
  loadBudget, orgs = [], contractsSummary = null, contractsStatus = 'idle', grantsSummary = null, grantsStatus = 'idle',
  onOpenOrg = null, onOpenContracts = null, onOpenGrants = null, functionsDoc = null, functionsStatus = null,
}) {
  const [fy, setFy] = useState(null);
  const [state, setState] = useState({ status: 'loading', summary: null, fy: null, year: null });
  const [orgView, setOrgView] = useState('organizations');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, status: 'loading' }));
    loadBudget(fy).then((r) => {
      if (!live) return;
      // The summary's default year can be the plan year (no actual figures yet): move to the latest Public Accounts year.
      if (r.status === 'ready' && r.year && !(r.year.basis && r.year.basis.publicAccounts) && r.summary && r.summary.latestActualYear && fy !== r.summary.latestActualYear) {
        setFy(r.summary.latestActualYear);
        return;
      }
      setState(r);
    }).catch(() => { if (live) setState({ status: 'error', summary: null, fy: null, year: null }); });
    return () => { live = false; };
  }, [fy, loadBudget]);
  useEffect(() => { setShowAll(false); }, [fy, orgView]);

  const summary = state.summary;
  const years = useMemo(() => actualYears(summary), [summary]);
  const spending = useMemo(() => (state.year ? governmentSpending(state.year, summary) : null), [state.year, summary]);
  const profiles = useMemo(() => new Map((orgs || []).map((o) => [o.orgId, o])), [orgs]);
  const portfolios = useMemo(() => (spending ? byPortfolio(spending.byOrganization, orgs) : []), [spending, orgs]);
  const fyLong = spending ? longFiscalYear(spending.fy) : null;
  const contractors = useMemo(() => topContractors(contractsSummary, fyLong), [contractsSummary, fyLong]);
  const recipients = useMemo(() => topGrantRecipients(grantsSummary, fyLong), [grantsSummary, fyLong]);

  if (state.status === 'loading' && !summary) return <p className="text-sm text-gray-500 italic text-center py-8" role="status">Loading official federal spending…</p>;
  if (!summary || (!spending && state.status !== 'loading')) {
    return (
      <Section title="Where the Money Goes" testId="ca-money-unavailable">
        <Note>Federal spending figures are not available in Civic Voice right now. They are published in the <Ext href={PUBLIC_ACCOUNTS}>Public Accounts of Canada</Ext>.</Note>
      </Section>
    );
  }
  const label = shortFyLabel(spending ? spending.fy : state.fy);
  const orgName = (id) => (profiles.get(id) ? profiles.get(id).name : `Organization ${id}`);
  const orgRows = spending ? (showAll ? spending.byOrganization : spending.byOrganization.slice(0, ORG_PAGE)) : [];
  const portfolioRows = showAll ? portfolios : portfolios.slice(0, ORG_PAGE);

  return (
    <div data-testid="ca-money">
      <Section title="Federal spending" testId="ca-money-overview">
        <div className="flex flex-wrap items-center gap-2 mb-4 text-sm">
          <label htmlFor="ca-money-fy" className="text-gray-700">Fiscal year (April to March)</label>
          <select id="ca-money-fy" className="border border-gray-300 rounded px-2 py-1 text-sm" value={spending ? spending.fy : ''} onChange={(e) => setFy(e.target.value)} data-testid="ca-money-fy">
            {years.map((y) => <option key={y} value={y}>{shortFyLabel(y)}</option>)}
          </select>
          {state.status === 'loading' && <span className="text-gray-500 italic" role="status">Loading…</span>}
        </div>
        {spending && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              <Figure label={`Actual expenditures, ${label}`} value={formatCad(spending.expenditures)} note="Money spent (Public Accounts of Canada)" testId="ca-money-expenditures" />
              <Figure label={`Authorities available, ${label}`} value={spending.authorities == null ? 'Not published' : formatCad(spending.authorities)} note="What Parliament made available; not spent, never added to expenditures" testId="ca-money-authorities" />
              <Figure label="Organizations with Public Accounts figures" value={count(spending.organizations)} note="Departments, agencies and appropriation-funded Crown corporations" testId="ca-money-organizations" />
            </div>
            <p className="text-sm text-gray-600">
              Actual expenditures are what federal organizations paid out under the authorities Parliament approved (votes and
              statutory items), as published in the Public Accounts. Some large federal payments are not part of these figures: see
              {' '}<a href="#ca-money-coverage" className="text-blue-600 underline">what is not included</a>.
            </p>
          </>
        )}
      </Section>

      {spending && (
        <Section title={`What the money was spent on, ${label}`} testId="ca-money-categories">
          <p className="text-sm text-gray-600 mb-3">Actual expenditures by type (the Public Accounts' standard objects). Shares are of gross expenditures, before revenues credited to the votes.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500"><th className="py-1 font-medium">Type of spending</th><th className="py-1 font-medium text-right">Amount</th><th className="py-1 font-medium text-right w-20">Share</th></tr></thead>
            <tbody>
              {spending.categories.map((c) => (
                <tr key={c.key} className="border-t border-gray-100 align-top" data-testid="ca-money-category">
                  <td className="py-1.5 pr-2"><div className="text-gray-800">{c.label}</div><Bar share={c.share} /></td>
                  <td className="py-1.5 text-right whitespace-nowrap">{formatCad(c.value)}</td>
                  <td className="py-1.5 text-right">{formatPct(c.share)}</td>
                </tr>
              ))}
              {spending.revenues.map((r) => (
                <tr key={r.key} className="border-t border-gray-100 text-gray-600" data-testid="ca-money-revenue">
                  <td className="py-1.5">Less: {r.label.toLowerCase()} credited to the votes</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{formatCad(r.value)}</td><td />
                </tr>
              ))}
              {spending.notBrokenDown.organizations.length > 0 && (
                <tr className="border-t border-gray-100 text-gray-600" data-testid="ca-money-not-broken-down">
                  <td className="py-1.5">Not broken down by type ({spending.notBrokenDown.organizations.map(orgName).join(', ')})</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{formatCad(spending.notBrokenDown.value)}</td><td />
                </tr>
              )}
              <tr className="border-t-2 border-gray-300 font-semibold"><td className="py-1.5">Actual expenditures</td><td className="py-1.5 text-right whitespace-nowrap">{formatCad(spending.reconciliation.shown)}</td><td /></tr>
            </tbody>
          </table>
          <p className="text-xs text-gray-500 mt-2" data-testid="ca-money-reconciliation">
            {spending.reconciliation.reconciles
              ? <>Check: these lines add up to {formatCadExact(spending.reconciliation.shown)}; the Public Accounts expenditures of the same {count(spending.organizations)} organizations total {formatCadExact(spending.reconciliation.expenditures)} (difference {formatCadExact(spending.reconciliation.difference)}, source rounding).</>
              : <>These lines add up to {formatCadExact(spending.reconciliation.shown)}, which differs from the Public Accounts expenditures of {formatCadExact(spending.reconciliation.expenditures)} by {formatCadExact(spending.reconciliation.difference)}. The Public Accounts total is the reference.</>}
          </p>
          <p className="text-xs text-gray-500 mt-1">Transfer payments are grants, contributions and other transfers to people, provinces and territories, organizations and other countries, such as Old Age Security and the Canada Health Transfer. Public debt charges are the interest and other costs of the federal debt.</p>
        </Section>
      )}

      {spending && (
        <Section title={`Who spent it, ${label}`} testId="ca-money-orgs">
          <div role="radiogroup" aria-label="Group by" className="flex flex-wrap gap-2 mb-3" data-testid="ca-money-orgview">
            {[{ id: 'organizations', label: 'Organizations' }, { id: 'portfolios', label: 'Ministerial portfolios' }].map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={orgView === k.id} onClick={() => setOrgView(k.id)}
                className={`px-3 py-1 rounded-full text-sm border ${orgView === k.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>{k.label}</button>
            ))}
          </div>
          <ol className="space-y-2">
            {orgView === 'organizations' ? orgRows.map((r) => {
              const p = profiles.get(r.orgId);
              return (
                <li key={r.orgId} data-testid="ca-money-org">
                  <div className="flex justify-between gap-3 text-sm">
                    <span>
                      {p && onOpenOrg
                        ? <button type="button" className="text-blue-700 hover:underline text-left" onClick={() => onOpenOrg(p)}>{p.name}</button>
                        : <span className="text-gray-800">{orgName(r.orgId)}</span>}
                      {p && p.ministry && <span className="block text-xs text-gray-500">{p.ministry} portfolio</span>}
                    </span>
                    <span className="text-right whitespace-nowrap">{formatCad(r.expenditures)} <span className="text-gray-500">· {formatPct(r.share)}</span>
                      {r.authorities != null && <span className="block text-xs text-gray-500">Authorities {formatCad(r.authorities)}</span>}
                    </span>
                  </div>
                  <Bar share={r.share} />
                </li>
              );
            }) : portfolioRows.map((g) => (
              <li key={g.name} data-testid="ca-money-portfolio">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="text-gray-800">{g.name === 'Other' ? 'No portfolio listed' : `${g.name} portfolio`} <span className="text-xs text-gray-500">({count(g.organizations)} organization{g.organizations === 1 ? '' : 's'})</span></span>
                  <span className="whitespace-nowrap">{formatCad(g.value)} <span className="text-gray-500">· {formatPct(g.share)}</span></span>
                </div>
                <Bar share={g.share} />
              </li>
            ))}
          </ol>
          {(orgView === 'organizations' ? spending.byOrganization.length : portfolios.length) > ORG_PAGE && (
            <button type="button" className="mt-3 text-sm text-blue-700 hover:underline" onClick={() => setShowAll((v) => !v)} data-testid="ca-money-org-more">
              {showAll ? 'Show fewer' : `Show all ${count(orgView === 'organizations' ? spending.byOrganization.length : portfolios.length)}`}
            </button>
          )}
          <p className="text-xs text-gray-500 mt-3">Shares are of the actual expenditures of all organizations listed. Each organization's page has its spending by type and by program in its Budget Distribution tab.</p>
        </Section>
      )}

      {spending && functionsStatus && <CaSpendingByPurpose doc={functionsDoc} status={functionsStatus} fy={spending.fy} />}

      {spending && (
        <Section title={`Who receives the money: largest disclosed commitments, ${label}`} testId="ca-money-recipients">
          <Note testId="ca-money-commitments-note">
            These are <strong>commitments, not payments</strong>: the value of contracts and of grant and contribution agreements
            disclosed in {label}, often covering several years. They are already part of federal spending when they are paid
            (mostly as professional services, equipment and transfer payments), so they are not added to the figures above, to
            each other, or shown as a share of spending.
          </Note>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-3">
            <div data-testid="ca-money-contractors">
              <h3 className="font-semibold text-gray-800 mb-1">Suppliers: contract values disclosed</h3>
              {contractors ? (
                <>
                  <p className="text-xs text-gray-500 mb-2">Total disclosed contract value {formatCad(contractors.disclosedValue)} (new contracts plus net amendments){contractors.complete ? '' : ', year not complete'}; {count(contractors.distinct)} supplier names.</p>
                  <ol className="space-y-1 text-sm">
                    {contractors.top.map((s, i) => (
                      <li key={s.name} className="flex justify-between gap-2" data-testid="ca-money-contractor">
                        <span>{i + 1}. <Ext href={officialContractsSearchUrl({ query: s.name })}>{s.name}</Ext></span>
                        <span className="whitespace-nowrap">{formatCad(s.value)}</span>
                      </li>
                    ))}
                  </ol>
                  {onOpenContracts && <button type="button" className="mt-2 text-sm text-blue-700 hover:underline" onClick={onOpenContracts} data-testid="ca-money-open-contracts">Open Government Contracts</button>}
                </>
              ) : <Note>{contractsStatus === 'loading' || contractsStatus === 'idle' ? 'Loading contract disclosures…' : `Contract disclosures for ${label} are not available in Civic Voice.`}</Note>}
            </div>
            <div data-testid="ca-money-grantees">
              <h3 className="font-semibold text-gray-800 mb-1">Recipients: grant and contribution awards disclosed</h3>
              {recipients ? (
                <>
                  <p className="text-xs text-gray-500 mb-2">{count(recipients.awards)} awards worth {formatCad(recipients.awardValue)}{recipients.complete ? '' : ', year not complete'}; {count(recipients.distinct)} recipient names. Individuals are never named.</p>
                  <ol className="space-y-1 text-sm">
                    {recipients.top.map((r, i) => (
                      <li key={`${r.name}-${i}`} className="flex justify-between gap-2" data-testid="ca-money-grantee">
                        <span>{i + 1}. <Ext href={officialGrantsSearchUrl({ query: r.name })}>{r.name}</Ext>{r.location && <span className="text-xs text-gray-500"> ({r.location})</span>}</span>
                        <span className="whitespace-nowrap">{formatCad(r.value)}</span>
                      </li>
                    ))}
                  </ol>
                  {onOpenGrants && <button type="button" className="mt-2 text-sm text-blue-700 hover:underline" onClick={onOpenGrants} data-testid="ca-money-open-grants">Open Grants &amp; Contributions</button>}
                </>
              ) : <Note>{grantsStatus === 'loading' || grantsStatus === 'idle' ? 'Loading grant disclosures…' : `Grant and contribution disclosures for ${label} are not available in Civic Voice.`}</Note>}
            </div>
          </div>
        </Section>
      )}

      <section id="ca-money-coverage" className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4" data-testid="ca-money-coverage">
        <h2 className="text-lg font-bold text-gray-800 mb-3">What these figures include and do not include</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-sm text-gray-700">
          <li><strong>Employment Insurance benefits</strong> are not included. They are paid from the Employment Insurance Operating Account, not under the departmental authorities shown here.</li>
          <li><strong>The Canada Child Benefit</strong> is not included. It is delivered through the tax system and does not appear as a program expenditure of the Canada Revenue Agency here.</li>
          <li><strong>Crown corporations</strong> appear only for the money Parliament appropriates to them. What they spend from their own revenues or borrowing is not included, and many have no Public Accounts figures at all.</li>
          <li><strong>Basis:</strong> these are expenditures against parliamentary authorities. The government's total expenses in the <Ext href={ANNUAL_FINANCIAL_REPORT}>Annual Financial Report</Ext> are prepared on a different (accrual) basis and include the items above, so the two totals differ.</li>
          <li><strong>Authorities are not spending:</strong> unused authorities lapse or are carried forward. Authorities are shown for context and never added to expenditures.</li>
          <li><strong>Contract and grant values are commitments</strong> disclosed in a year, often for several years. They are shown as "who receives", never as spending.</li>
          <li>Nothing here is a measure of waste, value for money or wrongdoing.</li>
        </ul>
      </section>

      <p className="text-xs text-gray-500 mb-6" data-testid="ca-money-attribution">
        Sources: Public Accounts of Canada and Departmental Results via GC InfoBase (Treasury Board of Canada Secretariat);
        proactive disclosure of contracts and of grants and contributions (open.canada.ca).
        {summary.sources.length > 0 && <> Datasets: {summary.sources.map((s, i) => <React.Fragment key={s.key || s.url}>{i > 0 && ' · '}<Ext href={s.url}>{s.name}</Ext></React.Fragment>)}.</>}
        {' '}Contains information licensed under the <Ext href={(summary.licence && summary.licence.url) || 'https://open.canada.ca/en/open-government-licence-canada'}>Open Government Licence – Canada</Ext>. Not an official version.
      </p>
    </div>
  );
}
