/**
 * Static guards for the official MP roster integration (App.js read as text; no Firebase, no rendering).
 */
import fs from 'fs';
import path from 'path';

const app = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8').split('\r\n').join('\n');
const slice = (marker, len = 2000) => { const i = app.indexOf(marker); expect(i).toBeGreaterThan(-1); return app.slice(i, i + len); };

describe('official MP roster in the app', () => {
  test('fetchMPs reads only official records, without the 50-MP limit, through the 24 h cache', () => {
    const body = slice('const fetchMPs = async () => {');
    expect(body).toMatch(/CA_MP_FILTERS\.map/);
    expect(body).toMatch(/limit\(CA_MP_LIMIT\)/);
    expect(body).toMatch(/key: CA_MP_CACHE_KEY,\s*ttlMs: CA_MP_CACHE_TTL_MS/);
    expect(body).toMatch(/prepareOfficialMps\(/);
    expect(app).not.toMatch(/collection\(db, 'members'\), where\('jurisdiction', '==', 'CA'\), limit\(50\)/);
  });

  test('an empty collection (before the import) is not cached and shows an explanatory state with the official link', () => {
    const body = slice('const fetchMPs = async () => {');
    expect(body).toMatch(/validate: \(v\) => Array\.isArray\(v\) && v\.length > 0/);
    expect(body).toMatch(/setMpsStatus\(list\.length \? 'ready' : 'empty'\)/);
    expect(app).toMatch(/mpsStatus === 'empty' \|\| mpsStatus === 'error'/);
    expect(app).toMatch(/data-testid="ca-mp-roster-unavailable"/);
    expect(app).toMatch(/href=\{CA_MPS_OFFICIAL_URL\}/);
  });

  test('the roster loads when the Canadian section is entered or global search opens, not at start-up', () => {
    const mount = slice('useEffect(() => {\n    fetchBills();', 400);
    expect(mount).not.toMatch(/fetchMPs\(\)/);
    const lazy = slice('const mpsFetchStartedRef = useRef(false);', 400);
    expect(lazy).toContain("!(selectedCountry?.type === 'canada' || showGlobalSearch)");
    expect(lazy.indexOf('mpsFetchStartedRef.current = true;')).toBeLessThan(lazy.indexOf('fetchMPs();'));
  });

  test('civic votes use the explicit voteId, with the name-based identifier only as fallback', () => {
    expect(app).toMatch(/submitVote\(voteId \|\| toVoteId\('ca-mp', name\), 'CA', cur\.userVote, newVote\)/);
    // Parliament cards (shared by both chambers): MPs keep the name key and mpVoteId; senators use ca-senator:<senatorId>.
    expect(app).toContain('const _voteKey = isSenate ? senatorVoteId(member) : member.name;');
    expect(app).toContain('const _voteId = isSenate ? senatorVoteId(member) : mpVoteId(member);');
    for (const v of ['support', 'concerned', 'oppose']) {
      expect(app).toContain(`voteCaMember(_voteKey, '${v}', _voteId)`);
      expect(app).toContain(`voteCaMember(selectedMember.name, '${v}', mpVoteId(selectedMember))`);
    }
    expect(app).not.toMatch(/voteCaMember\([a-zA-Z.]+, '(support|concerned|oppose)'\)/);
  });

  test('no hard-coded 338 MPs; counts come from the official roster', () => {
    expect(app).not.toMatch(/\?\? 338\b|\|\| 338\)/);
    expect(app).toMatch(/commonsLabel\(mps\)/);
    expect(app).toMatch(/commonsSeatSummary\(mps\)/);
  });

  test('each MP links to the official member page; no MP photo is rendered', () => {
    expect((app.match(/Official House of Commons page ↗/g) || []).length).toBe(2);
    expect(app).not.toMatch(/photo_url: r\.photo_url/);
  });
});
