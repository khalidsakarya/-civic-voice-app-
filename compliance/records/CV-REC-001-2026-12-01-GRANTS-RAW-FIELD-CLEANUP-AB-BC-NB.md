# CV-REC-001 — Change Record: removal of raw/debug fields from the AB, BC and NB grants documents

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-01-GRANTS-RAW-FIELD-CLEANUP-AB-BC-NB |
| **Status** | Completed and verified |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy; privacy data minimisation |
| **Date** | 2026-12-01 |
| **Prepared By** | Targeted dry run, one guarded field-deletion run and independent read-back + founder approval |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Script** | `engine/canada-grants-raw-field-cleanup.cjs` |

## 1. Why

The first writes of the Alberta, British Columbia and New Brunswick grants documents (2026-08-23, 2026-08-24, 2026-09-07) stored the builders' diagnostic output next to the displayed data. `raw_first_rows` holds sample rows copied straight from the source files, which can include individuals' names, and `subnational_grants` is publicly readable. Nothing in the app, the Cloud Functions or the Firestore rules reads these fields.

## 2. What was removed (field names, counts and sizes only; the contents were not printed, logged, stored or copied anywhere)

| Document | `raw_first_rows` | `all_headers` | `warnings` |
|---|---|---|---|
| `subnational_grants/CA-AB` | 5 elements, 1,364 bytes | 9 elements, 109 bytes | 1 element, 225 bytes |
| `subnational_grants/CA-BC` | 5 elements, 312 bytes | 2 elements, 22 bytes | not present |
| `subnational_grants/CA-NB` | 5 elements, 781 bytes | 3 elements, 75 bytes | 0 elements, 2 bytes |

## 3. Method and verification

- A dry run listed exactly these fields and confirmed that the records (100 per document), recipients, amounts, `source_url`, `resource_url`, `data_source`, `licence`, `licence_note`, `reporting_period`, `fiscal_year`, `modal_label`, `verification_status`, `cv_data_id`, `fetched_at` and the other fields were not on the list.
- One run then deleted only those fields with **Firestore field deletion** (`FieldValue.delete()`, one `update()` per document, `lastUpdateTime` precondition). No document was replaced; no data was added.
- Before each update the script fingerprinted every other field; after it, it re-read the document and required the three fields to be absent and the fingerprints of the other fields and of `records` to be identical. All three documents passed.
- An independent read-back confirmed for each document: the three fields absent; 27 (AB), 25 (BC) and 24 (NB) fields remain; 100 records with an identical fingerprint; all other fields identical; `verification_status` unchanged (`CV-REC-001-2026-08-24-CV-DATA-AB-003`, `CV-REC-001-2026-08-23-CV-DATA-BC-003`, `CV-REC-001-2026-09-07-CV-DATA-NB-003`); `fetched_at` unchanged; labels "Grants", "Public Payments", "Public Payments" unchanged; no `data_refresh` block.
- The removed values were builder diagnostics that can be regenerated from the official sources; no backup copy was kept, deliberately, so that the personal information is not copied elsewhere.

## 4. Scope

No other document or field was touched (Nova Scotia, Quebec, Ontario and all other collections are unchanged). The original verification records for these three datasets remain valid and unchanged.
