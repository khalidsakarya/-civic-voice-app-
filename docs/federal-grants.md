# Grants & Contributions (Government Ministries)

Who receives disclosed federal grants and contributions, how much, under which program and for what, by responsible
organization. It is shown in two places:

- the **Grants & Contributions** tab of an organization page;
- the **Grants & Contributions** view of the Government Ministries page (all organizations).

The 162 organization profiles are not rebuilt or rewritten. Budget Distribution, ministry polls, Government Contracts
and historical records are not touched.

## Source

Treasury Board of Canada Secretariat, **Proactive Disclosure - Grants and Contributions**, under the Open Government
Licence – Canada.

| What | Where |
|---|---|
| Dataset | https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013 |
| Full file (`grants.csv`, about 2.5 GB, updated daily) | resource `1d15a62f-5656-49ad-8c88-f40ce689d831` |
| Nil reports (`grants-nil.csv`) | resource `4e4db232-f5e8-43c7-b8b2-439eb7d55475` |
| Row count used to confirm a complete download | `datastore_search?resource_id=1d15a62f-…&limit=0` |
| Field definitions and codes | https://open.canada.ca/data/en/recombinant-published-schema/grants.json |
| Reporting rules | [Guidelines on the Reporting of Grants and Contributions Awards](https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32563) |
| Official search and record pages (linked from every record) | `https://search.open.canada.ca/grants/record/{owner_org},{ref_number},current` (`?amendments` for the history) |

The guidelines (effective April 1, 2018, modified 2024-10-03) say:

- **Who discloses:** departments subject to the Policy on Transfer Payments, and those listed in Schedules I, I.1 and II
  of the Financial Administration Act. Most Crown corporations are not covered.
- **When:** within 30 days after each quarter ends.
- **What:** all awards, including those of $25,000 or less, apart from information withheld under the Privacy Act.
  Awards under $25,000 may be grouped in a **batch report** (Appendix C).
- **Amendments (Appendix D):** an amendment repeats the original disclosure, keeps the same reference number, increases
  the amendment number and states the **new total** agreement value. Terminations are reported as amendments.
- **Nil reports:** an organization with nothing to report for a quarter files one.

The organization's own payments are a different measure. They come from the Public Accounts of Canada, which the
profile already shows as "transfer payments" (SRC-FED-012).

## How the records are counted

The source has one row per disclosure. The updater:

1. **Groups rows into records** by organization and reference number. This matches what the official search calls the
   "current" record: within one reference number, the latest amendment replaces earlier values, and values are never
   added together. If the same amendment number appears twice, the later row in the file is kept.
2. **Splits the records into two kinds:**
   - An **award** is a record that starts at amendment 0. Totals, programs, recipients and the largest-award lists cover
     awards only.
   - An **amendment disclosed under its own reference number** is a record that starts at amendment 1 or higher. Several
     organizations give every amendment a new reference number: Indigenous Services Canada (20,061 in 2025–26), plus
     Immigration, Refugees and Citizenship Canada, Crown-Indigenous Relations, Health Canada and others. They report its
     value inconsistently:
     - Health Canada re-disclosed its 2023-24 Shared Health Priorities agreement with Ontario ($3.2 billion) as amendment
       1 in 2024–25 and amendment 2 in 2025–26, each time at the new total.
     - Indigenous Services Canada reports each amendment's change, positive or negative, against ten-year agreements.

     There is no reliable way to tell the two apart, so these records are listed separately with their reported value
     and are **never added to any total**.
3. **Counts a re-disclosed award once.** Some awards are disclosed twice in the same fiscal year under two reference
   numbers with identical details: organization, agreement number, recipient, value, start date, program and project.
   Only the later disclosure is kept. Awards that share only the agreement number and recipient are kept. Some
   organizations, such as the Canada Revenue Agency, use one agreement number for several different awards. These are
   reported as "possible re-disclosures": 1,672 awards worth $5.93 billion at the 2026-12-08 check.
4. **Attributes each record to a fiscal year and quarter**, taken from its reference number. The parser accepts the
   official `DDD-YYYY-YYYY-QX-…` form and the variants organizations actually use:
   - `Qrt1` (Indigenous Services Canada, Crown-Indigenous Relations);
   - underscores (NSERC);
   - a space, no separator, a two-digit end year, or `QX`.

   When there is no fiscal year in the reference number, the year comes from the agreement's start date. At the check
   this applied to 958 rows, almost all Transport Canada references written literally as `YYYY-YYYY`.
5. **Sets the window:** the last three fiscal years with an ended quarter, ended quarters only. At the check this was
   2026–27 (Q1 and Q2), 2025–26 and 2024–25. A quarter still in its 30-day disclosure delay counts as ended, so recent
   figures may still grow.
6. **Normalises funding types:** spelled-out values ("Contribution", "GRANT", "G ") map to the official codes G, C and O.

## Privacy

- **Individuals and sole proprietorships** (recipient type P) are shown without name or city; only the province or
  country is kept.
- **Rows with no recipient type** are treated the same way when the name is in the "last name, first name" form the
  guidelines prescribe for individuals and contains no word that names an organization.
- **Never stored:** postal codes, business numbers and federal ridings. A postal code written into a recipient name or
  city is removed; the rest of that published text is kept, and a city that held only a postal code is left empty.
- **Batch reports** are counted in totals but never shown as a named recipient.

Every record links to its official page, where the full disclosure can be read. Named individuals would need the
CV-REG-002 review before any change to this rule.

## Firestore

All documents are in collection `federal_departments`, with `jurisdiction: 'CA-FED-GRANTS'`,
`officialSource: 'tbs-proactive-grants'` and `data_refresh.managed_by` set by the updater. The collection is publicly
readable under the existing rule, so no rules change is needed.

| Document | Content |
|---|---|
| `ca-fed-grants-summary` | For each fiscal year: totals of awards by funding type, recipient type and location; batch reports; individuals; amendment-record counts; totals by organization; the 50 largest programs and recipients; nil reports; quarters. Also the SHA-256 of every other document. |
| `ca-fed-grants-<FY>-top-<n>` | The 1,000 largest awards of the year across all organizations, in two parts of 500. |
| `ca-fed-grants-org-<code>` | One per organization: for each year, its totals, up to 80 programs with their purpose, 25 recipients, its largest awards (up to 400, fewer when the document would pass 850 KB) and its largest separately disclosed amendments. |

What the app reads:

- An organization tab: at most two reads (the summary and that organization's document).
- The all-organizations view: at most three reads (the summary and two parts).
- Each document is cached for 24 hours and accepted only in the exact version the summary lists. A stale cache triggers
  one summary refresh.

Organizations are joined to profiles by their Open Government code (134 profiles have one). Two disclosing organizations
publish under a different name from their GC InfoBase profile, so the library links them explicitly (`PROFILE_LINKS`,
checked against the profiles on every run):

- `isc-sac` → 348, Department of Indigenous Services;
- `pacifican` → 560, Pacific Economic Development Agency of Canada.

The Office of the Privacy Commissioner (`opc-cpvp`) has no profile of its own and appears only in the all-organizations
view.

## Check of 2026-12-08 (offline, from the official file; nothing written)

| | |
|---|---|
| Source rows | 1,383,380 (equal to the official data API total) |
| Rows in the window | 328,027 (excluded: 1,055,342 outside the window, 11 of a quarter not yet ended) |
| Awards | 254,336 (31 exact re-disclosures counted once) |
| Amendments disclosed under their own reference number | 50,897 (listed, not added) |
| Disclosing organizations | 48 (47 joined to a profile) |
| Nil-report rows | 239 |
| Documents | 55 (summary, 6 largest-award parts, 48 organizations); largest 859,593 bytes; 24.8 MB in all |

| Fiscal year | Awards | Award value | Grants | Contributions | Other | Separately disclosed amendments | Organizations |
|---|---|---|---|---|---|---|---|
| 2026–27 (Q1–Q2) | 64,673 | $32.61 B | $5.79 B | $26.82 B | $0.00 B | 2,286 | 43 |
| 2025–26 | 85,528 | $45.00 B | $20.28 B | $24.72 B | $0.00 B | 23,428 | 47 |
| 2024–25 | 104,135 | $71.57 B | $30.84 B | $39.26 B | $1.46 B | 25,183 | 48 |

Award values are what the agreements commit, often over several years. They are not the year's spending, so they
cannot be compared with Public Accounts payments. The largest awards are multi-year agreements with provinces, such as
Infrastructure Canada's public transit funds. Veterans Affairs Canada discloses its disability pensions and awards as
batch reports worth more than $1 billion each.

The plan hash of an offline check is provisional. The source changes daily, so the hash to approve comes from the check
run after the code is merged.

## Updater

`engine/canada-federal-grants-update.cjs` (library: `engine/lib/canada-federal-grants.cjs`) is deterministic and uses
no AI.

```
node engine/canada-federal-grants-update.cjs --report-dir=<dir>                                       # check: no write
node engine/canada-federal-grants-update.cjs --source-dir=<dir> --report-dir=<dir>                    # check from saved files
node engine/canada-federal-grants-update.cjs --write --approved-sha256=<plan hash> --report-dir=<dir> # first import
node engine/canada-federal-grants-update.cjs --write --report-dir=<dir>                               # later refreshes
```

The full file is streamed, not saved. A check reads:

- the organization profiles document;
- the stored summary;
- each document whose content the stored summary does not already list (every document on the first run).

Safeguards:

- **FAILED**, with nothing read or written, when:
  - the download fails: it gets up to 3 attempts, each with a 2-minute idle limit and a 60-minute total limit;
  - the file is cut short or an HTML page arrives instead;
  - the CSV row count differs from the official data API's count before and after the download;
  - a required column is missing, or a row has the wrong number of fields;
  - validation fails: totals by organization or funding type do not add up, an organization document disagrees with the
    summary, a list holds a duplicate or an amendment among awards, an individual's name is stored, a document is over
    900 KB, or a year has fewer than 1,000 awards.
- **BLOCKED** when:
  - a target id holds a document this script does not manage;
  - a fiscal year inside the window would disappear, or lose more than 10 % of its awards or organizations;
  - a profile link no longer matches a profile without a code.
- The first import is **BLOCKED** unless `--approved-sha256` equals the plan hash of the reviewed check.
- **Writes:**
  - only changed documents are written, after a local backup;
  - writes go in transactions of at most 8 MB and 100 documents, each re-checking the documents it replaces;
  - the summary is written last, so the app keeps showing the previous version until every document is in place;
  - nothing is deleted.

Reports: `federal-grants-report.json`, `federal-grants-summary.md` and `federal-grants-proposed.json`.

Tests: `node engine/test-federal-grants-update.cjs` (in CI) and `src/utils/canadianGrants.test.js`.

Schedule: `.github/workflows/canada-federal-grants-update.yml` runs on Tuesdays at 12:40 UTC. Scheduled runs do
**nothing** until `CA_GRANTS_AUTO_UPDATE_ENABLED` is `true`. Manual runs default to check. The workflow never performs
the first import.

Activation (each step needs separate approval):

1. Merge the implementation PR.
2. Run the check from main and review the summary and plan hash.
3. Approve the hash, run `--write --approved-sha256=<hash>` once, then read back and verify in the app.
4. Run a manual "check" dispatch. It should report UNCHANGED or only the day's source changes.
5. Set `CA_GRANTS_AUTO_UPDATE_ENABLED=true`.

## Limitations shown on screen

- **Award values are commitments, not payments.** Payments are in the Public Accounts, shown beside the awards when the
  fiscal year matches.
- **Coverage depends on what organizations report.** Information withheld under the Access to Information Act or the
  Privacy Act is missing, and organizations not subject to the guidelines are absent.
- **Amendments disclosed under their own reference number are not added.** An organization's total for a year can
  therefore be lower than the money it committed through amendments.
- **Awards first disclosed in earlier years are not included,** even when amended this year.
- **Recipient names are grouped as published** (case, accents and punctuation ignored), so the same organization under
  different names is counted separately.
- **Nothing here is a measure of waste, merit or wrongdoing.**
