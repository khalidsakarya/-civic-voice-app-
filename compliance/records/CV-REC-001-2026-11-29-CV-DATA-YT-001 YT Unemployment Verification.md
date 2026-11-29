# CV-REC-001 — Data Verification Record: CV-DATA-YT-001 Yukon Unemployment (three-month moving average)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-YT-001 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, guarded three-territory batch write and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |
| **Supersedes** | The earlier Yukon unemployment write of 2026-10-26 (latest value then: 4.6%, Sep 2026). No verification record file for that write exists in `compliance/records`; its run report is `engine/reports/canada-unemployment-batch-write-2026-10-26_00-49-16.json`. |

> **Measure notice.** The territorial rate is a **seasonally adjusted three-month moving average** (Statistics Canada Table 14-10-0292-01). It is **not** an ordinary monthly rate. The "Canada average" stored beside it comes from the monthly provincial table (14-10-0287-01) and is **not directly comparable** with it. The unemployment chart no longer plots that Canada series for the territories (PR #7).

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Statistics Canada — Labour Force Survey, Yukon Unemployment Rate (three-month moving average, seasonally adjusted) |
| **Dataset ID** | CV-DATA-YT-001 |
| **Jurisdiction** | Yukon (CA-YT) |
| **Source URL** | https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410029201 |
| **Table ID** | 14-10-0292-01 — Labour force characteristics, three-month moving average, seasonally adjusted, territories |
| **Yukon geography coordinate** | `1.8.1.1.1.1.0.0.0.0` |
| **Source owner / publisher** | Statistics Canada |
| **Licence name** | Statistics Canada Open Licence |
| **Licence status** | Approved |
| **Reporting period** | 24 rolling three-month periods ending Oct 2026 (Nov 2024 to Oct 2026); latest value 5.3% for the three-month period labelled Oct 2026 |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T21:58:46.375Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_economic_social_stats/CA-YT` |
| **Write mode** | merge (existing document; the same 16 unemployment fields were replaced with refreshed values; no other field existed) |
| **Verification trigger** | Refresh from Sep 2026 to Oct 2026 and correction of the reporting-period wording (territories batch YT, NT, NU) |
| **Risk level** | Standard |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Statistics Canada WDS REST API returned data in the dry-run and in the write |
| V-02 | Official source | Pass | Fetched directly from Statistics Canada, not a mirror |
| V-03 | Reporting period confirmed | Pass | 24 points, 2024-11 to 2026-10; latest Oct 2026 (previously Sep 2026) |
| V-04 | Schema as expected | Pass | Each point has `period`, `period_label`, `jurisdiction`, `national_average`, `Yukon`, `CA Average`. Series under `unemployment_series_rolling_3_month`; `unemployment_frequency` = `rolling_3_month` |
| V-05 | Record count | Pass | 24 points stored (read back) |
| V-06 | Spot-check | Pass | Nov 2024 Yukon 5.6% (three-month average) vs Canada 7.0%; Aug 2026 5.3% vs 6.4%; Sep 2026 4.6% vs 6.5%; Oct 2026 5.3% vs 6.7%. Annual values stored in `unemployment_rate`: 2024 5.1%, 2025 4.1%, 2026 5.2% |
| V-07 | No duplicate periods | Pass | 24 distinct `period` values for 24 points |
| V-08 | No invalid values | Pass | Rates numeric; zero warnings in the dry-run and the write |
| V-09 | Licence confirmed | Pass | Statistics Canada Open Licence |
| V-10 | Attribution current | Pass | Stored source: "Statistics Canada — Labour Force Survey (Table 14-10-0292-01, three-month moving average, seasonally adjusted)" |
| V-11 | Coordinate is Yukon | Pass | The Yukon coordinate was used and the stored series is labelled `Yukon`. Not independently compared with the Statistics Canada web table. |
| V-12 | Period-to-period changes reviewed | Noted | Changes in the last three periods: 0.7 and 0.7 points. Territorial samples are small, so moving-average values can change by large amounts. Values are those returned by the Statistics Canada API; not compared with the published release. |
| V-13 | Reporting-period wording | Pass | Stored `unemployment_reporting_period` = "Seasonally adjusted three-month moving average of the territorial unemployment rate, published monthly"; `reporting_period` = "Territorial unemployment: seasonally adjusted three-month moving average (Statistics Canada Labour Force Survey)". The earlier wording began "Monthly territorial …" and was corrected. |
| V-14 | Batch scope | Pass | Run restricted with `--only=CA-YT,CA-NT,CA-NU`; summary: 3 attempted, 3 written, 0 failed; no province or other dataset touched |
| V-15 | Targeted read-back | Pass | One read of `CA-YT`: `unemployment_latest_rate` 5.3; `unemployment_latest_period` "Oct 2026"; series length 24; `verification_status` = this record's ID; `cv_data_id` CV-DATA-YT-001 |

---

## 3. Transformation Notes

- API: Statistics Canada WDS REST POST, table 14-10-0292-01 (territories). The Canada average used for the comparison column comes from table 14-10-0287-01 (monthly, provinces).
- Output normalised to `{period, period_label, jurisdiction, national_average, Yukon, CA Average}`. `unemployment_rate` holds yearly values derived from the series.
- Written by `engine/canada-unemployment-batch-write.cjs --only=CA-YT,CA-NT,CA-NU` (`VERIFICATION_DATE` 2026-11-29) after the wording change in `engine/lib/subnational-unemployment-monthly.cjs` and `subnational-transparency-ca-{yt,nt,nu}.cjs`. Run report: `engine/reports/canada-unemployment-batch-write-2026-11-29_21-58-44.json`.

---

## 4. Firestore Write Fields

`subnational_economic_social_stats/CA-YT` (merge): `jurisdiction_id`, `reporting_period`, `unemployment_latest_rate`, `unemployment_latest_period`, `unemployment_frequency` (`rolling_3_month`), `unemployment_series_rolling_3_month`, `unemployment_source_url`, `unemployment_source`, `unemployment_url`, `unemployment_reporting_period`, `unemployment_rate`, `data_status`, `verification_status`, `licence_note`, `cv_data_id`, `fetched_at`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official source, expected schema, 24 points, zero warnings, read-back matches the dry-run; measure recorded as a three-month moving average |
| **Conditions** | The territorial rate must not be described as an ordinary monthly rate, and the monthly Canada average must not be presented as directly comparable |
| **UI** | The card reads "Latest rolling 3-month: Oct 2026"; the chart for rolling 3-month series shows the territory only (PR #7). The live Yukon modal was not viewed in this task. |
| **Write confirmed** | 2026-11-29, one batch run, one document per territory |
