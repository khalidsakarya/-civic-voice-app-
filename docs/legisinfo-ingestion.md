# Official Canadian federal bills (LEGISinfo)

Deterministic, no AI. Every field is copied or mechanically derived from the Library of Parliament's LEGISinfo JSON; a value LEGISinfo does not supply is stored as `null`.

## Pipeline

| Step | Script | Writes to Firestore? |
|---|---|---|
| 1. Fetch, normalise, validate, compare, produce a review package | `engine/canada-legisinfo-ingest.cjs --report-dir=<dir>` | **Never** (no credentials, no Admin SDK; reads the public collections like the website does) |
| 2. Review `legisinfo-run-summary.md`, `legisinfo-comparison.json`, `legisinfo-proposed-docs.json` | people | no |
| 3. Apply exactly the reviewed plan | `engine/canada-legisinfo-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>` | **Only after explicit approval.** Creates/merges `bills/legisinfo-*` documents only. |

`--admin-read` (step 1) compares using read-only Admin credentials instead of the public REST read; needed after the proposed rules are deployed, because they deliberately refuse public queries for legacy Canadian bills.

### Sources
- List: `https://www.parl.ca/legisinfo/en/bills/json?parlsession=45-1`
- Per bill (sponsor, summary availability, and proof that the source link resolves to the same bill): `https://www.parl.ca/legisinfo/en/bill/45-1/c-2/json`
- Public page stored as `url`/`sourceUrl`: `https://www.parl.ca/legisinfo/en/bill/45-1/c-2`

### Document (`bills/legisinfo-45-1-c-2`)
`country`/`jurisdiction` `CA`, `officialSource: 'legisinfo'`, `parliament`, `session`, `parliamentSession`, `billNumber`, `sourceId`, `legisinfoId`, `title` (short title, else long title), `shortTitle`, `longTitle`, `status` (official wording), `statusCategory` (closed deterministic mapping: `in_progress`, `royal_assent`, `ended`, `outside_order_of_precedence`, else `other` with a warning), `latestStage`, `billType`, `originatingChamber`, `sponsor {name, constituency, title}`, `introducedDate` (first reading), `latestStageDate` (latest stage date LEGISinfo supplies; **not** claimed to be the last sitting), `royalAssentDate`, `hasLegislativeSummary`, `stages`, `publications`, `url`, `sourceUrl`, `data_source`, `data_source_retrieved_at`, `last_updated`, and `data_refresh` (provenance, written only by the automatic refresh). No summaries, arguments, impact scores or predictions are stored.

- `stages`: the per-bill `BillStages.HouseBillStages` and `SenateBillStages`, as `{chamber, stage, state, date}`, chamber of origin first. `state` is LEGISinfo's wording ("Completed", "In progress", "Not reached", "Not completed", "No activity"). `null` when the detail record has no stage list.
- `publications`: the bill-text versions, as `{type, url}`. A direct parl.ca DocumentViewer link is stored only for address patterns checked against the live site (first reading, third reading as passed by the chamber of origin, royal assent). Other versions (for example "As amended by committee") have `url: null`; the LEGISinfo page links every version.
- The Library of Parliament's legislative summary text is **not** copied: the Parliament of Canada notices give no reuse terms for Library publications. The app links to it on LEGISinfo when `hasLegislativeSummary` is true.

### Recorded votes linked to bills
The bill page reads two shared documents once per visit: `member_votes/ca-house-divisions` (House of Commons open data) and `member_votes/ca-senate-divisions` (Senate votes list). A vote is shown on a bill only when the chamber's own record names that bill number in the same parliament-session. Those documents are refreshed by the House and Senate records pipelines; nothing about votes is stored on the bill. Only the records written by those pipelines are used.

### Validation (a failing bill is rejected and listed, never written; a plan with any rejection cannot be applied)
List feed: all rows belong to the requested parliament-session, unique bill numbers and ids, a minimum count. Per bill: the per-bill record has the same id, number, session and title as the list row (this is what proves the source link points at the right bill); id/number/session/chamber agree; the link is `https://www.parl.ca/legisinfo/en/bill/<session>/<number>`; dates are real, not in the future and in order; royal assent date only with "Royal assent received"; only the allowed fields exist.

### Guards in the writer
Project guard (`civic-voice-5ea94`) before the first read; plan file hash must equal the approved hash (an edited plan is refused); every target is read first and the **whole run aborts** if any target id holds a non-LEGISinfo document; create-only for new ids (`create()` fails if the id appeared meanwhile), merge for changed official ones; no delete, no other collection, no other id. Dry run is the default.

## Preservation
- The ten seeded `ca-bill-*` documents, the 20 legacy `openparliament` documents (with generated analysis) and the `canada_open_gov_datasets` record are **not touched**. They are hidden by the client filter (PR 1) and, if the proposal in `docs/firestore-rules-proposal/` is later approved, by rules.
- `citizen_votes` and `vote_counts` are neither read nor written by the writer. New official bills use new vote ids (`ca-bill:legisinfo451c2`) that cannot collide with the seeded ones (`ca-bill:cabill...`), proven for every possible bill number by a test. Votes cast on the seeded bills stay where they are; they were cast on content that did not match any official bill and are deliberately **not** attributed to the real bills.

## App query
The Canadian bills query selects official records server-side (`country == 'CA'` and `officialSource == 'legisinfo'`, limit 500), so legacy documents cannot crowd official bills out of a fixed limit (the previous `country == 'CA'`, `limit(30)` returned the ten seeded records first). 45-1 had 207 bills on 2026-12-06.

## Recommended order
1. Merge this PR (the app shows "temporarily unavailable" until step 3; nothing else changes).
2. Review the run package (a fresh run reproduces it: the plan hash depends only on official data).
3. Approve and run the writer (205 creations) once. The app then lists the official bills.
4. Separately decide on the rules proposal (see its README).

## Automatic refresh (disabled until approved)
`engine/canada-legisinfo-update.cjs`, run by `.github/workflows/canada-legisinfo-update.yml` (Tuesday to Saturday, 10:20 UTC).

- **Gate:** scheduled runs do nothing until the repository variable `CA_BILLS_AUTO_UPDATE_ENABLED` is `true`. Manual runs default to `check` (nothing written).
- **What it writes:** new bills (create only if the id is still absent) and official records whose published data changed (merge, after a local backup, re-checked in a transaction). Only `bills/legisinfo-*` ids holding LEGISinfo records; never seeded or legacy documents, never `vote_counts` or `citizen_votes`, never a delete.
- **When the source fails, the last verified data stays:**
  - list feed unreadable or invalid: nothing written (FAILED);
  - a bill's detail record missing or inconsistent: that bill is skipped (PARTIAL);
  - the feed lists under 90% of the stored bills: nothing written (BLOCKED);
  - more than 60 new or 80 changed bills in one run: nothing written (BLOCKED). Such changes go through the reviewed plan and `engine/canada-legisinfo-write.cjs` with an approved hash.
- **Cost:** about 210 Firestore reads per run (one per stored bill) and about 210 paced requests to parl.ca.
- **New session:** the session is fixed (`--session`, default `45-1`). A new parliament or session needs a reviewed first import and a workflow change.

Recorded votes come from the House and Senate records pipelines. Their workflows are also disabled: `CA_HOUSE_RECORDS_AUTO_UPDATE_ENABLED` (`canada-house-records-update.yml`) and `CA_SENATE_RECORDS_AUTO_UPDATE_ENABLED` (`canada-senate-records-update.yml`).

### Activation order
1. Merge the Legislative Hub PR. Bills without `stages` show a link to LEGISinfo for their history.
2. Approve the reviewed plan that adds `stages` and `publications` to the stored bills (2026-12-06: 207 updates, 0 creates, 0 conflicts, no other field changed). Run `engine/canada-legisinfo-write.cjs --plan=<file> --apply --approved-plan-sha256=<hash>`.
3. Run the workflow once manually in `check` mode. Expected: 207 `skip_unchanged`.
4. Set `CA_BILLS_AUTO_UPDATE_ENABLED=true` (and, separately, the House and Senate records variables) only with approval.

## Not covered
No bill text or AI explainer, and no copy of Library of Parliament summaries.
