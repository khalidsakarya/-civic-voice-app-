# Official federal ministry (Prime Minister, Cabinet, Secretaries of State): import and staged activation

This document covers the pipeline that replaces the obsolete Canadian `department_heads` records on the Prime Minister screen. It is a runbook: every production step needs the Founder's separate approval. The import needs approval of the exact plan SHA-256; the security rule needs its own deployment approval.

## Current state (this release)
- `src/utils/canadianCabinet.js` sets `CA_CABINET_ACTIVATION = 'pending'`.
- The Prime Minister screen's "Cabinet Members" section shows "Cabinet roster pending official data", with links to https://www.pm.gc.ca/en/cabinet and https://www.pm.gc.ca/en/secretaries-state.
  - No Firestore read is made for the cabinet.
  - The app no longer reads the Canadian `department_heads` records (40 documents, including two former ministers). They stay in Firestore unchanged; US, UK and Australian `department_heads` reads are unchanged.
  - The misleading "Live" badge is gone.
- PM header: the House of Commons official name ("Mark Carney"), and the riding, province, party and term start from the `term_information` record (sourced from the House member profile). The hard-coded "Mark J. Carney", "Ottawa, ON" and the "Former Bank of Canada & Bank of England Governor" biography line are removed. A missing field is omitted, never filled with a default.
- Senior advisors: names and titles stay; the stored biographies are hidden (`CA_QUARANTINE.seniorAdvisorBios`). The record is unchanged.
- Votes: unchanged. The Prime Minister's office vote stays `ca-pm`; MP votes keep their `ca-mp:...` ids. Ministers get no vote id and the cabinet list has no vote buttons.

## Sources
| Source | Used for |
|---|---|
| House of Commons "Current Ministry" XML, https://www.ourcommons.ca/members/en/ministries/xml | identity (House PersonId, the same id as `members/ca-mp-<PersonId>`), official names, honorific, province, the House title and its start date |
| Office of the Prime Minister, Cabinet, https://www.pm.gc.ca/en/cabinet | cabinet membership, full official titles (the House lists one title per person), order of precedence |
| Office of the Prime Minister, Secretaries of State, https://www.pm.gc.ca/en/secretaries-state | Secretaries of State (members of the ministry, not of Cabinet), titles and order |

The House feed orders the Cabinet alphabetically after the Prime Minister. The display order is the order on the pm.gc.ca pages; the House order is stored as `hocOrder` for reference.

## Pipeline
| Step | Script | Writes |
|---|---|---|
| Read-only review | `node engine/canada-ministry-ingest.cjs --report-dir=<dir>` | review package only (read-only Admin reads, project guard first) |
| Dry run | `node engine/canada-ministry-write.cjs --plan=<dir>/ministry-proposed-docs.json` | nothing |
| Apply (approved plan only) | `node engine/canada-ministry-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>` | `ministers/ca-min-<PersonId>` only |

- **Document id:** `ministers/ca-min-<PersonId>`.
- **Fields:**
  - `id`, `jurisdiction`, `officialSource: 'ourcommons-ministry'`, `personId`, `memberId` (`ca-mp-<PersonId>`);
  - `name`, `firstName`, `lastName` (House), `pmListedName` (pm.gc.ca, verbatim), `honorific`, `province`;
  - `role` (`prime_minister` / `minister` / `secretary_of_state`), `inCabinet`;
  - `title` (pm.gc.ca, displayed), `titleHoc` (House, kept for comparison), `precedence` (pm.gc.ca order within Cabinet or Secretaries of State), `hocOrder`, `titleStart`;
  - `status`, `sourceUrl` (official House member page), `pmSourceUrl`, `data_source`, `data_source_retrieved_at`, `last_updated`.
  - No vote id, departments, photographs, biographies or contact details (the validator refuses them).
- **The whole run is refused if any of these hold:**
  - a source is not the expected document, lists nobody, or a card has other than one name and one role, or is not marked published;
  - the House feed and the two pm.gc.ca pages do not list exactly the same people (matched on first given name and last surname word, accents ignored);
  - someone appears twice, on both pm.gc.ca pages, or with an end date;
  - the House order is not 1..N, there is not exactly one Prime Minister, or the Prime Minister is not first on both sources;
  - a Secretaries of State page entry is not a "Secretary of State (...)" title;
  - the ministry has fewer than 20 or more than 70 people, or the Cabinet page fewer than 15.
- **A person is rejected** if the sources disagree about them (for example a Secretary of State title that differs between the House and pm.gc.ca). A Cabinet title that does not contain the House title is a **warning**: both titles are stored, so the plan hash covers them.
- **The read-only comparison also reports:** conflicts (an existing non-official document, a different personId, or an official MP record with a different name for the same PersonId), MP records that are missing or not sitting (warnings), legacy Canadian `department_heads` entries not in the official ministry, and vote identifiers.
- **Ministers who leave are never deleted.** The plan proposes only `status: 'former'`.
- **Writer safeguards:** project guard before the first read; create, or merge into official ministry records only; aborts before any write on a non-official document or a different personId; refuses an edited plan, a plan with rejections or conflicts, or an incomplete ministry; re-downloads all three sources and refuses if anything changed since the review; never deletes; touches no other collection.

## Proposed security rule (NOT deployed)
`docs/firestore-rules-proposal/ministers/firestore.rules.ministers-proposed` is the deployed `firestore.rules` (1.1) plus one block:

```
match /ministers/{docId} {
  allow read:  if resource.data.jurisdiction == 'CA' && resource.data.officialSource == 'ourcommons-ministry';
  allow write: if false;
}
```

`firestore.rules` and `firebase.json` are not changed. Until the rule is deployed, the default-deny rule refuses every client read of `ministers`; that is why the display must stay pending until both the import and the rule are live. Tests: `npm run test:rules:ministers` (Firebase emulator, Java 21+; 39 checks, mutation-checked) and the rule-file integrity check in `engine/test-ministry-roster.cjs` (CI).

## Activation steps (each needs separate approval)
1. **Review.** Run the read-only ingestion. Review `ministry-run-summary.md` and `ministry-comparison.json`. Reviewed on 2026-12-05: 38 creates (Cabinet 28: Prime Minister 1, ministers 27; Secretaries of State 10), 0 updates, 0 conflicts, 0 departures, 0 rejected, 1 warning (LeBlanc's House title), 0 new vote ids.
2. **Approve the import.** The Founder approves the exact plan SHA-256.
3. **Dry run, then apply once.** The dry-run hash and counts must equal the approved review; otherwise stop. Then run with `--apply --approved-plan-sha256=<hash>`.
4. **Verify (read-only).** The `ministers` documents equal the plan field for field; no other collection changed (`department_heads`, `members`, `vote_counts`, `citizen_votes`); a re-run reports 0 creates and 0 updates.
5. **Change record.** A CV-REC-001 record with the plan manifest under `compliance/records/evidence/`, and CV-REG-001 entries for the two sources.
6. **Approve and deploy the rule.** Copy the proposal into `firestore.rules` (banner updated), `npm run test:rules:ministers` green, `firebase deploy --only firestore:rules`. Keep the previous file for rollback.
7. **Activate the display.** A separate PR that changes only `CA_CABINET_ACTIVATION` to `'official'` and the test asserting `'pending'`. Then check both Vercel projects serve the commit and the PM screen lists Cabinet (28) and Secretaries of State (10) with official titles, House profile links and the source line.
8. **Rollback** if needed: set `CA_CABINET_ACTIVATION` back to `'pending'`. No data change is needed.

## Reproduction terms and attribution
- **House of Commons (Current Ministry XML):** the same position as the MP roster. The Parliament Important Notices name no licence ("permission to reproduce … may be sought from the appropriate source"; reproduction of proceedings excludes commercial use). Only factual fields are stored, each record links to the official member page, and a "not an official version" note is shown. **A written reuse clarification is pending**; `docs/mp-roster-licence-request.md` now covers this dataset too.
- **pm.gc.ca (Important Notices):** non-commercial reproduction is allowed without permission if the reproducer exercises due diligence on accuracy, identifies the Office of the Prime Minister as the author with the complete title where available, and does not present the copy as an official version or as made with the Office's affiliation or endorsement. Commercial reproduction is prohibited without written permission from the Privy Council Office. Government symbols (Canada wordmark, Arms, flag symbol) may not be reproduced; photographs are Crown copyright. No photographs or symbols are used; the engine fixtures exclude photo markup.
- **Attribution shown with the official list:** "Source: House of Commons of Canada, Current Ministry (ourcommons.ca); titles: Office of the Prime Minister, Cabinet and Secretaries of State (pm.gc.ca), retrieved [date]. Not an official version."
- **No commercial features** while the House clarification is pending.

## Not covered (separate decisions)
- The Prime Minister header badge still reads "24th Prime Minister" (a hard-coded fallback). It is accurate but not confirmed by the sources above; the federal hub card shows "24th PM · Mark Carney" too.
- Parliamentary secretaries (a separate official House feed; not ministers).
- Retiring the legacy engine's Canadian `department_heads` writer (`civic-voice-engine`, weekly scheduler); it is not scheduled anywhere today, and the app no longer reads its output for Canada.
- Other PM-screen sections (Recent Activity includes openparliament.ca items; Expenses shows only 2025-03-14 to 2025-03-31).
