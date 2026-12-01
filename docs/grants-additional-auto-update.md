# Automatic grants and payments updates: Alberta, British Columbia, New Brunswick

A second GitHub Actions workflow (`.github/workflows/grants-additional-update.yml`) checks the official sources of the three payee-level datasets monthly and refreshes them. It reuses the grants runner built for Nova Scotia and Quebec (`engine/lib/subnational-grants-write.cjs`, `engine/lib/grants-update-checks.cjs`) through `engine/canada-grants-additional-update.cjs` and the target definitions in `engine/lib/grants-additional-targets.cjs`. The Nova Scotia / Quebec workflow and the unemployment workflow are **unchanged** and keep their own gates. **Nothing runs on a schedule until you enable it (step 3 below).**

## The three datasets (labels and structure preserved)

| | CA-AB | CA-BC | CA-NB |
|---|---|---|---|
| Label | **Grants** | **Public Payments** | **Public Payments** |
| Source | Alberta grant payments disclosure (`open.alberta.ca`, package `faef5592-...`, `tbf-grants-disclosure-YYYY-YY.csv`) | BC Data Catalogue, "CRF Detailed Schedules of Payments - Other Supplier Payments" (`fyeNN-other-suppliers.csv`) | gnb.socrata.com, "YYYY - Combined Supplier and Grant Payments" |
| Fiscal-year form | `2025 - 2026` | `FYE 2026 - Suppliers to BC Government` | `2025` (calendar year) |
| Cadence | annual per fiscal year (2025-26 file published 2026-04) | annual, August to September | annual |
| Firestore | `subnational_grants/CA-AB` | `subnational_grants/CA-BC` | `subnational_grants/CA-NB` |

## What it does

- **When:** the 10th and 11th of each month at 15:00 UTC (an hour after the NS/QC workflow; the second day is a retry). These sources change about once a year, so most runs find nothing new and skip.
- **For each dataset:** fetch and build the document (**up to 3 bounded attempts for transient failures**: network drops, timeouts, HTTP 429/5xx; validation and guard errors are never retried), **validate** it, compare it with the stored document, then:
  - a later fiscal year that looks complete: merge-write;
  - same fiscal year with any data field different (a revision): merge-write;
  - identical: skip, nothing written;
  - suspicious, incomplete, older, mismatched or missing baseline: **refuse**, keep the last good snapshot, report an error.
- **Strict official-source identification (before any write):** the official host; the pinned dataset identity (Alberta package id and file-name pattern, the BC dataset page and package id, the NB Socrata dataset and its "Combined Supplier and Grant Payments" title); the licence; and the **fiscal year must match the source file** (for example `fye26` with `FYE 2026`, `2025-26` with `2025 - 2026`). A search that lands on a different dataset or year is refused.
- **Other validation:** the approved label; fiscal-year form and not in the future; 50 to 100 records; entry counts above a minimum (Alberta 10,000 groups; BC and NB 1,000 rows); positive amounts, sorted, no duplicates; totals match the records and sit in a plausible range; only the approved record fields (Alberta also keeps its `installmentCount`); Alberta's aggregation check and BC's excluded-accounting-categories check; no email, phone or postal code in any record.
- **Suspicious or incomplete:** a **new fiscal year** is adopted only if its total is within 0.5x to 2x (BC) or 0.4x to 2.5x (AB, NB) of the stored year; a **revision** of the stored year only within 0.8x to 1.25x; and the number of entries and records must stay above half of the stored count.
- **On failure:** that dataset keeps its last good snapshot, the run turns red, the other datasets still run.

## Safeguards, metadata and privacy

- Same guards as the other writers: project guard (`civic-voice-5ea94`), jurisdiction guard, merge-only, never creates a document, never deletes anything.
- **Original verification metadata is preserved:** `verification_status` and `cv_data_id` are never touched. The refresh is recorded separately in `data_refresh` (mode, `refreshed_at`, decision, fiscal year and previous, source URLs, `records_stored`, `entries_in_source`, `changed_fields` for revisions, and the workflow run id and URL). Labels, licence and attribution wording are produced by the same code as the manual scripts (shared in `grants-additional-targets.cjs`), so a refresh stores exactly the attribution of the verified write.
- **Raw/debug fields are never written** (`raw_first_rows`, `all_headers`, `warnings`), and validation messages, logs, job summaries and artifacts contain **counts and labels only**, never record contents (a contact-detail guard error does not even quote the offending value).
- Reading the dates: `fiscal_year` and `reporting_period` are the data's period; `data_refresh.refreshed_at` is when the automated run started; `fetched_at` is the document's last write time; `verification_status` is the unchanged original verification; `fetched_at_write` is a legacy field from the manual write. `data_refresh` records the last automated **write**, not the last check.
- Reports: artifact `grants-additional-run-<run id>-<attempt>` (90 days) with `grants-run-report.json` and `grants-run-summary.md`, plus the job summary. Nothing is committed.

## Setup

Reuses the existing `unemployment-updates` environment and its `FIREBASE_SERVICE_ACCOUNT_JSON` secret (no new key).

1. Merge the PR. Nothing starts.
2. **First run, check only:** Actions -> "Update additional Canadian grants data" -> Run workflow -> mode `check`. Nothing is written. Expected today: all three unchanged (Alberta 2025 - 2026, BC FYE 2026, NB 2025).
3. **Enable (explicit approval):** repository variable `ADDITIONAL_GRANTS_AUTO_UPDATE_ENABLED` = `true`. It is independent of `GRANTS_AUTO_UPDATE_ENABLED` (NS/QC) and `UNEMPLOYMENT_AUTO_UPDATE_ENABLED`. Set it to `false` or delete it to pause.

Manual use: `node engine/canada-grants-additional-update.cjs --report-dir=./out --dry-run` (check) or without `--dry-run` (write; needs credentials); `--only=CA-AB,CA-BC,CA-NB` limits it.

## One-off privacy cleanup (done 2026-12-01)

`engine/canada-grants-raw-field-cleanup.cjs` removed `raw_first_rows`, `all_headers` and `warnings` from the three stored documents by **Firestore field deletion** (one `update()` per document with a `lastUpdateTime` precondition, not a replacement). Its dry run lists field names, element counts and byte sizes only; after each update it re-reads the document and requires every other field to be identical. Record: `compliance/records/CV-REC-001-2026-12-01-GRANTS-RAW-FIELD-CLEANUP-AB-BC-NB.md`.

## Known limits

- Ontario is **not** included (licensing review pending).
- BC's stored attribution text repeats the publisher name ("Government of British Columbia — Government of British Columbia."). It is preserved exactly as verified; correcting it is a separate decision.
- It creates no verification records or compliance entries for new fiscal years.
- GitHub disables scheduled workflows after 60 days without repository activity.
