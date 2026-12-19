/**
 * Canadian v1 accuracy quarantine: focused regression checks for the gated display and read paths.
 * App.js is read as text (no Firebase); the premier component is rendered.
 */
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { CA_QUARANTINE, CA_PREMIER_SECTIONS_RETAINED, isCanadianMember, isCaDisclosureRead } from './utils/caQuarantine';
import CaOnLeaderTransparencySections from './components/CaOnLeaderTransparencySections';

const app = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8').split('\r\n').join('\n');
const fnBody = (name, len = 200000) => { const i = app.indexOf(`const ${name} = `); expect(i).toBeGreaterThan(-1); const j = app.indexOf('\n  const render', i + 30); return app.slice(i, j > i ? j : i + len); };

describe('helpers', () => {
  test('all Canadian quarantine flags are on', () => {
    expect(Object.values(CA_QUARANTINE).every(Boolean)).toBe(true);
    expect(CA_PREMIER_SECTIONS_RETAINED).toEqual(['salary', 'recent_official_activity']);
  });
  test('Canadian members are recognised by section, official id or jurisdiction; US members are not', () => {
    expect(isCanadianMember({ id: 'x' }, 'canada')).toBe(true);
    expect(isCanadianMember({ id: 'ca-mp-89156' }, null)).toBe(true);
    expect(isCanadianMember({ id: 'y', jurisdiction: 'CA' }, undefined)).toBe(true);
    expect(isCanadianMember({ id: 'S000033', bioguide_id: 'S000033' }, 'usa')).toBe(false);
  });
  test('disclosure reads are blocked for the Canadian PM, Canadian MPs and the Senate panel only', () => {
    expect(isCaDisclosureRead({ view: 'canada-pm-detail' })).toBe(true);
    expect(isCaDisclosureRead({ view: 'member-detail', member: { id: 'ca-mp-1' } })).toBe(true);
    expect(isCaDisclosureRead({ view: 'member-detail', member: { id: 'S1' }, countryType: 'usa' })).toBe(false);
    expect(isCaDisclosureRead({ view: 'president-detail' })).toBe(false);
    expect(isCaDisclosureRead({ view: 'uk-pm-detail' })).toBe(false);
    expect(isCaDisclosureRead({ view: 'x', senatorPanel: true })).toBe(true);
  });
});

describe('Canadian PM profile', () => {
  const body = fnBody('renderCarneyDetail');
  test('controversies, promise tracker and corporate affiliations are removed from the PM screen (no official source)', () => {
    expect(body).not.toContain('renderControversiesSection');
    expect(body).not.toContain('renderPromiseTrackerSection');
    expect(body).not.toContain('memberCorporateData');
    expect(body).not.toMatch(/PMO Phone|tel:${sec.phone}/); // unverified phone number is not displayed
  });
  test('no lobbying section (registry downloads cannot be retrieved automatically); disclosures only from the registry document', () => {
    expect(body).not.toContain('memberLobbyingData');
    expect(body).not.toContain('Lobbying Communications');
    expect(app).toContain("so the stored reports (to 2026-05-01) would go stale; they stay in member_lobbying, unread.");
    expect(body).toContain('prepareEthicsDisclosures(cpd.ethics_disclosures)');
    expect(body).not.toContain("memberDisclosureData['Mark Carney']");
  });
  test('the federal hub card no longer shows a controversy counter', () => {
    expect(app).toContain('meta="24th PM · Mark Carney"');
    expect(app).not.toMatch(/Mark Carney\$\{\(controversiesData\['Mark Carney'\]/);
  });
  test('the quarantined Canadian reads are skipped', () => {
    expect(app).toContain("if (CA_QUARANTINE.financialDisclosures && view === 'canada-pm-detail') return;");
    expect(app).toContain("if (CA_QUARANTINE.promiseTracker && leader === 'Mark Carney') return;");
    expect(app).toMatch(/if \(CA_QUARANTINE\.corporateAffiliations && isCaDisclosureRead\(/);
    expect(app).toMatch(/if \(CA_QUARANTINE\.lobbying && isCaDisclosureRead\(/);
  });
});

describe('Canadian MP detail and Senate panel', () => {
  const body = fnBody('renderMemberDetail');
  test('financial disclosures, lobbying, corporate connections and stock sections are hidden for Canadian members only', () => {
    expect((body.match(/!\(CA_QUARANTINE\.(financialDisclosures|lobbying|corporateAffiliations) && isCanadianMember\(selectedMember, selectedCountry\?\.type\)\)/g) || []).length).toBe(4);
  });
  test('official sections stay (votes, attendance, committees, biography, shared vote totals)', () => {
    expect(body).toContain('memberVotesData[selectedMember.name]');
    expect(body).toContain('memberAttendanceData[selectedMember.name]');
    expect(body).toContain('memberCommitteeData[selectedMember.name]');
    expect(body).toContain('sharedVoteCounts(firestoreVoteCounts, voteCountsStatus, mpVoteId(selectedMember))');
  });
  test('the Senate panel lobbying block is gated', () => {
    expect(fnBody('renderSenatorPanel')).toContain('{!CA_QUARANTINE.lobbying && (() => {');
  });
});

describe('Canadian financial pages', () => {
  test('the engine fiscal snapshot is hidden for Canada and not fetched', () => {
    const body = fnBody('renderGovernmentStatsPage');
    expect(body).toContain("!(CA_QUARANTINE.fiscalSnapshot && d.cc === 'CA') && !macroLoading && macro");
    expect(app).toContain("if (!(CA_QUARANTINE.fiscalSnapshot && cc === 'CA')) fetchMacroGovernmentStats(cc);");
  });
  test('Government Stats: Canada gets the Statistics Canada page; legacy cards and their reads stay off; other countries unchanged', () => {
    const i = app.indexOf('const renderAnalytics = () => ');
    const head = app.slice(i, app.indexOf('renderGovernmentStatsPage({', i));
    expect(head).toContain('CA_QUARANTINE.governmentStatsLegacy ? (');
    expect(head).toContain('<CaGovernmentStats');
    expect(head).toContain('statsDoc={caStats.doc}');
    expect(head).toContain('unemploymentDoc={caUnemployment.doc}');
    expect(app).toContain("if (CA_QUARANTINE.governmentStatsLegacy && cc === 'CA') return; // Canadian v1: official-data page; legacy reads skipped");
    expect(app).toContain('getDoc(doc(db, CA_STATS_COLLECTION, CA_STATS_DOC_ID))');
    expect(app).toContain('getDoc(doc(db, CA_UNEMPLOYMENT_COLLECTION, CA_UNEMPLOYMENT_DOC_ID))');
    for (const cc of ['US', 'UK', 'AU']) expect(app).toMatch(new RegExp(`const render\\w+ = \\(\\) => renderGovernmentStatsPage\\(\\{\\s*cc: '${cc}'`));
  });
  test('Where the Money Goes: Canada gets the official-data page; the legacy dashboard and its budget_data read stay off', () => {
    const body = fnBody('renderFinancialDashboard');
    const i = body.indexOf("if (CA_QUARANTINE.spendingDashboard && view === 'money-canada') {");
    expect(i).toBeGreaterThan(-1);
    const branch = body.slice(i, body.indexOf('const data = isUSA', i));
    expect(branch).toContain('<CaWhereMoneyGoes');
    expect(branch).toContain('loadBudget={loadCaBudget}');
    expect(branch).toContain('functionsDoc={caFunctions.doc}');
    expect(branch).not.toMatch(/fsDoc|budgetFirestoreData|efficiencyScore|flowData/);
    expect(app).toContain("if (CA_QUARANTINE.spendingDashboard && cc === 'CA') return;");
    expect(app).toContain('meta="Public Accounts · contracts · grants"');
  });
  test('the Government Stats hub card describes the Statistics Canada indicators, not budget or debt figures', () => {
    const i = app.indexOf('id="analytics"');
    const card = app.slice(i, app.indexOf('onClick=', i));
    expect(card).toContain('subtitle="Prices, poverty, crime, health, housing"');
    expect(card).toContain('meta="15 indicators · Statistics Canada"');
    expect(card).not.toMatch(/Budget, debt|12 Sections/);
  });
  test('Supreme Court: Canada gets the official-data page; legacy court reads are skipped; US, UK and Australia unchanged', () => {
    expect(CA_QUARANTINE.supremeCourtLegacy).toBe(true);
    const i = app.indexOf('const renderCanadaSupremeCourt = () => ');
    const body = app.slice(i, app.indexOf('const renderUSSupremeCourt', i));
    expect(body).toContain('<CaSupremeCourt doc={caCourt.doc} status={caCourt.status}');
    expect(app).toContain("if (CA_QUARANTINE.supremeCourtLegacy && jur === 'CA') return; // Canadian v1: official-data page; legacy records not read");
    expect(app).toContain('getDoc(doc(db, CA_COURT_COLLECTION, CA_COURT_DOC_ID))');
    expect(app).toMatch(/const renderUSSupremeCourt\s+= \(\) => renderCourtPage\(\{ jur: 'US'/);
    expect(app).toMatch(/const renderUKSupremeCourt\s+= \(\) => renderCourtPage\(\{ jur: 'UK'/);
    expect(app).toContain("'au-high-court': 'AU'");
  });
  test('the Supreme Court hub card and search use the verified document, not typed-in counts or cases', () => {
    const i = app.indexOf('id="supreme-court"');
    const card = app.slice(i, app.indexOf('onClick=', i));
    expect(card).toContain('caCourtHubMeta(caCourt.doc || peekCourtDoc(browserStorage()))');
    expect(card).toContain("'Judgments, hearings & justices'");
    const s = fnBody('renderSearchOverlay');
    expect(s).toContain('const courtDoc = CA_QUARANTINE.supremeCourtLegacy ? (caCourt.doc || peekCourtDoc(storage)) : null;');
    expect(s).toContain('courtItems: caCourtSearchItems(courtDoc),');
    // Canada v1 search: no typed-in court cases or audit findings, no legacy court records.
    expect(s).not.toMatch(/COURT_CASES_FALLBACK|AUDIT_FALLBACK|courtCases\[/);
  });
  test('the promise page shows a notice for Canada', () => {
    expect(fnBody('renderPromiseTrackerPage')).toContain("if (CA_QUARANTINE.promiseTracker && leaderName === 'Mark Carney') {");
  });
});

describe('US, UK and Australia are untouched', () => {
  test('other leaders keep their sections ungated', () => {
    expect(app).toContain("{renderControversiesSection('Donald Trump', togglePresidentSection");
    expect(app).toContain("{renderControversiesSection('Keir Starmer', toggleStarmerSection");
    expect(app).toContain("{renderControversiesSection('Anthony Albanese', toggleAlbaneseSection");
    expect(app).toContain("{renderPromiseTrackerSection('Donald Trump', togglePresidentSection");
  });
});

describe('Canadian premier transparency', () => {
  test('only salary and recent official activity are shown; donors, lobbying and disclosures are not', () => {
    const row = {
      jurisdiction_id: 'CA-ON', leader_name: 'Doug Ford',
      salary: { amount: '208974', amount_text: '$208,974.00', year: '2024', source_url: 'https://www.ontario.ca/x' },
      campaign_finance: { summary: '1,692 contributions to Ford, Doug filed with Elections Ontario', items: [{ contributor: 'A Donor', amount: '1,650' }] },
      lobbying_records: { status: 'no_official_records_found' },
      conflict_of_interest_filings: { items: [{ title: 'Report' }] },
      recent_official_activity: [{ title: 'Official announcement', date: '2026-05-01', url: 'https://news.ontario.ca/x' }],
      sections_available: ['salary', 'campaign_finance', 'recent_official_activity'],
    };
    render(<CaOnLeaderTransparencySections transparencyRow={row} loading={false} />);
    expect(screen.queryByText(/Campaign finance/i)).toBeNull();
    expect(screen.queryByText(/1,692 contributions/)).toBeNull();
    expect(screen.queryByText(/Lobbying/i)).toBeNull();
    expect(screen.queryByText(/Conflict of interest/i)).toBeNull();
    expect(screen.getAllByText(/Salary/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Recent official activity/i).length).toBeGreaterThan(0);
  });
});

describe('Premier official agenda link (Quebec)', () => {
  const AGENDA = 'https://www.quebec.ca/gouvernement/gouvernement-ouvert/transparence-performance/agenda-membres-conseil-ministres/paul-st-pierre-plamondon';
  test('with no activity entries stored, only a link to the official agenda is shown; nothing is shown for other provinces or when entries exist', () => {
    const { unmount } = render(<CaOnLeaderTransparencySections transparencyRow={{ official_agenda_url: AGENDA, sections_available: [] }} loading={false} />);
    expect(screen.getByText(/View the Premier’s official agenda/).getAttribute('href')).toBe(AGENDA);
    expect(screen.getByText(/not reproduced here/)).toBeTruthy();
    unmount();
    const view = render(<CaOnLeaderTransparencySections transparencyRow={{ sections_available: [] }} loading={false} />);
    expect(screen.queryByText(/official agenda/)).toBeNull();
    view.unmount();
    render(<CaOnLeaderTransparencySections transparencyRow={{ official_agenda_url: 'http://example.com/agenda', sections_available: [] }} loading={false} />);
    expect(screen.queryByText(/official agenda/)).toBeNull();
  });
});
