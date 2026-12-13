import { createCommunityApi, CommunityApiError, newIdempotencyKey, submissionBody } from './communityApi';
import { communitySubmitEnabled, ELIGIBILITY_VERSION } from './communityAuth';

const okJson = (data, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => data });

test('participation is off unless sign-in is on and REACT_APP_CA_COMMUNITY_SUBMIT is exactly "true"', () => {
  const preview = { NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_PREVIEW: 'true', REACT_APP_CA_COMMUNITY_AUTH: 'true' };
  expect(communitySubmitEnabled({ NODE_ENV: 'production' })).toBe(false);
  expect(communitySubmitEnabled(preview)).toBe(false);
  expect(communitySubmitEnabled({ ...preview, REACT_APP_CA_COMMUNITY_SUBMIT: '1' })).toBe(false);
  expect(communitySubmitEnabled({ ...preview, REACT_APP_CA_COMMUNITY_SUBMIT: 'true' })).toBe(true);
  expect(communitySubmitEnabled({ NODE_ENV: 'production', REACT_APP_CA_COMMUNITY_SUBMIT: 'true' })).toBe(false);
});

test('submissionBody sends only the form fields; questions have no addressee or requested action', () => {
  const draft = { title: 't', description: 'd', topic: 'Health', addressee: 'Other', requestedAction: 'a' };
  expect(submissionBody('question', draft)).toEqual({ kind: 'question', title: 't', description: 'd', topic: 'Health' });
  expect(submissionBody('petition', draft)).toEqual({ kind: 'petition', title: 't', description: 'd', topic: 'Health', addressee: 'Other', requestedAction: 'a' });
});

test('requests carry the ID token; submit carries the idempotency key; join sends both acknowledgements', async () => {
  const fetchImpl = jest.fn(() => okJson({ ok: true }));
  const api = createCommunityApi({ getIdToken: async () => 'TOKEN', fetchImpl });
  await api.me();
  await api.join();
  await api.submit('question', { title: 't', description: 'd', topic: 'Health' }, 'key-1234567890abcdef');
  const [meUrl, meInit] = fetchImpl.mock.calls[0];
  expect(meUrl).toBe('/api/community/me');
  expect(meInit.headers.Authorization).toBe('Bearer TOKEN');
  expect(meInit.method).toBe('GET');
  const joinInit = fetchImpl.mock.calls[1][1];
  expect(JSON.parse(joinInit.body)).toEqual({ age_ack: true, rules_ack: true, eligibility_version: ELIGIBILITY_VERSION });
  const submitInit = fetchImpl.mock.calls[2][1];
  expect(submitInit.headers['Idempotency-Key']).toBe('key-1234567890abcdef');
  expect(submitInit.headers['Content-Type']).toBe('application/json');
});

test('errors become CommunityApiError with the server message, field errors and retry time', async () => {
  const fetchImpl = () => okJson({ error: { code: 'rate_limited', message: 'Limit reached', retry_after_seconds: 60, fields: { title: 'x' } } }, 429);
  const api = createCommunityApi({ getIdToken: async () => 'T', fetchImpl });
  await expect(api.me()).rejects.toMatchObject({ status: 429, code: 'rate_limited', message: 'Limit reached', retryAfterSeconds: 60, fields: { title: 'x' } });
  const offline = createCommunityApi({ getIdToken: async () => 'T', fetchImpl: () => Promise.reject(new Error('offline')) });
  await expect(offline.me()).rejects.toMatchObject({ code: 'network' });
  const signedOut = createCommunityApi({ getIdToken: async () => null, fetchImpl: jest.fn() });
  await expect(signedOut.me()).rejects.toBeInstanceOf(CommunityApiError);
});

test('idempotency keys are random and valid for the server', () => {
  const a = newIdempotencyKey({ randomUUID: () => '0b9f1f4e-7a52-4c39-9a7b-0d2f3c4e5f60' });
  expect(a).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  const b = newIdempotencyKey({ getRandomValues: (arr) => { arr.fill(7); return arr; } });
  expect(b).toMatch(/^[0-9a-f]{32}$/);
  const c = newIdempotencyKey(null);
  expect(c).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(c).not.toBe(newIdempotencyKey(null));
});
