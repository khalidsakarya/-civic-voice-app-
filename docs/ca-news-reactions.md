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

| What | Proposed period | How |
|---|---|---|
| Ballot (`…/ballots/{uid}`) | Until the visitor removes it, a deletion request, or the item **closes**: at the first monthly clean-up after the item has left the news page (30 days for news, 90 for the Gazette, while the official-news refresh runs), and no later than **180 days after publication** (the cap matters while the refresh is off) | `engine/ca-news-reactions-retention.cjs` |
| Totals (`ca_news_reactions/{itemId}`) | Kept (aggregate, no identifier). Closing adds `closed_at` and `by_day` (daily totals by the ballots' server dates: dates and counts only) and freezes them | same |
| Anonymous Firebase account | Deleted after **270 days (about 9 months) without activity**. An account last active at T reacted only to items published before T, which close by T + 180 days + one cycle, so its ballots are already gone | same (Admin SDK; Identity Platform automatic clean-up is not used) |
| Browser copy (`cv_ca_news_reactions_v1`, counts cache) | Until the visitor clears site data | — |

The periods live in one place for the app text (`REACTIONS_RETENTION` in `src/utils/caNewsReactions.js`) and are
mirrored by the script; a test fails if they differ.

**The clean-up script** (Admin SDK, run by hand; the Spark plan has no Cloud Functions and no schedule is set up):

```
node engine/ca-news-reactions-retention.cjs                      # read-only plan + SHA-256 (nothing written)
node engine/ca-news-reactions-retention.cjs --apply --plan=<file> --approved-sha256=<hash>
```

- The plan reads the news document, every counter (and a ballot count per counter) and the Auth account list. It
  refuses to plan anything if the news document is missing or has fewer than 50 items.
- Applying closes each item in one transaction (reads its ballots, records `by_day`, sets `closed_at`; totals are never
  changed and a mismatch with the ballots is reported, not "fixed"), then deletes the ballots in batches. An item whose
  counter changed after the plan is skipped. Accounts are re-checked (still anonymous: no provider, email or phone;
  still inactive) before deletion. Community accounts are never deleted.
- Ballots are not backed up: deleting them is the purpose. Plans contain identifiers; they are written to the system
  temp folder and must be deleted after use.

**Deletion and access requests.** On the news page, "How reactions are recorded" → "Show this browser's reaction
identifier" displays the identifier (it never signs in, so viewing it creates nothing). The visitor sends it to the
privacy contact. Then:

```
node engine/ca-news-reactions-retention.cjs --forget=<identifier>  # read-only plan: its ballots on open items, its account
node engine/ca-news-reactions-retention.cjs --apply --plan=<file> --approved-sha256=<hash>
```

Each ballot is deleted and subtracted from that item's totals in one transaction, then the anonymous account is
deleted. Closed items' totals and daily totals hold no identifier and stay. For an access request, the `--forget` plan
lists the identifier's ballots (item, reaction) without changing anything.

**Lost identities.** If the browser loses its identifier, its reactions stay in the totals and cannot be changed or
found from the app; the ballots are still deleted on the schedule above.

## Ready for later aggregate analysis (not built)

- Item ids are the official items' stable ids (`${source}-` + 16 hex of the SHA-256 of the official URL), so totals
  join to the announcement, its publisher, type and date. Reaction types are fixed (`like`, `concerned`, `dislike`).
- Times are server times: the counter's `updated`, the ballot's `created` and `updated`, and `closed_at`. When an item
  closes, `by_day` keeps the time dimension in aggregate form (daily totals), so trends survive the ballots' deletion.
- Individual ballots stay separate from aggregates: they are owner-read-only, never listable, never exported, and
  deleted at closing. Analysis works on totals and `by_day` only.
- Aggregate trend snapshots can be added later without changing ids (for example an Admin SDK job copying totals into
  a separate collection keyed by date and item id), after the privacy review below.
- Long-term analysis needs an archive of item metadata, which the official-news updater does not keep in Firestore.
- **Not built and not permitted without a separate privacy review and any necessary consent, completed first:**
  demographic collection, individual profiling, political-interest or other sensitive inference, personalised
  predictions, and AI or machine-learning training or evaluation on ballots or anything derived from them.

## Privacy documentation (pending owner / legal review)

All of these describe the feature as **prepared, not active**. They must be approved before the flag is set.

| Document | Change |
|---|---|
| CV-POL-001 Privacy Policy, v0.4 | §4.7 Reactions to Official News: what Civic Voice stores versus what Firebase processes; proposed retention; seeing the identifier; a click is not consent. §6 (basis TBD; usage-events purpose row), §12 (proposed periods, mechanism), §14 (identifier-based requests). Corrections to live features: §4.3 (home region is sent with usage events), §9 (usage-event fields) |
| CV-REG-002 Privacy Data Map, v0.4 | Reaction rows: proposed retention, Firebase-processed data, `closed_at`/`by_day`, identifier display, legal basis TBD |
| In-app Privacy page (`src/components/LegalPages.jsx`) | **Live sections corrected** (not gated by the flag): "Location information", new "Usage statistics", "Notifications", "Accounts and email". The "Reactions to official news" section appears only when the flag is on |
| On-page "How reactions are recorded" | Stores vs Firebase-processed, retention, lost identifiers; the identifier panel |
| CV-CHK-002 Pre-Launch Checklist, v0.4 | PRV-13 reworded (retention, clean-up owner, request verification, privacy contact); new PRV-15 (Privacy page accuracy) |
| CV-CHK-003, CV-SOP-004 | Unchanged since v0.3 / v0.2 |

## Decisions for the owner / legal review (not approved; nothing here assumes approval)

1. **Retention periods:** 180 days maximum for ballots (closing at the clean-up after an item leaves the page) and
   270 days of inactivity for anonymous accounts, or other values.
2. **Who runs the monthly clean-up**, and whether to automate it later (a scheduled GitHub Action, like the other
   updaters, would need its own approval).
3. **Legal basis** for reactions (CV-POL-001 §6). The documents no longer propose "consent by clicking"; they state
   that a click is not treated as consent beyond the stated purposes.
4. **Request verification:** holding the identifier is the only proof available. Is that acceptable?
5. **Privacy contact** (CV-POL-001 §14, §19): it must exist before activation; requests have nowhere to go today.
6. **Google's role and retention** for the technical data Firebase processes (IP addresses, request logs).
7. **Retention of usage events and notification tokens** (CV-ISS-022): still TBD; the Privacy page now says so.
8. Approval of the corrected live Privacy page text (usage statistics, notifications, location).

## Activation checklist (each step needs approval)

1. Decisions above made; CV-POL-001 v0.4 and CV-REG-002 v0.4 approved; the privacy contact published.
2. Merge this branch. The feature stays off; `firestore.rules` in the repo becomes 1.2.1 but is **not deployed**.
3. Before deploying, confirm the live ruleset is still 1.2 (SHA-256 `26ee56dc…c685`): otherwise stop and re-base.
4. Re-run `npm run test:rules:reactions` and `npm run test:reactions:retention`, then deploy the rules
   (`firebase deploy --only firestore:rules` for `civic-voice-5ea94`). Confirm the live ruleset equals `firestore.rules`.
5. Enable the **Anonymous** provider in Firebase Authentication (keep the default per-IP sign-up limit).
6. Set `REACT_APP_CA_NEWS_REACTIONS=true` on a **Vercel Preview** only, and rebuild.
7. On the preview: one test reaction (cast, switch, retract), totals update, "Show this browser's reaction identifier"
   works, the Privacy page shows the reactions section. Remove the test reaction; delete the test anonymous account with
   a `--forget` plan.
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
