# CV-REC-001 — Data Verification Record: CV-DATA-PE-001 Prince Edward Island Unemployment

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-PE-001 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, guarded six-province batch write and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Statistics Canada — Labour Force Survey, Prince Edward Island Unemployment Rate |
| **Dataset ID** | CV-DATA-PE-001 |
| **Jurisdiction** | Prince Edward Island (CA-PE) |
| **Source URL** | https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701 |
| **Table ID** | 14-10-0287-01 — Labour force characteristics, monthly, seasonally adjusted |
| **Prince Edward Island geography coordinate** | `3.7.1.1.1.1.0.0.0.0` |
| **Source owner / publisher** | Statistics Canada |
| **Licence name** | Statistics Canada Open Licence |
| **Licence status** | Approved |
| **Reporting period** | 24 months ending Oct 2026 (Nov 2024 to Oct 2026); latest value 7.4% for Oct 2026 |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T21:08:09.441Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_economic_social_stats/CA-PE` |
| **Write mode** | merge (the document did not exist before; nothing was replaced) |
| **Verification trigger** | Canada v1 release: Prince Edward Island unemployment indicator (six-province batch SK, MB, NS, NB, NL, PE) |
| **Risk level** | Standard |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Statistics Canada WDS REST API returned data in the dry-run and in the write |
| V-02 | Official source | Pass | Fetched directly from Statistics Canada, not a mirror |
| V-03 | Reporting period confirmed | Pass | 24 monthly points, 2024-11 to 2026-10; latest period Oct 2026 |
| V-04 | Schema as expected | Pass | Each point has `period`, `period_label`, `jurisdiction`, `national_average`, `Prince Edward Island`, `CA Average`; same code path as CA-ON, CA-BC, CA-AB and CA-QC |
| V-05 | Record count | Pass | 24 points stored (read back) |
| V-06 | Spot-check | Pass | Nov 2024 Prince Edward Island 8% vs Canada 7%; Aug 2026 7.9% vs 6.4%; Sep 2026 7.3% vs 6.5%; Oct 2026 7.4% vs 6.7%. Annual averages stored in `unemployment_rate`: 2024 8.2%, 2025 8%, 2026 7.4% |
| V-07 | No duplicate periods | Pass | 24 distinct `period` values for 24 points |
| V-08 | No invalid values | Pass | All Prince Edward Island rates numeric; zero warnings in the dry-run and the write |
| V-09 | Licence confirmed | Pass | Statistics Canada Open Licence |
| V-10 | Attribution current | Pass | Stored: "Statistics Canada. Table 14-10-0287-01." |
| V-11 | Coordinate is Prince Edward Island | Pass | The Prince Edward Island coordinate was used and the stored series is labelled `Prince Edward Island`. Not independently compared with the Statistics Canada web table. |
| V-12 | Month-on-month changes reviewed | Pass | Largest one-month move in the last three months: 0.6 points. Values are those returned by the Statistics Canada API; not compared with the published release. |
| V-13 | Batch scope | Pass | Run restricted with `--only=CA-SK,CA-MB,CA-NS,CA-NB,CA-NL,CA-PE`; summary: 6 attempted, 6 written, 0 failed; no other jurisdiction or dataset touched |
| V-14 | Targeted read-back | Pass | One read of `CA-PE`: 16 fields; `unemployment_latest_rate` 7.4; `unemployment_latest_period` "Oct 2026"; series length 24; `verification_status` = this record's ID; `cv_data_id` CV-DATA-PE-001 |

---

## 3. Transformation Notes

- API: Statistics Canada WDS REST POST, product ID `14100287` (Table 14-10-0287-01).
- Prince Edward Island coordinate `3.7.1.1.1.1.0.0.0.0`; Canada average from the same table.
- Output normalised to `{period, period_label, jurisdiction, national_average, Prince Edward Island, CA Average}`. `unemployment_rate` holds yearly averages derived from the monthly series.
- Written by `engine/canada-unemployment-batch-write.cjs` (`VERIFICATION_DATE` 2026-11-29). Run report: `engine/reports/canada-unemployment-batch-write-2026-11-29_21-08-02.json`.

---

## 4. Firestore Write Fields

`subnational_economic_social_stats/CA-PE` (merge, new document): `jurisdiction_id`, `reporting_period`, `unemployment_latest_rate`, `unemployment_latest_period`, `unemployment_frequency`, `unemployment_series_monthly`, `unemployment_source_url`, `unemployment_source`, `unemployment_url`, `unemployment_reporting_period`, `unemployment_rate`, `data_status`, `verification_status`, `licence_note`, `cv_data_id`, `fetched_at`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official source, expected schema, 24 points, zero warnings, read-back matches the dry-run |
| **Conditions** | None |
| **UI renders without code changes** | Script check `ui_renderable` = true. The live Prince Edward Island modal was not checked in this task. |
| **Write confirmed** | 2026-11-29, one batch run, one document per province |
