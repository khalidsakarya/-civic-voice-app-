import { fireEvent, render, screen, within } from '@testing-library/react';
import CaPetitions from './CaPetitions';

// The sign-in panel is tested in CommunityAccount.test.js; here the client is a stub so no Firebase code runs.
jest.mock('../auth/communityAuthClient', () => ({
  createCommunityAuthClient: () => ({ onUserChanged: async (cb) => { cb(null); return () => {}; }, claims: async () => ({}), isSignInLink: async () => false }),
}));

const openCommunity = () => {
  render(<CaPetitions status="error" communityEnabled />);
  fireEvent.click(screen.getByTestId('ca-pet-tab-community'));
};
const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });

test('without communityEnabled the page has no tabs and shows only official petitions', () => {
  render(<CaPetitions status="error" />);
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.getByTestId('ca-pet-official-note')).toBeInTheDocument();
  expect(screen.queryByTestId('ca-community')).toBeNull();
});

test('separate Official and Community tabs; the Community tab is labelled as a preview and not Parliament', () => {
  render(<CaPetitions status="error" communityEnabled />);
  expect(screen.getByTestId('ca-pet-tab-official')).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByTestId('ca-pet-tab-community'));
  expect(screen.queryByTestId('ca-pet-official-note')).toBeNull();
  expect(screen.queryByTestId('ca-pet-attribution')).toBeNull();
  expect(screen.getByTestId('ca-com-demo-banner')).toHaveTextContent(/nothing here is real/);
  expect(screen.getByTestId('ca-com-note')).toHaveTextContent(/not petitions to Parliament/);
  const cards = screen.getAllByTestId('ca-com-card');
  expect(cards.length).toBeGreaterThanOrEqual(3);
  cards.forEach((c) => expect(within(c).getByTestId('ca-com-example')).toHaveTextContent('Example'));
  screen.getAllByTestId('ca-com-card').filter((c) => c.dataset.type === 'petition')
    .forEach((c) => expect(within(c).getByTestId('ca-com-not-official')).toHaveTextContent('Not a petition to Parliament'));
  expect(screen.getByTestId('ca-com-source')).toHaveTextContent('Federal bill (LEGISinfo)');
  fireEvent.click(screen.getByTestId('ca-pet-tab-official'));
  expect(screen.getByTestId('ca-pet-official-note')).toBeInTheDocument();
});

test('example reactions only highlight the choice and show no totals: questions have three, petitions only Support', () => {
  openCommunity();
  const [question] = screen.getAllByTestId('ca-com-card').filter((c) => c.dataset.type === 'question');
  const petition = screen.getAllByTestId('ca-com-card').find((c) => c.dataset.type === 'petition');
  expect(within(question).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['ca-com-react-agree', 'ca-com-react-disagree', 'ca-com-react-concern']);
  expect(within(petition).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['ca-com-react-support']);
  const agree = within(question).getByTestId('ca-com-react-agree');
  expect(agree).toHaveTextContent(/^Agree$/);
  fireEvent.click(agree);
  expect(agree).toHaveTextContent(/^Agree$/);
  expect(agree).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(within(question).getByTestId('ca-com-react-concern'));
  expect(agree).toHaveAttribute('aria-pressed', 'false');
  expect(within(question).getByTestId('ca-com-react-concern')).toHaveTextContent(/^Concern \/ need more information$/);
  // No digits anywhere in the reaction controls of any example card.
  screen.getAllByTestId('ca-com-card').forEach((c) => within(c).getAllByRole('button').forEach((b) => expect(b.textContent).not.toMatch(/\d/)));
  expect(within(question).getByTestId('ca-com-react-note')).toHaveTextContent(/not saved or counted/);
});

test('ask a question: validation, preview, moderation explanation, and nothing can be submitted', () => {
  openCommunity();
  fireEvent.click(screen.getByTestId('ca-com-ask'));
  expect(screen.getByTestId('ca-com-form')).toHaveAttribute('data-type', 'question');
  expect(screen.queryByTestId('ca-com-addressee')).toBeNull();
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
  expect(screen.getAllByRole('alert').length).toBe(3);
  type('ca-com-title', 'How will progress be measured?');
  type('ca-com-description', 'Which public reports will show the results, and when? Call 613-555-0123.');
  expect(screen.getByTestId('ca-com-pi-hint')).toHaveTextContent(/phone number/);
  type('ca-com-topic', 'Health');
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
  const preview = screen.getByTestId('ca-com-preview');
  expect(within(preview).getByTestId('ca-com-example')).toHaveTextContent('Preview: not submitted');
  expect(within(preview).getByTestId('ca-com-react-agree')).toBeDisabled();
  expect(screen.getByTestId('ca-com-moderation')).toHaveTextContent(/reviewer reads every submission/);
  expect(screen.getByTestId('ca-com-not-sent')).toHaveTextContent(/Nothing has been sent or published/);
  expect(screen.getByTestId('ca-com-submit')).toBeDisabled();
  fireEvent.click(screen.getByTestId('ca-com-edit'));
  expect(screen.getByTestId('ca-com-title')).toHaveValue('How will progress be measured?');
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.getAllByTestId('ca-com-card').length).toBeGreaterThanOrEqual(3);
});

test('create a petition: addressee and requested action are required and shown in the preview', () => {
  openCommunity();
  fireEvent.click(screen.getByTestId('ca-com-create'));
  // Each control is named by its label alone; hints and counters are descriptions.
  expect(screen.getByRole('textbox', { name: 'Title' })).toBe(screen.getByTestId('ca-com-title'));
  expect(screen.getByRole('combobox', { name: 'Addressed to' })).toBe(screen.getByTestId('ca-com-addressee'));
  expect(screen.getByRole('textbox', { name: 'Requested action' })).toHaveAccessibleDescription(/What exactly should be done/);
  type('ca-com-title', 'Publish monthly processing times');
  type('ca-com-description', 'Applicants cannot see how long processing usually takes.');
  type('ca-com-topic', 'Democracy and government');
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
  expect(screen.queryByTestId('ca-com-preview')).toBeNull();
  type('ca-com-addressee', 'Government of Canada');
  type('ca-com-action', 'Publish the figures every month on canada.ca.');
  fireEvent.click(screen.getByTestId('ca-com-to-preview'));
  const preview = screen.getByTestId('ca-com-preview');
  expect(within(preview).getByTestId('ca-com-request')).toHaveTextContent('Addressed to: Government of Canada');
  expect(within(preview).getByTestId('ca-com-not-official')).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-submit')).toBeDisabled();
  fireEvent.click(screen.getByTestId('ca-com-discard'));
  expect(screen.queryByTestId('ca-com-preview')).toBeNull();
});

test('the sign-in panel appears only when community sign-in is enabled', async () => {
  const { unmount } = render(<CaPetitions status="error" communityEnabled />);
  fireEvent.click(screen.getByTestId('ca-pet-tab-community'));
  expect(screen.queryByTestId('ca-com-account')).toBeNull();
  expect(screen.getByTestId('ca-com-demo-banner')).not.toHaveTextContent(/signing in/);
  unmount();
  render(<CaPetitions status="error" communityEnabled communityAuthEnabled />);
  fireEvent.click(screen.getByTestId('ca-pet-tab-community'));
  expect(await screen.findByTestId('ca-com-auth-signed-out')).toBeInTheDocument();
  expect(screen.getByTestId('ca-com-demo-banner')).toHaveTextContent(/signing in is the only thing that contacts a server/);
});
