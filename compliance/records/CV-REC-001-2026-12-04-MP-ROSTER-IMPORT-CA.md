# CV-REC-001 — Change Record: initial import of the official House of Commons roster

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-04-MP-ROSTER-IMPORT-CA |
| **Status** | Completed and verified (data). App display fix pending merge (see section 5). |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date** | 2026-12-04 |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Scripts** | `engine/canada-mp-roster-ingest.cjs` (read-only), `engine/canada-mp-roster-write.cjs` (guarded writer) |
| **Approved plan SHA-256** | `da3cb64155edee94ab24980af5e9411abc6bdf9dab87ab275a3cd20e93385f38` |

## 1. What was written
336 documents `members/ca-mp-<PersonId>` (create-only), one per sitting Member of Parliament in the House of Commons "Current Members" open dataset (`https://www.ourcommons.ca/members/en/search/xml`): official name, riding, province/territory, caucus, start date, status `sitting`, official member-page link, explicit `voteId`, and a "not an official version" note. No photographs, contact details or biographies. 343 seats; 7 vacant at the time (Quebec 3, Ontario 3, Saskatchewan 1).

## 2. Pre-write checks (all passed)
- Fresh roster download and read-only Admin comparison: plan hash equal to the approved hash; 336 creates, 0 updates, 0 unchanged, 0 conflicts, 0 rejected.
- Every existing MP vote identifier mapped: `ca-mp:ziad_aboultaif` (8 `citizen_votes`, 1 `vote_counts`) -> `ca-mp-89156`; none unmapped.
- Writer dry run on the approved plan: create 336, update 0, unchanged 0. The writer re-downloaded the roster at apply time and found it unchanged.

## 3. Result
Writer output: "Applied: 336 document(s) written. No document was deleted." Executed once.

## 4. Independent read-back
- The app's query (`jurisdiction == 'CA'` and `officialSource == 'ourcommons'`) returns 336 documents; 0 missing and 0 field mismatches against the approved plan; 336 unique `voteId`s; no photo fields; every `sourceUrl` is the official member page.
- Canadian member documents: 396 = 336 official + 60 legacy. The 60 legacy documents have the same ids and unchanged update times (not modified).
- Votes unchanged: `vote_counts` holds only `ca-mp:ziad_aboultaif` (last update 2026-04-12); `citizen_votes` still 9 records (`ca-mp:ziad_aboultaif` 8, `test-pol-001` 1).
- `voteId`s preserved from legacy records: Amanpreet Gill (`ca-mp:amanpreet_s_gill`) and Jasraj Hallan (`ca-mp:jasraj_singh_hallan`).

## 5. App display
After the import, the production House of Commons screen still showed "roster temporarily unavailable" because of a client bug (the roster was filtered twice). The fix is on branch `fix/ca-mp-roster-display` and awaits merge. The data is correct.

## 6. Reuse terms (pending)
The House of Commons open-data page lists the dataset as open data but names no licence; the site's copyright notice says permission may be sought. A clarification request has been drafted (`docs/mp-roster-licence-request.md`) and is **pending**. Until it is answered: no photographs, no content beyond the factual fields above, and no commercial features.
