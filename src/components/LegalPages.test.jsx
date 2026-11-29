import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import LegalPageOverlay from './LegalPages';

// The in-app Privacy Policy is a public statement. These tests pin it to what the code actually does, so the page cannot
// drift from the implementation again (it once said analytics and push notifications were "not currently enabled").
// They do NOT assert that the wording is legally approved: it is a draft for owner / legal review.

const ROOT = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');

const privacyText = () => {
  const { container } = render(<LegalPageOverlay page="privacy" onClose={() => {}} />);
  return container.textContent.replace(/\s+/g, ' ');
};
const entryTitles = () => {
  const { container } = render(<LegalPageOverlay page="privacy" onClose={() => {}} />);
  return [...container.querySelectorAll('h3')].map((h) => h.textContent.replace(/^\d+\./, '').trim());
};

describe('in-app Privacy Policy: statements that were inaccurate are gone', () => {
  const text = privacyText();

  test('no longer says analytics or push notifications are "not currently enabled"', () => {
    expect(text).not.toMatch(/push notifications, and email features are not currently enabled/i);
    expect(text).not.toMatch(/analytics, crash reporting, user accounts/i);
  });
  test('no longer says location is "not retained after your session ends" or "not shared with third parties"', () => {
    expect(text).not.toMatch(/not retained after your session ends/i);
    expect(text).not.toMatch(/location data is not shared with third parties/i);
  });
  test('no longer says the app does not "track your political views" (opinion votes are recorded and now disclosed)', () => {
    expect(text).not.toMatch(/track your political views/i);
  });
});

describe('in-app Privacy Policy: required disclosures are present', () => {
  const text = privacyText();
  const titles = entryTitles();

  test('has entries for opinion votes, usage analytics, optional notifications, data saved on the device, providers, and features not yet available', () => {
    for (const t of ['Opinion votes', 'Usage analytics', 'Notifications (optional)', 'Information saved on your device', 'Service providers', 'Features not yet available']) {
      expect(titles).toContain(t);
    }
  });
  test('analytics: automatic, what is recorded, stored by Google Firebase, search text stored as typed, no off switch', () => {
    expect(text).toMatch(/automatically records usage events/i);
    expect(text).toMatch(/a term you searched for/i);
    expect(text).toMatch(/search terms are stored as typed/i);
    expect(text).toMatch(/does not currently offer a setting to turn these events off/i);
  });
  test('notifications: optional, permission first, token on the device, saved in the database only with news alerts, no in-app deletion, nothing sent automatically', () => {
    expect(text).toMatch(/Notifications are optional/);
    expect(text).toMatch(/Nothing is registered unless you allow it/);
    expect(text).toMatch(/when you confirm your home region/);
    expect(text).toMatch(/Google Firebase Cloud Messaging/);
    expect(text).toMatch(/It is kept on your device/);
    expect(text).toMatch(/If you turn on news alerts, the token, the alert topic you chose and a time stamp are also saved in our database/);
    expect(text).toMatch(/does not yet offer a way to delete a token/);
    expect(text).toMatch(/does not send notifications automatically/);
  });
  test('location: home region kept on the device for up to 90 days, and EVERY day-count on the page equals the retention the code implements', () => {
    expect(text).toMatch(/up to 90 days/);
    const days = [...text.matchAll(/(\d+) days/g)].map((m) => Number(m[1]));
    expect(days.length).toBeGreaterThanOrEqual(2); // the location entry and the "saved on your device" entry
    expect(days.every((d) => d === 90)).toBe(true);
  });
  test('opinion votes: what is saved, no name/email/account attached, individual records not published', () => {
    expect(text).toMatch(/saves your choice, the item voted on, your province or region/);
    expect(text).toMatch(/No name, email address or account is attached to a vote/);
    expect(text).toMatch(/individual vote records are not published/);
  });
});

describe('in-app Privacy Policy: claims it must NOT make', () => {
  const text = privacyText();

  test('never calls the information "anonymous" (events carry region and time; "anonymous" is not supported)', () => {
    expect(text).not.toMatch(/anonymous/i);
  });
  test('makes no statement about whether anyone has ever sent a notification by hand (that is unconfirmed)', () => {
    expect(text).not.toMatch(/(no|never|not been) .{0,30}(notifications?|messages?) .{0,20}(have|has|were|was)? ?(ever )?(been )?sent/i);
    expect(text).not.toMatch(/manual/i);
  });
  test('contains no placeholder or draft markers, and does not claim to be legally approved', () => {
    expect(text).not.toMatch(/\bTBD\b|\bDRAFT\b|\[[^\]]*\]|lorem/i);
    expect(text).not.toMatch(/legally (approved|reviewed|compliant)|approved by (counsel|legal)/i);
  });
});

describe('in-app Privacy Policy: pinned to the code it describes', () => {
  test('the 90-day home-region retention is what App.js actually does', () => {
    const app = read('src', 'App.js');
    expect(app).toMatch(/Date\.now\(\) - grantedAt > 90 \* 24 \* 60 \* 60 \* 1000/);
    expect(app).toMatch(/localStorage\.removeItem\('cvHomeRegion'\)/);
  });
  test('usage events carry only the fields the policy lists, and none is an identifier (analytics.js and the Firestore rules agree)', () => {
    const analytics = read('src', 'analytics.js');
    const event = analytics.slice(analytics.indexOf('const event = {'), analytics.indexOf('addDoc('));
    for (const field of ['event_type', 'country', 'region', 'item_id', 'timestamp']) expect(event).toMatch(new RegExp(`\\b${field}\\b`));
    expect(event).not.toMatch(/user_?id|email|name:|device|uuid|ip\b/i);
    const rules = read('firestore.rules');
    const block = rules.slice(rules.indexOf('match /user_events/'), rules.indexOf('match /fcm_tokens/'));
    expect(block).toMatch(/allow read:\s+if false/);
    expect(block).toMatch(/hasOnly\(\s*\['event_type', 'country', 'region', 'item_id', 'timestamp', 'meta'\]\s*\)/);
  });
  test('votes: the stored record has no identifier and individual records cannot be read by the browser (rules)', () => {
    const rules = read('firestore.rules');
    const block = rules.slice(rules.indexOf('match /citizen_votes/'), rules.indexOf('match /vote_counts/{docId} {\n      allow read:   if true;\n      allow create'));
    expect(block).toMatch(/allow read:\s+if false/);
    expect(block).toMatch(/hasOnly\(\s*\['politicianId', 'voteType', 'userRegion', 'country', 'timestamp'\]\s*\)/);
  });
  test('notification claims: a token is requested only after permission is granted, in both flows (src/fcmFlows.js)', () => {
    const flows = fs.existsSync(path.join(ROOT, 'src', 'fcmFlows.js')) ? read('src', 'fcmFlows.js') : null;
    if (flows) {
      expect((flows.match(/permission !== 'granted'/g) || []).length).toBeGreaterThanOrEqual(1);
      expect(flows.indexOf('requestPermission()')).toBeLessThan(flows.indexOf('getToken(app)'));
    } else {
      // before PR #3 the flows live in App.js
      const app = read('src', 'App.js');
      expect(app.indexOf('await Notification.requestPermission()')).toBeLessThan(app.indexOf("register('/firebase-messaging-sw.js')"));
    }
  });
  test('no account, crash-reporting or third-party analytics code exists (so "not currently available" is true)', () => {
    const pkg = JSON.parse(read('package.json'));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(' ');
    expect(deps).not.toMatch(/sentry|bugsnag|crashlytics|amplitude|mixpanel|posthog|react-ga|plausible/i);
    const app = read('src', 'App.js');
    expect(app).not.toMatch(/firebase\/auth|signInWith|createUserWithEmailAndPassword|firebase\/analytics/);
  });
});

describe('onboarding notification slide does not promise automatic notifications (src/App.js)', () => {
  const app = read('src', 'App.js');
  const slide = app.slice(app.indexOf('// Slide 2: Notifications'), app.indexOf('const dots = [0, 1, 2]'));
  test('the slide exists and still only asks for browser permission', () => {
    expect(slide.length).toBeGreaterThan(500);
    expect(slide).toMatch(/Notification\.requestPermission\(\)\.finally\(completeOnboarding\)/);
    expect(slide).not.toMatch(/getToken|requestFcmToken|fcm/i); // opting in here registers nothing with Firebase
  });
  test('the old promises are gone', () => {
    expect(app).not.toMatch(/Get notified when new laws pass in your area/);
    expect(slide).not.toMatch(/politicians break promises|major spending decisions|New bills affecting you|polling updates|Government spending alerts/);
  });
  test('the new wording is accurate: optional, and not sent automatically', () => {
    expect(slide).toMatch(/Notifications are optional\./);
    expect(slide).toMatch(/does not send notifications automatically at this time/);
    expect(slide).toMatch(/Completely optional/);
  });
  test('the slide stays consistent with the Privacy Policy sentence', () => {
    const policy = read('src', 'components', 'LegalPages.jsx');
    expect(policy).toMatch(/The app does not send notifications automatically\./);
  });
});
