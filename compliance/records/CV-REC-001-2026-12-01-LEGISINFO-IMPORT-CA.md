# CV-REC-001 — Change Record: initial import of the official LEGISinfo bills (45th Parliament, 1st session)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA |
| **Status** | Completed and verified. Documented retrospectively on 2026-12-05 from the run evidence; the import was not repeated. |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Source** | SRC-FED-008: LEGISinfo, Library of Parliament / Parliament of Canada (CV-REG-001) |
| **Date** | Approved 2026-12-01; written 2026-12-02 01:47 UTC (2026-12-01 20:47 Eastern) |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Scripts** | `engine/canada-legisinfo-ingest.cjs` (read-only), `engine/canada-legisinfo-write.cjs` (guarded writer) |
| **Approved plan SHA-256** | `efbc20bd23da20e6566b7076611bc1ebebfaf3791d15e9f1f4cd2ab9a28438f3` |
| **Plan evidence** | `compliance/records/evidence/CV-REC-001-2026-12-01-LEGISINFO-plan-manifest.txt` (see section 6) |

## 1. What was written
205 documents `bills/legisinfo-45-1-{c or s}-{number}`, create-only, one per bill in the official LEGISinfo feed for session 45-1 (`https://www.parl.ca/legisinfo/en/bills/json?parlsession=45-1`, with each bill's record at `https://www.parl.ca/legisinfo/en/bill/45-1/{number}/json`). The plan's source data was retrieved at 2026-12-02 01:42:46 UTC.

Fields are copied or mechanically derived from LEGISinfo, with no AI: bill number, parliament and session, short and long titles, official status, deterministic status category, latest completed stage, bill type, originating chamber, sponsor (name, constituency, title), first-reading date, latest recorded stage date, royal assent date, summary availability flag, and the official bill page (`url` / `sourceUrl`). No summaries, arguments, impact scores or predictions are stored. Each document carries `officialSource: 'legisinfo'`.

## 2. Approval and pre-write checks
- Founder approval of the exact plan hash above: "CIVIC VOICE CANADA — LEGISINFO INITIAL IMPORT APPROVED" (2026-12-01).
- Read-only run before approval: 205 official bills, 205 valid, **0 rejected, 0 warnings**. Comparison: **205 creates, 0 updates, 0 unchanged, 0 id conflicts**. Proposed vote identifiers (`ca-bill:legisinfo…`) collided with 0 existing vote ids.
- Plan file checks: every document re-validated; the recorded hash equals the recomputed hash; no generated or unexpected fields (all fields from the allowed list); all `officialSource: 'legisinfo'`; all source links `https://www.parl.ca/legisinfo/en/bill/45-1/…`; every bill had a sponsor and a first-reading date.
- Writer dry run on the approved plan: project verified (`civic-voice-5ea94`), plan hash confirmed, **create 205, update 0, unchanged 0**.

## 3. Result
Writer output: "Applied: 205 document(s) written. No document was deleted." Executed once.

## 4. Read-back (2026-12-02, independent of the writer)
- The app's query (`country == 'CA'` and `officialSource == 'legisinfo'`) returned **205** documents: 0 missing, **0 field mismatches** against the plan (volatile timestamps excluded), 0 extra.
- Status categories: 98 in progress, 34 royal assent, 57 outside the order of precedence, 16 ended.
- Samples:
  - **C-5**, One Canadian Economy Act: Royal assent received; sponsor Dominic LeBlanc; first reading 2025-06-06; royal assent 2025-06-26.
  - **C-15**, Budget 2025 Implementation Act, No. 1: Royal assent received; sponsor François-Philippe Champagne; first reading 2025-11-18; royal assent 2026-03-26.
  - Both matched the live LEGISinfo feed.
- Re-running the read-only ingestion afterwards gave **0 creates, 0 updates, 205 unchanged**, with the same plan hash.

## 5. Preservation
- Canadian bill documents after the write: **236** = 205 official + 10 seeded `ca-bill-*` + 21 legacy records. The seeded and legacy documents were not modified (the seeded C-15 still held its original title). They are hidden from the public by the client filter and by the Firestore rules deployed on 2026-12-02 (ruleset `4f05b8f5-c2bc-4541-9b66-7bbc72864f30`).
- Votes: no `vote_counts` or `citizen_votes` document was read or written by the writer; `vote_counts` held only `ca-mp:ziad_aboultaif`.

## 6. Evidence re-checked on 2026-12-05 (read-only)
- **205** documents with `officialSource == 'legisinfo'`.
- Firestore creation times **2026-12-02 01:47:28.640 UTC to 01:47:44.413 UTC**, with no later update (last update time 01:47:44.413 UTC).
- All 205 documents are field-for-field identical (fingerprint) to the approved plan.
- **Plan manifest:** `compliance/records/evidence/CV-REC-001-2026-12-01-LEGISINFO-plan-manifest.txt` holds 205 lines `{document id}:{SHA-256 fingerprint}` (sorted, LF, no trailing newline). The plan hash is the SHA-256 of exactly this text, so `sha256sum` of the file must print `efbc20bd23da20e6566b7076611bc1ebebfaf3791d15e9f1f4cd2ab9a28438f3`. A document's fingerprint is `fingerprint()` in `engine/lib/legisinfo.cjs`: SHA-256 of the document's JSON with sorted keys, without `last_updated`, `fetched_at` and `data_source_retrieved_at`. The full 205-document plan is not committed: it is public data that the manifest and the official feed reproduce, and it contains no credentials.

## 7. After the import
The weekly read-only freshness check (first run 2026-12-05) found 2 new bills and 16 status updates in LEGISinfo since this import. They are **not applied**; applying them is a separate, approval-gated plan.

## 8. Reuse terms
Parliament of Canada website terms apply: content is covered by the Copyright Act, and permission may be sought. LEGISinfo is listed among the House of Commons Open Data datasets.
- **In place today:** every bill links to its official LEGISinfo page, and the site shows its non-affiliation statement.
- **Open requirement:** an explicit "Source: LEGISinfo … not an official version" label on the bills screens (CV-REG-001, SRC-FED-008).

A reuse clarification is pending together with the House of Commons roster request (`docs/mp-roster-licence-request.md`).
