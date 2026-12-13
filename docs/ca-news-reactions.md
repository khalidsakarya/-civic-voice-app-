# Canadian news reactions (Like, Concerned, Dislike)

Visitor reactions on the official items of Canada → News & Announcements: Canada.ca and Prime Minister's news releases
and statements, and Canada Gazette Part I and II issues. Royal Assent cards have no reactions: bills have their own
voting on the bill page.

**Status (2026-12-13):** feature merged (PR 85), **off** everywhere. Activation preparation (anonymous-only rules promoted
in the repo as 1.2.1 but not deployed, retention clean-up, identifier display, privacy corrections) on
`feat/ca-news-reactions-activation-prep`. Nothing is enabled, deployed or written.

## How it works

- **Buttons:** each official news card has three toggle buttons, 👍 Like, ⚠️ Concerned and 👎 Dislike, with the
  visitor totals.
  - Selecting a reaction casts it; selecting another switches; selecting the same one again retracts it.
  - The buttons use `aria-pressed`, accessible names with the count (for example "Concerned, 2 reactions, your
    reaction (select again to remove)"), keyboard focus rings and a visible label next to each symbol.
- **Notice:** one notice per page says the reactions are not a poll and do not represent Canadians. A "How reactions
  are recorded" section gives the privacy explanation below.
- **No email:** reacting needs no registration. On the first reaction only, the browser signs in to Firebase
  Authentication **anonymously**, through a separate Firebase app instance (`cv-news-reactions`). That instance has its
  own sign-in state, so it never touches the Community sign-in, and the rules accept only anonymous identities, so a
  Community account can never react. Reading the page, or viewing the identifier, signs no one in.
- **Data:** see `docs/firestore-rules-proposal/news-reactions/README.md`. Official content
  (`news_alerts/ca-official-news`) stays read-only for clients, and reactions live in their own collection,
  `ca_news_reactions`.
- **One transaction per reaction:** read the caller's ballot, write the ballot and the counter together. The security
  rules accept the counter change only when it matches the ballot change.
- **Reads:** totals for the cards on screen, one query per 30 ids, cached in the browser for 10 minutes. The browser
  also remembers its own reactions locally, to highlight the buttons.

## Historical records (unchanged)

The legacy `news_votes` (4 records) and `news_vote_counts` (1 record, all zeros) are not read, written, migrated or
deleted. Their labels (Support, Concerned, Oppose), their missing identity and their item ids (`news-alert-ca-…`, not
official items) make them incompatible with the new reactions. Legacy voting on the US, UK, Australian and provincial
pages is unchanged.

## Limitations (say so wherever totals are shown or analysed)

- **Not one vote per person.** An anonymous identity belongs to one browser profile. A private window, cleared
  storage, another browser or another device is a new identity that can react again. Firebase limits anonymous
  sign-ups per IP address, but that is not identity verification.
- **Not representative.** Visitors choose to react. The totals describe people who used the page, not Canadians,
  and must never be presented as polling.
- **Scripts:** the rules stop anyone changing totals except through valid one-step ballot changes, but they cannot
  rate-limit. App Check would be the next step if abuse appears.
- **Lost identities:** if a browser loses its anonymous identity, its earlier ballot still counts and can no longer
  be changed from that browser; the ballot itself is deleted on the retention schedule below.
- **Closed items:** after the retention clean-up closes an item, its totals are final and the buttons are disabled
  ("Reactions closed").

## Retention and deletion (PROPOSED, pending owner / legal approval)

| What | Proposed deadline | How |
|---|---|---|
| Ballot (`…/ballots/{uid}`) | Until the visitor removes it, a verified deletion request, or the item **closes**: after it has left the news page (30 days for news, 90 for the Gazette, while the official-news refresh runs), and in any case **no later than 180 days after publication** | `engine/ca-news-reactions-retention.cjs` |
| Totals (`ca_news_reactions/{itemId}`) | Kept (aggregate, no identifier). Closing freezes them and adds `closed_at` and `by_day` (see below) | same |
| Anonymous Firebase account | Deleted **no later than 270 days (about 9 months) after its last activity**. By then every ballot it made has been deleted | same (Admin SDK; Identity Platform automatic clean-up is not used) |
| Browser copy (`cv_ca_news_reactions_v1`, counts cache) | Until the visitor clears site data | — |

The deadlines live in one place for the app text (`REACTIONS_RETENTION` in `src/utils/caNewsReactions.js`); the
script uses the same deadlines, and a test fails if they differ.

### Meeting the deadlines with a manual monthly run

**Limitation.** The Spark plan has no Cloud Functions, so nothing runs by itself. The clean-up is a person running the
script, reviewing the plan and applying it with the approved hash (a plan is valid for 72 hours). If the script only
acted once something was 180 days old, a monthly run could delete it up to about 34 days late (31 days between runs
plus up to 3 days to approve), and a missed or late run would push it further.

**Smallest practical fix (built):** the script acts earlier than each deadline by that margin, so an on-time run
always meets it:

| | Deadline (promised) | Script acts at | Margin |
|---|---|---|---|
| Ballots (by item age) | 180 days | **146 days** | 31-day run interval + 3-day plan validity |
| Anonymous accounts (inactivity) | 270 days | **236 days** | same |

The plan also reports when a deadline has already been missed: items past 180 days, accounts past 270 days, and a last
clean-up (the newest `closed_at`) more than 31 days ago. It still closes those items and accounts at once; the warnings
are the record that the deadline was not met.

**What this needs operationally (decision):** someone named to run it at least every 31 days, with a reminder. If a
manual cadence is not reliable enough, the next smallest step is a scheduled GitHub Action (like the other updaters)
that runs the **read-only** plan monthly and fails visibly when anything is overdue; applying would still need the
approved hash. That schedule needs its own approval and is not set up.

### Totals that disagree with ballots stop the clean-up for that item

Before anything destructive, the plan counts each item's ballots per reaction (three count queries) and compares them
with the stored totals. An item whose totals differ is listed under `inconsistent` with both sets of numbers and is
**not closed and not deleted**. Apply re-checks inside the closing transaction: if the totals and ballots disagree at
that moment (for example after an Admin edit between plan and apply), the item is again skipped and reported. Nothing
"fixes" totals automatically.

To investigate an inconsistent item: compare its totals, ballots and `updated` time; look for Admin SDK or console
edits around that time (Firestore has no client path that can cause it, as the rules tests show); write down the cause.
A correction (adjusting totals to the ballots, or the reverse) is a separate change that needs approval. The item stays
open, with its ballots, until then, so a lasting inconsistency can make that item miss the ballot deadline; the plan's
overdue warning will show it.

Deletion requests apply the same rule: if an open item's total cannot include the requester's ballot, that ballot is
not deleted, and the request and the account are kept for follow-up.

### What `by_day` is (and is not)

`by_day` (with `by_day_basis: "final_ballots_by_last_change_date"`) is a **breakdown of the final surviving ballots by
the UTC date each ballot was last changed**, recorded when the item closes. It is **not a daily history and not a
reliable trajectory**:
- reactions that were switched or removed before closing are not in it;
- a ballot cast in May and switched in June counts only in June, under its final reaction;
- the sum over all dates equals the final totals, nothing more.

Real trends need **periodic aggregate snapshots** taken while an item is open (for example, a daily copy of the totals
into a separate collection keyed by date and item id). That is a later version and needs the privacy review below.

### Deletion and access requests: the identifier is not authorization

Anyone who has seen an identifier (a screenshot, a shared screen, a support message) could quote it, so **holding an
identifier is not accepted as authorization**. `--forget` refuses to plan anything unless a **verified request record**
exists.

**Proposed verification (not built, not deployed; needs approval):** prove control of the anonymous session itself,
with no new personal data.
1. On the news page, "Delete my reactions" (in "How reactions are recorded") asks for confirmation, then the browser,
   signed in as its existing anonymous identity, creates `ca_news_reaction_requests/{uid}` =
   `{ type: 'delete', created: <server time> }`. Only that session can create it: Firebase signs its ID token, and the
   rules check it.
2. Proposed rules (not in `firestore.rules`):
   ```
   match /ca_news_reaction_requests/{uid} {
     allow create: if request.auth != null && request.auth.uid == uid
       && request.auth.token.firebase.sign_in_provider == 'anonymous'
       && request.resource.data.keys().hasOnly(['type', 'created']) && request.resource.data.keys().hasAll(['type', 'created'])
       && request.resource.data.type == 'delete' && request.resource.data.created == request.time;
     allow get, delete: if request.auth != null && request.auth.uid == uid;   // see it is pending; cancel it
     allow list, update: if false;
   }
   ```
3. At the next clean-up, the operator runs `--forget=<uid>` for each pending record (records older than 30 days are
   refused). Applying deletes the ballots (subtracting them from open items' totals), the anonymous account and the
   request record. No email or other contact detail is needed for a deletion.
4. Before that, the browser can already remove every reaction it remembers by selecting each button again; the request
   covers ballots it no longer remembers.

**Access (copy) requests** have no verified path yet: a copy has to be delivered somewhere, which needs the privacy
contact (not yet decided). One option for review: the same record with `type: 'access'` plus a random one-time code
shown in the browser, which the visitor quotes through the contact channel. Not built.

**Lost identities.** If the browser loses its identifier, no request from it can be verified, its reactions stay in
the totals, and the ballots are deleted on the normal schedule.

## Ready for later aggregate analysis (not built)

- Item ids are the official items' stable ids (`${source}-` + 16 hex of the SHA-256 of the official URL), so totals
  join to the announcement, its publisher, type and date. Reaction types are fixed (`like`, `concerned`, `dislike`).
- Times are server times: the counter's `updated`, the ballot's `created` and `updated`, and `closed_at`. Once ballots
  are deleted, `by_day` keeps only the final ballots by their last-change date; it is **not a trend series** (see
  "What `by_day` is"). Trend analysis needs periodic aggregate snapshots, a later version.
- Individual ballots stay separate from aggregates: they are owner-read-only, never listable, never exported, and
  deleted at closing. Analysis works on totals and `by_day` only.
- Periodic aggregate snapshots (for example an Admin SDK job copying the totals of open items into a separate
  collection keyed by date and item id) can be added later without changing ids, after the privacy review below.
- Long-term analysis needs an archive of item metadata, which the official-news updater does not keep in Firestore.
- **Not built and not permitted without a separate privacy review and any necessary consent, completed first:**
  demographic collection, individual profiling, political-interest or other sensitive inference, personalised
  predictions, and AI or machine-learning training or evaluation on ballots or anything derived from them.

## Privacy documentation (pending owner / legal review)

All of these describe the feature as **prepared, not active**. They must be approved before the flag is set.

| Document | Change |
|---|---|
| CV-POL-001 Privacy Policy, v0.5 | §4.7 Reactions to Official News: what Civic Voice stores versus what Firebase processes; proposed retention; seeing the identifier; a click is not consent. §6 (basis TBD; usage-events purpose row), §12 (proposed periods, mechanism), §14 (identifier-based requests). Corrections to live features: §4.3 (home region is sent with usage events), §9 (usage-event fields) |
| CV-REG-002 Privacy Data Map, v0.5 | Reaction rows: proposed retention, Firebase-processed data, `closed_at`/`by_day`, identifier display, legal basis TBD |
| In-app Privacy page (`src/components/LegalPages.jsx`) | **Live sections corrected** (not gated by the flag): "Location information", new "Usage statistics", "Notifications", "Accounts and email". The "Reactions to official news" section appears only when the flag is on |
| On-page "How reactions are recorded" | Stores vs Firebase-processed, retention, lost identifiers; the identifier panel |
| CV-CHK-002 Pre-Launch Checklist, v0.5 | PRV-13 reworded (retention, clean-up owner, request verification, privacy contact); new PRV-15 (Privacy page accuracy) |
| CV-CHK-003, CV-SOP-004 | Unchanged since v0.3 / v0.2 |

## Decisions for the owner / legal review (not approved; nothing here assumes approval)

1. **Retention periods:** 180 days maximum for ballots (closing at the clean-up after an item leaves the page) and
   270 days of inactivity for anonymous accounts, or other values.
2. **Who runs the clean-up at least every 31 days** (the script acts at 146 / 236 days so that an on-time run meets
   the 180 / 270-day deadlines), and whether to add the read-only scheduled check (needs its own approval).
3. **Legal basis** for reactions (CV-POL-001 §6). The documents no longer propose "consent by clicking"; they state
   that a click is not treated as consent beyond the stated purposes.
4. **Request verification:** an identifier alone is **not** accepted (the script refuses). Approve, change or reject the
   proposed in-browser verified request (rules, button, `ca_news_reaction_requests`), and decide how access (copy)
   requests are verified.
5. **Privacy contact** (CV-POL-001 §14, §19): it must exist before activation; requests have nowhere to go today.
6. **Google's role and retention** for the technical data Firebase processes (IP addresses, request logs).
7. **Retention of usage events and notification tokens** (CV-ISS-022): still TBD; the Privacy page now says so.
8. Approval of the corrected live Privacy page text (usage statistics, notifications, location).

## Activation checklist (each step needs approval)

1. Decisions above made; CV-POL-001 and CV-REG-002 approved; the privacy contact published; the verified deletion
   request built, tested and approved (rules, button), or another approved verification method in place.
2. Merge this branch. The feature stays off; `firestore.rules` in the repo becomes 1.2.1 but is **not deployed**.
3. Before deploying, confirm the live ruleset is still 1.2 (SHA-256 `26ee56dc…c685`): otherwise stop and re-base.
4. Re-run `npm run test:rules:reactions` and `npm run test:reactions:retention`, then deploy the rules
   (`firebase deploy --only firestore:rules` for `civic-voice-5ea94`). Confirm the live ruleset equals `firestore.rules`.
5. Enable the **Anonymous** provider in Firebase Authentication (keep the default per-IP sign-up limit).
6. Set `REACT_APP_CA_NEWS_REACTIONS=true` on a **Vercel Preview** only, and rebuild.
7. On the preview: one test reaction (cast, switch, retract), totals update, "Show this browser's reaction identifier"
   works, the Privacy page shows the reactions section. Remove the test reaction; delete the test anonymous account
   through a verified request and a `--forget` plan.
8. Then Production; record the date. Run the clean-up plan monthly (read-only first, apply with the approved hash).

## Rollback

- **Hide the feature:** unset `REACT_APP_CA_NEWS_REACTIONS` and rebuild. Nothing is deleted; totals stay readable to
  anyone who queries them.
- **Stop new identities:** disable the Anonymous provider. Browsers that already have an anonymous identity may keep
  using it; to stop every reaction write, roll back the rules (next point).
- **Rules:** deploy `docs/firestore-rules-proposal/news-reactions/firestore.rules.baseline-1.2-deployed` (the exact
  1.2). Under 1.2 every reaction read and write is refused; data stays in place. Revert `firestore.rules` in the repo
  to match.
- **Data:** never delete `ca_news_reactions` as a rollback step. Removing the data is a separate, approved retention
  or retirement action (the clean-up script closes items and deletes ballots; totals are kept).
