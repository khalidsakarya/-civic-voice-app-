# Firestore rules: Canadian news reactions (PROMOTED IN THE REPO AS 1.2.1, NOT DEPLOYED)

| File | What it is |
|---|---|
| `firestore.rules.baseline-1.2-deployed` | The ruleset live in `civic-voice-5ea94` (1.2, SHA-256 `26ee56dc…c685`, ruleset `a955639b…`, released 2026-12-06), byte for byte. Verified against the live release on 2026-12-13. **The rollback file.** |
| `firestore.rules.reactions-proposed` | The reviewed proposal: 1.2 plus one block for `ca_news_reactions`, inserted before the usage-analytics rule, and a version line. |
| `/firestore.rules` | **1.2.1** = the proposal with a "promoted … NOT deployed" version line (promoted 2026-12-13 on `feat/ca-news-reactions-activation-prep`). Merging does not deploy it; deployment is a separate, approval-gated step. |

Nothing else differs from 1.2; the tests check this. The voting (1.3) and community proposals stay separate and
unpromoted; their suites now read the frozen 1.2 copy and check that `firestore.rules` is 1.2 plus only this block.

## Data

| Path | Fields | Who can read | Who can write |
|---|---|---|---|
| `ca_news_reactions/{itemId}` | `like`, `concerned`, `dislike` (integers ≥ 0), `updated` (server time); after closing also `closed_at`, `by_day` and `by_day_basis` (Admin SDK only; `by_day` is the final ballots by last-change date, not a history) | Anyone (public totals) | An **anonymous** Firebase identity, only in the same atomic write as its own ballot change, only by the step that change implies, and only while the item is not closed |
| `ca_news_reactions/{itemId}/ballots/{uid}` | `reaction` (`like`, `concerned` or `dislike`), `created`, `updated` (server times) | The ballot's owner only; never listable | The owner, only together with the matching counter step |

`itemId` must be an official news or Gazette item id (`canada_ca-`, `pmo-` or `canada_gazette-` followed by 16 lowercase
hex characters), as in `news_alerts/ca-official-news`. Legacy `news-alert-ca-…` ids and bills cannot take reactions.

## What the rules enforce

- **Anonymous identities only.** `request.auth.token.firebase.sign_in_provider == 'anonymous'`. A Community account
  (Google or email link) can neither react nor read a ballot, so a reaction can never be tied to a named account.
- **One ballot per identity per item.** The ballot's document id is the caller's `request.auth.uid`.
- **Counters follow ballots exactly.** For each of the three fields, the new value must equal the old value plus
  `(after == field ? 1 : 0) − (before == field ? 1 : 0)`, where before and after are the caller's ballot before and
  after the write, read with `get`/`exists` and `getAfter`/`existsAfter`. The counter rule checks this against the
  caller's own ballot, and the ballot rule checks it against the counter, so neither can change alone:
  - cast: ballot created, +1;
  - switch: ballot updated, −1 on the old reaction and +1 on the new one;
  - retract: ballot deleted, −1.
- **No arbitrary totals.** Setting, multi-step, extra or foreign fields, negative values and no-op writes are refused.
- **Closed items are frozen.** Once the retention clean-up sets `closed_at`, every client write to the item is
  refused (cast, switch, retract, or removing `closed_at`), because a ballot change needs a counter change. Totals stay
  readable.
- **No personal data.** Ballots may hold only `reaction`, `created` and `updated`. Both times must be the server time,
  and `created` cannot change on a switch.
- **Counters are never deleted.** A ballot can be deleted only by its owner, as a retraction with its −1, or by the
  Admin SDK (retention, deletion requests).
- **Signed out:** read the totals only.

## Cost

Each reaction is one transaction: 1 read of the caller's ballot, 2 writes, and the rule lookups (about 4 document
accesses, billed as reads). Totals are read only for the cards on screen, with one `in` query per 30 ids, and cached
in the browser for 10 minutes. The monthly clean-up reads each counter once plus a ballot count per counter.

## Limits (rules cannot do these)

- A new anonymous identity (a private window, cleared storage, another browser or device) can react again. Firebase
  limits anonymous sign-ups per IP address, but the counts are **not one per person** and are not a representative
  sample.
- There is no rate limit. Scripts that create identities can add reactions. Firebase App Check (reCAPTCHA) would block
  most scripts; it is a separate, monitored rollout.
- Well-formed but unknown ids (16 random hex characters) can get counters. The app reads only the ids on screen, and
  the clean-up closes them at its next run (they are not in the news document).

## Tests

All in the Firebase emulator (Java 21+; project `demo-civic-rules`; nothing touches production). Last run 2026-12-13.

- `npm run test:rules:reactions`: **104 passed, 0 failed.**
  - **Integrity:** the frozen baseline is the deployed 1.2; the proposal differs only by the block and the version
    line; `firestore.rules` equals the proposal except its version line; the block matches only `ca_news_reactions`
    and its ballots.
  - **Under the deployed 1.2:** every reaction read and write is refused, so the feature is inert until deployment.
  - **Under the proposal:** the app's own transaction casts, switches and retracts; stored results are exact; 25+
    tampering cases are refused; Community Google and email-link accounts are refused; closed items refuse new
    reactions, switches, retractions and removing `closed_at`, and stay readable.
  - **Concurrency:** after each case every count equals the number of ballots holding that reaction, and none is
    negative: 12 simultaneous visitors; one visitor in two tabs; two simultaneous switches; a retraction racing a
    switch; two hand-made non-transaction casts (exactly one accepted); 40 random reactions by 8 visitors at once.
  - Legacy `news_votes`, `news_vote_counts` and `news_alerts` behave exactly as under 1.2.
- **Mutation check:** each of 10 deliberately weakened copies of the block was caught: no step check; no owner check;
  unrestricted ballot fields; unrestricted counter fields; no id check; negative counts; `created` may change; listable
  ballots; any sign-in provider allowed; closed check removed. Use `CV_RULES_PROPOSED_PATH` to point the test at a
  mutant.
- `npm run test:reactions:retention`: **20 passed** (retention clean-up, inconsistent totals left untouched at plan and
  apply time, deadline warnings, and verified deletion requests, with real visitor reactions through `firestore.rules`;
  see `docs/ca-news-reactions.md`). The proposed `ca_news_reaction_requests` rule is not in `firestore.rules`.
- Unaffected suites re-run against the promoted file: `npm run test:rules:voting` 124 passed, `npm run
  test:rules:community` 56 passed; CI's `engine/test-rules-readiness.cjs` 10, `engine/test-ministry-roster.cjs` 16 and
  `engine/test-official-news-update.cjs` 21 passed.
