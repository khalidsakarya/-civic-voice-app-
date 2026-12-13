# House of Commons e-petitions (official parliamentary petitions)

Runbook for the Canadian **Petitions** page. It covers what the page shows, where the data comes from, what is
deliberately not stored, how official petitions differ from future Civic Voice community petitions, and how an operator
checks, imports, refreshes and rolls back the data. Register entry: **SRC-FED-019**
(`compliance/registers/CV-REG-001 Data Source Register.md`). Licence Status **Review Required**, Verification Status
**Needs Review**.

Code: `engine/lib/canada-petitions.cjs`, `engine/canada-petitions-update.cjs`, `src/utils/canadianPetitions.js` and
`src/components/CaPetitions.jsx`, merged in #72. Until the first approved import, the page says petitions are not
available and links to ourcommons.ca.

## What the app shows

Canada only. US, UK and Australian pages are unchanged.

| Where | Content |
|---|---|
| Federal hub → **Petitions** (`CaPetitions`) | One card per e-petition open for signature, each with: <ul><li>a "House of Commons e-petition" label and the number;</li><li>the time left;</li><li>the House's subject category and keywords;</li><li>the validated signature total, with progress towards the 500 needed for certification;</li><li>the opening and closing times;</li><li>the sponsoring MP, with riding and caucus;</li><li>a **Read and sign on ourcommons.ca ↗** button;</li><li>signatures by province or territory, on request.</li></ul> Search covers number, subject, keyword and MP. Filters: subject, sponsoring MP, the sponsor's caucus, closing within 7 or 30 days, 500 or more signatures. Sorts: closing soonest, most signatures, newest. |
| Sponsoring MP | Opens the Civic Voice MP profile when the MP is in the official roster, with a "← Back to Petitions" link. Otherwise it opens the official member page on ourcommons.ca. |
| Hub card and app-wide search | The hub card shows the number of e-petitions open for signature. Search lists each petition under "Petitions" and opens the page filtered to it. Both use the copy already in the browser and make no extra read. |

The page also states that:
- these are official petitions to the House of Commons, which Civic Voice does not host, collect signatures for or
  endorse;
- petitions are read and signed only on ourcommons.ca, and the House's own disclaimer applies;
- 500 valid signatures are needed for certification, and the government has 45 days to respond to a presented petition;
- the data shows the last-verified date (Ottawa time), signature counts change continuously, and the data is **not an
  official version**.

A petition whose closing time passes between refreshes is shown as "Closed for signature", with a link to its official
page.

## Official petitions and Civic Voice community petitions

Official parliamentary petitions (this source) and any future Civic Voice community petitions are different things and
must never be mixed.

| | Official e-petitions (SRC-FED-019, now) | Civic Voice community petitions (later phase, not built) |
|---|---|---|
| What it is | A petition to the House of Commons, authorized by an MP, examined by the Clerk of Petitions, and presented in the House if certified | A petition created by a Civic Voice user, with no standing in Parliament |
| Where people sign | Only on ourcommons.ca. Civic Voice has no sign button and collects no signatures | Inside Civic Voice (to be designed) |
| Signatures | The House's validated count, as published | Civic Voice's own count. **Never counted by the House**, never added to official totals, never shown as official |
| Data | One read-only document written only by the updater (`member_recent_activity/ca-hoc-petitions`); clients cannot write | A separate collection with its own security rules (not designed yet) |
| Prerequisites | None beyond this runbook | Sign-in, App Check, one-signature-per-account rules, moderation and reporting, privacy and retention rules, Privacy Policy and Terms updates, and a separate register and privacy review |

The app keeps them visually and structurally separate:
- official cards carry the "House of Commons e-petition" label (not "Official", so that Civic Voice's copy is not
  presented as official) and link only to ourcommons.ca;
- community petitions, if built, get their own section, label, collection and search category;
- community petitions must state that they are not petitions to Parliament.

SRC-FED-019 covers official petitions only.

## Official sources

Everything is fetched from `www.ourcommons.ca/petitions/` only. The script refuses any other path or host and any
redirect off the site.

| Source | URL | How it is used |
|---|---|---|
| Public list "Petitions open for signature" | Page: https://www.ourcommons.ca/petitions/en/Petition/Search?category=Open · data: `POST https://www.ourcommons.ca/petitions/en/Petition/SearchAsync?category=Open&RPP=20&order=Recent&Page={n}` | Read page by page, twice per run, exactly as the public page loads it for an unfiltered list. The form value is `reCaptchaAction=SEARCH`, and **no CAPTCHA token is requested or sent** |
| Each petition's public page | `https://www.ourcommons.ca/petitions/en/Petition/Details?Petition=e-NNNN` | Read once per open petition per run |
| Links shown in the app (not fetched) | Petition: the page above · Member: `https://www.ourcommons.ca/members/en/{PersonId}` · About petitions: https://www.ourcommons.ca/petitions/en/Home/About | |
| Terms | Important Notices: https://www.ourcommons.ca/en/important-notices · Open Data: https://www.ourcommons.ca/en/open-data | |

**The documented Open Data feed is not used.** The House's Open Data page lists a "Petitions" dataset (XML, all paper
and electronic petitions of the current Parliament). Its download, and the site's CSV and XML exports, now need a Google
reCAPTCHA Enterprise token, as do filtered searches (text, type, status, keyword, sponsor or sort order). Civic Voice
never bypasses or automates a CAPTCHA, so those routes are closed to an automated refresh.

**Re-checked on 2026-12-13.** The Open Data catalogue still lists the Petitions feed
(`https://petitions.ourcommons.ca/en/Petition/Search?Category=All&output=xml`). One plain request, without a CAPTCHA
token, returned the HTML search page asking for a reCAPTCHA token, not XML. Even if it were open, it would not replace
the current method on its own:
- **Missing fields:** the feed's documented fields include the status, number, title, sponsor and the sponsor's
  constituency, caucus and province, signature counts by province, and opening and closing times. They do not include
  the House's subject category and keywords, or the sponsor's PersonId, which the page uses.
- **Extra personal information:** it includes the petitioner's first and last name, which Civic Voice would have to
  discard.
- **Wider scope:** it covers every paper and electronic petition of the current Parliament, not only those open for
  signature.

The catalogue describes open data in general as data that can be freely shared and used. It names no licence for the
Petitions feed and does not change the Speaker's Permission. If the House later offers documented, token-free access
to the feed, reassess it: one request instead of about 126, with category and keywords still needing another source.

**The listing Civic Voice uses is not a documented data interface.**
- `SearchAsync` is the request the public search page makes in the background. The page itself does not ask for a
  CAPTCHA for the unfiltered list.
- The House has not published or promised this request as a data interface, and it can change or be withdrawn without
  notice.
- `robots.txt` does not disallow `/petitions/`.
- The updater identifies itself (user agent `civic-voice-canada data refresh`) and paces its requests.

**Automatic refreshes stay off until access is reliable and officially supported.** That means either a reliable,
officially supported access method from the House, or a written answer from the House that the current method is
acceptable. A request is drafted in `docs/petitions-data-access-request.md` and has not been sent; the owner reviews and
sends it. Until then, refreshes are run by hand, under the checks below.

**Reliability observed on 2026-12-11** (Ottawa time): three complete, independent reads within about 20 minutes.
- Each returned all 114 open e-petitions. That matches the site's "114 results found" and its "Open for signature: 114"
  status count.
- There were no duplicates or gaps.
- Every petition page agreed with the list on closing time and sponsor. Signature totals were equal, or within 2 because
  people were signing between the requests.
- No request failed.

These tests cover one evening only.

**Petition lifecycle** (from the House's guide):
1. At least five supporters back the petition.
2. An MP has 30 days to authorize publication.
3. The Clerk of Petitions examines it.
4. It is open for 30, 60, 90 or 120 days, as the petitioner chooses.
5. With at least 500 valid signatures it is certified; otherwise it is not certified.
6. An MP presents it in the House.
7. The government responds within 45 calendar days.

Paper petitions appear only once presented, so they are not in the open list. Phase 1 covers e-petitions open for
signature only.

## Factual metadata and links only

**Stored, for each open e-petition:**
- the number (`e-NNNN`);
- the subject category and keywords the House assigns;
- the opening and closing times, as Ottawa wall-clock time exactly as published (`YYYY-MM-DD HH:MM`; the site labels
  every time "(EDT)", even in winter, so no UTC offset is derived);
- the validated signature total;
- signatures by province or territory as published (two-letter codes);
- the sponsoring MP's House PersonId.

**Stored, for each sponsoring MP:** the name, riding, caucus and province, as shown on the petition page.

**Not stored or shown:**
- the petition text;
- the petitioner's name, city or province (the House publishes them permanently, but Civic Voice does not copy them);
- supporters;
- government responses;
- paper petitions;
- petitions no longer open.

The parser never reads the petitioner line or the petition text. Validation rejects any petition field other than the
eight listed (`number`, `category`, `keywords`, `opened`, `closes`, `signatures`, `by_province`, `sponsor`). Test
fixtures are real pages with the petitioner's name and place, and the petition text, removed.

**Province breakdown.** For many petitions the published breakdown adds up to less than the total: 96 of 114 on
2026-12-11, by 1 to 372 signatures. Civic Voice keeps it exactly as published, does not explain or fill the difference,
and the page notes that it can add up to less than the total. A breakdown larger than the total is an error.

## Licensing and outstanding questions

- **Speaker's Permission** (Important Notices): covers the proceedings of the House. It allows accurate reproduction not
  presented as official, but **not** for a commercial purpose or financial gain. Any other use needs the written
  authorization of the Office of the Speaker.
- **Open Data page:** lists the Petitions dataset but names no licence and does not address commercial use.
  **The Open Government Licence – Canada does not apply.**
- **Other rights-holders:** petition text is written by the petitioners, and government responses are tabled documents.
  Neither is reproduced.
- **Civic Voice's position while under review:** store and show only factual metadata, with links to the official pages.
  Reproduce no text, present nothing as official, and do not assume that Civic Voice's use is non-commercial.
- **Open questions,** in the draft request (`docs/petitions-data-access-request.md`):
  1. A documented, automation-friendly way to get the Petitions dataset, or permission to read the public list and
     petition pages once a day at a slow rate.
  2. Whether the display described here is permitted, and any required attribution wording.
  3. Whether future commercial use (advertising or paid features) would need the Speaker's written authorization.

  The same commercial-use question is open for SRC-FED-017, SRC-FED-018 and the Members list
  (`docs/mp-roster-licence-request.md`).
- **Before the first import is approved,** the Founder records in SRC-FED-019 either a decision that the use is
  non-commercial or the House's answer.
- **Founder position, recorded 2026-12-13** (in SRC-FED-019):
  - Civic Voice is currently intended for non-commercial public-information use.
  - This holds only while no advertising, paid features, sponsorship or other commercial use is active. On 2026-12-13
    none was found in the app code or on the live site.
  - This is Civic Voice's own reading of the Speaker's Permission. It is **not** a licence, authorization or
    confirmation from the House of Commons, and the House has not been asked yet.
  - **Before any monetization or commercial reuse** (advertising, paid features, sponsorship, or reuse or resale of the
    data), reassess this source and, where needed, obtain written authorization from the Office of the Speaker first.
    Until then, switch off or remove the petitions data.
  - Data-access and reliability questions stay open, so automatic refreshes stay off.

### Attribution

The Petitions page shows, with links to ourcommons.ca/petitions and Important Notices:

> Source: House of Commons of Canada, e-petitions (ourcommons.ca/petitions). Civic Voice lists factual information
> (number, subject, keywords, dates, signature counts and the sponsoring MP) with a link to each official petition; the
> text of petitions, the petitioners' names and government responses are not reproduced. Important notices

It also shows the official-petition note and the "not an official version" note described above. Wherever the data is
reused outside the app, use the register statement for SRC-FED-019 and link to the petition on ourcommons.ca.

## Data

- **Firestore target:** one document, **`member_recent_activity/ca-hoc-petitions`**, with these fields:
  - `kind: 'hoc_petitions'`;
  - `jurisdiction: 'CA-HOC'`;
  - `officialSource: 'ourcommons-petitions'`;
  - `parser_version: 1`;
  - `data_refresh.managed_by: 'civic-voice-app engine/canada-petitions-update.cjs'`, set only when written.
- **Other fields:** `petitions`, `people` (sponsors by PersonId), `coverage`, `sources`, `licence` and
  `data_source_retrieved_at`.
- **Security rules:** the collection is already public-read and client-write-denied, so no rule change is needed. Older
  records in the collection are not read for this feature and never written.
- **Size:** about 47 KB for 114 petitions (47,157 bytes at the 2026-12-11 check). The limit is 900,000 bytes
  (`MAX_BYTES`), and validation also requires 10 to 600 open petitions.
- **App reads:** one read per browser per **12 hours**, only when the Petitions page is opened.

## Operator runbook

Local runs read credentials only from `civic-voice-engine/.env` through `engine/firebase-admin-init.cjs`. Every run
checks that the Firebase project is `civic-voice-5ea94` before reading or writing. Reports are written to `--report-dir`:
- `petitions-report.json`;
- `petitions-summary.md`;
- `petitions-proposed.json` (check and refresh runs only).

### 1. Read-only check and validation

```powershell
node engine/canada-petitions-update.cjs --report-dir=.claude/petitions-check
```

This makes one Firestore read and writes nothing. About 126 requests, one every 1.5 seconds, take about 3 to 4 minutes:
6 list pages, 114 petition pages, then the 6 list pages again. The result is `DRY_RUN` (action `create`, `update` or
`unchanged`), `BLOCKED` or `FAILED`. The summary gives:
- the **plan SHA-256**;
- the document size and retrieval time;
- the open petitions, total signatures, sponsoring MPs and subject categories;
- the list pages and requests;
- the petitions new since, or gone from, the stored document.

**Completeness checks.** Any of these stops the run with nothing written:
- **Each list page** is the expected JSON with a results table and a "N results found" header. Every row has six cells,
  an `e-NNNN` number, "Open for signature until …" with a readable time, a sponsor and a signature count.
- **The list as a whole:**
  - the total equals the E-petition count on the same page;
  - every page reports the same total;
  - each page has exactly 20 rows (the last page has the remainder);
  - every number appears once;
  - the row count equals the total.
- **Each petition page:**
  - its heading matches the number;
  - it is an E-petition with no later stage (presented or response) in its history;
  - its opening time is readable;
  - its closing time equals the list's;
  - category and keywords are present;
  - the sponsor is complete (PersonId, name, riding, caucus, province) and has the list's name;
  - the signature total is within the larger of 10 or 2% of the list's, since people keep signing between the requests;
  - province figures use known provinces and territories and do not exceed the total;
  - each sponsor appears the same way on every petition.
- **End of the run:** the whole list is read again and must report the same total and **exactly the same set of
  petition numbers**. A petition leaving while another enters is caught even when the total is unchanged.
- **Validation of the whole document:**
  - identity fields;
  - 10 to 600 petitions;
  - unique numbers;
  - plain-text category and keywords;
  - opening before closing;
  - non-negative integer signatures;
  - known sponsors;
  - no unexpected field;
  - size within the limit.

Before asking for approval, open a sample of petitions from `petitions-proposed.json` on ourcommons.ca, and compare the
number, closing time, sponsor and a signature total. Also confirm that no stored string is petition text or a
petitioner's name.

### 2. Snapshot approval and first import (requires the approved SHA-256)

Signature counts change every minute, so a new download would never match a reviewed hash. The first import therefore
writes **exactly the snapshot that was reviewed**, and downloads nothing:

1. Run the check (step 1) and keep its `petitions-proposed.json` unchanged.
2. The reviewer approves the **plan SHA-256** from that run's summary.
3. Within **72 hours** of the snapshot's `data_source_retrieved_at`, run:

```powershell
node engine/canada-petitions-update.cjs --write --plan=.claude/petitions-check/petitions-proposed.json --approved-sha256=<approved plan SHA-256> --report-dir=.claude/petitions-import
```

What this run checks:
- **Both arguments are required together** (`--plan` and `--approved-sha256`), and only with `--write`.
- **The snapshot file** must be a proposed document, with no `data_refresh`. It must have been retrieved at most 72 hours
  ago and not in the future, or the run FAILS.
- **Before writing,** it confirms the Firebase project and reads the fixed target. It then validates the snapshot again,
  including the document id, kind, jurisdiction and source, and recomputes its plan hash.
- **The run is BLOCKED** if:
  - the recomputed hash differs from the approved one;
  - the target already exists (`--plan` is only for the first import);
  - a write without `--plan` finds no stored document.
- **Never substitute a hash or edit the snapshot.** If the snapshot is older than 72 hours, run a fresh check and ask for
  approval of its new hash.
- **The write is a transaction.** It creates the one document only if it still does not exist, and adds `data_refresh`
  (managed by the updater, mode, time, content hash).
- **After the import,** read the document back once. Confirm that its plan hash equals the approved one and that
  `data_refresh.managed_by` is set, then check the page.

The workflow never passes `--plan` or `--approved-sha256`, so it cannot perform the first import.

### 3. Later refreshes (by hand)

Once the document exists, a write run downloads fresh data and writes only if the content changed:

```powershell
node engine/canada-petitions-update.cjs --write --report-dir=.claude/petitions-refresh
```

It is subject to every check in step 1 and to these **BLOCKED** rules, which compare against the stored document:
- open petitions drop below half of a stored count of 20 or more (for example, at dissolution, or after a site change);
- more than 3 petitions leave the list before their closing time (1 to 3 are reported as warnings);
- a petition with at least 100 signatures would lose more than 10% of them;
- the stored document is not managed by this script.

Petitions whose closing time has passed leave the document quietly. Run the read-only check first when in doubt.

### 4. Backup and rollback

- **Backups.** Before every overwrite of an existing document, the updater saves a verified backup.
  - It is written locally to `CIVIC_VOICE_BACKUP_DIR`, or to `~/civic-voice-backups/firestore` by default. The script
    refuses to write a backup inside a git repository.
  - In the workflow, the backup goes into the `backup/` folder of the `petitions-run-<run id>-<attempt>` artifact, kept
    90 days.
  - The file is named `member_recent_activity__ca-hoc-petitions__<timestamp>.json`. It holds the document with
    type-tagged values, is read back before the write proceeds, and is checked for credential material.
- **The first import has no backup,** because there is no earlier document.
- **There is no restore script.** A rollback is a separately approved write:
  1. Make sure scheduled updates are off (see 5).
  2. Choose the backup and check it: the project, the path, and its content hash.
  3. Write the backup's `data` back to the same document. Its `data_refresh` comes with it, so the updater still treats
     the document as its own.
  4. Read it back.

  Petition data dates quickly, so a fresh approved check and refresh is usually the better correction.
- **Do not delete the document as a rollback.** Browsers that already hold a copy keep showing it, because the app falls
  back to its last valid cached copy when the document is missing; the hub card and search use the same copy. Deleting
  records needs explicit approval in any case. To correct the data, write a corrected document instead.

### 5. Automatic refresh controls

- **Workflow:** `.github/workflows/canada-petitions-update.yml` runs daily at 09:40 UTC (4:40 a.m. Eastern in winter,
  when no petition is being published). It runs on `main` only, in the `unemployment-updates` environment, with a
  20-minute timeout. Credentials come from the `FIREBASE_SERVICE_ACCOUNT_JSON` secret, are written to a private temp file
  and removed at the end.
- **Disabled by default:** scheduled runs do nothing unless the repository variable **`CA_PETITIONS_AUTO_UPDATE_ENABLED`**
  is exactly `true`. It is not set. Set it only after all of these, with separate approval:
  1. the first import has been approved, applied and verified;
  2. the licensing question is settled (see *Licensing and outstanding questions*);
  3. there is a reliable, officially supported access method, or the House's written acceptance of the current method.
- **Manual runs** (Actions → *Update House of Commons petitions*) default to **check**. **Write** refreshes an existing
  document only if the content changed, and can never perform the first import.
- **Once enabled,** a scheduled run usually writes every day, because signature counts change daily. Each run is still
  subject to every check, the BLOCKED rules and the backup.
- **To stop:** remove the variable or set it to anything other than `true`, or disable the workflow in GitHub Actions.
  The stored document stays as last verified.

### 6. When a run fails or is blocked

**Listing failures** (`FAILED`, nothing written). The public list changed, is incomplete, or is unavailable:
- *petition list: not the expected JSON*, *the results table was not found*, *the "results found" header was not found*,
  *a row has N cells*, *unexpected row*. The list's format changed, or the site now asks for a CAPTCHA. **Stop.** Do not
  work around a CAPTCHA or a block. Check the public page in a browser, and use the official access route requested from
  the House.
- *N results but M e-petitions*, *page N: R rows instead of W*, *R rows, D distinct numbers, T results*. The list is
  incomplete or inconsistent. Retry later. If it persists, treat it as a format change.
- *petition list changed while it was read* or *changed during the run (… ); run again*. Petitions were published or
  closed during the run, including one leaving while another entered. Run again, preferably early in the morning.

**Petition-page failures** (`FAILED`, nothing written):
- *e-NNNN: petition heading not found*, *unexpected heading*, *history not found*, *sponsoring Member not found*,
  *unknown province or territory*. The page structure changed. Update the parser and its fixtures (real pages, with the
  petitioner's name and place and the petition text removed), then bump `PARSER_VERSION`.
- *closing time differs*, *sponsor differs*, *signatures differ*, *listed as open but its page shows a later stage*. The
  list and the page disagree. This is often a petition changing stage during the run, so retry later. Never edit the data
  by hand.
- *HTTP 404/403 … not retried* or *HTTP 5xx/429 … attempt 3 of 3*. A page is missing, or the site is unavailable or
  limiting requests. Retry later, and do not raise the request rate.

**Validation and size** (`FAILED`): *validation failed: …* lists the errors. *N open petitions (expected 10 to 600)*
usually means a dissolution or a site change, so check by hand. *document is N bytes* is the size safeguard: never
override it.

**BLOCKED** (nothing written):
- *open petitions would drop…*, *N petitions left the list before their closing time*, *signatures would drop…*. Compare
  with ourcommons.ca before anything else.
- *… exists but is not managed by this script*. Someone else wrote the target. Investigate; never overwrite it.
- *the first import needs --plan…*, *does not equal the plan hash*, *only for the first import*. See step 2.
- *… appeared / changed after it was compared*. A concurrent write happened. Re-run the check.

## Known limits

- **Only e-petitions open for signature.** Closed, certified, presented and answered petitions, and paper petitions, are
  on ourcommons.ca only.
- **Signature counts are a daily snapshot,** at best. The official page shows the current count.
- **The source is the public list and pages,** which are not a documented data interface. See *Official sources*.
- **English pages are used.** Subjects and keywords are in English.
