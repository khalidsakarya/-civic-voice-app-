import React, { useEffect, useState } from 'react';
import { organizationBudget, formatPct, formatChange, formatCadExact } from '../utils/canadianBudget';
import { formatCad, fyLabel, organizationLinks } from '../utils/canadianOrganizations';

const Ext = ({ href, children, testId }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline" data-testid={testId}>{children} ↗</a>
);
const Section = ({ title, children, testId }) => (
  <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4" data-testid={testId}>
    <h2 className="text-lg font-bold text-gray-800 mb-3">{title}</h2>
    {children}
  </section>
);
const Unavailable = ({ children, testId }) => <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded p-3" role="note" data-testid={testId}>{children}</p>;
/** A horizontal bar; the value is always printed as text beside it, so the bar is decorative. */
const Bar = ({ share, tone = 'bg-blue-500' }) => (
  <div className="h-2.5 bg-gray-100 rounded" aria-hidden="true">
    <div className={`h-2.5 rounded ${tone}`} style={{ width: `${Math.max(0, Math.min(1, share || 0)) * 100}%` }} />
  </div>
);
const Figure = ({ label, value, note, testId }) => (
  <div className="rounded-lg border border-gray-200 p-3" data-testid={testId}>
    <p className="text-xs text-gray-500">{label}</p>
    <p className="text-lg font-semibold text-gray-800">{value == null ? '—' : formatCad(value)}</p>
    <p className="text-xs text-gray-500 mt-0.5">{note}</p>
  </div>
);

/**
 * Budget Distribution tab of an organization profile. `loadBudget(fy)` returns { status, summary, fy, year } (see
 * utils/canadianBudget.loadBudget); data is loaded only when this tab is shown.
 */
export default function CaBudgetDistribution({ org, loadBudget }) {
  const [fy, setFy] = useState(null);
  const [state, setState] = useState({ status: 'loading', summary: null, fy: null, year: null });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, status: 'loading' }));
    loadBudget(fy).then((r) => { if (live) setState(r); }).catch(() => { if (live) setState({ status: 'error', summary: null, fy: null, year: null }); });
    return () => { live = false; };
  }, [fy, loadBudget]);

  const links = organizationLinks(org);
  if (state.status === 'loading' && !state.summary) return <p className="text-sm text-gray-500 italic text-center py-8" role="status">Loading official budget data…</p>;
  if (state.status === 'unavailable' || (!state.summary && state.status !== 'loading')) {
    return (
      <Section title="Budget Distribution" testId="ca-budget-unavailable">
        <Unavailable>The official budget breakdowns are not available in Civic Voice yet. They are published by the Treasury Board of Canada Secretariat on <Ext href={links.finances}>GC InfoBase</Ext>.</Unavailable>
      </Section>
    );
  }
  const { summary } = state;
  const b = state.year ? organizationBudget(state.year, org.orgId, summary) : null;
  const label = fyLabel(state.fy);
  const dataset = summary.sources.find((s) => s.key === 'standardObjects') || summary.sources[0];

  return (
    <div data-testid="ca-budget">
      <Section title="Budget Distribution" testId="ca-budget-overview">
        <label className="block text-sm text-gray-700 mb-3">
          <span className="mr-2">Fiscal year</span>
          <select className="border border-gray-300 rounded px-2 py-1 text-sm" value={state.fy || ''} onChange={(e) => setFy(e.target.value)} data-testid="ca-budget-fy">
            {summary.years.map((y) => <option key={y.fy} value={y.fy}>{fyLabel(y.fy)}{y.planOnly ? ' (planned only)' : ''}</option>)}
          </select>
          {state.status === 'loading' && <span className="ml-2 text-gray-500 italic" role="status">Loading…</span>}
        </label>
        {state.status === 'error' && <Unavailable testId="ca-budget-error">The figures for {label} could not be loaded. Please try again later.</Unavailable>}
        {state.status === 'ready' && !b && (
          <Unavailable testId="ca-budget-no-org">
            No budget figures are published for this organization for {label} in the Public Accounts of Canada or the Departmental Plans and Results Reports.{' '}
            {org.form === 'spec_op_agency' && 'Special operating agencies are reported as part of their parent department, so their spending is included in that department\'s figures.'}
            {org.form === 'crown_corp' && 'Many Crown corporations are funded mostly by their own revenues and report through their own annual reports instead.'}
          </Unavailable>
        )}
        {b && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Figure label="Total authorities available" value={b.authorities} note={b.planOnly ? 'Published after the year ends (Public Accounts)' : 'What Parliament made available (Public Accounts)'} testId="ca-budget-authorities" />
              <Figure label="Planned spending" value={b.plannedTotal} note={b.plannedTotal == null ? 'No Departmental Plan published' : 'Set before the year (Departmental Plan)'} testId="ca-budget-planned" />
              <Figure label="Actual expenditures" value={b.expenditures} note={b.planOnly ? 'Published after the year ends (Public Accounts)' : 'What was spent (Public Accounts)'} testId="ca-budget-actual" />
            </div>
            <p className="text-xs text-gray-500 mt-3">
              These are three different figures and are not added together. Total authorities available are the amounts Parliament made available for the year through the Estimates and statutory authorities, as reported in the Public Accounts; planned spending is the
              Departmental Plan figure prepared before the year began and does not include funding approved later; actual expenditures are the amounts recorded in the Public Accounts of Canada.
            </p>
          </>
        )}
      </Section>

      {b && (
        <Section title={`Actual expenditures by type, ${label}`} testId="ca-budget-objects">
          {b.planOnly ? (
            <Unavailable>Actual expenditures by type for {label} will be published in the Public Accounts of Canada after the fiscal year ends.</Unavailable>
          ) : !b.objects ? (
            <Unavailable testId="ca-budget-objects-unavailable">The Public Accounts of Canada publish no breakdown by type of expenditure (standard object) for this organization for {label}.</Unavailable>
          ) : (
            <>
              <table className="min-w-full text-sm">
                <caption className="sr-only">Expenditures by standard object, {label}</caption>
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-3 font-medium">Type (standard object)</th><th className="py-2 pr-3 font-medium text-right">Amount</th><th className="py-2 pr-3 font-medium text-right">Share</th><th className="py-2 w-1/4"><span className="sr-only">Bar</span></th></tr></thead>
                <tbody>
                  {b.objects.rows.map((r) => (
                    <tr key={r.key} className="border-b last:border-0">
                      <td className="py-1.5 pr-3">{r.label}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatCad(r.value)}</td>
                      <td className="py-1.5 pr-3 text-right">{formatPct(r.share)}</td>
                      <td className="py-1.5"><Bar share={r.share} /></td>
                    </tr>
                  ))}
                  <tr className="border-t font-medium"><td className="py-1.5 pr-3">Gross expenditures</td><td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatCad(b.objects.gross)}</td><td className="py-1.5 pr-3 text-right">100%</td><td /></tr>
                  {b.objects.revenues.map((r) => (
                    <tr key={r.key}><td className="py-1.5 pr-3 text-gray-600">Less: {r.label.toLowerCase()} credited to the vote</td><td className="py-1.5 pr-3 text-right whitespace-nowrap text-gray-600">{formatCad(r.value)}</td><td /><td /></tr>
                  ))}
                  <tr className="font-semibold"><td className="py-1.5 pr-3">Net expenditures</td><td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatCad(b.objects.net)}</td><td /><td /></tr>
                </tbody>
              </table>
              <p className="text-xs text-gray-500 mt-2" data-testid="ca-budget-objects-reconciliation">
                {b.objects.reconciles === true && <>Net expenditures equal the Public Accounts expenditures of {formatCadExact(b.expenditures)} (within rounding).</>}
                {b.objects.reconciles === false && <>Net expenditures by type ({formatCadExact(b.objects.net)}) differ from the Public Accounts expenditures ({formatCadExact(b.expenditures)}) by {formatCadExact(b.objects.difference)}, as published.</>}
                {' '}Shares are of gross expenditures, before revenues credited to the vote. Standard objects are the official expenditure categories of the Public Accounts of Canada.
              </p>
            </>
          )}
        </Section>
      )}

      {b && (
        <Section title={`Spending by program, ${label}`} testId="ca-budget-programs">
          {!b.programs ? (
            <Unavailable testId="ca-budget-programs-unavailable">No program-level spending is published for this organization for {label} (Departmental Plans and Departmental Results Reports).</Unavailable>
          ) : (
            <>
              <p className="text-sm text-gray-600 mb-3">
                {b.planOnly && `Planned spending by program from the ${label} Departmental Plan. Shares are of total planned spending.`}
                {!b.planOnly && b.programs.plannedTotal != null && `Actual spending by program from the ${label} Departmental Results Report, with the planned spending from that year's Departmental Plan. Shares are of total actual spending.`}
                {!b.planOnly && b.programs.plannedTotal == null && `Actual spending by program for ${label}, as published in GC InfoBase's federal program data. No Departmental Plan figures are published for this organization. Shares are of total actual spending.`}
              </p>
              {b.programs.groups.map((g) => (
                <div key={g.name || 'none'} className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-1">{g.name || 'Not assigned to a core responsibility in the published data'} <span className="font-normal text-gray-500">· {formatCad(g.total)}</span></h3>
                  <table className="min-w-full text-sm">
                    <thead><tr className="text-left text-gray-500 border-b"><th className="py-1.5 pr-3 font-medium">Program</th><th className="py-1.5 pr-3 font-medium text-right">Planned</th>{!b.planOnly && <th className="py-1.5 pr-3 font-medium text-right">Actual</th>}<th className="py-1.5 pr-3 font-medium text-right">Share</th><th className="py-1.5 w-1/5"><span className="sr-only">Bar</span></th></tr></thead>
                    <tbody>
                      {g.rows.map((r) => (
                        <tr key={r.code} className="border-b last:border-0">
                          <td className="py-1.5 pr-3">{r.name}</td>
                          <td className="py-1.5 pr-3 text-right whitespace-nowrap">{r.planned == null ? '—' : formatCad(r.planned)}</td>
                          {!b.planOnly && <td className="py-1.5 pr-3 text-right whitespace-nowrap">{r.actual == null ? '—' : formatCad(r.actual)}</td>}
                          <td className="py-1.5 pr-3 text-right">{formatPct(r.share)}</td>
                          <td className="py-1.5"><Bar share={r.share} tone="bg-indigo-500" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              {!b.planOnly && b.programs.actualTotal != null && b.expenditures != null && (
                <p className="text-xs text-gray-500" data-testid="ca-budget-programs-reconciliation">
                  {b.programs.reconciles
                    ? <>Actual spending by program adds up to the Public Accounts expenditures of {formatCadExact(b.expenditures)} (within rounding).</>
                    : <>Actual spending by program ({formatCadExact(b.programs.actualTotal)}) differs from the Public Accounts expenditures ({formatCadExact(b.expenditures)}) by {formatCadExact(b.programs.difference)}, as published.</>}
                </p>
              )}
            </>
          )}
        </Section>
      )}

      {b && !b.planOnly && (
        <Section title={`Planned versus actual spending, ${label}`} testId="ca-budget-comparison">
          {!b.comparison ? (
            <Unavailable testId="ca-budget-comparison-unavailable">Planned and actual spending cannot be compared for {label}: this organization {b.programs ? 'published no Departmental Plan figures for its programs for that year' : 'published no program spending for that year'}.</Unavailable>
          ) : (
            <>
              <p className="text-sm text-gray-700 mb-2">
                For the {b.comparison.rows.length} program{b.comparison.rows.length === 1 ? '' : 's'} with both figures, actual spending was <strong>{formatCad(b.comparison.actual)}</strong> against planned spending of <strong>{formatCad(b.comparison.planned)}</strong>
                {' '}({formatChange(b.comparison.pct)}).
              </p>
              <table className="min-w-full text-sm">
                <caption className="sr-only">Planned and actual spending by program, {label}</caption>
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-1.5 pr-3 font-medium">Program</th><th className="py-1.5 pr-3 font-medium text-right">Planned</th><th className="py-1.5 pr-3 font-medium text-right">Actual</th><th className="py-1.5 font-medium text-right">Difference</th></tr></thead>
                <tbody>
                  {b.comparison.rows.map((r) => (
                    <tr key={r.code} className="border-b last:border-0">
                      <td className="py-1.5 pr-3">{r.name}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatCad(r.planned)}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatCad(r.actual)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{r.difference > 0 ? '+' : ''}{formatCad(r.difference)}{r.pct != null && <span className="text-gray-500"> ({formatChange(r.pct)})</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {b.comparison.notComparable.length > 0 && (
                <p className="text-xs text-gray-500 mt-2" data-testid="ca-budget-not-comparable">Not compared, because only one of the two figures is published: {b.comparison.notComparable.map((p) => p.name).join('; ')}.</p>
              )}
              <p className="text-xs text-gray-500 mt-2">Both figures come from the same reporting cycle and accounting basis: the Departmental Plan (planned) and Departmental Results Report (actual) for {label}. Differences are as published; departments explain them in their Departmental Results Reports. They are not an assessment of performance.</p>
            </>
          )}
        </Section>
      )}

      <p className="text-xs text-gray-500 mt-2" data-testid="ca-budget-attribution">
        Sources: Treasury Board of Canada Secretariat, GC InfoBase: Public Accounts of Canada (authorities and expenditures; expenditures by standard object) and Departmental Plans and Departmental Results Reports (program spending)
        {summary.retrievedAt ? `, retrieved ${new Date(summary.retrievedAt).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}` : ''}.{' '}
        {dataset && <Ext href={dataset.url} testId="ca-budget-dataset">Official datasets</Ext>}{' · '}
        <Ext href={links.finances} testId="ca-budget-infobase">This organization's finances on GC InfoBase</Ext>{' · '}
        <Ext href={links.results}>Plans and results on GC InfoBase</Ext>.{' '}
        Contains information licensed under the {summary.licence ? <Ext href={summary.licence.url}>{summary.licence.name}</Ext> : 'Open Government Licence – Canada'}. Not an official version.
      </p>
    </div>
  );
}
