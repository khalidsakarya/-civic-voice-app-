# CV-REC-001 — Data Verification Record: CV-DATA-NS-003 Nova Scotia Agriculture Funding

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-NS-003 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, guarded write (`engine/canada-ns-write-grants.cjs`) and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |

> **Scope notice.** This dataset covers **Nova Scotia Department of Agriculture funding programs only**. It is displayed as "Agriculture Funding" and is **not** a list of all provincial grants.

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Nova Scotia Department of Agriculture — Agriculture Funding Programs Details |
| **Dataset ID** | CV-DATA-NS-003 |
| **Jurisdiction** | Nova Scotia (CA-NS) |
| **Source URL** | https://data.novascotia.ca/Business-and-Industry/Agriculture-Funding-Programs-Details/jv92-pedy |
| **Resource used** | https://data.novascotia.ca/resource/jv92-pedy.csv (Socrata; columns `department`, `division`, `program_name`, `client_name`, `payment_amount`, `fiscal_year`) |
| **Source owner / publisher** | Government of Nova Scotia, Department of Agriculture |
| **Licence name** | Nova Scotia Open Government Licence (http://novascotia.ca/opendata/licence.asp) |
| **Licence status** | Approved |
| **Reporting period** | Fiscal year 2025-2026 (the latest fiscal year in the file; source updated 2026-10-06) |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T22:46:29.017Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_grants/CA-NS` |
| **Write mode** | merge (the document did not exist before) |
| **Public label** | Tile "Agriculture Funding" (see section 6); modal heading "Agriculture Funding" |
| **Data level** | Named recipients, as officially published |
| **Risk level** | Standard, with the personal-names decision recorded in section 2 (V-12) |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Socrata CSV API returned all rows in the dry-run and in the write |
| V-02 | Official source | Pass | data.novascotia.ca, Government of Nova Scotia |
| V-03 | Reporting period confirmed | Pass | `fiscal_year` values 2014-2015 to 2025-2026; the build keeps the latest (2025-2026) |
| V-04 | Schema as expected | Pass | The six expected columns were found; the builder aborts if a required column is missing |
| V-05 | Record count | Pass | 6,921 rows in the file; 597 rows for 2025-2026; 593 recipient + program entries after adding payments for the same recipient and program (4 entries had more than one row); top 100 stored ($7.51M of the $10.63M fiscal-year total) |
| V-06 | Spot-check | Pass | #1 Jost Vineyards Ltd, Interim Farm Winery, $1.44M; #2 Benjamin Bridge Vineyards, Interim Farm Winery, $926.0K; #100 District 33 Winery Inc, Wine and Grape Industry Development, $21.6K. All real Nova Scotia agriculture-sector recipients. |
| V-07 | No duplicate entries | Pass | One entry per recipient + program; payments for the same pair were added together, not repeated |
| V-08 | No invalid values | Pass | 0 rows without a recipient name and 0 rows with a zero or negative amount in 2025-2026; all stored amounts positive; list sorted by amount, descending |
| V-09 | Licence confirmed | Pass | Nova Scotia Open Government Licence |
| V-10 | Attribution current | Pass | Stored: "Contains information licensed under the Nova Scotia Open Government Licence. Source: Government of Nova Scotia, Department of Agriculture." |
| V-11 | Label accuracy | Pass | Stored `modal_label` and `ui_modal_title` = "Agriculture Funding"; `ui_scope_note` = "Nova Scotia Department of Agriculture funding programs only. This is not a list of all provincial grants." |
| V-12 | Personal information | Decision recorded | Founder decision 2026-11-29: keep recipient names exactly as officially published, including individuals. Only the 8 approved record fields are stored (name, type, colour, program, department, formatted amount, raw amount, fiscal year). No addresses, contact details or other personal information are stored; the write refuses any record that looks like an email address, phone number or postal code. A name-pattern heuristic flagged 10 of the 100 stored records as possibly individuals (not verified). The builder's sample of raw source rows is not stored. |
| V-13 | Scope of write | Pass | `canada-ns-write-grants.cjs`, one run, one document; no other jurisdiction or collection touched |
| V-14 | Targeted read-back | Pass | One read of `CA-NS`: 33 fields; the same fields and the same 100 records as the dry-run payload (only `fetched_at` added); `records_stored` 100; `total_in_source` 593; `verification_status` = this record's ID; `cv_data_id` CV-DATA-NS-003; diagnostic fields (raw sample rows, headers, warnings) absent |
| V-15 | Live UI | Pass with open item | After the Refresh prompt loaded the new bundle, the Nova Scotia Transfer Payments modal reads: title "Nova Scotia — Agriculture Funding"; subtitle with the scope note and attribution; headline "Agriculture Funding $7.51M, FY 2025-2026 · top 100 recipients by amount"; "Largest recipient $1.4M Jost Vineyards Ltd"; column "Recipient"; 100 rows. Open item: the tile button on the province page still reads "Transfer Payments" because the tile does not yet read the new field (fix prepared separately). |

---

## 3. Transformation Notes

- Latest fiscal year only; payments summed per recipient + program; top 100 by amount; amounts in CAD.
- Builder: `engine/lib/subnational-transparency-ca-ns.cjs` (`buildGrants`); writer: `engine/canada-ns-write-grants.cjs` with `engine/lib/subnational-grants-write.cjs` (PR #9).
- Other narrow Nova Scotia recipient datasets (mineral resources, age-friendly communities, small-business grants, university operating grants) are intentionally not combined.
- Run report: `engine/reports/canada-ns-write-grants-2026-11-29_22-46-27.json`.

---

## 4. Firestore Write Fields (32 plus `fetched_at`)

`cv_data_id`, `data_source`, `data_source_scope_note`, `detected_columns`, `fiscal_year`, `fiscal_years_in_source`, `fmt_total_fiscal_year`, `fmt_total_top100`, `jurisdiction_id`, `licence`, `licence_note`, `licence_url`, `modal_label`, `non_positive_rows_excluded`, `blank_recipient_rows_excluded`, `note`, `records` (100), `records_stored`, `reporting_period`, `resource_url`, `rows_in_fiscal_year`, `source_url`, `total_after_filter`, `total_in_source`, `total_raw_fiscal_year`, `total_raw_top100`, `total_rows_in_source`, `ui_data_level`, `ui_modal_title`, `ui_recipient_column`, `ui_scope_note`, `verification_status`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official current source, expected schema, clear single-department label and scope note, zero invalid rows, read-back matches the dry-run payload |
| **Conditions** | Must be displayed as "Agriculture Funding" (Department of Agriculture only), never as comprehensive provincial grants |
| **Write confirmed** | 2026-11-29, one run, one document |

---

## 6. Open item

The province-page tile still shows "Transfer Payments" instead of "Agriculture Funding" (the modal heading is correct). A one-line correction to read the label from the loaded transparency fields is prepared in a separate change; no data change is needed.
