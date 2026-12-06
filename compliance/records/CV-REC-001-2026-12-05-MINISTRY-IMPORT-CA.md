# CV-REC-001 — Change Record: initial import of the official federal ministry (Prime Minister, Cabinet, Secretaries of State)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-05-MINISTRY-IMPORT-CA |
| **Status** | Completed and verified (data). Cabinet display **not activated**; security rule **not deployed** (see section 6). |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Sources** | SRC-FED-010: House of Commons, Current Ministry XML; SRC-FED-011: Office of the Prime Minister, Cabinet and Secretaries of State pages (CV-REG-001) |
| **Date** | 2026-12-05; written 23:16:00.662 to 23:16:03.784 UTC |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Scripts** | `engine/canada-ministry-ingest.cjs` (read-only), `engine/canada-ministry-write.cjs` (guarded writer: create or merge into official ministry records only; no deletes) |
| **Approved and applied plan SHA-256** | `b674c0ddf2452ef23c896df3b7fffb7738b1508acd56af764c4faa8337e2fde2` |
| **Plan evidence** | `compliance/records/evidence/CV-REC-001-2026-12-05-MINISTRY-plan-manifest.txt`: 38 `{document id}:{fingerprint}` lines; its SHA-256 is the plan hash (method in section 7) |
| **Runbook** | `docs/ministry-roster-activation.md` (steps 1–5 completed by this record) |

## 1. What was written
38 documents `ministers/ca-min-<PersonId>`, create-only, in a new collection. `PersonId` is the House of Commons id, the same one used by `members/ca-mp-<PersonId>`.

- **Membership:** 28 Cabinet members (the Prime Minister and 27 ministers) and 10 Secretaries of State.
- **Fields (24, all from the three official sources, no AI):**
  - `id`, `jurisdiction`, `officialSource: 'ourcommons-ministry'`, `personId`, `memberId`;
  - name fields (`name`, `firstName`, `lastName` from the House; `pmListedName` verbatim from pm.gc.ca), `honorific`, `province`;
  - `role`, `inCabinet`, `title` (pm.gc.ca, displayed), `titleHoc` (House), `precedence`, `hocOrder`, `titleStart`, `status`;
  - `sourceUrl` (official House member page), `pmSourceUrl`, `data_source`, `data_source_retrieved_at`, `last_updated`.
- **Not stored:** vote ids, departments, photographs, biographies or contact details.
- **One title warning, not a rejection:** for Dominic LeBlanc (PersonId 1813), the House title "Minister of Internal Trade" is not contained in the longer pm.gc.ca title. Both are stored; pm.gc.ca is displayed. The independent source check reported the same single difference.

## 2. Approval and pre-write checks
- **Approval:** Founder approval of this exact plan hash ("CIVIC VOICE CANADA — OFFICIAL FEDERAL MINISTRY IMPORT APPROVED", 2026-12-05), for 38 creates and no updates, departures, deletions, conflicts, new vote ids, rule deployment or display activation.
- **Reviews:** the approved review (retrieved 23:01:38 UTC) and a fresh read-only review at 23:14:18 UTC, immediately before the write, gave the same hash. The fresh review matched the approved one in 836 non-timestamp fields.
- **Independent source check (23:14:23 UTC):** all three sources re-downloaded and validated separately from the importer: 38 House entries, 28 Cabinet cards, 10 Secretary of State cards; 0 problems.
- **Review results:** 38 creates, 0 updates, 0 unchanged, 0 conflicts, 0 departures, 0 rejected, 1 warning (above).
- **Vote identifiers:** 0 new. The Prime Minister's office vote stays `ca-pm` (7 citizen votes); no minister-like vote id existed.
- **Writer dry run:** project verified, plan hash confirmed, **create 38, update 0, departures 0, unchanged 0**. "Dry run: nothing was written."
- **At apply time:** the writer re-downloaded all three sources and found them unchanged.

## 3. Result
Writer output: "Applied: 38 document(s) written. No document was deleted." Executed once.

## 4. Independent read-back (read-only, separate from the writer)
- 2026-12-06 00:22 UTC. Each of the 38 documents read by id has the plan's field set and values: **38/38 exact matches, 912 fields compared, 0 differences**.
- **Groups:** 28 Cabinet (1 Prime Minister, 27 ministers) and 10 Secretaries of State. No vote fields.
- The app's query (`jurisdiction == 'CA'`, official source) counts 38.
- Re-running the read-only ingestion afterwards (2026-12-06 15:33 UTC) gave **0 creates, 0 updates, 38 unchanged, 0 conflicts, 0 departures, 0 rejected**, with the same plan hash and the same single warning.

## 5. Preservation
- A per-document snapshot (update time and content hash, no field values stored) was taken at 23:15:02 UTC, before the write.
- The protected collections were re-read in full after the write and compared document by document: on 2026-12-06 at 00:22 UTC (`department_heads`) and at 15:33 UTC (the others).

| Collection | Before | After | Changed or removed |
|---|---|---|---|
| `department_heads` (40 Canadian legacy records, kept unchanged) | 225 | 225 | 0 |
| `members` | 508 | 508 | 0 |
| `bills` | 357 | 357 | 0 |
| `vote_counts` | 2 | 2 | 0 |
| `citizen_votes` | 19 | 19 | 0 |
| `votes`, `news_votes` | 59, 1 | 59, 1 | 0 |
| `leader_profile_data` | 13 | 13 | 0 |
| `term_information`, `subnational_bills` | 0, 0 | 0, 0 | 0 |

- **All 62 collections were counted** (`count()`). The counts were unchanged except:
  - `ministers` (absent → 38);
  - `user_events` (2,679 → 2,695), the app's own usage events, written by the live app over the following day. The writer only addresses `ministers/ca-min-*`.
- **Large collections** (for example `member_votes`) were checked by count only, to stay within the free-tier read quota.
- **Quota:** the before-snapshot (about 21k reads) exhausted the day's free-tier read quota at about 23:17 UTC. Verification was completed after the reset with targeted reads, about 1,830 in total: 265 for the read-back and `department_heads`, about 1,130 for the remaining collections and counts, and about 435 for the re-run.

## 6. App display and security rule
- `CA_CABINET_ACTIVATION` remains `'pending'`. The Prime Minister screen still shows "Cabinet roster pending official data" and makes no `ministers` read.
- **The rule:** the read-only `ministers` rule (`docs/firestore-rules-proposal/ministers/`) is **not deployed**, so the default-deny rule still refuses every client read of `ministers`.
- **Next steps, each needing separate approval:** deploying the rule (runbook step 6), then activating the display in a one-line PR (step 7).
- The legacy Canadian `department_heads` records stay in Firestore unchanged, and the app no longer reads them.

## 7. Plan manifest
- **File:** `compliance/records/evidence/CV-REC-001-2026-12-05-MINISTRY-plan-manifest.txt`, 38 lines `{document id}:{SHA-256 fingerprint}` (sorted, LF, no trailing newline).
- **Hash check:** the plan has no departures, so the plan hash is the SHA-256 of exactly this text. `sha256sum` of the file must print `b674c0ddf2452ef23c896df3b7fffb7738b1508acd56af764c4faa8337e2fde2`.
- **Fingerprint:** `fingerprint()` in `engine/lib/legisinfo.cjs`, used through `engine/lib/ministry-roster.cjs`. It is the SHA-256 of the document's JSON with sorted keys, without `last_updated`, `fetched_at` and `data_source_retrieved_at`.
- **Not committed:** the full plan, the review packages and the snapshots. The manifest and the official sources reproduce the plan, and the snapshots contain document ids from voting collections.

## 8. Reuse terms (pending)
- **House of Commons:** the Parliament of Canada website terms apply; OGL-Canada does not. A written reuse clarification is **pending** (`docs/mp-roster-licence-request.md` covers this dataset too).
- **pm.gc.ca:** non-commercial reproduction is allowed under the Important Notices with due diligence on accuracy, attribution to the Office of the Prime Minister, and no claim of an official version or of affiliation. No photographs or government symbols are used.
- **Until the clarification is answered:** factual fields only; no photographs, biographies or contact details; a link to each member's official House page; no commercial features.
