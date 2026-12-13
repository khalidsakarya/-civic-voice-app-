# Community pilot: Stage 2 (Canada)

Invitation-only participation for the Community tab. Invited members aged 18 and over can join and send public questions and
community petitions **for review**. Nothing is published until the founder approves it. Reactions and reports are Stage 3.

**Status:** code and tests on `feat/ca-community-auth`. Not configured on Vercel or Firebase, not deployed, and
`firestore.rules` is unchanged (1.2). Production is unaffected. The API refuses to run on a Vercel Production deployment.

## Architecture

- **Browser:** never writes to Firestore. It calls three Vercel functions with the person's Firebase ID token.
- **Server:** Vercel Node functions (`api/community/*.js`), using the Firebase Admin SDK. They stay on the Firebase Spark plan:
  no Cloud Functions.
- **Shared logic:** `server/community/*.cjs`.
- **Founder tool:** `engine/community-admin.cjs`. It runs locally and is not reachable from the web.

| Endpoint | Purpose |
|---|---|
| `POST /api/community/join` | Join with a server-verified invitation and the 18+ and community-rules acknowledgement |
| `POST /api/community/submit` | Send a question or petition for review. Requires an `Idempotency-Key` header |
| `GET /api/community/me` | The caller's membership, their own submissions and their 24-hour allowance. Also repairs the display claim |

## Checks on every request (`server/community/auth.cjs`)

1. **App Check token,** when `CV_COMMUNITY_REQUIRE_APP_CHECK=true`. Off until App Check is registered.
2. **Firebase ID token,** verified with revocation checked (`verifyIdToken(token, true)`).
3. **Verified email** (`email_verified === true`).
4. **Active membership,** for submissions:
   - `community_members/{uid}.status === 'active'`;
   - its `email_hmac` must equal the HMAC of the token's email.

**The membership record is authoritative.** The `cv_pilot` claim exists only so the browser can display status; the server
never uses it to allow anything.

## Invitations (`community_invites/{HMAC}`)

- **Document id:** `HMAC-SHA-256(CV_COMMUNITY_INVITE_HMAC_KEY, "civic-voice/community-invite/v1\n" + lower-cased email)`.
  The address is not stored anywhere. Without the secret, a leaked record cannot be matched to an address by hashing guesses.
- **Rules:** single use (`pending` → `used`, with `used_by_uid`); an expiry within 60 days; revocable while pending.
- **Joining** is one transaction:
  - the invitation is checked and marked used;
  - `community_members/{uid}` is created, recording `age_ack`, `rules_ack`, `eligibility_version` (`pilot-2026-12`) and the time.
- **Idempotent:** joining again with an active membership returns it unchanged. A suspended or revoked member cannot re-join.
- **Recoverable:** the claim is set after the transaction. If that fails, the membership still stands, and submitting works
  because the claim is not used for access. The claim is repaired by the next `join`, by `GET /me`, or by
  `community-admin sync-claims`.

## Submissions (`community_submissions/{id}`)

- **Validated on the server** (`validate.cjs`):
  - the kinds, topics, addressees and lengths match the form; a unit test keeps them identical;
  - text is normalised to NFC, with control, zero-width and bidi characters removed;
  - unknown fields are refused.
- **Idempotency:** the document id is `sha256(uid, Idempotency-Key)`.
  - A retry with the same content returns the saved submission and is not counted again.
  - The same key with different content returns 409.
- **Rate limit:** at most **3 per account in any rolling 24 hours**. The limit is kept in `community_rate_limits/{uid}`.
  - It is checked and updated in the **same transaction** as the write.
  - The emulator test sends 5 in parallel; exactly 3 are saved.
- **Saved privately** as `pending_screening`, then screened → `pending_review`. The API never publishes.

## Screening (`screening.cjs`)

- **Interface:** `screen(text) → { decision: pass | flag, categories, reasons, provider, model, version }`. The provider is
  chosen by `CV_COMMUNITY_SCREENING_PROVIDER`.
- **Default `manual`:** no external provider; every submission is flagged for human review.
- **Local checks always run:** contact details and links are flagged.
- **What a provider receives:** only the text, with emails and phone numbers redacted. Never the author's identity.
- **Failure or timeout (6 s)** → `flag`. Screening labels submissions only; it never publishes or deletes.
- **Adding a provider** is one adapter in `PROVIDERS`, once one is chosen and approved.

## Founder workflow (`engine/community-admin.cjs`)

**Two steps for every change.**
1. Run the command without `--approve-plan`. It shows the plan and its sha256 and writes nothing.
2. Re-run with `--approve-plan=<sha256>`. The plan is recomputed and must match, and the write re-checks the same
   preconditions in a transaction.

The tool prints addresses only masked (`j***@example.ca`). Every change adds an entry to `community_moderation_log`.

```
node engine/community-admin.cjs invite --email=<address> --expires=YYYY-MM-DD
node engine/community-admin.cjs revoke-invite --email=<address>
node engine/community-admin.cjs suspend|reinstate|revoke --uid=<uid> --reason="<text>"
node engine/community-admin.cjs review-queue
node engine/community-admin.cjs approve --id=<submission id> --note="<private note>"
node engine/community-admin.cjs decline --id=<submission id> --note="<private note>" [--public-note="<shown to the author>"]
node engine/community-admin.cjs list-invites | list-members | sync-claims --uid=<uid>
```

**Member actions:**
- **Suspend** sets the status to `suspended`, removes the claim and **revokes refresh tokens**. The person's next request fails
  immediately.
- **Reinstate** restores the status to `active` (from `suspended` only).
- **Revoke** is permanent.

**Review:**
- **Approve** copies the public fields to `community_items/{id}` (`status: open`), with **no author uid**. The author must
  still be an active member.
- **Decline** keeps the submission private. An optional public note is shown to the author under "My submissions".

## Browser (preview only)

- **Flag:** `REACT_APP_CA_COMMUNITY_SUBMIT=true`, which also needs the Stage 1 flags. Without it the tab is the Stage 1 design
  preview, and no API calls are made.
- **Pilot account panel:**
  - shows server status (not confirmed, active or not active);
  - **Join the pilot**, with the existing 18+ and rules checkbox;
  - **My submissions**, with plain statuses and the remaining allowance.
- **Preview step:**
  - **Send for review** is enabled only when the server says `can_submit`;
  - one idempotency key per draft: a retry reuses it, an edit creates a new one.

## Configuration needed (each step needs approval; nothing applied)

1. **Service account:** a dedicated account in `civic-voice-5ea94`, for example `community-api@…`, with only:
   - `roles/datastore.user` (Firestore read/write);
   - `roles/firebaseauth.admin` (verify, revoke, claims).

   Its key is entered in Vercel by the founder.
2. **HMAC secret:** at least 32 random bytes. It is generated locally and stored in the engine `.env` as
   `CV_COMMUNITY_INVITE_HMAC_KEY` for the founder tool. The founder enters the same value in Vercel.
3. **Vercel `civic-voice-app`,** Preview, branch `feat/ca-community-auth` only:
   - `CV_COMMUNITY_API_ENABLED=true`;
   - `CV_FIREBASE_ADMIN_CLIENT_EMAIL`;
   - `CV_FIREBASE_ADMIN_PRIVATE_KEY` (Secret);
   - `CV_COMMUNITY_INVITE_HMAC_KEY` (Secret);
   - `REACT_APP_CA_COMMUNITY_SUBMIT=true`.

   Then redeploy the branch preview.
4. **Optional App Check:** reCAPTCHA Enterprise, then `CV_COMMUNITY_REQUIRE_APP_CHECK=true`.
5. **Not needed for the pilot API:** Firestore rules. The Admin SDK bypasses them, and the deployed 1.2 rules already deny
   browsers all community collections. The read-only community section of the rules proposal matters only when approved
   items are shown publicly (Stage 3).

## Tests

- `npm run test:community:unit`: helpers, validation, screening, HMAC, runtime guards, and list parity with the form. 14 tests.
- `npm run test:community:api`: 17 tests with real ID tokens and transactions on the Firestore and Auth emulators.
  - authentication and verified email;
  - invitations (HMAC only; plan hash enforced; expired, revoked and used invitations refused);
  - idempotent join and claim-failure recovery;
  - email mismatch;
  - validation, idempotency and the concurrent rate limit, including the rolling window;
  - own submissions only;
  - suspension (tokens revoked) and reinstatement;
  - review (published items have no author identity);
  - App Check enforcement.
- Jest: `src/components/CommunityParticipation.test.js` and `src/utils/communityApi.test.js`.

## Open decisions

- **Screening provider:** `manual` until one is chosen.
- **Data retention** for declined submissions and the moderation log.
- **Privacy:** publishing the privacy policy and community rules (PIPEDA, Québec Law 25) before the first real invitation.
- **App Check** registration.
