# Canadian news reactions (Like, Concerned, Dislike)

Visitor reactions on the official items of Canada → News & Announcements: Canada.ca and Prime Minister's news releases
and statements, and Canada Gazette Part I and II issues. Royal Assent cards have no reactions: bills have their own
voting on the bill page.

**Status (2026-12-13):** built and tested on branch `feat/ca-news-reactions`. **Off** everywhere. Nothing is enabled,
deployed or written.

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
  own sign-in state, so it never touches the Community sign-in, and a Community account is never used for reactions.
  Reading the page signs no one in.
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
  be changed from that browser.

## Ready for later aggregate analysis (not built)

- Item ids are the official items' stable ids (`${source}-` + 16 hex of the SHA-256 of the official URL). Totals and
  any future snapshot can be joined to the announcement, its publisher, type and date.
- The counter's `updated`, and the ballot's `created` and `updated` times, are server times.
- Aggregate trend snapshots can be added later without changing ids. For example, a scheduled Admin SDK job would copy
  the totals into a separate snapshot collection, keyed by date and item id.
- Official items leave the page after 30 days (news) or 90 days (Gazette). Long-term analysis will need an archive of
  item metadata, which the official-news updater does not keep in Firestore today.
- Ballots hold no demographics, location or inferred preferences, and must not be joined with usage events or any
  other data about a person. Any analysis beyond the displayed totals needs the privacy review below first.

## Privacy documentation (prepared 2026-12-13; pending owner / legal review)

All of these describe the feature as **prepared, not active**. They must be approved before the flag is set.

| Document | Change |
|---|---|
| CV-POL-001 Privacy Policy, v0.3 | New §4.7 Reactions to Official News. Updates to §5, §6, §8, §12, §13, §14 and §17 (see below) |
| CV-REG-002 Privacy Data Map, v0.3 | Rows: anonymous reaction identifier, news reaction ballot, news reaction totals, local reaction memory. Political-profiling note. Required by the map's Governing Rule before the feature is enabled |
| In-app Privacy page (`src/components/LegalPages.jsx`) | "Reactions to official news" section, and a qualified accounts sentence. **Both appear only in builds where `REACT_APP_CA_NEWS_REACTIONS` is on**, so the live page stays accurate while the feature is off |
| On-page "How reactions are recorded" | Adds: pseudonymous, not proof of a unique person, how to remove, and the lost-identifier limitation |
| CV-CHK-002 Pre-Launch Checklist, v0.3 | PRV-11 to PRV-14 (approval before the flag, ballot schema, retention and requests, no profiling, inference or AI training without review), FBS-03 note, FBS-07 (rules deployment and tests) |
| CV-CHK-003 App Store Privacy Labels, v0.3 | PC-04 note (anonymous UID), new USC-04 (reactions), SEN-02 note, Firebase Authentication SDK note, AUTH-R-06 and AUTH-R-07 |
| CV-SOP-004 Security and Firebase Access, v0.2 | §6.3 access row, §6.5 anonymous sign-in controls, §7.2 ballot-counter consistency check, §15.3 alerts |

What CV-POL-001 §4.7 and the in-app page now say:
- **Identifier:** the anonymous Firebase UID is a **pseudonymous identifier, not proof of a unique individual**. One
  person can have several; totals are not one per person, not a poll and not representative.
- **What is recorded:**
  - **Recorded:** the item, the reaction, server times and the identifier.
  - **Not recorded:** name, email, province or location, IP address, demographics, inferences.
  - **Not combined** with other data.
- **Present purposes only:**
  1. public totals;
  2. one reaction per identifier per item, with change and removal;
  3. integrity and operation.

  Aggregate statistical analysis of totals is possible later, only after a privacy review and any consent it requires.
- **Needs a separate review and any necessary consent, before implementation:**
  - individual profiling;
  - sensitive-interest or political inference;
  - AI or machine-learning training or evaluation;
  - combining data;
  - sharing ballot-level data.
- **Retention:**
  - **Ballots:** kept until removed, deleted on request or retired; the maximum period is **TBD**.
  - **Totals:** kept as aggregates.
  - **Anonymous accounts:** persist until deleted, with automatic clean-up not configured; this is **TBD**.
  - **Browser copy:** kept until the visitor clears it.
- **Deletion and lost identifiers:**
  - Visitors remove their own reaction by selecting it again, from the same browser.
  - Requests can be acted on only with the identifier from that browser. How the App shows it is **TBD**.
  - If the identifier is lost, earlier reactions stay in the totals and can no longer be changed or removed. Civic
    Voice cannot find them, because it holds no name, email or device data.

## Activation (each step needs approval)

1. Privacy documentation above approved (owner / legal review), including its TBD decisions.
2. Merge this branch. The feature stays off.
3. Deploy the rules: promote `firestore.rules.reactions-proposed` into `firestore.rules`, re-run
   `npm run test:rules:reactions`, then deploy.
4. Enable the Anonymous provider in Firebase Authentication for `civic-voice-5ea94`.
5. Set `REACT_APP_CA_NEWS_REACTIONS=true`, on a Vercel Preview first, then Production, and rebuild.
6. Check one reaction end to end on the preview (cast, switch, retract, totals), then remove the test reaction.

**Rollback:** unset `REACT_APP_CA_NEWS_REACTIONS` and rebuild, which hides the reactions without deleting anything.
Disabling the Anonymous provider stops new identities.
