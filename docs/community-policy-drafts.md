# Draft Privacy Policy and Terms changes for community accounts (FOR REVIEW, NOT PUBLISHED)

Proposed changes to CV-POL-001 (Privacy Policy) and CV-POL-003 (Terms of Use), and to their in-app summaries in
`src/components/LegalPages.jsx`, for the invitation-only community pilot.

**Nothing here is in effect.** The compliance documents and the in-app pages are unchanged.

**Timing:**
- **Part A** must be published before sign-in is offered to anyone beyond internal testers on a preview.
- **Part B** must be published before submissions, reactions or reports open (Stage 2 or later).
- A legal review is recommended. Political opinions are sensitive information under PIPEDA guidance and in Québec
  (Law 25).

Placeholders in [brackets] need an owner decision.

## Part A: accounts and sign-in (Stage 1)

### Privacy Policy

**§4.4 User Accounts and Email Address.** Replace the "Future — Not Currently Active" text with:

> #### 4.4 Community Pilot Accounts (Invitation Only, Optional)
>
> You can use Civic Voice Canada without an account. An account is needed only to take part in the community pilot
> (community questions and petitions), which is by invitation and for people 18 and over.
>
> When you sign in, we use Google Firebase Authentication to create and secure your account. We receive:
> - your email address and whether it is verified;
> - if you sign in with Google, your Google account identifier, name and profile picture;
> - a Civic Voice account identifier;
> - the dates you created the account and last signed in.
>
> Firebase also processes technical information, such as IP address and browser details, to secure sign-in.
>
> We do not ask for passwords. We do not ask for your date of birth: instead, you confirm that you are 18 or older. We
> record that confirmation, the version of the wording you accepted and the date.
>
> If you ask for a sign-in link by email, your email address is kept in your browser for up to one hour so that the
> link works on the same device. It is removed as soon as you sign in.
>
> We use this information only to identify you, check your invitation, apply the community rules, keep the service
> secure and respond to your requests. We do not use it for advertising, and we do not sell it.

**§5 Information We Do Not Intentionally Collect.** Change the "date of birth" bullet to:

> Your date of birth, SIN, health information, or financial information. For the community pilot, you confirm that
> you are 18 or older instead of giving your date of birth.

**§6 How We Use Personal Information.** Add rows:

| Purpose | Information | Legal basis |
|---|---|---|
| Create and secure your pilot account | Account information (§4.4) | Consent |
| Confirm your invitation and eligibility | Email address (compared in hashed form with invitations), 18+ confirmation | Consent |
| Prevent abuse and keep the service secure | Account identifier, technical sign-in information, App Check signals | Legitimate interest / security |

**§8 Service Providers.** Change the Google row to "Google LLC — Firebase (Firestore, Authentication)". Its data
column should cover account information and sign-in logs. Add a row for reCAPTCHA / Firebase App Check, which
processes device and interaction signals to detect automated abuse, once App Check is introduced.

**§12 Data Retention.** Replace the "User account data, if accounts introduced (future)" row with:

| Data | Retention |
|---|---|
| Pilot account (Firebase Authentication) | Until you delete it or ask us to, or after [24] months without sign-in |
| 18+ confirmation and membership record | As long as the account exists, then deleted with it |
| Invitation records (hashed email address) | Until used, or [90] days after they expire |
| Email address saved in your browser for a sign-in link | At most 1 hour, removed on sign-in |

**§14 Access, Correction, and Deletion.** Add:

> You can ask us to delete your pilot account at any time ([PRIVACY EMAIL]). We delete your Firebase account and
> membership record within [30] days.

**§16 Children and Minors.** Add:

> The community pilot is only for people 18 and over. Age is self-declared and not verified. If we learn that an
> account belongs to someone under 18, we delete it and its data.

**§17 International Processing.** Add Firebase Authentication to the services that may process data in the United
States.

**In-app Privacy summary (`LegalPages.jsx`, "Analytics, accounts, and notifications").** The current text says that
analytics and user accounts are "not currently enabled".

> ⚠️ **Already inaccurate today, separately from this change:** the app records first-party usage events in
> `user_events`, and CV-POL-001 §9 describes them. This line should be corrected regardless.

Proposed text:

> You can browse without an account. Optional accounts are used only for the invitation-only community pilot (18+):
> we receive your email address (and, with Google, your name and photo) through Google Firebase. We do not ask for
> your date of birth. We record which pages and searches are used, without your name, to improve the app.
> Notifications are optional.

### Terms of Use

**§12 Accounts, Saved Preferences, and Optional Features.** Replace the "does not currently require user accounts"
text with:

> **Community pilot accounts.** Accounts are optional and only needed for the community pilot, which is by
> invitation. To use one:
> - you must be 18 or older and confirm it;
> - you may have only one account;
> - you must keep access to your email or Google account secure;
> - you may not share your account.
>
> Signing in does not by itself give you access to community features: we confirm invitations ourselves. We may
> suspend or close an account that breaks these Terms or the community rules, or that we reasonably believe belongs
> to someone under 18. You can close your account at any time.

**§10 Prohibited User Conduct.** Add:

> Creating more than one account, or accounts for others; using automated means to sign in, submit or react;
> misrepresenting your age; trying to get around invitations, limits or moderation.

**In-app Terms ("Acceptable use"):** add one sentence pointing to the account rules above.

## Part B: community participation (before Stage 2 opens anything)

These sections are listed now, so the design can be checked against them. Their wording depends on the Stage 2
details.

**Privacy Policy:**
- **Submissions, reactions and reports** are linked to your account. They are **not anonymous** to Civic Voice.
  - Published items show the text and, only if you choose, your province: "a Civic Voice user in Ontario". Your name
    is never shown.
  - Reactions are shown only as totals.
- **Political opinions:** what you submit, and how you react, can reveal political opinions. We treat it as sensitive,
  ask for express consent, never build political profiles, and never share it except as published totals.
- **Moderation:** every submission is screened automatically, then reviewed by a person before publication. We keep
  moderation decisions and reasons.
  - Name the screening provider (interchangeable by design) and say that text is sent to it for screening, possibly
    outside Canada.
  - Say whether the provider keeps or trains on the data.
- **Retention:** how long published, declined and withdrawn items, reactions, reports and moderation logs are kept;
  what happens to published content when an account is deleted.

**Terms of Use:**
- **Community rules:** no hate, threats, harassment, private information about others, spam, impersonation or
  unlawful content; public issues only.
- **Your content:** you keep ownership, and give Civic Voice a licence to display, moderate and remove it.
- **Review and publication:** content is reviewed before publication, publication is not guaranteed, and content
  can be removed later.
- **Not official:** community petitions are not petitions to Parliament, and reactions are not signatures.
- **Reports and appeals:** how to report content, and how to appeal a decision.
- **Consequences:** suspension for breaking the rules.

**Also needed:**
- **CV-CHK-003 App Store Privacy Labels:** user content and identifiers.
- **A short privacy impact assessment** (Québec Law 25), before Stage 2.
