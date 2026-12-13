# Community sign-in: Stage 1 (Canada)

Stage 1 adds secure sign-in infrastructure for the future Civic Voice community questions and petitions. It **does not**
add submissions, reactions, reports, AI screening or any data written by browsers. Community features stay separate
from the official House of Commons e-petitions (SRC-FED-019, `member_recent_activity/ca-hoc-petitions`).

Status: code on branch `feat/ca-community-auth`. Off in production. Firebase Console and Vercel configuration are
**not** applied: see *Configuration needed (awaiting approval)*.

## What Stage 1 does

- **Sign-in methods:** Firebase Authentication with Google (pop-up) or a passwordless email link. There are no
  passwords and no anonymous accounts.
- **Where it appears:** a *Pilot account* panel in the Community tab of Petitions. Browsing stays open to everyone
  without an account.
- **Panel contents:**
  - signed out: Google button, email-link form, and a short note on what signing in stores;
  - after the email is sent: "check your inbox";
  - signed in: the email address, the pilot status (display only), the 18+ acknowledgement, and sign out;
  - error messages for each failure.
- **Email-link callback:** the link returns to the same page with `?cv_community_signin=1&mode=signIn&oobCode=…`.
  - The app opens Canada → Petitions → Community, and the panel completes the sign-in.
  - On the same device, the address saved when the link was sent is used, and kept for at most one hour.
  - On another device, the panel asks for the address.
  - The one-time parameters are then removed from the address bar.
  - Expired or used links show a clear message.
- **Error states:** closed or blocked pop-up, invalid or expired link, method not enabled, domain not authorised,
  network, too many attempts, and an email already used with another method. Raw error codes are never shown.

### Kept to development and preview

`communityAuthEnabled()` is true only if the Community preview is on and either the build is the local development
server, or `REACT_APP_CA_COMMUNITY_AUTH` is exactly `true`.

The production build has neither flag, so it never shows the panel and **never downloads or initialises the Firebase
Auth SDK**: the SDK is loaded lazily, in a separate file, only when the panel mounts.

### Files

| File | Purpose |
|---|---|
| `src/utils/communityAuth.js` | Flag, email-link URL helpers, short-lived email storage, error messages, display-only pilot status |
| `src/auth/communityAuthClient.js` | The only module that loads `firebase/auth` (lazily). Reusable in Stage 2, which will send `getIdToken()` to the server |
| `src/components/CommunityAccount.jsx` | The *Pilot account* panel |
| `src/components/CaCommunity.jsx`, `CaPetitions.jsx`, `src/App.js` | Wiring: the panel only with the flag; the email-link callback opens the Community tab |
| `docs/firestore-rules-proposal/community/` | Rules proposal (**not deployed**) and its README |
| `engine/test-firestore-rules-community.cjs` | Rules tests: static checks, plus emulator cases via `npm run test:rules:community` |
| `docs/community-policy-drafts.md` | Draft Privacy Policy and Terms changes (**not published**) |

## Invitation enforcement (server-side, Stage 2)

Signing in only proves who someone is. **Anyone can create a Firebase account**: the web API key is public by design,
and the Email/Password provider needed for email links can be called directly. Membership must therefore never be
decided in the browser. No browser allowlist, no client-side flag and no Firestore rule based on a client claim is
used as a security boundary.

Planned design:

1. **Invitations stay on the server.**
   - The founder records each invitation with an engine script: dry-run by default, Admin SDK, project guard.
   - It is stored in `community_invites/{HMAC-SHA-256(server secret, lower-cased email)}` as `{ status, created_at, expires_at }`
     (Stage 2 uses a keyed HMAC, not plain SHA-256; see `docs/community-stage2.md`).
   - Browsers cannot read or write this collection (see the rules).
2. **Joining.** The signed-in person confirms the 18+ acknowledgement. The Community tab then calls
   `POST /api/community/join` (Vercel) with the Firebase ID token and an App Check token.
3. **The server checks everything:**
   - the ID token, with revocation checked;
   - `email_verified`;
   - a matching, unexpired and unused invitation;
   - the App Check token;
   - a rate limit.

   Then, in one transaction, it creates `community_members/{uid}` (with the acknowledgement, wording version and
   time) and marks the invitation used. It also sets the custom claim `cv_pilot: true` on the Auth user.
4. **Every participation request** (submit, react, report) runs the same token checks again. It also requires the
   `cv_pilot` claim and an active `community_members/{uid}` record.
   - The membership record is the source of truth; the claim is only a fast path.
   - Suspending someone means: set the member status to `suspended`, remove the claim, and revoke their refresh tokens.

The panel's "Pilot access: invitation confirmed" reads the claim from the person's own token, for display only.

*Considered and not chosen:* Firebase Auth blocking functions (`beforeCreate`) could refuse sign-up for uninvited
emails. They need Identity Platform and Cloud Functions (the Blaze plan), which the project does not use.

## 18+ eligibility acknowledgement

- **The wording:** a checkbox, "I confirm that I am 18 or older and that I will follow the community rules"
  (`ELIGIBILITY_VERSION = 'pilot-2026-12'`).
- **No date of birth:** knowing whether someone is an adult is enough, so collecting more would go against data
  minimisation.
- **Stage 1** shows and explains the checkbox but **does not save it**: there are no browser writes.
- **Stage 2** sends it to `/api/community/join`. The server records `age_ack: true`, the wording version and the time
  in `community_members/{uid}`, and refuses to join without it.

**Limitations:**
- It is a self-declaration. Nobody's age is verified, and a minor can tick the box.
- Mitigations:
  - invitations go to people the founder knows or has screened;
  - the community rules forbid misrepresenting one's age;
  - an account found to belong to someone under 18 is removed, with its data.
- Before any public, non-invitation launch, age assurance must be reviewed again, including app-store age ratings for
  user-generated content.

## Firestore rules (proposal, not deployed)

`docs/firestore-rules-proposal/community/firestore.rules.community-proposed` is the deployed 1.2 plus one community
section. **Browsers can write nothing in it.**

| Collection | Browser access |
|---|---|
| `community_items` | Public read only when `status` is `open` or `closed`. Lists must filter on status |
| `community_submissions`, `community_reactions` | The owner reads their own records (`uid` field) |
| `community_members/{uid}` | The person reads their own record |
| `community_invites`, `community_reports`, `community_moderation_log`, `community_rate_limits` | None |

All writes go through the server (Admin SDK, Stage 2). `firestore.rules` is unchanged (1.2).

The separate voting proposal (1.3) also starts from 1.2. Whichever is promoted second must be rebased on the first.

**Tests** (`engine/test-firestore-rules-community.cjs`):
- **Static checks**, which run without the emulator:
  - `firestore.rules` is still 1.2;
  - the proposal differs from 1.2 only by the community section and the version line;
  - every community write rule is `if false`;
  - no grant depends on a token claim or an allowlist.
- **26 emulator cases**, run against both 1.2 and the proposal:
  - reads that are allowed and refused;
  - writes refused, even with a verified email and the `cv_pilot` claim;
  - existing data unchanged (the official petitions document, an existing vote counter).

  They need Java 21+: `npm run test:rules:community`. The first run, on 2026-12-12, passed all 56 checks (see
  the proposal README).

## App Check: assessment and recommendation

**What App Check would do:** it attaches a short-lived token to requests, proving they come from the real app, on a
real device, through reCAPTCHA. Enforcement is per service, and **all or nothing**.

**Why not to enforce it on Firestore now:**
- All public reads go straight to Firestore.
- Enforcing would reject every request without a valid token:
  - older cached copies of the app;
  - browsers where reCAPTCHA is blocked or fails;
  - local development without a debug token.

  Public pages would stop loading data.
- Community writes do not need it either: they will all go through our own API.

**Recommended order:**
1. **Stage 2:**
   - Register the web app for App Check with **reCAPTCHA Enterprise**, with the key restricted to our domains.
   - Initialise App Check in the browser **only where community sign-in is enabled**, with a debug token for localhost.
   - Send the token with every community API call. The Vercel API verifies it with the Admin SDK
     (`getAppCheck().verifyToken`) and refuses requests without a valid one.

   This protects all community writes without touching public reads.
2. **Do not enforce App Check on Firestore or Authentication yet.**
3. **Later, if wanted app-wide:**
   - initialise App Check in all clients;
   - watch the verified and unverified request metrics in the Firebase console for 2–4 weeks;
   - enforce Firestore only when unverified traffic is negligible, and have a rollback ready (turning enforcement off
     is immediate).

**Cost and privacy:** reCAPTCHA Enterprise has a monthly free quota; confirm the current figure before enabling it.
reCAPTCHA is a Google service that processes device and interaction signals, and the Privacy Policy must say so
(see the drafts).

## Configuration needed (awaiting approval; nothing applied)

### Firebase Console, project `civic-voice-5ea94`

1. **Authentication → Get started**, if Authentication is not yet enabled.
2. **Sign-in method → Google → Enable.**
   - Public-facing name: "Civic Voice".
   - Support email: an address you choose. It is shown on Google's consent screen.
3. **Sign-in method → Email/Password → Enable,** and turn on **Email link (passwordless sign-in)**.
   - Firebase requires the Email/Password provider to be on for email links.
   - The app never offers passwords. Accounts created another way still cannot participate, because invitations are
     checked on the server.
4. **Settings → User actions:** confirm **Email enumeration protection** is on. It is the default for newer projects.
5. **Settings → Authorized domains:** `localhost` and `civic-voice-5ea94.firebaseapp.com` are there by default.
   - Add **only** the preview address of this branch. Its exact name is known after the first Vercel preview build of
     `feat/ca-community-auth`; it looks like `civic-voice-app-git-feat-ca-com-…-khalid-sakaryas-projects.vercel.app`.
   - Do **not** add `civic-voice-app.vercel.app` until production sign-in is approved.
6. **Optional, Templates → Email address sign-in:** set the sender name to "Civic Voice". The default sender is
   `noreply@civic-voice-5ea94.firebaseapp.com`.
7. **Check in Google Cloud → APIs & Services → Credentials,** for the browser API key:
   - if it has HTTP-referrer restrictions, add the preview domain;
   - if it has API restrictions, allow the Identity Toolkit API and the Token Service API.

### Vercel, project `civic-voice-app`

- `REACT_APP_CA_COMMUNITY_AUTH=true`: type Config, **Preview** only, branch `feat/ca-community-auth`.
- Extend the existing `REACT_APP_CA_COMMUNITY_PREVIEW=true` (Preview, currently only `feat/ca-community-ui`) to the
  branch `feat/ca-community-auth` as well.
- Then redeploy the branch preview.

**No secrets are needed in Stage 1:** the Firebase web configuration is public. Stage 2 will need a server credential
in Vercel (a Firebase service account limited to what the API needs). That will be proposed separately.

## Known limits

- Some mobile browsers block pop-ups. The panel then suggests the email link.
- An email link opened on a different device asks for the address again.
- Signed-in state persists on the device until the person signs out (Firebase's default local persistence).
- **Deleting an account** is handled on request by the founder in the Firebase console. A self-service option comes
  with Stage 2.
- **Same email, two methods:** if someone first uses an email link and later Google with the same address, Firebase
  links them to one account (Google is a trusted provider for Gmail addresses). Otherwise the panel shows "This email
  already uses another sign-in method".
