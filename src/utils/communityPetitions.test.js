import {
  communityPreviewEnabled, draftErrors, previewItem, personalInfoHints, sourceRefProblems, describeSourceRef,
  DEMO_ITEMS, REACTIONS, SOURCE_REF_KINDS, TOPICS, ADDRESSEES, EMPTY_DRAFT,
} from './communityPetitions';

const goodQuestion = { ...EMPTY_DRAFT, title: 'How will progress be measured?', description: 'Which public reports will show the results, and when?', topic: TOPICS[0] };
const goodPetition = { ...goodQuestion, title: 'Publish monthly processing times', addressee: ADDRESSEES[0], requestedAction: 'Publish the figures every month on canada.ca.' };

test('the Community tab is off in a production build unless REACT_APP_CA_COMMUNITY_PREVIEW is exactly "true"', () => {
  expect(communityPreviewEnabled({ NODE_ENV: 'production' })).toBe(false);
  expect(communityPreviewEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: '1' })).toBe(false);
  expect(communityPreviewEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: 'true' })).toBe(true);
  expect(communityPreviewEnabled({ NODE_ENV: 'development' })).toBe(true);
});

test('draft validation: title, description and topic for questions; addressee and requested action for petitions', () => {
  expect(draftErrors('question', goodQuestion)).toEqual({});
  expect(draftErrors('petition', goodPetition)).toEqual({});
  expect(Object.keys(draftErrors('question', EMPTY_DRAFT)).sort()).toEqual(['description', 'title', 'topic']);
  expect(Object.keys(draftErrors('petition', goodQuestion)).sort()).toEqual(['addressee', 'requestedAction']);
  expect(draftErrors('question', { ...goodQuestion, title: 'x'.repeat(121) }).title).toMatch(/at most 120/);
  expect(draftErrors('question', { ...goodQuestion, topic: 'Made up' }).topic).toBeDefined();
  expect(draftErrors('other', goodQuestion)).toEqual({ type: expect.any(String) });
});

test('the preview item has no totals, no source link, and petition fields only for petitions', () => {
  const q = previewItem('question', goodQuestion);
  expect(q).not.toHaveProperty('counts');
  expect(q.addressee).toBeNull();
  expect(q.source_ref).toBeNull();
  expect(previewItem('petition', goodPetition).requestedAction).toBe(goodPetition.requestedAction);
});

test('reactions: Agree, Disagree, Concern for questions; Support only for petitions', () => {
  expect(REACTIONS.question.map((r) => r.key)).toEqual(['agree', 'disagree', 'concern']);
  expect(REACTIONS.petition.map((r) => r.key)).toEqual(['support']);
});

test('contact-detail hints for emails and phone numbers', () => {
  expect(personalInfoHints('write to jane@example.com')).toHaveLength(1);
  expect(personalInfoHints('call 613-555-0123')).toHaveLength(1);
  expect(personalInfoHints('Bill C-5 passed in 2025')).toEqual([]);
});

test('source_ref: optional, registered kinds only, official links only, no extra fields', () => {
  expect(sourceRefProblems(null)).toEqual([]);
  expect(sourceRefProblems({ kind: 'hoc_petition', id: 'e-7513', register_id: 'SRC-FED-019', url: 'https://www.ourcommons.ca/petitions/en/Petition/Details?Petition=e-7513' })).toEqual([]);
  expect(sourceRefProblems({ kind: 'government_statement', id: 'x' })[0]).toMatch(/no registered source/);
  expect(sourceRefProblems({ kind: 'tweet', id: 'x' })[0]).toMatch(/unknown kind/);
  expect(sourceRefProblems({ kind: 'ca_bill', id: 'x', register_id: 'SRC-FED-019' })).toContain('register_id must be SRC-FED-008');
  expect(sourceRefProblems({ kind: 'ca_bill', id: 'x', url: 'https://example.com/' }).join()).toMatch(/official/);
  expect(sourceRefProblems({ kind: 'ca_bill', id: 'x', note: 'hi' })).toContain('unexpected field');
  Object.values(SOURCE_REF_KINDS).filter((k) => k.enabled).forEach((k) => expect(k.register_id).toMatch(/^SRC-FED-\d{3}$/));
});

test('demonstration items are valid, fictional and use only the reactions of their type', () => {
  expect(DEMO_ITEMS.length).toBeGreaterThanOrEqual(3);
  for (const item of DEMO_ITEMS) {
    expect(draftErrors(item.type, item)).toEqual({});
    expect(item).not.toHaveProperty('counts'); // no simulated totals
    expect(sourceRefProblems(item.source_ref)).toEqual([]);
    expect(item.id).toMatch(/^demo-/);
  }
  expect(describeSourceRef(DEMO_ITEMS.find((i) => i.source_ref).source_ref)).toMatchObject({ registerId: 'SRC-FED-008', url: null });
});
