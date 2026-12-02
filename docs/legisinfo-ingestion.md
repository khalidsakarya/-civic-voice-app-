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
`country`/`jurisdiction` `CA`, `officialSource: 'legisinfo'`, `parliament`, `session`, `parliamentSession`, `billNumber`, `sourceId`, `legisinfoId`, `title` (short title, else long title), `shortTitle`, `longTitle`, `status` (official wording), `statusCategory` (closed deterministic mapping: `in_progress`, `royal_assent`, `ended`, `outside_order_of_precedence`, else `other` with a warning), `latestStage`, `billType`, `originatingChamber`, `sponsor {name, constituency, title}`, `introducedDate` (first reading), `latestStageDate` (latest stage date LEGISinfo supplies; **not** claimed to be the last sitting), `royalAssentDate`, `hasLegislativeSummary`, `url`, `sourceUrl`, `data_source`, `data_source_retrieved_at`, `last_updated`. No summaries, arguments, impact scores or predictions are stored.

### Validation (a failing bill is rejected and listed, never written; a plan with any rejection cannot be applied)
List feed: all rows belong to the requested parliament-session, unique bill numbers and ids, a minimum count. Per bill: the per-bill record has the same id, number, session and title as the list row (this is what proves the source link points at the right bill); id/number/session/chamber agree; the link is `https://www.parl.ca/legisinfo/en/bill/<session>/<number>`; dates are real, not in the future and in order; royal assent date only with "Royal assent received"; only the allowed fields exist.

### Guards in the writer
Project guard (`civic-voice-5ea94`) before the first read; plan file hash must equal the approved hash (an edited plan is refused); every target is read first and the **whole run aborts** if any target id holds a non-LEGISinfo document; create-only for new ids (`create()` fails if the id appeared meanwhile), merge for changed official ones; no delete, no other collection, no other id. Dry run is the default.

## Preservation
- The ten seeded `ca-bill-*` documents, the 20 legacy `openparliament` documents (with generated analysis) and the `canada_open_gov_datasets` record are **not touched**. They are hidden by the client filter (PR 1) and, if the proposal in `docs/firestore-rules-proposal/` is later approved, by rules.
- `citizen_votes` and `vote_counts` are neither read nor written by the writer. New official bills use new vote ids (`ca-bill:legisinfo451c2`) that cannot collide with the seeded ones (`ca-bill:cabill...`), proven for every possible bill number by a test. Votes cast on the seeded bills stay where they are; they were cast on content that did not match any official bill and are deliberately **not** attributed to the real bills.

## App query
The Canadian bills query selects official records server-side (`country == 'CA'` and `officialSource == 'legisinfo'`, limit 500), so legacy documents cannot crowd official bills out of a fixed limit (the previous `country == 'CA'`, `limit(30)` returned the ten seeded records first). 45-1 has 205 bills.

## Recommended order
1. Merge this PR (the app shows "temporarily unavailable" until step 3; nothing else changes).
2. Review the run package (a fresh run reproduces it: the plan hash depends only on official data).
3. Approve and run the writer (205 creations) once. The app then lists the official bills.
4. Separately decide on the rules proposal (see its README).

## Not in this PR
No scheduled refresh (a monthly workflow like the grants ones can follow once step 3 is approved), no bill text or AI explainer (Phase 3), no MP/cabinet work.
