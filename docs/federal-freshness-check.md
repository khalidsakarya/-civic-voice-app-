# Federal freshness check (read-only)

Workflow: `.github/workflows/federal-freshness-check.yml`, Mondays 13:00 UTC and on demand (Actions → "Federal freshness check (read-only)" → Run workflow). Script: `engine/canada-federal-freshness-check.cjs`.

## What it does
- Downloads four official sources and compares them with Firestore through the existing read-only ingestions:

  | Source | Ingestion | Firestore records |
  |---|---|---|
  | House of Commons roster | `canada-mp-roster-ingest.cjs` | `members/ca-mp-<PersonId>` |
  | Senate of Canada roster | `canada-senate-roster-ingest.cjs` | `members/ca-sen-<senatorId>` |
  | LEGISinfo bills (current session, 45-1) | `canada-legisinfo-ingest.cjs` | `bills/legisinfo-45-1-*` |
  | Federal ministry: House of Commons Current Ministry, pm.gc.ca Cabinet and Secretaries of State | `canada-ministry-ingest.cjs` | `ministers/ca-min-<PersonId>` |

  It uses read-only Admin credentials, because the deployed rules refuse some public queries.
- Publishes a change report (job summary plus `federal-freshness-summary.md` / `.json`). It covers:
  - new records and changed fields (old → new), including **bill status updates** and ministry title, role or order changes;
  - official records **no longer in the source**: MPs and bills are reported only; senators and ministers would become `status: 'former'` if a plan is approved, and are never deleted;
  - attention items: id conflicts, rejected records, unmapped or colliding vote ids, stray `ministers` documents, and ministers without a sitting MP record. The documented House/pm.gc.ca title difference (LeBlanc) is listed as a note, not an attention item.
- Each source's full review package (`mp-roster/`, `senate-roster/`, `legisinfo/`, `ministry/`), including the **plan SHA-256**, is kept as a 90-day artifact.
- It **never writes and never deletes**. A failed source download, validation or read turns the run red; changes alone do not.

## Firestore reads and the daily quota
- The project uses Firestore's free daily quota (50,000 document reads).
- The four ingestions share one per-run query cache (`engine/lib/firestore-read-cache.cjs`), so a query they have in common is read once. Shared queries: Canadian `members`, `vote_counts`, and the `politicianId` field of `citizen_votes`.
- A run costs about **1,300 reads**, against about 1,900 without the cache; the summary states the estimate.
- The cache exposes read methods only: there is no `doc()`, `set()`, `update()`, `add()`, `delete()` or `batch()`.
- **On a quota error (RESOURCE_EXHAUSTED)** the run stops at once and the remaining sources are reported as "not run". The summary starts with "Stopped: the Firestore daily read quota is exhausted" and the run fails. Re-run it after the quota resets (midnight Pacific).

## Acting on a report (approval-gated)
1. Review the summary and the package of the source concerned.
2. Approve the exact plan hash for that source.
3. Apply it with the existing guarded writer (dry run first):
   - `node engine/canada-legisinfo-write.cjs --plan=<legisinfo-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`
   - `node engine/canada-mp-roster-write.cjs --plan=<mp-roster-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`
   - `node engine/canada-senate-roster-write.cjs --plan=<senate-roster-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`
   - `node engine/canada-ministry-write.cjs --plan=<ministry-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`

   The writers create new records and merge changes into official records only. The roster and ministry writers re-check the source; the others check the plan hash. None of them deletes. `voteId`s never change, so votes stay attached; ministers have no vote id.
4. MPs and bills no longer in the source are only reported. Marking them (for example `status: 'former'`) would be a separate decision.

## Notes
- A new official status wording that the deterministic mapping does not know appears as a warning (category "other") rather than being guessed.
- The rosters and the ministry change rarely (by-elections, appointments, resignations, cabinet shuffles); bills change most sitting weeks.
