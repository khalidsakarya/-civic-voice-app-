# CV-REC-001 — Data Verification Record: CV-DATA-NT-001 Northwest Territories Unemployment (three-month moving average)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-NT-001 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, guarded two-territory batch write and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |

> **Measure notice.** The territorial rate is a **seasonally adjusted three-month moving average** (Statistics Canada Table 14-10-0292-01). It is **not** an ordinary monthly rate. The "Canada average" stored beside it comes from the monthly provincial table (14-10-0287-01) and is **not directly comparable** with it.

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Statistics Canada — Labour Force Survey, Northwest Territories Unemployment Rate (three-month moving average, seasonally adjusted) |
| **Dataset ID** | CV-DATA-NT-001 |
| **Jurisdiction** | Northwest Territories (CA-NT) |
| **Source URL** | https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410029201 |
| **Table ID** | 14-10-0292-01 — Labour force characteristics, three-month moving average, seasonally adjusted, territories |
| **Northwest Territories geography coordinate** | `2.8.1.1.1.1.0.0.0.0` |
| **Source owner / publisher** | Statistics Canada |
| **Licence name** | Statistics Canada Open Licence |
| **Licence status** | Approved |
| **Reporting period** | 24 rolling three-month periods ending Oct 2026 (Nov 2024 to Oct 2026); latest value 5.1% for the three-month period labelled Oct 2026 |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T21:25:26.353Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_economic_social_stats/CA-NT` |
| **Write mode** | merge (the document did not exist before; nothing was replaced) |
| **Verification trigger** | Canada v1 release: Northwest Territories unemployment indicator (territories batch NT, NU) |
| **Risk level** | Standard |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Statistics Canada WDS REST API returned data in the dry-run and in the write |
| V-02 | Official source | Pass | Fetched directly from Statistics Canada, not a mirror |
| V-03 | Reporting period confirmed | Pass | 24 points, 2024-11 to 2026-10; latest Oct 2026 |
| V-04 | Schema as expected | Pass | Each point has `period`, `period_label`, `jurisdiction`, `national_average`, `Northwest Territories`, `CA Average`. Series stored under `unemployment_series_rolling_3_month`; `unemployment_frequency` = `rolling_3_month` (not `monthly`) |
| V-05 | Record count | Pass | 24 points stored (read back) |
| V-06 | Spot-check | Pass | Nov 2024 Northwest Territories 6.1% (three-month average) vs Canada 7%; Aug 2026 7.6% vs 6.4%; Sep 2026 5.8% vs 6.5%; Oct 2026 5.1% vs 6.7%. Annual values stored in `unemployment_rate`: 2024 5.9%, 2025 4.8%, 2026 6.6% |
| V-07 | No duplicate periods | Pass | 24 distinct `period` values for 24 points |
| V-08 | No invalid values | Pass | Rates numeric; zero warnings in the dry-run and the write |
| V-09 | Licence confirmed | Pass | Statistics Canada Open Licence |
| V-10 | Attribution current | Pass | Stored source: "Statistics Canada — Labour Force Survey (Table 14-10-0292-01, three-month moving average, seasonally adjusted)" |
| V-11 | Coordinate is Northwest Territories | Pass | The Northwest Territories coordinate was used and the stored series is labelled `Northwest Territories`. Not independently compared with the Statistics Canada web table. |
| V-12 | Period-to-period changes reviewed | Noted | Changes in the last three periods: 1.8 and 0.7 points. Territorial samples are small, so moving-average values can change by large amounts. Values are those returned by the Statistics Canada API; not compared with the published release. |
| V-13 | Measure labelled correctly | Pass with open item | Stored fields say three-month moving average (`unemployment_frequency`, `unemployment_source`). The UI card says "Latest rolling 3-month". Open item: the territorial chart also plots the monthly Canada average as a comparison bar (see section 6). |
| V-14 | Batch scope | Pass | Run restricted with `--only=CA-NT,CA-NU`; summary: 2 attempted, 2 written, 0 failed; no other jurisdiction touched |
| V-15 | Targeted read-back | Pass | One read of `CA-NT`: 16 fields; `unemployment_latest_rate` 5.1; `unemployment_latest_period` "Oct 2026"; series length 24; `verification_status` = this record's ID; `cv_data_id` CV-DATA-NT-001 |

---

## 3. Transformation Notes

- API: Statistics Canada WDS REST POST, table 14-10-0292-01 (territories). The Canada average used for the comparison column comes from table 14-10-0287-01 (monthly, provinces).
- Output normalised to `{period, period_label, jurisdiction, national_average, Northwest Territories, CA Average}`. `unemployment_rate` holds yearly values derived from the series.
- Written by `engine/canada-unemployment-batch-write.cjs --only=CA-NT,CA-NU` (`VERIFICATION_DATE` 2026-11-29). Run report: `engine/reports/canada-unemployment-batch-write-2026-11-29_21-25-24.json`.

---

## 4. Firestore Write Fields

`subnational_economic_social_stats/CA-NT` (merge, new document): `jurisdiction_id`, `reporting_period`, `unemployment_latest_rate`, `unemployment_latest_period`, `unemployment_frequency` (`rolling_3_month`), `unemployment_series_rolling_3_month`, `unemployment_source_url`, `unemployment_source`, `unemployment_url`, `unemployment_reporting_period`, `unemployment_rate`, `data_status`, `verification_status`, `licence_note`, `cv_data_id`, `fetched_at`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official source, expected schema, 24 points, zero warnings, read-back matches the dry-run; measure recorded as a three-month moving average |
| **Conditions** | The territorial rate must not be described as an ordinary monthly rate, and the monthly Canada average must not be presented as directly comparable (section 6) |
| **UI renders without code changes** | Script check `ui_renderable` = true. The live Northwest Territories modal was not checked in this task. |
| **Write confirmed** | 2026-11-29, one batch run, one document per territory |

---

## 6. UI comparison flagged for a small correction (applies to CA-YT, CA-NT and CA-NU)

> **Status (2026-11-29): resolved.** The chart no longer plots the Canada series for rolling 3-month territorial data (PR #7), and the reporting-period wording was corrected in Firestore (section 7). The original flag below is kept as written.

- The unemployment chart (`src/components/EconomicModalMetricChart.jsx`) draws two bars per period for these territories: the territory's three-month moving average and the "CA Average" (monthly Canada rate). Its description reads "Rolling 3-month unemployment rate (%) — official regional series" and does not say that the second bar is a different measure.
- Suggested small correction (not made here): for `rolling_3_month` series, either drop the Canada bar or add a note such as "Canada figure is the monthly rate and is not directly comparable". The stored `reporting_period` text also begins "Monthly territorial unemployment rate (3-month moving average …)": the word "Monthly" should be dropped.
- CA-YT was written earlier from the same table with the same fields and is affected in the same way; its latest point is Sep 2026 (4.6%), not Oct 2026.

---

## 7. Update 2026-11-29 — reporting-period wording corrected (same-day change)

| Field | Value |
|---|---|
| **Change** | The two stored texts that began "Monthly territorial …" were reworded; no rate, period or series value changed |
| **`unemployment_reporting_period`** | was: "Monthly territorial unemployment rate (3-month moving average, seasonally adjusted)" → now: "Seasonally adjusted three-month moving average of the territorial unemployment rate, published monthly" |
| **`reporting_period`** | was: "Monthly territorial unemployment (Statistics Canada LFS, 3-month moving average)" → now: "Territorial unemployment: seasonally adjusted three-month moving average (Statistics Canada Labour Force Survey)" |
| **How** | One restricted batch write, `--only=CA-YT,CA-NT,CA-NU`, merge-only; run report `engine/reports/canada-unemployment-batch-write-2026-11-29_21-58-44.json` |
| **Read-back** | NT: latest 5.1% for Oct 2026, 24 points (first 2024-11, last 2026-10); first point and last three periods identical to the 21:25 write; `unemployment_frequency` `rolling_3_month`; `verification_status` unchanged (this record); `fetched_at` refreshed to 2026-11-29T21:58:47.147Z |
| **Related** | CV-REC-001-2026-11-29-CV-DATA-YT-001 (Yukon refreshed to Oct 2026 in the same run) |
