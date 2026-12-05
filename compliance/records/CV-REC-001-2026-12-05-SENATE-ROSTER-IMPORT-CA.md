# CV-REC-001 — Change Record: initial import of the official Senate of Canada roster

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-05-SENATE-ROSTER-IMPORT-CA |
| **Status** | Completed and verified (data). Senate display **not activated** (see section 6). |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Source** | SRC-FED-009: Senate of Canada, senators list (CV-REG-001) |
| **Date** | 2026-12-05; written 05:04:59.744 to 05:05:06.412 UTC |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Scripts** | `engine/canada-senate-roster-ingest.cjs` (read-only), `engine/canada-senate-roster-write.cjs` (guarded writer: create or merge into official Senate records only; no deletes) |
| **Approved and applied plan SHA-256** | `6d6ca036f92b1117b02e48177758672c0656dbb31a7aba6fa87626a857831b01` |
| **Plan evidence** | `compliance/records/evidence/CV-REC-001-2026-12-05-SENATE-ROSTER-plan-manifest.txt`: 92 `{document id}:{fingerprint}` lines; its SHA-256 is the plan hash (method in section 7) |
| **Runbook** | `docs/senate-roster-activation.md` (steps 1–6 completed by this record) |

## 1. What was written
92 documents `members/ca-sen-<senatorId>`, create-only, one per sitting senator on the official list. That list is loaded by https://sencanada.ca/en/senators/ from `https://sencanada.ca/umbraco/surface/SenatorsAjax/GetSenators?displayFor=senatorslist&Lang=en`. The Senate's numeric `senatorId` was read from each senator's official page, `https://sencanada.ca/en/senators/<slug>/`.

- **Fields (24, all from the official list or page, no AI):**
  - `id`, `jurisdiction`, `chamber`, `officialSource: 'sencanada'`, `senatorId`, `slug`;
  - name fields (`name`, `firstName`, `lastName`, `sortName`, `postNominal`);
  - `province`, `provinceCode`, `affiliation`, `affiliationName`;
  - `nominationDate`, `retirementDate`, `advisedBy`, `status: 'sitting'`;
  - `sourceUrl` (the official senator page), `voteId` (`ca-senator:<senatorId>`);
  - `data_source` (with a "not an official version" note), `data_source_retrieved_at`, `last_updated`.
- **Not stored:** photographs, biographies, contact details or gender.
- **Roster:** 105 seats; 92 sitting, 13 vacant (ON 3, QC 4, SK 2, NS 1, MB 1, BC 1, NL 1).
- **Groups:** ISG 37, PSG 17, CSG 15, C 13, GRO 5, Non-affiliated 5.

## 2. Approval and pre-write checks
- **Approval:** Founder approval of this exact plan hash ("CIVIC VOICE CANADA — PRODUCTION SENATE IMPORT APPROVED", 2026-12-05), for 92 creates and no updates, departures, deletions or display activation.
- **Reviews:** three read-only reviews gave the same hash:
  - 2026-12-05 03:48 UTC (2026-12-04 Eastern);
  - 04:17 UTC (the approved review);
  - 05:02:36 UTC, immediately before the write.
- **Fresh review against the approved review:** identical in every field except the retrieval timestamps.
- **Fresh review results:** 92 creates, 0 updates, 0 unchanged, 0 conflicts, 0 departures, 0 rejected, 0 warnings.
- **Vote identifiers:** 0 collisions; no `ca-senator` vote existed (`vote_counts` and `citizen_votes` checked).
- **Identifiers:** 92 unique document ids and `voteId`s, each `ca-sen-<senatorId>` / `ca-senator:<senatorId>`.
- **Writer dry run:** project verified, plan hash confirmed, **create 92, update 0, departures 0, unchanged 0**.
- **At apply time:** the writer re-downloaded the official list and found it unchanged.

## 3. Result
Writer output: "Applied: 92 document(s) written. No document was deleted." Executed once.

## 4. Independent read-back (read-only, separate from the writer)
- The query `officialSource == 'sencanada'` returns exactly the plan's 92 ids.
- Each document read by id has the plan's field set and values: **92/92 exact matches, 2,208 fields compared, 0 differences**.
- Firestore creation times are 05:04:59.744 to 05:05:06.412 UTC, with no later update.
- Re-running the read-only ingestion afterwards gave **0 creates, 0 updates, 92 unchanged**, with the same plan hash.

## 5. Preservation
Per-document snapshots (update time and content hash, no field values stored) were taken at 05:03:27 UTC before the write and 05:05:13 UTC after it.

| Collection | Before | After | Changed or removed |
|---|---|---|---|
| `members` (336 official MPs, 60 legacy Canadian members, 20 other) | 416 | 508 (only the 92 plan ids added) | 0 |
| `bills` (official LEGISinfo, seeded and legacy) | 357 | 357 | 0 |
| `vote_counts` | 2 | 2 | 0 |
| `citizen_votes` | 19 | 19 | 0 |
| `votes`, `news_votes` | 59, 1 | 59, 1 | 0 |

- **All 61 collections:** document counts unchanged except `members` (416 → 508).
- **Legacy senator panel records:** this includes `member_votes`, `member_attendance`, `member_bios`, `member_committees` and `member_expenses`. They are unchanged in number, and the writer only addresses `members/ca-sen-*`.
- **Canadian member documents:** 488 = 92 Senate + 336 House of Commons + 60 legacy.

## 6. App display
- `CA_SENATE_ACTIVATION` remains `'pending'`. The Senate screens still show "Senate roster pending official data" and make no Senate roster read.
- Activating the display is a separate, approval-gated one-line PR (runbook step 7).

## 7. Plan manifest
- **File:** `compliance/records/evidence/CV-REC-001-2026-12-05-SENATE-ROSTER-plan-manifest.txt`, 92 lines `{document id}:{SHA-256 fingerprint}` (sorted, LF, no trailing newline).
- **Hash check:** the plan hash is the SHA-256 of exactly this text, so `sha256sum` of the file must print `6d6ca036f92b1117b02e48177758672c0656dbb31a7aba6fa87626a857831b01`.
- **Fingerprint:** `fingerprint()` in `engine/lib/legisinfo.cjs`, shared by `engine/lib/senate-roster.cjs`: the SHA-256 of the document's JSON with sorted keys, without `last_updated`, `fetched_at` and `data_source_retrieved_at`.
- **Not committed:** the full plan, the review packages and the snapshots. The manifest and the official list reproduce the plan, and the snapshots contain document ids from voting collections.

## 8. Reuse terms (pending)
- **Terms:** Parliament of Canada website terms and the Senate's Permission to Reproduce (https://sencanada.ca/en/important-notices/permission-regarding-reproduction/) apply. OGL-Canada does not apply.
- **Clarification:** a written reuse clarification from the Senate of Canada is **pending**.
- **Until it is answered:** factual roster fields only; no photographs, biographies or contact details; a link to each senator's official page; no commercial features.
