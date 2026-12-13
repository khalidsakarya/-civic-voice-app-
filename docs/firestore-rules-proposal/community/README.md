# Community rules proposal (1.2-community): NOT DEPLOYED

`firestore.rules.community-proposed` is the deployed ruleset 1.2 (`firestore.rules`) with one added section for the
future Civic Voice community questions and petitions, and a new version line. Nothing else changes.

## Principles

- **No browser writes at all.** Submissions, reactions, reports, membership and moderation will be written only by the
  Civic Voice server (Vercel API, Admin SDK). Before writing, the server verifies:
  - the Firebase ID token;
  - a verified email;
  - the server-recorded invitation;
  - App Check.
- **Public reads only of approved items:** `community_items` with status `open` or `closed`.
- **Private records readable only by their owner:** a person's own submissions, reactions and membership.
- **Server-only:** invitations, reports, moderation log and rate limits.
- **No client-side allowlists or claims as a boundary.** No rule grants access because of a token claim.
- **Separate from official petitions:** the official House of Commons petitions document
  (`member_recent_activity/ca-hoc-petitions`) is untouched.

See `docs/community-auth.md` for the whole design.

## Tests

```
node engine/test-firestore-rules-community.cjs     # static checks only (no emulator)
npm run test:rules:community                       # plus 26 access cases on 1.2 and on the proposal (Java 21+)
```

### Results (2026-12-12, local emulator, Temurin JDK 21.0.13)

- `npm run test:rules:community`: **56 passed, 0 failed**. That is 4 static checks, plus the 26 access cases on
  the deployed 1.2 rules (all community access refused) and the same 26 on the proposal (as designed).
- Existing suites, unchanged by this proposal: `test:rules` 143/143, `test:rules:ministers` 39/39,
  `test:rules:voting` 124/124.

## Before promoting

1. Run the emulator cases again and record the result here.
2. If the voting proposal (1.3) is promoted first, rebase this section onto it. Both start from 1.2.
3. Promote by copying the proposal into `firestore.rules`, with a review like `docs/firestore-rules-proposal/DEPLOYMENT.md`.
   **Deploying needs separate approval.** There is no reason to deploy before the Stage 2 API exists. Until then, the
   default-deny of 1.2 already keeps every community collection closed.
