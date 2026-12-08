# Government Contracts: Canadian federal proactive disclosure of contracts

How the Government Contracts section gets its data, what it shows, what the figures mean, and how it is kept current.
Register entry: SRC-FED-013 in `compliance/registers/CV-REG-001 Data Source Register.md`.

## Source

Treasury Board of Canada Secretariat, **Proactive Publication - Contracts over $10,000** (Open Government Licence – Canada).
Each federal organization reports its own contracts every quarter.

| Use | Location |
|---|---|
| Dataset | https://open.canada.ca/data/en/dataset/d8f85d91-7dec-4fd1-8055-483b77225d8b |
| Data API (one reporting period at a time) | https://open.canada.ca/data/en/api/3/action/datastore_search, resource `fac950c0-00d5-4ec1-a4d3-9cbebf98a305`, filter `reporting_period` |
| Field definitions and codes | https://open.canada.ca/data/en/recombinant-published-schema/contracts.json |
| One disclosure | `https://search.open.canada.ca/contracts/record/{owner_org},{reference_number}` |
| Amendment history | `https://search.open.canada.ca/contracts/record/{owner_org},{procurement_id}?amendments` |
| Full search | `https://search.open.canada.ca/contracts/?search_text=…&owner_org=…` |

The API returns at most 1,000 rows per request for this resource, so each quarter is read page by page until the
published total is reached. A short read, a failed request or an unsuccessful answer stops the run before any Firestore
access. (The earlier writer, `engine/canada-federal-contracts-write.cjs`, asked for 20,000 rows per page and would now
read only the first 1,000 of each quarter. It is superseded and not used again.)

## Coverage

The **last three fiscal years with an ended quarter, ended quarters only**. At the 2026-12-08 offline check:

| Fiscal year | Quarters | Disclosure rows | Contract rows | Amendment rows | Standing offer / supply arrangement rows |
|---|---|---|---|---|---|
| 2026-27 (partial) | Q1, Q2 | 46,034 | 36,402 | 9,518 | 114 |
| 2025-26 | Q1 to Q4 | 90,781 | 61,725 | 20,524 | 8,532 |
| 2024-25 | Q1 to Q4 | 87,239 | 59,884 | 19,614 | 7,741 |

Row counts equal the published totals; 0 rows were rejected (missing identifier, duplicate reference number, or wrong
period). A fiscal year that leaves the window is kept as last stored (`keptFromEarlierRuns`), never deleted.

## Definitions (official codes)

- **Contract** (`instrument_type` C, including call-ups against standing offers): counted once per contract. The same
  contract disclosed again as a contract in a later quarter is a re-disclosure and is counted once (`reReported`).
  Contract value = `contract_value` of that disclosure.
- **Amendment** (A): `amendment_value` is the change made by that amendment (negative for a decrease);
  `contract_value` on the row is the cumulative total after it. Amendments are counted in the year they are disclosed,
  including amendments to contracts awarded in earlier years.
- **Standing offer or supply arrangement agreement** (SOSA): a framework, usually with no value. Counted, never valued;
  purchases under it are disclosed as call-ups (contracts).
- **Total disclosed value** of a year = contract values + net amendment values. It is a commitment, not a payment.
  Actual spending is in the Public Accounts of Canada (SRC-FED-012 shows it per organization).
- **Solicitation procedure:** competitive = OB (open bidding), ST (selective tendering), TC (traditional); non-competitive
  = TN; AC (Advance Contract Award Notice) is shown separately; anything else is "not recorded".
- **Original value vs amended total:** `original_value` (at award) and `contract_value` (as last disclosed) are shown
  side by side and never merged.

Contracts are grouped from disclosure rows with the same rules as the earlier selection
(`engine/lib/canada-federal-contracts.cjs`): procurement number + supplier + department, then supplier + department +
original value + award date + delivery date, then supplier-name variants of the same procurement number. The same
procurement number disclosed by **more than one department** (412 contract records flagged in 2025-26, for example the Vancouver Shipyards contract
disclosed by both Fisheries and Oceans Canada and National Defence) is flagged on the contract page and never merged.

## Storage

Collection `government_contracts`, managed documents only (`jurisdiction: 'CA-FED-CONTRACTS'`,
`officialSource: 'tbs-proactive-contracts'`, `data_refresh.managed_by` set by the updater):

| Document | Content | Size (2026-12-08 check) |
|---|---|---|
| `ca-fed-contracts-summary` | Per fiscal year: rows by instrument, contracts, amendments, standing offers, totals by quarter, department, procedure, commodity type and supplier (top 25, top-10 share), cross-department count, and the list of selection parts with their content SHA-256 | 54 KB |
| `ca-fed-contracts-<FY>-1`, `-2` | The 1,000 largest contracts with a disclosure in that year (new contract or amendment), by last disclosed total value, 500 per document | 320 to 360 KB each |

Seven documents in all. A visit reads the summary and the two parts of the chosen year (3 reads), each cached in the
browser for 24 hours; a part is accepted only in the exact version the summary lists (`data_refresh.content_sha256`).
`government_contracts` is already publicly readable with no client writes, so **no rules change is needed**.

The jurisdiction is deliberately not `'CA'`: the older engine aggregates and replaces `'CA'` documents.

**Preserved and no longer read for Canada:** the 100 `ca-fed-contract-NNN` documents (`CA-FED-SELECTION`, 2025-26,
written 2026-10-26; all 100 source rows were re-found unchanged, but the ranking is out of date because of a late Q1
disclosure), the 500 jurisdiction `'CA'` documents written by the old engine on 2026-05-11 (a small partial set of disclosure
rows spread over ten reporting periods, 2023-24 Q1 to 2025-26 Q2; not a complete or ranked selection),
the `contracts` collection, and `summary_stats/contract_stats`. Nothing is deleted.

## What the section shows

Federal hub → **Government Contracts**:

- fiscal-year selector (a partial year is labelled);
- "What these figures cover, and what they do not" (always present);
- overview: contracts, amendments, standing offers, total disclosed value;
- competitive and non-competitive contracts by recorded procedure, ACAN separate;
- **Largest contracts**: search (supplier, department, description, procurement number, reference number), filters
  (department, procedure, value band), and a link to the official search for everything else;
- **Departments, quarters and suppliers**: totals by quarter and by organization (an organization opens its contracts),
  the 25 largest supplier names with their share, the top-10 share, and commodity types.

Contract page: original value and amended total (exact dollars and cents), the amendments disclosed in the year, how
the contract was disclosed in the year (new contract or amendment), dates, procedure, limited tendering reasons, bids,
standing offer, commodity type, supplier country, the cross-department note, the procurement and reference numbers with
links to the official record and amendment history, a link to the organization page (exact match of the disclosure's
`owner_org` with the organization's Open Government code), and a personal opinion kept only in the browser.
Organization pages link back to that organization's contracts.

Nothing in the section is a measure of waste, efficiency, risk or wrongdoing.

## Limitations (also shown on screen)

1. Only contracts over $10,000 that organizations report. Contracts withheld for security, privacy or other exceptions,
   and organizations not subject to the requirement, are not included.
2. Values are commitments as disclosed, not payments.
3. Amendments count in the year disclosed, including amendments to older contracts.
4. A contract disclosed by more than one department may be counted more than once in national totals.
5. Supplier totals group names exactly as reported (ignoring case and punctuation); the same company under different
   names is counted separately.
6. The list holds the 1,000 largest contracts with a disclosure in each year; all others are reachable through the
   official search.

## Updater and safeguards

`engine/canada-federal-contracts-update.cjs` (library `engine/lib/canada-federal-contracts-dataset.cjs`, tests
`engine/test-federal-contracts-update.cjs`, run in CI):

- **check** (default): download, validate, build, read the 7 stored documents (at most 8 reads), report. Never writes.
- `--write`: writes only documents whose content hash changed, after a backup of each, in one transaction that re-reads
  and re-verifies them.
- **First import** only with `--write --approved-sha256=<plan hash>`; any other first write is BLOCKED.
- BLOCKED (nothing written) when a fiscal year or quarter would disappear, a quarter falls below 95 % of its stored rows,
  a selection shrinks below 90 %, or a document with a managed id is not managed by this updater.
- FAILED (nothing written, previous documents stay) when any quarter cannot be read completely or validation fails.
- `--source-dir=<dir>` (check only) builds from saved `<period>.ndjson` files, for offline review.

Reports: `federal-contracts-report.json`, `federal-contracts-summary.md`, `federal-contracts-proposed.json`.

Workflow `.github/workflows/canada-federal-contracts-update.yml`: Tuesdays 12:20 UTC, **disabled** until the repository
variable `CA_CONTRACTS_AUTO_UPDATE_ENABLED` is `true`; manual runs default to check; main branch only; credentials from
the existing `unemployment-updates` environment, written to a temp file and removed.

## Activation order (each step needs the Founder's approval)

1. Merge the pull request.
2. Read-only check against production (from a clean checkout of main):
   `node engine/canada-federal-contracts-update.cjs --report-dir=<dir>` → confirm the plan SHA-256, counts and sizes.
   The hash changes whenever departments add or correct disclosures, so it must be taken from a fresh check.
3. Approve that exact hash; then
   `node engine/canada-federal-contracts-update.cjs --write --approved-sha256=<hash> --report-dir=<dir>`.
4. Read back and verify; check the live section without casting votes.
5. Run the workflow manually in check mode (expect UNCHANGED).
6. Separately approve setting `CA_CONTRACTS_AUTO_UPDATE_ENABLED=true`.
