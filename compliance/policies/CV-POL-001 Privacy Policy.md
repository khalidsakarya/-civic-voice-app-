# CV-POL-001 — Privacy Policy

| Field | Value |
|---|---|
| **Document ID** | CV-POL-001 |
| **Version** | 0.5 |
| **Status** | Draft |
| **Owner** | Founder / Privacy Lead |
| **Effective Date** | TBD — pending legal review |
| **Scope** | Civic Voice Canada only |

---

> ⚠️ **DRAFT — NOT YET IN EFFECT**
>
> This Privacy Policy is a working draft prepared for internal review. It has **not** been
> reviewed by legal counsel and is **not** yet published to users. It must not be linked from
> the app, the App Store listing, or any public-facing page until:
>
> 1. Legal review is complete,
> 2. All TBD items are resolved,
> 3. The Effective Date is set, and
> 4. The document status is changed to **Active**.
>
> A separate policy will be prepared when US, UK, or Australian features are launched.

---

## Privacy Policy — Civic Voice Canada

**Effective Date:** TBD

---

### 1. Introduction

This Privacy Policy explains how **[OPERATOR LEGAL NAME — TBD]** ("we", "us", "our") collects,
uses, stores, and protects personal information in connection with the **Civic Voice Canada**
mobile and web application ("Civic Voice", "the App").

We are committed to protecting your privacy and handling your personal information responsibly,
in accordance with Canada's *Personal Information Protection and Electronic Documents Act*
(PIPEDA) and applicable provincial privacy legislation.

Please read this policy carefully. By using Civic Voice, you acknowledge that you have read
and understood this Privacy Policy.

---

### 2. Who We Are

**Operator:** [OPERATOR LEGAL NAME — TBD]
**Mailing address:** [MAILING ADDRESS — TBD]
**Privacy contact email:** [PRIVACY EMAIL ADDRESS — TBD]

If you have questions about this Privacy Policy or want to exercise your privacy rights,
please contact us using the details above.

---

### 3. What Civic Voice Canada Does

Civic Voice Canada is a civic transparency application. It collects, organises, and
displays publicly available information about the Canadian federal government — including
Members of Parliament, Senators, legislation, government contracts, departmental spending,
and related public-interest data — to help Canadians better understand how their government
works.

**You can browse all public civic information in the App without creating an account**,
unless optional account features are made available in the future and you choose to use them.

---

### 4. Personal Information We May Collect

The following personal information may be collected or processed when you use Civic Voice Canada:

#### 4.1 Location — Province or Territory (Current Feature)

When you choose to submit a citizen-opinion vote (Support, Concern, or Oppose) on a
government official or piece of legislation, the App asks for your device's location permission.

- If location permission is granted, your device's GPS coordinates may be processed
  temporarily on-device or in-memory **only to determine your province or territory**.
- **Precise GPS coordinates are not stored, logged, or transmitted.** Once your province
  or territory is resolved, the coordinates are discarded and are not retained in any form.
- Only the derived province or territory label (e.g., "Ontario") is saved — to your device
  and, anonymously alongside your vote, to our database.
- You may deny or revoke location permission at any time in your device settings.
  Denying location permission means you will not be able to submit citizen-opinion votes,
  but all other features of the App remain available.

#### 4.2 Anonymous Citizen-Opinion Votes (Current Feature)

When you submit a vote, a record containing **`{ item voted on, vote type, province/territory (where set), country, timestamp }`**
is saved to our database. This record:

- Does **not** contain your name, email address, device identifier, IP address, or any
  information that directly identifies you as an individual.
- Is used only to calculate and display aggregate opinion counts within the App.

#### 4.3 App Preferences Saved on Your Device (Current Feature)

The App saves certain preferences to your device's local storage — such as your display
mode (light/dark), which government sections you follow, and your home province/territory
selection. This information:

- Is stored on your device. **Correction (v0.4):** your home province/territory, if you set one, is also sent with
  each first-party usage event (Section 9). The other preferences are not transmitted.
- Apart from that home province/territory, is not information we collect or have access to.
- Can be cleared by clearing your browser or app data.

#### 4.4 User Accounts and Email Address (Future — Not Currently Active)

Civic Voice Canada does not currently require or offer user accounts. If optional account
features are introduced in the future, this Privacy Policy will be updated before those
features are made available, and you will be asked to provide separate consent.

#### 4.5 Feedback, Correction Requests, and Contact Forms (Future — Not Currently Active)

If you submit feedback or a data correction request, you may choose to include personal
information such as your name or email address. We will use this information only to
respond to your request. See Section 10 for more detail.

#### 4.6 Push Notification Token (Current Feature, Opt-In; Sending Not Active)

If you grant your browser's notification permission when the App asks (after you set your home region, or when you choose to enable news alerts), the App registers a push-notification token with Firebase Cloud Messaging (Google). The token is kept in your browser. If you enable news alerts, the token, a timestamp and the alert topic you chose are also saved in our database. The token identifies a browser on a device; it does not contain your name or email address. **[DRAFT, TBD pending legal review: how long tokens are kept, how a token can be removed, and consent-record handling. See CV-ISS-022.]** The App does not currently send push notifications automatically. **[TBD: whether notifications are ever sent manually is UNCONFIRMED; Founder to confirm.]** If notifications are sent in the future,
we will rely on your express consent, and you will be able
to opt out at any time. See Section 11 for more detail.

#### 4.7 Reactions to Official News (Prepared — Not Currently Active)

> **Status:** built but switched off (`REACT_APP_CA_NEWS_REACTIONS`). This section must be reviewed and approved before
> the feature is enabled; the in-app Privacy page shows the matching section only when the feature is on.
> **[DRAFT, TBD pending owner / legal review.]**

On Canada → News & Announcements, you may choose to react to an official news release, statement or Canada Gazette
issue with **Like**, **Concerned** or **Dislike**. Reacting is optional and needs no account, name or email address.
Royal Assent entries do not take reactions.

**What is recorded.** The first time you react, Firebase Authentication (Google) creates an **anonymous account** for
your browser, identified by a random string (the "anonymous identifier", a Firebase UID). We then store:

- a **ballot**: the item reacted to (its official item ID), your reaction, and the server times it was first cast and
  last changed, filed under your anonymous identifier; one ballot per identifier per item;
- the item's **public totals** (number of Likes, Concerned and Dislikes, and the time of the last change), which hold
  no identifier.

Your browser also keeps, on your device only, the anonymous identifier and a list of the reactions it made, to
highlight your buttons.

**What is not recorded with a ballot:** your name, email address, province, location, IP address, demographics,
device details, or any inferred interest. Ballots are not combined with usage events or any other information about
you.

**What Civic Voice stores, and what Firebase processes.** Civic Voice stores only the ballots and totals described above
(and, once an item is closed, a count of its final ballots by the date each was last changed, which holds no
identifier). Firebase Authentication
and Cloud Firestore (Google), as our service providers, also process technical information to provide the service and
prevent abuse: for the anonymous account, its identifier and its creation and last-activity times; for each request,
technical data such as the IP address, browser details and request logs, kept under Google's own retention. Civic Voice
does not copy this technical information into its database or link it to ballots. **[TBD — legal review: confirm
Google's role and the retention terms that apply; see Sections 8 and 17.]**

**A pseudonymous identifier, not a person.** The anonymous identifier is a **pseudonymous** identifier: it lets us keep
one reaction per identifier per item and let that identifier change or remove it, but it does not tell us who you are,
and it is **not proof of a unique individual**. One person can have several identifiers (a private window, another
browser or device, or cleared browser data each start a new one), and anyone can react. Reaction totals are therefore
**not one per person, not a poll and not representative of Canadians**, and we do not present them as such.

**Why we collect it (present purposes only):**

1. to show the public totals for each official item;
2. to keep one reaction per identifier per item, and to let you change or remove yours;
3. to protect the feature's integrity (security rules, abuse prevention) and operate it.

Reactions to government announcements may reveal views on public matters, so we treat ballots as potentially
sensitive and keep them to the minimum above. Totals may later contribute to **aggregate statistical analysis** (for
example how totals for announcements change over time) **only after a privacy review and any consent that review
requires**. The following are **not** permitted without a separate privacy review and any necessary consent, completed
**before** implementation:

- profiling individuals or analysing reactions identifier by identifier;
- inferring political opinions, sensitive interests or other characteristics of a person;
- using ballots, or data derived from them, to train or evaluate AI or machine-learning models;
- combining ballots with other data about a visitor, or sharing ballot-level data with anyone.

**Changing or removing a reaction.** Select a different button to change your reaction; select the same button again to
remove it. Removing deletes your ballot and subtracts it from the totals. This works only from the browser that holds
the same anonymous identifier. See Section 12 for retention and Section 14 for requests.

**Retention (proposed; see Section 12).** Each item takes reactions while it is shown on the news page. After it has
left the page, and in any case no later than 180 days after its publication, the item is **closed**: its totals become
final, a count of its final ballots by the date each was last changed is recorded without identifiers (this is not a
day-by-day history of reactions), and its ballots are deleted. Anonymous accounts are deleted no later than about 9
months after their last activity. **[TBD — owner / legal decision on these periods.]**

**Seeing your identifier.** Under "How reactions are recorded" on the news page, "Show this browser's reaction
identifier" displays the identifier this browser holds. Viewing it does not create an identifier or an account. The
identifier alone does not prove that reactions are yours, so it is not enough to have them deleted or copied (Section
14).

**Consent.** Choosing to react is voluntary, and the purposes above are explained beside the buttons. Civic Voice does
not treat a click on a reaction as consent to anything beyond those stated purposes, and it does not rely on a click as
consent for any future use; the legal basis is to be confirmed by legal review (Section 6).

---

### 5. Information We Do Not Intentionally Collect

We do not intentionally collect, and have designed the App to avoid collecting:

- **Precise GPS coordinates** — if location permission is granted, coordinates may be
  processed temporarily on-device or in-memory only to resolve your province or territory,
  and are then discarded. Precise GPS coordinates are not stored, logged, or transmitted.
- **Your name, date of birth, SIN, health information, or financial information.**
- **Political opinions, party affiliations, or voting intentions** — citizen-opinion votes
  are anonymous and are not linked to your identity. Reactions to official news (Section 4.7, not currently active)
  are linked only to a pseudonymous anonymous identifier, never to your name or contact details. Civic Voice does not
  create political profiles of users and does not infer political opinions from reactions.
- **Advertising identifiers or cross-app tracking identifiers** — the App does not use
  advertising SDKs or participate in behavioural advertising.
- **Children's personal information** — see Section 16.

---

### 6. How We Use Personal Information

We use the personal information we collect for the following purposes only:

| Purpose | Information Used | Basis |
|---|---|---|
| Display aggregate citizen-opinion counts in the App | Anonymous vote record (province, vote type, timestamp) | Legitimate interest (anonymous civic data) |
| Gate citizen-opinion vote submission to Canadian residents | Province/territory derived from location permission | Consent (location permission) |
| Respond to feedback or correction requests (future) | Name/email if provided by user | Consent |
| Hold a notification token and the chosen alert topic so notifications can reach opted-in users (no automated sender is deployed; sending is future) | Notification token, alert topic, timestamp | Consent |
| Security, abuse prevention, and infrastructure operation | Server/hosting logs (IP address via platform) | Legitimate interest |
| Show public totals of reactions to official news; keep one reaction per identifier per item and let it be changed or removed (Section 4.7; **not currently active**) | Anonymous identifier (Firebase UID), item ID, reaction, server times | **[TBD — legal review.]** A click on a reaction is **not** to be described or recorded as consent to any purpose beyond these; the notice beside the buttons explains them |
| Understand which parts of the App are used (first-party usage events, Section 9) | Event type, page or item, search text (first 100 characters), country, home province/territory if set, time on page, time stamp | **[TBD — legal review; see CV-ISS-022.]** |
| Aggregate statistical analysis of reaction totals (**future; only after a privacy review and any consent it requires**) | Totals per item and time; no identifiers | **[TBD — requires a separate privacy review before any use]** |

**We do not sell your personal information to any third party.**
**We do not use your personal information to serve you advertising.**
**We do not use your activity in the App to build political profiles or make political recommendations.**

---

### 7. Public Government and Open Data Displayed in the App

Civic Voice Canada displays publicly available government information sourced from official
Canadian open data sources, including:

- Parliament of Canada (parl.ca)
- Elections Canada (elections.ca)
- Government of Canada Open Data Portal (open.canada.ca)
- Public Accounts of Canada

This **public government information is not personal information collected from you** by
Civic Voice. It is sourced independently from official government records and open data
licences. Information about elected officials and public servants displayed in the App is
public-sector information that individuals in public roles have reduced privacy expectations
over, consistent with principles established under Canadian privacy law.

If you are a public official and believe information about you displayed in the App is
inaccurate, please contact us — see Section 10 and Section 14.

---

### 8. Service Providers and Hosting

We use the following service providers (data processors) to operate Civic Voice Canada:

| Provider | Role | Data Processed | Location |
|---|---|---|---|
| **Vercel Inc.** | Web hosting and serverless API functions | Server request logs (including IP address) | United States — see Section 17 |
| **Google LLC — Firebase / Firestore** | Database (anonymous vote counts) | Anonymous vote records; province/territory label | United States — see Section 17 |
| **Google LLC — Firebase Authentication** (only when news reactions are active, Section 4.7) | Creates and keeps the anonymous identifier for a browser that reacts | Anonymous account (random UID, creation and last sign-in times); technical data such as IP address for abuse protection | United States — see Section 17 |

We have, or will enter into, data processing agreements with each service provider that
restrict how they may use data we share with them.

These providers act as **processors** — they handle data on our instructions and are not
permitted to use it for their own purposes.

---

### 9. Analytics and Diagnostics

**As of the Effective Date, no third-party analytics SDK or crash reporting SDK has been deployed in
Civic Voice Canada.** The App does, however, record first-party usage events automatically (see the in-app Privacy Policy, "Usage statistics"): the page or item viewed or voted on, search text (the first 100 characters), the country, the home province/territory if set, time spent on a page, and a time stamp, stored in the database without an account or device identifier. The App does not currently collect crash telemetry. **[DRAFT, TBD pending legal review; see CV-ISS-022.]**

If analytics or crash reporting is introduced in the future, this Privacy Policy will be
updated before deployment. Any analytics used will be selected for data minimisation and
Canadian privacy compliance, and we will disclose what is collected and on what legal basis.

---

### 10. Feedback, Correction Requests, and Contact Forms

If you contact us directly — for example, to report a data error or provide feedback — you
may share personal information such as your name or email address. We will:

- Use that information only to respond to your request.
- Not add you to any mailing list without your separate consent.
- Retain your message for as long as necessary to resolve your request, and for a reasonable
  period after (currently estimated at up to 2 years), then delete it.

In-app feedback forms, if deployed in the future, will be covered by an update to this policy.

---

### 11. Push Notifications and Email Communications

**Civic Voice Canada does not currently send push notifications or email communications.**

The in-app "Follow" feature delivers notifications **within the App interface only** — no
message is sent to your device's notification system, no email is sent, and no notification
token is registered by the Follow feature.

Separately, if you grant notification permission (see Section 4.6), the App registers a push-notification token for the news-alerts feature. No push notification is currently sent automatically. **[DRAFT, TBD pending legal review; see CV-ISS-022.]**

If push notifications or email communications are introduced in the future:

- We will ask for your **express consent** before sending any message.
- Every communication will include a clear and functioning **unsubscribe mechanism**.
- We will comply with Canada's *Anti-Spam Legislation* (CASL).
- We will retain consent records for a minimum of 3 years from the date of consent.

---

### 12. Data Retention

| Data | Retention Period |
|---|---|
| Anonymous citizen-opinion vote records (Firestore) | TBD — retained as aggregate; individual records deleted on verified request |
| News reaction ballots (Firestore `ca_news_reactions/{item}/ballots/{identifier}`, Section 4.7) | **Proposed deadline:** until you remove the reaction, a verified deletion request, or the item is closed after it leaves the news page, and **no later than 180 days after publication**. Mechanism: `engine/ca-news-reactions-retention.cjs`, run by hand with an approved plan; no schedule. **Operational limitation:** nothing runs automatically, so the script acts at 146 days to leave room for a run at least every 31 days and 3 days to approve the plan; a missed or late run can exceed the deadline, and the plan then reports the overdue items. An item whose totals disagree with its ballots is not closed or deleted until investigated (it may then exceed the deadline). **[TBD — owner / legal approval of the period; who runs the clean-up at least every 31 days.]** |
| News reaction totals (Firestore `ca_news_reactions/{item}`; no identifier) | Kept as aggregate statistics while the feature operates and afterwards for aggregate analysis, subject to the review in Section 4.7. When an item closes, a count of its final ballots by last-change date (dates and counts only; not a daily history) is recorded |
| Anonymous Firebase Authentication accounts (Section 4.7) | **Proposed deadline:** deleted no later than about 9 months (270 days) after the last activity, by the same clean-up (Firebase Admin SDK; the Identity Platform automatic clean-up is not used), which acts at 236 days for the same operational reason. By then every ballot made with the account has been deleted. **[TBD — owner / legal approval of the period.]** |
| Reaction identifier and reaction list in your browser | Until you clear your browser data; we do not hold a copy of the list |
| First-party usage events (Firestore `user_events`) | TBD — no deletion or expiry mechanism identified; owner / legal decision |
| Notification tokens (Firestore `fcm_tokens`, only with news alerts) | TBD — no deletion or expiry mechanism identified; owner / legal decision |
| App preferences (localStorage, device only) | Until you clear app/browser data or uninstall; we do not hold a copy |
| Server/hosting logs (Vercel, Firebase infrastructure) | Platform default — estimated 30–90 days; managed by processor |
| Feedback or correction request correspondence | Until resolved; maximum 2 years, then deleted |
| User account data, if accounts introduced (future) | Until account deletion requested, or 2 years of inactivity |

When personal information is no longer required for the purpose it was collected, we will
delete it or render it non-identifying.

**Lost anonymous identifiers (news reactions).** If your browser's anonymous identifier is lost (you cleared site data,
used a private window that has closed, or changed browser or device), the reactions made with it **stay in the totals,
and they can no longer be changed or removed from the App**. Civic Voice cannot find them from your name, email or
device, because it does not hold those. The ballots themselves are still deleted on the normal schedule above, but
they remain counted in the totals. Removing a reaction before clearing your browser data is the reliable way to
withdraw it.

---

### 13. Safeguards

We take reasonable steps to protect the personal information under our control against
loss, theft, unauthorised access, disclosure, copying, use, or modification, including:

- **Encryption in transit** — all data transmitted between the App and our servers uses
  TLS/HTTPS encryption.
- **Access controls** — database collections containing any personal or potentially
  identifying information are access-restricted; anonymous vote records are write-accessible
  to the App but not bulk-readable by clients. News reaction ballots (Section 4.7) can be read only by the identifier
  that cast them and can never be listed; the public totals can change only together with a matching ballot change,
  as enforced by the database security rules.
- **Data minimisation** — we design features to collect the minimum information necessary.
  For example, if location permission is granted, coordinates are processed in-memory only
  to resolve province/territory and are not stored.
- **Processor agreements** — our service providers are contractually bound to protect data.

No method of transmission or storage is 100% secure. We cannot guarantee absolute security,
but we are committed to using industry-standard safeguards and improving them over time.

---

### 14. User Access, Correction, and Deletion Requests

Under PIPEDA, you have the right to:

- **Access** the personal information we hold about you.
- **Request correction** of inaccurate personal information.
- **Withdraw consent** for processing based on your consent, subject to legal or contractual
  restrictions.
- **Request deletion** of personal information we hold about you (subject to legal obligations
  to retain certain records).

To exercise any of these rights, please contact us at:

**[PRIVACY EMAIL ADDRESS — TBD]**

Please include enough information to allow us to identify and respond to your request.
We will acknowledge your request within **10 business days** and aim to respond fully within
**30 days**, or notify you if more time is required.

**News reactions (Section 4.7).** You can remove your own reaction at any time from the browser that made it, by
selecting the same button again. Ballots are filed only under a pseudonymous identifier, and anyone who has seen an
identifier could quote it, so **an identifier alone is not accepted as authorization** to delete or copy reactions.
A request must be confirmed from the browser that made the reactions. **[PROPOSED, not built; pending owner / legal
approval:** a "Delete my reactions" control on the news page lets that browser, signed in as its anonymous identity,
record a deletion request that only it can create; at the next clean-up we delete its ballots (subtracting them from
open items' totals), the anonymous account and the request. No email or other personal data is needed for this.**]**
How access (copy) requests are verified and answered is **[TBD — requires the privacy contact]**. If the identifier is
lost, no request can be verified. Closed items' totals and final-ballot counts hold no identifier and are not changed.
**[TBD: the privacy contact (Section 19) must exist before the feature is enabled.]** Totals that no longer
include an identifier are aggregate statistics, not your personal information.

If you are unsatisfied with our response, you may contact the **Office of the Privacy
Commissioner of Canada (OPC)** at [www.priv.gc.ca](https://www.priv.gc.ca).

---

### 15. Privacy Breaches

If we become aware of a privacy breach that creates a real risk of significant harm to
individuals, we will:

1. Take immediate steps to contain the breach.
2. Assess the risk of harm.
3. Notify affected individuals and the **Office of the Privacy Commissioner of Canada**
   as required under PIPEDA.
4. Maintain a record of all breaches, whether or not notification was required.

---

### 16. Children and Minors

Civic Voice Canada is a public civic information application. We do not knowingly collect
personal information from children under the age of 13.

> **TBD — Age gate:** We have not yet implemented an age gate or age-verification mechanism
> in the App. This will be reviewed before public launch and before App Store submission.
> Apple App Store and Google Play guidelines require us to declare our age rating and data
> practices for minors. Our current intended age rating is 4+ / Everyone (civic/educational
> content). We do not direct the App toward children and do not offer features designed for
> children.

If you believe we have inadvertently collected personal information from a child under 13,
please contact us at **[PRIVACY EMAIL ADDRESS — TBD]** and we will delete it promptly.

---

### 17. International Processing

Our service providers, including Vercel and Firebase (Google), operate infrastructure
primarily in the **United States**. When you use Civic Voice Canada, information such as
server request logs and anonymous vote records may be transferred to and processed in the
United States.

The United States does not have a privacy framework that is equivalent to Canadian federal
privacy legislation. We mitigate this risk by:

- Using service providers that have published data processing agreements and comply with
  recognised transfer mechanisms.
- Minimising the personal information that reaches our providers (e.g., anonymous votes
  contain no user identifier; news reaction ballots, if activated, contain only a pseudonymous identifier, the item,
  the reaction and server times).

By using Civic Voice Canada, you acknowledge that your information may be processed outside
Canada in jurisdictions where different privacy laws apply.

---

### 18. Changes to this Privacy Policy

We may update this Privacy Policy from time to time. When we do:

- We will update the **Effective Date** at the top of this page.
- For material changes, we will provide notice within the App (e.g., a notice on next open)
  before the change takes effect.
- We will maintain prior versions of this policy in our compliance records.

Continued use of the App after the Effective Date of a revised policy constitutes acceptance
of the revised terms.

---

### 19. Contact Us

For privacy questions, access or correction requests, or to report a concern:

**[OPERATOR LEGAL NAME — TBD]**
Attention: Privacy Lead
**[MAILING ADDRESS — TBD]**
**Email:** [PRIVACY EMAIL ADDRESS — TBD]

You may also contact the **Office of the Privacy Commissioner of Canada**:
30 Victoria Street, Gatineau, Quebec K1A 1H3
Toll-free: 1-800-282-1376
Website: [www.priv.gc.ca](https://www.priv.gc.ca)

---

## Related Documents

- [CV-REG-002 Privacy Data Map](../registers/CV-REG-002%20Privacy%20Data%20Map.md)
- CV-POL-002 Data Breach Response Plan (TBD)

---

## Change Log

| Version | Date | Author | Change |
|---------|------|--------|--------|
| 0.1 | 2026-07-26 | Founder / Privacy Lead | Initial draft — Canadian launch scope |
| 0.2 | 2026-11-25 | Technical correction (pending owner / legal review) | Sections 4.2, 4.6, 6, 9, 11 and 12 corrected to match the implementation: a push-notification token is registered after opt-in; first-party usage events are recorded automatically; the vote-record fields. Manual sending is UNCONFIRMED. Wording is a placeholder pending legal review. See CV-ISS-022. |
| 0.3 | 2026-12-13 | Prepared for review (pending owner / legal review) | Prepared, not active: Section 4.7 Reactions to Official News (pseudonymous Firebase anonymous identifier, not proof of a unique individual; ballot fields; present purposes; aggregate analysis only after review; profiling, sensitive inference, AI training and data combination require a separate review and consent first; changing and removing). Sections 5, 6, 8, 12 (ballot, totals and anonymous-account retention; lost identifiers), 13, 14 and 17 updated accordingly. The feature stays off until this version is approved. |
| 0.4 | 2026-12-13 | Prepared for review (pending owner / legal review) | News reactions, still prepared and off: what Civic Voice stores versus the technical information Firebase processes (§4.7); proposed retention (items close when they leave the page or at 180 days; ballots then deleted; daily totals without identifiers kept; inactive anonymous accounts deleted after about 9 months) with the clean-up mechanism (§4.7, §12); seeing the identifier in the App and how deletion requests are handled (§4.7, §14); a click on a reaction is not treated as consent (§4.7, §6). Corrections to current features: the home province/territory is sent with usage events (§4.3); usage-event fields (§9) and a purpose row (§6). |
| 0.5 | 2026-12-13 | Prepared for review (pending owner / legal review) | News reactions corrections: the per-date count recorded at closing is described as final ballots by last-change date, not a daily history (§4.7, §12); retention stated as deadlines with the manual clean-up's operational limitation (acts at 146 / 236 days; late runs reported) and inconsistent items left untouched (§12); an identifier alone is not authorization, and a proposed in-browser verified deletion request replaces it (§4.7, §14). Privacy contact and legal basis remain TBD. |
