# National unemployment rate updater (`social_stats/CA_unemploymentRate`)

`engine/canada-federal-unemployment-update.cjs` refreshes the one document the federal "Government Stats" unemployment card reads. `.github/workflows/federal-unemployment-update.yml` runs it monthly, but **only once you enable it** (step 4 below). It is separate from the provincial and territorial workflow (`unemployment-update.yml`, see `docs/unemployment-auto-update.md`), and it never uses the sibling engine's canonical `social_stats` uploader, which deletes the whole collection.

## Ownership (checked 2026-12-06, from code and workflow files only)

| Writer of `social_stats/CA_unemploymentRate` | How it runs |
|---|---|
| **This updater** | Monthly workflow, disabled by default. It only updates a document already written from Table 14-10-0287-01. |
| `engine/canada-federal-unemployment-write.cjs` | Manual, approval-gated bootstrap. It overwrites an existing document only with `--approve-overwrite=<fingerprint>`. |
| civic-voice-engine `upload:social-stats` / `upload:live-stats` | Manual, legacy. Table 14-10-0017-01 (not seasonally adjusted); `upload:social-stats` deletes the collection. Don't run them for this document. |
| civic-voice-engine node-cron monthly job (`main`) | Writes `CA_unemployment`, a different document. It is not deployed anywhere: it runs only when started by hand. |

The engine branch `ca-unemployment-ownership` (not merged) would make the engine's node-cron job a second scheduled writer of this document. Don't merge its scheduler change if this updater is enabled. The updater also refuses to write a document whose `data_refresh.managed_by` names another writer.

## What a run does

1. **Fetch** Statistics Canada Table 14-10-0287-01 (monthly, seasonally adjusted, ages 15+), 24 months, through the existing WDS helper. The series identity is checked against the table metadata first (`engine/lib/canada-federal-unemployment.cjs`).
2. **Validate** before touching Firestore. Any failure stops the run. It requires:
   - at least 13 consecutive months;
   - every rate between 1 and 25 with one decimal;
   - the series ends at the table's latest period;
   - that period is neither in the future nor **more than 2 months old** (stale source);
   - the release time is not in the future;
   - the document matches the builder's fixed table, coordinate, source and URL.

   A one-month move of more than 1 point is reported as a warning only.
3. **Verify the Firebase project** (`civic-voice-5ea94`), then make 2 reads: other documents with `country: 'CA', statName: 'unemploymentRate'` (refused: the card keeps one value per stat) and the target itself.
4. **Compare** with the stored document:

   | Stored document | Result |
   |---|---|
   | older month than the source | write (`write_newer`) |
   | same month, different values (a StatCan revision) | write (`write_revised`) |
   | identical | skip; nothing is written |
   | missing, from another table (the legacy 6.9% document is from 14-10-0017-01), unrelated, owned by another writer, or **newer** than the source | refuse and keep it |

5. **Write** (only with `--write`):
   - Take a local backup of the stored document.
   - In a transaction, re-read the document and refuse if it changed since step 3. Otherwise merge-set the builder's fields plus a `data_refresh` block (`managed_by`, `mode`, `refreshed_at`, `decision`, `latest_period`, `previous_latest_period`, workflow run URL).
   - Nothing else is written and nothing is deleted.

A write costs about 3 reads and 1 write; a check costs 2 reads.

## Setup (one time)

1. **Bootstrap, approval-gated.** The live document is still the legacy one (6.9%, Table 14-10-0017-01, as observed on 2026-10-25), so the updater will refuse it until the bootstrap has converted it:
   - Run `node engine/canada-federal-unemployment-write.cjs` (dry run) and review the output.
   - Run `node engine/canada-federal-unemployment-write.cjs --write`. It refuses, and prints the stored document's fingerprint.
   - Approve that exact state by running `node engine/canada-federal-unemployment-write.cjs --write --approve-overwrite=<fingerprint>`.
2. **Environment and secret.** The workflow reuses the `unemployment-updates` environment and its `FIREBASE_SERVICE_ACCOUNT_JSON` secret (see `docs/unemployment-auto-update.md`).
3. **Check run.** Go to Actions -> "Update national unemployment rate" -> Run workflow, with mode `check`. Nothing is written. Read the job summary.
4. **Enable the schedule.** Add the repository variable `FEDERAL_UNEMPLOYMENT_AUTO_UPDATE_ENABLED` = `true`. Set it to `false` or delete it to pause.

## Schedule and reports

- **When:** days 5 to 14 of each month, 15:30 UTC, after the 08:30 ET Labour Force Survey release, whichever day it falls on. Only the first run after the release writes; the other days skip.
- **Reports:** every run uploads `federal-unemployment-run-<run id>-<attempt>` (90 days) with `federal-unemployment-report.json`, `federal-unemployment-summary.md` and, after a write, the pre-write backup. Nothing is committed.

## Manual use

```
node engine/canada-federal-unemployment-update.cjs --report-dir=./out           # dry run (default)
node engine/canada-federal-unemployment-update.cjs --report-dir=./out --write   # write if newer or revised
```

Without credentials, a dry run fetches and validates only (`NOT_COMPARED`). Reports default to the OS temp directory, never `engine/reports`.
