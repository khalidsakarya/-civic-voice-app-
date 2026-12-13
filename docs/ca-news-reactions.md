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

## Privacy explanation shown on the page

> When you react, Firebase Authentication (Google) creates a random anonymous identifier for this browser. Civic Voice
> stores your reaction with that identifier and the time; not your name, email, location or demographics. Reactions
> are shown as totals and may later contribute to aggregate statistical analysis, subject to applicable privacy review
> and consent.

## Privacy-policy changes needed before activation

Current texts contradict this feature, so they must be updated, and reviewed by the owner and legal review, before it
is switched on.

**CV-POL-001 Privacy Policy** (`compliance/policies/CV-POL-001 Privacy Policy.md`):
- **Section 4.2** says vote records contain no device identifier and are used only for in-app counts. Add a section
  for news reactions:
  - a pseudonymous Firebase anonymous identifier, the reaction and the server times;
  - the purpose: public totals, and possible future aggregate statistical analysis subject to review and consent;
  - one ballot per identifier;
  - retraction by selecting again.
- **Section 5** says political opinions are not linked to identity. State that reactions are linked only to a pseudonymous identifier, never to a named person.
- **Section 6:** add the processing purpose and the legal basis.
- **Sections 8 and 17, service providers and international processing:** add Firebase Authentication (Google LLC, United States). It
  processes the anonymous account and, for abuse protection, IP addresses at sign-up.
- **Section 12, retention:**
  - ballots are kept until retracted, or deleted on request;
  - anonymous accounts persist unless Firebase's automatic clean-up of anonymous accounts (an Identity Platform feature) is enabled;
  - totals are kept as aggregates.
- **Sections 13 and 17, safeguards:** replace "anonymous votes contain no user identifier" and "anonymous vote records are write-accessible" for this feature.
- **Section 14, access, correction and deletion:** explain that Civic Voice cannot link an anonymous identifier to a
  person. A visitor can retract from the same browser, and other requests need the identifier from that browser.
  Decide whether to show it on the page.

**In-app Privacy Policy** (`src/components/LegalPages.jsx`): the section "Analytics, accounts, and notifications"
states that user accounts and analytics are not enabled. Anonymous Firebase accounts would contradict it. That
section is already out of date: first-party usage events are recorded, and Community sign-in exists on preview
branches. Add a "Reactions to news" item matching the text above.

**Records and checklists:**
- CV-CHK-003 App Store Privacy Labels: an identifier, and "other user content" for reactions.
- CV-CHK-002 Pre-Launch: privacy review sign-off.
- CV-SOP-004 Security and Firebase Access: the new Auth provider.

## Activation (each step needs approval)

1. Privacy texts above updated and reviewed.
2. Merge this branch. The feature stays off.
3. Deploy the rules: promote `firestore.rules.reactions-proposed` into `firestore.rules`, re-run
   `npm run test:rules:reactions`, then deploy.
4. Enable the Anonymous provider in Firebase Authentication for `civic-voice-5ea94`.
5. Set `REACT_APP_CA_NEWS_REACTIONS=true`, on a Vercel Preview first, then Production, and rebuild.
6. Check one reaction end to end on the preview (cast, switch, retract, totals), then remove the test reaction.

**Rollback:** unset `REACT_APP_CA_NEWS_REACTIONS` and rebuild, which hides the reactions without deleting anything.
Disabling the Anonymous provider stops new identities.
