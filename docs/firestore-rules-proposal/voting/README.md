# Firestore rules 1.3: voting integrity (PROPOSED, NOT DEPLOYED)

`firestore.rules.voting-proposed` is the deployed 1.2 ruleset (frozen in `firestore.rules.baseline-1.2-deployed`) with two changes:
- the version line;
- the six client-writable voting rules in Section 3: `citizen_votes`, `vote_counts`, `surveys`, `news_votes`, `news_vote_counts`, `department_votes`.

Everything else is byte-identical; the test checks this. `firestore.rules` is unchanged and deploying is a separate, approval-gated decision.

## The problem in 1.2

There is no client identity (no Firebase Auth). The vote counters accepted any create or update:

| Collection | 1.2 rule | What any unauthenticated client could do |
|---|---|---|
| `vote_counts` | create/update allowed for any document except `ca-bill:cabill…` | Set or overwrite any total (`{support: 1000000}`), make it negative, add or remove fields, or create any number of documents under any id |
| `news_vote_counts` | create/update `if true` | Same, and move an item to another country |
| `department_votes` | create/update `if true` | Same |
| `surveys` | create/update `if true` | Same |
| `citizen_votes` | create, with field names fixed | Any vote type, country, region or client-chosen timestamp |
| `news_votes` | create, with field names fixed | Same |

These six collections are read only by the public app: there is no server-side tally. The displayed totals are therefore exactly what the counters hold.

Production on 2026-12-06 (read-only count and shape check, 25 reads):
- `vote_counts`: 2 documents (`ca-mp:ziad_aboultaif`, `ca-pm`), all counters integer 0;
- `citizen_votes`: 19 records;
- `news_votes`: 1 test record;
- `news_vote_counts`, `department_votes`, `surveys`: empty.

Every existing document is compatible with 1.3. Nothing needs migrating, and vote ids stay as they are.

## The app's real voting writes (src/App.js)

| Path | Writes |
|---|---|
| MPs, senators, Prime Minister: `voteCaMember`, `votePM` → `submitVote` (`App.js:5835`) | `vote_counts/<id>` merge with `increment(±1)` on support/oppose/concerned (vote, switch or retract), then one `citizen_votes` record for a new vote |
| Bills: `voteBill` (`App.js:5519`) → `submitVote` | Same collections, **but with a client bug**: it always passes `prevVote = null` and the button's raw value. Clicking again adds another +1, switching never subtracts, un-voting sends an `increment(1)` to a field named `remove`, and the Legislative Hub choice (`caBillVotes`) is not persisted, so a reload allows voting again |
| Federal news: `submitNewsVote` (`App.js:18854`) | `news_vote_counts/<newsId>` merge `{newsId, country: 'CA', updated: serverTimestamp(), ±1}`, plus a `news_votes` record |
| Provincial news: `submitProvinceNewsVote` (`App.js:14176`) | Same, with id `ca-CA-XX-<slug>` and country `CA-XX` |
| Ministries: `submitDeptVote` (`App.js:18547`) | `department_votes/CA_<Name>` merge `{jurisdiction, department_name, updated, approve/disapprove ±1}` |
| Contracts, provincial bills | Browser-only state; no Firestore write |
| Surveys: `SurveyWidget` (`App.js:1691`) | `surveys/<id>` `{yes or no: +1}`. Used only in US Congress sections; the rule is global |

The same collections serve the US, UK and Australia with the same payload shapes. 1.3 keeps their writes working: they are covered by the test, and no code for those countries changes.

## What 1.3 enforces

1. **Counters move one step per write.**
   - Allowed changes: +1 (vote), −1 (retract), or −1 and +1 on two counters (switch; the total is unchanged).
   - Values are integers and never go below 0.
   - Refused: setting, overwriting, multi-step increments, removing or renaming fields, foreign fields such as `remove`, and non-integer values.
2. **A new counter document starts at exactly one vote.**
3. **Ids and metadata have fixed shapes.**
   - Vote ids must look like the app builds them (`^[a-z][a-z0-9-]{0,30}(:[a-z0-9_]{0,160})?$`); seeded `ca-bill:cabill…` ids stay closed.
   - News ids are `[A-Za-z0-9_-]{1,240}`, and `newsId` equals the document id.
   - Department ids are `^(CA|US|UK|AU)_…`, with `jurisdiction` matching the id prefix.
   - Updates cannot change `newsId`, `country`, `jurisdiction` or `department_name`.
4. **Records are honest.**
   - Vote type is `support`, `oppose` or `concerned`.
   - Country is from a known set; region is at most 80 characters.
   - All five fields are required.
   - Timestamps must be the server time (`request.time`), so they cannot be backdated.
5. **Unchanged:**
   - delete is never allowed;
   - vote records are never readable or updatable;
   - counters stay publicly readable.

## Limitations (rules alone cannot do these)

The one-step restriction stops anyone *setting* a total. It does **not** stop manipulation:

- **Ballot stuffing.** A script can repeat a legitimate +1 write thousands of times. Rules have no rate limit and no notion of "the same person".
- **Unattributed retractions.** Without identity, a −1 cannot be tied to an earlier +1 by the same voter. A script can retract or switch other people's votes, down to 0.
- **The browser-side one-vote limit is UX only.** Clearing storage, a private window or another browser votes again.
- **Junk identifiers.** Well-formed but meaningless ids (e.g. `ca-mp:zzz`) can still be created at one vote each. The app lists all of `vote_counts` at start-up, so mass creation would raise every visitor's read cost.
- **Quota exhaustion.** Free tier is 20k writes/day and 50k reads/day; scripted writes can use it up.

So 1.3 makes the totals **bounded and well-formed**, not **trustworthy**. Until the follow-up below, vote totals should be presented as informal, unverified sentiment.

## What would close the remaining gaps

| Option | Duplicate resistance | Infrastructure | Notes |
|---|---|---|---|
| **A. Firebase Anonymous Auth + per-voter ballots, enforced by rules** (recommended next step) | One ballot per anonymous identity per target. Every −1 must match the same identity's previous ballot, checked with `getAfter`/`existsAfter` in a batched write | None beyond enabling the Anonymous provider (Spark/free) and a `ballots` collection | New identities are cheap (new browser = new uid), but Firebase rate-limits anonymous sign-ups per IP. Legacy browser-only votes stay counted but cannot be retracted. About 1 extra read per vote for the rule lookup |
| **A + App Check (reCAPTCHA)** | Also blocks most non-browser scripts | Console configuration; enforcement must follow a monitored rollout, because it also blocks unattested *reads* | Check current reCAPTCHA free-tier limits before relying on it |
| **B. Trusted server function** (Cloud Function or Vercel function with the Admin SDK) | Can add IP/device rate limits and cross-identity checks that rules cannot | A deployed function, a secret, and usually a rate-limit store. Cloud Functions need the Blaze (billing) plan | Not necessary for the requirements above. Only worth it if A plus App Check proves insufficient |
| C. Read only the counters on screen, or keep an allowlist of vote targets | Not a duplicate fix; removes the start-up read amplification from junk ids | App change, or a server-maintained `vote_targets` collection | Separate performance item |

**Rules alone are therefore enough** to stop arbitrary setting or overwriting (1.3). They are also enough to enforce one vote per anonymous identity (option A) without any server. A server function is needed only for rate limiting or for identity beyond what Firebase Auth provides.

## Tests

`npm run test:rules:voting` (Firebase emulator, Java 21+, project `demo-civic-rules`; nothing touches production). Each case runs on freshly seeded data:
- **Integrity:** the frozen baseline is the deployed ruleset (SHA-256 `26ee56dc…c685`), the proposal changes only the voting section and the version line, and `firestore.rules` is still 1.2.
- **Compatibility (allowed under 1.2 and 1.3):**
  - first vote, switch and retract on MPs;
  - Prime Minister (stored zeros), senator, official bill;
  - US/UK/AU shared ids;
  - vote records, including region "unknown";
  - federal and provincial news counters and records, and the app's country query;
  - ministry first vote, switch and retract;
  - surveys;
  - all voting reads.
- **Security (allowed by 1.2, refused by 1.3):**
  - outright set, merge overwrite, `increment(5)`;
  - two +1, three counters, below zero;
  - foreign `remove` field, field removal by replace, string value;
  - oversized or double create, malformed or oversized id;
  - bad vote type, client timestamp, unknown country, missing region;
  - news country move, `newsId` mismatch, client `updated`;
  - department jurisdiction mismatch;
  - survey set, decrement and foreign field.
- **Unchanged refusals:** seeded-bill ids, deletes, reads of vote records, updates of vote records.
- **Result shape:** a switch stores exactly support 0, concerned 0, oppose 1.
- **Mutation checks (manual, via `CV_RULES_PROPOSED_PATH`):** an unrestricted `vote_counts` update fails 8 checks; dropping the server-time checks fails 2.

Result on 2026-12-06: 124 passed, 0 failed.

## Deploying (after approval only)

1. Recommended first: the client fix for bill voting (separate PR, see above). Without it the bill buttons keep over-counting; 1.3 only refuses the stray `remove` writes.
2. Copy `firestore.rules.voting-proposed` over `firestore.rules` and set the banner to "1.3 (deployed …)".
3. Run `npm run test:rules:voting` and update the pinned-baseline tests the same way as for 1.2.
4. Confirm the active ruleset is still 1.2 (`26ee56dc…c685`), then run `firebase deploy --only firestore:rules`.
5. Verify the active ruleset hash matches 1.3. In the live app, cast, switch and retract one MP vote and one ministry vote, then return them to their prior state.
6. **Rollback:** redeploy `firestore.rules.baseline-1.2-deployed`. This takes effect immediately and no data changes are needed.
