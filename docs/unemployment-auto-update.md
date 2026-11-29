# Automatic unemployment updates (all 13 Canadian jurisdictions)

A GitHub Actions workflow (`.github/workflows/unemployment-update.yml`) refreshes the unemployment indicator after each Statistics Canada Labour Force Survey (LFS) release. It runs the existing batch script in its new opt-in `--scheduled` mode (`engine/canada-unemployment-batch-write.cjs`). **Nothing runs on a schedule until you enable it (step 4 below).**

## What it does

- **When:** every day from the 5th to the 14th of the month at 15:00 UTC (after the 08:30 ET release, whichever day it falls on). Each run compares first and skips unchanged data, so only the first run after the release writes anything.
- **For each of the 13 jurisdictions:** fetch the Statistics Canada series, **validate** it, compare it with the stored document, then:
  - newer month, or a Statistics Canada revision of the same month: merge-write;
  - identical: skip (nothing written);
  - older than what is stored, or the stored document is missing or of the other shape: **refuse**, keep the stored data, report an error.
- **Two measures, kept separate:** provinces are **monthly rates** (Table 14-10-0287-01, `unemployment_series_monthly`, frequency `monthly`). Yukon, Northwest Territories and Nunavut are **seasonally adjusted three-month moving averages** (Table 14-10-0292-01, `unemployment_series_rolling_3_month`, frequency `rolling_3_month`). Validation refuses a document that mixes them (wrong series field, frequency, table or wording).
- **Validation before any write:** exactly 24 consecutive months, numeric rates between 0 and 40, the jurisdiction's own series equals the headline value, latest period is not in the future. A big one-period move or a stale source is a warning in the report, not a block.
- **Failure:** the failing jurisdiction keeps its last good Firestore data; the other jurisdictions still run; the workflow turns red and the summary and artifact name the error.

## Safeguards kept

- Firebase project guard (`civic-voice-5ea94` only, checked before the first read or write).
- Jurisdiction guard (`CA-XX` ids, the built document must declare its own jurisdiction, an existing record belonging to another jurisdiction aborts that write).
- Merge-only; nothing is deleted or replaced. A scheduled run **never creates a document** (the first write for a jurisdiction stays a manual, verified write).
- It writes only the `unemployment_*` fields plus a `data_refresh` block. It never touches `cv_data_id`, `verification_status`, `licence_note`, `reporting_period` or `data_status`, so the verification record of the original write stays accurate, and Ontario's other datasets (budget, crime, GDP...) are untouched.

## Metadata on scheduled writes

Each refreshed document gets `fetched_at` (write time) and a `data_refresh` block: `mode` (`scheduled` or `manual_dispatch`), `refreshed_at`, `decision` (`write_newer` / `write_revised`), `source_table`, `measure`, `latest_period`, `previous_latest_period`, and the workflow run id and URL. No credentials or user names. **No new verification record is created per run:** `verification_status` keeps pointing at the original verified write, and `data_refresh` is the provenance of each refresh.

How to read the date-like fields after a scheduled refresh (checked on 2026-11-29 by simulating the Ontario write with live data, nothing written):

| Field | Meaning |
|---|---|
| `unemployment_latest_period` / `unemployment_latest_rate` | The Statistics Canada reference period and value now stored. **This is the data's date**, and the only date the app displays ("Latest monthly: Oct 2026"). |
| `data_refresh.refreshed_at` | When the automated run **started** (UTC). `data_refresh.latest_period` / `previous_latest_period` say which period it brought in and which it replaced. |
| `fetched_at` | Time of the **last write to the document by any script**. A scheduled write sets it to that document's write time (seconds to minutes after `refreshed_at`). Ontario's document also holds budget, crime and GDP data that a scheduled run does not refresh, so for Ontario `fetched_at` is **not** the freshness of those datasets (they carry their own date fields). |
| `verification_status`, `cv_data_id`, `licence_note`, `reporting_period`, `data_status` | **Unchanged legacy metadata** describing the original verified write. `verification_status` contains the date of that verification in its id (for example `CV-REC-001-2026-08-03-...`) and does not claim the current data was verified on that date; Ontario's `cv_data_id` (`CV-DATA-013`) is its budget dataset. None of these is a refresh date. |

`data_refresh` records the last automated **write**. A run that finds nothing new skips the document and does not touch it, so the block shows when the data last changed, not when it was last checked (the run reports and job summaries show every check).

## Reports

Every run (including check-only runs and failed runs) uploads an artifact `unemployment-run-<run id>-<attempt>` (kept 90 days) with `unemployment-run-report.json` and `unemployment-run-summary.md`, and shows the same summary on the run page. **Reports are not committed.**

## Setup (one time)

1. **Service account.** Create (or reuse) a Google service account for project `civic-voice-5ea94` with Firestore read/write access (for example the "Cloud Datastore User" role) and no other roles. Create a JSON key for it.
2. **GitHub environment and secret.** Repository -> Settings -> Environments -> New environment `unemployment-updates`. Add the secret `FIREBASE_SERVICE_ACCOUNT_JSON` there (paste the full JSON). Restrict "Deployment branches" to `main`. Do **not** add required reviewers if you want scheduled runs to be fully automatic (a reviewer would have to approve every run).
3. **First run, check only.** Actions -> "Update Canadian unemployment data" -> Run workflow -> mode `check`. Nothing is written. Read the job summary and artifact.
4. **Enable the schedule.** Settings -> Secrets and variables -> Actions -> Variables -> New repository variable `UNEMPLOYMENT_AUTO_UPDATE_ENABLED` = `true`. (Optional before that: run once manually with mode `write`.) To pause automation, set it to `false` or delete it; to stop everything, disable the workflow.
5. **Watch the first scheduled run** (days 5 to 14 of the next month) and check the summary.

## Expected first run

A check-only run against live data on 2026-11-29 reported: 11 jurisdictions unchanged (all at Oct 2026) and **2 that would be refreshed**: Ontario (stored Jun 2026, 7.0%; source now Oct 2026, 7.3%) and British Columbia (stored Jul 2026, 6.2%; source now Oct 2026, 6.3%). Their earlier unemployment data had not been refreshed since it was first written; the first write run brings them current.

## Manual use

```
node engine/canada-unemployment-batch-write.cjs --scheduled --dry-run --report-dir=./out            # check only
node engine/canada-unemployment-batch-write.cjs --scheduled --report-dir=./out --only=CA-ON,CA-BC   # write those two
```

`--scheduled` needs Firebase credentials (it always reads the stored documents) and `--report-dir` (reports are never written into `engine/reports` in this mode). The original manual batch (`--dry-run`, `--only`, committed reports) is unchanged.

## Known limits

- It does not create verification records or update the compliance records; if you want a record per month, that is a separate decision.
- The LFS release day varies, so the schedule covers a 10-day window; GitHub may delay scheduled jobs by several minutes.
- GitHub disables scheduled workflows in a repository after 60 days without repository activity; re-enable from the Actions tab if that happens.
