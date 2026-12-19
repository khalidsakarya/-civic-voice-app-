# CV-REG-001 — Data Source Register

| Field | Value |
|---|---|
| **Document ID** | CV-REG-001 |
| **Version** | 0.37 |
| **Status** | Draft |
| **Owner** | Founder / Data Lead |
| **Effective Date** | TBD — pending review |
| **Scope** | Civic Voice Canada only |
| **Related Documents** | CV-POL-002 Data Sources and Attribution Policy · CV-SOP-001 Data Verification SOP · CV-SOP-002 Monthly Data Update SOP |
| **Review Frequency** | Monthly; or when any source is added, changed, removed, or its licence status changes |

---

> ⚠️ **DRAFT — NOT YET IN EFFECT**
>
> This register is a working draft. Source entries are placeholders pending confirmation
> of exact URLs, reporting periods, Firestore collections, and display locations. All
> entries must be reviewed and verified against the live app before public launch.

---

## Purpose

This register is the master list of every official, public-sector, public registry,
open-government, PDF, CSV, API, website, or dataset source used by Civic Voice Canada
to display factual data.

---

## Core Rule

> **No factual number, public official profile, grant record, charity record, budget
> figure, salary figure, disclosure record, lobbying record, campaign finance record,
> or chart shall be displayed in Civic Voice Canada unless it has a documented entry
> in this register with a confirmed source URL, source owner, reporting period,
> licence/terms status, and fetched date — or is clearly marked as
> `Pending official source review` in the app UI.**
>
> This rule applies regardless of how the data was obtained, formatted, or presented.
> See CV-POL-002 for the full source eligibility and attribution policy.

---

## Definitions

### Licence Status

| Value | Meaning |
|---|---|
| **Approved** | Licence or terms of use reviewed and confirmed to permit display, transformation, and attribution as described. Compliance with attribution requirements documented. |
| **Review Required** | Licence or terms not yet fully reviewed. Source must not be used for public display until status is changed to Approved. |
| **Not Approved** | Licence or terms do not permit the intended use, or source is on the prohibited list in CV-POL-002 §4. Must not be used. |
| **Public Registry** | Source is a statutory public registry (e.g., CRA Charities Listings, Elections Canada). Use governed by public registry terms; confirm attribution requirement. |
| **Manual Review Only** | Source is available but requires manual download, human review, or PDF extraction. Cannot be automated; Data Lead must review each fetch cycle. |

### Verification Status

| Value | Meaning |
|---|---|
| **Verified** | Data extracted from this source has been spot-checked against the source and confirmed accurate for the current reporting period. |
| **Needs Review** | Source entry exists but has not been verified in the current cycle, or the source has been updated since the last verification. |
| **Blocked** | Source is online but blocks automated access (CAPTCHA, login wall, PDF-only, no API). Manual Review Only status applies. |
| **Deprecated** | Source has been replaced by a newer source or the data is no longer published. See Notes for replacement. |
| **Unavailable** | Source URL is unreachable or the dataset has been removed. `Source unavailable` label applied in app. |
| **Partial** | Source is accessible but the dataset is incomplete, covers only some of the expected records, or has known gaps. |

### Machine Readable

| Value | Meaning |
|---|---|
| **Yes** | Data is available via API, structured CSV, XLSX, or JSON that can be parsed without manual intervention. |
| **Partial** | Data is partially machine-readable (e.g., CSV with inconsistent formatting, HTML table requiring scraping, mixed PDF and data). |
| **No** | Data is available only as a PDF, scanned document, or web page with no structured data extract. Manual extraction required. |

---

## Register Table

> **How to read this table:**
> Each row is one data source. A single source may supply data for multiple app sections;
> use the Display Location and Firestore Collection columns to track where its data appears.
> Add a new row when a source is added. Update the row when a URL, licence, reporting period,
> or verification status changes. Do not delete rows — mark deprecated sources as Deprecated
> and add a Notes entry referencing the replacement.

---

### Federal Sources

| Field | SRC-FED-001 | SRC-FED-002 | SRC-FED-003 | SRC-FED-004 | SRC-FED-005 | SRC-FED-006 | SRC-FED-007 |
|---|---|---|---|---|---|---|---|
| **Source ID** | SRC-FED-001 | SRC-FED-002 | SRC-FED-003 | SRC-FED-004 | SRC-FED-005 | SRC-FED-006 | SRC-FED-007 |
| **Jurisdiction** | Federal | Federal | Federal | Federal | Federal | Federal | Federal |
| **Level** | Federal | Federal | Federal | Federal | Federal | Federal | Federal |
| **Data Category** | Economic / Statistical Indicators | Charity / Non-Profit Registry | Federal Budget | Public Accounts | Lobbying Registry | Elections / Campaign Finance | Conflict of Interest / Ethics |
| **Source Name** | Statistics Canada Key Indicators | CRA Charities Listings | Government of Canada Federal Budget | Public Accounts of Canada | Office of the Commissioner of Lobbying — Registry of Lobbyists | Elections Canada — Electoral Results and Campaign Finance | Office of the Conflict of Interest and Ethics Commissioner |
| **Source Owner** | Statistics Canada | Canada Revenue Agency (CRA) | Department of Finance Canada | Office of the Comptroller General | Office of the Commissioner of Lobbying of Canada | Elections Canada | Office of the Conflict of Interest and Ethics Commissioner |
| **Source URL** | Main: https://www.statcan.gc.ca · Open data: https://www150.statcan.gc.ca/n1/en/type/data · API: https://www.statcan.gc.ca/en/developers/wds · **Specific dataset URL: TBD — confirm which indicators are in scope** | [apps.cra-arc.gc.ca/ebci/hacc/srch/pub/dsplyBscSrch](https://apps.cra-arc.gc.ca/ebci/hacc/srch/pub/dsplyBscSrch) / open.canada.ca T3010 dataset | Budget page: https://www.canada.ca/en/department-finance/services/publications/federal-budget.html · Fiscal Reference Tables (XLSX): https://www.canada.ca/en/department-finance/services/publications/fiscal-reference-tables.html · Open data: https://open.canada.ca/data/en/organization/fin | TBS Public Accounts: https://www.canada.ca/en/treasury-board-secretariat/services/reporting-government-spending/public-accounts-canada.html · Proactive disclosure (grants/contributions CSV): https://open.canada.ca — **confirm exact dataset ID** | [lobbycanada.gc.ca](https://lobbycanada.gc.ca) | [elections.ca](https://www.elections.ca) | [ciec-ccie.gc.ca](https://www.ciec-ccie.gc.ca) |
| **Licence / Terms** | Statistics Canada Open Licence — https://www.statcan.gc.ca/en/reference/licence | OGL-Canada 2.0 (open.canada.ca dataset) / CRA web terms for web search interface | OGL-Canada 2.0 — https://open.canada.ca/en/open-government-licence-canada | OGL-Canada 2.0 — https://open.canada.ca/en/open-government-licence-canada | OGL-Canada 2.0 — https://open.canada.ca/en/open-government-licence-canada | OGL-Canada 2.0 — https://open.canada.ca/en/open-government-licence-canada | Parliament of Canada website terms — parl.gc.ca/SiteInformation/Terms (OGL-Canada does not apply) |
| **Licence Status** | **Approved** (Statistics Canada Open Licence confirmed — CV-SRC-REV-001 v0.2) | **Approved** (OGL-Canada 2.0 — open.canada.ca path — CV-SRC-REV-002 v0.2) | **Approved** (OGL-Canada 2.0 confirmed — CV-SRC-REV-003 v0.2) | **Approved** (OGL-Canada 2.0 confirmed — CV-SRC-REV-004 v0.2) | **Approved** (OGL-Canada 2.0 — CV-SRC-REV-005 v0.2) | **Approved** (OGL-Canada 2.0 — CV-SRC-REV-006 v0.2) | **Public Registry** (Parliament website terms — CV-SRC-REV-007 v0.2) |
| **Reporting Period** | TBD — varies by indicator | Most recent T3010 filing year available | TBD — confirm budget year (e.g., FY 2024–25) | TBD — most recent Public Accounts year | TBD — rolling / current Parliament | TBD — 45th General Election + historical | TBD — most recent disclosure year |
| **Update Frequency** | Varies — monthly / quarterly / annual by indicator | Annual (T3010 filings published on lag) | Annual (budget day) | Annual (fall tabling) | Continuous (lobbyist registration updates) | Post-election; periodic for campaign finance | Annual / on disclosure |
| **App Update Frequency** | TBD | TBD | Annual | Annual | TBD — monthly check | Post-election; annual campaign finance | Annual |
| **Fetch Method** | Web Data Service API (JSON) or CSV download — **confirm per specific dataset** | TBD — open.canada.ca CSV download or CRA search | Recommended: XLSX download from Fiscal Reference Tables page. Fallback: PDF extraction. Confirm at first fetch. | Recommended: CSV download from open.canada.ca proactive disclosure grants/contributions dataset. Fallback: PDF Public Accounts volumes. | TBD — lobbycanada.gc.ca API or CSV download | TBD — elections.ca open data files | TBD — PDF / web |
| **Machine Readable?** | Yes for most public datasets (API/CSV) — **confirm per specific dataset** | Partial (open.canada.ca CSV; CRA search is HTML) | **Yes (Fiscal Reference Tables XLSX) / Partial (PDF budget)** — recommended path: XLSX | **Yes (proactive disclosure CSV on open.canada.ca) / Partial (Public Accounts PDF)** — recommended path: CSV | Yes (lobbycanada.gc.ca has search and CSV export) | Yes (elections.ca open data files) | No (PDF / web) |
| **Personal Information Risk** | Low — aggregate statistical data | Low — organisation records, not individuals | Low — aggregate | Low — aggregate | Medium — named lobbyists and registrants | Medium — named candidates; financial disclosures | High — named public officials; financial disclosures |
| **Public Figure / Official Data?** | No | No (organisations) | No | No | Yes — named registrants and lobbyists | Yes — named candidates | Yes — named public officials |
| **Transformation Performed** | TBD | TBD — grouping by province/category planned | TBD — departmental spending grouping planned | TBD — departmental grouping planned | TBD | TBD | TBD |
| **Display Location in App** | TBD — Economic Indicators section | TBD — Charities section | TBD — Federal Budget section | TBD — Public Accounts section | TBD — Lobbying section | TBD — Elections section | TBD — Ethics / Disclosures section |
| **Firestore Collection** | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| **Last Fetched Date** | Not yet fetched | Not yet fetched | Not yet fetched | Not yet fetched | Not yet fetched | Not yet fetched | Not yet fetched |
| **Last Verified Date** | Not yet verified | Not yet verified | Not yet verified | Not yet verified | Not yet verified | Not yet verified | Not yet verified |
| **Verification Status** | Needs Review | Needs Review | Needs Review | Needs Review | Needs Review | Needs Review | Needs Review |
| **Manual Review Flag Needed?** | TBD | TBD | Yes — PDF extraction may require manual review | Yes — PDF extraction may require manual review | TBD | TBD | Yes — PDF / manual extraction required |
| **Notes** | **Step 23 (2026-08-02):** Licence Approved (Statistics Canada Open Licence). Source owner confirmed. Attribution: "Source: Statistics Canada, [Dataset name], [reporting period]. Adapted from Statistics Canada under the Statistics Canada Open Licence." **Blocking:** Specific dataset(s)/indicators not yet defined — source URL at dataset level, reporting period, and fetch method are TBD. See CV-SRC-REV-001 v0.2. **2026-12-10:** The Government Statistics indicators are now defined at dataset level as **SRC-FED-016** (14 tables and series, Statistics Canada Open Licence). The national unemployment rate (table 14-10-0287-01) keeps its own verification record (CV-DATA-002). | **Step 24 (2026-08-02):** Licence Approved (OGL-Canada 2.0 — open.canada.ca path). Source owner confirmed (CRA). open.canada.ca registered charities dataset is preferred path — confirm exact dataset ID at fetch. Attribution: "Source: Canada Revenue Agency — Registered Charities database, Government of Canada (open.canada.ca). Contains information licensed under the Open Government Licence – Canada. Data reflects T3010 filings for [fiscal year]. Fetched [date]." Display rules: factual status, registration number, name, and category only; do not display director names without separate privacy assessment; no charity effectiveness ratings. See CV-SRC-REV-002 v0.2. | **Step 23 (2026-08-02):** Licence Approved (OGL-Canada 2.0). Source URLs confirmed. Preferred path: Fiscal Reference Tables XLSX. Attribution: "Source: Department of Finance Canada — Federal Budget [year], Government of Canada. Contains information licensed under the Open Government Licence – Canada. Fetched [date]." Reporting year and fetch date TBD. See CV-SRC-REV-003 v0.2. | **Step 23 (2026-08-02):** Licence Approved (OGL-Canada 2.0). Source URLs confirmed. Preferred path: proactive disclosure grants/contributions CSV on open.canada.ca (confirm dataset ID). Attribution: "Source: Receiver General for Canada — Public Accounts of Canada [fiscal year], Government of Canada. Contains information licensed under the Open Government Licence – Canada. Fetched [date]." Reporting year and fetch date TBD. See CV-SRC-REV-004 v0.2. | **Step 24 (2026-08-02):** Licence Approved (OGL-Canada 2.0). Source owner confirmed (Office of the Commissioner of Lobbying of Canada). Bulk CSV download available at lobbycanada.gc.ca/en/open-data/ — confirm exact file URL at fetch. Attribution: "Source: Office of the Commissioner of Lobbying of Canada — Registry of Lobbyists (lobbycanada.gc.ca). Contains information licensed under the Open Government Licence – Canada. Data current as of [fetched date]." **HIGH-RISK:** Named lobbyists and DPOHs — second reviewer required before named-DPOH or communication-report data is displayed. Must not infer influence, corruption, or misconduct. CV-REG-002 update required before Firestore write. See CV-SRC-REV-005 v0.2. | **Step 24 (2026-08-02):** Licence Approved (OGL-Canada 2.0). Source owner confirmed (Elections Canada). Machine-readable: Yes (election results CSV/XML); Partial (campaign finance). 45th General Election results available on elections.ca — confirm specific open data file URL. Attribution (election results): "Source: Elections Canada — [Election name] results (elections.ca). Contains information licensed under the Open Government Licence – Canada. Fetched [date]." Attribution (campaign finance): "Source: Elections Canada — Political Entities Financial Returns (elections.ca). Contains information licensed under the Open Government Licence – Canada. Financial return data for [election/fiscal year]. Fetched [date]." **HIGH-RISK:** Second reviewer required for named donor / campaign finance display. CV-REG-002 update required. See CV-SRC-REV-006 v0.2. | **Step 24 (2026-08-02):** Classified as Public Registry (Parliament website terms). Source owner confirmed (Office of the Conflict of Interest and Ethics Commissioner). Machine-readable: No — PDF/HTML only. Manual Review Only — no automated pipeline. Attribution: "Source: Office of the Conflict of Interest and Ethics Commissioner of Canada (ciec-ccie.parl.gc.ca). [Report name and date]. [Direct link to official report.]" **HIGHEST RISK:** Second reviewer mandatory per record; must link to official report for every displayed finding; no paraphrase or editorialization. CV-REG-002 update required. See CV-SRC-REV-007 v0.2. |

### Federal Sources (continued): Parliament

| Field | SRC-FED-008 |
|---|---|
| **Source ID** | SRC-FED-008 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Legislation: bills before Parliament |
| **Source Name** | LEGISinfo |
| **Source Owner** | Library of Parliament, on the Parliament of Canada website (managed jointly by the Senate, the House of Commons and the Library of Parliament) |
| **Source URL** | Site: https://www.parl.ca/legisinfo/en/overview · Bills list (JSON): https://www.parl.ca/legisinfo/en/bills/json?parlsession=45-1 · Bill record (JSON): https://www.parl.ca/legisinfo/en/bill/45-1/{number}/json · Bill page (linked in the app): https://www.parl.ca/legisinfo/en/bill/45-1/{number} · Listed on the House of Commons Open Data page: https://www.ourcommons.ca/en/open-data |
| **Licence / Terms** | Parliament of Canada website terms (https://www.parl.ca/ImportantNotices-e.html): content is covered by the Copyright Act; "permission to reproduce … may be sought from the appropriate source". Reproduction of proceedings: House of Commons Speaker's Permission (accurate, not presented as official, not for commercial purposes or financial gain; https://www.ourcommons.ca/en/important-notices) and the Senate's Permission to Reproduce (https://sencanada.ca/en/important-notices/permission-regarding-reproduction/). OGL-Canada does not apply. |
| **Licence Status** | **Public Registry** (Parliament website terms, as for SRC-FED-007). Bill metadata is factual and published as open data; **a written reuse clarification is pending** (request drafted in docs/mp-roster-licence-request.md, to cover LEGISinfo as well). |
| **Reporting Period** | 45th Parliament, 1st session (from 2025-05-26), current status as of the fetch |
| **Update Frequency** | Continuous while Parliament sits |
| **App Update Frequency** | Weekly read-only freshness check (`.github/workflows/federal-freshness-check.yml`, once merged); writes only on approval of a plan hash |
| **Fetch Method** | JSON list plus per-bill JSON, deterministic normalisation, no AI (`engine/lib/legisinfo.cjs`, `engine/canada-legisinfo-ingest.cjs`); guarded writer `engine/canada-legisinfo-write.cjs` |
| **Machine Readable?** | Yes (JSON, XML) |
| **Personal Information Risk** | Low: bill metadata; sponsors are public office holders named in their official capacity |
| **Public Figure / Official Data?** | Yes: bill sponsors (public office holders) |
| **Transformation Performed** | Field selection; deterministic status category (in progress, royal assent, ended, outside the order of precedence, other); dates trimmed to the official calendar day. No summaries, scores or predictions. |
| **Display Location in App** | Federal hub → Legislative Hub → Ongoing Parliamentary and Signed Bills (search, filters, 20 per page); Parliamentary Bills screen |
| **Firestore Collection** | `bills` (ids `legisinfo-{parliament}-{session}-{c or s}-{number}`, `officialSource: 'legisinfo'`) |
| **Last Fetched Date** | 2026-12-02 01:42 UTC (data written to Firestore); read-only re-check 2026-12-05 |
| **Last Verified Date** | 2026-12-02 (read-back: 205/205, 0 mismatches); re-confirmed 2026-12-05 (205 documents identical to the approved plan) |
| **Verification Status** | **Verified** for the import of 2026-12-01 (CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA). **Needs Review** for currency: 2 new bills and 16 status updates found on 2026-12-05 are pending approval. |
| **Manual Review Flag Needed?** | No for routine status updates; yes for an unrecognised status wording (reported as category "other" and a warning, never guessed) |
| **Notes** | **2026-12-05:** Added. Presentation requirements: (1) every bill links to its official LEGISinfo page (in place); (2) the bills screens state the source and that the content is not an official version (to add; the site-wide non-affiliation statement is in place); (3) only fields copied from LEGISinfo are shown, with no AI summaries, arguments or predictions; (4) seeded and legacy bill records (`ca-bill-*`, openparliament-derived) are never shown (client filter and Firestore rules). Import record: CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA (plan SHA-256 efbc20bd23da20e6566b7076611bc1ebebfaf3791d15e9f1f4cd2ab9a28438f3). |

| Field | SRC-FED-009 |
|---|---|
| **Source ID** | SRC-FED-009 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Parliament: Senate roster (sitting senators) |
| **Source Name** | Senate of Canada: senators list |
| **Source Owner** | Senate of Canada |
| **Source URL** | Senators page: https://sencanada.ca/en/senators/ · List data loaded by that page: https://sencanada.ca/umbraco/surface/SenatorsAjax/GetSenators?displayFor=senatorslist&Lang=en · Senator page (source of the numeric `senatorId`; linked in the app): https://sencanada.ca/en/senators/{slug}/ |
| **Licence / Terms** | Parliament of Canada website terms (https://www.parl.ca/ImportantNotices-e.html) and the Senate's Permission to Reproduce (https://sencanada.ca/en/important-notices/permission-regarding-reproduction/). OGL-Canada does not apply. |
| **Licence Status** | **Public Registry** (Parliament website terms, as for SRC-FED-007 and SRC-FED-008). The roster fields are factual; **a written reuse clarification from the Senate of Canada is pending**. |
| **Reporting Period** | Current composition of the Senate as of the fetch (105 seats) |
| **Update Frequency** | On appointment, retirement, resignation or change of parliamentary group |
| **App Update Frequency** | Manual read-only review; writes only on Founder approval of an exact plan hash. Not yet in the weekly freshness check. |
| **Fetch Method** | HTML list (exact table structure; group labels from the page's own filter) plus each senator's page for the `senatorId`, paced; deterministic parsing, no AI (`engine/lib/senate-roster.cjs`, `engine/canada-senate-roster-ingest.cjs`); guarded writer `engine/canada-senate-roster-write.cjs` (create or merge into official Senate records only; senators who leave the list are marked `status: 'former'`, never deleted) |
| **Machine Readable?** | Partial (structured HTML table; no published API or open dataset) |
| **Personal Information Risk** | Low: public office holders named in their official capacity; no photographs, biographies, contact details or gender stored |
| **Public Figure / Official Data?** | Yes: senators |
| **Transformation Performed** | Field selection; name split into first, last and sort names; province code from the fixed seat table; dates trimmed to the official calendar day; group and vacancy counts derived from the records. No summaries, scores or ratings. |
| **Display Location in App** | Federal hub → Federal Parliament → Senate tab, and the Senate view. **Not yet activated:** the screens show "Senate roster pending official data" until `CA_SENATE_ACTIVATION` is set to `'official'` (separate approval). |
| **Firestore Collection** | `members` (ids `ca-sen-{senatorId}`, `officialSource: 'sencanada'`, `chamber: 'Senate'`, vote ids `ca-senator:{senatorId}`) |
| **Last Fetched Date** | 2026-12-05 05:02:36 UTC (written to Firestore 05:04:59 to 05:05:06 UTC) |
| **Last Verified Date** | 2026-12-05 (read-back: 92/92 exact, 2,208 fields, 0 differences; re-run: 0 creates, 0 updates, 92 unchanged) |
| **Verification Status** | **Verified** for the import of 2026-12-05 (CV-REC-001-2026-12-05-SENATE-ROSTER-IMPORT-CA) |
| **Manual Review Flag Needed?** | Yes for any change to the list structure, columns or group labels (the run is refused, never guessed) |
| **Notes** | **2026-12-05:** Added. Replaces the former hard-coded roster (removed; CV-LAUNCH-DEC-001). Presentation requirements: (1) every senator links to the official senator page; (2) only the factual roster fields are shown, with no photographs, biographies or contact details, until the reuse clarification is answered; (3) legacy senator panel records (`CA-SEN-<name>` votes, attendance, bios, committees, expenses) stay quarantined (`senateLegacyRecords`). Import record: CV-REC-001-2026-12-05-SENATE-ROSTER-IMPORT-CA (plan SHA-256 6d6ca036f92b1117b02e48177758672c0656dbb31a7aba6fa87626a857831b01). |

| Field | SRC-FED-010 | SRC-FED-011 |
|---|---|---|
| **Source ID** | SRC-FED-010 | SRC-FED-011 |
| **Jurisdiction** | Federal | Federal |
| **Level** | Federal | Federal |
| **Data Category** | Executive: federal ministry (identity, House title, start date) | Executive: Cabinet membership, full titles and order; Secretaries of State |
| **Source Name** | House of Commons: Current Ministry | Office of the Prime Minister: Cabinet; Secretaries of State |
| **Source Owner** | House of Commons of Canada | Office of the Prime Minister |
| **Source URL** | XML: https://www.ourcommons.ca/members/en/ministries/xml · Member page (linked in the app): https://www.ourcommons.ca/members/en/{PersonId} | https://www.pm.gc.ca/en/cabinet · https://www.pm.gc.ca/en/secretaries-state |
| **Licence / Terms** | Parliament of Canada website terms (https://www.parl.ca/ImportantNotices-e.html) and the House of Commons Important Notices (https://www.ourcommons.ca/en/important-notices). OGL-Canada does not apply. | pm.gc.ca Important Notices: non-commercial reproduction allowed with due diligence on accuracy, attribution to the Office of the Prime Minister, and no claim of an official version or of affiliation. Commercial reproduction needs written permission from the Privy Council Office. Photographs and government symbols may not be reproduced. |
| **Licence Status** | **Public Registry** (as SRC-FED-008). The fields are factual; **a written reuse clarification is pending** (`docs/mp-roster-licence-request.md`). | **Permitted, non-commercial**, under the conditions above. |
| **Reporting Period** | Current ministry as of the fetch | Current ministry as of the fetch |
| **Update Frequency** | On any appointment, resignation or shuffle | On any appointment, resignation or shuffle |
| **App Update Frequency** | Manual read-only review; writes only on Founder approval of an exact plan hash | Same run as SRC-FED-010 |
| **Fetch Method** | XML; deterministic parsing, no AI (`engine/lib/ministry-roster.cjs`, `engine/canada-ministry-ingest.cjs`); guarded writer `engine/canada-ministry-write.cjs` (create or merge into official ministry records only; departures marked `status: 'former'`, never deleted) | HTML cards (exact structure; one name and one role per card; photo markup ignored); same scripts. The House feed and both pages must list exactly the same people, or the run is refused. |
| **Machine Readable?** | Yes (XML) | Partial (structured HTML) |
| **Personal Information Risk** | Low: public office holders named in their official capacity; no photographs, biographies or contact details stored | Same |
| **Public Figure / Official Data?** | Yes: Prime Minister, ministers, Secretaries of State | Yes |
| **Transformation Performed** | Field selection; name split as published | Titles and listed names stored verbatim; order of precedence from the page order. No summaries, scores or ratings. |
| **Display Location in App** | Prime Minister screen → Cabinet Members. **Not yet activated:** "Cabinet roster pending official data" until the `ministers` read rule is deployed and `CA_CABINET_ACTIVATION` is set to `'official'` (separate approvals). | Same |
| **Firestore Collection** | `ministers` (ids `ca-min-{PersonId}`, `officialSource: 'ourcommons-ministry'`; no vote ids) | Same documents (`title`, `pmListedName`, `precedence`, `inCabinet`, `pmSourceUrl`) |
| **Last Fetched Date** | 2026-12-05 23:14:18 UTC (written to Firestore 23:16:00 to 23:16:03 UTC) | Same |
| **Last Verified Date** | 2026-12-06 (read-back: 38/38 exact, 912 fields, 0 differences; re-run: 0 creates, 0 updates, 38 unchanged) | Same |
| **Verification Status** | **Verified** for the import of 2026-12-05 (CV-REC-001-2026-12-05-MINISTRY-IMPORT-CA) | Same |
| **Manual Review Flag Needed?** | Yes when the sources disagree about a person (rejected) or a Cabinet title does not contain the House title (warning; both stored) | Same |
| **Notes** | **2026-12-06:** Added. Replaces the obsolete Canadian `department_heads` records on the Prime Minister screen. Those records are kept unchanged and are no longer read. Import record: CV-REC-001-2026-12-05-MINISTRY-IMPORT-CA (plan SHA-256 b674c0ddf2452ef23c896df3b7fffb7738b1508acd56af764c4faa8337e2fde2). | **2026-12-06:** Added. Displayed titles come from this source; the House title is kept as `titleHoc` for comparison. |


### Federal Sources (continued): Government organizations

| Field | SRC-FED-012 |
|---|---|
| **Source ID** | SRC-FED-012 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Executive: federal departments, agencies, Crown corporations and agents of Parliament (identity, portfolio, appropriate minister titles, mandate, links); Public Accounts authorities and expenditures; transfer payments; planned and actual spending and FTEs |
| **Source Name** | GC InfoBase open datasets (Inventory of Federal Organizations and Interests, Public Accounts, Departmental Plans and Departmental Results Reports) |
| **Source Owner** | Treasury Board of Canada Secretariat |
| **Source URL** | Dataset: https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f (files used: organizations, reference values, expenditures and authorities by vote, transfer payments, planned and actual results by program; for Budget Distribution also expenditures by standard object `eso_eac_en.csv`, Federal Programs `programs.csv` and Federal Programs actual and planned spending `programs_spending.csv`) · Website and evaluation links: https://cdn-rdc.ea-ad.ca/InfoBase/lookups_en.json.js · Open-government organization codes (for proactive-disclosure search links): https://open.canada.ca/data/api/3/action/organization_list?all_fields=true&limit=1000 · Organization profile (linked in the app): https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept/{orgId}/intro |
| **Licence / Terms** | Open Government Licence – Canada (https://open.canada.ca/en/open-government-licence-canada) |
| **Licence Status** | **Approved** (OGL-Canada 2.0) |
| **Reporting Period** | Organizations: the latest inventory year in the file. Public Accounts: the latest five fiscal years (2025-26 at the 2026-12-06 offline check). Planned figures: the latest Departmental Plan year (2025-26). Actual FTEs: the latest Departmental Results year (2024-25). Each figure carries its fiscal year on screen. |
| **Update Frequency** | Inventory: as organizations change; Public Accounts: annually (autumn); Departmental Plans and Results: annually |
| **App Update Frequency** | Weekly guarded refresh (`.github/workflows/canada-federal-organizations-update.yml`, Mondays 11:10 UTC), activated by the Founder (repository variable `CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED`) after the first approved import and a successful manual check run (GitHub Actions run 47957929098, 2026-12-08). Each run writes only when the content hash changes. Budget Distribution has its own guarded refresh (`.github/workflows/canada-federal-budget-update.yml`, Mondays 12:10 UTC), disabled until the Founder sets `CA_BUDGET_AUTO_UPDATE_ENABLED` after the first approved import. |
| **Fetch Method** | CSV and JSON over HTTPS; deterministic normalisation, no AI (`engine/lib/canada-federal-organizations.cjs`); guarded updater `engine/canada-federal-organizations-update.cjs` (one managed document; writes only when the content hash changes; refuses a count drop over 10 %, more than 10 removed organizations or a Public Accounts year going backwards; backup before every write) |
| **Machine Readable?** | Yes (CSV, JSON) |
| **Personal Information Risk** | None: organizational and financial data. Ministers are not copied; the screen shows the office holder from SRC-FED-010 / SRC-FED-011 only when exactly one current member of the ministry holds the exact official title. |
| **Public Figure / Official Data?** | Official organizational data |
| **Transformation Performed** | Field selection; active organizations of seven institutional forms only (ministerial departments, departmental agencies, service agencies, special operating agencies, departmental corporations, agents of Parliament, Crown corporations); Public Accounts summed by organization and fiscal year across votes and statutory items; transfer payments summed by type; FTEs and planned spending summed across programs. Budget Distribution: Public Accounts authorities, expenditures and expenditures by standard object per organization and fiscal year (revenues credited to the vote kept as published negative amounts); program planned (Departmental Plan) and actual (Departmental Results Report) spending with program names and core responsibilities; each breakdown reconciled to the Public Accounts expenditures (difference above $5 reported, never adjusted); planned and actual compared only per program where both are published for the same year. No scores, ratings, efficiency or waste measures. |
| **Display Location in App** | Federal hub → Government Ministries, live since 2026-12-08 (browse, search, type and portfolio filters) → organization page (mandate, responsible ministers, spending, transfers, people and plans, transparency links). Budget Distribution tab on the organization page (fiscal year, authorities vs planned vs actual, expenditures by standard object, spending by program, planned versus actual): not yet live, requires the code change and the approved first import. |
| **Firestore Collection** | `federal_departments`, single document `ca-federal-organizations` (`officialSource: 'gc-infobase'`, `data_refresh.managed_by` set by the updater). The older hand-entered Canadian documents in the same collection, and `department_expenses`, `budget_validation` and `department_heads` for Canada, are kept unchanged and are no longer read. Budget Distribution: `ca-federal-budget-summary` and `ca-federal-budget-<fy>` in the same collection (`jurisdiction: 'CA-FED-BUDGET'`, managed by `engine/canada-federal-budget-update.cjs`); not yet written. |
| **Last Fetched Date** | 2026-12-08 00:51:08 UTC (written to Firestore 00:51:08 to 00:51:29 UTC) |
| **Last Verified Date** | 2026-12-08 (read-back: content SHA-256 equal to the approved value, 162/162 organizations, 935 financial figures and 616 Public Accounts rows identical to the approved plan, 0 differences; independent re-derivation from the raw files: 0 differences; older Canadian records unchanged) |
| **Verification Status** | **Verified** for the import of 2026-12-08 (CV-REC-001-2026-12-08-FEDERAL-ORGANIZATIONS-IMPORT-CA) |
| **Manual Review Flag Needed?** | Yes when a safety limit refuses a run, or when a GC InfoBase minister title matches no current minister (the title is shown alone, never guessed) |
| **Notes** | **2026-12-06:** Added. Replaces the hard-coded list of 15 ministries and the hand-entered budgets, FTEs, grants, travel and hospitality figures and minister names. Citizen-opinion counters of those 15 ministries keep their `department_votes` ids. Deputy heads are not shown (no maintainable official dataset). Audit coverage is a link to the Office of the Auditor General's reports, not a per-organization record. Runbook: `docs/federal-organizations.md`. **2026-12-08:** First import approved and applied (content SHA-256 5306085108db4b339a9113149a129c9fce8ee82246ef3596ee479ac8f543965a): 162 organizations (22 ministerial departments, 52 departmental agencies, 3 service agencies, 16 special operating agencies, 17 departmental corporations, 6 agents of Parliament, 46 Crown corporations); Public Accounts to 2025-26, results 2024-25, plans 2025-26. The 212 older Canadian `federal_departments` documents and the Canadian `department_expenses` (145), `budget_validation` (197) and `department_heads` (40) records were confirmed unchanged by per-document hashes before and after the write. The 15 legacy opinion-poll ids are kept; `department_votes` held no documents at the time. **2026-12-08 (Budget Distribution, phase 1):** read-only check of the official files: standard objects and program actual spending each reconcile to the Public Accounts expenditures for every organization with a breakdown, 2021-22 to 2025-26; 127 of 162 profiles have figures (the 35 without are 16 special operating agencies reported within their parent department, 16 Crown corporations and 3 others). First write pending approval of the plan hash. |

---

### Federal Sources (continued): Government contracts

| Field | SRC-FED-013 |
|---|---|
| **Source ID** | SRC-FED-013 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Procurement: contracts over $10,000 awarded by federal organizations, their amendments, and standing offer and supply arrangement agreements, as proactively disclosed |
| **Source Name** | Proactive Publication - Contracts over $10,000 |
| **Source Owner** | Treasury Board of Canada Secretariat (data reported by each federal organization) |
| **Source URL** | Dataset: https://open.canada.ca/data/en/dataset/d8f85d91-7dec-4fd1-8055-483b77225d8b · Data API (resource fac950c0-00d5-4ec1-a4d3-9cbebf98a305): https://open.canada.ca/data/en/api/3/action/datastore_search · Field definitions and codes: https://open.canada.ca/data/en/recombinant-published-schema/contracts.json · Record links (in the app): https://search.open.canada.ca/contracts/record/{owner_org},{reference_number} and, for the amendment history, https://search.open.canada.ca/contracts/record/{owner_org},{procurement_id}?amendments · Search: https://search.open.canada.ca/contracts/ |
| **Licence / Terms** | Open Government Licence – Canada (https://open.canada.ca/en/open-government-licence-canada) |
| **Licence Status** | **Approved** (OGL-Canada 2.0) |
| **Reporting Period** | The last three fiscal years with ended quarters, ended quarters only (at the 2026-12-08 offline check: 2026-27 Q1 to Q2, 2025-26 Q1 to Q4, 2024-25 Q1 to Q4). Each figure carries its fiscal year and quarter on screen; a partial year is labelled. Years that leave the window are kept as last stored. |
| **Update Frequency** | Quarterly, by each organization after the quarter ends; late and corrected disclosures can appear afterwards |
| **App Update Frequency** | Weekly guarded refresh prepared (`.github/workflows/canada-federal-contracts-update.yml`, Tuesdays 12:20 UTC), **disabled** until the Founder sets the repository variable `CA_CONTRACTS_AUTO_UPDATE_ENABLED` after the first approved import and a successful manual check run. Each run writes only the documents whose content hash changed. |
| **Fetch Method** | CKAN datastore API over HTTPS, one reporting period at a time, paged until the published total is reached (a short or failed read stops the run before any Firestore access); deterministic grouping and aggregation, no AI (`engine/lib/canada-federal-contracts-dataset.cjs`); guarded updater `engine/canada-federal-contracts-update.cjs` (first import only with the approved plan SHA-256; refuses a lost fiscal year or quarter, a quarter falling below 95 % of its stored rows, or a selection shrinking below 90 %; unmanaged documents with the same ids are never overwritten; backup before every write; one transaction) |
| **Machine Readable?** | Yes (JSON API, CSV) |
| **Personal Information Risk** | Low. Supplier names are businesses as reported by departments; some suppliers are individuals contracted under their own name. Only the reported name is shown; no address, postal code or buyer name is copied. |
| **Public Figure / Official Data?** | Official proactive-disclosure data |
| **Transformation Performed** | Disclosure rows are grouped into contracts by procurement number, supplier and department (the same rules as the earlier 100-contract selection, `engine/lib/canada-federal-contracts.cjs`). Per fiscal year: contracts (instrument C, counted once; re-disclosure in a later quarter counted once), amendments (instrument A, net amendment value), standing offers and supply arrangements (instrument SOSA, counted, no value) are kept separate; totals by quarter, department, solicitation procedure (official codes; competitive = OB, ST, TC; non-competitive = TN; ACAN shown separately), commodity type and supplier name (exact normalised name; top 25 and the top-10 share). Contracts disclosed by more than one department under the same procurement number are flagged, never merged. The 1,000 largest contracts with a disclosure in each year (by last disclosed total value) are stored with their original value, amended total and the year's amendments. No waste, efficiency, risk or suspicious-activity measures. |
| **Display Location in App** | Federal hub → Government Contracts (overview, limitations, competitive and non-competitive split, analysis by quarter, department and supplier, searchable and filterable list of the largest contracts, official search link) → contract page (original value and amended total, amendments, dates, procedure, record links, link to the organization page). Organization pages (SRC-FED-012) link to that organization's contracts. Live since 2026-12-08. |
| **Firestore Collection** | `government_contracts`: `ca-fed-contracts-summary` and `ca-fed-contracts-<fiscal year>-<part>` (`jurisdiction: 'CA-FED-CONTRACTS'`, `officialSource: 'tbs-proactive-contracts'`, `data_refresh.managed_by` set by the updater). The earlier 100 `ca-fed-contract-NNN` documents (`CA-FED-SELECTION`, 2025-26), the 500 jurisdiction `'CA'` documents written on 2026-05-11 (a small partial set of disclosure rows from ten reporting periods, 2023-24 Q1 to 2025-26 Q2), the `contracts` collection and `summary_stats/contract_stats` are kept unchanged and are no longer read for Canada. |
| **Last Fetched Date** | 2026-12-08 (first import, written to production) |
| **Last Verified Date** | 2026-12-10 (records cross-check: approved plan, import report, production read-back, manual workflow checks and current Firestore write provenance). Production verification of 2026-12-08 after the import: all 7 stored documents identical to the approved plan; 224,053 disclosures over 10 quarters re-checked against the raw official rows, contracts plus net amendments equal to the totals to the cent in every year, breakdowns add up, no double counting; historical contract records (100 earlier selection documents, 500 older documents, the `contracts` collection and `summary_stats/contract_stats`) unchanged; live screens checked without voting. Manual workflow check on main succeeded (run 48183201187, 2026-12-08); on 2026-12-10 all 7 documents were still as created by the approved import (never updated since) |
| **Verification Status** | **Verified** for the import of 2026-12-08 (approved plan SHA-256 `f6249977699c12c26f0c5dea219ed4f58fed48cb42f2e8f5358a8a06c06b5aff`, project `civic-voice-5ea94`, 7 documents created) |
| **Manual Review Flag Needed?** | Yes when a safety limit refuses a run, or when the official row count of a quarter falls |
| **Notes** | **2026-12-08:** Added. Supersedes the 100-contract selection written by `engine/canada-federal-contracts-write.cjs` (its fetch is limited by the API's 1,000-row page cap and is not used again). Limitations shown on screen: only contracts over $10,000 that organizations report; values are commitments, not payments; amendments count in the year disclosed; cross-department disclosures may be counted more than once; supplier names are not reconciled across spellings. Runbook: `docs/federal-contracts.md` (added with the Government Contracts code change). First write pending approval of the plan SHA-256 from a fresh read-only check after that change is merged. **2026-12-08:** first import approved, applied and verified (plan SHA-256 `f6249977…5aff`; an earlier approved hash, `9ea16787…`, was refused by the updater because the official source changed before the write, and was superseded by a fresh check and approval). |


| Field | SRC-FED-014 |
|---|---|
| **Source ID** | SRC-FED-014 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Grants and contributions awarded by federal organizations (recipient, location, amount, funding type, program and purpose, dates), their amendments and quarterly nil reports, as proactively disclosed |
| **Source Name** | Proactive Disclosure - Grants and Contributions |
| **Source Owner** | Treasury Board of Canada Secretariat (data reported by each federal organization) |
| **Source URL** | Dataset: https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013 · Full file (resource 1d15a62f-5656-49ad-8c88-f40ce689d831): https://open.canada.ca/data/dataset/432527ab-7aac-45b5-81d6-7597107a7013/resource/1d15a62f-5656-49ad-8c88-f40ce689d831/download/grants.csv · Nil reports (resource 4e4db232-f5e8-43c7-b8b2-439eb7d55475) · Row count: https://open.canada.ca/data/en/api/3/action/datastore_search?resource_id=1d15a62f-5656-49ad-8c88-f40ce689d831&limit=0 · Field definitions and codes: https://open.canada.ca/data/en/recombinant-published-schema/grants.json · Reporting rules: https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32563 · Record links (in the app): https://search.open.canada.ca/grants/record/{owner_org},{ref_number},current (and ?amendments) |
| **Licence / Terms** | Open Government Licence – Canada (https://open.canada.ca/en/open-government-licence-canada) |
| **Licence Status** | **Approved** (OGL-Canada 2.0) |
| **Reporting Period** | The last three fiscal years with an ended quarter, ended quarters only (at the 2026-12-08 offline check: 2026-27 Q1 to Q2, 2025-26, 2024-25). Each record carries its fiscal year and quarter from its reference number; a partial year is labelled. |
| **Update Frequency** | Quarterly, by each organization within 30 days after the quarter ends; the file is regenerated daily and late or corrected disclosures can appear afterwards |
| **App Update Frequency** | Weekly guarded refresh prepared (`.github/workflows/canada-federal-grants-update.yml`, Tuesdays 12:40 UTC), **disabled** until the Founder sets the repository variable `CA_GRANTS_AUTO_UPDATE_ENABLED` after the first approved import and a successful manual check run. Each run writes only the documents whose content hash changed. |
| **Fetch Method** | The full CSV (about 2.5 GB) is streamed over HTTPS and not saved; its row count must equal the official data API total read before and after the download (a short, failed or changing read stops the run before any Firestore access). Deterministic grouping and aggregation, no AI (`engine/lib/canada-federal-grants.cjs`); guarded updater `engine/canada-federal-grants-update.cjs` (first import only with the approved plan SHA-256; refuses a lost fiscal year or a year losing more than 10 % of its awards or organizations; unmanaged documents with the same ids are never overwritten; backup before every write; chunked transactions with the summary written last; never deletes). |
| **Machine Readable?** | Yes (CSV, JSON API) |
| **Personal Information Risk** | Medium. Some recipients are individuals or sole proprietorships. Civic Voice does not show their names or cities (recipient type P, and names in the "last name, first name" form when no type is reported); only the province or country is kept. Postal codes, business numbers and federal ridings are never copied. Every record links to the official disclosure. |
| **Public Figure / Official Data?** | Official proactive-disclosure data |
| **Transformation Performed** | Rows are grouped by organization and reference number (the official "current" record: the latest amendment under a reference number replaces earlier values; values are never added across amendments). Records that start at amendment 0 are awards; records that start at a higher amendment number (amendments disclosed under their own reference number, reported either as a new total or as a change) are listed separately and never added to totals. An award disclosed twice with identical details in the same year is counted once. Fiscal year and quarter come from the reference number (official format and the variants in use); otherwise from the agreement start date. Spelled-out funding types are mapped to the official codes. Per fiscal year: award totals by funding type, recipient type, location and organization; the largest programs and recipients (names grouped ignoring case, accents and punctuation); batch reports and individuals counted separately; nil reports; the 1,000 largest awards; per organization the largest awards and separately disclosed amendments. No waste, merit or risk measures. |
| **Display Location in App** | Federal hub → Government Ministries → Grants & Contributions view (all organizations), and the Grants & Contributions tab of each organization page (SRC-FED-012 profiles joined by Open Government code; Indigenous Services Canada and PacifiCan by an explicit GC InfoBase id link). Live since 2026-12-10. |
| **Firestore Collection** | `federal_departments`: `ca-fed-grants-summary`, `ca-fed-grants-<fiscal year>-top-<n>` and `ca-fed-grants-org-<code>` (`jurisdiction: 'CA-FED-GRANTS'`, `officialSource: 'tbs-proactive-grants'`, `data_refresh.managed_by` set by the updater). The organization profiles, budget documents and other records in the collection are not written. |
| **Last Fetched Date** | 2026-12-10 (first import, written to production) |
| **Last Verified Date** | 2026-12-10 (final read-only validation from main `5d33518`, then production verification after the import: full file of 1,383,380 rows equal to the official count; all 55 stored documents identical to the approved plan and the summary's 54 part checksums matching, summary written last; totals 2024-25 to 2026-27 as planned; 50,897 separately disclosed amendments listed and not added; privacy checks passed (no individuals' names or cities, no postal codes); 47 organizations linked to profiles; the 511 other `federal_departments` documents and the other collection counts unchanged; live views checked with no console errors. Manual workflow check on main succeeded (run 48459093235, 2026-12-10); all 55 documents were still as created by the approved import (never updated since) |
| **Verification Status** | **Verified** for the import of 2026-12-10 (approved plan SHA-256 `436b81cf0a1df129bdb96e3dd0c3d65e1a570ab7136e518cde8dea4a6b23c5b6`, project `civic-voice-5ea94`, 55 documents created) |
| **Manual Review Flag Needed?** | Yes when a safety limit refuses a run, when the row count check fails, or before any change to the individuals rule (CV-REG-002 review) |
| **Notes** | **2026-12-08:** Added. Limitations shown on screen: values are agreement commitments, not payments (Public Accounts transfer payments are shown beside them); coverage depends on what organizations report; amendments disclosed under their own reference number are not added; awards first disclosed in earlier years are not included; recipient names are not reconciled across spellings; 1,672 awards (about $5.93 billion) share an agreement number and recipient with another award of the same year and are kept as reported. Runbook: `docs/federal-grants.md`. First write pending approval of the plan SHA-256 from a fresh read-only check after the code change is merged. **2026-12-10:** postal codes embedded in recipient name or city fields removed before import (privacy correction); first import approved, applied and verified (plan SHA-256 `436b81cf…c5b6`). |


| Field | SRC-FED-015 |
|---|---|
| **Source ID** | SRC-FED-015 |
| **Jurisdiction** | Federal |
| **Level** | Federal |
| **Data Category** | Federal government expense by function (purpose) of government: the ten functions of the Canadian Classification of Functions of Government (CCOFOG) and their 50 sub-functions |
| **Source Name** | Statistics Canada, Table 10-10-0024-01, Canadian classification of functions of government, by general government component (Canadian Government Finance Statistics, survey 5218); "Federal government" component, Canada |
| **Source Owner** | Statistics Canada |
| **Source URL** | Table: https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1010002401 · DOI: https://doi.org/10.25318/1010002401-eng · Web Data Service (used by the updater): https://www150.statcan.gc.ca/t1/wds/rest/getCubeMetadata and getDataFromCubePidCoordAndLatestNPeriods (product 10100024, coordinates 1.1.&lt;function&gt;.0.0.0.0.0.0.0) |
| **Licence / Terms** | Statistics Canada Open Licence (https://www.statcan.gc.ca/en/terms-conditions/open-licence) |
| **Licence Status** | **Approved** (Statistics Canada Open Licence, as SRC-FED-001) |
| **Reporting Period** | The five latest reference years (at the 2026-12-09 check: 2021 to 2025; 2025 preliminary, 2024 revised). A reference year is the fiscal year ending closest to December 31st, so reference year 2025 is shown as federal fiscal year 2025-26 with the reference year kept beside it. |
| **Update Frequency** | Annual (late November; 2026-11-26 for reference year 2025) |
| **App Update Frequency** | Weekly guarded check prepared (`.github/workflows/canada-federal-functions-update.yml`, Mondays 12:30 UTC), **disabled** until the Founder sets the repository variable `CA_FUNCTIONS_AUTO_UPDATE_ENABLED` after the first approved import. A run writes only when the content hash changed. |
| **Fetch Method** | Two Web Data Service requests (table metadata; the latest five reference years of the 60 federal series). The table title, status, frequency, geography, component, unit (dollars, millions) and the classification (ten functions with their CCOFOG codes and the member ids of their sub-functions) must match, and every value must be available, or nothing is written. Deterministic, no AI (`engine/lib/canada-federal-functions.cjs`); guarded updater `engine/canada-federal-functions-update.cjs` (first import only with the approved plan SHA-256; refuses a latest reference year going backwards; never overwrites an unmanaged document; backup before every write; never deletes). |
| **Machine Readable?** | Yes (JSON web service, CSV) |
| **Personal Information Risk** | None (government aggregates) |
| **Public Figure / Official Data?** | Official statistics |
| **Transformation Performed** | None to the published values (stored in millions of dollars, as published). Statistics Canada footnotes 1, 2, 3, 5, 6, 8, 9 and 10 are stored verbatim. In the app: values shown in dollars; shares are of the sum of the ten functions, labelled as calculated by Civic Voice because the table publishes no total. Never added to, compared with or reconciled with Public Accounts figures (SRC-FED-012). |
| **Display Location in App** | Federal hub → Where the Money Goes → "Spending by purpose (Statistics Canada)" panel, a separate panel for the matching fiscal year. Live since 2026-12-10. |
| **Firestore Collection** | `federal_departments`: one document, `ca-federal-spending-by-function` (`jurisdiction: 'CA-FED-FUNCTIONS'`, `officialSource: 'statcan'`, `data_refresh.managed_by` set by the updater). No other document is written. |
| **Last Fetched Date** | 2026-12-10 (first import, written to production) |
| **Last Verified Date** | 2026-12-10 (final read-only validation from main `b2f64c5`: table, Federal government component, units, classification and notes as expected; 60 series × 5 reference years, all values available; functions equal their sub-functions within published rounding (at most $2 million); reference years 2021 to 2025 mapped to fiscal years 2021-22 to 2025-26. Production verification after the import: the stored document equals the approved plan, all 300 values equal an independent download of the source, no other record changed, and the live panel shows 2025-26 and 2024-25 apart from the Public Accounts figures) |
| **Verification Status** | **Verified** for the import of 2026-12-10 (approved plan SHA-256 `ec12d7875ae2b41d4d98566f7a9cb5b1281546c99efd65889449f13f00816bf6`, project `civic-voice-5ea94`, one document created) |
| **Manual Review Flag Needed?** | Yes when the source check fails (changed table, unit or classification) or a run is BLOCKED |
| **Notes** | **2026-12-09:** Added. Limitations shown on screen: a government finance statistics basis, not the Public Accounts; excludes acquisitions of non-financial assets and consumption of fixed capital; not consolidated between levels of government; all public debt interest under General public services; government business enterprises excluded; the latest year is preliminary. Runbook: `docs/federal-spending-by-purpose.md`. **2026-12-10:** first import approved, applied and verified (plan SHA-256 `ec12d787…6bf6`); the weekly refresh stays disabled until separately approved. |

### Federal Sources (continued): Government Statistics

| Field | SRC-FED-016 |
|---|---|
| **Source ID** | SRC-FED-016 |
| **Jurisdiction** | Federal |
| **Level** | Federal (indicators for Canada as a whole) |
| **Data Category** | National economic and social indicators for the Government Statistics page: prices, GDP, population, poverty, inequality, crime, health, housing, education and immigration |
| **Source Name** | Statistics Canada, 14 series from 13 tables: 18-10-0004-01 (CPI, all-items), 36-10-0104-01 (real GDP, quarterly % change), 17-10-0009-01 (population, quarterly), 11-10-0135-01 (Market Basket Measure 2023 base: all persons, persons under 18), 11-10-0134-01 (Gini, adjusted after-tax income), 35-10-0026-01 (Crime Severity Index), 35-10-0068-01 (homicide rate per 100,000), 13-10-0114-01 (life expectancy at birth, three-year estimates), 13-10-0373-01 (obesity, measured BMI, CHMS), 18-10-0205-01 (new housing price index), 14-10-0353-01 (emergency shelter beds, HICC), 37-10-0130-01 (tertiary attainment, 25 to 64), 17-10-0008-01 (immigrants, July 1 to June 30) |
| **Source Owner** | Statistics Canada (14-10-0353-01 is published by Statistics Canada from Housing, Infrastructure and Communities Canada's National Service Provider List) |
| **Source URL** | Each table at https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=&lt;table without dashes&gt; (e.g. pid=1810000401) · Web Data Service (used by the updater): https://www150.statcan.gc.ca/t1/wds/rest/getCubeMetadata and getDataFromCubePidCoordAndLatestNPeriods, with the product ids and coordinates listed in `docs/federal-government-statistics.md` |
| **Licence / Terms** | Statistics Canada Open Licence (https://www.statcan.gc.ca/en/terms-conditions/open-licence) |
| **Licence Status** | **Approved** (Statistics Canada Open Licence, as SRC-FED-001). Tables distributed under another licence are excluded (e.g. CMHC housing starts, 34-10-0158-01) |
| **Reporting Period** | Each indicator keeps its own reference periods (at the 2026-12-10 check: CPI October 2026; GDP Q3 2026; population July 1, 2026, preliminary; MBM and Gini 2024; crime and homicide 2025; life expectancy 2022 to 2024, preliminary; obesity CHMS cycle 7, November 2022 to December 2024; new housing prices October 2026; shelter beds 2025; tertiary attainment 2025; immigrants July 1, 2025 to June 30, 2026, preliminary) |
| **Update Frequency** | Varies by table: monthly (CPI, new housing prices), quarterly (GDP, population), annual (MBM, Gini, crime, homicide, life tables, shelters, immigrants), occasional (CHMS obesity, education indicators) |
| **App Update Frequency** | Weekday guarded check prepared (`.github/workflows/canada-federal-statistics-update.yml`, 14:15 UTC), **disabled** until the Founder sets the repository variable `CA_STATISTICS_AUTO_UPDATE_ENABLED` after the first approved import. A run writes only when the content hash changed. |
| **Fetch Method** | Two Web Data Service requests per run (metadata of the 13 tables; the latest observations of the 14 series). For every series the table title, current status, frequency, member name at each coordinate position, unit code and scale must match, and every value after the first must be available and within its plausible range, or nothing is written (no partial update). Deterministic, no AI (`engine/lib/canada-federal-statistics.cjs`); guarded updater `engine/canada-federal-statistics-update.cjs` (first import only with the approved plan SHA-256; refuses any indicator's latest period going backwards; never overwrites an unmanaged document; backup before every write; never deletes). |
| **Machine Readable?** | Yes (JSON web service, CSV) |
| **Personal Information Risk** | None (national aggregates) |
| **Public Figure / Official Data?** | Official statistics |
| **Transformation Performed** | None to published values, except one derived value: the CPI 12-month change, calculated from the published all-items index and rounded half-up to one decimal (matches The Daily for October 2025 to October 2026), shown with the index values used. Preliminary periods named only in table footnotes (population, life tables, immigrants) are marked preliminary; selected Statistics Canada footnotes are stored verbatim. Definitions on screen are Civic Voice summaries of the table definitions. |
| **Display Location in App** | Federal hub → Government Stats (`CaGovernmentStats`), one card per indicator with its own reference period, status, release date, frequency, table link and notes; small charts only from stored published values. Shown with the national unemployment rate (CV-DATA-002, table 14-10-0287-01). Live since 2026-12-10. |
| **Firestore Collection** | `federal_departments`: one document, `ca-federal-statistics` (`jurisdiction: 'CA-FED-STATS'`, `officialSource: 'statcan'`, `data_refresh.managed_by` set by the updater). No other document is written; `social_stats` is not touched. |
| **Last Fetched Date** | 2026-12-10 (first import, written to production) |
| **Last Verified Date** | 2026-12-10 (final read-only validation from main `5a75dec`: 13 tables and 14 series, their members, units, scales and preliminary-period footnotes as expected, 0 validation errors, no missing or blocked indicator. Before the write, the rebuilt plan equalled the approved SHA-256 and an independent download matched all 130 observations with 0 mismatches. Production verification after the import: the read-back document equals the approved plan (14 indicators, 130 observations, 0 source mismatches); the unemployment record `social_stats/CA_unemploymentRate` and every other compared Firestore document unchanged, nothing deleted; the live page shows all 15 indicators with their values, units, release dates, table links and charts from stored values, with no console errors) |
| **Verification Status** | **Verified** for the import of 2026-12-10 (approved plan SHA-256 `8cd67f6951985a817b54bf529cb1bb78b275027f6a761b5c49008c0fecabb878`, project `civic-voice-5ea94`, one document created) |
| **Manual Review Flag Needed?** | Yes when the source check fails (changed table, member, unit, scale or preliminary-period footnote) or a run is BLOCKED |
| **Notes** | **2026-12-10:** Added for Section 7 (Government Statistics). Not included: average rent (no official national figure; 34-10-0133-01 has no Canada total, 46-10-0092-01 is CMA-only and experimental); housing starts (CMHC licence, not reviewed); Bank of Canada and other non-Statistics Canada providers (deferred). The legacy Canadian `social_stats` cards are hidden by `CA_QUARANTINE.governmentStatsLegacy`; their records are kept. Runbook: `docs/federal-government-statistics.md`. First write pending approval of the plan SHA-256 from a fresh read-only check after the code change is merged. **2026-12-10:** first import approved, applied and verified (plan SHA-256 `8cd67f69…b878`); the weekday refresh stays disabled until separately approved. |

### Federal Sources (continued): Supreme Court of Canada

| Field | SRC-FED-017 |
|---|---|
| **Source ID** | SRC-FED-017 |
| **Jurisdiction** | Federal |
| **Level** | Federal (Supreme Court of Canada) |
| **Data Category** | Supreme Court of Canada: current judges, judgments since 2024 (factual metadata) and upcoming hearings, for the Canadian Supreme Court page |
| **Source Name** | Supreme Court of Canada website: List of current and former judges; Scheduled hearings (`/data/scheduled-hearings.json`, the file behind that page); Cases in Brief (facts only) listed in the site map; case information (docket) pages |
| **Source Owner** | Supreme Court of Canada (Office of the Registrar) |
| **Source URL** | https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/ · https://www.scc-csc.ca/cases-dossiers/hearings-audiences/scheduled-prevues/ (data: https://www.scc-csc.ca/data/scheduled-hearings.json) · https://www.scc-csc.ca/en/sitemap.xml → https://www.scc-csc.ca/judgments-jugements/cb/&lt;year&gt;/&lt;docket&gt;/ · https://www.scc-csc.ca/cases-dossiers/search-recherche/&lt;docket&gt;/ · full judgments linked only: https://decisions.scc-csc.ca/scc-csc/scc-csc/en/nav_date.do |
| **Licence / Terms** | Supreme Court of Canada terms (https://www.scc-csc.ca/resources-ressources/terms-avis/): decisions and reasons under the Reproduction of Federal Law Order (SI/97-5); Cases in Brief, headnotes, Bulletins and news releases for personal use and uses permitted by the Copyright Act only; other site material: non-commercial reproduction with attribution, commercial redistribution only with the Court's written permission (Deputy Registrar, reception@scc-csc.ca) |
| **Licence Status** | **Approved for non-commercial use: Founder decision recorded 2026-12-16** under the Supreme Court of Canada's terms (non-commercial reproduction with attribution). This is Civic Voice's own decision under the Court's published terms, not a licence or permission from the Court. Conditions: <ul><li>Civic Voice Canada currently operates as a non-commercial application.</li><li>Only official factual case details and links are stored and shown (names, dates, citations, docket numbers, the court appealed from, panels, the one-line outcome recorded by the Registry).</li><li>The Supreme Court of Canada is identified as the original source.</li><li>Nothing is presented as an official Court publication; the page states that the Court's website is authoritative.</li><li>No Case in Brief text, judgment text, biographies or portraits are reproduced.</li><li>Any commercial redistribution or monetization (advertising, paid features, sponsorship, reuse or resale of the data) requires a licence reassessment first and, where applicable, the Court's written permission (Deputy Registrar, reception@scc-csc.ca).</li></ul> |
| **Reporting Period** | Judgments dated 2024-01-01 onward (at the 2026-12-10 check: 2024 SCC 1 to 2026 SCC 43, 130 judgments, every citation with a Case in Brief page); hearings not yet ended (22 at the check, 2026-12-10 to 2027-03-25); judges as listed on the day |
| **Update Frequency** | Judgments: usually weekly (Fridays, 9:45 a.m. Eastern), with written reasons sometimes after an oral judgment; hearings: the list is updated daily; judges: on appointment or departure |
| **App Update Frequency** | Weekday guarded check (`.github/workflows/canada-supreme-court-update.yml`, 16:30 UTC). Activation approved by the Founder on 2026-12-16 after the verified first import; it runs once the repository variable `CA_SUPREME_COURT_AUTO_UPDATE_ENABLED` is set to `true`. A run writes only when the content hash changed. |
| **Fetch Method** | HTTPS GET from www.scc-csc.ca only (pauses between requests; 3 requests per run once the document exists, plus 2 per new or changed judgment; the first build is about 263). Strict structure checks on every page; panel abbreviations mapped to the official judges list ("CJ" = Chief Justice on the judgment date); every judge linked in the Case in Brief "Breakdown of the decision" must be on the docket panel (cross-check only, text not read); outcome only from the last line of the docket's judgment entry when it starts "Allowed", "Allowed in part" or "Dismissed". Any failure stops the run (no partial update). Deterministic, no AI (`engine/lib/canada-supreme-court.cjs`); guarded updater `engine/canada-supreme-court-update.cjs` (first import only with the approved plan SHA-256; refuses dropping a listed judgment; never overwrites an unmanaged document; backup before every write; never deletes). decisions.scc-csc.ca refuses automated requests and is never fetched. |
| **Machine Readable?** | Partial (hearings JSON and XML site map; judges, Cases in Brief and dockets are HTML) |
| **Personal Information Risk** | Low: judges are public office holders (names, appointment dates, official biography links only). Case names are reproduced exactly as the Court publishes them (the Court uses initials where a publication ban or anonymity order applies); no addresses or other details; not combined with other data. A refresh picks up any change the Court makes to a published case name. |
| **Public Figure / Official Data?** | Official court records; judges are public office holders |
| **Transformation Performed** | Judges' honorifics removed from names ("The Honourable", "P.C."); dates converted to ISO; hearing case names split from their descriptor and docket number; panel abbreviations converted to judges' names. Outcome lines kept verbatim. No summaries, ratings or explanations. |
| **Display Location in App** | Federal hub → Supreme Court (`CaSupremeCourt`): Judgments (by year, searchable), Upcoming hearings and Justices tabs, each with official links, the last-verified date and a "not an official version" note; hub card counts and global search from the same document. |
| **Firestore Collection** | `supreme_court_cases`: one document, `ca-scc-overview` (`jurisdiction: 'CA-SCC'`, `officialSource: 'scc-csc'`, `data_refresh.managed_by` set by the updater). The 61 legacy Canadian court records (`supreme_court_justices` and `supreme_court_cases`, `jurisdiction: 'CA'`) are kept unchanged and not read for Canada (`CA_QUARANTINE.supremeCourtLegacy`). No security-rule change (the collection is already public-read, client-write-denied). |
| **Last Fetched Date** | 2026-12-16 (first import, retrieved 2026-12-16T00:45Z) |
| **Last Verified Date** | 2026-12-16 (first import into `civic-voice-5ea94`, approved plan SHA-256 dc2c4e78b89114826132d038945e8acd0b63d826897cc9ff6b5c6c476d6d9879: document `supreme_court_cases/ca-scc-overview` created 2026-12-16T00:48:02Z; production read-back identical to the reviewed plan; 131 judgments (2024: 43, 2025: 44, 2026: 44; no citation gaps), 19 upcoming hearings, 9 current judges, 2 former judges; stored content hash equal to the recalculated hash; 0 validation errors and 0 warnings; the 61 legacy Canadian court records and other documents unchanged; live page verified on civic-voice-app.vercel.app: judgments by year, upcoming hearings, judges, official links, last-verified date and not-an-official-version note). Earlier: 2026-12-10 (offline check: 9 current judges matching the official list, including Justice Joyal appointed 2026-07-15 and Justice Martin's departure on 2026-05-30; 130 judgments 2024 to 2026 with no citation gaps; panels recorded for 130 and consistent with the Case in Brief for all 130; outcome stated for 128, the other 2 shown as "see the judgment"; 22 upcoming hearings; document 100,097 bytes) |
| **Verification Status** | **Verified** (2026-12-16, first import and live verification above) |
| **Manual Review Flag Needed?** | Yes when a run FAILS (changed page structure, unknown panel abbreviation, panel cross-check) or is BLOCKED (a listed judgment would disappear) |
| **Notes** | **2026-12-10:** Added for Section 8 (Supreme Court). Replaces, for Canada, the legacy records written by the old engine on 2026-05-07 (scraped navigation text as biographies, feed boilerplate as summaries, a homepage scraped as a case, an outdated roster); those records are hidden, not deleted. Not included: leave applications (Bulletin of Proceedings), Case in Brief and judgment text, portraits, the appointing Prime Minister (not on the Court's pages), French view (linked). Licence: Founder decision of 2026-12-16 to proceed under the Court's non-commercial reproduction terms (see Licence Status; Civic Voice's own decision, not permission from the Court). Runbook: `docs/federal-supreme-court.md`. **2026-12-16:** first import approved, applied and verified (see Last Verified Date). |

### Federal Sources (continued): House of Commons Debates (Question Period and Members' statements)

| Field | SRC-FED-018 |
|---|---|
| **Source ID** | SRC-FED-018 |
| **Jurisdiction** | Federal |
| **Level** | Federal (House of Commons) |
| **Data Category** | House of Commons Question Period (Oral Questions) and Statements by Members: factual metadata of the 50 most recent sittings, for the Canadian Question Period page and the "In the House" panel of MP profiles |
| **Source Name** | House of Commons Debates (Hansard), XML of each sitting (Open Data "Debates (Hansards)"); latest Debates page (current Parliament, session and sitting); Members of the House of Commons search XML for the Parliament (including Members who left) |
| **Source Owner** | House of Commons of Canada |
| **Source URL** | Latest sitting: https://www.ourcommons.ca/documentviewer/en/house/latest/hansard · Debates XML: https://www.ourcommons.ca/Content/House/{Parliament}{Session}/Debates/{NNN}/HAN{NNN}-E.XML (e.g. https://www.ourcommons.ca/Content/House/451/Debates/182/HAN182-E.XML) · Members: https://www.ourcommons.ca/members/en/search/xml?parliament=45&caucusId=all&province=all&gender=all · linked only: https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-{N}/hansard#Int-{intervention id} and https://www.ourcommons.ca/members/en/{PersonId} |
| **Licence / Terms** | House of Commons Important Notices (https://www.ourcommons.ca/en/important-notices): Speaker's Permission to reproduce the proceedings, provided the reproduction is accurate and not presented as an official version, and not for a commercial purpose or financial gain; any other use needs the written authorization of the Office of the Speaker. The Open Data page (https://www.ourcommons.ca/en/open-data) lists the Debates as open data but names no licence and does not address commercial use. OGL-Canada does not apply. |
| **Licence Status** | **Review Required: commercial-use question open.** Civic Voice stores and shows only factual metadata (sitting numbers and dates, topic headings, Hansard time markers, intervention ids and types, speakers' PersonIds with the party and riding or role printed in the Debates, a French-language flag) and links to the official passages; no debate text, quotation or summary is copied, and nothing is presented as official. Whether Civic Voice is a non-commercial use has **not** been assumed. Before the first import is approved, the Founder must either record that Civic Voice's use is non-commercial, or obtain the Office of the Speaker's written authorization. Same open question as the Members list (`docs/mp-roster-licence-request.md`). |
| **Reporting Period** | Rolling window: the 50 most recent sittings of the current session (at the 2026-12-11 check: 45th Parliament, 1st session, sittings 133 (2026-06-10) to 182 (2026-12-09); sitting 150 had no Question Period or statements) |
| **Update Frequency** | Debates usually published by the next business day after each sitting; the House sits several days a week when in session (adjourned from 2026-12-09 until 2027-01-25); occasional corrections to published sittings |
| **App Update Frequency** | Weekday guarded check prepared (`.github/workflows/canada-hansard-update.yml`, 13:20 UTC), **disabled** until the Founder sets the repository variable `CA_HANSARD_AUTO_UPDATE_ENABLED` after the first approved import. A run writes only when the content hash changed. |
| **Fetch Method** | HTTPS GET from www.ourcommons.ca only (no other host, no off-site redirect; pauses between requests; bounded retries on 429/5xx). About 7 requests per run once the document exists (latest page, Members list, the 5 most recent sittings re-checked for corrections, new sittings); the first build is 52. Strict structure checks on every file; every speaker matched to exactly one House PersonId by official name, then riding, then the Debates' speaker id once matched elsewhere (the Debates' id is not the PersonId); an unmatched or conflicting speaker stops the run. Validation of the whole document (consecutive sittings, Question Period present, unique ids, known Members and party codes, size). Any failure stops the run (no partial update). Deterministic, no AI (`engine/lib/canada-hansard.cjs`); guarded updater `engine/canada-hansard-update.cjs` (first import only with the approved plan SHA-256; refuses dropping a sitting still in the window or losing more than 10% of its interventions; never overwrites an unmanaged document; backup before every overwrite; never deletes). Runbook: `docs/federal-question-period.md`. |
| **Machine Readable?** | Yes (XML) |
| **Personal Information Risk** | Low: Members of Parliament are public office holders acting in that capacity; stored are their names, ridings, roles and party labels as published, and which topics they spoke on. No debate text is stored, so private individuals named in speeches are not reproduced. Committee witnesses are out of scope. Not combined with other data beyond the official Members list. |
| **Public Figure / Official Data?** | Official parliamentary record; speakers are public office holders |
| **Transformation Performed** | Honorifics removed from speaker labels ("Right Hon.", "Hon.", "Mr."…); labels split into name, riding or role, and party abbreviation; speakers linked to House PersonIds; the Member's current official name shown from the Members list; intervention types kept verbatim; questions and answers **not** paired; floor language reduced to a flag (`fr` where the English Debates mark "[Translation]", `mixed` when it changes within an intervention); the chair (Speaker, Deputy and Assistant Deputy Speakers), "Some hon. members"/"An hon. member" and interjections left out; dates in ISO form; repeated roles and ridings stored once in tables. No summaries, ratings or explanations. |
| **Display Location in App** | Federal hub → Question Period (`CaQuestionPeriod`): topics with speakers in source order, filters (section, topic, MP, party, sitting), Hansard passage links, last-verified date and a "not an official version" note; official MP profiles → "In the House" (`CaMpHouseActivity`); hub card counts and global search entries (topic headings) from the same document. Code merged (#70); not live until the approved first import. |
| **Firestore Collection** | `member_recent_activity`: one document, **`ca-hoc-question-period`** (`kind: 'hoc_question_period'`, `jurisdiction: 'CA-HOC'`, `officialSource: 'ourcommons-hansard'`, `data_refresh.managed_by` set by the updater). Must stay under 900,000 bytes (Firestore limit 1 MiB; 511,546 bytes at the check). The older records in the collection (provincial news, legacy leader activity) are not read for this feature and never written. No security-rule change (the collection is already public-read, client-write-denied). |
| **Last Fetched Date** | 2026-12-11 (read-only check; not yet written) |
| **Last Verified Date** | 2026-12-11 (read-only check, plan SHA-256 `ca53d48096866eeb7bbdd52f4a3f0c938a361787fc2870c998c5185215e6446c`: 50 sittings, 938 Question Period topics, 804 statements, 4,813 interventions by 331 Members, all matched; independent re-parse of the raw XML: 4,813 of 4,813 interventions agree on placement, type, speaker, party and language, 0 problems; no debate text in the document; sampled passage links resolve on ourcommons.ca; target document absent) |
| **Verification Status** | **Needs Review** until the first import is approved and verified |
| **Manual Review Flag Needed?** | Yes when a run FAILS (speaker matching, changed file structure, validation, size) or is BLOCKED (a sitting in the window would disappear or shrink, unmanaged target) |
| **Notes** | **2026-12-11:** Added for Section 9 (Parliamentary Questions, Statements & Claims), PR A (#70). Not included: debate text, quotations, summaries, video, the rest of each sitting (Routine Proceedings, Government Orders, etc.), committee evidence, numerical-claims verification (later phases), earlier sessions (the window covers the current session only; after a new session starts, runs fail validation until it has 10 sittings and the last verified document stays). **Open item:** commercial-use authorization (see Licence Status). The plan hash changes when a sitting is added or corrected or the Members list changes for a speaker, so a fresh read-only check is needed before approval. First write pending (1) the licence decision and (2) approval of the plan SHA-256. |

---

### Federal Sources (continued): House of Commons e-petitions (official parliamentary petitions)

| Field | SRC-FED-019 |
|---|---|
| **Source ID** | SRC-FED-019 |
| **Jurisdiction** | Federal |
| **Level** | Federal (House of Commons) |
| **Data Category** | Official House of Commons e-petitions open for signature: factual metadata for the Canadian Petitions page. Official parliamentary petitions only; future Civic Voice community petitions are **not** part of this source (see Notes) |
| **Source Name** | House of Commons e-petitions website: the public "Petitions open for signature" list and each petition's public page |
| **Source Owner** | House of Commons of Canada |
| **Source URL** | List page: https://www.ourcommons.ca/petitions/en/Petition/Search?category=Open · list data, as the public page loads it: `POST https://www.ourcommons.ca/petitions/en/Petition/SearchAsync?category=Open&RPP=20&order=Recent&Page={n}` (form value `reCaptchaAction=SEARCH`, no token) · petition page: `https://www.ourcommons.ca/petitions/en/Petition/Details?Petition=e-NNNN` · linked only: https://www.ourcommons.ca/members/en/{PersonId} and https://www.ourcommons.ca/petitions/en/Home/About · not used: the Open Data "Petitions" XML (`Search?Category=All&output=xml`), which now needs a reCAPTCHA token |
| **Licence / Terms** | House of Commons Important Notices (https://www.ourcommons.ca/en/important-notices). The Speaker's Permission allows accurate reproduction of the proceedings, not presented as an official version, and not for a commercial purpose or financial gain; any other use needs the written authorization of the Office of the Speaker. The Open Data page (https://www.ourcommons.ca/en/open-data) lists a Petitions dataset but names no licence and does not address commercial use. OGL-Canada does not apply. Petition text is written by petitioners and government responses are tabled documents; neither is reproduced. The House's petitions disclaimer (no endorsement by the House or Members) applies. **Re-checked 2026-12-13:** the Speaker's Permission wording is unchanged. The Open Data catalogue still lists the Petitions feed (`https://petitions.ourcommons.ca/en/Petition/Search?Category=All&output=xml`). It describes open data in general terms but names no licence for that feed, and it does not change the Speaker's Permission. |
| **Licence Status** | **Review Required: Founder position recorded (2026-12-13); not a licence from the House; data-access questions open.** <ul><li>**Founder position:** Civic Voice is currently intended for non-commercial public-information use, within the Speaker's Permission (accurate reproduction, not presented as official, not for a commercial purpose or financial gain).</li><li>**Condition:** this holds only while no advertising, paid features, sponsorship or other commercial use is active. On 2026-12-13 none was found: the app has no advertising, payment or subscription code, and the live site loads no such scripts.</li><li>**Not an authorization:** this is Civic Voice's own position. It is **not** a licence, authorization or confirmation from the House of Commons or the Office of the Speaker, and the House has not been asked yet.</li><li>**House restrictions:** reproduction must be accurate and not presented as official. Use for a commercial purpose or financial gain is outside the permission and needs written authorization from the Office of the Speaker. The House reserves its parliamentary privilege and copyright. Reproduction is not publication under the House's authority.</li><li>**Before any monetization or commercial reuse** (advertising, paid features, sponsorship, or reuse or resale of the data): reassess this source and, where needed, obtain written authorization from the Office of the Speaker first. Until then, switch off or remove the petitions data.</li></ul> Civic Voice stores and shows only factual metadata, with links to the official petition and Member pages. That metadata is: number, House subject category and keywords, opening and closing times, validated signature total and signatures by province or territory, and the sponsoring Member's PersonId, name, riding, caucus and province. No petition text, petitioner information or government response is copied, and nothing is presented as official. A request to the House is drafted, not sent: `docs/petitions-data-access-request.md`. It asks for documented, automation-friendly access, confirmation of the reuse and attribution, and the position on future commercial use. Same commercial-use question as SRC-FED-017, SRC-FED-018 and the Members list. |
| **Reporting Period** | E-petitions open for signature at the time of each run (current Parliament). At the 2026-12-11 check: 114 open e-petitions, 181,218 signatures, 72 sponsoring Members, 30 subject categories. Paper petitions and petitions no longer open are not covered |
| **Update Frequency** | Continuous on the source: signature counts change all the time. New petitions are published, and others close, on most business days. Each e-petition is open for 30, 60, 90 or 120 days |
| **App Update Frequency** | Manual, approval-gated runs only. A daily guarded refresh is prepared (`.github/workflows/canada-petitions-update.yml`, 09:40 UTC) and **disabled** until the Founder sets the repository variable `CA_PETITIONS_AUTO_UPDATE_ENABLED`. Before that it needs: the first approved import, the licensing decision, and a reliable, officially supported access method or the House's written acceptance of the current method (the list endpoint is undocumented). A run writes only when the content hash changed (in practice daily, because counts move) |
| **Fetch Method** | The unfiltered public list, read page by page exactly as the public search page loads it, then each petition's public page. No CAPTCHA token is ever requested or sent; filtered searches and the XML/CSV exports, which need reCAPTCHA, are never used. `www.ourcommons.ca/petitions/` only (no other path or host, no off-site redirect); one request every 1.5 seconds; bounded retries on 429/5xx; about 126 requests per run. **Completeness checks, which stop the run with no partial update:** <ul><li>the list total equals the E-petition count;</li><li>every page reports the same total and the expected number of rows;</li><li>every number appears exactly once;</li><li>each petition page matches the list (closing time, sponsor, signatures within max(10, 2%)) and shows no later stage;</li><li>the whole list is read again at the end and must contain exactly the same petition numbers;</li><li>the whole document is validated (10 to 600 petitions, only the eight petition fields, plain text, size).</li></ul> Deterministic, no AI (`engine/lib/canada-petitions.cjs`). Guarded updater `engine/canada-petitions-update.cjs`: <ul><li>check mode by default;</li><li>the first import writes only the reviewed snapshot (`--plan`) with its exact approved SHA-256, at most 72 hours old;</li><li>BLOCKED when most petitions vanish, more than 3 leave before closing, or a petition loses more than 10% of its signatures;</li><li>never overwrites an unmanaged document; backup before every overwrite; never deletes.</li></ul> Runbook: `docs/federal-petitions.md`. |
| **Machine Readable?** | Partial: the list is HTML inside JSON and petition pages are HTML, parsed with strict structure checks. The documented XML is CAPTCHA-gated and not used. **Re-checked 2026-12-13:** one plain request for the XML returned the HTML search page asking for a reCAPTCHA token. Even if open, the feed lacks the House's subject category and keywords and the sponsor's PersonId, includes petitioners' names (which would have to be discarded) and covers all petitions of the Parliament. It is worth reassessing only if the House offers documented, token-free access |
| **Personal Information Risk** | Low: <ul><li>Sponsoring Members are public office holders acting in that capacity.</li><li>Signatures are aggregate counts only.</li><li>The House permanently publishes each petitioner's name and place; Civic Voice does **not** read, store or show them, nor the petition text, which can name people.</li><li>Test fixtures had them removed.</li><li>No signer data exists or is collected.</li></ul> |
| **Public Figure / Official Data?** | Official House of Commons record; sponsors are public office holders. Petition content is the petitioners' own and is not reproduced |
| **Transformation Performed** | Times converted from "April 9, 2027, at 1:12 p.m. (EDT)" to Ottawa wall-clock time `2027-04-09 13:12`. The site labels every time "(EDT)", so no UTC offset is derived. Province and territory names reduced to two-letter codes. Sponsors stored once by PersonId. Category and keywords kept verbatim. The province breakdown is kept as published, even where it adds up to less than the total (96 of 114 petitions on 2026-12-11), without explanation or filling. Signatures to certification computed only against the House's published 500-signature threshold. No summaries, ratings or explanations |
| **Display Location in App** | Federal hub → Petitions (`CaPetitions`): <ul><li>cards with a "House of Commons e-petition" label, subject, keywords, signatures, time left, opening and closing times, and the sponsoring MP (Civic Voice profile, or the official member page);</li><li>a "Read and sign on ourcommons.ca" button;</li><li>province breakdown on request;</li><li>search, filters and sorting;</li><li>an official-petition note (Civic Voice does not host, collect signatures for or endorse petitions), the last-verified date and a "not an official version" note;</li><li>a hub card count and global search entries from the same document.</li></ul> Code merged (#72). The page reports petitions as not available until the approved first import |
| **Firestore Collection** | `member_recent_activity`: one document, **`ca-hoc-petitions`** (`kind: 'hoc_petitions'`, `jurisdiction: 'CA-HOC'`, `officialSource: 'ourcommons-petitions'`, `data_refresh.managed_by` set by the updater). Limit 900,000 bytes (47,157 bytes at the check). App: one read per browser per 12 hours, only on the Petitions page. No security-rule change (the collection is already public-read, client-write-denied); other documents in the collection are never written |
| **Last Fetched Date** | 2026-12-13 (read-only check; not yet written) |
| **Last Verified Date** | 2026-12-13. Read-only check (retrieved 2026-12-13T16:25:23.980Z), plan SHA-256 `953885d4d9376b555245f3d51349f595d13dbd6db19262c058f37882e6d04455`: DRY_RUN, action create, 112 open e-petitions, 174,422 signatures, 71 sponsoring Members, 30 subject categories, 46,413 bytes, 124 requests, target document absent. Three petitions (e-8067, e-7866, e-7033) matched ourcommons.ca on closing time, signature total and sponsor; only the eight allowed petition fields are present. **Awaiting import approval;** valid for import until 2026-12-16T16:25Z (72 hours). Previous check: 2026-12-11, plan `1f8dff4e…`, expired, never imported |
| **Verification Status** | **Needs Review** until the first import is approved and verified |
| **Manual Review Flag Needed?** | Yes when a run FAILS (list incomplete or changed, a page disagrees, format change, CAPTCHA or block, validation, size) or is BLOCKED (mass disappearance, early removals, lost signatures, unmanaged target) |
| **Notes** | **2026-12-11:** Added for Section 10 (Petitions), Phase 1 (#72, including the end-of-run check of the complete set of petition numbers). Official petitions only. **Not included:** petition text, petitioners, supporters, government responses, paper petitions, and petitions no longer open. **Community petitions are a separate matter:** future Civic Voice petitions (user-created, signed inside Civic Voice) are not official petitions to Parliament, are never counted by the House, and must not be stored in this document or shown with official counts. They need their own register entry, collection, security rules, sign-in, moderation and privacy review before any build. **Open items:** (1) licence and commercial-use decision: Founder position recorded 2026-12-13 (non-commercial while no commercial use is active; not a House authorization; reassess before any monetization); (2) a reliable, officially supported access method (or the House's written acceptance) before `CA_PETITIONS_AUTO_UPDATE_ENABLED` is set; (3) approval of a fresh snapshot hash, with the import run within 72 hours of the snapshot (snapshot of 2026-12-13 prepared, plan `953885d4…`). |

---

### Federal Sources (continued): Official news and Canada Gazette (News & Announcements)

| Field | SRC-FED-020 | SRC-FED-021 | SRC-FED-022 |
|---|---|---|---|
| **Source ID** | SRC-FED-020 | SRC-FED-021 | SRC-FED-022 |
| **Jurisdiction** | Federal | Federal | Federal |
| **Level** | Federal (Government of Canada) | Federal (Office of the Prime Minister) | Federal (Canada Gazette) |
| **Data Category** | Government news releases and statements of every federal department | Prime Minister's news releases and statements | Canada Gazette issues: Part I (notices and proposed regulations) and Part II (official regulations) |
| **Source Name** | Canada.ca News Centre web feeds (Atom) | Prime Minister of Canada website, News (the site's public JSON:API) | Canada Gazette RSS feeds |
| **Source Owner** | Government of Canada (the department named on each item) | Office of the Prime Minister (Privy Council Office for permissions) | Canada Gazette (Public Services and Procurement Canada) |
| **Source URL** | Feed list: https://www.canada.ca/en/news/web-feeds.html · feeds used: `https://api.io.canada.ca/io-server/gc/news/en/v2?type=newsreleases` and `?type=statements` (`&sort=publishedDate&orderBy=desc&publishedDate>={30 days ago}&pick=500&format=atom`) · items: https://www.canada.ca/en/… only | News page: https://www.pm.gc.ca/en/news · data: `https://www.pm.gc.ca/en/jsonapi/node/article` (and `/fr/` for the French link of the same item) · items: `https://www.pm.gc.ca/en/news/news-releases/…` and `…/statements/…` only | https://gazette.gc.ca/rss/p1-eng.xml, p2-eng.xml · lists of issues: https://gazette.gc.ca/rp-pr/p1/{year}/index-eng.html and index-fra.html (and p2) · items: issue pages or PDFs under https://gazette.gc.ca/rp-pr/p1/ and /p2/ only |
| **Licence / Terms** | Canada.ca Terms and conditions (https://www.canada.ca/en/transparency/terms.html): non-commercial reproduction, in whole or in part, without charge or further permission, with due diligence for accuracy, the complete title and author, and not presented as an official version or as endorsed by the Government of Canada. Commercial redistribution needs the written permission of the department responsible. OGL-Canada does not apply to these web pages | pm.gc.ca Important notices (https://www.pm.gc.ca/en/important-notices): personal and public non-commercial use and reproduction without charge or further permission, with due diligence for accuracy, the Office of the Prime Minister identified as author and the complete title included, not presented as an official version or as endorsed. Commercial redistribution is prohibited without written permission from the Privy Council Office | The Canada Gazette site links to the Canada.ca Terms and conditions (same conditions as SRC-FED-020). Only the issues published on gazette.gc.ca are official |
| **Licence Status** | **Review Required** (non-commercial terms recorded 2026-12-13; Data Lead confirmation pending). Holds only while Civic Voice has no advertising, paid features, sponsorship or other commercial use. **Reassess before any commercial use** and obtain written permission where needed; until then, switch off or remove this data | **Review Required** (as SRC-FED-020; commercial use needs PCO's written permission). **Reassess before any commercial use** | **Review Required** (as SRC-FED-020). **Reassess before any commercial use** |
| **Reporting Period** | Rolling: the last 30 days (2026-12-13 check: 277 news releases from about 50 departments, 53 statements) | Rolling: the last 30 days (2026-12-13 check: 27 news releases and statements) | Rolling: the last 90 days (2026-12-13 check: 15 Part I and 7 Part II issues, including extra editions) |
| **Update Frequency** | Continuous (about 10 news releases per business day) | Continuous (several items per week) | Part I weekly (Saturday) plus extra editions; Part II every second Wednesday plus extra editions |
| **App Update Frequency** | Manual, approval-gated runs. A guarded refresh three times a day is prepared (`.github/workflows/canada-official-news-update.yml`) and **disabled** until the Founder sets `CA_NEWS_AUTO_UPDATE_ENABLED`, after the first approved import | Same run as SRC-FED-020 | Same run as SRC-FED-020 |
| **Fetch Method** | One deterministic run (`engine/lib/canada-official-news.cjs`, `engine/canada-official-news-update.cjs`; no AI) reads the three sources in about 12 requests. Safeguards: <ul><li>only the listed hosts, over https; redirects followed by hand and refused if any hop leaves the official host;</li><li>strict structure checks (Atom category and department, JSON:API resource type, RSS channel and issue titles; a Gazette title's date must equal its publication date);</li><li>every link must match the official page pattern of its source;</li><li>publication times must be ISO times with offset; items dated after retrieval are left out;</li><li>de-duplication by canonical link, then by the same source, publisher, title, date and excerpt (departments reuse titles for different items, so a title alone is not enough);</li><li>minimum and maximum plausible counts per source and type, and staleness limits (an error when the newest Canada.ca news release is over 7 days old, Part I over 14, Part II over 45);</li><li>size below 900,000 bytes; content hash so an unchanged document is not rewritten;</li><li>BLOCKED when most items, or most of one source, would disappear; first import only from the reviewed snapshot with its approved SHA-256 (at most 72 hours old); never overwrites an unmanaged document; backup before every overwrite; never deletes.</li></ul> | As SRC-FED-020 (two JSON:API pages per language) | As SRC-FED-020: one RSS request per part (index entries skipped), plus the year's official list of issues in English and French (`https://gazette.gc.ca/rp-pr/p1/{year}/index-eng.html`, `-fra`, and the same for p2). Every feed link must appear on that list; otherwise the issue's only HTML page (or PDF) on the list is used and the correction is reported. The feed has carried a broken link: on 2026-12-13 the Part II extra edition of December 7, 2026 pointed to `sor-dor242-eng.html`, a "page not found" served with HTTP 200, while the list gives `sor-dors242-eng.html`. The French link comes from the French list only (never guessed) |
| **Machine Readable?** | Yes (Atom; the same service also serves JSON) | Yes (JSON:API) | Yes (RSS 2.0), issue level only. Individual regulations are listed in each issue's HTML index (deferred) |
| **Personal Information Risk** | Low to medium: official releases can name individuals (for example people charged by the Canadian Forces Military Police, or inmates in Correctional Service Canada releases). Only the official title and a short excerpt (at most 300 characters) are copied word for word, with the link; nothing is added, indexed in search or combined with other data | Low: the Prime Minister and other public office holders | None: issue titles only |
| **Public Figure / Official Data?** | Official Government of Canada publications | Official publications of the Office of the Prime Minister | Official publication of the Government of Canada |
| **Transformation Performed** | Markup removed and entities decoded; excerpt = the feed's own teaser, cut at 300 characters at a word boundary; publication time kept as published (with offset); no summaries, categories, costs, impact scores, affected groups or timelines | Excerpt = the first paragraph of the official text with at least 40 characters, cut at 300 characters; release time from `field_date_released` (not the creation time); French link paired by the same node id | Issue title and date kept as published; link checked against the official list of issues (corrected from that list when the feed's link is not on it); French link from the French list of issues |
| **Display Location in App** | Canada → Explore Government → News & Announcements (`CaOfficialNews`): type label, publisher, date, official title linking to the original, excerpt, "Read on …" and French links, filters (News releases, Statements, Canada Gazette, Royal Assent), "Official sources last checked" time, attribution and "not an official version" note. No LIVE badge, votes, costs or impact scores. Royal Assent entries come from SRC-FED-008 LEGISinfo bills already loaded by the app, with the note that coming into force may be later and is not tracked | Same page | Same page, with the notes that Part I contains proposed regulations (not yet law) and Part II official regulations (each states when it comes into force) |
| **Firestore Collection** | `news_alerts`: one document, **`ca-official-news`** (`kind: 'ca_official_news'`, `jurisdiction: 'CA'`, `officialSource: 'gc-official-news'`, `data_refresh.managed_by` set by the updater; deliberately no `country` field, so the legacy country query never matches it). About 270 KB. App: one read per browser per 30 minutes, only on the News page. No security-rule change (the collection is already public-read, client-write-denied). The 26 legacy AI-enriched Canadian records (`news-alert-ca-…`, created 2026-05-23) and the historical `news_votes`/`news_vote_counts` are kept, never read by the Canadian page and never written | Same document | Same document |
| **Last Fetched Date** | 2026-12-13 19:48:24 UTC (snapshot imported 2026-12-13 19:58:22 UTC) | Same | Same |
| **Last Verified Date** | 2026-12-13: **initial import completed and integrity verified**. Firebase project `civic-voice-5ea94`, document `news_alerts/ca-official-news`, created 2026-12-13 19:58:22 UTC by a create-only write of the reviewed snapshot. Approved plan SHA-256 `f5c4cf17a271e2fbec7aed7c27773b49ffc05be2eb41b9b23703e9364bd8e76a`; content SHA-256 `62198d89259efa2d66e6d6c6a59a88d3d35ca8570fca7c3268831467f6b83814`; 379 records (277 Canada.ca news releases, 53 Canada.ca statements, 27 PMO, 15 Part I and 7 Part II issues); sources retrieved 2026-12-13 19:48:24 UTC. Before the write: hash recalculated equal to the approved value, snapshot within its 72-hour window, 0 validation errors (fields, links, dates, size 266,885 bytes), project confirmed and target absent. Read-back: approval hash, content hash, record count and retrieval time equal to the approved snapshot. The 26 legacy Canadian `news_alerts` records, 4 `news_votes` and 1 `news_vote_counts` unchanged. Automatic refresh remains disabled | Same import (27 records) | Same import (22 records) |
| **Verification Status** | Initial import and integrity verification **completed** (2026-12-13). **Needs Review** for licensing and reuse conditions while Licence Status is Review Required; not fully verified | As SRC-FED-020 | As SRC-FED-020 |
| **Manual Review Flag Needed?** | Yes when a run FAILS (feed unreadable, redirect off-site, structure change, bad link or date, implausible count, stale source, size) or is BLOCKED (mass disappearance, unmanaged target) | As SRC-FED-020 | As SRC-FED-020 |
| **Notes** | **2026-12-13:** Added for the Canadian News & Announcements redesign. Replaces, for Canada, the legacy `news_alerts` records written by the old civic-voice-engine `newsAlertsFetcher.js` (pm.gc.ca plus Claude Haiku enrichment: generated categories, costs, impact scores, affected groups, timelines and summaries), which are no longer shown. **Deferred:** PMO speeches, readouts and media advisories; individual Gazette regulations; laws-in-force tracking; French interface. **Open items:** Data Lead licence confirmation; approval of the first import hash; approval before enabling `CA_NEWS_AUTO_UPDATE_ENABLED` | | |

---

### Ontario Sources

| Field | SRC-ONT-001 | SRC-ONT-002 | SRC-ONT-003 | SRC-ONT-004 |
|---|---|---|---|---|
| **Source ID** | SRC-ONT-001 | SRC-ONT-002 | SRC-ONT-003 | SRC-ONT-004 |
| **Jurisdiction** | Ontario | Ontario | Ontario | Ontario |
| **Level** | Provincial | Provincial | Provincial | Provincial |
| **Data Category** | Provincial Budget | Public Accounts / Grants and Contributions | Public Sector Salary Disclosure (Sunshine List) | Conflict of Interest / Ethics |
| **Source Name** | Ontario Budget | Ontario Public Accounts and Grants / Transfer Payments | Ontario Public Sector Salary Disclosure | Ontario Integrity Commissioner |
| **Source Owner** | Ontario Ministry of Finance | Treasury Board Secretariat of Ontario | Treasury Board Secretariat of Ontario | Office of the Integrity Commissioner of Ontario |
| **Source URL** | Budget page: https://www.ontario.ca/page/ontario-budget · Open data: https://data.ontario.ca — **confirm specific dataset URL** | Public Accounts: https://www.ontario.ca/page/public-accounts · Transfer payments CSV: https://data.ontario.ca — **confirm specific dataset URL** | [ontario.ca/page/public-sector-salary-disclosure](https://www.ontario.ca/page/public-sector-salary-disclosure) | [oico.on.ca](https://www.oico.on.ca) |
| **Licence / Terms** | Open Government Licence – Ontario — https://www.ontario.ca/page/open-government-licence-ontario | Open Government Licence – Ontario — https://www.ontario.ca/page/open-government-licence-ontario | Open Government Licence – Ontario — https://www.ontario.ca/page/open-government-licence-ontario | Ontario Legislature / officer-of-legislature website terms — confirm oico.on.ca terms of use (OGL-Ontario does not automatically apply) |
| **Licence Status** | **Approved** (OGL-Ontario confirmed — CV-SRC-REV-008 v0.2) | **Approved** (OGL-Ontario confirmed — CV-SRC-REV-009 v0.2) | **Approved** (OGL-Ontario — CV-SRC-REV-010 v0.2) | **Public Registry** (Ontario Legislature / oico.on.ca terms — CV-SRC-REV-011 v0.2) |
| **Reporting Period** | TBD — most recent Ontario budget year | TBD — most recent Public Accounts year | TBD — most recent disclosure year (typically prior calendar year, published March) | TBD — most recent disclosure year |
| **Update Frequency** | Annual (budget day) | Annual (fall) | Annual (March) | Annual / on disclosure |
| **App Update Frequency** | Annual | Annual | Annual | Annual |
| **Fetch Method** | Recommended: data.ontario.ca CSV/XLSX download (confirm availability for applicable year). Fallback: PDF from ontario.ca/page/ontario-budget. | Recommended: CSV download from data.ontario.ca transfer payments dataset. Fallback: PDF Public Accounts volumes. | TBD — CSV / XLSX download from ontario.ca or data.ontario.ca | TBD — PDF / web |
| **Machine Readable?** | **Yes (data.ontario.ca path if available) / Partial (PDF path)** — confirm data.ontario.ca availability for applicable year | **Yes (data.ontario.ca transfer payments CSV)** | Yes (CSV/XLSX available from ontario.ca) | No (PDF / web) |
| **Personal Information Risk** | Low — aggregate | Low — aggregate (grants to organisations) | High — named individuals; salary amounts | High — named public officials; financial disclosures |
| **Public Figure / Official Data?** | No | No (organisations) | Yes — named public-sector employees | Yes — named public officials |
| **Transformation Performed** | TBD | TBD — grouping by ministry/category planned | TBD — employer / salary band grouping planned | TBD |
| **Display Location in App** | TBD — Ontario Budget section | TBD — Ontario Spending / Grants section | TBD — Ontario Salary Disclosure section | TBD — Ontario Ethics / Disclosures section |
| **Firestore Collection** | TBD | TBD | TBD | TBD |
| **Last Fetched Date** | Not yet fetched | Not yet fetched | Not yet fetched | Not yet fetched |
| **Last Verified Date** | Not yet verified | Not yet verified | Not yet verified | Not yet verified |
| **Verification Status** | Needs Review | Needs Review | Needs Review | Needs Review |
| **Manual Review Flag Needed?** | Yes — PDF extraction may require manual review | TBD | TBD — CSV availability reduces manual review need | Yes — PDF / manual extraction required |
| **Notes** | **Step 23 (2026-08-02):** Licence Approved (OGL-Ontario). Source URLs confirmed: ontario.ca/page/ontario-budget and data.ontario.ca. Preferred path: data.ontario.ca CSV/XLSX if available for applicable year; fallback: PDF. Attribution: "Source: Ontario Ministry of Finance — Ontario Budget [year], Government of Ontario. Contains information licensed under the Open Government Licence – Ontario. Fetched [date]." Confirm data.ontario.ca availability for applicable budget year. Reporting year and fetch date TBD. See CV-SRC-REV-008 v0.2. | **Step 23 (2026-08-02):** Licence Approved (OGL-Ontario). Source URLs confirmed: ontario.ca/page/public-accounts and data.ontario.ca. Preferred path: data.ontario.ca transfer payments CSV (machine-readable: Yes). Attribution: "Source: Government of Ontario — Transfer Payments and Grants [fiscal year], data.ontario.ca. Contains information licensed under the Open Government Licence – Ontario. Fetched [date]." Confirm exact dataset URL on data.ontario.ca. Reporting year and fetch date TBD. See CV-SRC-REV-009 v0.2. | **Step 24 (2026-08-02):** Licence Approved (OGL-Ontario). Source owner confirmed (Government of Ontario — Treasury Board Secretariat). Machine-readable: Yes (data.ontario.ca CSV). Confirm exact dataset URL and calendar year at fetch. Attribution: "Source: Government of Ontario — Public Sector Salary Disclosure [year] (data.ontario.ca). Contains information licensed under the Open Government Licence – Ontario. Fetched [date]." **HIGH-RISK:** Named individuals with salary amounts. Second reviewer required. Ontario Privacy Commissioner guidance must be reviewed before display. Must display exact disclosed figures only — no rounding, estimation, or editorial commentary on salary fairness. CV-REG-002 update required. See CV-SRC-REV-010 v0.2. | **Step 24 (2026-08-02):** Classified as Public Registry (Ontario Legislature / oico.on.ca terms). Source owner confirmed (Office of the Integrity Commissioner of Ontario). Machine-readable: No — PDF/HTML only. Manual Review Only — no automated pipeline. Attribution: "Source: Office of the Integrity Commissioner of Ontario (oico.on.ca). [Report name and date]. [Direct link to official report.]" **HIGHEST RISK:** Second reviewer mandatory per record; must link to official oico.on.ca report for every displayed finding; no paraphrase or editorialization. CV-REG-002 update required. See CV-SRC-REV-011 v0.2. |

---

### Nova Scotia Sources

| Field | SRC-NS-001 |
|---|---|
| **Source ID** | SRC-NS-001 |
| **Jurisdiction** | Nova Scotia |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill status) |
| **Source Name** | Nova Scotia Legislature — Bills and Statutes, bill status table (current session) |
| **Source Owner** | Nova Scotia House of Assembly (Office of the Speaker; statutes: Office of the Legislative Counsel) |
| **Source URL** | https://nslegislature.ca/legislative-business/bills-statutes/bills (redirects to the current session, Assembly 65, Session 1) |
| **Licence / Terms** | https://nslegislature.ca/legal/copyright — material may be reproduced for non-commercial use; commercial use requires the Speaker's approval (statutes: Chief Legislative Counsel). Copyright held by the Nova Scotia House of Assembly on behalf of the Crown. The Speaker's Crest is reserved and is not used. |
| **Licence Status** | **Approved for non-commercial use** (founder decision 2026-12-16) under the Nova Scotia Legislature's published terms, subject to confirming the applicable attribution and reuse conditions. This is Civic Voice's operating decision, not permission granted by the Legislature. Commercial redistribution requires reassessment and any necessary permission. |
| **Reporting Period** | Current session (Assembly 65, Session 1: bills 0–308 as of 2026-12-16) |
| **Update Frequency** | As the House sits (stages change on sitting days) |
| **App Update Frequency** | Daily (.github/workflows/ca-provincial-bills-update.yml), disabled until the first import is verified (repository variable CA_PROVINCIAL_BILLS_AUTO_UPDATE_ENABLED) |
| **Fetch Method** | One request per run to the bill status table (HTML; robots.txt Crawl-delay 10 respected). Individual bill pages are not fetched, so sponsor and introduction date are not collected. engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs |
| **Machine Readable?** | Partial — structured HTML table |
| **Personal Information Risk** | Low — bill titles and stages; no personal information collected |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage key mapped to a status (1/2/3 readings, LA/PB/PL/WH committees, RA Royal Assent); "Month D, YYYY" → YYYY-MM-DD; titles unchanged; official bill link kept. No summaries, scores or votes. |
| **Display Location in App** | Nova Scotia province page — Recent Bills and New Laws tabs (attribution, check date and terms link shown with the records) |
| **Firestore Collection** | subnational_bills/CA-NS/bills/bill-&lt;n&gt; (existing ids preserved) and subnational_bills/CA-NS/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-16 (read-only check: 309 bills, 43 Royal Assent) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session, a bill disappearing, a bill losing Royal Assent or an unknown stage (the updater stops and writes nothing) |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the Nova Scotia Legislature. Reproduced for non-commercial use; not an official version." with a link to the copyright terms. The exact attribution and reuse conditions still need to be confirmed against the Legislature's terms before this entry is marked Verified. |

### Northwest Territories Sources

| Field | SRC-NT-001 |
|---|---|
| **Source ID** | SRC-NT-001 |
| **Jurisdiction** | Northwest Territories |
| **Level** | Territorial |
| **Data Category** | Territorial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of the Northwest Territories — Bills index (by session) |
| **Source Owner** | Legislative Assembly of the Northwest Territories |
| **Source URL** | https://www.ntlegislativeassembly.ca/documents-proceedings/bills (filtered by session: 20th Assembly 1st Session, and the closed sessions 19(2), 19(1), 18(3) already stored) |
| **Licence / Terms** | None published. The site shows only "© 2026. Legislative Assembly of the Northwest Territories" and a privacy statement; no copyright, terms-of-use or reuse page was found (checked 2026-12-16). |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-16): bill numbers, titles, stages, stage dates and official links, with attribution and a not-official notice. Bill texts, descriptions, images and other material are not reproduced. Civic Voice's operating decision, not permission from the Assembly. |
| **Reporting Period** | 20th Assembly, 1st Session (67 bills as of 2026-12-16) and closed sessions 19(2), 19(1), 18(3) |
| **Update Frequency** | As the House sits |
| **App Update Frequency** | GitHub Actions refresh disabled (CA_NT_BILLS_AUTO_UPDATE_ENABLED off): the Assembly's site returned HTTP 403 to the GitHub Actions runner on 2026-12-17 (run 49945496444, first request, nothing written) while the identical request succeeds from the founder's local connection. Temporary refresh for the pre-release period (founder approval 2026-12-17): a local Windows Task Scheduler task ("Civic Voice NT bills refresh", daily 20:30 Eastern) on the founder's computer runs the same updater from origin/main with the same validation, single transaction, backup and read-back; it disables itself on any HTTP 4xx refusal. First local run 2026-12-17: CHECKED, 171 bills, no changes. See CV-ISS-023. |
| **Fetch Method** | About 16 requests per run (20 bills a page, four sessions), 5 seconds apart; robots.txt sets no crawl delay and does not disallow the index. Individual bill pages and bill texts are not fetched. engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs --jurisdiction=CA-NT |
| **Machine Readable?** | Partial — structured HTML table with per-stage completion dates |
| **Personal Information Risk** | Low — bill titles and stages; no personal information collected |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage = furthest completed step (First Reading, Second Reading, Committee Review → "In committee", Third Reading, Assent → Royal Assent); the page's "Current step" label is not used. Introduced date = First Reading date; last action = latest completed step. A missing earlier step date is left empty (never filled in). Closed-session bills without assent → "Did not pass (session ended)". Titles unchanged; official link kept. |
| **Display Location in App** | Northwest Territories page — Recent Bills and New Laws tabs (check date and attribution shown with the records) |
| **Firestore Collection** | subnational_bills/CA-NT/bills/bill-&lt;n&gt;_-_&lt;assembly&gt;_&lt;session&gt;_ (existing ids preserved) and subnational_bills/CA-NT/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-16 (read-only check: 171 bills, 155 Royal Assent; 20(1): 67, 54 Royal Assent) |
| **Last Verified Date** | 2026-12-17 (first import: 171 bills, read-back and live page verified) |
| **Verification Status** | Needs Review — no explicit reuse terms identified; permission inquiry sent to the Legislative Assembly 2026-12-17 (reuse and automated access); awaiting reply (CV-ISS-023) |
| **Manual Review Flag Needed?** | Yes for a new session or assembly, a bill disappearing, a bill losing Royal Assent, unreadable stages or dates (the updater stops and writes nothing) |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the Legislative Assembly of the Northwest Territories. Factual information only; not an official version." No terms link (none published). Permission inquiry (reuse conditions and automated access) sent to the Assembly 2026-12-17. Pre-launch review item CV-ISS-023: licence status and automated-access permission must be resolved before public launch. |

### Nunavut Sources

| Field | SRC-NU-001 |
|---|---|
| **Source ID** | SRC-NU-001 |
| **Jurisdiction** | Nunavut |
| **Level** | Territorial |
| **Data Category** | Territorial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of Nunavut — Bills and Legislation |
| **Source Owner** | Legislative Assembly of Nunavut |
| **Source URL** | https://www.assembly.nu.ca/bills-and-legislation (one page: the bills currently before the 7th Legislative Assembly) |
| **Licence / Terms** | None published. No copyright notice, terms-of-use or reuse page was found on assembly.nu.ca (copyright, terms and disclaimer addresses return 404; checked 2026-12-17). |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-17): bill numbers, titles, stages, stage dates and official links, with attribution and a not-official notice. Bill texts and other material are not reproduced. Civic Voice's operating decision, not permission from the Assembly. |
| **Reporting Period** | 7th Legislative Assembly — 15 bills as of 2026-12-17 (11 with Royal Assent). The page does not state the session number. |
| **Update Frequency** | As the House sits |
| **App Update Frequency** | Daily (.github/workflows/ca-provincial-bills-update.yml), disabled until the first import is verified (repository variable CA_NU_BILLS_AUTO_UPDATE_ENABLED) |
| **Fetch Method** | One request per run; robots.txt disallows only /node/add/. Bill PDFs are linked, never fetched. engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs --jurisdiction=CA-NU |
| **Machine Readable?** | Partial — structured HTML table with a dated column per step |
| **Personal Information Risk** | Low — bill titles and stages; no personal information collected |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage = furthest dated step (First Reading, Second Reading, Reported from Standing Committee or from Committee of the Whole → "In committee", Third Reading, Assent → Royal Assent); a bill with only a notice date → "Notice given". Introduced date = First Reading date (the notice date is not used); last action = latest dated step. Assembly 7; session left empty (not published). Titles unchanged; official PDF link kept. |
| **Display Location in App** | Nunavut page — Recent Bills and New Laws tabs (check date and attribution shown with the records) |
| **Firestore Collection** | subnational_bills/CA-NU/bills/bill-&lt;n&gt; (existing ids preserved) and subnational_bills/CA-NU/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-17 (read-only check: 15 bills; 4 stored, 11 missing) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — no explicit reuse terms identified; first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session (bill numbers restart: a stored bill whose first reading date changes, that disappears or that loses Royal Assent stops the updater, which writes nothing), changed table columns, or unreadable dates |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the Legislative Assembly of Nunavut. Factual information only; not an official version." No terms link (none published). When a new session starts, the stored bills of the previous session need a reviewed decision (e.g. new ids) before the updater can continue. |


### Newfoundland and Labrador Sources

| Field | SRC-NL-001 |
|---|---|
| **Source ID** | SRC-NL-001 |
| **Jurisdiction** | Newfoundland and Labrador |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | House of Assembly of Newfoundland and Labrador — Progress of Bills |
| **Source Owner** | House of Assembly of Newfoundland and Labrador |
| **Source URL** | https://www.assembly.nl.ca/HouseBusiness/Bills/ga51session1/ (current session), with the bills index https://www.assembly.nl.ca/HouseBusiness/Bills/ read first to detect a new session |
| **Licence / Terms** | https://www.assembly.nl.ca/CopyrightPrivacyStatement.aspx — web content is protected by copyright; the Speaker permits excerpting and citing for purposes such as private study, research, criticism, review or journalistic fair comment, with the source acknowledged; commercial use requires the Speaker's express written approval (checked 2026-12-17). |
| **Licence Status** | **Factual legislative metadata only, non-commercial** (founder decision 2026-12-17): bill numbers, titles, stages, stage dates and official links, with the source acknowledged and a not-official notice. Act chapter numbers, bill texts and other material are not reproduced. Commercial reuse needs the Speaker's written approval: pre-launch item CV-ISS-024. |
| **Reporting Period** | 51st General Assembly, 1st Session — 44 bills as of the official table dated November 26, 2026 (39 with Royal Assent) |
| **Update Frequency** | As the House sits |
| **App Update Frequency** | Daily (.github/workflows/ca-provincial-bills-update.yml), disabled until the first import is verified (repository variable CA_NL_BILLS_AUTO_UPDATE_ENABLED) |
| **Fetch Method** | Two requests per run (bills index, then the session table), 3 seconds apart; robots.txt disallows only /search. Bill texts are linked, never fetched. engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs --jurisdiction=CA-NL |
| **Machine Readable?** | Partial — HTML table with a dated column per step (the published markup omits most opening row tags; the adapter reads rows by their closing tags) |
| **Personal Information Risk** | Low — bill titles and stages; no personal information collected |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage = furthest dated step (First Reading, Second Reading, Committee of the Whole → "In committee", Third Reading, Royal Assent); a bill listed with no dates → "Notice given". Introduced date = First Reading date; last action = latest dated step. Assembly 51, session 1. Titles unchanged. Links kept exactly as published (bill 32's official link is spelled "billl2632.htm"); a bill without a link points to the session page. One known misspelled date on the official page ("Novemeber") is read as November, with a warning. |
| **Display Location in App** | Newfoundland and Labrador page — Recent Bills and New Laws tabs (check date, attribution and copyright terms link shown with the records) |
| **Firestore Collection** | subnational_bills/CA-NL/bills/bill-&lt;n&gt; (existing ids preserved) and subnational_bills/CA-NL/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-17 (read-only check: 44 bills; 18 stored, 26 missing) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — non-commercial use under the published terms; commercial reuse permission is a pre-launch item (CV-ISS-024); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session (the index lists a session newer than ga51session1: the updater stops and writes nothing), a bill disappearing, a bill losing Royal Assent or changing its first reading date, changed table columns, or unreadable dates |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the House of Assembly of Newfoundland and Labrador. Reproduced for non-commercial use; not an official version." with a link to the copyright terms. |

### British Columbia Sources

| Field | SRC-BC-001 |
|---|---|
| **Source ID** | SRC-BC-001 |
| **Jurisdiction** | British Columbia |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of British Columbia — Progress of Bills (public JSON feed behind the official page) |
| **Source Owner** | Legislative Assembly of British Columbia |
| **Source URL** | https://www.leg.bc.ca/parliamentary-business/overview/43rd-parliament/2nd-session/bills/progress-of-bills (official page); data from https://api.lims.leg.bc.ca/pdms/bills/progress-of-bills/206 and the session list at https://api.lims.leg.bc.ca/graphql (read-only query), both loaded by the official page itself |
| **Licence / Terms** | https://www.leg.bc.ca/copyright — copyright claimed by the Legislative Assembly and the King's Printer; no reproduction "for financial gain, or other than personal use" without the express written consent of the Speaker; the printed version of a bill is the official version (checked 2026-12-17). |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-17): bill identifiers, titles, stages, stage dates and official links, with the source acknowledged and a not-official notice. Bill texts, Act chapter numbers, sponsors and other material are not reproduced. Attribution is not treated as authorization: the Speaker's written consent is a pre-launch item (CV-ISS-025). |
| **Reporting Period** | 43rd Parliament, 2nd Session (February 12 – September 22, 2026; ended at dissolution) — 44 bills, 20 with Royal Assent, 24 not passed. The 44th Parliament (from October 26, 2026) has not yet held a session. |
| **Update Frequency** | The session is closed; the record changes only if the Legislature corrects it |
| **App Update Frequency** | Daily check (.github/workflows/ca-provincial-bills-update.yml), disabled until the first import is verified (repository variable CA_BC_BILLS_AUTO_UPDATE_ENABLED) |
| **Fetch Method** | Two requests per run, 3 seconds apart: the session list (POST, one read-only query), then the session's bills (GET). Public, no authentication; no access restriction is bypassed. engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs --jurisdiction=CA-BC |
| **Machine Readable?** | Yes — JSON (not documented as a public API; every field read is type-checked and any change in shape stops the update) |
| **Personal Information Risk** | Low — bill titles and stages; sponsor names in the feed are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage: Royal Assent when dated; otherwise "Did not pass (session ended)", since the session ended at dissolution (one members' bill, M 235, was also ruled out of order). Introduced date = First Reading date (reinstated members' bills keep their 2025 date); last action = latest dated step. Ids bill-<n> (government), bill-m<n> (members'), bill-pr<n> (private); numbers shown as "Bill 2", "Bill M 217". Links: the furthest reading document listed in the feed, at the address the official page uses. Titles unchanged. |
| **Display Location in App** | British Columbia page — Recent Bills and New Laws tabs, with a note that these are the 43rd Parliament's 2nd Session bills and that the 44th Parliament has not yet held a session |
| **Firestore Collection** | subnational_bills/CA-BC/bills/bill-&lt;id&gt; and subnational_bills/CA-BC/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-17 (read-only check: 44 bills; none stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — the Speaker's written consent is a pre-launch item (CV-ISS-025); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for any newer session (the 44th Parliament's first session will stop the updater until a reviewed change), a change to the session's end date, a bill disappearing or losing Royal Assent, a changed first reading date, a changed feed shape, or an unexpected document path |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the Legislative Assembly of British Columbia. Factual information only; not an official version." |

### Ontario Sources — Legislative Assembly bills

| Field | SRC-ON-001 |
|---|---|
| **Source ID** | SRC-ON-001 |
| **Jurisdiction** | Ontario |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of Ontario — Current bills (official page, saved from a browser) |
| **Source Owner** | Legislative Assembly of Ontario |
| **Source URL** | https://www.ola.org/en/legislative-business/bills/current (every bill of the session on one page, each with its dated event history) |
| **Licence / Terms** | https://www.ola.org/en/office-assembly/copyright-privacy — the Speaker permits displaying, printing, reproducing and otherwise using excerpts without charge if the use is reasonable, fair and non-commercial and credits the Assembly; the permission is not acknowledgement that the use is made under the Assembly's authority; no use of the coat of arms or other Assembly trademarks (checked 2026-12-17). |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-17): bill identifiers, titles, stages, stage dates and official links, with the Assembly credited and a not-official notice. Sponsors, bill texts and other material are not reproduced. Commercial use and authorized automated access are open questions (CV-ISS-027). |
| **Reporting Period** | 44th Parliament, 1st Session (began April 14, 2025) — 234 bills on 2026-12-17 (174 public, 60 private): 99 Royal Assent, 13 in progress (12 in committee, 1 at second reading), 18 defeated at second reading, 103 at first reading, 1 ruled out of order |
| **Update Frequency** | Daily while the House sits |
| **App Update Frequency** | Manual only: a person saves the official page from a browser and runs the updater on that file. No scheduled run and no workflow step (founder decision 2026-12-17). |
| **Fetch Method** | **None — ola.org refuses automated requests** (HTTP 403 "Access Denied" from its edge network to any non-browser client, including robots.txt; checked 2026-12-17). No access restriction is bypassed: engine/ca-provincial-bills-update.cjs --jurisdiction=CA-ON --from-file=<saved page> reads the saved file and makes no request. |
| **Machine Readable?** | No — HTML page; no official feed or open dataset (the Ontario Data Catalogue's bill tables are restricted). A saved page must parse completely (every bill block; public bill numbers 1…N without gaps) or nothing is written. |
| **Personal Information Risk** | Low — bill titles and stages; sponsor names on the page are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage from the event history: Royal Assent; ruled out of order; defeated (latest event a lost vote); in committee (latest event names a committee); otherwise the furthest reading. Introduced date = First Reading date; last action = latest event date. Ids bill-<n> (public), bill-pr<n> (private); numbers shown as "Bill 148", "Bill PR52". Links: each bill's official page under parliament-44/session-1. Titles unchanged. |
| **Display Location in App** | Ontario page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-ON/bills/bill-&lt;id&gt; and subnational_bills/CA-ON/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-17 (official page read in a browser for the assessment; none stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — authorized automated access, machine-readable data and reuse terms are open (CV-ISS-027); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a different session note (prorogation, a new session or dissolution), a bill link outside the configured session, an incomplete save, a bill disappearing or losing Royal Assent, a changed first reading date (bill-number reuse), a withdrawn or lapsed bill, or an unknown stage |
| **Notes** | Attribution shown in the app: "Bill titles, numbers, stages and dates from the Legislative Assembly of Ontario. Reproduced for non-commercial use; not an official version." with a link to the copyright terms. |

### New Brunswick Sources — Legislative Assembly bills

| Field | SRC-NB-001 |
|---|---|
| **Source ID** | SRC-NB-001 |
| **Jurisdiction** | New Brunswick |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of New Brunswick — Bills (session list and each bill's Progression Timeline) |
| **Source Owner** | Legislative Assembly of New Brunswick |
| **Source URL** | https://www.legnb.ca/en/legislation/bills?legsession=36 (20 bills a page) and each bill's page under https://www.legnb.ca/en/legislation/bills/61/3/ |
| **Licence / Terms** | https://www.legnb.ca/en/disclaimer — information on the site may be reproduced without charge for educational purposes, private study, research, reporting or a newspaper summary, provided it is accurate and not presented as an official version. Commercial reuse is not addressed. |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-18): bill numbers, titles, stages, stage dates and official links, with the Assembly credited and a not-official notice. Sponsors, bill types and bill texts are not stored. Commercial reuse is open (CV-ISS-028). |
| **Reporting Period** | 61st Legislature, 3rd Session (opened October 20, 2026; adjourned to March 16, 2027) — 21 bills on 2026-12-18: 16 Royal Assent, 3 at first reading, 2 defeated at second reading. The 2nd Session (about 51 bills) is deferred (founder decision 2026-12-18). |
| **Update Frequency** | Daily while the House sits |
| **App Update Frequency** | Optional weekly refresh (workflow step off until CA_NB_BILLS_AUTO_UPDATE_ENABLED is 'true'); first import by hand with the approved plan hash |
| **Fetch Method** | HTTPS GET of the session's list pages and each bill's page, 10 seconds apart as robots.txt asks (about 23 requests a run; robots.txt disallows nothing). No feed or API is published. |
| **Machine Readable?** | No — HTML pages, parsed strictly; a list entry and its bill page must agree (introduced date = First Reading date; Royal Assent status = Royal Assent date; a defeated status = a defeated motion) or nothing is written |
| **Personal Information Risk** | Low — bill titles and stages; sponsor names on the pages are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage from the list's status ("Second Reading (Motion Defeated)" shown as Defeated). Introduced date = First Reading date and last action = latest dated timeline event, both from the bill's page. |
| **Display Location in App** | New Brunswick page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-NB/bills/bill-&lt;n&gt; and subnational_bills/CA-NB/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-18 (check run; nothing stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — commercial reuse terms open (CV-ISS-028); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a newer session in the selector or the session closing, a bill link outside the configured session, a list entry and bill page disagreeing, a bill disappearing or losing Royal Assent, or a changed introduced date — each stops the update with nothing written |
| **Notes** | Attribution shown in the app: "Bill numbers, titles, stages and dates from the Legislative Assembly of New Brunswick (legnb.ca). Factual information only; not an official version." with a link to the disclaimer. |

### Alberta Sources — Legislative Assembly bills

| Field | SRC-AB-001 |
|---|---|
| **Source ID** | SRC-AB-001 |
| **Jurisdiction** | Alberta |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of Alberta — Bills by Legislature (session check) and the session's Assembly Dashboard (bill status) |
| **Source Owner** | Legislative Assembly of Alberta (Legislative Assembly Office) |
| **Source URL** | https://www.assembly.ab.ca/assembly-business/bills/bills-by-legislature and https://www.assembly.ab.ca/assembly-business/assembly-dashboard?legl=31&session=2&sectionb=d |
| **Licence / Terms** | https://www.assembly.ab.ca/disclaimer — the Speaker permits personal or public non-commercial use if accuracy is checked, materials are not altered except for length, the Assembly is acknowledged as the source, copies are not presented as official or as affiliated with or endorsed by the Assembly, and materials are not used in advertising for political party purposes or during general election or by-election periods. Commercial use or financial gain needs the Speaker's prior written approval. |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-18): bill numbers, titles (legend markers removed), stages, stage dates and official links, with the Assembly credited and a not-official notice. Attribution is not treated as permission for any otherwise restricted use. Sponsors are not stored (the 2026-05-31 legacy records' sponsors are cleared). The Speaker's commercial-use approval and the election-period condition are pre-launch dependencies (CV-ISS-029). |
| **Reporting Period** | 31st Legislature, 2nd Session (opened October 23, 2025) — 66 bills on 2026-12-18 (45 government, 19 private members' public, 2 private): 49 Royal Assent, 9 defeated, 2 referred to a standing committee, 1 withdrawn, 5 at first reading |
| **Update Frequency** | Daily while the House sits |
| **App Update Frequency** | Optional weekly refresh (workflow step off until CA_AB_BILLS_AUTO_UPDATE_ENABLED is 'true'); first import by hand with the approved plan hash |
| **Fetch Method** | HTTPS GET of two pages, 5 seconds apart. robots.txt lists only a sitemap. No feed or API is published. |
| **Machine Readable?** | No — HTML, parsed strictly; every bill must be in the configured session, every dated reading must parse, and each numbering series (1…, 201…, Pr1…) must be complete, or nothing is written |
| **Personal Information Risk** | Low — bill titles and stages; sponsor names on the page are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Stage: Royal Assent; defeated; withdrawn; In committee (latest entry a referral to a standing committee); otherwise the furthest reading passed. Introduced date = First Reading date; last action = latest dated reading (coming-into-force entries are not dates). Legend markers "*" and "($)" removed from titles. |
| **Display Location in App** | Alberta page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-AB/bills/bill-&lt;n&gt; (bill-pr&lt;n&gt; for private bills; the 46 legacy records keep their ids) and subnational_bills/CA-AB/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-18 (check run; nothing stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — commercial use and election-period conditions open (CV-ISS-029); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a newer session selected or linked, a bill outside the configured session, a gap in a numbering series, an undated reading, a bill disappearing or losing Royal Assent, or a changed introduced date — each stops the update with nothing written |
| **Notes** | Attribution shown in the app links to the Assembly's disclaimer. |

### Quebec Sources — Assemblée nationale bills

| Field | SRC-QC-001 |
|---|---|
| **Source ID** | SRC-QC-001 |
| **Jurisdiction** | Quebec |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Assemblée nationale du Québec — Bills list for the session (English; session check and titles) and "Cheminement des projets de loi" progress report (French; stage dates) |
| **Source Owner** | Assemblée nationale du Québec |
| **Source URL** | https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projets-loi-44-1.html and https://www.assnat.qc.ca/fr/travaux-parlementaires/projets-loi/rapport/projets-loi-44-1.html |
| **Licence / Terms** | https://www.assnat.qc.ca/en/propos-site/droits-propriete-intellectuelle.html — reproduction free of charge if the use is reasonable, fair, non-commercial and non-profit, the content is not modified or altered, it does not harm the honour or reputation of the Assembly or of the persons shown, and the Assemblée nationale du Québec is credited as the source. Content, including bills, may not be used for commercial or promotional purposes without the Assembly's prior permission (renseignements@assnat.qc.ca). The official text prevails over the website. |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-18): bill numbers, the Assembly's own English titles (unmodified), stages, stage dates and official links, with the Assembly credited and a not-official notice. Attribution is not treated as permission for any otherwise restricted use. Sponsors, bill types and Act chapter numbers are not stored. Commercial-use permission is a pre-launch dependency (CV-ISS-030). |
| **Reporting Period** | 44th Legislature, 1st Session (opened December 1, 2026) — 9 bills on 2026-12-18 (5 government, 4 private members'): 2 Royal Assent (Bills 2 and 3), 7 introduced |
| **Update Frequency** | Daily while the Assembly sits |
| **App Update Frequency** | Optional refresh (workflow step off until CA_QC_BILLS_AUTO_UPDATE_ENABLED is 'true'); first import by hand with the approved plan hash |
| **Fetch Method** | HTTPS GET of two pages, 10 seconds apart. robots.txt does not restrict these pages. RSS feeds exist but are excluded by robots.txt and are not used. |
| **Machine Readable?** | No — HTML, parsed strictly; the session selector's first entry must be the configured session marked "Current session", the report must show the same session, every bill must appear in both pages, every stage name must be known and dated in date order, or nothing is written |
| **Personal Information Risk** | Low — bill titles and stages; sponsor names on the report are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Status = latest stage in the report: Présentation → introduced; consultations and detailed study in committee → committee; Adoption du principe → adoption in principle; Prise en considération du rapport → report stage; Adoption → passed; Sanction → Royal Assent. Introduced date = Présentation date; last action = latest dated sitting. A final committee stage naming a committee that has not sat yet is accepted undated (warning). Bills carried over from an earlier session, withdrawals and any other stage stop the update for review. |
| **Display Location in App** | Quebec page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-QC/bills/bill-&lt;n&gt; and subnational_bills/CA-QC/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-18 (check run; nothing stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — commercial-use permission open (CV-ISS-030); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session, a report showing another session, a bill missing from either page, an unknown or undated stage, stages out of date order, a carried-over bill, a bill disappearing or losing Royal Assent, or a changed introduced date — each stops the update with nothing written |
| **Notes** | Attribution shown in the app: "Bill numbers, titles, stages and dates from the National Assembly of Québec (assnat.qc.ca). Factual information only; not an official version." with a link to the Assembly's terms. Government information on the Quebec page (Premier, Lieutenant Governor, cabinet) is written in Civic Voice's own words from official facts: quebec.ca prohibits reproduction without authorization, so no quebec.ca text or agenda entries are copied; the Premier's page links to the official public agenda instead (CV-ISS-030). The legislature is named "National Assembly of Québec" in the app. |
---

### Saskatchewan Sources — Legislative Assembly bills

| Field | SRC-SK-001 |
|---|---|
| **Source ID** | SRC-SK-001 |
| **Jurisdiction** | Saskatchewan |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of Saskatchewan — Bills page (current "Progress of Bills" link) and the Progress of Bills PDF for the session |
| **Source Owner** | Legislative Assembly of Saskatchewan |
| **Source URL** | https://www.legassembly.sk.ca/legislative-business/bills/ (the PDF is linked there under "Current Bills before the Assembly") |
| **Licence / Terms** | None published: the site shows a copyright notice and a privacy statement, but no reuse terms. |
| **Licence Status** | **Factual legislative metadata only** (founder decision 2026-12-18): bill numbers, the Assembly's English titles, stages, stage dates and links to each bill's PDF, with the Assembly credited and a not-official notice. Members' names, Royal Recommendation dates, committee names and coming-into-force codes are not stored. Reuse terms are a pre-launch dependency (CV-ISS-031). |
| **Reporting Period** | 30th Legislature, 3rd Session — 38 bills in the PDF dated December 10, 2026 (27 government, 11 private members', no private bills): 7 Royal Assent (Bills 62, 65, 66, 68, 69, 70, 87), 31 at first reading |
| **Update Frequency** | After each sitting day (the PDF is replaced) |
| **App Update Frequency** | Optional refresh (workflow step off until CA_SK_BILLS_AUTO_UPDATE_ENABLED is 'true'); first import by hand with the approved plan hash |
| **Fetch Method** | HTTPS GET of the Bills page, then the PDF, 10 seconds apart. legassembly.sk.ca has no robots.txt. saskatchewan.ca and the Lieutenant Governor's site are never requested (their robots.txt excludes AI agents); information from them comes only from pages saved by hand. |
| **Machine Readable?** | No — PDF, read by text position; every page must carry the configured session heading and the expected column headings, and the newest previous session on the Bills page must be the configured one, or nothing is written |
| **Personal Information Risk** | Low — bill titles and stages; members' names in the PDF are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Each date is placed under the column heading it sits beneath. Status = furthest dated stage: Royal Assent → royal_assent; 3rd Reading → third_reading; committee report or amendment date → report_stage; a committee named → committee; 2nd Reading → second_reading; otherwise first_reading. Introduced date = 1st Reading; last action = latest stage date. A bilingual bill's French title (after " / ") is dropped. An unknown entry, a date in the first committee column, stages out of order, a gap in the numbering, a private bill or a bill without its own link in the PDF stops the update for review. |
| **Display Location in App** | Saskatchewan page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-SK/bills/bill-&lt;n&gt; and subnational_bills/CA-SK/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-18 (check run; nothing stored) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — no published reuse terms (CV-ISS-031); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session, a changed page or column format, an unknown entry, a private bill, a bill disappearing or losing Royal Assent, or a changed introduced date — each stops the update with nothing written |
| **Notes** | Attribution shown in the app: "Bill numbers, titles, stages and dates from the Legislative Assembly of Saskatchewan (legassembly.sk.ca). Factual information only; not an official version." |

---

### Manitoba Sources — Legislative Assembly bills (saved by hand)

| Field | SRC-MB-001 |
|---|---|
| **Source ID** | SRC-MB-001 |
| **Jurisdiction** | Manitoba |
| **Level** | Provincial |
| **Data Category** | Provincial bills and laws (bill stages) |
| **Source Name** | Legislative Assembly of Manitoba — the session's bills page and the Status of Bills PDF, both saved from a browser by the founder |
| **Source Owner** | Legislative Assembly of Manitoba |
| **Source URL** | https://web2.gov.mb.ca/bills/43-4/index.php and https://www.gov.mb.ca/legislature/business/billstatus.pdf |
| **Licence / Terms** | https://www.gov.mb.ca/legislature/copyright.html — download, reproduce, display or distribute for non-commercial use only; material may not be altered (except for length) and the source must be acknowledged; any other use needs the Speaker's written permission. |
| **Licence Status** | **Needs Review** — whether Civic Voice's use is non-commercial is a founder decision (CV-ISS-032). Only bill numbers, English titles, stages, stage dates and links to each bill's page are stored, with the Assembly credited and a not-official notice. Members' names, committee names and French titles are not stored. |
| **Reporting Period** | 43rd Legislature, 4th Session (opened November 17, 2026) — saved 2026-12-18; the PDF reads "Last updated: December 3, 2026". 34 bills listed: the formal Bill 1 (not printed) is not imported; 33 imported (6 government, 27 private members', no private bills): 2 reported from committee (Bills 2, 6), 1 at second reading (Bill 207), 30 at first reading. Bills 202 and 203 appear in neither file. |
| **Update Frequency** | The PDF is replaced as bills advance |
| **App Update Frequency** | Manual only: no workflow step. A refresh means the founder saves both pages again and runs check mode with them. |
| **Fetch Method** | Never downloaded. www.gov.mb.ca excludes AI agents in robots.txt; web2.gov.mb.ca is treated the same way. The updater reads the two saved files (--from-file twice) and records each file's SHA-256 in the plan and report. |
| **Machine Readable?** | No — HTML list and a PDF read by text position; the page must show the configured session, page 1 of the PDF the configured session heading, every page the expected column headings and one "Last updated" date, or nothing is written |
| **Personal Information Risk** | Low — bill titles and stages; sponsors' names are not stored |
| **Public Figure / Official Data?** | Official legislative records |
| **Transformation Performed** | Titles and links from the saved bills page; stage dates from the PDF, each placed under the column heading it sits beneath. Status = furthest stage: Royal Assent → royal_assent; Concurrence and 3rd Reading → third_reading; report stage amendment or a committee report date → report_stage; a committee named → committee; 2nd Reading → second_reading; otherwise first_reading. The two files must list exactly the same bills. An unknown entry, stages out of order, a private bill or a bill without its page link stops the update for review. |
| **Display Location in App** | Manitoba page — Recent Bills and New Laws tabs |
| **Firestore Collection** | subnational_bills/CA-MB/bills/bill-&lt;n&gt; and subnational_bills/CA-MB/bills/_source (provenance; never listed) |
| **Last Fetched Date** | 2026-12-18 (pages saved by hand) |
| **Last Verified Date** | Not yet verified |
| **Verification Status** | Needs Review — non-commercial terms (CV-ISS-032); first import awaits plan approval |
| **Manual Review Flag Needed?** | Yes for a new session, a changed page or column format, an unknown entry, a private bill, a bill missing from either file, a bill disappearing or losing Royal Assent, or a changed introduced date — each stops the update with nothing written |
| **Notes** | Attribution shown in the app: "Bill numbers, titles, stages and dates from the Legislative Assembly of Manitoba. Reproduced for non-commercial use; not an official version." with a link to the Assembly's copyright statement. Showing that notice does not settle whether the non-commercial permission applies to Civic Voice (CV-ISS-032). Government information on the Manitoba page comes from pages saved by hand (Premier, Assembly cabinet list and MLA list with party standings) and the Lieutenant Governor's site (manitobalg.ca: biography and installation address; its robots.txt is empty). Biographies are written in Civic Voice's own words; cabinet titles are reproduced as published. |

## Attribution Statements

The following attribution statements are the approved formats for sources in this
register, consistent with CV-POL-002 Section 6.2. Update the reporting period and
fetched date for each cycle.

**Statistics Canada:** *(Licence: Approved — Statistics Canada Open Licence)*
> "Source: Statistics Canada, [Dataset name], [reporting period]. Adapted from Statistics Canada under the Statistics Canada Open Licence. Fetched [date]."

**CRA Charities:** *(Licence: Approved — OGL-Canada 2.0, open.canada.ca path)*
> "Source: Canada Revenue Agency — Registered Charities database, Government of Canada (open.canada.ca). Contains information licensed under the Open Government Licence – Canada. Data reflects T3010 filings for [fiscal year]. Fetched [date]."

**Federal Budget:** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Department of Finance Canada — Federal Budget [year], Government of Canada. Contains information licensed under the Open Government Licence – Canada. Fetched [date]."

**Public Accounts of Canada:** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Receiver General for Canada — Public Accounts of Canada [fiscal year], Government of Canada. Contains information licensed under the Open Government Licence – Canada. Fetched [date]."
>
> *Proactive disclosure path:* "Source: Government of Canada — Proactive Disclosure: Grants and Contributions [fiscal year], open.canada.ca. Contains information licensed under the Open Government Licence – Canada. Fetched [date]."

**Lobbying Registry:** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Office of the Commissioner of Lobbying of Canada — Registry of Lobbyists (lobbycanada.gc.ca). Contains information licensed under the Open Government Licence – Canada. Data current as of [fetched date]."

**Elections Canada:** *(Licence: Approved — OGL-Canada 2.0)*
> *Election results:* "Source: Elections Canada — [Election name] results (elections.ca). Contains information licensed under the Open Government Licence – Canada. Fetched [date]."
>
> *Campaign finance:* "Source: Elections Canada — Political Entities Financial Returns (elections.ca). Contains information licensed under the Open Government Licence – Canada. Financial return data for [election/fiscal year]. Fetched [date]."

**LEGISinfo (SRC-FED-008):** *(Licence: Public Registry, Parliament of Canada website terms; reuse clarification pending)*
> "Source: LEGISinfo, Library of Parliament (parl.ca), [parliament-session], retrieved [date]. Not an official version; see the official LEGISinfo page for each bill."

**Senate of Canada senators list (SRC-FED-009):** *(Licence: Public Registry, Parliament of Canada website terms; reuse clarification pending)*
> "Source: Senate of Canada, senators (sencanada.ca), retrieved [date]. Not an official version; see each senator's official Senate page."

**Federal ministry (SRC-FED-010, SRC-FED-011):** *(Licence: Public Registry, Parliament of Canada website terms, reuse clarification pending; pm.gc.ca non-commercial reproduction)*
> "Source: House of Commons of Canada, Current Ministry (ourcommons.ca); titles: Office of the Prime Minister, Cabinet and Secretaries of State (pm.gc.ca), retrieved [date]. Not an official version."

**GC InfoBase (SRC-FED-012):** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Treasury Board of Canada Secretariat, GC InfoBase (open.canada.ca), retrieved [date]. Contains information licensed under the Open Government Licence – Canada. Not an official version."

**Proactive disclosure of contracts (SRC-FED-013):** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Treasury Board of Canada Secretariat, Proactive Publication – Contracts over $10,000 (open.canada.ca), retrieved [date]. Contains information licensed under the Open Government Licence – Canada. Not an official version."

**Proactive disclosure of grants and contributions (SRC-FED-014):** *(Licence: Approved — OGL-Canada 2.0)*
> "Source: Treasury Board of Canada Secretariat, Proactive Disclosure – Grants and Contributions (open.canada.ca), retrieved [date]. Contains information licensed under the Open Government Licence – Canada. Not an official version."

**Statistics Canada functions of government (SRC-FED-015):** *(Licence: Approved — Statistics Canada Open Licence)*
> "Adapted from Statistics Canada, Table 10-10-0024-01, Canadian classification of functions of government, by general government component, federal government, Canada (released [date]). This does not constitute an endorsement by Statistics Canada of this product."

**Statistics Canada indicators for Government Statistics (SRC-FED-016):** *(Licence: Approved — Statistics Canada Open Licence)*
> "Source: Statistics Canada, Table [table number], [table title], Canada ([reference period], released [date]). Adapted from Statistics Canada; this does not constitute an endorsement by Statistics Canada of this product."

**Supreme Court of Canada (SRC-FED-017):** *(Licence: Review Required — commercial-use question open; factual metadata and links only)*
> "Source: Supreme Court of Canada (scc-csc.ca): [list of judges / scheduled hearings / case information for docket [number] / Case in Brief for [neutral citation]], retrieved [date]. Factual information and links only. Not an official version, and not made in affiliation with or with the endorsement of the Supreme Court of Canada."

**House of Commons Debates — Question Period and Members' statements (SRC-FED-018):** *(Licence: Review Required — commercial-use question open; factual metadata and links only)*
> "Source: House of Commons of Canada, Debates (Hansard), [Parliament and session], Sitting No. [number], [date] (ourcommons.ca), retrieved [date]. Metadata and links only; the text of the debates is not reproduced. Not an official version of the Debates, and not made in affiliation with or with the endorsement of the House of Commons."

**House of Commons e-petitions (SRC-FED-019):** *(Licence: Review Required — Founder non-commercial position recorded 2026-12-13, not a House authorization; data-access questions open; factual metadata and links only)*
> "Source: House of Commons of Canada, e-petitions (ourcommons.ca/petitions), petition [number], retrieved [date]. Factual information and links only; the text of the petition, the petitioner's name and the government response are not reproduced. Signatures are collected only on ourcommons.ca. Not an official version, and not made in affiliation with or with the endorsement of the House of Commons."

**Canada.ca news, Prime Minister's news and Canada Gazette (SRC-FED-020 to SRC-FED-022):** *(Licence: Review Required — non-commercial terms; reassess before any commercial use)*
> "Sources: Canada.ca News Centre (Government of Canada departments), Office of the Prime Minister (pm.gc.ca), Canada Gazette (gazette.gc.ca) and LEGISinfo (Library of Parliament). Titles and excerpts are copied from the source. Reproduced for non-commercial public information. This is not an official version; follow the links for the original." Each item names its publisher and links to the original page.

**Conflict of Interest and Ethics Commissioner:** *(Licence: Public Registry — Parliament website terms)*
> "Source: Office of the Conflict of Interest and Ethics Commissioner of Canada (ciec-ccie.parl.gc.ca). [Report name and date]. [Direct link to official report.]"

**Ontario Budget:** *(Licence: Approved — OGL-Ontario)*
> "Source: Ontario Ministry of Finance — Ontario Budget [year], Government of Ontario. Contains information licensed under the Open Government Licence – Ontario. Fetched [date]."

**Ontario Public Accounts / Transfer Payments:** *(Licence: Approved — OGL-Ontario)*
> "Source: Government of Ontario — Transfer Payments and Grants [fiscal year], data.ontario.ca. Contains information licensed under the Open Government Licence – Ontario. Fetched [date]."

**Ontario Sunshine List:** *(Licence: Approved — OGL-Ontario)*
> "Source: Government of Ontario — Public Sector Salary Disclosure [year] (data.ontario.ca). Contains information licensed under the Open Government Licence – Ontario. Fetched [date]."

**Ontario Integrity Commissioner:** *(Licence: Public Registry — Ontario Legislature / oico.on.ca terms)*
> "Source: Office of the Integrity Commissioner of Ontario (oico.on.ca). [Report name and date]. [Direct link to official report.]"

---

## How to Add a New Source

1. Assign the next sequential Source ID in the applicable jurisdiction block
   (e.g., SRC-FED-008, SRC-ONT-005, SRC-BC-001).
2. Complete all fields in the register table. Use `TBD` only for fields that are
   genuinely unknown at the time of entry — resolve TBDs before data from the source
   is displayed in the app.
3. Set Licence Status to `Review Required` until the licence has been confirmed by the
   Data Lead per CV-POL-002 Section 7.
4. Set Verification Status to `Needs Review` until data has been spot-checked per
   CV-SOP-001 Section 7.
5. Do not set Verification Status to `Verified` until at least 3–5 key values have been
   spot-checked against the source.
6. Update this register's Change Log below.
7. Notify the Compliance Lead that a new source has been added.

---

## Related Documents

| Document | Status |
|---|---|
| [CV-POL-002 Data Sources and Attribution Policy](../policies/CV-POL-002%20Data%20Sources%20and%20Attribution%20Policy.md) | Draft |
| [CV-SOP-001 Data Verification SOP](../procedures/CV-SOP-001%20Data%20Verification%20SOP.md) | Draft |
| [CV-SOP-002 Monthly Data Update SOP](../procedures/CV-SOP-002%20Monthly%20Data%20Update%20SOP.md) | Draft |
| [CV-POL-004 Public Disclaimer and Non-Affiliation Statement](../policies/CV-POL-004%20Public%20Disclaimer%20and%20Non-Affiliation%20Statement.md) | Draft |
| [CV-IDX-001 Canadian Compliance Package Index](../CV-IDX-001%20Canadian%20Compliance%20Package%20Index.md) | Draft |

---

> **Final Note:** This register is a draft. All TBD fields must be resolved before the
> corresponding data is displayed in the app. Sources with Licence Status of "Review
> Required" must not be used for public display until the licence is confirmed and the
> status is updated to "Approved" or "Public Registry". Named individual data (salary,
> lobbying, ethics disclosures) is high-risk and requires a second review per CV-SOP-001
> Section 15 before publication.

---

## Change Log

| Version | Date | Author | Change |
|---|---|---|---|
| 0.1 | 2026-07-26 | Founder / Data Lead | Initial draft — 11 placeholder source entries across federal and Ontario scope |
| 0.2 | 2026-08-02 | Founder / Data Lead | Step 23 Source Approval Batch 1: Licence Status updated to Approved for SRC-FED-001 (Statistics Canada Open Licence), SRC-FED-003 (OGL-Canada 2.0), SRC-FED-004 (OGL-Canada 2.0), SRC-ONT-001 (OGL-Ontario), SRC-ONT-002 (OGL-Ontario). Source URLs confirmed for these five sources. Preferred fetch method (XLSX/CSV paths) documented. Attribution statements updated with confirmed wording. Machine-readability updated. SRC-FED-002, 005, 006, 007 and SRC-ONT-003, 004 remain at Review Required. |
| 0.3 | 2026-08-02 | Founder / Data Lead | Step 24 Source Approval Batch 2 — Public Registries and High-Risk Sources: Licence Status updated for all six remaining sources. SRC-FED-002 (CRA Charities) → Approved (OGL-Canada 2.0, open.canada.ca path). SRC-FED-005 (Lobbying Registry) → Approved (OGL-Canada 2.0). SRC-FED-006 (Elections Canada) → Approved (OGL-Canada 2.0). SRC-FED-007 (Federal Ethics Commissioner) → Public Registry (Parliament website terms; Manual Review Only). SRC-ONT-003 (Sunshine List) → Approved (OGL-Ontario). SRC-ONT-004 (Ontario Integrity Commissioner) → Public Registry (Ontario Legislature terms; Manual Review Only). Attribution statements confirmed for all six sources. Licence/Terms cells updated to reflect confirmed terms. High-risk controls documented in Notes for each source. CV-REG-002 update flagged for SRC-FED-005, 006, 007 and SRC-ONT-003, 004. |
| 0.4 | 2026-12-05 | Founder / Data Lead | Added SRC-FED-008 LEGISinfo (official URLs, Parliament of Canada website terms and reproduction permissions, attribution, "not an official version" presentation requirement, Firestore collection, verification of the 2026-12-01 import: CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA). Reuse clarification pending. |
| 0.5 | 2026-12-05 | Founder / Data Lead | Added SRC-FED-009 Senate of Canada senators list (official URLs, Parliament of Canada website terms and the Senate's Permission to Reproduce, attribution, Firestore collection, update approach, verification of the 2026-12-05 import: CV-REC-001-2026-12-05-SENATE-ROSTER-IMPORT-CA). Display not yet activated. Reuse clarification pending. |
| 0.6 | 2026-12-06 | Founder / Data Lead | Added SRC-FED-010 House of Commons Current Ministry and SRC-FED-011 Office of the Prime Minister Cabinet and Secretaries of State pages (official URLs, terms, attribution, Firestore collection, update approach, verification of the 2026-12-05 import: CV-REC-001-2026-12-05-MINISTRY-IMPORT-CA). Rule not deployed; display not yet activated. House reuse clarification pending. |
| 0.7 | 2026-12-06 | Founder / Data Lead | Added SRC-FED-012 GC InfoBase open datasets (Treasury Board of Canada Secretariat; OGL-Canada) for the Government Ministries section: official URLs, attribution, Firestore document, guarded weekly refresh (disabled until approved), preserved legacy records. First write pending approval of the content hash. |
| 0.8 | 2026-12-08 | Founder / Data Lead | SRC-FED-012 GC InfoBase: first import approved, applied and verified (CV-REC-001-2026-12-08-FEDERAL-ORGANIZATIONS-IMPORT-CA); weekly refresh activated after a successful manual check run. Verification status Needs Review → Verified. |
| 0.9 | 2026-12-08 | Founder / Data Lead | Added SRC-FED-013 Proactive Publication – Contracts over $10,000 (Treasury Board of Canada Secretariat; OGL-Canada) for the Government Contracts section: official URLs, attribution, managed Firestore documents, guarded weekly refresh (disabled until approved), preserved legacy contract records. First write pending approval of the plan hash. |
| 0.10 | 2026-12-08 | Founder / Data Lead | SRC-FED-013: corrected the description of the 500 older jurisdiction 'CA' contract documents (ten reporting periods, 2023-24 Q1 to 2025-26 Q2, verified read-only on 2026-12-08). No other change. |
| 0.11 | 2026-12-08 | Founder / Data Lead | SRC-FED-012: added the Budget Distribution files (Public Accounts expenditures by standard object; Federal Programs and their actual and planned spending), Firestore documents, reconciliation rule and a guarded weekly refresh (disabled until approved). First write pending approval of the plan hash. |
| 0.12 | 2026-12-08 | Founder / Data Lead | Added SRC-FED-014 Proactive Disclosure – Grants and Contributions (Treasury Board of Canada Secretariat; OGL-Canada) for the Grants & Contributions tab and view: official URLs, attribution, counting rules (awards; amendments disclosed under their own reference number listed apart), privacy rule for individuals, managed Firestore documents, guarded weekly refresh (disabled until approved). First write pending approval of the plan hash. |
| 0.13 | 2026-12-09 | Founder / Data Lead | Added SRC-FED-015 Statistics Canada Table 10-10-0024-01, functions of government, federal government component (Statistics Canada Open Licence) for the Spending by Purpose panel of Where the Money Goes: official URLs, accounting notes, reference-year to fiscal-year mapping, attribution, one managed Firestore document, guarded weekly check (disabled until approved). First write pending approval of the plan hash. |
| 0.14 | 2026-12-10 | Founder / Data Lead | SRC-FED-015: first import approved, applied and verified (plan SHA-256 ec12d7875ae2b41d4d98566f7a9cb5b1281546c99efd65889449f13f00816bf6; final read-only validation and production verification passed). Verification status Needs Review → Verified. Weekly refresh still disabled. |
| 0.15 | 2026-12-10 | Founder / Data Lead | Added SRC-FED-016 Statistics Canada indicators for the Government Statistics page (14 series from 13 tables; Statistics Canada Open Licence): series, coordinates, reference periods, derived CPI change, preliminary handling, exclusions (average rent, housing starts, non-Statistics Canada providers), one managed Firestore document, guarded weekday refresh (disabled until approved). First write pending approval of the plan hash. SRC-FED-001: pointer to SRC-FED-016. Correction: the version 0.14 status change had been applied to the SRC-FED-013 row by mistake; SRC-FED-013 is restored to its earlier wording and SRC-FED-015 now shows Verified. Header version brought to 0.15. |
| 0.16 | 2026-12-10 | Founder / Data Lead | SRC-FED-016: first import approved, applied and verified in `civic-voice-5ea94` (plan SHA-256 8cd67f6951985a817b54bf529cb1bb78b275027f6a761b5c49008c0fecabb878; 14 indicators and 130 observations, 0 source mismatches, production read-back equal to the approved plan, no other record changed). Verification status Needs Review → Verified. Weekday refresh still disabled. |
| 0.17 | 2026-12-10 | Founder / Data Lead | SRC-FED-013 and SRC-FED-014: Needs Review → Verified after a cross-check of the approval records, import reports, production read-back results, manual workflow checks and current Firestore write provenance. SRC-FED-013: import of 2026-12-08 (plan SHA-256 f6249977699c12c26f0c5dea219ed4f58fed48cb42f2e8f5358a8a06c06b5aff; 7 documents; 224,053 disclosures re-checked; historical contract records unchanged; manual check run 48183201187 succeeded). SRC-FED-014: import of 2026-12-10 (plan SHA-256 436b81cf0a1df129bdb96e3dd0c3d65e1a570ab7136e518cde8dea4a6b23c5b6; 55 documents; 511 other documents unchanged; manual check run 48459093235 succeeded). Last fetched and verified dates, display locations and notes updated. No other source status changed. |
| 0.18 | 2026-12-10 | Founder / Data Lead | Added SRC-FED-017 Supreme Court of Canada (Section 8): current judges, judgments since 2024 (neutral citation, date, dockets, court appealed from, panel, the outcome line recorded by the Registry, official links) and upcoming hearings, from www.scc-csc.ca; factual metadata and links only, no Case in Brief, judgment or biography text; one managed Firestore document (`supreme_court_cases/ca-scc-overview`); guarded weekday refresh disabled until approved; the 61 legacy Canadian court records kept and hidden. Licence Status Review Required: whether Civic Voice is a non-commercial use is not assumed; the first import waits for that decision (or the Court's written permission) and for approval of the plan hash. Attribution statement added. Header version brought to 0.18. |
| 0.19 | 2026-12-11 | Founder / Data Lead | Added SRC-FED-018 House of Commons Debates (Hansard) for Question Period and Members' statements (Section 9): rolling window of the 50 most recent sittings from the official Debates XML and the Members XML on www.ourcommons.ca; factual metadata and links only (sittings, topic headings, time markers, intervention ids and types as labelled, speakers matched to House PersonIds with the party and riding or role printed that day, French-language flag), no debate text, quotations or summaries, questions and answers not paired; one managed Firestore document (`member_recent_activity/ca-hoc-question-period`, size limit 900,000 bytes); guarded weekday refresh disabled until approved (`CA_HANSARD_AUTO_UPDATE_ENABLED`). Licence Status Review Required: the Speaker's Permission excludes commercial purposes and the Open Data page names no licence; whether Civic Voice is a non-commercial use is not assumed; the first import waits for that decision (or the Office of the Speaker's authorization) and for approval of the plan hash. Attribution statement added. Runbook `docs/federal-question-period.md`. Header version brought to 0.19. |
| 0.20 | 2026-12-11 | Founder / Data Lead | Added SRC-FED-019 House of Commons e-petitions (Section 10, Phase 1, #72), official parliamentary petitions only. **Content:** e-petitions open for signature, as factual metadata and links only: number, House subject category and keywords, opening and closing times, validated signature totals and the province breakdown as published, and the sponsoring Member. No petition text, petitioner information or government responses. **Source:** the unfiltered public list (an undocumented endpoint, read without any CAPTCHA token) and each petition's public page; the Open Data XML is reCAPTCHA-gated and not used. **Safeguards:** strict completeness checks, including a second full reading that must contain the same set of petition numbers; one managed Firestore document (`member_recent_activity/ca-hoc-petitions`); the first import writes only a reviewed snapshot with its exact approved SHA-256, at most 72 hours old. **Refresh:** daily refresh prepared but disabled (`CA_PETITIONS_AUTO_UPDATE_ENABLED`) until the licence decision and a reliable, officially supported access method. **Statuses:** Licence Review Required; Verification Needs Review. Official petitions are distinguished from future Civic Voice community petitions, which are out of scope. Attribution statement added. Runbook `docs/federal-petitions.md`; draft request to the House `docs/petitions-data-access-request.md` (not sent). Header version brought to 0.20. |
| 0.21 | 2026-12-13 | Founder / Data Lead | SRC-FED-019: recorded the Founder's position that Civic Voice is currently intended for non-commercial public-information use, conditional on no advertising, paid features, sponsorship or other commercial use being active (none found on 2026-12-13). Stated that this is not a licence or authorization from the House of Commons. Recorded the House's reuse restrictions and the requirement to reassess, and seek the Speaker's written authorization where needed, before any monetization or commercial reuse. Re-checked the Open Data Petitions feed (still reCAPTCHA-gated; lacks category, keywords and PersonId; includes petitioners' names) and kept the current read-only method. Fresh read-only check: plan SHA-256 `953885d4d9376b555245f3d51349f595d13dbd6db19262c058f37882e6d04455`, 112 open e-petitions, not imported. Licence Status stays Review Required; Verification Status stays Needs Review. |
| 0.22 | 2026-12-13 | Founder / Data Lead | Added SRC-FED-020 Canada.ca News Centre feeds, SRC-FED-021 Prime Minister of Canada news and SRC-FED-022 Canada Gazette RSS for the Canadian News & Announcements page: official URLs, non-commercial terms (Review Required; reassess before any commercial use), safeguards, the managed document `news_alerts/ca-official-news`, and the personal-information note on releases that name individuals. Legacy AI-enriched Canadian `news_alerts` records are no longer shown (kept, not deleted). Verification status Needs Review until the first approved import. |
| 0.23 | 2026-12-13 | Founder / Data Lead | SRC-FED-020 to SRC-FED-022: recorded the approved initial import into `civic-voice-5ea94` (`news_alerts/ca-official-news`, completed 2026-12-13 19:58:22 UTC; plan SHA-256 `f5c4cf17a271e2fbec7aed7c27773b49ffc05be2eb41b9b23703e9364bd8e76a`; content SHA-256 `62198d89259efa2d66e6d6c6a59a88d3d35ca8570fca7c3268831467f6b83814`; 379 records; sources retrieved 2026-12-13 19:48:24 UTC) and its integrity verification as completed. Legacy news and voting records unchanged; automatic refresh remains disabled. Licence Status stays Review Required and Verification Status stays Needs Review for licensing and reuse conditions; a successful import is not a licence verification. |
| 0.24 | 2026-12-16 | Founder / Data Lead | SRC-FED-017: recorded the Founder's decision to proceed under the Supreme Court of Canada's non-commercial reproduction terms, with conditions (non-commercial operation; official factual case details and links only; the Court identified as the source; not presented as an official publication; no Case in Brief text, judgment text, biographies or portraits; licence reassessment and, where applicable, the Court's written permission before any commercial redistribution). Licence status Review Required → Approved for non-commercial use. Verification status unchanged (Needs Review) until the first import is approved and verified. |
| 0.25 | 2026-12-16 | Founder / Data Lead | SRC-FED-017: first import approved, applied and verified in `civic-voice-5ea94` (plan SHA-256 dc2c4e78b89114826132d038945e8acd0b63d826897cc9ff6b5c6c476d6d9879; 131 judgments, 19 hearings, 9 current and 2 former judges; content hash match; 0 validation errors or warnings; production read-back equal to the approved plan; live page verified; no other record changed). Verification status Needs Review → Verified. Weekday refresh activation approved. Licence status and non-commercial conditions unchanged. |
| 0.26 | 2026-12-16 | Founder / Data Lead | SRC-NS-001 added (Nova Scotia Legislature bill status). Licence approved for non-commercial use under the Legislature's published terms, subject to confirming the attribution and reuse conditions; recorded as Civic Voice's operating decision, not permission from the Legislature; commercial redistribution requires reassessment. Verification status Needs Review pending the first import. |
| 0.27 | 2026-12-16 | Founder / Data Lead | SRC-NT-001 added (Legislative Assembly of the Northwest Territories bills index). No reuse terms are published; founder decision: factual legislative metadata only, with attribution and a not-official notice; no bill texts, descriptions or images. Verification status Needs Review. |
| 0.28 | 2026-12-17 | Founder / Data Lead | SRC-NT-001: first import verified; permission inquiry (reuse and automated access) sent to the Assembly; GitHub Actions refresh blocked by HTTP 403 and kept disabled; remains Needs Review; pre-launch item CV-ISS-023 opened. |
| 0.29 | 2026-12-17 | Founder / Data Lead | SRC-NU-001 added (Legislative Assembly of Nunavut, Bills and Legislation). No reuse terms are published; founder decision: factual legislative metadata only, with attribution and a not-official notice. Verification status Needs Review. (Version 0.28 is the Northwest Territories access entry, recorded separately.) |
| 0.30 | 2026-12-17 | Founder / Data Lead | SRC-NL-001 added (House of Assembly of Newfoundland and Labrador, Progress of Bills). Published terms permit excerpting and citing with acknowledgement; commercial use needs the Speaker's written approval. Founder decision: factual legislative metadata only, non-commercial, with attribution and a not-official notice; no Act chapter numbers in v1. Verification status Needs Review; commercial reuse tracked as CV-ISS-024. |
| 0.31 | 2026-12-17 | Founder / Data Lead | SRC-BC-001 added (Legislative Assembly of British Columbia, Progress of Bills, public JSON feed). Published terms bar reproduction beyond personal use without the Speaker's written consent. Founder decision: factual legislative metadata only, attribution not treated as authorization, no Act chapter numbers; the 43rd Parliament's 2nd Session imported as historical records. Verification status Needs Review; consent tracked as CV-ISS-025. |
| 0.32 | 2026-12-17 | Founder / Data Lead | SRC-ON-001 added (Legislative Assembly of Ontario, Current bills). ola.org refuses automated requests, so the source is a page saved from a browser (--from-file; no request is made). Published terms permit non-commercial excerpts with credit. Founder decision: factual legislative metadata only; 234 bills of the 44th Parliament, 1st Session; Needs Review (CV-ISS-027). |
| 0.33 | 2026-12-18 | Founder / Data Lead | SRC-NB-001 added (Legislative Assembly of New Brunswick bills, current 3rd Session only). Factual metadata with attribution and a not-official notice; Needs Review; commercial reuse tracked as CV-ISS-028. |
| 0.34 | 2026-12-18 | Founder / Data Lead | SRC-AB-001 added (Legislative Assembly of Alberta bills, 31st Legislature 2nd Session; replaces the 2026-05-31 legacy snapshot). Needs Review; commercial use and election-period conditions tracked as CV-ISS-029. |
| 0.35 | 2026-12-18 | Founder / Data Lead | SRC-QC-001 added (Assemblée nationale du Québec bills, 44th Legislature 1st Session; English list + French progress report). Needs Review; commercial-use permission and quebec.ca reproduction authorization tracked as CV-ISS-030. |
| 0.36 | 2026-12-18 | Founder / Data Lead | SRC-SK-001 added (Legislative Assembly of Saskatchewan bills, 30th Legislature 3rd Session; Progress of Bills PDF). Needs Review; no published reuse terms (CV-ISS-031). |
| 0.37 | 2026-12-19 | Founder / Data Lead | SRC-MB-001 added (Legislative Assembly of Manitoba bills, 43rd Legislature 4th Session; pages saved by hand, never downloaded). Needs Review; non-commercial terms (CV-ISS-032). |
