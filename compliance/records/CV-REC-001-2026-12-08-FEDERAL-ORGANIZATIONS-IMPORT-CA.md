# CV-REC-001 — Change Record: initial import of the Canadian federal organizations (Government Ministries)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-08-FEDERAL-ORGANIZATIONS-IMPORT-CA |
| **Status** | Completed and verified. Weekly refresh activated by the Founder after a successful manual check run. |
| **Owner** | Founder / Data Lead |
| **Related policy** | CV-POL-002 Data Sources and Attribution Policy |
| **Source** | SRC-FED-012: Treasury Board of Canada Secretariat, GC InfoBase open datasets (CV-REG-001); Open Government Licence – Canada |
| **Date** | 2026-12-08; written 00:51:08 to 00:51:29 UTC |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Script** | `engine/canada-federal-organizations-update.cjs` (merged in PR #51; check mode by default; first creation only with `--approved-sha256`) |
| **Approved and applied content SHA-256** | `5306085108db4b339a9113149a129c9fce8ee82246ef3596ee479ac8f543965a` (timestamps excluded) |
| **Runbook** | `docs/federal-organizations.md` |

## 1. What was written
One document, `federal_departments/ca-federal-organizations`, created (create-only transaction):

- **Organizations:** 162 active organizations:
  - 22 ministerial departments;
  - 52 departmental agencies;
  - 3 service agencies;
  - 16 special operating agencies;
  - 17 departmental corporations;
  - 6 agents of Parliament;
  - 46 Crown corporations.
- **Fiscal years:** organizations 2026; Public Accounts 2021-22 to 2025-26; results 2024-25; plans 2025-26.
- **Financial figures:** 935 in total, each with its fiscal year:
  - 616 Public Accounts rows (127 organizations);
  - 51 transfer-payment records;
  - 88 actual-FTE, 90 planned-FTE and 90 planned-spending values.
- **Size:** 265,109 bytes.
- **Not written:** ministers' names (matched on screen from `ministers`), vote ids, scores or ratings.

## 2. Approval and pre-write checks
- **Final read-only validation (2026-12-08 00:38 UTC):**
  - check run: DRY_RUN, decision create;
  - independent re-derivation of all 162 organizations and 935 figures from freshly downloaded raw files: 0 differences;
  - 0 duplicates by organization id, name, legal title, open.canada.ca code or website;
  - 0 rejected records (115 organizations of the 2026 inventory excluded by institutional form or inactive status only).
- **Approval:** Founder approval of the exact content SHA-256 above.
- **Immediately before the write (00:49 UTC):**
  - a fresh rebuild gave the same hash, with 162 organizations;
  - the independent check found 0 issues;
  - `federal_departments/ca-federal-organizations` did not exist.

## 3. Result and read-back
- **Updater output:** `CREATED` (decision create, 0 backups because the document was new, nothing blocked).
- **Read-back:**
  - stored content SHA-256 equal to the approved value;
  - 162 organizations in plan order with 0 field differences;
  - validation 0 errors;
  - `data_refresh.managed_by` set by the updater.

## 4. Records confirmed unchanged
Per-document SHA-256 fingerprints were taken before and after the write:

| Collection (Canadian records) | Before | After |
|---|---|---|
| `federal_departments` (older, hand-entered) | 212 | 212, identical (the only addition is `ca-federal-organizations`; collection total 503 → 504) |
| `department_expenses` | 145 | 145, identical |
| `budget_validation` | 197 | 197, identical |
| `department_heads` | 40 | 40, identical |
| `department_votes` | 0 | 0 (the 15 legacy poll ids are kept in code) |
| `citizen_votes` / `vote_counts` | 25 / 3 | 25 / 3 |

## 5. Live verification
civic-voice-app.vercel.app → Federal hub → Government Ministries, view only, with no votes cast:

- 162 organizations, with correct counts by type;
- type and portfolio filters, and search ("health": 7 results);
- Health Canada's page: mandate, Minister of Health, five years of Public Accounts, transfers, FTEs and plans identical to the stored record;
- no console errors.

## 6. Automation
`.github/workflows/canada-federal-organizations-update.yml`:

- **Manual check run:** 47957929098, 2026-12-08, success.
- **Weekly schedule:** activated by the Founder through the repository variable `CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED`.
- **Writes:** later runs write only when the content hash changes, and never delete.
