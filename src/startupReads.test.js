/**
 * Static guards for the start-up Firestore read reductions (App.js is read as text; no Firebase, no rendering).
 */
import fs from 'fs';
import path from 'path';

const app = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8').split('\r\n').join('\n');

const effectContaining = (marker) => {
  const i = app.indexOf(marker);
  expect(i).toBeGreaterThan(-1);
  const start = app.lastIndexOf('useEffect(() => {', i);
  const end = app.indexOf('\n  }, [', i);
  return { body: app.slice(start, end), deps: app.slice(end + 5, app.indexOf(']', end + 5) + 1).trim() };
};

describe('start-up reads', () => {
  test('the mount effect no longer reads US Congress members', () => {
    const { body, deps } = effectContaining('fetchBills();\n    fetchLaws();');
    expect(deps).toBe('[]');
    expect(body).not.toMatch(/fetchCongressMembers\(\)/);
  });

  test('US Congress members load only once the US section is used, and only once', () => {
    const { body } = effectContaining('congressFetchStartedRef.current = true;');
    expect(body).toMatch(/selectedCountry\?\.type !== 'usa' && !String\(view \|\| ''\)\.startsWith\('us-'\)/);
    expect(body.indexOf('congressFetchStartedRef.current = true;')).toBeLessThan(body.indexOf('fetchCongressMembers();'));
  });

  test('jurisdictions are read only for the selected country, through the cache', () => {
    const ca = effectContaining("const cc = selectedCountry?.type === 'canada' ? 'CA'");
    expect(ca.deps).toBe('[selectedCountry?.type]');
    expect(ca.body).toMatch(/loadSubnationalJurisdictionsCached\(cc\)/);
    expect(ca.body).not.toMatch(/fetchSubnationalJurisdictions\('US'\),\s*fetchSubnationalJurisdictions\('CA'\)/);
    const au = effectContaining("loadSubnationalJurisdictionsCached('AU')");
    expect(au.body).toMatch(/selectedCountry\?\.type !== 'australia'/);
    expect(au.deps).toBe('[selectedCountry?.type]');
    const uk = effectContaining("loadSubnationalJurisdictionsCached('UK')");
    expect(uk.body).toMatch(/selectedCountry\?\.type !== 'uk'/);
    expect(uk.deps).toBe('[selectedCountry?.type]');
    expect(app).toMatch(/key: `subnational_jurisdictions:\$\{cc\}`,\s*ttlMs: 24 \* 60 \* 60 \* 1000/);
  });

  test('vote counts: cached for 10 minutes, same collection and identifiers, and the copy is dropped after this visitor votes', () => {
    const { body, deps } = effectContaining('const loadVoteCounts = async () => {');
    expect(deps).toBe('[]');
    expect(body).toMatch(/key: 'vote_counts',\s*ttlMs: 10 \* 60 \* 1000/);
    expect(body).toMatch(/getDocs\(collection\(db, 'vote_counts'\)\)/);
    const submit = app.slice(app.indexOf('const submitVote = async'), app.indexOf('const submitVote = async') + 1500);
    const write = submit.indexOf("await setDoc(doc(db, 'vote_counts', politicianId), updates, { merge: true });");
    expect(write).toBeGreaterThan(-1);
    expect(submit.indexOf("removeCache(browserStorage(), 'vote_counts')")).toBeGreaterThan(write);
    // identifiers unchanged
    expect(app).toMatch(/const toVoteId = \(type, name\) =>\n\s+`\$\{type\}:\$\{String\(name\)\.toLowerCase\(\)\.replace\(\/\\s\+\/g, '_'\)\.replace\(\/\[\^a-z0-9_\]\/g, ''\)\}`;/);
    expect(submit).toMatch(/addDoc\(collection\(db, 'citizen_votes'\)/);
  });

  test('news_alerts is not read at start-up (unverified records; the bell uses LEGISinfo bill stages)', () => {
    expect(app).not.toMatch(/news_alerts:CA/);
    expect(app).not.toMatch(/orderBy\('timestamp', 'desc'\)/);
    expect(app).toMatch(/const caWhatsNewEvents = useMemo\(\(\) => billStageEvents\(bills\), \[bills\]\);/);
  });
});
