# CV-REC-001 — Data Verification Record: CV-DATA-QC-001 Quebec Unemployment

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-QC-001 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, single guarded write and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Statistics Canada — Labour Force Survey, Quebec Unemployment Rate |
| **Dataset ID** | CV-DATA-QC-001 |
| **Jurisdiction** | Quebec (CA-QC) |
| **Source URL** | https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701 |
| **Table ID** | 14-10-0287-01 — Labour force characteristics, monthly, seasonally adjusted |
| **Quebec geography coordinate** | `6.7.1.1.1.1.0.0.0.0` |
| **Source owner / publisher** | Statistics Canada |
| **Licence name** | Statistics Canada Open Licence |
| **Licence status** | Approved |
| **Reporting period** | 24 months ending Oct 2026 (Nov 2024 to Oct 2026); latest value 5.7% for Oct 2026 |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T21:04:24.737Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_economic_social_stats/CA-QC` |
| **Write mode** | merge (the document did not exist before; nothing was replaced) |
| **Verification trigger** | Canada v1 release: Quebec unemployment indicator (replaces the BLOCKED dry-run of 2026-08-24) |
| **Risk level** | Standard |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Statistics Canada WDS REST API returned data in the dry-run and the write |
| V-02 | Official source | Pass | Fetched directly from Statistics Canada, not a mirror |
| V-03 | Reporting period confirmed | Pass | 24 monthly points ending Oct 2026 |
| V-04 | Schema as expected | Pass | Each point has `period`, `period_label`, `jurisdiction`, `national_average`, `Quebec`, `CA Average`; same code path as CA-ON, CA-BC and CA-AB |
| V-05 | Record count | Pass | 24 points stored (read back: first Nov 2024, last Oct 2026) |
| V-06 | Spot-check | Pass | Nov 2024 Quebec 5.9% vs Canada 7.0%; Aug 2026 5.6% vs 6.4%; Sep 2026 6.0% vs 6.5%; Oct 2026 5.7% vs 6.7%. Annual averages stored in `unemployment_rate`: 2024 5.7%, 2025 5.6%, 2026 5.7% (Quebec) |
| V-07 | No duplicate periods | Pass | One point per `period` (YYYY-MM) |
| V-08 | No invalid values | Pass | Rates numeric; zero warnings in the dry-run and the write |
| V-09 | Licence confirmed | Pass | Statistics Canada Open Licence |
| V-10 | Attribution current | Pass | Stored: "Statistics Canada. Table 14-10-0287-01." |
| V-11 | Coordinate is Quebec | Pass | The Quebec coordinate was used and the stored series is labelled Quebec. Not independently compared with the Statistics Canada web table. |
| V-12 | Month-on-month changes reviewed | Pass | Last three months move by 0.4 and 0.3 points; no unusual jump |
| V-13 | Single-document write, other provinces untouched | Pass | Run restricted with `--only=CA-QC`; summary: 1 attempted, 1 written, 0 failed |
| V-14 | Targeted read-back | Pass | One read of `CA-QC`: 16 fields; `unemployment_latest_rate` 5.7; `unemployment_latest_period` "Oct 2026"; series length 24; `verification_status` = this record's ID; `cv_data_id` CV-DATA-QC-001 |

---

## 3. Transformation Notes

- API: Statistics Canada WDS REST POST, product ID `14100287` (Table 14-10-0287-01).
- Quebec coordinate `6.7.1.1.1.1.0.0.0.0`; Canada average from the same table.
- Output normalised to `{period, period_label, jurisdiction, national_average, Quebec, CA Average}`. `unemployment_rate` holds yearly averages derived from the monthly series.
- Written by `engine/canada-unemployment-batch-write.cjs --only=CA-QC` (the script's `VERIFICATION_DATE` is 2026-11-29, set in the Alberta commit). Run report: `engine/reports/canada-unemployment-batch-write-2026-11-29_21-04-22.json`.
- Quebec's grants / transfers dataset (CV-DATA-QC-003) is not part of this record and remains pending a display decision.

---

## 4. Firestore Write Fields

`subnational_economic_social_stats/CA-QC` (merge, new document): `jurisdiction_id`, `reporting_period`, `unemployment_latest_rate`, `unemployment_latest_period`, `unemployment_frequency`, `unemployment_series_monthly`, `unemployment_source_url`, `unemployment_source`, `unemployment_url`, `unemployment_reporting_period`, `unemployment_rate`, `data_status`, `verification_status`, `licence_note`, `cv_data_id`, `fetched_at`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official source, expected schema, 24 points, zero warnings, read-back matches the dry-run |
| **Conditions** | None |
| **UI renders without code changes** | Script check `ui_renderable` = true. The live Quebec modal was not checked in this task. |
| **Write confirmed** | 2026-11-29, one run, one document |
