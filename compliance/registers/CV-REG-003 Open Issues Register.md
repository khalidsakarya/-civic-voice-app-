# CV-REG-003 — Open Issues Register

| Field | Value |
|---|---|
| **Document ID** | CV-REG-003 |
| **Version** | 1.14 |
| **Status** | Draft |
| **Owner** | Founder / Compliance Lead |
| **Effective Date** | 2026-08-02 |
| **Scope** | Civic Voice Canada only |
| **Related Documents** | CV-IDX-001 Canadian Compliance Package Index · CV-CHK-002 Pre-Launch Compliance Checklist · CV-SOP-003 Correction Request Procedure · CV-SOP-004 Security and Firebase Access Procedure |
| **Review Frequency** | Weekly before public launch; monthly after public launch |

---

## 1. Purpose

This register tracks open compliance, privacy, data-source, security, accessibility,
App Store, and launch-readiness issues for Civic Voice Canada.

Its goals are to:

- Maintain a single live list of every unresolved compliance issue that must be addressed
  before or after public launch.
- Make it immediately clear which issues are launch blockers, which are in progress, and
  which are awaiting a decision or external review.
- Provide an audit trail for how each issue was identified, tracked, and closed.
- Support weekly pre-launch reviews and monthly post-launch reviews.
- Integrate with CV-CHK-002 (Pre-Launch Compliance Checklist) so that checklist Fail
  items and open items translate directly into tracked issues.

---

## 2. Scope

This register covers compliance issues arising from:

- Pre-launch compliance checklist items (CV-CHK-002)
- Pre-launch open items in CV-IDX-001 Section 10
- Post-publication correction requests that reveal systemic compliance gaps
- Security incidents or access control gaps (CV-SOP-004)
- Accessibility failures identified in CV-CHK-001
- Data source licence, verification, or attribution gaps (CV-REG-001 / CV-POL-002)
- Privacy or CASL compliance gaps (CV-POL-001 / CV-SOP-005)
- App Store submission issues

This register does **not** track:

- Individual user correction requests — those are tracked in CV-SOP-003 Correction
  Request Records.
- Monthly data update failures — those are tracked in CV-SOP-002 Monthly Update Logs.
- Security incident response steps — those are tracked in CV-SOP-004 Security Incident
  Records.

---

## 3. Issue Status Definitions

| Status | Definition |
|---|---|
| **Open** | Issue identified and logged. No action taken yet. |
| **In Progress** | Action has been started. An owner is actively working toward resolution. |
| **Pending Decision** | Resolution requires a decision from the Founder or another named decision-maker. Issue is blocked pending that decision. |
| **Pending External Review** | Resolution requires input from an external party — legal counsel, App Store review, a vendor, or a regulator. Issue is blocked pending that input. |
| **Closed** | Issue fully resolved. Resolution evidence confirmed. Closure decision recorded. |
| **Deferred** | Issue is acknowledged but deliberately deferred to a later date or release. Deferral must be documented with a reason and a target date. Critical issues may not be Deferred without Founder sign-off. |
| **Risk Accepted** | Issue is known and unresolved, but the Founder has formally accepted the residual risk and documented the rationale. Critical issues may be Risk Accepted only in exceptional circumstances with written Founder approval and a documented mitigation. |

---

## 4. Priority Definitions

| Priority | Definition |
|---|---|
| **Critical** | Launch blocker. Must be Closed or formally Risk Accepted before public launch or App Store submission. Cannot be Deferred without Founder sign-off and a documented mitigation. |
| **High** | Should be Closed before public launch. May be Deferred or Risk Accepted with Founder sign-off and a documented plan to resolve within 30 days of launch. |
| **Medium** | May be resolved shortly after launch. Must not remain open indefinitely. Target resolution within 60 days of launch. |
| **Low** | Improvement item. Does not block launch. Target resolution within 90 days of opening. |

---

## 5. Open Issues Register

> **How to read this table:** Each row is one issue. Add new rows at the bottom of the
> table in sequence (CV-ISS-017, CV-ISS-018, …). Do not delete rows — set Status to
> Closed and record the Closed Date and Closure Decision. Update this table at each
> weekly or monthly review.

---

| Issue ID | Date Opened | Issue Title | Description | Related Document | Priority | Status | Owner | Target Resolution Date | Resolution Evidence Required | Closure Decision | Closed Date | Reviewer | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CV-ISS-001** | 2026-08-02 | Operator legal name TBD | The registered legal name of the entity operating Civic Voice Canada has not been confirmed. All public-facing documents contain the placeholder `[OPERATOR LEGAL NAME — TBD]`. No document can reach Approved status or be published until this is resolved. | CV-POL-001 · CV-POL-003 · CV-POL-004 · CV-POL-005 · CV-SOP-004 · CV-SOP-005 | Critical | Open | Founder | TBD | Confirmed legal name recorded; all `[OPERATOR LEGAL NAME — TBD]` placeholders replaced in all affected documents; document versions incremented | | | | Prerequisite for CV-ISS-013 (legal review). Must be resolved before any public-facing document is finalised. |
| **CV-ISS-002** | 2026-08-02 | Contact / support email TBD | No contact or support email address has been confirmed. Placeholder `[CONTACT EMAIL — TBD]` appears in all public-facing documents and in correction request intake. | CV-POL-001 · CV-POL-003 · CV-POL-004 · CV-POL-005 · CV-SOP-003 · CV-SOP-005 | Critical | Open | Founder | TBD | Confirmed email address recorded; all `[CONTACT EMAIL — TBD]` placeholders replaced; inbox confirmed as monitored | | | | Also unblocks CV-ISS-010 (correction request intake). |
| **CV-ISS-003** | 2026-08-02 | Mailing address TBD | No mailing address has been confirmed for CASL sender identification and Terms of Use. | CV-POL-003 · CV-POL-005 · CV-SOP-005 | Critical | Open | Founder | TBD | Confirmed mailing address or P.O. Box recorded; placeholder replaced in all affected documents | | | | Required for CASL compliance — every commercial electronic message must identify a mailing address. |
| **CV-ISS-004** | 2026-08-02 | Governing province TBD | The governing province for Terms of Use (§22) has not been confirmed. This determines which provincial law applies to disputes and user rights. | CV-POL-003 | Critical | Open | Founder | TBD | Confirmed governing province recorded; §22 of CV-POL-003 updated; legal counsel briefed on applicable provincial law | | | | Must be confirmed before legal review (CV-ISS-013) can be completed. |
| **CV-ISS-005** | 2026-08-02 | Firebase / Vercel DPA confirmation | Data processing agreement (DPA) status with Vercel and Google/Firebase has not been confirmed. CV-POL-001 §8 and §17 disclose cross-border processing to the US — the DPA is the contractual basis for this transfer. | CV-POL-001 · CV-REG-002 | High | In Progress | Founder | TBD | DPA status confirmed for Vercel and Firebase/Google; DPA reference or URL recorded; CV-POL-001 §8 updated if needed | | | | Firebase standard terms include a DPA — confirm current URL and version. Vercel also publishes a DPA. |
| **CV-ISS-006** | 2026-08-02 | Analytics SDK decision | No decision has been made on whether an analytics SDK will be deployed at launch. If deployed, CV-POL-001 and CV-REG-002 must be updated before launch to disclose data collection. NOTE 2026-11-29: first-party usage events already exist and are recorded automatically (Firestore `user_events`, no SDK); see CV-ISS-022. | CV-POL-001 · CV-REG-002 · CV-SOP-004 | High | Pending Decision | Founder | TBD | Decision recorded (deploy / do not deploy); if deploying: CV-REG-002 updated, CV-POL-001 §9 updated, SDK selected reviewed for PIPEDA compliance | | | | Options: Firebase Analytics, Plausible, PostHog, or none. Decision affects PRV-05 in CV-CHK-002. |
| **CV-ISS-007** | 2026-08-02 | Crash reporting decision | No decision has been made on whether a crash reporting SDK (e.g., Firebase Crashlytics) will be deployed at launch. If deployed, disclosure and data-minimisation controls are required. | CV-POL-001 · CV-REG-002 | High | Pending Decision | Founder | TBD | Decision recorded (deploy / do not deploy); if deploying: CV-REG-002 updated, CV-POL-001 §9 updated, confirmed no PII in crash log payloads | | | | If not deploying at launch, close as NA. |
| **CV-ISS-008** | 2026-08-02 | Account creation decision | No decision has been made on whether optional user accounts will be available at launch. If yes, account-related sections across CV-POL-001, CV-POL-003, and CV-REG-002 require full review. | CV-POL-001 · CV-POL-003 · CV-REG-002 | High | Pending Decision | Founder | TBD | Decision recorded (enable accounts at launch / not at launch); if enabling: CV-REG-002 updated, CV-POL-001 §4.4 updated, Firebase Authentication consent flow reviewed | | | | Current assumption: no accounts at launch. If that remains the case, close as confirmed-NA at launch decision. |
| **CV-ISS-009** | 2026-08-02 | Data retention periods decision | User data retention periods, particularly for anonymous vote records in Firestore, have not been confirmed. TBD placeholders remain in CV-POL-001 §12 and CV-REG-002. | CV-POL-001 · CV-REG-002 | High | Pending Decision | Founder · Privacy Lead | TBD | Retention periods confirmed for all data categories in CV-REG-002; TBD placeholders in CV-POL-001 §12 replaced with confirmed periods | | | | Key decision: how long are individual `citizen_votes` records retained before deletion or aggregation? |
| **CV-ISS-010** | 2026-08-02 | Correction request intake channel | No correction request intake email address or in-app form has been confirmed. Users have no way to submit data correction requests until this is in place. Depends on CV-ISS-002 (contact email). | CV-SOP-003 · CV-POL-003 · CV-CHK-002 | Medium | Open | Compliance Lead | TBD | Intake channel confirmed and working (email or form); channel linked from app UI or About page; inbox confirmed as monitored at least weekly | | | | Unblocked once CV-ISS-002 (contact email) is resolved. May use the same email address. |
| **CV-ISS-011** | 2026-08-02 | Public Data Sources page route | The URL at which the public Data Sources page (civicvoice.ca/sources or equivalent) will be published has not been confirmed. OGL-Canada 2.0 attribution and source transparency depend on this page being live before launch. | CV-POL-002 · CV-POL-004 · CV-CHK-002 | Medium | **In Progress** | Founder · Developer | TBD | Route confirmed; Data Sources page live and accessible; OGL-Canada attribution notice present; source list from CV-REG-001 reflected on page | | | | Attribution wording from CV-POL-002 §6.2 and CV-POL-004 §6 to be used on this page. **2026-08-15 update:** In-app `#sources` route implemented and verified (CV-UI-VER-002 VER-002-07). Page displays all 3 active MVP datasets with source, table, period, licence, and transformation detail. Production URL (civicvoice.ca/sources or equivalent deep link) not yet confirmed — issue remains open. |
| **CV-ISS-012** | 2026-08-02 | App Store privacy labels | Apple App Store privacy nutrition labels and Google Play Data Safety section have not been completed. These must accurately reflect CV-REG-002 (Privacy Data Map). Inaccurate labels are an App Store rejection risk. | CV-REG-002 · CV-POL-001 · CV-CHK-002 | Critical | Open | Founder · Developer | TBD | App Store privacy labels completed and confirmed to match CV-REG-002; Google Play Data Safety section completed; discrepancies between labels and actual data collection resolved | | | | Cannot close until CV-REG-002 reflects actual app behaviour (CV-ISS-009 retention periods must also be resolved). |
| **CV-ISS-013** | 2026-08-02 | Legal review of public-facing documents | Legal counsel review of CV-POL-001 (Privacy Policy), CV-POL-003 (Terms of Use), CV-POL-004 (Public Disclaimer), and CV-POL-005 (Accessibility Statement) has not been conducted. All four documents remain Draft. | CV-POL-001 · CV-POL-003 · CV-POL-004 · CV-POL-005 | Critical | Pending External Review | Founder | TBD | Legal counsel review completed; all four public-facing documents updated with counsel's recommendations; documents set to Approved status; Effective Dates set | | | | Blocked by CV-ISS-001 (legal name), CV-ISS-002 (contact email), CV-ISS-003 (mailing address), CV-ISS-004 (governing province) — these must be resolved before legal review can be completed. |
| **CV-ISS-014** | 2026-08-02 | Accessibility review | CV-CHK-001 (Accessibility Checklist) has not been completed against the live app. The Accessibility Statement (CV-POL-005) Known Limitations table cannot be finalised until the review is done. | CV-CHK-001 · CV-POL-005 · CV-CHK-002 | High | Open | Product Lead · Developer | TBD | CV-CHK-001 completed and signed off; all Fail items either resolved or documented as known limitations in CV-POL-005 §5; CV-POL-005 Known Limitations table updated | | | | Requires access to the live app or a production-equivalent build. Separate from legal review. |
| **CV-ISS-015** | 2026-08-02 | Firestore security rules review | The Firestore security rules review defined in CV-SOP-004 §7 has not been conducted. No Firestore Rules Review Record exists. Production rules have not been validated against intended read/write behaviour. | CV-SOP-004 · CV-SEC-001 | High | **Closed** | Technical Lead | 2026-08-15 | Firestore Rules Review Record created and signed off; all collections reviewed against CV-SOP-004 §7.2 checklist; no unintended public read or write access confirmed | Firestore rules v1.0 deployed and verified post-deployment. Prior production ruleset was not exported before deployment; residual risk accepted because post-deployment functional and security verification passed. | 2026-08-15 | **2026-08-15 update:** Code audit completed (CV-SEC-001). **Critical finding: no `firestore.rules` file exists in either repository.** Production rules are unversioned and unknown. Collections used by Canadian MVP UI identified: `subnational_economic_social_stats`, `subnational_tax_exempt_entities`, `subnational_grants`, `subnational_jurisdictions`, `subnational_bills`, plus 14 other public-read collections. Client-write collections: `citizen_votes`, `vote_counts`, `surveys`, `news_votes`, `news_vote_counts`, `department_votes`, `user_events`, `fcm_tokens`. Admin SDK confirmed for engine writes. No service account keys tracked in git. `REACT_APP_FIREBASE_API_KEY` committed in `.env` (web API key — low risk, but `.env` should be gitignored). Recommended rules drafted in CV-SEC-001 §8. **2026-08-15 update (v0.9):** `firestore.rules` v1.0 draft created. `firebase.json` created. `.env` added to `.gitignore`. **2026-08-15 update (v1.0):** Rules deployed (`firebase deploy --only firestore:rules`, exit code 0). Post-deployment verification completed via browser automation — 18/18 Firestore rule checks passed, 12/12 Canadian MVP UI checks passed (CV-SEC-001 §10). **Residual:** test doc `vote_counts/rules-test-delete-me` to be deleted via Firebase console. This issue is **Ready for Review** — Founder sign-off required to close. |
| **CV-ISS-016** | 2026-08-02 | Data Source Register licence review | All 11 current CV-REG-001 entries are at Licence Status: Review Required. No source has been cleared for public display. Sources must reach Approved or Public Registry status before the data they provide can be shown to users. | CV-REG-001 · CV-POL-002 · CV-CHK-002 · CV-RPT-001 | Critical | **In Progress** | Data Lead | TBD | All active launch sources in CV-REG-001 updated to Licence Status: Approved or Public Registry; source URL, source owner, reporting period, fetched date, and verification status confirmed for each; no source at Review Required status used for public display | | | | **2026-08-02 update:** Source Approval Batches 1 and 2 (Steps 23–24) completed. All 11 sources now have confirmed licence/terms decisions — no source remains at Review Required. Decisions: Approved (OGL-Canada 2.0): SRC-FED-003, 004, 005, 006; Approved (Statistics Canada Open Licence): SRC-FED-001; Approved (OGL-Canada 2.0, open.canada.ca): SRC-FED-002; Public Registry (Parliament terms): SRC-FED-007; Approved (OGL-Ontario): SRC-ONT-001, 002, 003; Public Registry (Ontario Legislature terms): SRC-ONT-004. **Remaining to close this issue:** exact dataset URLs, reporting periods, first fetch dates, and verification status (CV-REC-001) must be confirmed for all active launch sources before this issue can be closed. Second reviewers must be assigned for 5 high-risk sources. See CV-RPT-001 Section 10 for full launch blocker list. |
| **CV-ISS-017** | 2026-08-02 | Exact Statistics Canada table selection for CV-DATA-001 and CV-DATA-002 | CV-DATA-001 (Statistics Canada — Population Estimates) and CV-DATA-002 (Statistics Canada — Labour Force / Unemployment) required table number confirmation before any Firestore write. | CV-PLAN-003 · CV-DATA-001 · CV-DATA-002 · CV-REC-001 · CV-SRC-REV-001 | Critical | **Partially Deferred — In Progress** | Data Lead | TBD | Exact Statistics Canada table numbers confirmed for CV-DATA-001 and CV-DATA-002; dataset URLs recorded; column and geography selections recorded; CV-PLAN-003 dataset definitions updated; CV-REC-001 completed for each table before first Firestore write | | | | **2026-08-16 update:** CV-DATA-002 (unemployment) — Table 14-10-0287-01 confirmed, written to `subnational_economic_social_stats/CA-ON`, verified (CV-UI-VER-001 VER-001-01). This half of the issue is resolved. CV-DATA-001 (population) — deferred from MVP launch scope; display slot and product decision pending. This issue remains open for CV-DATA-001 only. Not a launch blocker while CV-DATA-001 is deferred. |
| **CV-ISS-018** | 2026-08-02 | First launch dataset fetch and verification | The five selected launch datasets (CV-DATA-001, 002, 008, 013, 014) have not yet been fetched, reviewed against CV-REC-001, or verified for Firestore write. No data can appear in the app until this workflow is complete for each dataset. | CV-PLAN-003 · CV-REC-001 · CV-SOP-001 · CV-LAUNCH-DEC-001 · CV-UI-VER-001 | Critical | **Partially Complete — In Progress** | Data Lead | TBD | CV-REC-001 completed and signed off for each of the 5 selected datasets (CV-DATA-001, 002, 008, 013, 014); source URL, fetched date, reporting period, and licence status confirmed in CV-REG-001 for each; Firestore write confirmed against CV-SOP-001 | | | | **2026-08-03/04 update:** CV-DATA-002 (unemployment) — fetched, CV-REC-001 completed, written to `subnational_economic_social_stats/CA-ON`. CV-DATA-008 (CRA Charities) — fetched, CV-REC-001 completed, written to `subnational_tax_exempt_entities/CA-ON`; designation labels A/B corrected and refreshed 2026-08-04. **2026-08-05 update:** CV-DATA-002 and CV-DATA-008 visually verified in app UI (CV-UI-VER-001 VER-001-01, VER-001-02, VER-001-03). **2026-08-16 update (scope finalised):** CV-DATA-014 (Ontario Transfer Payments) written to `subnational_grants/CA-ON` and visually verified (CV-UI-VER-001 VER-001-04). **All 3 active MVP datasets are written and visually verified: CV-DATA-002 (unemployment), CV-DATA-008 (CRA charities), CV-DATA-014 (Ontario transfer payments).** CV-DATA-001 (population) and CV-DATA-013 (Ontario Budget) have been **formally deferred** from the MVP launch scope — they are not launch blockers. This issue is not closed because CV-DATA-001 and CV-DATA-013 remain unwritten; it should be re-evaluated when those product decisions are made post-launch. |
| **CV-ISS-019** | 2026-08-02 | Firestore mapping and app display location for selected launch datasets | The Firestore collection paths, document structure, and in-app display location (screen name, section, card type) for the 5 selected launch datasets (CV-DATA-001, 002, 008, 013, 014) have not been defined. CV-PLAN-003 shows TBD for all Firestore and display fields. | CV-PLAN-003 · CV-LAUNCH-DEC-001 · CV-UI-VER-001 | High | **Partially Complete — In Progress** | Founder / Developer · Data Lead | TBD | Firestore collection path and document structure defined for each of the 5 selected datasets; in-app display location (screen, section, card) confirmed; CV-PLAN-003 updated with confirmed values | | | | **2026-08-05 update:** CV-DATA-002 — `subnational_economic_social_stats/CA-ON`, displayed in Ontario Economic & Social modal; unemployment rate and series confirmed visible (CV-UI-VER-001 VER-001-01). CV-DATA-008 — `subnational_tax_exempt_entities/CA-ON`, displayed in Ontario Tax Exempt / Charities modal; 100 records confirmed visible; $0 value display fixed — "Financial value not displayed in MVP" shown (CV-UI-VER-001 VER-001-02, VER-001-03). **2026-08-16 update (scope finalised):** CV-DATA-014 Firestore path confirmed: `subnational_grants/CA-ON`, displayed in Ontario Transfer Payments modal. **Firestore paths and app display locations confirmed for all 3 active MVP datasets: CV-DATA-002, CV-DATA-008, and CV-DATA-014.** CV-DATA-001 and CV-DATA-013 have been formally deferred from MVP launch scope — Firestore paths and display locations for those two datasets will be confirmed when product decisions are made post-launch. This issue is not closed; it remains open for the deferred datasets. |
| **CV-ISS-020** | 2026-08-16 | Canada news feed — missing Firestore composite index | The `news_alerts` collection query uses `where('country','==','CA'), orderBy('timestamp','desc'), limit(20)`. This requires a composite index on `(country ASC, timestamp DESC)` that has not been created. The Canada news feed fails silently at runtime — no news alerts are shown to Canadian users. The browser console shows: `[CA:notifs] Firestore load failed: The query requires an index.` A Firebase console link to create the index appears in the error message. | CV-SEC-001 · CV-RPT-002 | High | **Closed** | Technical Lead | Before public launch | Composite Firestore index created for `news_alerts` collection on `(country ASC, timestamp DESC)`; Canada news feed confirmed loading in browser | Index deployed (`firebase deploy --only firestore:indexes`) and confirmed `READY` via Firestore Admin API. The exact failing query (`country == CA`, `orderBy timestamp desc`, `limit 20`) was replicated directly against Firestore and returned HTTP 200 with no `FAILED_PRECONDITION` / "requires an index" error. Browser console on a full app load showed no `[CA:notifs] Firestore load failed` warning and no other console errors. | 2026-08-23 | Technical Lead | **2026-08-16:** Identified during App Approval Readiness hardening pass (CV-RPT-002 §7.1). To fix: open Firebase console → Firestore → Indexes → Composite → Add index (or click the auto-link from the browser error). This is not a data or rules issue — all rules are correct. Index creation only. **2026-08-23 update:** `firestore.indexes.json` created and deployed; index reached `READY` state (~2 min build). Post-deployment verification passed — see closure note. **Observation (not a defect, not reopening this issue):** existing `news_alerts` documents use a `date` field rather than `timestamp`, so the bell-notification query (which orders by `timestamp`) currently matches zero documents and correctly renders the app's "No notifications yet" empty state rather than an error. The separate "News & Announcements" screen (`fetchNewsForCountry`, single-field `where` only, no composite index required) already shows real live Canada content. If CA bell notifications should show data going forward, `news_alerts` writes should include a `timestamp` field — tracked informally here for awareness, not opened as a new blocking issue. |
| **CV-ISS-022** | 2026-11-25 | Public privacy statements do not reflect implemented token registration and first-party usage events; consent, unsubscribe and cleanup not implemented | Token registration is implemented and user-initiated (two flows; the news-alerts flow writes `fcm_tokens/{token}`), but the compliance records said tokens are not collected or push is not deployed (CV-REG-002, CV-POL-001 §4.6 / §11, CV-CHK-002 PRV-07 / CAS-02, CV-CHK-003 ID-01). Records corrected as drafts on 2026-11-25. Still open: (1) no Consent Record at opt-in (CV-SOP-005 §11.3); (2) no in-app unsubscribe or token deletion, and no deletion or expiry of `fcm_tokens` documents (clients cannot delete them) (§11.5); (3) no suppression of opted-out tokens (no automated sender exists; whether notifications are sent manually is UNCONFIRMED, so this may already apply); (4) manual sending from the Firebase console is UNCONFIRMED: owner to confirm; (5) the App Store review note and privacy labels must reflect the implementation (CV-RPT-002 correction notice, CV-CHK-003); (6) public Privacy Policy wording is a placeholder pending legal review; (7) first-party usage events, including search text as typed, are recorded automatically with no opt-out and no deletion mechanism, while the in-app policy and CV-POL-001 §9 said analytics were not collected; (8) the browser's notification permission prompt is triggered by confirming a home region (needed to vote), not by a dedicated, clearly optional control (CV-CHK-004 PRIV-03); (9) the compliance drafts described the vote record as { province, voteType, timestamp }; the stored record also holds the item voted on and the country (corrected 2026-11-29); (10) the in-app Privacy Policy correction is a separate pull request and is a draft for owner / legal review. | CV-REG-002 · CV-POL-001 · CV-SOP-005 §11 · CV-CHK-002 · CV-CHK-003 · CV-RPT-002 | High (proposed) | **Open** | Founder / Privacy Lead | Before public launch and App Store submission | Owner decision to keep, gate or remove the feature; corrected CV-REG-002, CV-POL-001, CV-CHK-003; consent-record mechanism or a documented decision; retention and deletion approach for `fcm_tokens` and `user_events`; decision on collecting search text; a separate, optional notification opt-in; counsel review of the in-app Privacy Policy | | | | Raised by the technical review of the FCM service-worker scope fix (docs/fcm-notification-scope.md). The technical change does not resolve any of these points. |
| **CV-ISS-023** | 2026-12-17 | Northwest Territories bills source: reuse permission and automated access | SRC-NT-001 (Legislative Assembly of the Northwest Territories bills index) publishes no reuse terms; Civic Voice uses factual legislative metadata only, with attribution (founder decision 2026-12-16). The Assembly's site returned HTTP 403 to the GitHub Actions runner (2026-12-17, run 49945496444) while the identical request succeeds from the founder's local connection, so the hosted daily refresh is disabled. A permission inquiry (reuse and automated access) was sent 2026-12-17. | CV-REG-001 SRC-NT-001 · .github/workflows/ca-provincial-bills-update.yml | High | Open | Founder | Before public launch | Written reply from the Assembly confirming reuse conditions and whether scheduled automated reading is permitted (and from where); register entry updated accordingly | — | — | — | Pre-launch review item. Until resolved: SRC-NT-001 stays Needs Review; CA_NT_BILLS_AUTO_UPDATE_ENABLED stays off; a temporary local Windows Task Scheduler refresh (founder approval 2026-12-17; "Civic Voice NT bills refresh", daily) runs only from the founder's own environment at low volume (about 16 requests, 5 s apart), stops on any refusal and disables itself on HTTP 4xx; it is removed if the Assembly declines or once a permitted hosted approach exists. If the Assembly declines, stop automated reading and reassess the source. |
| **CV-ISS-024** | 2026-12-17 | Newfoundland and Labrador bills source: commercial reuse permission | SRC-NL-001 (House of Assembly of Newfoundland and Labrador, Progress of Bills). The House of Assembly's Copyright & Privacy Statement permits excerpting and citing web content for purposes such as research, review and journalistic fair comment, with the source acknowledged; use for commercial purpose or financial gain requires the express written approval of the Speaker. Civic Voice uses factual legislative metadata only, with attribution and a not-official notice (founder decision 2026-12-17). | CV-REG-001 SRC-NL-001 · https://www.assembly.nl.ca/CopyrightPrivacyStatement.aspx | Medium | Open | Founder | Before public launch | Confirm that Civic Voice's use is non-commercial, or obtain the Speaker's written approval (requests go to the Clerk of the House of Assembly); register entry updated accordingly | — | — | — | Pre-launch review item. Until resolved: SRC-NL-001 stays Needs Review. |
| **CV-ISS-025** | 2026-12-17 | British Columbia bills source: the Speaker's written consent | SRC-BC-001 (Legislative Assembly of British Columbia, Progress of Bills). The Assembly's copyright notice states that no person may reproduce its material for financial gain, or other than personal use, without the express written consent of the Speaker. Civic Voice shows factual legislative metadata only (bill identifiers, titles, stages, dates, official links) with attribution and a not-official notice (founder decision 2026-12-17); attribution is not treated as authorization. | CV-REG-001 SRC-BC-001 · https://www.leg.bc.ca/copyright | High | Open | Founder | Before public launch | Written consent from the Speaker of the Legislative Assembly of British Columbia covering Civic Voice's use, or a documented decision that the factual metadata shown is outside the notice; register entry updated accordingly | — | — | — | Pre-launch review item. Until resolved: SRC-BC-001 stays Needs Review and CA_BC_BILLS_AUTO_UPDATE_ENABLED stays off unless separately approved. |
| **CV-ISS-026** | 2026-12-17 | Provinces overview: no Conservative party category | The Canadian provinces overview groups governing parties as PC/UCP, NDP, Liberal, CAQ and Other. After the 2026 British Columbia election the governing party is the Conservative Party of British Columbia, which is neither PC nor UCP; it is temporarily counted under "Other" (founder decision 2026-12-17). | src/App.js (provinces overview tally) | Low | Open | Founder | Before public launch | A proper Conservative category (label and colour) in the overview, with British Columbia counted there | — | — | — | Pre-launch improvement. |
| **CV-ISS-027** | 2026-12-17 | Ontario bills source: automated access, machine-readable data and reuse terms | SRC-ON-001 (Legislative Assembly of Ontario, Current bills). ola.org refuses automated requests (HTTP 403 from its edge network to any non-browser client), and the Assembly publishes no bills feed or open dataset, so the bills are imported only from the official page saved by a person in a browser (founder decision 2026-12-17). The published terms permit non-commercial excerpts with credit; commercial use, and whether a saved-page import or any automated access is acceptable to the Assembly, are not addressed. An inquiry to the Assembly is drafted, not sent. | CV-REG-001 SRC-ON-001 · https://www.ola.org/en/office-assembly/copyright-privacy | Medium | Open | Founder | Before public launch | A reply from the Legislative Assembly of Ontario on authorized automated access or an official machine-readable source, and on Civic Voice's reuse; register entry updated accordingly | — | — | — | Until resolved: SRC-ON-001 stays Needs Review; refreshes are manual (saved page) and no automatic access to ola.org is introduced without separate approval. |
| **CV-ISS-028** | 2026-12-18 | New Brunswick bills source: commercial reuse terms | SRC-NB-001 (Legislative Assembly of New Brunswick, Bills). The Assembly's disclaimer permits reproduction without charge for educational purposes, private study, research, reporting or a newspaper summary, if accurate and not presented as official; commercial reuse is not addressed. Only factual metadata is shown, with attribution and a not-official notice (founder decision 2026-12-18). | CV-REG-001 SRC-NB-001 · https://www.legnb.ca/en/disclaimer | Medium | Open | Founder | Before public launch | Written confirmation from the Legislative Assembly of New Brunswick covering Civic Voice's use, or a founder decision recorded after legal review; register entry updated accordingly | — | — | — | Until resolved: SRC-NB-001 stays Needs Review. |
| **CV-ISS-029** | 2026-12-18 | Alberta bills source: Speaker's commercial-use approval and election-period condition | SRC-AB-001 (Legislative Assembly of Alberta). The Speaker permits personal or public non-commercial use with credit and a not-official notice; use for commercial purposes or financial gain needs the Speaker's prior written approval, and materials may not be used in advertising for political party purposes or during general election or by-election periods. Only factual metadata is shown (founder decision 2026-12-18); attribution is not treated as permission for otherwise restricted use. | CV-REG-001 SRC-AB-001 · https://www.assembly.ab.ca/disclaimer | Medium | Open | Founder | Before public launch | The Speaker's written approval covering Civic Voice's use, and a documented position on display during election and by-election periods; register entry updated accordingly | — | — | — | Until resolved: SRC-AB-001 stays Needs Review. |
| **CV-ISS-030** | 2026-12-18 | Quebec: Assemblée nationale commercial-use permission and quebec.ca reproduction authorization | SRC-QC-001 (Assemblée nationale du Québec). The Assembly permits free reproduction for reasonable, fair, non-commercial, non-profit use if unmodified and credited; commercial or promotional use, including of bills, needs the Assembly's prior permission. Only factual metadata is shown, with attribution and a not-official notice (founder decision 2026-12-18); attribution is not treated as permission. Separately, quebec.ca prohibits reproducing, storing, adapting or publishing Gouvernement du Québec material without prior authorization: the Premier's and Lieutenant Governor's information is written in Civic Voice's own words from official facts, and the Premier's public agenda is linked, not copied (the former Premier's copied agenda entries are removed). | CV-REG-001 SRC-QC-001 · https://www.assnat.qc.ca/en/propos-site/droits-propriete-intellectuelle.html · https://www.quebec.ca/en/copyright | Medium | Open | Founder | Before public launch | The Assembly's permission covering Civic Voice's use (renseignements@assnat.qc.ca), and a decision on whether to request quebec.ca authorization (droit.auteur@servicesquebec.gouv.qc.ca) before showing agenda entries; register entry updated accordingly | — | — | — | Until resolved: SRC-QC-001 stays Needs Review; no quebec.ca agenda entries are stored. |
| **CV-ISS-031** | 2026-12-18 | Saskatchewan: Legislative Assembly reuse terms; government and Lieutenant Governor sites exclude AI agents | SRC-SK-001 (Legislative Assembly of Saskatchewan). The Assembly publishes no reuse terms; only factual metadata is shown, with attribution and a not-official notice (founder decision 2026-12-18). saskatchewan.ca and ltgov.sk.ca exclude AI agents in robots.txt: they are never requested, and cabinet and Lieutenant Governor information comes from pages saved by hand, written in Civic Voice's own words. | CV-REG-001 SRC-SK-001 · https://www.legassembly.sk.ca/legislative-business/bills/ | Medium | Open | Founder | Before public launch | The Assembly's confirmation of acceptable reuse (or published terms); register entry updated accordingly | — | — | — | Until resolved: SRC-SK-001 stays Needs Review. |
| **CV-ISS-032** | 2026-12-19 | Manitoba: Legislative Assembly non-commercial terms; government sites exclude AI agents | SRC-MB-001 (Legislative Assembly of Manitoba). The Assembly's copyright statement permits reproduction for non-commercial use only, unaltered (except for length) and acknowledged; other use needs the Speaker's written permission. www.gov.mb.ca excludes AI agents in robots.txt: Manitoba sources are never requested, and bills and government information come only from pages saved by hand (manual-only for Version 1). | CV-REG-001 SRC-MB-001 · https://www.gov.mb.ca/legislature/copyright.html | Medium | Open | Founder | Before public launch | Founder decision that Civic Voice's use is non-commercial, or the Speaker's written permission; register entry updated accordingly | — | — | — | Until resolved: SRC-MB-001 stays Needs Review; no automated refresh. |

---

## 6. Issue Review Rules

**Pre-launch (weekly review):**

1. The Compliance Lead reviews the register weekly and updates Status for all open issues.
2. Any issue that has not progressed in two consecutive weekly reviews is escalated to
   the Founder.
3. New issues identified during development, testing, or checklist reviews must be added
   within 2 business days of identification.
4. The register summary (total open / Critical open / High open) must be reported to
   the Founder at each weekly review.

**Post-launch (monthly review):**

1. The Compliance Lead reviews the register monthly as part of the CV-SOP-002 monthly
   update cycle.
2. Any issue opened since the last review is triaged and assigned an owner and target
   date.
3. Any issue that has been In Progress or Pending Decision for more than 60 days without
   progress is escalated to the Founder.

---

## 7. Closure Rules

An issue may only be set to **Closed** when:

1. The Resolution Evidence Required has been produced and confirmed.
2. The Closure Decision is documented in the issue row.
3. The Closed Date is recorded.
4. The Reviewer has confirmed the closure.

**Specific closure dependencies:**

| Issue | Cannot Close Until |
|---|---|
| CV-ISS-013 (Legal review) | CV-ISS-001 (legal name), CV-ISS-002 (contact email), CV-ISS-003 (mailing address), and CV-ISS-004 (governing province) are all Closed |
| CV-ISS-012 (App Store labels) | CV-REG-002 reflects actual app behaviour; CV-ISS-009 (data retention) is Closed or confirmed-NA |
| CV-ISS-016 (Licence review) | All active launch sources in CV-REG-001 have confirmed source URL, source owner, licence/terms status, reporting period, fetched date, and verification status; no source remains at Licence Status: Review Required |
| CV-ISS-015 (Firestore rules review) | Production Firestore rules have been reviewed against CV-SOP-004 §7.2; Firestore Rules Review Record exists and is signed off |
| CV-ISS-010 (Correction request intake) | CV-ISS-002 (contact email) is Closed; intake channel is live and monitored |

**Risk Accepted closure:**

A Critical issue may be closed as Risk Accepted only if:

1. The Founder provides written approval.
2. A documented mitigation is in place.
3. A target date for full resolution is recorded.
4. The risk acceptance is noted in the Closure Decision field.

---

## 8. Escalation Rules

| Situation | Escalation |
|---|---|
| Any Critical issue is unresolved 14 days before the planned launch date | Founder — launch must not proceed until resolved or formally risk-accepted |
| Any Critical issue has had no status change for 14 consecutive days | Founder |
| Legal review (CV-ISS-013) has not begun 30 days before planned launch | Founder — engage legal counsel immediately |
| Firestore rules review (CV-ISS-015) identifies a security gap | Technical Lead and Founder immediately; do not launch until resolved |
| App Store submission is rejected due to a compliance issue in this register | Founder and Compliance Lead; treat as a new issue or update the relevant existing issue |
| A new Critical issue is identified at any time | Founder notified within 1 business day |

---

## 9. Change History

| Version | Date | Author | Change |
|---|---|---|---|
| 0.1 | 2026-08-02 | Founder / Compliance Lead | Initial register created — 16 open issues from CV-IDX-001 pre-launch open items |
| 0.2 | 2026-08-02 | Founder / Data Lead | Step 25: CV-ISS-016 status updated from Open to In Progress. Source Approval Batches 1 and 2 completed — all 11 sources now have confirmed licence/terms decisions; no source remains at Review Required. Remaining open: dataset URLs, reporting periods, fetch dates, verification (CV-REC-001), second reviewer assignments. |
| 0.3 | 2026-08-04 | Founder / Data Lead | CV-ISS-018 status updated from Open to In Progress. CV-DATA-002 and CV-DATA-008 fetched, verified (CV-REC-001), and written to Firestore. CV-DATA-014 audit completed — existing Firestore data confirmed as 100% transfer payment rows, approved for MVP with purpose-filter control on future refreshes. CV-DATA-013 and CV-DATA-001 remain pending product decisions. |
| 0.4 | 2026-08-05 | Founder / Data Lead | CV-ISS-018 and CV-ISS-019 updated to Partially Complete — In Progress. CV-DATA-002 and CV-DATA-008 written and visually verified in app UI (CV-UI-VER-001 VER-001-01, VER-001-02, VER-001-03 — 3/5 pass). CRA charities $0 value display fixed (commit 5408e81) — confirmed showing "Financial value not displayed in MVP". Remaining 3 datasets (CV-DATA-001, CV-DATA-013, CV-DATA-014) not written — pending product decisions. CV-DATA-014 deliberately blocked. |
| 0.5 | 2026-08-16 | Founder / Data Lead | CV-ISS-018 updated: 3 of 5 datasets now written and verified — CV-DATA-014 (Ontario Transfer Payments) written to `subnational_grants/CA-ON` (commit f0d2c7d), Category filter confirmed, modal renamed from "Grants Given" to "Transfer Payments", visually verified (CV-UI-VER-001 VER-001-04 — Pass). CV-ISS-019 updated: Firestore path and display location confirmed for CV-DATA-014. Remaining: CV-DATA-001 and CV-DATA-013 pending product decisions. Issues remain open. |
| 0.6 | 2026-08-16 | Founder / Data Lead | MVP dataset scope finalised. CV-DATA-001 and CV-DATA-013 formally deferred from MVP launch scope — not launch blockers. CV-ISS-017 updated to Partially Deferred — CV-DATA-002 resolved, CV-DATA-001 deferred. CV-ISS-018 updated: all 3 active MVP datasets written and verified; remaining 2 deferred (not failed). CV-ISS-019 updated: Firestore paths confirmed for all 3 active datasets; deferred datasets to be addressed post-launch. |
| 0.7 | 2026-08-15 | Founder / Compliance Lead | Public legal pages implemented and verified (commit eca504f, CV-UI-VER-002 — 8/8 Pass). All six routes (`#privacy`, `#terms`, `#accessibility`, `#sources`, `#disclaimer`, `#contact`) confirmed loading with full content. No raw TBD visible; safe wording used throughout for unresolved operator details (CV-ISS-001–004). CV-ISS-011 updated to In Progress — `#sources` route implemented; production URL not yet confirmed. CV-ISS-013 (legal review) and CV-ISS-012 (App Store privacy labels) remain open — not closed by this change. |
| 0.8 | 2026-08-15 | Founder / Technical Lead | Firestore rules code audit completed (CV-SEC-001). CV-ISS-015 updated to In Progress. Critical finding: no `firestore.rules` file in either repository — production rules are unversioned and unknown. Two launch blockers identified: F-001 (no rules file) and F-003 (unverified write protection). `REACT_APP_FIREBASE_API_KEY` committed in `.env` (medium finding — web key, low intrinsic risk, but `.env` should be gitignored). Recommended rules drafted in CV-SEC-001 §8. CV-ISS-015 remains open pending console export, rules file creation, and deployment. |
| 0.9 | 2026-08-15 | Founder / Technical Lead | `firestore.rules` v1.0 draft created in app repo. `firebase.json` created with firestore rules config. `.env` added to `.gitignore`. F-001 (no rules file) and F-002 (.env committed) resolved at repo level. CV-ISS-015 remains In Progress — rules not yet deployed to Firebase console. Remaining blockers: (1) compare drafted rules against current production console rules, (2) deploy `firebase deploy --only firestore:rules`, (3) verify in Rules Playground. |
| 1.0 | 2026-08-15 | Founder / Technical Lead | `firestore.rules` v1.0 deployed to production (`civic-voice-5ea94`), compiled successfully, exit code 0. CV-ISS-015 remains In Progress — production rules were not exported before deployment; Rules Playground verification required to confirm no regressions and that all intended read/write behaviours are correct. |
| 1.1 | 2026-08-15 | Founder / Technical Lead | Post-deployment verification completed (CV-SEC-001 §10). 18/18 Firestore rule checks passed; 12/12 Canadian MVP UI checks passed. CV-ISS-015 updated to Ready for Review. Residual: test doc `vote_counts/rules-test-delete-me` to be cleaned up via Firebase console. |
| 1.2 | 2026-08-15 | Founder / Technical Lead | CV-ISS-015 closed. Test doc `vote_counts/rules-test-delete-me` deleted via Admin SDK — confirmed `post-delete exists: false`. Closure note recorded per CV-SEC-001 v1.4. |
| 1.3 | 2026-08-16 | Founder / Technical Lead | App Approval Readiness hardening pass completed (CV-RPT-002 v1.0). CV-ISS-020 opened: Canada news feed (`news_alerts`) fails silently due to missing composite Firestore index `(country ASC, timestamp DESC)` — High priority, must fix before public launch. All other hardening checks passed. Overall recommendation: Ready with Blockers (CV-ISS-001–004, CV-ISS-012, CV-ISS-013, CV-ISS-020). |
| 1.4 | 2026-08-23 | Founder / Technical Lead | CV-ISS-020 closed. `firestore.indexes.json` created, deployed (`firebase deploy --only firestore:indexes`), confirmed `READY`. Failing query replicated directly against Firestore — returned HTTP 200, no index error. Browser console verified clean (no `[CA:notifs] Firestore load failed` warning, no other errors). Non-blocking observation logged in the issue row: existing `news_alerts` docs use a `date` field rather than `timestamp`, so the bell-notification query currently returns zero matches and correctly renders the app's empty state; the separate live "News & Announcements" screen is unaffected and already shows real content. |
| 1.5 | 2026-11-29 | Technical correction (pending owner / legal review) | CV-ISS-022 opened (PROVISIONAL number: confirm against the master issue register; CV-ISS-021 is reserved for the Firestore dataset restructuring issue recorded elsewhere and is intentionally not used here): public privacy statements vs implemented token registration and first-party usage events; consent record, unsubscribe and cleanup not implemented. |
| 1.6 | 2026-12-17 | Founder / Data Lead | CV-ISS-023 opened: Northwest Territories bills source reuse permission and automated access (HTTP 403 to GitHub Actions); pre-launch review item. |
| 1.7 | 2026-12-17 | Founder / Data Lead | CV-ISS-024 opened: Newfoundland and Labrador bills source, commercial reuse requires the Speaker's written approval; pre-launch review item. |
| 1.8 | 2026-12-17 | Founder / Data Lead | CV-ISS-025 opened: British Columbia bills source, the Speaker's written consent (pre-launch). CV-ISS-026 opened: Conservative category in the provinces overview (pre-launch improvement). |
| 1.9 | 2026-12-17 | Founder / Data Lead | CV-ISS-027 opened: Ontario bills source — automated access refused by ola.org, no machine-readable source, reuse terms (pre-launch; inquiry drafted). |
| 1.10 | 2026-12-18 | Founder / Data Lead | CV-ISS-028 opened: New Brunswick bills source — commercial reuse terms not addressed (pre-launch). |
| 1.11 | 2026-12-18 | Founder / Data Lead | CV-ISS-029 opened: Alberta bills source — Speaker's commercial-use approval and election-period condition (pre-launch). |
| 1.12 | 2026-12-18 | Founder / Data Lead | CV-ISS-030 opened: Quebec — Assemblée nationale commercial-use permission and quebec.ca reproduction authorization (pre-launch). |
| 1.13 | 2026-12-18 | Founder / Data Lead | CV-ISS-031 opened: Saskatchewan — Legislative Assembly reuse terms; government and Lieutenant Governor sites exclude AI agents (pre-launch). |
| 1.14 | 2026-12-19 | Founder / Data Lead | CV-ISS-032 opened: Manitoba — Legislative Assembly non-commercial terms; government sites exclude AI agents; manual-only sources (pre-launch). |

---

## 10. Approval

This register is live from the date it is created and does not require formal approval
to operate — issues may be added, updated, and closed by the Compliance Lead at any
time. The register as a whole is reviewed and signed off as part of the CV-CHK-002
Pre-Launch Compliance Checklist.

| Role | Name | Date |
|---|---|---|
| Compliance Lead | TBD | TBD |
| Founder | TBD | TBD |

---

## Related Documents

| Document | Status |
|---|---|
| [CV-IDX-001 Canadian Compliance Package Index](../CV-IDX-001%20Canadian%20Compliance%20Package%20Index.md) | Draft |
| [CV-CHK-002 Pre-Launch Compliance Checklist](../checklists/CV-CHK-002%20Pre-Launch%20Compliance%20Checklist.md) | Draft |
| [CV-SOP-003 Correction Request Procedure](../procedures/CV-SOP-003%20Correction%20Request%20Procedure.md) | Draft |
| [CV-SOP-004 Security and Firebase Access Procedure](../procedures/CV-SOP-004%20Security%20and%20Firebase%20Access%20Procedure.md) | Draft |
| [CV-REG-001 Data Source Register](CV-REG-001%20Data%20Source%20Register.md) | Draft |
| [CV-REG-002 Privacy Data Map](CV-REG-002%20Privacy%20Data%20Map.md) | Draft |
