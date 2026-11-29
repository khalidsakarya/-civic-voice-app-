# CV-REC-001 — Data Verification Record: CV-DATA-QC-003 Quebec Government Transfer Spending by Program

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-11-29-CV-DATA-QC-003 |
| **Status** | Verified — Written to Firestore |
| **Owner** | Founder / Data Lead |
| **Related SOP** | CV-SOP-001 Data Verification SOP |
| **Related Policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Date Created** | 2026-11-29 |
| **Prepared By** | Automated dry-run, guarded write (`engine/canada-qc-write-grants.cjs`) and targeted read-back + founder approval |
| **Approval / Closure Status** | Approved |
| **Supersedes** | The earlier dry-run of CV-DATA-QC-003 (2024-2025 beneficiary-category file, 2026-08-24), which was never written |

> **Level notice.** This dataset is **program and beneficiary-category level spending. It names no individual recipient.** It is displayed as "Government Transfer Spending by Program", never as grants to named recipients.

---

## 1. Dataset Identification

| Field | Value |
|---|---|
| **Dataset name** | Québec Public Accounts, Volume 2 — Dépenses de transfert – 2025-2026 |
| **Dataset ID** | CV-DATA-QC-003 |
| **Jurisdiction** | Quebec (CA-QC) |
| **Source URL** | https://www.donneesquebec.ca/recherche/dataset/comptes-publics-du-gouvernement-volume-2 |
| **Resource used** | `4_jeu_vol2_dep_transfert_25-26.csv` (Données Québec resource 7bc450ba-8dcb-47fa-b31b-4dbad0cd4940) |
| **Source owner / publisher** | Ministère des Finances du Québec |
| **Licence name** | Attribution (CC-BY 4.0) |
| **Licence status** | Approved |
| **Reporting period** | Fiscal year 2025-2026, actual results ("Résultats de l'exercice"); package published 2026-11-24; annual |
| **Fetched / written** | 2026-11-29 (`fetched_at` 2026-11-29T22:46:34.963Z) |
| **Firestore project** | `civic-voice-5ea94` (verified by the script's project guard before any read or write) |
| **Firestore target** | `subnational_grants/CA-QC` |
| **Write mode** | merge (the document did not exist before) |
| **Public labels** | Tile "Transfer Spending" (see section 6); modal heading "Government Transfer Spending by Program" |
| **Data level** | Program / category (`ui_data_level` = `program_category`); column header "Program" |
| **Risk level** | Standard |

---

## 2. Verification Checklist

| Check ID | Check Description | Result | Evidence / Notes |
|---|---|---|---|
| V-01 | Source accessible | Pass | Données Québec CKAN search and the CSV download succeeded in the dry-run and in the write |
| V-02 | Official source | Pass | Publisher confirmed as Ministère des Finances du Québec; discovery fails closed if the publisher, package or "Dépenses de transfert – YYYY-YYYY" file is not found |
| V-03 | Reporting period confirmed | Pass | The file name and the package notes state 2025-2026; the latest year is chosen automatically |
| V-04 | Schema as expected | Pass | Columns `Portefeuille;Source_Donnee;Regrp_Fin_Sommaire;Regrp_Fin_Detail;Programme;Objet_Aide;Regrp_Dep_Categories;Regrp_Beneficaires;Somme de Montant`; the builder aborts if a required column is missing |
| V-05 | Record count | Pass | 882 rows: 809 actual-results rows and 73 budget rows; 70 programs with a positive net actual total stored (1 program with a zero or negative net total not listed) |
| V-06 | Spot-check | Pass | #1 Services dispensés à la population (Santé et Services sociaux) $49.06B, largest beneficiary category Établissements de santé et de services sociaux (95%); #2 Éducation préscolaire et enseignement primaire et secondaire $19.18B; #3 Régie de l'assurance maladie du Québec $12.11B (Personnes 98%); last, Services statutaires aux parlementaires |
| V-07 | No duplicate entries | Pass | One entry per ministry portfolio × program |
| V-08 | Totals reconcile | Pass | Actual-results transfers $108.37B vs budget transfers $108.91B (within 5%, checked by the dry-run); stored total $108.37B |
| V-09 | Licence confirmed | Pass | CC-BY 4.0 (https://www.donneesquebec.ca/licence/#cc-by) |
| V-10 | Attribution current | Pass | Stored: "Licence Attribution (CC-BY 4.0). Source: Ministère des Finances du Québec, Comptes publics du gouvernement – Volume 2." Official French program and category names preserved. |
| V-11 | Label and data-level accuracy | Pass | `modal_label` and `ui_modal_title` = "Government Transfer Spending by Program"; `ui_tile_label` = "Transfer Spending"; `ui_scope_note` = "Program-level spending from the Québec Public Accounts (Volume 2). It shows programs and categories of beneficiaries, not named recipients."; every record has type "Program" |
| V-12 | Amount basis | Pass | Amounts are the fiscal year's actual results, not the budget; budget total is stored for reference only |
| V-13 | Personal information | Pass | No individual is named; only the 8 approved record fields are stored; the builder's raw sample rows are not stored |
| V-14 | Scope of write | Pass | `canada-qc-write-grants.cjs`, one run, one document; no other jurisdiction or collection touched |
| V-15 | Targeted read-back | Pass | One read of `CA-QC`: 37 fields; the same fields and the same 70 records as the dry-run payload (only `fetched_at` added); `records_stored` 70; `total_in_source` 70; `verification_status` = this record's ID; `cv_data_id` CV-DATA-QC-003 |
| V-16 | Live UI | Pass with open item | After the Refresh prompt loaded the new bundle, the Quebec modal reads: title "Quebec — Government Transfer Spending by Program"; subtitle with the program-level note and attribution; headline "Government Transfer Spending by Program $108.37B, FY 2025-2026 · top 70 programs by amount"; "Largest program $49.06B"; column "Program"; search placeholder "Search by program, ministry, or beneficiary category…"; 70 rows. Open item: the tile button still reads "Transfer Payments" instead of "Transfer Spending" because the tile does not yet read the new field (fix prepared separately). |

---

## 3. Transformation Notes

- Actual-results rows summed per portfolio × program; each program shows its largest beneficiary category and its share; top 100 by amount (70 programs exist); amounts in CAD.
- Builder: `engine/lib/subnational-transparency-ca-qc.cjs` (`buildGrants`, `discoverQcTransfersSource`); writer: `engine/canada-qc-write-grants.cjs` with `engine/lib/subnational-grants-write.cjs` (PR #9).
- The record fields keep the names used by the existing grants modal (`recipientName` holds the program name for this dataset, `dept` the ministry portfolio); the column header comes from `ui_recipient_column` = "Program".
- Run report: `engine/reports/canada-qc-write-grants-2026-11-29_22-46-32.json`.

---

## 4. Firestore Write Fields (36 plus `fetched_at`)

`actual_result_rows`, `budget_rows`, `cv_data_id`, `data_source`, `data_source_en`, `data_source_fr`, `detected_columns`, `discovery_note`, `fiscal_year`, `fmt_total_actual_transfers`, `fmt_total_budget_transfers`, `fmt_total_top100`, `jurisdiction_id`, `licence`, `licence_note`, `licence_url`, `modal_label`, `note`, `programs_not_listed_non_positive`, `records` (70), `records_stored`, `reporting_period`, `resource_url`, `source_url`, `total_after_filter`, `total_in_source`, `total_raw_actual_transfers`, `total_raw_budget_transfers`, `total_raw_top100`, `total_rows_in_source`, `ui_data_level`, `ui_modal_title`, `ui_recipient_column`, `ui_scope_note`, `ui_tile_label`, `verification_status`.

---

## 5. Final Decision

| Field | Value |
|---|---|
| **Decision** | APPROVED — written to Firestore |
| **Reason** | Official current source, expected schema, clear program/category-level label and scope note, totals reconcile, read-back matches the dry-run payload |
| **Conditions** | Must be displayed as program/category-level spending, never as grants to named recipients |
| **Write confirmed** | 2026-11-29, one run, one document |

---

## 6. Open item

The province-page tile still shows "Transfer Payments" instead of "Transfer Spending" (the modal heading is correct). A one-line correction to read the label from the loaded transparency fields is prepared in a separate change; no data change is needed.
