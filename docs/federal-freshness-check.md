# Federal freshness check (read-only)

Workflow: `.github/workflows/federal-freshness-check.yml`, Mondays 13:00 UTC and on demand (Actions → "Federal freshness check (read-only)" → Run workflow). Script: `engine/canada-federal-freshness-check.cjs`.

## What it does
- Downloads the official **House of Commons roster** and **LEGISinfo bills** (current session, 45-1) and compares them with Firestore through the existing read-only ingestions (`canada-mp-roster-ingest.cjs`, `canada-legisinfo-ingest.cjs`). It uses read-only Admin credentials, because the deployed rules refuse public queries for legacy Canadian bills.
- Publishes a change report (job summary plus `federal-freshness-summary.md` / `.json`): new records, changed fields (old → new), **bill status updates**, and official records **no longer in the source** (reported only).
- Each source's full review package (`mp-roster/`, `legisinfo/`), including the **plan SHA-256**, is kept as a 90-day artifact.
- It **never writes and never deletes**. A failed source download or validation turns the run red; changes alone do not.

## Acting on a report (approval-gated)
1. Review the summary and the package of the source concerned.
2. Approve the exact plan hash for that source.
3. Apply it with the existing guarded writer (dry run first):
   - `node engine/canada-legisinfo-write.cjs --plan=<legisinfo-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`
   - `node engine/canada-mp-roster-write.cjs --plan=<mp-roster-proposed-docs.json> [--apply --approved-plan-sha256=<hash>]`

   The writers create new records and merge changes into official records only. They re-check the source (MP roster) or the plan hash, and never delete. `voteId`s never change, so votes stay attached.
4. Records no longer in the source (an MP who left, a bill dropped from the feed) are only reported. Marking them (for example `status: 'former'`) would be a separate decision.

## Notes
- A new official status wording that the deterministic mapping does not know appears as a warning (category "other") rather than being guessed.
- The roster changes rarely (by-elections, resignations); bills change most sitting weeks.
