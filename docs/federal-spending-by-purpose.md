# Spending by purpose (Canada, federal): Statistics Canada functions of government

This is a separate panel on the Where the Money Goes page (`docs/where-the-money-goes.md`). It shows federal government
spending by purpose, such as social protection, health, defence and general public services.

**Source.** Statistics Canada, Table 10-10-0024-01: *Canadian classification of functions of government, by general
government component* (Canadian Government Finance Statistics, survey 5218).

- Table: https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1010002401
- DOI: https://doi.org/10.25318/1010002401-eng
- Licence: Statistics Canada Open Licence. Register entry: SRC-FED-015.

**Code.**

| Part | File |
|---|---|
| Builder and source checks | `engine/lib/canada-federal-functions.cjs` |
| Guarded updater | `engine/canada-federal-functions-update.cjs` |
| Disabled workflow | `.github/workflows/canada-federal-functions-update.yml` |
| Engine tests | `engine/test-federal-functions-update.cjs` |
| App helpers | `src/utils/canadianFunctions.js` |
| App panel | `src/components/CaSpendingByPurpose.jsx` |
| App tests | `src/utils/canadianFunctions.test.js` |

## What is stored

There is one document, `federal_departments/ca-federal-spending-by-function`. It holds:

- **Scope:** Geography "Canada" and component "Federal government" only (coordinates `1.1.<function>.0.0.0.0.0.0.0`).
- **Classification:** the ten functions with their CCOFOG codes (701 General public services … 710 Social protection)
  and their 50 sub-functions.
- **Years:** the latest five reference years, in **millions of dollars as published**. Each year keeps:
  - its Statistics Canada status (preliminary, revised or none);
  - its release date.
- **Year labels:** each reference year is stored with its federal fiscal-year label.
  - Statistics Canada's reference period is "the end of fiscal year closest to December 31st".
  - For the federal government (April to March), reference year 2025 is therefore fiscal year 2025-26.
  - The panel always shows both labels: "Reference year 2025, which is the federal fiscal year 2025–26".
- **Notes:** Statistics Canada's footnotes 1, 2, 3, 5, 6, 8, 9 and 10, verbatim. They cover:
  - the reference period;
  - the exclusion of acquisitions of non-financial assets and consumption of fixed capital;
  - no consolidation between components;
  - the exclusion of government business enterprises;
  - all public debt interest counted under General public services;
  - "not elsewhere classified";
  - the 2023 reclassification of Indigenous programs.
- **Source details:** the table identity, licence, retrieval time and `data_refresh` provenance.

**No total is stored.** The table publishes no total. The panel's shares are of the sum of the ten published functions,
and the panel labels that sum as calculated by Civic Voice.

## Accounting rules

- These are government finance statistics, not Public Accounts expenditures. Their total differs from the Public
  Accounts total (2025: sum of functions $536.7 billion, against Public Accounts expenditures of $477.1 billion for
  2025-26). The figures are never:
  - added to, subtracted from, compared with or reconciled with the Public Accounts;
  - mixed with contract or grant commitments.
- The panel follows the fiscal year chosen on the page. A fiscal year with no Statistics Canada figures says so; the
  panel never substitutes another year.
- Published rounding: a function can differ from the sum of its sub-functions by a few million dollars. Validation
  accepts a difference of up to one million per sub-function. Any larger gap stops the run.

## Offline check, 2026-12-09 (no Firestore access)

| Item | Result |
|---|---|
| Table | released 2026-11-26, current, annual |
| Coverage | 60 federal series, reference years 2021 to 2025 |
| Status | 2025 preliminary, 2024 revised |
| Values | all available |
| Size | 24,455 bytes |
| Validation | 0 errors |

Values in millions of dollars:

| Function | 2024 (2024-25, revised) | 2025 (2025-26, preliminary) |
|---|---|---|
| Social protection | 189,226 | 195,907 |
| General public services | 139,200 | 137,982 |
| Health | 66,536 | 71,787 |
| Economic affairs | 36,833 | 38,695 |
| Defence | 26,467 | 31,654 |
| Public order and safety | 18,838 | 19,125 |
| Environmental protection | 25,383 | 12,557 |
| Education | 10,520 | 11,320 |
| Housing and community amenities | 6,530 | 10,731 |
| Recreation, culture and religion | 6,892 | 6,896 |
| Sum of the ten (calculated) | 526,425 | 536,654 |

The plan hash is not final until a fresh read-only check runs after the code change is merged. That check's hash is the
one to approve.

## Runbook

1. **Check** (read-only; one Firestore read):

   ```
   node engine/canada-federal-functions-update.cjs --report-dir=<dir>
   ```

   The run writes these files to the report directory:
   - `federal-functions-summary.md`, which includes the plan SHA-256;
   - `federal-functions-report.json`;
   - `federal-functions-proposed.json`.
2. **First import**, only after the hash is approved:

   ```
   node engine/canada-federal-functions-update.cjs --write --approved-sha256=<approved hash>
   ```

   It creates the one document. It is refused when:
   - the hash differs;
   - a document with that id already exists and was not written by this updater.
3. **Later refreshes:** the workflow is disabled until the repository variable `CA_FUNCTIONS_AUTO_UPDATE_ENABLED` is
   `true`.
   - Manual runs default to check.
   - A write happens only when the content hash changed, after a local backup.
   - A latest reference year going backwards is BLOCKED.
   - A changed table, unit or classification FAILS. In both cases nothing is written.

**Reads in the app:** one read per visit, cached for 24 hours (`federal_functions:CA:v1`).
