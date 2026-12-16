# Supreme Court of Canada (Canadian court page)

Runbook for the Canadian Supreme Court page: what it shows, where the data comes from, how it is refreshed, and what is
deliberately not copied. Register entry: **SRC-FED-017** (`compliance/registers/CV-REG-001 Data Source Register.md`).

## What the page shows

`CaSupremeCourt` (Federal hub → Supreme Court), Canada only. US, UK and Australian court pages are unchanged.

| Tab | Content | Source |
|---|---|---|
| Judgments | Judgments since 2024: case name, neutral citation, date, docket numbers, the court appealed from, panel, the outcome line recorded by the Registry, links to the full judgment, the Case in Brief and the case information page. Year buttons and a search by name, citation or docket. | Case in Brief pages (facts only) and each case's docket |
| Upcoming hearings | Hearings that have not ended (Ottawa date): dates, the time as published, webcast status, case name and descriptor, docket link | `https://www.scc-csc.ca/data/scheduled-hearings.json` (the file behind the Court's "Scheduled hearings" page) |
| Justices | Current judges: name, role, appointment date (and Chief Justice date), official biography link. Judges who left since 2023 are named with their departure date. | List of current and former judges |

Every view shows the date the data was last verified against the Court's site, says it is not an official version, and
links to the Court's own pages. The hub card shows "N justices · N judgments since 2024" from the verified document
(from this browser's cache; no extra read). Global search lists the verified judgments; the three typed-in Canadian
"court cases" are no longer shown.

## Copyright safeguard

The Court's terms (https://www.scc-csc.ca/resources-ressources/terms-avis/):

- Decisions and reasons may be reproduced under the Reproduction of Federal Law Order (accuracy, not an official version).
- Cases in Brief, headnotes, Bulletins and news releases are **not** covered by that order: personal use and uses the
  Copyright Act allows only.
- Other material on the site: non-commercial reproduction with attribution; **commercial redistribution needs the
  Court's written permission** (Deputy Registrar, reception@scc-csc.ca).

What Civic Voice stores: names, dates, citations, docket numbers, the court appealed from, panels, the short outcome
line recorded by the Registry ("Allowed", "Dismissed, without costs") and links. Not stored or shown: Case in Brief text,
the "Breakdown of the decision" text, judgment text, biographies, portraits, webcasts. decisions.scc-csc.ca is only
linked (it refuses automated requests). **Licence decision (2026-12-16):** the Founder approved proceeding under the
Court's non-commercial reproduction terms, with conditions recorded in SRC-FED-017. Any commercial redistribution or
monetization needs a licence reassessment first and, where applicable, the Court's written permission.

## Data

One document, `supreme_court_cases/ca-scc-overview` (`jurisdiction: 'CA-SCC'`, `officialSource: 'scc-csc'`,
`data_refresh.managed_by: 'civic-voice-app engine/canada-supreme-court-update.cjs'`). The collection is already publicly
readable and client-write-protected; no security-rule change. The legacy records in the same collections
(`supreme_court_justices`, `supreme_court_cases` with `jurisdiction: 'CA'`, 61 documents) are kept unchanged and are
no longer read for Canada (`CA_QUARANTINE.supremeCourtLegacy`). Reads: one document per browser per 24 hours.

## How a refresh works

`engine/canada-supreme-court-update.cjs` (library `engine/lib/canada-supreme-court.cjs`):

1. One read of the stored document (to reuse judgments already verified).
2. Downloads from www.scc-csc.ca only: the judges list, `scheduled-hearings.json`, `/en/sitemap.xml`, and for each new
   or changed Case in Brief page (sitemap date changed) that page and the first docket's case information page. With a
   stored document a typical run is 3 requests; the first build is about 263 (pauses between requests).
3. Checks, any of which stops the run with nothing written:
   - expected page structure (tables, captions, Case in Brief fields, docket header and list of proceedings);
   - neutral citation from the year of the Case in Brief page; docket numbers on the page match its address;
   - panel abbreviations must be known (`PANEL_ABBREVIATIONS`; "CJ" is the Chief Justice on the judgment date) and
     every judge must be in the official judges list;
   - every judge linked in the Case in Brief "Breakdown of the decision" must be on the docket panel (cross-check only;
     the text is not read);
   - 7 to 9 current judges, exactly one Chief Justice; at least 20 judgments for each full year; dates, links and order.
4. Outcome: the last line of the docket entry "Judgment on the appeal rendered" / "Judgment on re-hearing rendered", or
   "Written reasons rendered after oral judgment" when the Case in Brief is dated on the day reasons followed an oral
   judgment. Only lines starting "Allowed", "Allowed in part" or "Dismissed" are kept; anything else (e.g. "Judgment
   accordingly", "Granted") shows "Outcome: see the judgment".
5. BLOCKED (nothing written): the stored document is not managed by this script, or a judgment already listed would
   disappear.
6. Write: only when the content hash changed; backup first; one transaction that re-checks the stored document. The
   first import needs `--approved-sha256` equal to the reviewed plan hash. Never deletes.

```powershell
node engine/canada-supreme-court-update.cjs --report-dir=.claude/supreme-court-check
```

Reports: `supreme-court-report.json`, `supreme-court-summary.md`, `supreme-court-proposed.json`.

## Workflow

`.github/workflows/canada-supreme-court-update.yml`: weekdays 16:30 UTC, main only. **Disabled** until the repository
variable `CA_SUPREME_COURT_AUTO_UPDATE_ENABLED` is `true`. Manual runs default to check. The first import is never run
by the workflow.

## When a run fails

- *panel abbreviation "X" … is not known*: open the docket, confirm which judge it is, add it to `PANEL_ABBREVIATIONS`.
- *judges named in the Case in Brief … are not on the docket panel*: compare the two pages; do not override.
- *… not found* / *missing …*: the Court changed its page layout; update the parser and its fixtures in
  `engine/test-supreme-court-update.cjs`, then bump `PARSER_VERSION` (forces every judgment to be downloaded again).
- *would be removed*: a Case in Brief page disappeared from the sitemap; check the Court's site before anything else.

## Known limits

- Judgments are those with a Case in Brief page (all 2024 to 2026 citations had one at the 2026-12-10 check). Any
  citation without one is listed on the page as not covered.
- Leave applications (Bulletin of Proceedings), references' answers and costs orders are not summarised.
- English only; French pages are linked from the Court's site.
