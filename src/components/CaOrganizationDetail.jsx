import React, { useState } from 'react';
import { matchMinisters, organizationLinks, formatCad, fyLabel } from '../utils/canadianOrganizations';

export const OAG_REPORTS_URL = 'https://www.canada.ca/en/auditor-general/our-work/audit-reports.html';

const Ext = ({ href, children, testId }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-800 underline" data-testid={testId}>{children} ↗</a>
);
const Section = ({ title, children, testId }) => (
  <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4" data-testid={testId}>
    <h2 className="text-lg font-bold text-gray-800 mb-3">{title}</h2>
    {children}
  </section>
);
const Fact = ({ label, children }) => (
  <div className="py-1.5 sm:grid sm:grid-cols-3 sm:gap-4">
    <dt className="text-sm text-gray-500">{label}</dt>
    <dd className="text-sm text-gray-800 sm:col-span-2">{children}</dd>
  </div>
);

/**
 * One federal organization: official GC InfoBase facts, the responsible ministers (joined to the official ministry by exact
 * office title), Public Accounts spending, transfer payments, FTEs, and links to the official transparency records.
 * Citizen opinion is a separate, labelled section; it is never a rating of the organization.
 * `budget` and `grants` (optional) are the Budget Distribution and Grants & Contributions tabs' content; each is rendered
 * (and so loads its data) only when chosen.
 */
const TABS = [{ id: 'profile', label: 'Profile' }, { id: 'budget', label: 'Budget Distribution' }, { id: 'grants', label: 'Grants & Contributions' }];

export default function CaOrganizationDetail({ org, data, ministry, retrievedLabel, opinion, onShowContracts = null, budget = null, grants = null }) {
  const [tab, setTab] = useState('profile');
  const links = organizationLinks(org);
  const ministers = matchMinisters(org.ministerTitles, ministry);
  const pa = org.publicAccounts;
  const tp = org.transferPayments;
  const content = { budget, grants };
  const tabs = TABS.filter((t) => t.id === 'profile' || content[t.id]);
  const hasTabs = tabs.length > 1;
  const shown = tabs.some((t) => t.id === tab) ? tab : 'profile';
  return (
    <div data-testid="ca-org-detail">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4">
        <p className="text-sm text-gray-500 mb-1">{org.formLabel}{org.ministry ? ` · ${org.ministry} portfolio` : ''}</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">{org.name}</h1>
        {org.legalTitle && org.legalTitle !== org.name && <p className="text-sm text-gray-600 mt-1">Legal title: {org.legalTitle}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-sm">
          {links.website && <Ext href={links.website} testId="ca-org-website">Official website</Ext>}
          <Ext href={links.profile} testId="ca-org-infobase">Profile on GC InfoBase</Ext>
        </div>
      </div>

      {hasTabs && (
        <div role="tablist" aria-label="Organization views" className="flex flex-wrap gap-2 mb-4" data-testid="ca-org-tabs">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" id={`ca-org-tab-${t.id}`} aria-selected={shown === t.id} aria-controls={`ca-org-panel-${t.id}`} onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold border ${shown === t.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
              {t.label}
            </button>
          ))}
        </div>
      )}

      {shown === 'budget' && <div role="tabpanel" id="ca-org-panel-budget" aria-labelledby="ca-org-tab-budget">{budget}</div>}
      {shown === 'grants' && <div role="tabpanel" id="ca-org-panel-grants" aria-labelledby="ca-org-tab-grants">{grants}</div>}

      {shown === 'profile' && (<div role={hasTabs ? 'tabpanel' : undefined} id={hasTabs ? 'ca-org-panel-profile' : undefined} aria-labelledby={hasTabs ? 'ca-org-tab-profile' : undefined}>
      <Section title="Mandate" testId="ca-org-mandate">
        {org.description
          ? <p className="text-gray-700">{org.description}</p>
          : <p className="text-sm text-gray-500">No description is published for this organization.</p>}
        <p className="text-xs text-gray-500 mt-2">Description (raison d'être) as published by the Treasury Board of Canada Secretariat on GC InfoBase.</p>
        <dl className="mt-3 divide-y divide-gray-100">
          {org.enablingInstrument && <Fact label="Enabling instrument">{org.enablingInstrument}</Fact>}
          {org.incorporatedYear && <Fact label="Year of incorporation">{org.incorporatedYear}</Fact>}
          {org.abbr && <Fact label="Acronym">{org.abbr}</Fact>}
          {org.auditor && <Fact label="External auditor">{org.auditor}</Fact>}
        </dl>
      </Section>

      <Section title="Responsible ministers" testId="ca-org-ministers">
        {org.form === 'agents_parl' && (
          <p className="text-sm text-gray-600 mb-2">Agents of Parliament report directly to Parliament. The minister listed below is the appropriate minister named by GC InfoBase for administrative purposes.</p>
        )}
        {ministers.length === 0 ? (
          <p className="text-sm text-gray-500">GC InfoBase lists no appropriate minister for this organization.</p>
        ) : (
          <ul className="space-y-1.5">
            {ministers.map((m) => (
              <li key={m.title} className="text-sm text-gray-800">
                <span className="font-medium">{m.title}</span>
                {m.person ? (
                  <>
                    {': '}
                    {m.person.sourceUrl ? <Ext href={m.person.sourceUrl}>{m.person.name}</Ext> : m.person.name}
                    {m.person.role === 'secretary_of_state' && <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">Secretary of State (not a member of Cabinet)</span>}
                  </>
                ) : (
                  <span className="text-gray-500"> (no member of the current ministry holds exactly this title)</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-gray-500 mt-2">Titles: GC InfoBase. Office holders: House of Commons, Current Ministry, and the Office of the Prime Minister (pm.gc.ca).</p>
      </Section>

      <Section title="Spending (Public Accounts of Canada)" testId="ca-org-spending">
        {pa.length === 0 ? (
          <p className="text-sm text-gray-500">No appropriations are recorded for this organization in the Public Accounts of Canada for the last five years. Many Crown corporations are funded by their own revenues.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-2 pr-4 font-medium">Fiscal year</th>
                  <th className="py-2 pr-4 font-medium">Total authorities available</th>
                  <th className="py-2 font-medium">Expenditures</th>
                </tr>
              </thead>
              <tbody>
                {pa.map((r) => (
                  <tr key={r.fy} className="border-b last:border-0">
                    <td className="py-2 pr-4">{fyLabel(r.fy)}</td>
                    <td className="py-2 pr-4">{formatCad(r.authorities)}</td>
                    <td className="py-2">{formatCad(r.expenditures)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-gray-500 mt-2">
          Authorities are the amounts Parliament made available (voted and statutory); expenditures are the amounts used. Source: Public Accounts of Canada, via GC InfoBase.{' '}
          <Ext href={links.finances}>Detailed finances</Ext>
        </p>
      </Section>

      <Section title="Grants, contributions and other transfer payments" testId="ca-org-transfers">
        {tp ? (
          <dl className="divide-y divide-gray-100">
            <Fact label={`Grants paid, ${fyLabel(tp.fy)}`}>{formatCad(tp.grants)}</Fact>
            <Fact label={`Contributions paid, ${fyLabel(tp.fy)}`}>{formatCad(tp.contributions)}</Fact>
            {tp.other !== 0 && <Fact label={`Other transfer payments, ${fyLabel(tp.fy)}`}>{formatCad(tp.other)}</Fact>}
          </dl>
        ) : (
          <p className="text-sm text-gray-500">No transfer payments are recorded for this organization in the Public Accounts{data.years.publicAccounts ? ` for ${fyLabel(data.years.publicAccounts)}` : ''}.</p>
        )}
        {grants && <p className="text-sm mt-2"><button type="button" onClick={() => setTab('grants')} className="text-blue-600 hover:text-blue-800 underline" data-testid="ca-org-show-grants">Recipients, amounts and programs of disclosed grants and contributions (Grants &amp; Contributions tab)</button></p>}
        {links.grants && <p className="text-sm mt-2"><Ext href={links.grants} testId="ca-org-grants">Individual grants and contributions (proactive disclosure)</Ext></p>}
      </Section>

      <Section title="People and plans" testId="ca-org-people">
        {org.ftes.actual || org.ftes.planned || org.plannedSpending ? (
          <dl className="divide-y divide-gray-100">
            {org.ftes.actual && <Fact label={`Actual full-time equivalents, ${fyLabel(org.ftes.actual.fy)}`}>{org.ftes.actual.value.toLocaleString('en-CA')} <span className="text-gray-500">(Departmental Results Report)</span></Fact>}
            {org.ftes.planned && <Fact label={`Planned full-time equivalents, ${fyLabel(org.ftes.planned.fy)}`}>{org.ftes.planned.value.toLocaleString('en-CA')} <span className="text-gray-500">(Departmental Plan)</span></Fact>}
            {org.plannedSpending && <Fact label={`Planned spending, ${fyLabel(org.plannedSpending.fy)}`}>{formatCad(org.plannedSpending.value)} <span className="text-gray-500">(Departmental Plan)</span></Fact>}
          </dl>
        ) : (
          <p className="text-sm text-gray-500">This organization does not publish a Departmental Plan or Departmental Results Report in the GC InfoBase dataset.</p>
        )}
        <p className="text-sm mt-2"><Ext href={links.results} testId="ca-org-results">Departmental plans, results and performance indicators (GC InfoBase)</Ext></p>
      </Section>

      <Section title="Transparency and oversight" testId="ca-org-transparency">
        <ul className="space-y-1.5 text-sm">
          {onShowContracts && (
            <li><button type="button" onClick={onShowContracts} className="text-blue-600 hover:text-blue-800 underline" data-testid="ca-org-show-contracts">Largest contracts disclosed by this organization (Government Contracts)</button></li>
          )}
          {links.contracts && <li><Ext href={links.contracts} testId="ca-org-contracts">Contracts over $10,000 (proactive disclosure)</Ext></li>}
          {links.travel && <li><Ext href={links.travel}>Travel expenses of senior officials (proactive disclosure)</Ext></li>}
          {links.hospitality && <li><Ext href={links.hospitality}>Hospitality expenses (proactive disclosure)</Ext></li>}
          {links.evaluations && <li><Ext href={links.evaluations} testId="ca-org-evaluations">Evaluation reports published by the organization</Ext></li>}
          <li><Ext href={OAG_REPORTS_URL}>Audit reports of the Auditor General of Canada (all organizations)</Ext></li>
        </ul>
        {!links.contracts && <p className="text-xs text-gray-500 mt-2">This organization is not matched to an Open Government Portal publisher, so no proactive disclosure links are shown.</p>}
      </Section>

      {opinion}

      <p className="text-xs text-gray-500 mt-4" data-testid="ca-org-attribution">
        Sources: Treasury Board of Canada Secretariat, GC InfoBase (Federal Organizations; Public Accounts of Canada; Departmental Plans and
        Departmental Results Reports){retrievedLabel ? `, retrieved ${retrievedLabel}` : ''}. Contains information licensed under the{' '}
        {data.licence ? <Ext href={data.licence.url}>{data.licence.name}</Ext> : 'Open Government Licence – Canada'}. Not an official version.
      </p>
      </div>)}
    </div>
  );
}
