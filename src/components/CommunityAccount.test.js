import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CommunityAccount from './CommunityAccount';
import { EMAIL_STORAGE_KEY } from '../utils/communityAuth';

const LINK = 'https://p.test/?cv_community_signin=1&apiKey=AIzaFAKE&oobCode=abc&mode=signIn&lang=en';

function fakeClient({ user = null, claims = {}, fail = {} } = {}) {
  let listener = () => {};
  const calls = [];
  const maybeFail = (name) => { if (fail[name]) throw Object.assign(new Error(name), { code: fail[name] }); };
  const client = {
    calls,
    emit: (u) => act(async () => { await listener(u); }),
    onUserChanged: async (cb) => { listener = cb; await cb(user); return () => { calls.push('unsubscribe'); }; },
    claims: async () => claims,
    signInWithGoogle: async () => { calls.push('google'); maybeFail('google'); },
    sendEmailLink: async (email) => { calls.push(['send', email]); maybeFail('send'); },
    isSignInLink: async (href) => href === LINK,
    completeEmailLink: async (email, href) => { calls.push(['complete', email, href]); maybeFail('complete'); },
    signOut: async () => { calls.push('signOut'); },
  };
  return client;
}
const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const setup = ({ client = fakeClient(), href = 'https://p.test/', storage = memoryStorage() } = {}) => {
  const history = { replaceState: jest.fn() };
  render(<CommunityAccount client={client} location={{ href }} history={history} storage={storage} />);
  return { client, history, storage };
};
const verified = { email: 'person@example.ca', emailVerified: true };

test('signed out: browsing needs no account; Google and email-link options; no date of birth asked', async () => {
  setup();
  expect(await screen.findByTestId('ca-com-auth-signed-out')).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-account')).toHaveTextContent(/read everything without an account/);
  expect(screen.getByTestId('ca-com-auth-google')).toHaveTextContent('Continue with Google');
  expect(screen.getByLabelText(/sign-in link by email/)).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-account')).toHaveTextContent(/does not ask for your date of birth/);
  expect(screen.queryByLabelText(/birth/i)).toBeNull();
});

test('Google sign-in errors are shown as plain messages', async () => {
  const client = fakeClient({ fail: { google: 'auth/popup-blocked' } });
  setup({ client });
  fireEvent.click(await screen.findByTestId('ca-com-auth-google'));
  expect(await screen.findByTestId('ca-com-auth-error')).toHaveTextContent(/blocked the Google window/);
  expect(screen.getByTestId('ca-com-auth-google')).not.toBeDisabled();
});

test('email link: validates the address, sends the link, and says to open it on this device', async () => {
  const { client } = setup();
  fireEvent.click(await screen.findByTestId('ca-com-link-submit'));
  expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
  expect(client.calls).toEqual([]);
  fireEvent.change(screen.getByTestId('ca-com-link-input'), { target: { value: 'person@example.ca' } });
  fireEvent.click(screen.getByTestId('ca-com-link-submit'));
  expect(await screen.findByTestId('ca-com-auth-sent')).toHaveTextContent('person@example.ca');
  expect(client.calls).toEqual([['send', 'person@example.ca']]);
});

test('returning from the email on the same device completes sign-in and removes the link from the address bar', async () => {
  const client = fakeClient();
  const storage = memoryStorage({ [EMAIL_STORAGE_KEY]: JSON.stringify({ email: 'person@example.ca', at: Date.now() }) });
  const { history } = setup({ client, href: LINK, storage });
  await waitFor(() => expect(client.calls).toContainEqual(['complete', 'person@example.ca', LINK]));
  await waitFor(() => expect(history.replaceState).toHaveBeenCalledWith(null, '', '/'));
});

test('returning on another device asks for the address; an expired link shows a clear error', async () => {
  const client = fakeClient({ fail: { complete: 'auth/expired-action-code' } });
  const { history } = setup({ client, href: LINK });
  expect(await screen.findByTestId('ca-com-auth-confirm')).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('ca-com-confirm-input'), { target: { value: 'person@example.ca' } });
  fireEvent.click(screen.getByTestId('ca-com-confirm-submit'));
  expect(await screen.findByTestId('ca-com-auth-error')).toHaveTextContent(/expired/);
  expect(history.replaceState).toHaveBeenCalledWith(null, '', '/');
});

test('signed in without an invitation: status is "not confirmed"; the 18+ acknowledgement is a self-declaration and is not saved', async () => {
  const client = fakeClient({ user: verified });
  const { storage } = setup({ client });
  expect(await screen.findByTestId('ca-com-auth-email')).toHaveTextContent('person@example.ca');
  expect(screen.getByTestId('ca-com-auth-status')).toHaveAttribute('data-status', 'awaiting-invitation');
  expect(screen.getByTestId('ca-com-auth-status')).toHaveTextContent(/confirms on its server/);
  fireEvent.click(screen.getByTestId('ca-com-eligibility-ack'));
  expect(screen.getByTestId('ca-com-eligibility-ack')).toBeChecked();
  expect(screen.getByTestId('ca-com-eligibility-note')).toHaveTextContent(/not saved/);
  expect(storage.m.size).toBe(0);
  fireEvent.click(screen.getByTestId('ca-com-auth-signout'));
  await waitFor(() => expect(client.calls).toContain('signOut'));
  await client.emit(null);
  expect(await screen.findByTestId('ca-com-auth-signed-out')).toBeInTheDocument();
});

test('the server-granted claim shows "invitation confirmed" (display only)', async () => {
  setup({ client: fakeClient({ user: verified, claims: { cv_pilot: true } }) });
  expect(await screen.findByTestId('ca-com-auth-status')).toHaveAttribute('data-status', 'pilot-member');
});
