# Automatic grants and transfers updates (Nova Scotia and Quebec)

A GitHub Actions workflow (`.github/workflows/grants-update.yml`) checks the two official sources monthly and refreshes the two existing datasets. It reuses the existing ingestion scripts' builders and approved labels (`engine/canada-ns-write-grants.cjs`, `engine/canada-qc-write-grants.cjs`) and the shared guarded runner (`engine/lib/subnational-grants-write.cjs`), through `engine/canada-grants-scheduled-update.cjs` and the pure checks in `engine/lib/grants-update-checks.cjs`. **Nothing runs on a schedule until you enable it (step 3 below).**

## The two datasets (never mixed)

| | CA-NS | CA-QC |
|---|---|---|
| Label | **Agriculture Funding** | tile **Transfer Spending**, modal **Government Transfer Spending by Program** |
| Meaning | named recipients, Department of Agriculture only (not all provincial grants) | program / beneficiary-category level, **never named recipients** |
| Source | data.novascotia.ca "Agriculture Funding Programs Details" | Données Québec, Comptes publics Volume 2, "Dépenses de transfert – YYYY-YYYY" |
| Updates | fiscal-year data, last updated 2026-10 | annual, published around Oct to Nov |
| Firestore | `subnational_grants/CA-NS` | `subnational_grants/CA-QC` |

## What it does

- **When:** the 10th and 11th of every month at 14:00 UTC (the second day is a retry after a transient source error). Both sources change about once a year, so most runs find nothing new and skip.
- **For each dataset:** fetch and build the document, **validate** it, compare it with the stored document, then:
  - a **later fiscal year** that looks complete: merge-write;
  - **same fiscal year, any data field differs** (a revision): merge-write;
  - identical: **skip** (nothing written);
  - suspicious, incomplete, older, mismatched or missing baseline: **refuse**, keep the last good snapshot, report an error.
- **Validation before any write** (per-dataset rules in `engine/lib/grants-update-checks.cjs`): jurisdiction; approved label, data level, tile label, column header and scope wording; fiscal year `YYYY-YYYY` and not in the future; official https host, licence and attribution; 50 to 100 records (NS) or 40 to 100 programs (QC); every record has a name, a positive amount, the right type, department and date; sorted, no duplicates; totals match the records and sit in a plausible range; Quebec actual results reconcile with the budget total (error beyond 15%, warning beyond 5%); only the approved record fields, and no email, phone or postal code in any record.
- **Suspicious or incomplete:**
  - a **new fiscal year** is adopted only if its total is within 0.2x to 5x of the stored year (NS, which varies a lot) or 0.5x to 2x (QC); a partial first-months year is refused until it looks complete;
  - a **revision** of the stored year is adopted only if the total stays within 0.5x to 2x (NS) or 0.9x to 1.1x (QC), and the number of entries and records stays above half of the stored count.
- **On failure:** that dataset keeps its last good snapshot, the run turns red, the other dataset still runs.

## Safeguards and metadata

- Same guards as the other scheduled/guarded writers: Firebase project guard (`civic-voice-5ea94`), jurisdiction guard, merge-only, never creates a document (the first write stays a manual verified write), no diagnostic or sample rows stored.
- **Original verification metadata is preserved:** a scheduled write never touches `verification_status` or `cv_data_id` (they keep describing the original verified write). The refresh is recorded separately in `data_refresh`: `mode` (`scheduled` / `manual_dispatch`), `refreshed_at`, `decision` (`write_newer_fiscal_year` / `write_revised`), `fiscal_year`, `previous_fiscal_year`, `source_url`, `resource_url`, `records_stored`, `total_in_source`, `changed_fields` (revisions), and the workflow run id and URL. No credentials or user names.
- Reading the dates after a refresh: `fiscal_year` and `reporting_period` are the data's period; `data_refresh.refreshed_at` is when the automated run started; `fetched_at` is the document's last write time (set by every write); `verification_status` is the unchanged original verification. `data_refresh` records the last automated **write**, not the last check.

## Reports

Every run (check-only and failed runs included) uploads an artifact `grants-run-<run id>-<attempt>` (90 days) with `grants-run-report.json` and `grants-run-summary.md`, and shows the same summary on the run page. **Reports are not committed.**

## Setup

The workflow **reuses the existing GitHub environment `unemployment-updates` and its `FIREBASE_SERVICE_ACCOUNT_JSON` secret** (same service account; it already has Firestore read/write for the project). No new key is needed.

1. Merge the PR. Nothing starts.
2. **First run, check only:** Actions -> "Update Canadian grants and transfers data" -> Run workflow -> mode `check`. Nothing is written. Read the job summary and artifact (expected today: both datasets unchanged, fiscal year 2025-2026).
3. **Enable:** Settings -> Secrets and variables -> Actions -> Variables -> New repository variable `GRANTS_AUTO_UPDATE_ENABLED` = `true` (independent of `UNEMPLOYMENT_AUTO_UPDATE_ENABLED`). Set it to `false` or delete it to pause.

Manual use: `node engine/canada-grants-scheduled-update.cjs --report-dir=./out --dry-run` (check) or without `--dry-run` (write; needs Firebase credentials). `--only=CA-NS` or `CA-QC` limits it. The single scripts also accept `--scheduled --report-dir=...`. Their manual behaviour (`--dry-run`, committed reports, new verification record) is unchanged.

## Known limits

- It does not create verification records or compliance entries for new fiscal years; if you want one per year, that is a separate decision.
- Nova Scotia's source has no fixed schedule: a new fiscal year appears when the Department publishes it, and the workflow adopts it once it looks complete.
- The Nova Scotia privacy decision is unchanged: recipient names are kept as officially published, including individuals; nothing else personal is stored.
- Quebec's program names and categories stay in the official French.
- GitHub disables scheduled workflows after 60 days without repository activity; re-enable from the Actions tab if that happens.
