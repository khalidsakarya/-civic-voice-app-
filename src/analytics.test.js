/**
 * Analytics are sent only from deployed sites: local hosts and the development server write nothing to `user_events`.
 */
import { analyticsEnabled, logEvent } from './analytics';

const mockAdds = [];
jest.mock('./firebase.js', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ __col: name }),
  addDoc: async (col, data) => { mockAdds.push([col.__col, data]); return { id: 'x' }; },
}));

test('local hosts and the development server send nothing; deployed hosts do', () => {
  for (const hostname of ['localhost', '127.0.0.1', '::1', '[::1]', 'app.localhost', 'LOCALHOST']) {
    expect(analyticsEnabled({ env: { NODE_ENV: 'production' }, hostname })).toBe(false);
  }
  expect(analyticsEnabled({ env: { NODE_ENV: 'development' }, hostname: 'civic-voice-app.vercel.app' })).toBe(false);
  expect(analyticsEnabled({ env: { NODE_ENV: 'production' }, hostname: 'civic-voice-app.vercel.app' })).toBe(true);
  expect(analyticsEnabled({ env: { NODE_ENV: 'development', REACT_APP_ANALYTICS_LOCAL: 'true' }, hostname: 'localhost' })).toBe(true);
});

test('logEvent writes nothing when served from localhost (jsdom)', async () => {
  expect(window.location.hostname).toBe('localhost');
  logEvent('page_view', { country: 'CA', itemId: 'senate' });
  await Promise.resolve();
  expect(mockAdds).toEqual([]);
});
