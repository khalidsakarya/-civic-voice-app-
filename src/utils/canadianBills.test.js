import {
  isSeededCanadianBill,
  isPublishableCanadianBill,
  filterPublishableCanadianBills,
  canVoteOnCanadianBill,
  stripUnofficialBillFields,
  UNOFFICIAL_CA_BILL_FIELDS,
} from './canadianBills';

const SEEDED_IDS = ['c2', 'c3', 'c5', 'c7', 'c9', 'c11', 'c13', 'c15', 'c18', 'c21'].map((n) => `ca-bill-${n}-2025`);
const seeded = (id) => ({
  id, sourceId: id.split('-')[2].toUpperCase(), country: 'CA', jurisdiction: 'CA', title: 'Generated title',
  status: 'Signed into Law', predictedOutcome: 'Likely to pass', citizenImpactScore: 9,
  argumentsFor: ['a'], argumentsAgainst: ['b'], plainLanguageSummary: 'generated', url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-2',
});

describe('Canadian bill visibility', () => {
  test('all ten seeded records are hidden, even though their url points at parl.ca', () => {
    SEEDED_IDS.forEach((id) => {
      expect(isSeededCanadianBill(seeded(id))).toBe(true);
      expect(isPublishableCanadianBill(seeded(id))).toBe(false);
    });
    expect(filterPublishableCanadianBills(SEEDED_IDS.map(seeded))).toEqual([]);
  });

  test('a seeded id stays hidden even if it claims an official source', () => {
    expect(isPublishableCanadianBill({ ...seeded('ca-bill-c2-2025'), officialSource: 'legisinfo' })).toBe(false);
  });

  test('a bill without an official-source marker is hidden (hide until verified)', () => {
    expect(isPublishableCanadianBill({ id: '45-1-c-2', title: 'x' })).toBe(false);
    expect(isPublishableCanadianBill({ id: '45-1-c-2', officialSource: 'openparliament' })).toBe(false);
  });

  test('a LEGISinfo bill is shown, without any generated fields', () => {
    const real = { id: '45-1-c-2', officialSource: 'legisinfo', title: 'x', ...Object.fromEntries(UNOFFICIAL_CA_BILL_FIELDS.map((f) => [f, 'generated'])) };
    const out = filterPublishableCanadianBills([real, seeded('ca-bill-c3-2025')]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('45-1-c-2');
    UNOFFICIAL_CA_BILL_FIELDS.forEach((f) => expect(out[0]).not.toHaveProperty(f));
    expect(real.predictedOutcome).toBe('generated'); // input is not mutated
    expect(stripUnofficialBillFields(real)).not.toHaveProperty('predictedOutcome');
  });

  test('bad input is handled', () => {
    expect(filterPublishableCanadianBills(null)).toEqual([]);
    expect(filterPublishableCanadianBills([null, undefined, 5, 'x'])).toEqual([]);
    expect(isPublishableCanadianBill(null)).toBe(false);
  });

  test('votes are refused for seeded, unknown and unverified ids; accepted for a shown LEGISinfo bill', () => {
    const real = { id: '45-1-c-2', officialSource: 'legisinfo' };
    expect(canVoteOnCanadianBill('ca-bill-c2-2025', [real])).toBe(false);
    expect(canVoteOnCanadianBill('CA-BILL-C2-2025', [real])).toBe(false);
    expect(canVoteOnCanadianBill('unknown', [real])).toBe(false);
    expect(canVoteOnCanadianBill('', [real])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [{ id: '45-1-c-2' }])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [real])).toBe(true);
  });
});
