/**
 * Stage 2 participation in the Community tab (preview only): joining with an invitation and sending for review.
 * The API is faked here; the real server rules are tested in server/community/__tests__ against the emulators.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CaCommunity from './CaCommunity';
import CommunityAccount from './CommunityAccount';
import { CommunityApiError } from '../utils/communityApi';

const verified = { uid: 'u1', email: 'person@example.ca', emailVerified: true };

function fakeClient(user = verified) {
  return {
    onUserChanged: async (cb) => { await cb(user); return () => {}; },
    claims: async () => ({}),
    isSignInLink: async () => false,
    getIdToken: jest.fn(async () => 'TOKEN'),
    signOut: async () => {},
  };
}

const rate = (used = 0) => ({ used, limit: 3, window_hours: 24, next_available_at: null });
const memberState = (submissions = [], used = 0) => ({ member: { status: 'active', joined_at: 1, eligibility_version: 'pilot-2026-12' }, can_submit: true, claim_synced: true, submissions, rate: rate(used) });
const nonMember = { member: null, can_submit: false, claim_synced: true, submissions: [], rate: rate() };

function fakeApi({ me = [nonMember], join = async () => ({}), submit = async () => ({}) } = {}) {
  const queue = [...me];
  return {
    me: jest.fn(async () => (queue.length > 1 ? queue.shift() : queue[0])),
    join: jest.fn(join),
    submit: jest.fn(submit),
  };
}

const renderAccount = (api, user = verified) => render(<CommunityAccount client={fakeClient(user)} api={api} participation location={{ href: 'https://p.test/' }} history={{ replaceState() {} }} storage={{ getItem: () => null, setItem() {}, removeItem() {} }} />);

test('not invited yet: status says not confirmed; joining needs the acknowledgement; server refusal is shown', async () => {
  const api = fakeApi({ join: async () => { throw new CommunityApiError(403, 'not_invited', 'No valid invitation was found for this email address.'); } });
  renderAccount(api);
  expect(await screen.findByTestId('ca-com-auth-status')).toHaveTextContent('Pilot access: not confirmed');
  const join = screen.getByTestId('ca-com-join');
  expect(join).toBeDisabled();
  fireEvent.click(screen.getByTestId('ca-com-eligibility-ack'));
  fireEvent.click(join);
  expect(await screen.findByTestId('ca-com-join-error')).toHaveTextContent('No valid invitation');
  expect(api.join).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('ca-com-my-submissions')).toBeNull();
});

test('joining with an invitation: the server confirms, the token is refreshed and "My submissions" appears', async () => {
  const client = fakeClient();
  const api = fakeApi({ me: [nonMember, memberState()] });
  render(<CommunityAccount client={client} api={api} participation location={{ href: 'https://p.test/' }} history={{ replaceState() {} }} storage={{ getItem: () => null, setItem() {}, removeItem() {} }} />);
  fireEvent.click(await screen.findByTestId('ca-com-eligibility-ack'));
  fireEvent.click(screen.getByTestId('ca-com-join'));
  expect(await screen.findByTestId('ca-com-my-submissions')).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-auth-status')).toHaveTextContent('Pilot access: active');
  expect(client.getIdToken).toHaveBeenCalledWith(true);
  expect(screen.queryByTestId('ca-com-eligibility')).toBeNull();
  expect(screen.getByTestId('ca-com-allowance')).toHaveTextContent('You can send 3 more in the next 24 hours.');
});

test('members see their own submissions with plain statuses and the decision note', async () => {
  const subs = [
    { id: 'a', kind: 'question', title: 'Question one title', status: 'pending_review', created_at: Date.UTC(2026, 11, 14) },
    { id: 'b', kind: 'petition', title: 'Petition two title', status: 'declined', created_at: Date.UTC(2026, 11, 13), decision_note: 'Not about a federal issue.' },
  ];
  renderAccount(fakeApi({ me: [memberState(subs, 3)] }));
  const items = await screen.findAllByTestId('ca-com-my-item');
  expect(items[0]).toHaveTextContent('Waiting for review');
  expect(items[1]).toHaveTextContent('Not published');
  expect(items[1]).toHaveTextContent('Not about a federal issue.');
  expect(screen.getByTestId('ca-com-allowance')).toHaveTextContent('reached the limit of 3');
});

test('suspended members are told their access is not active and cannot join again', async () => {
  renderAccount(fakeApi({ me: [{ ...nonMember, member: { status: 'suspended', joined_at: 1 } }] }));
  expect(await screen.findByTestId('ca-com-auth-status')).toHaveTextContent('not active');
  expect(screen.queryByTestId('ca-com-join')).toBeNull();
});

test('unverified email: no server call and no join form', async () => {
  const api = fakeApi();
  renderAccount(api, { ...verified, emailVerified: false });
  expect(await screen.findByTestId('ca-com-auth-status')).toHaveAttribute('data-status', 'unverified');
  expect(api.me).not.toHaveBeenCalled();
  expect(screen.queryByTestId('ca-com-join')).toBeNull();
});

// ── Community tab ──
const fill = (testid, value) => fireEvent.change(screen.getByTestId(testid), { target: { value } });
async function writeQuestion() {
  fireEvent.click(await screen.findByTestId('ca-com-ask'));
  fill('ca-com-title', 'How will rural internet progress be measured?');
  fill('ca-com-description', 'Many rural communities report slow connections. What targets are planned?');
  fill('ca-com-topic', 'Transportation and infrastructure');
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
}

test('members can send a draft for review; a retry of the same draft reuses its idempotency key', async () => {
  let attempt = 0;
  const api = fakeApi({
    me: [memberState()],
    submit: async () => {
      attempt += 1;
      if (attempt === 1) throw new CommunityApiError(0, 'network', 'Network problem. Check your connection and try again.');
      return { submission: { id: 's1', title: 'How will rural internet progress be measured?', status: 'pending_review' } };
    },
  });
  render(<CaCommunity authEnabled submitEnabled accountProps={{ client: fakeClient(), api }} />);
  expect(await screen.findByTestId('ca-com-my-submissions')).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-demo-banner')).toHaveTextContent('private review');
  await writeQuestion();
  fireEvent.click(await screen.findByTestId('ca-com-submit'));
  expect(await screen.findByTestId('ca-com-submit-error')).toHaveTextContent('Network problem');
  fireEvent.click(screen.getByTestId('ca-com-submit'));
  expect(await screen.findByTestId('ca-com-sent')).toHaveTextContent('waiting for review');
  expect(api.submit).toHaveBeenCalledTimes(2);
  const [k1, k2] = api.submit.mock.calls.map((c) => c[2]);
  expect(k1).toBe(k2);
  expect(api.submit.mock.calls[0][0]).toBe('question');
  await waitFor(() => expect(api.me.mock.calls.length).toBeGreaterThanOrEqual(2)); // list refreshed
});

test('server field errors are listed; a new draft gets a new key', async () => {
  const api = fakeApi({
    me: [memberState()],
    submit: async () => { throw new CommunityApiError(422, 'invalid_submission', 'Check the highlighted fields.', { fields: { topic: 'Choose a topic.' } }); },
  });
  render(<CaCommunity authEnabled submitEnabled accountProps={{ client: fakeClient(), api }} />);
  await screen.findByTestId('ca-com-my-submissions');
  await writeQuestion();
  fireEvent.click(await screen.findByTestId('ca-com-submit'));
  const err = await screen.findByTestId('ca-com-submit-error');
  expect(within(err).getByText('Choose a topic.')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('ca-com-edit'));
  fill('ca-com-title', 'How will rural internet progress be measured in 2027?');
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
  fireEvent.click(await screen.findByTestId('ca-com-submit'));
  await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
  expect(api.submit.mock.calls[0][2]).not.toBe(api.submit.mock.calls[1][2]);
});

test('signed-in non-members cannot send: the preview explains invitations and the button stays disabled', async () => {
  const api = fakeApi({ me: [nonMember] });
  render(<CaCommunity authEnabled submitEnabled accountProps={{ client: fakeClient(), api }} />);
  await screen.findByTestId('ca-com-join');
  await writeQuestion();
  expect(await screen.findByTestId('ca-com-not-sent')).toHaveTextContent('only to invited pilot members');
  expect(screen.getByTestId('ca-com-submit')).toBeDisabled();
  expect(api.submit).not.toHaveBeenCalled();
});

test('without the participation flag the tab stays the Stage 1 design preview (no API calls)', async () => {
  const api = fakeApi();
  render(<CaCommunity authEnabled accountProps={{ client: fakeClient(), api }} />);
  expect(await screen.findByTestId('ca-com-auth-status')).toHaveTextContent('Pilot access: not confirmed');
  await writeQuestion();
  expect(screen.getByTestId('ca-com-submit')).toBeDisabled();
  expect(api.me).not.toHaveBeenCalled();
});
