# Official Senate roster: import and staged activation

This document covers the pipeline that replaces the former hard-coded Senate roster (105 entries, most of them inaccurate). It is a runbook: every production step needs the Founder's separate approval of the exact plan SHA-256.

## Current state: ACTIVE since 2026-12-05
- **Imported.** Approved plan `6d6ca036f92b1117b02e48177758672c0656dbb31a7aba6fa87626a857831b01` was applied on 2026-12-05: 92 documents `members/ca-sen-<senatorId>` were created and none were changed or deleted.
- **Verified.** A read-only check confirmed all 92 documents field for field, and no other collection changed. The change record is `compliance/records/evidence/CV-REC-001-2026-12-05-SENATE-ROSTER-plan-manifest.txt`.
- **Displayed.** `src/utils/canadianSenators.js` sets `CA_SENATE_ACTIVATION = 'official'` (commit 610fb5c).
  - The Senate tab and the stand-alone Senate view list the official senators, with counts derived from the records: 92 sitting senators, 13 vacant seats.
  - Group filters come from the records, and each senator links to their official page.
  - Votes use `ca-senator:<senatorId>`.
- **Senator panel.** It shows the official fields (province, affiliation, appointment date and advice) and an "Official Senate records" card. The card links to the senator's profile, Senate votes, attendance, committees, expense reports and the Senate Ethics Officer registry.
- **Re-validated on 2026-12-06.** A read-only re-run of the ingestion returned the same plan hash: 0 creates, 0 updates, 92 unchanged, 0 conflicts, 0 departures, 0 rejected.
- **Monitored weekly.** The weekly read-only freshness check (`.github/workflows/federal-freshness-check.yml`, Mondays 13:00 UTC) compares the stored roster with sencanada.ca.
- **Legacy records.** Older senator panel records stay in Firestore but are neither read nor shown (`CA_QUARANTINE.senateLegacyRecords`). They are:
  - `member_votes`, `member_attendance` (`CA-SEN-<name>`);
  - `member_bios`, `member_committees`, `member_expenses`;
  - a guessed e-mail address.

## Keeping the roster current (appointments, retirements, resignations)
- When the freshness check reports a difference, re-run steps 1–5 below with a new plan.
  - New senators become creates.
  - Changed fields become updates.
  - A senator who left becomes a departure: `status: 'former'`, never deleted, votes kept.
- Every new plan needs the Founder's approval of its exact SHA-256. A plan with 0 creates, 0 updates and 0 departures needs no write.

## Pipeline
| Step | Script | Writes |
|---|---|---|
| Read-only review | `node engine/canada-senate-roster-ingest.cjs --report-dir=<dir> --admin-read` | review package only |
| Dry run | `node engine/canada-senate-roster-write.cjs --plan=<dir>/senate-roster-proposed-docs.json` | nothing |
| Apply (approved plan only) | `node engine/canada-senate-roster-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>` | `members/ca-sen-<senatorId>` only |

- **Source:** the list served to sencanada.ca/en/senators/, plus each senator's official page for the Senate's numeric `senatorId`. About 95 page requests, paced.
- **Document id:** `members/ca-sen-<senatorId>`.
- **Vote id:** `ca-senator:<senatorId>`. It never changes.
- **Fields:**
  - `id`, `jurisdiction`, `chamber`, `officialSource: 'sencanada'`, `senatorId`, `slug`;
  - `name`, `firstName`, `lastName`, `sortName`, `postNominal`;
  - `province`, `provinceCode`, `affiliation`, `affiliationName`;
  - `nominationDate`, `retirementDate`, `advisedBy`, `status`;
  - `sourceUrl`, `voteId`, `data_source`, `data_source_retrieved_at`, `last_updated`.
  - No photographs, biographies, contact details or gender.
- **The whole run is refused if any of these hold:**
  - the list structure or columns change;
  - fewer than 70 or more than 105 senators;
  - a province exceeds its seats;
  - duplicate pages or senatorIds;
  - a senator page cannot be read or carries no single senatorId.
- **A senator is rejected** if their row disagrees with itself or the page, or the senator page title does not name them. The writer refuses any plan with rejections or conflicts.
- **Senators who leave the list are never deleted.** The plan proposes only `status: 'former'`, and their votes stay attached.
- **Writer safeguards:**
  - project guard before the first read;
  - create, or merge into official Senate records only;
  - aborts before any write on a non-official document, or on a changed voteId or senatorId;
  - re-downloads the list and refuses if it changed since the review;
  - never deletes.

## Roster change steps (each needs separate approval)
Steps 1–7 were completed for the first import on 2026-12-05. They are kept as the procedure for later roster changes. Step 7 applies only to a first activation or a rollback.

1. **Review.** Run the read-only ingestion with `--admin-read`. Review `senate-roster-run-summary.md` and the comparison. At the first import the expected result was 92 creates, 0 updates, 0 conflicts, 0 departures, 0 rejected, 0 vote-id collisions and 13 vacant seats. On 2026-12-06 it was 0 creates, 0 updates and 92 unchanged.
2. **Approve.** The Founder approves the exact plan SHA-256.
3. **Dry run.** Run the writer on the approved plan. The plan hash and the counts must equal the approved review. If anything differs, stop.
4. **Apply once.** Run with `--apply --approved-plan-sha256=<hash>`.
5. **Verify (read-only):**
   - the query `jurisdiction == 'CA'` and `officialSource == 'sencanada'` returns exactly the plan's documents, field for field;
   - no other document's update time changed (MPs, legacy members, bills, `vote_counts`, `citizen_votes`);
   - re-running the ingestion reports 0 creates, 0 updates and the same unchanged count.
6. **Change record.** Add a CV-REC-001 record with the plan manifest under `compliance/records/evidence/` (the same method as the LEGISinfo records).
7. **Activate the display.** A separate PR that changes only `CA_SENATE_ACTIVATION` to `'official'` (and the test asserting `'pending'`). After the merge:
   - check both Vercel projects serve the new commit;
   - check that the Senate tab lists the official senators, with counts derived from them ("92 sitting senators, 13 vacant seats"), group filters from the records, and official page links;
   - check that a test vote is not needed: the vote path is covered by `src/canadianSenateOfficial.test.js`.
8. **Rollback** if needed: set `CA_SENATE_ACTIVATION` back to `'pending'`. No data change is needed.

## Senate records: votes, attendance, expenses (imported 2026-12-06; profile display in review)

- **Imported.** Approved plan `12c99b518ba36ad1c39765cc4f571a14e0cf8161577a573add77551ec948ba46` was applied after a fresh read-only validation. The fresh plan was identical in content to the approved one, apart from run timestamps.
  - 276 documents were created: `member_votes` 93 (38 votes plus 92 senators), `member_attendance` 92 and `member_expenses` 91.
  - Verified field for field (276 of 276, 4,416 fields). `members`, `citizen_votes` and `vote_counts` were unchanged.
  - A read-only re-run reports `skip_unchanged` for all 276.
  - Change record: `compliance/records/evidence/CV-REC-001-2026-12-06-SENATE-RECORDS-plan-manifest.txt`.
- **Exclusions.**
  - Vote no. 6 of 2025-06-26 is excluded: it is in the Journals but not in the Senate votes list, and has no per-senator page. It will be added only once the Senate publishes individual ballots for it.
  - Thomas Pitfield (appointed 2026-09-18) has no expense document until a published quarter includes him.
  - House Officer quarters carry no total.

- **Pipeline.** `engine/canada-senate-records-update.cjs` with `engine/lib/canada-senate-records.cjs`. It reads the stored roster and never modifies it. Records are keyed by the same `ca-sen-<senatorId>` ids.
  - `member_votes/ca-senate-divisions` holds the session's recorded votes.
  - `member_votes/ca-sen-<id>` holds each senator's Yea / Nay / Abstention.
  - `member_attendance/ca-sen-<id>` holds the published attendance register counts.
  - `member_expenses/ca-sen-<id>` holds the quarterly expenditures from 2025-04-01.
  - The legacy `CA-SEN-<name>` records have different ids. They are never touched: any existing document the script does not manage is refused.
- **Validation.**
  - Each vote's per-senator marks must equal its published summary and the session list (date, tallies, result).
  - Each attendance row must add up: present + other public business + illness + leave = sitting days.
  - Expense rows are matched by the Senate's MemberId, or else by name and province, to exactly one sitting senator.
  - For House Officers, office and hospitality expenses and contracts are disclosed under the Senate House Officers tab (marked `*`). They are stored as `null` with `house_officer_budget: true` and no total.
- **Steps.**
  1. Read-only dry run, which produces `senate-records-plan.json` and its SHA-256.
  2. Founder approval of that exact hash.
  3. `--apply-plan=<file> --approve-plan=<sha256>`, which creates documents only where still absent.
  4. A read-only re-run, which must report `skip_unchanged`.
  5. A separate PR for the profile display.
  6. A refresh schedule only after separate approval.
- **Reuse.** See `docs/senate-records-reuse.md`. Senate content is reproduced under the Senate's published non-commercial permission, with its attribution conditions.

## Not covered (separate decisions)
- Only factual roster fields are stored. The engine test fixture is reduced to the official list's table and filter labels (gender attributes removed).
- Senate committee memberships and Senate Ethics Officer disclosures stay as links to the official pages.
- Restoring any other legacy senator panel section requires a verified official source and an updated launch decision record.
