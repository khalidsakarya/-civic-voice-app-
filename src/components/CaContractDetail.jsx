import React from 'react';
import { contractLinks, formatCadExact, quarterLabel, fyLabel } from '../utils/canadianContracts';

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
 * One federal contract as last disclosed by the department: original value and amended total kept apart, the amendments
 * disclosed in the fiscal year, the recorded procurement procedure, and the official record links. Citizen opinion is a
 * separate, labelled section.
 */
export default function CaContractDetail({ contract: c, summary, organization, onOrganization, retrievedLabel, opinion }) {
  const links = contractLinks(c);
  const L = summary.labels || {};
  const dept = summary.departments[c.org] || c.org;
  const competitive = summary.competitive.includes(c.method);
  const amended = c.originalValue != null && c.totalValue !== c.originalValue;
  return (
    <div data-testid="ca-contract-detail">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 mb-4">
        <p className="text-sm text-gray-500 mb-1">
          {organization && onOrganization
            ? <button type="button" className="text-blue-700 hover:underline" onClick={onOrganization} data-testid="ca-contract-org-link">{dept}</button>
            : dept}
          {' · '}{fyLabel(c.fiscalYear)}{c.rank ? ` · #${c.rank} by value` : ''}
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">{c.vendor}</h1>
        {c.description && <p className="text-gray-700 mt-2">{c.description}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          <div className="border border-gray-100 rounded p-3" data-testid="ca-contract-original">
            <p className="text-xs text-gray-500">Original contract value</p>
            <p className="text-xl font-bold text-gray-800">{c.originalValue != null ? formatCadExact(c.originalValue) : 'Not disclosed'}</p>
          </div>
          <div className="border border-gray-100 rounded p-3" data-testid="ca-contract-total">
            <p className="text-xs text-gray-500">{amended ? 'Total value including amendments' : 'Total contract value'}</p>
            <p className="text-xl font-bold text-gray-800">{formatCadExact(c.totalValue)}</p>
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-2">Values as disclosed. Treasury Board guidance asks departments to report them in Canadian dollars, including applicable taxes. A disclosed value is the amount committed, not the amount paid.</p>
      </div>

      {c.alsoDisclosedBy.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4 text-sm text-gray-700" data-testid="ca-contract-cross-dept">
          The same procurement number, supplier and award date are also disclosed by {c.alsoDisclosedBy.map((o) => summary.departments[o] || o).join(', ')}.
          Each department's disclosure is shown as reported; they are not combined.
        </div>
      )}

      <Section title="Contract details" testId="ca-contract-facts">
        <dl className="divide-y divide-gray-100">
          {c.awardDate && <Fact label="Contract date">{c.awardDate}</Fact>}
          {c.startDate && <Fact label="Contract period start">{c.startDate}</Fact>}
          {c.endDate && <Fact label="Delivery or end date">{c.endDate}</Fact>}
          <Fact label="Solicitation procedure">
            {c.method ? `${(L.method && L.method[c.method]) || c.method}` : 'Not recorded'}
            {c.method && <span className="text-gray-500">{competitive ? ' (competitive)' : c.method === 'TN' ? ' (non-competitive)' : ''}</span>}
          </Fact>
          {c.limitedTendering.length > 0 && (
            <Fact label="Limited tendering reason">{c.limitedTendering.map((x) => (L.limitedTendering && L.limitedTendering[x]) || x).join('; ')}</Fact>
          )}
          {c.bids != null && c.bids > 0 && <Fact label="Number of bids">{c.bids}</Fact>}
          {c.commodity && <Fact label="Commodity type">{(L.commodity && L.commodity[c.commodity]) || c.commodity}</Fact>}
          {c.standingOffer && <Fact label="Standing offer or supply arrangement">{c.standingOffer} <span className="text-gray-500">(this contract is a call-up against it)</span></Fact>}
          {c.vendorCountry && <Fact label="Supplier country">{c.vendorCountry}</Fact>}
          <Fact label={`Disclosed in ${fyLabel(c.fiscalYear)} as`}>{c.firstDisclosedAs === 'A' ? 'An amendment to a contract entered into earlier' : c.firstDisclosedAs === 'C' ? 'A new contract' : c.firstDisclosedAs === 'SOSA' ? 'A standing offer or supply arrangement' : 'Not recorded'}</Fact>
          <Fact label="Last disclosed">{quarterLabel(c.period)}{c.disclosures > 1 ? ` (${c.disclosures} disclosure records in ${fyLabel(c.fiscalYear)})` : ''}</Fact>
        </dl>
      </Section>

      <Section title="Amendments" testId="ca-contract-amendments">
        {c.amendments.length === 0 ? (
          <p className="text-sm text-gray-500">No amendment to this contract was disclosed in {fyLabel(c.fiscalYear)}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b">
                <th className="py-2 pr-3 font-medium">Disclosed</th><th className="py-2 pr-3 font-medium">Amendment value</th><th className="py-2 font-medium">Total after amendment</th>
              </tr></thead>
              <tbody>{c.amendments.map((a) => (
                <tr key={a.reference || a.period} className="border-b last:border-0">
                  <td className="py-2 pr-3">{quarterLabel(a.period)}</td>
                  <td className="py-2 pr-3">{a.value != null ? formatCadExact(a.value) : 'Not disclosed'}</td>
                  <td className="py-2">{a.totalValue != null ? formatCadExact(a.totalValue) : ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="text-sm mt-2">
          Amendments disclosed in {fyLabel(c.fiscalYear)} are listed here. <Ext href={links.amendments} testId="ca-contract-amendment-history">Full amendment history (open.canada.ca)</Ext>
        </p>
      </Section>

      <Section title="Official record" testId="ca-contract-record">
        <dl className="divide-y divide-gray-100">
          <Fact label="Procurement identification number">{c.procurementId}</Fact>
          <Fact label="Reference number">{c.reference}</Fact>
        </dl>
        <ul className="space-y-1.5 text-sm mt-3">
          <li><Ext href={links.record} testId="ca-contract-official-record">This disclosure on open.canada.ca</Ext></li>
          <li><Ext href={links.search}>Search for this procurement number</Ext></li>
        </ul>
      </Section>

      {opinion}

      <p className="text-xs text-gray-500 mt-4" data-testid="ca-contract-attribution">
        Source: Treasury Board of Canada Secretariat, Proactive Publication – Contracts over $10,000{retrievedLabel ? `, retrieved ${retrievedLabel}` : ''}.
        Contains information licensed under the{' '}
        {summary.licence ? <Ext href={summary.licence.url}>{summary.licence.name}</Ext> : 'Open Government Licence – Canada'}. Not an official version.
      </p>
    </div>
  );
}
