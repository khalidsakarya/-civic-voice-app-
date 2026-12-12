# House of Commons Question Period and Members' statements

Runbook for the Canadian Question Period page and the "In the House" panel on MP profiles. It covers what they show,
where the data comes from, what is deliberately not stored, and how an operator checks, imports, refreshes and rolls
back the data. Register entry: **SRC-FED-018** (`compliance/registers/CV-REG-001 Data Source Register.md`), Licence
Status **Review Required**.

## What the app shows

Canada only. US, UK and Australian pages are unchanged.

| Where | Content |
|---|---|
| Federal hub → **Question Period** (`CaQuestionPeriod`) | One card per topic in Oral Questions and Statements by Members, newest sitting first. Each card shows the date, sitting number, Hansard time marker and topic heading. Below it is every intervention in the order of the Debates, with: <ul><li>the intervention type as the House labels it;</li><li>the Member;</li><li>the party and riding or role printed in the Debates that day;</li><li>"Spoken in French" where the English Debates mark a translation;</li><li>a **Hansard ↗** link to the official passage.</li></ul> Filters: section, topic, MP, party and sitting. |
| Official MP profile → **In the House** (`CaMpHouseActivity`) | That Member's Question Period interventions and topics, statements, and number of sittings, with one line per topic and a Hansard link. "See all in Question Period" opens the page filtered to the Member. |
| Hub card and app-wide search | The hub card shows the sitting and topic counts. Search lists each topic heading and opens the page filtered to it. Both use the copy already in the browser and make no extra read. |

The page shows the sittings covered, the last-verified date (Ottawa time) and says it is **not an official version**:
the Debates on ourcommons.ca are authoritative. It also carries the attribution below. The MP panel shows the sittings
covered and says the data comes from the official Debates, with links to the passages, and that speeches are not
reproduced.

## Official sources

All fetched from `www.ourcommons.ca` only. The script refuses any other host and any redirect off the site.

| Source | URL |
|---|---|
| Latest Debates (finds the current Parliament, session and latest sitting) | https://www.ourcommons.ca/documentviewer/en/house/latest/hansard |
| Debates of one sitting, XML (Open Data "Debates (Hansards)") | `https://www.ourcommons.ca/Content/House/{Parliament}{Session}/Debates/{NNN}/HAN{NNN}-E.XML`, e.g. https://www.ourcommons.ca/Content/House/451/Debates/182/HAN182-E.XML |
| Members of the Parliament, XML, including Members who have left | https://www.ourcommons.ca/members/en/search/xml?parliament=45&caucusId=all&province=all&gender=all |
| Links shown in the app (not fetched) | Sitting: `https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-{N}/hansard` · passage: the same URL with `#Int-{intervention id}` · Member: `https://www.ourcommons.ca/members/en/{PersonId}` |
| Terms | Important Notices: https://www.ourcommons.ca/en/important-notices · Open Data: https://www.ourcommons.ca/en/open-data |

The Debates are usually published by the next business day after a sitting. Sitting 182 (2026-12-09) was the last sitting
before the House adjourned until 2027-01-25.

## Factual metadata and links only

**Stored:**
- for each sitting: the number and date, and whether it had Question Period and statements;
- for each topic: the section, heading and Hansard time marker;
- for each intervention:
  - its official id and type as labelled (Question, Answer, Debate, Statement…);
  - the speaker's House PersonId;
  - the party abbreviation and riding or role as printed in the Debates;
  - `fr` when the English Debates mark it as a translation, or `mixed` when the floor language changes during it;
- for each Member who spoke: the official name, riding, province, caucus and, for Members who left, the end date, all from the Members list.

**Not stored or shown:** the text of the debates, quotations, summaries, video and the French text. The French version
and the original wording are on the linked passage.

**No invented question-and-answer pairs.** Over the 50 sittings checked (2026-12-11), the House typed 1,157 Question
Period interventions "Debate". Of 938 Question Period topics, 331 have more than one intervention labelled "Question",
and 197 have none. The app lists interventions
in source order and never says which answer belongs to which question, or whether a question was answered.

**Left out:**
- the Speaker, Deputy Speaker and Assistant Deputy Speakers;
- "Some hon. members" and "An hon. member";
- interventions the House types "Interjection".

Other parts of the sitting (Routine Proceedings, Government Orders and so on) are not covered.

## House of Commons licensing considerations

- **Speaker's Permission** (Important Notices): the proceedings may be reproduced if the reproduction is accurate and
  not presented as an official version. That permission does **not** cover a commercial purpose or financial gain.
  Any other use needs the written authorization of the Office of the Speaker.
- **Open Data page:** lists the Debates (Hansards) as open data, but names no licence and does not address commercial
  use. The same open question is recorded for the Members list in `docs/mp-roster-licence-request.md`.
- **The Open Government Licence – Canada does not apply** to House of Commons material.
- **Civic Voice's position while under review:** store only factual metadata and links, reproduce no text, and present
  nothing as official. Whether Civic Voice's use is non-commercial has **not** been assumed. Before the first import is
  approved, the Founder records that decision, or obtains the Office of the Speaker's authorization, in SRC-FED-018.

### Attribution

The Question Period page shows, with links to Open Data and Important Notices:

> Source: House of Commons of Canada, Debates (Hansard), Open Data. Civic Voice lists metadata (sittings, topic headings,
> speakers, intervention types and times) with links to the official passages; the text of the debates is not
> reproduced. Important notices.

It also shows the "not an official version" note quoted above. The MP panel ends with "From the official Debates
(Hansard); links open the passage on ourcommons.ca. Speeches are not reproduced." Wherever the data is reused outside
the app, use the register statement for SRC-FED-018 and link to the sitting or passage on ourcommons.ca.

## Data

- **Firestore target:** one document, **`member_recent_activity/ca-hoc-question-period`**, with these fields:
  - `kind: 'hoc_question_period'`;
  - `jurisdiction: 'CA-HOC'`;
  - `officialSource: 'ourcommons-hansard'`;
  - `data_refresh.managed_by: 'civic-voice-app engine/canada-hansard-update.cjs'`.
- **Security rules:** the collection is already public-read and client-write-denied, so no rule change is needed.
- **Other documents in the collection:** older records (provincial news, legacy leader activity) are not read for this
  feature and are never written.
- **App reads:** one read per browser per 24 hours, shared by the page and the MP panel.

**Rolling 50-sitting window.** The document holds the 50 most recent sittings of the current session (`SITTINGS = 50`).
- Each refresh starts from the latest sitting linked on the "latest Debates" page and keeps it and the 49 before it. When
  a new sitting is published, the oldest one leaves the window.
- Stored sittings are reused, except the 5 most recent (`RECHECK = 5`), which are downloaded again to pick up Hansard
  corrections. New sittings are always downloaded. A run with a stored document therefore makes about 7 requests while
  the House sits; the first build makes 52.
- Reuse is turned off, and every sitting is downloaded again, when `PARSER_VERSION`, the Parliament or the session
  changes.

**Document-size safeguard.** The document must stay under **900,000 bytes** (`MAX_BYTES`), which leaves headroom below
Firestore's 1 MiB limit.
- At the 2026-12-11 check, the 50 sittings took 511,546 bytes, about 10 KB per sitting. Repeated roles and ridings are
  stored once in tables and referred to by index.
- A run that would exceed the limit FAILS, and nothing is written.
- The fix is a reviewed code change, such as a smaller window or splitting the document. Never override the check.

## Operator runbook

Local runs read credentials only from `civic-voice-engine/.env` through `engine/firebase-admin-init.cjs`. Every run
checks that the Firebase project is `civic-voice-5ea94` before reading or writing. Reports are written to `--report-dir`:
`hansard-report.json`, `hansard-summary.md` and `hansard-proposed.json`.

### 1. Read-only check and validation

```powershell
node engine/canada-hansard-update.cjs --report-dir=.claude/hansard-check
```

This makes one Firestore read and writes nothing. It downloads the sources, builds the document, validates it and
compares it with the stored document. The result is `DRY_RUN` (action `create`, `update` or `unchanged`), `BLOCKED` or
`FAILED`. The summary gives:
- the **plan SHA-256**;
- the document size;
- the sittings covered and those without Question Period;
- topic, statement, intervention and Member counts;
- the number of sittings downloaded and reused.

Checks, any of which stops the run with nothing written:
- **Latest Debates page:** the XML link must agree with a link to the same sitting, and no later sitting may be linked.
- **Each sitting's XML:** it must be a Debates file, with the sitting number, Parliament and session expected, and a valid
  date. Every Question Period or statements topic must have a plain-text heading of at most 200 characters.
- **Members list:** it must be a House Members XML with at least 300 entries, unique PersonIds, and a name and riding for
  every entry.
- **Speaker matching:** every speaker must match exactly one Member (see *Speaker-matching failures*).
- **Validation of the whole document:**
  - at least 10 sittings, numbered consecutively, with dates in order;
  - at most 8 sittings without Question Period;
  - at least 5 Question Period topics in each sitting that had one;
  - unique numeric intervention ids;
  - known Members and party codes (CPC, Lib., BQ, NDP, GP, Ind.);
  - language flags limited to `en`, `fr` or `mixed`;
  - no markup in headings, roles or ridings;
  - size within the limit.

  A sitting with fewer than 3 statements is reported as a warning only.

Before asking for approval, also confirm in the proposed document that a sample of passage links open the right
intervention on ourcommons.ca, and that no stored string is debate text.

### 2. Initial import (requires an approved SHA-256)

The first write is refused unless `--approved-sha256` equals the plan hash from a reviewed check. The workflow never
passes this argument, so the first import is always run by hand after approval:

```powershell
node engine/canada-hansard-update.cjs --write --approved-sha256=<approved plan SHA-256> --report-dir=.claude/hansard-import
```

- **The hash only covers the content.** It leaves out the retrieval time and provenance, but changes whenever any of
  these change:
  - a new sitting is published (the window moves);
  - Hansard corrects one of the 50 sittings;
  - the Members list changes for a speaker (name, riding, caucus or end date).

  If the hash in the write run does not equal the approved one, the run is BLOCKED. Run a fresh check and ask for
  approval of the new hash; never substitute a hash.
- **The write is a transaction.** It re-reads the target and stops if the document appeared after the comparison. It
  creates only this one document.
- **After the import,** read the document back once. Confirm that its plan hash equals the approved one and that
  `data_refresh.managed_by` is set, and check the page.

### 3. Backup and rollback

- **Backups.** Before every overwrite of an existing document, the updater saves a verified backup.
  - It is written locally to `CIVIC_VOICE_BACKUP_DIR`, or to `~/civic-voice-backups/firestore` by default. The script
    refuses to write a backup inside a git repository.
  - In the workflow, the backup goes into the `backup/` folder of the `hansard-run-<run id>-<attempt>` artifact, kept 90
    days.
  - The file is named `member_recent_activity__ca-hoc-question-period__<timestamp>.json`. It holds the document with
    type-tagged values, is read back before the write proceeds, and is checked for credential material.
- **The first import has no backup,** because there is no earlier document.
- **There is no restore script for this document.** A rollback is a separately approved write:
  1. Make sure scheduled updates are off (see 4). Otherwise the next run will write the source content again.
  2. Choose the backup and check it: the project, the path, and that its content hash is the one to return to.
  3. Write the backup's `data` back to the same document. Its `data_refresh` comes with it, so the updater still treats
     the document as its own.
  4. Read it back. Browsers pick up the change when their 24-hour copy expires.
- **Do not delete the document as a rollback.** Browsers that already hold a copy keep showing it, because the app falls
  back to its last valid cached copy when the document is missing. The hub card and search use the same copy. Deleting
  records needs explicit approval in any case. To correct the data, write a corrected document instead: a fresh,
  approved check and write, or a restored backup.

### 4. Automatic refresh controls

- **Workflow:** `.github/workflows/canada-hansard-update.yml` runs on weekdays at 13:20 UTC, on `main` only, in the
  `unemployment-updates` environment. Credentials come from the `FIREBASE_SERVICE_ACCOUNT_JSON` secret, are written to a
  private temp file and removed at the end.
- **Disabled by default:** scheduled runs do nothing unless the repository variable **`CA_HANSARD_AUTO_UPDATE_ENABLED`**
  is exactly `true`. It is not set, and it should be set only after the first import has been approved, applied and
  verified, and with separate approval.
- **Manual runs** (Actions → *Update House of Commons Question Period*) default to **check**. **Write** replaces the
  document only if the content changed, and can never perform the first import.
- **Once enabled,** a scheduled run writes whenever the content changed: a new sitting or a correction. Each run is still
  subject to every check, the BLOCKED rules and the backup.
- **To stop:** remove the variable or set it to anything other than `true`, or disable the workflow in GitHub Actions.
  The stored document stays as last verified.
- **While the House is adjourned,** runs report `UNCHANGED`.

### 5. When a run fails or is blocked

**Speaker-matching failures** (`FAILED`, nothing written):
- *speaker "…" (intervention …) does not match exactly one Member*. Open the passage on ourcommons.ca and identify the
  Member. Then find the cause:
  - **A new Member** (for example, after a by-election) is not yet in the Members list. Wait for the House to update the
    list.
  - **The Debates use a different name form** and the label gives a role, not a riding. The matching uses the official
    name, then the riding with the last name, then the Debates' own speaker id once that id has been matched elsewhere.
  - **Two Members share a name** and the label has no riding.

  Fix the matching rule in `engine/lib/canada-hansard.cjs` with a test in `engine/test-hansard-update.cjs`, or wait for
  the source. **Never map a speaker by hand in the data.**
- *speaker id … matches two Members*. The Debates' internal speaker id points to two different Members. Stop and compare
  the passages; do not override.
- *Members list: …* (not Members XML, too few entries, an incomplete entry, a duplicate PersonId). The Members list
  changed or was cut short. Retry later, and check the page.

**Source-format failures** (`FAILED`, nothing written):
- *latest Debates page: … not found / inconsistent links*. The page layout changed, or it links a later sitting than the
  XML export. Check the page.
- *not a Debates (Hansard) XML*, *the Debates say No. …*, *not 45-1*, *no valid date*, *topic has no heading*,
  *unexpected topic heading*. The XML structure or numbering changed. Update the parser and its fixtures (real excerpts,
  with the debate text removed), then bump `PARSER_VERSION`. That forces every sitting to be downloaded again.
- *HTTP 404 … not retried*. A sitting in the window is missing. *HTTP 5xx/429 … attempt 3 of 3*. The site is
  unavailable. Retry later.
- *validation failed: …*. Read the listed errors. For example, *N sittings without Question Period* or *only N Question
  Period topics* suggests a structure change, not a quiet week.
- *document is N bytes (limit 900000)*. See the size safeguard.

**BLOCKED** (nothing written):
- *… exists but is not managed by this script*. Someone else wrote the target. Investigate; never overwrite it.
- *sitting N would be removed* or *would drop from A to B interventions*. A sitting still inside the window lost more
  than 10% of its interventions, or disappeared. Compare with the Debates before anything else.
- *the first import needs --approved-sha256…* or *does not equal the plan hash*. See step 2.
- *… appeared / changed after it was compared*. A concurrent write happened. Re-run the check.

## Known limits

- **The window covers the current session only.** When a new session or Parliament starts, earlier sittings are not
  carried over. Runs FAIL validation until the new session has 10 sittings, and the last verified document stays shown
  until then.
- **Only Question Period and Statements by Members are covered.** Committee evidence and numerical-claims checks are later
  phases.
- **English Debates are used.** French-spoken interventions are flagged, and the French version is linked from the
  passage.
- **Party is shown as printed.** It is not compared with any party-history record. In the 50 sittings checked, every
  label agreed with the Member's caucus in the Members list.
