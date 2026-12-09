import React, { useEffect, useMemo, useState } from 'react';
import {
  GRANT_TYPES, CA_GRANT_VALUE_BANDS, filterGrants, recipientLabel, locationLabel, grantDepartmentOptions, departmentNames, pct,
  grantLinks, officialGrantsSearchUrl, fyLabel, quarterLabel,
} from '../utils/canadianGrants';
import { formatCad } from '../utils/canadianOrganizations';
import { formatCadExact } from '../utils/canadianContracts';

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
const Figure = ({ label, value, note, testId }) => (
  <div className="rounded-lg border border-gray-200 p-3" data-testid={testId}>
    <p className="text-xs text-gray-500">{label}</p>
    <p className="text-lg font-semibold text-gray-800">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}
  </div>
);
const Bar = ({ share }) => (
  <div className="h-2 bg-gray-100 rounded" aria-hidden="true"><div className="h-2 rounded bg-blue-500" style={{ width: `${Math.max(0, Math.min(1, share || 0)) * 100}%` }} /></div>
);
const count = (n) => Number(n || 0).toLocaleString('en-CA');
const RTYPES = {
  A: 'Indigenous recipients', F: 'For-profit organizations', G: 'Government', I: 'International (non-government)',
  N: 'Not-for-profit organizations and charities', O: 'Other', P: 'Individuals or sole proprietorships', S: 'Academia', none: 'Not recorded',
};
const PAGE = 50;

/**
 * Grants & Contributions. With `org` (an organization profile): that organization's disclosed awards and separately
 * disclosed amendments, from its own document. Without: all organizations, the largest awards of the chosen year.
 * `loadGrants({ org, orgId, fy })` returns { status, summary, fy, org, orgDoc, agreements } (utils/canadianGrants.loadGrants).
 * A profile is joined by its Open Government code, or, when it has none, by the GC InfoBase id the summary links to a code.
 * `orgs` (profiles) and `onOpenOrg` link a department to its profile.
 */
export default function CaGrants({ org = null, orgs = [], loadGrants, onOpenOrg = null }) {
  const ownCode = org ? org.openGovOrg || null : null;
  const orgId = org ? org.orgId : null;
  const [fy, setFy] = useState(null);
  const [state, setState] = useState({ status: 'loading', summary: null, fy: null, org: null, orgDoc: null, agreements: null });
  const [filters, setFilters] = useState({ query: '', type: 'all', value: 'all', org: 'all' });
  const [kind, setKind] = useState('awards');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(null);
  const [allDepts, setAllDepts] = useState(false);

  const scoped = !!org;
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, status: 'loading' }));
    // An organization's document holds every year: it is loaded once; the all-organizations view loads per year.
    loadGrants(scoped ? (ownCode ? { org: ownCode } : { orgId }) : { fy }).then((r) => { if (live) setState(r); })
      .catch(() => { if (live) setState({ status: 'error', summary: null, fy: null, org: null, orgDoc: null, agreements: null }); });
    return () => { live = false; };
  }, [scoped, ownCode, orgId, scoped ? null : fy, loadGrants]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(PAGE); setOpen(null); }, [fy, filters, kind]);

  const og = scoped ? ownCode || state.org || null : null;
  const summary = state.summary;
  const year = summary ? (summary.years.find((y) => y.fy === (fy || state.fy)) || summary.years.find((y) => y.fy === summary.defaultYear)) : null;
  const orgYear = scoped && state.orgDoc && year ? state.orgDoc.years.find((y) => y.fy === year.fy) || null : null;
  const departments = useMemo(() => departmentNames(summary), [summary]);
  const profileByOg = useMemo(() => {
    const m = new Map((orgs || []).filter((o) => o.openGovOrg).map((o) => [o.openGovOrg, o]));
    for (const [code, e] of Object.entries((summary && summary.organizations) || {})) {
      const p = e.profileOrgId != null && !m.has(code) ? (orgs || []).find((o) => o.orgId === e.profileOrgId && !o.openGovOrg) : null;
      if (p) m.set(code, p);
    }
    return m;
  }, [orgs, summary]);
  const amendmentsView = scoped && kind === 'amendments' && !!orgYear && orgYear.amendments.length > 0;
  const list = useMemo(() => (scoped ? (orgYear ? (amendmentsView ? orgYear.amendments : orgYear.largest) : []) : (state.agreements || [])), [scoped, orgYear, amendmentsView, state.agreements]);
  const filtered = useMemo(() => filterGrants(list, { ...filters, departments }), [list, filters, departments]);
  const deptOptions = useMemo(() => (scoped ? [] : grantDepartmentOptions(list, departments)), [scoped, list, departments]);
  const deptName = (code) => (profileByOg.get(code) ? profileByOg.get(code).name : departments[code] || code);

  if (state.status === 'loading' && !summary) return <p className="text-sm text-gray-500 italic text-center py-8" role="status">Loading official grants and contributions…</p>;
  if (scoped && !og && summary) {
    return (
      <Section title="Grants & Contributions" testId="ca-grants-no-code">
        <Unavailable>This organization has no grants and contributions disclosures in the official proactive disclosure dataset. Many organizations, including most Crown corporations, are not subject to the Treasury Board's disclosure requirements; some publish their grants on their own website.</Unavailable>
      </Section>
    );
  }
  if (!summary) {
    return (
      <Section title="Grants & Contributions" testId="ca-grants-unavailable">
        <Unavailable>The disclosed grants and contributions are not available in Civic Voice yet. They are published by the Treasury Board of Canada Secretariat on the <Ext href={officialGrantsSearchUrl({ org: og })}>official search</Ext>.</Unavailable>
      </Section>
    );
  }

  const label = fyLabel(year.fy);
  const t = scoped ? orgYear : year;
  const tp = scoped && org.transferPayments && org.transferPayments.fy === `${year.fy.slice(0, 4)}-${year.fy.slice(7)}` ? org.transferPayments : null;
  const nilQuarters = scoped && year.nilReports ? Object.entries(year.nilReports).filter(([, codes]) => codes.includes(og)).map(([q]) => q).sort() : [];
  const reportingOrgs = year.byDepartment ? year.byDepartment.length : 0;
  const searchAll = officialGrantsSearchUrl({ query: filters.query, org: scoped ? og : (filters.org !== 'all' ? filters.org : null) });
  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div data-testid="ca-grants">
      <Section title={scoped ? 'Grants & Contributions' : 'Grants & Contributions: all federal organizations'} testId="ca-grants-overview">
        <label className="block text-sm text-gray-700 mb-3">
          <span className="mr-2">Fiscal year</span>
          <select className="border border-gray-300 rounded px-2 py-1 text-sm" value={year.fy} onChange={(e) => setFy(e.target.value)} data-testid="ca-grants-fy">
            {summary.years.map((y) => <option key={y.fy} value={y.fy}>{fyLabel(y.fy)}{y.complete ? '' : ` (${y.quarters.length} of 4 quarters)`}</option>)}
          </select>
          {state.status === 'loading' && <span className="ml-2 text-gray-500 italic" role="status">Loading…</span>}
        </label>
        {state.status === 'error' && <Unavailable testId="ca-grants-error">The disclosures for {label} could not be loaded. Please try again later.</Unavailable>}
        {scoped && state.status === 'ready' && !orgYear && (
          <Unavailable testId="ca-grants-none">
            This organization disclosed no grants or contributions in {label}.
            {nilQuarters.length > 0 && ` It filed "nothing to report" for ${nilQuarters.join(', ')}.`}
          </Unavailable>
        )}
        {t && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Figure label="Awards disclosed" value={count(t.agreements)} note={`First disclosed in ${label}${year.complete ? '' : ' (year in progress)'}`} testId="ca-grants-count" />
              <Figure label="Total agreement value" value={formatCad(t.value)} note="Committed in the agreements, not paid" testId="ca-grants-value" />
              <Figure label="Grants" value={formatCad(t.byType.G)} note={pct(t.byType.G, t.value)} testId="ca-grants-type-g" />
              <Figure label="Contributions" value={formatCad(t.byType.C)} note={`${pct(t.byType.C, t.value)}${t.byType.O ? ` · other ${formatCad(t.byType.O)}` : ''}`} testId="ca-grants-type-c" />
            </div>
            <p className="text-xs text-gray-500 mt-2">
              {count(t.amended)} of these awards were amended under the same reference number; each is counted once, at its latest value.
              {t.amendmentRecords > 0 && ` ${count(t.amendmentRecords)} ${t.amendmentRecords === 1 ? 'amendment was disclosed under its' : 'amendments were disclosed under their'} own reference number; ${t.amendmentRecords === 1 ? 'it is' : 'they are'} listed separately and not added to these totals.`}
              {t.batch && t.batch.agreements > 0 && ` ${count(t.batch.agreements)} batch reports group smaller awards (${formatCad(t.batch.value)}).`}
              {t.individuals && t.individuals.agreements > 0 && ` ${count(t.individuals.agreements)} agreements with individuals or sole proprietorships (${formatCad(t.individuals.value)}) are shown without names.`}
            </p>
          </>
        )}
      </Section>

      {tp && (
        <Section title={`Transfer payments actually paid in ${label}`} testId="ca-grants-paid">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Figure label="Grants paid" value={formatCad(tp.grants)} testId="ca-grants-paid-g" />
            <Figure label="Contributions paid" value={formatCad(tp.contributions)} testId="ca-grants-paid-c" />
            <Figure label="Other transfer payments paid" value={formatCad(tp.other)} testId="ca-grants-paid-o" />
          </div>
          <p className="text-xs text-gray-500 mt-2">Public Accounts of Canada (via GC InfoBase): money paid during the year under all agreements, including agreements signed in earlier years and statutory transfers that are not disclosed as awards. It is not the same measure as the agreement values above and the two should not be subtracted from each other.</p>
        </Section>
      )}

      <Section title="What these figures are, and what they leave out" testId="ca-grants-about">
        <ul className="list-disc pl-5 space-y-1.5 text-sm text-gray-700">
          <li><strong>Agreement values, not payments.</strong> Each amount is the total stated in the grant or contribution agreement, as last amended. It is a commitment that may be paid over several years, and may not be paid in full.</li>
          <li><strong>Each award once.</strong> Under the Treasury Board guidelines an amendment repeats the original disclosure, keeps its reference number and states the new total value; such amendments replace the earlier value and are never added to it.</li>
          <li><strong>Amendments with their own reference number.</strong> Some organizations, Indigenous Services Canada above all, disclose each amendment under a new reference number, and report its value either as the new total or as the change only. These records are listed separately and are not added to any total. An award disclosed twice with identical details is counted once.</li>
          <li><strong>Year.</strong> A record belongs to the fiscal year and quarter in its reference number (or, for the few reference numbers without one, the year in which the agreement starts). Awards first disclosed in earlier years are not included, even when amended this year.</li>
          <li><strong>Disclosure rules.</strong> The Access to Information Act requires federal departments and agencies to publish grants and contributions over $25,000 within 30 days after each quarter. Treasury Board guidelines ask them to report smaller awards too; awards under $25,000 may be grouped into a single "batch report".</li>
          <li><strong>Not included.</strong> Information withheld under the Access to Information Act or the Privacy Act, and organizations that are not subject to these requirements (many Crown corporations, for example). Coverage depends on what each organization reports.</li>
          <li><strong>Individuals.</strong> Civic Voice does not show the names or cities of individuals and sole proprietorships; the official record is linked.</li>
          {!scoped && <li><strong>Coverage.</strong> {count(reportingOrgs)} organizations disclosed awards or amendments in {label}.</li>}
          {scoped && nilQuarters.length > 0 && <li><strong>Nothing to report.</strong> This organization filed a nil report for {nilQuarters.join(', ')} of {label}.</li>}
        </ul>
        <p className="text-xs text-gray-500 mt-2">Nothing here is a measure of waste, merit or wrongdoing.</p>
      </Section>

      {t && !scoped && (
        <Section title={`Disclosed agreement value by organization, ${label}`} testId="ca-grants-by-dept">
          <ul className="divide-y divide-gray-100">
            {(allDepts ? year.byDepartment : year.byDepartment.slice(0, 15)).map((d) => (
              <li key={d.org} className="py-2">
                <div className="flex justify-between gap-3 text-sm">
                  {onOpenOrg && profileByOg.get(d.org)
                    ? <button type="button" className="text-left text-blue-700 hover:underline" onClick={() => onOpenOrg(profileByOg.get(d.org))}>{deptName(d.org)}</button>
                    : <span className="text-gray-800">{deptName(d.org)}</span>}
                  <span className="text-gray-800 whitespace-nowrap">{formatCad(d.value)} <span className="text-gray-500">· {count(d.agreements)}{d.amendmentRecords ? ` (+${count(d.amendmentRecords)} amendment${d.amendmentRecords === 1 ? '' : 's'})` : ''} · {pct(d.value, year.value)}</span></span>
                </div>
                <Bar share={year.byDepartment[0].value > 0 ? d.value / year.byDepartment[0].value : 0} />
              </li>
            ))}
          </ul>
          {year.byDepartment.length > 15 && <button type="button" className="mt-2 text-sm text-blue-700 hover:underline" onClick={() => setAllDepts((v) => !v)}>{allDepts ? 'Show fewer' : `Show all ${year.byDepartment.length} organizations`}</button>}
        </Section>
      )}

      {t && (
        <Section title={`Programs, ${label}`} testId="ca-grants-programs">
          <p className="text-xs text-gray-500 mb-2">Funding programs under which the awards were made, by total award value{scoped && orgYear.programsTotal > orgYear.programs.length ? ` (the ${orgYear.programs.length} largest of ${orgYear.programsTotal})` : ''}{!scoped ? ' (the 50 largest across all organizations)' : ''}.</p>
          <ul className="divide-y divide-gray-100">
            {t.programs.slice(0, scoped ? 80 : 50).map((p, i) => (
              <li key={`${p.org || ''}${p.name}${i}`} className="py-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-gray-800">{p.name || 'Program not named'}{!scoped && p.org && <span className="text-gray-500"> · {deptName(p.org)}</span>}</span>
                  <span className="whitespace-nowrap text-gray-800">{formatCad(p.value)} <span className="text-gray-500">· {count(p.agreements)}</span></span>
                </div>
                {scoped && p.purpose && <details className="mt-1"><summary className="text-xs text-blue-700 cursor-pointer">Program purpose</summary><p className="text-xs text-gray-600 mt-1">{p.purpose}</p></details>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {t && (
        <Section title={`Recipients, ${label}`} testId="ca-grants-recipients">
          <p className="text-xs text-gray-500 mb-2">Named recipients with the largest total award value ({count(t.recipients.distinct)} distinct names; separately disclosed amendments not included). Names are grouped as published, ignoring case, accents and punctuation; the same organization under different names is counted separately. Individuals and batch reports are not listed.</p>
          <ol className="divide-y divide-gray-100">
            {t.recipients.top.map((r, i) => (
              <li key={`${r.name}${i}`} className="py-2 text-sm flex justify-between gap-3">
                <span className="text-gray-800">{i + 1}. {r.name}{r.location ? <span className="text-gray-500"> · {r.location}</span> : null}{!scoped && r.organizations > 1 ? <span className="text-gray-500"> · {r.organizations} organizations</span> : null}</span>
                <span className="whitespace-nowrap text-gray-800">{formatCad(r.value)} <span className="text-gray-500">· {count(r.agreements)}</span></span>
              </li>
            ))}
          </ol>
          <h3 className="text-sm font-semibold text-gray-700 mt-4 mb-1">By type of recipient</h3>
          <ul className="text-sm text-gray-700 space-y-0.5">
            {t.byRecipientType.map((r) => <li key={r.code} className="flex justify-between gap-3"><span>{RTYPES[r.code] || r.code}</span><span className="whitespace-nowrap">{formatCad(r.value)} <span className="text-gray-500">· {count(r.agreements)} · {pct(r.value, t.value)}</span></span></li>)}
          </ul>
        </Section>
      )}

      {t && (
        <Section title={scoped ? `Agreements, ${label}` : `Largest awards, ${label}`} testId="ca-grants-list">
          {scoped && orgYear.amendments.length > 0 && (
            <div role="radiogroup" aria-label="Records shown" className="flex flex-wrap gap-2 mb-3" data-testid="ca-grants-kind">
              {[{ id: 'awards', label: `Awards (${count(orgYear.largestOf)})` }, { id: 'amendments', label: `Amendments disclosed separately (${count(orgYear.amendmentRecords)})` }].map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)}
                  className={`px-3 py-1 rounded-full text-sm border ${kind === k.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>{k.label}</button>
              ))}
            </div>
          )}
          {amendmentsView && <p className="text-xs text-gray-600 bg-amber-50 border border-amber-200 rounded p-2 mb-3" data-testid="ca-grants-amendments-note">Each amendment below was disclosed under its own reference number. Its value is shown as the organization reported it: the new total of the agreement, or only the change (a negative value is a reduction). These values are not added to any total.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-3">
            <input type="search" className="sm:col-span-2 border border-gray-300 rounded px-2 py-1.5 text-sm" placeholder={scoped ? 'Recipient, program, project or city' : 'Recipient, department, program, project or city'} aria-label="Search agreements" value={filters.query} onChange={setF('query')} data-testid="ca-grants-search" />
            <select className="border border-gray-300 rounded px-2 py-1.5 text-sm" aria-label="Funding type" value={filters.type} onChange={setF('type')} data-testid="ca-grants-type">
              <option value="all">Any funding type</option>
              {Object.entries(GRANT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="border border-gray-300 rounded px-2 py-1.5 text-sm" aria-label="Amount" value={filters.value} onChange={setF('value')} data-testid="ca-grants-amount">
              {CA_GRANT_VALUE_BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
            {!scoped && (
              <select className="sm:col-span-4 border border-gray-300 rounded px-2 py-1.5 text-sm" aria-label="Department" value={filters.org} onChange={setF('org')} data-testid="ca-grants-dept">
                <option value="all">All organizations</option>
                {deptOptions.map((d) => <option key={d.org} value={d.org}>{deptName(d.org)}</option>)}
              </select>
            )}
          </div>
          <p className="text-xs text-gray-500 mb-2" role="status" data-testid="ca-grants-list-count">
            Showing {count(Math.min(shown, filtered.length))} of {count(filtered.length)} matching agreements.{' '}
            {scoped
              ? (amendmentsView
                ? (orgYear.amendmentsOf > orgYear.amendments.length ? `This list holds the ${count(orgYear.amendments.length)} largest (by size) of the organization's ${count(orgYear.amendmentsOf)} separately disclosed amendments with a value in ${label}. ` : '')
                : (orgYear.largestOf > orgYear.largest.length ? `This list holds the ${count(orgYear.largest.length)} largest of the organization's ${count(orgYear.largestOf)} awards with a value in ${label}. ` : ''))
              : `This list holds the ${count(list.length)} largest awards of ${label} across all organizations. `}
            <Ext href={searchAll} testId="ca-grants-official-search">Search every disclosure on the official site</Ext>
          </p>
          <ul className="divide-y divide-gray-100">
            {filtered.slice(0, shown).map((g) => {
              const code = g.org || og;
              const k = `${code}|${g.ref}`;
              const links = grantLinks(code, g.ref);
              return (
                <li key={k} className="py-2" data-testid="ca-grants-item">
                  <button type="button" className="w-full text-left" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="text-gray-800 font-medium">{recipientLabel(g)}</span>
                      <span className="whitespace-nowrap text-gray-800">{formatCad(g.value)}</span>
                    </div>
                    <p className="text-xs text-gray-500">{[g.amendmentNo != null && `Amendment no. ${g.amendmentNo}`, GRANT_TYPES[g.type], g.program, !scoped && deptName(code), locationLabel(g)].filter(Boolean).join(' · ')}</p>
                  </button>
                  {open === k && (
                    <dl className="mt-2 text-sm grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1 bg-gray-50 rounded p-3" data-testid="ca-grants-detail">
                      <dt className="text-gray-500">Recipient</dt><dd className="sm:col-span-2">{recipientLabel(g)}{g.operating ? ` (operating as ${g.operating})` : ''}{g.research ? ` · ${g.research}` : ''}</dd>
                      {locationLabel(g) && <><dt className="text-gray-500">Location</dt><dd className="sm:col-span-2">{locationLabel(g)}</dd></>}
                      <dt className="text-gray-500">Responsible organization</dt>
                      <dd className="sm:col-span-2">{!scoped && onOpenOrg && profileByOg.get(code) ? <button type="button" className="text-blue-700 hover:underline" onClick={() => onOpenOrg(profileByOg.get(code))}>{deptName(code)}</button> : (scoped ? org.name : deptName(code))}</dd>
                      <dt className="text-gray-500">Funding type</dt><dd className="sm:col-span-2">{GRANT_TYPES[g.type] || 'Not recorded'}</dd>
                      <dt className="text-gray-500">{g.amendmentNo != null ? 'Reported value' : 'Agreement value'}</dt>
                      <dd className="sm:col-span-2">{formatCadExact(g.value)}{g.amendmentNo != null && <span className="text-gray-600"> (amendment no. {g.amendmentNo}{g.amendedOn ? ` of ${g.amendedOn}` : ''}: the new total or only the change, as reported)</span>}{g.originalValue != null && <span className="text-gray-600"> (originally {formatCadExact(g.originalValue)}; {g.amendments} amendment{g.amendments === 1 ? '' : 's'}{g.amendedOn ? `, latest ${g.amendedOn}` : ''})</span>}{g.amendmentNo == null && g.originalValue == null && g.amendments > 0 && <span className="text-gray-600"> ({g.amendments} amendment{g.amendments === 1 ? '' : 's'}{g.amendedOn ? `, latest ${g.amendedOn}` : ''})</span>}</dd>
                      {g.program && <><dt className="text-gray-500">Program</dt><dd className="sm:col-span-2">{g.program}</dd></>}
                      {g.title && <><dt className="text-gray-500">Project</dt><dd className="sm:col-span-2">{g.title}</dd></>}
                      {g.description && <><dt className="text-gray-500">Purpose</dt><dd className="sm:col-span-2">{g.description}</dd></>}
                      <dt className="text-gray-500">Agreement dates</dt><dd className="sm:col-span-2">{g.start || 'not recorded'} to {g.end || 'not recorded'}</dd>
                      <dt className="text-gray-500">Disclosed</dt><dd className="sm:col-span-2">{g.period ? quarterLabel(g.period) : `fiscal year ${label}`} · reference {g.ref}{g.agreement ? ` · agreement number ${g.agreement}` : ''}</dd>
                      <dt className="text-gray-500">Official record</dt>
                      <dd className="sm:col-span-2"><Ext href={links.record} testId="ca-grants-record">Disclosure</Ext>{g.amendments > 0 && <> · <Ext href={links.amendments}>Amendment history</Ext></>}</dd>
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
          {filtered.length === 0 && <Unavailable testId="ca-grants-no-match">No agreement in this list matches. <Ext href={searchAll}>Search the official site</Ext> for every disclosure.</Unavailable>}
          {filtered.length > shown && <button type="button" className="mt-3 text-sm text-blue-700 hover:underline" onClick={() => setShown((n) => n + PAGE)} data-testid="ca-grants-more">Show {Math.min(PAGE, filtered.length - shown)} more</button>}
        </Section>
      )}

      <p className="text-xs text-gray-500 mb-6" data-testid="ca-grants-attribution">
        Source: Treasury Board of Canada Secretariat, <Ext href={summary.source.datasetUrl || 'https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013'}>Proactive Disclosure – Grants and Contributions</Ext>
        {summary.retrievedAt ? `, retrieved ${new Date(summary.retrievedAt).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}` : ''}.{' '}
        Rules: <Ext href={summary.source.guidelinesUrl || 'https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32563'}>Guidelines on the Reporting of Grants and Contributions Awards</Ext>.{' '}
        {summary.licence && <>Contains information licensed under the <Ext href={summary.licence.url}>{summary.licence.name}</Ext>. </>}Not an official version.
      </p>
    </div>
  );
}
