# Where the Money Goes (Canada, federal)

A government-wide view of federal spending for each Public Accounts year. It covers:

- what the money was spent on;
- which organizations spent it;
- who received the largest contracts and grants.

It is built in the browser from documents that are already verified and stored. It adds no new dataset, no updater and
no Firestore document, and it needs no rules change.

Code:

- `src/utils/canadianSpending.js` (pure helpers);
- `src/components/CaWhereMoneyGoes.jsx` (the page);
- the `money-canada` branch of `renderFinancialDashboard` in `src/App.js`.

Tests: `src/utils/canadianSpending.test.js` and `src/caQuarantine.test.js`.

## Sources reused

| Section | Document (all already managed and verified) | Source |
|---|---|---|
| Actual expenditures, authorities, spending by type, by organization | `federal_departments/ca-federal-budget-summary` and `ca-federal-budget-<fy>` (Budget Distribution) | Public Accounts of Canada via GC InfoBase (SRC-FED-012) |
| Organization names, portfolios, links to profiles | `federal_departments/ca-federal-organizations` | GC InfoBase (SRC-FED-012) |
| Largest contract suppliers | `government_contracts/ca-fed-contracts-summary` | Proactive disclosure of contracts (SRC-FED-013) |
| Largest grant and contribution recipients | `federal_departments/ca-fed-grants-summary` | Proactive disclosure of grants and contributions (SRC-FED-014) |

**Reads:** at most five per visit:

- the budget summary and the chosen year;
- the profiles;
- the contracts summary;
- the grants summary.

Each is cached for 24 hours under the same keys the ministry, contracts and grants views use. The legacy `budget_data`
document is still not read, and the legacy dashboard stays quarantined (`CA_QUARANTINE.spendingDashboard`).

## How the figures are kept apart

1. **Actual expenditures (Public Accounts)** are the only figures added up or split into shares.
   - The total is the sum of the expenditures of every organization with Public Accounts figures for the year.
   - **Spending by type** is the sum of each organization's standard objects. Revenues credited to the votes are shown
     as deductions. Organizations without a published breakdown are shown on their own line.
   - The page checks that these lines equal the Public Accounts total. Each organization may differ by up to $5 of
     source rounding, so the sum may differ by up to $5 for each organization. A larger difference is stated on screen
     rather than hidden.
2. **Authorities** (what Parliament made available) are shown beside expenditures. They are never added to or
   subtracted from them.
3. **Contract values and grant awards** are commitments disclosed in the year, often for several years. They are
   listed as "who receives" and linked to the official searches. They are never:
   - added to spending or to each other;
   - shown as a share of spending.
4. **Fiscal years:** budget years (`2025-26`) are matched to disclosure years (`2025-2026`). A year without stored
   disclosures says so.

## Check of the stored data (2026-12-10, local preview, read-only)

| Fiscal year | Organizations | Actual expenditures | Lines shown | Difference |
|---|---|---|---|---|
| 2025–26 | 126 | $477,062,886,929.15 | $477,062,886,929.92 | $0.77 |
| 2021–22 | 120 | $375,312,949,173.98 | $375,312,949,173.74 | −$0.24 |

2025–26 by type:

| Type | Amount |
|---|---|
| Transfer payments | $294.10 billion |
| Personnel | $66.49 billion |
| Public debt charges | $48.31 billion |
| Professional and special services | $22.77 billion |
| Other subsidies and payments | $22.28 billion |
| Revenues credited to the votes | −$15.40 billion |

Authorities for 2025–26 were $510.08 billion.

## Limitations shown on screen

- **Employment Insurance benefits** are paid from the Employment Insurance Operating Account and are not part of these
  figures.
- **The Canada Child Benefit** is delivered through the tax system and is not part of these figures.
- **Crown corporations** appear only for the money Parliament appropriates to them.
- **Basis:** these are expenditures against parliamentary authorities. The Annual Financial Report's total expenses use
  the accrual basis, so the two totals differ.
- **Plan year:** it has no actual figures and is not offered.
- Nothing on the page is a measure of waste, value for money or wrongdoing.

Spending by purpose (Statistics Canada, functions of government) is a separate panel on its own accounting basis, never
combined with the Public Accounts figures. It adds one more cached read per visit. See `docs/federal-spending-by-purpose.md`.
