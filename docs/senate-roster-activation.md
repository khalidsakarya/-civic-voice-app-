# Official Senate roster: import and staged activation

This document covers the pipeline that replaces the former hard-coded Senate roster (105 entries, most of them inaccurate). It is a runbook: every production step needs the Founder's separate approval of the exact plan SHA-256.

## Current state (this release)
- `src/utils/canadianSenators.js` sets `CA_SENATE_ACTIVATION = 'pending'`.
- What the Senate screens show:
  - the Federal Parliament Senate tab and the stand-alone Senate view show "Senate roster pending official data", with a link to https://sencanada.ca/en/senators/;
  - no senator is listed;
  - the only count shown is the fixed 105 seats.
- No Firestore read is made for the Senate roster.
- Legacy senator panel records stay in Firestore but are neither read nor shown (`CA_QUARANTINE.senateLegacyRecords`). They are:
  - `member_votes`, `member_attendance` (`CA-SEN-<name>`);
  - `member_bios`, `member_committees`, `member_expenses`;
  - a guessed e-mail address.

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

## Activation steps (each needs separate approval)
1. **Review.** Run the read-only ingestion with `--admin-read`. Review `senate-roster-run-summary.md` and the comparison. Expected today: 92 creates, 0 updates, 0 conflicts, 0 departures, 0 rejected, 0 vote-id collisions, 13 vacant seats.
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

## Not covered (separate decisions)
- Reproduction rights for sencanada.ca content are under clarification. Only factual roster fields are stored. The engine test fixture is reduced to the official list's table and filter labels (gender attributes removed).
- Restoring any legacy senator panel section requires a verified official source and an updated launch decision record.
- Adding the Senate to the weekly read-only freshness check.
