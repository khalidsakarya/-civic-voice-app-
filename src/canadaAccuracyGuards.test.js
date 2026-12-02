/**
 * Static guards for the Canadian accuracy and key-safety fixes (PR 1). They read App.js as text, so they need no
 * Firebase, no network and no rendering of the 38,000-line component.
 */
import fs from 'fs';
import path from 'path';

const app = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

function functionBody(name) {
  const start = app.indexOf(`const ${name} = `);
  expect(start).toBeGreaterThan(-1);
  return app.slice(start, start + 1500);
}

describe('Canadian bills are filtered and cannot be voted on', () => {
  test('fetchBills passes Firestore documents through the publishable filter before storing them', () => {
    const body = functionBody('fetchBills');
    expect(body).toMatch(/filterPublishableCanadianBills\(/);
    expect(body).toMatch(/setBills\(data\)/);
    expect(body).not.toMatch(/setBills\(snap/);
  });

  test('fetchBills uses the official-only query (server-side filter, large limit), not the old limit(30) query', () => {
    const body = functionBody('fetchBills');
    expect(body).toMatch(/CA_OFFICIAL_BILLS_FILTERS\.map/);
    expect(body).toMatch(/limit\(CA_OFFICIAL_BILLS_LIMIT\)/);
    expect(body).not.toMatch(/limit\(30\)/);
  });

  test('fetchBills reuses a recent browser copy before reading Firestore, and falls back to a stale copy if the read fails', () => {
    const body = functionBody('fetchBills');
    const fresh = body.indexOf('loadCachedCanadianBills(window.localStorage)');
    expect(fresh).toBeGreaterThan(-1);
    expect(fresh).toBeLessThan(body.indexOf('getDocs('));
    expect(body).toMatch(/saveCachedCanadianBills\(window\.localStorage, data\)/);
    expect(body).toMatch(/allowStale: true/);
  });

  test('official bill fields (sponsor, status, source link) are mapped for display', () => {
    const start = app.indexOf('const mapFirestoreBillToCA = ');
    const body = app.slice(start, start + 1400);
    expect(body).toMatch(/fb\.sponsor\?\.name/);
    expect(body).toMatch(/fb\.sourceUrl \|\| fb\.url/);
    expect(body).toMatch(/fb\.statusCategory/);
  });

  test('voteBill refuses ids that are not publishable bills, before logging or writing anything', () => {
    const body = functionBody('voteBill');
    const guard = body.indexOf('canVoteOnCanadianBill(billId, bills)');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf('logEvent('));
    expect(guard).toBeLessThan(body.indexOf('submitVote('));
  });

  test('the bills screens show the honest unavailable state and link to the official source', () => {
    expect(app).toMatch(/CA_BILLS_UNAVAILABLE_MESSAGE/);
    expect(app).toMatch(/CA_BILLS_OFFICIAL_URL/);
    expect(app).not.toMatch(/Run the bills scraper/);
  });
});

describe('Canadian bills browsing (search, filters, 20 per page)', () => {
  test('both Canadian bills screens render through the shared browser, which receives the official sorted list', () => {
    expect((app.match(/<CanadianBillBrowser /g) || []).length).toBe(2);
    expect(app).toMatch(/<CanadianBillBrowser bills=\{mappedBills\}/);
    expect(app).toMatch(/<CanadianBillBrowser bills=\{caBillSource\}/);
    expect(app).not.toMatch(/caBillSource\.map\(bill/);
    expect(app).not.toMatch(/mappedBills\.map\(bill/);
  });

  test('the official sort and query are unchanged by the browser (sorting happens once, in fetchBills)', () => {
    const body = functionBody('fetchBills');
    expect(body).toMatch(/sortCanadianBills\(filterPublishableCanadianBills\(/);
  });
});

describe('the federal hub does not conflate bills with the separate statutes list', () => {
  test('the hub card labels the two datasets distinctly', () => {
    expect(app).toMatch(/bills \(45th Parliament\) · \$\{laws\.length\} key federal Acts/);
    expect(app).not.toMatch(/\$\{bills\.length\} Bills · \$\{laws\.length\} Laws/);
    expect(app).toMatch(/subtitle="Bills before Parliament & key federal Acts"/);
  });

  test('the Canadian laws screen is described as a reference list, not "recently implemented" laws', () => {
    expect(app).not.toMatch(/Recently Implemented Laws/);
    expect(app).toMatch(/Key Federal Statutes/);
    expect(app).toMatch(/separate dataset from the bills before Parliament/);
  });
});

describe('Canadian election and polling content is hidden', () => {
  test('the Canadian hub no longer shows the fixed-date countdown or polling figures', () => {
    expect(app).not.toMatch(/days to next election/);
    expect(app).not.toMatch(/LPC 37%/);
    expect(app).not.toMatch(/new Date\('2025-10-20'\)/);
    expect(app).not.toMatch(/subtitle="Canadian Federal Election"/);
  });

  test('the election screen shows a notice for Canada and never loads Canadian election documents', () => {
    expect(app).toMatch(/Election information is temporarily unavailable/);
    expect(app).toMatch(/if \(countryCode === 'CA'\) return; \/\/ Canadian election data is hidden until verified/);
  });

  test('other countries keep their election trackers', () => {
    expect((app.match(/🗳️ Election Tracker/g) || []).length).toBeGreaterThanOrEqual(4);
  });
});

describe('no browser-to-Anthropic call', () => {
  test('App.js has no Anthropic endpoint, key variable, header or the old helper', () => {
    expect(app).not.toMatch(/api\.anthropic\.com/i);
    // Patterns are assembled from fragments so this file itself passes the private-credential scan.
    expect(app).not.toMatch(new RegExp('REACT_APP_' + 'ANTHROPIC'));
    expect(app).not.toMatch(new RegExp('anthropic-dangerous-' + 'direct-browser', 'i'));
    expect(app).not.toMatch(/callAiSummary/);
    expect(app).not.toMatch(/caProvinceLegislativeAi/);
  });
});
