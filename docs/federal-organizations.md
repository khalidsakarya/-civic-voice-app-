# Government Ministries: Canadian federal organizations

How the Government Ministries section gets its data, what it shows, and how it is kept current.
Register entry: SRC-FED-012 in `compliance/registers/CV-REG-001 Data Source Register.md`.

## What the section shows

Federal hub → **Government Ministries** lists active federal organizations of seven institutional forms, grouped as:

| Group on screen | GC InfoBase institutional forms |
|---|---|
| Departments | Ministerial departments |
| Agencies and departmental corporations | Departmental agencies, service agencies, special operating agencies, departmental corporations |
| Crown corporations | Crown corporations |
| Agents of Parliament | Agents of Parliament |

Users can search (name, legal title, acronym, portfolio, minister title), filter by group and portfolio, and open an organization page with:

- **Mandate:** the GC InfoBase description, enabling instrument, year of incorporation and external auditor.
- **Responsible ministers:** the official titles of the appropriate ministers (see "Minister join" below). Agents of Parliament report to Parliament, and the page says so.
- **Spending:** Public Accounts total authorities and expenditures for up to five fiscal years.
- **Transfers:** grants, contributions and other transfer payments for the latest Public Accounts year.
- **People and plans:** actual FTEs (latest Departmental Results year), planned FTEs and planned spending (latest Departmental Plan year).
- **Transparency links:** proactive disclosure of grants, contracts, travel and hospitality (search.open.canada.ca), evaluation reports (where GC InfoBase lists a link), the organization's GC InfoBase financial, people and results pages, and the Office of the Auditor General's audit reports.
- **Civic Voice users' opinions:** the existing informal approve/disapprove poll, labelled as not an official rating, audit or measure of performance.

Every figure shows its fiscal year and links to its official source. The page carries the OGL attribution and "Not an official version."

## Data sources

All from the Treasury Board of Canada Secretariat, under the Open Government Licence – Canada:

| Use | Source |
|---|---|
| Organizations, forms, portfolios, minister titles, mandates | GC InfoBase open datasets: organizations and reference values (https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f) |
| Authorities and expenditures | Same dataset: expenditures and authorities by vote (Public Accounts) |
| Grants, contributions, other transfers | Same dataset: transfer payments |
| FTEs and planned spending | Same dataset: planned and actual results by program (Departmental Plans and Results Reports) |
| Website and evaluation links | GC InfoBase lookups (https://cdn-rdc.ea-ad.ca/InfoBase/lookups_en.json.js) |
| Proactive disclosure search codes | open.canada.ca organization list (CKAN), matched by exact English title; ambiguous titles are dropped |

Ministers' names come from the official ministry records already in Firestore (`ministers`, SRC-FED-010 and SRC-FED-011), not from GC InfoBase.

## Storage

One document: `federal_departments/ca-federal-organizations` (about 265 KB for 162 organizations), with
`jurisdiction: 'CA'`, `officialSource: 'gc-infobase'`, `kind: 'federal_organizations'` and `data_refresh.managed_by`
set by the updater. The app reads it once and caches it for 24 hours (`federal_organizations:CA:v1`), so a visit costs
at most one Firestore read. `federal_departments` is already publicly readable with no client writes, so no rules
change is needed.

The app uses the document only when it is the managed one (`isManagedOrganizationsDoc`). Until it exists, the section
shows a "not available" notice that links to GC InfoBase and canada.ca.

## Minister join

GC InfoBase gives each organization the titles of its appropriate ministers (for example "Minister of Health"). The
page shows a person only when exactly one current member of the official ministry holds that exact office:

- Each official title in `ministers` is split into offices at " and " followed by the start of an office (Minister,
  Associate Minister, Secretary of State, President of, Leader of, Attorney General, Québec Lieutenant), so
  "Minister of Justice and Attorney General of Canada" gives two offices and "Minister of Women and Gender Equality"
  stays whole.
- Titles are compared after normalising case, accents, apostrophes and "the".
- "Prime Minister" matches the record with the Prime Minister role.
- When nobody, or more than one person, matches, the title is shown alone. Nothing is guessed. At the 2026-12-06
  check, 36 of 38 titles matched. One unmatched title is the President of the King's Privy Council's GC InfoBase title,
  which omits "Internal Trade".

## Opinion counters (preserved)

The 15 ministries listed before this change kept their citizen-opinion counters under their old names
(`department_votes/CA_Health_Canada`, and so on). `CA_LEGACY_VOTE_NAMES` in `src/utils/canadianOrganizations.js` maps
their GC InfoBase organization ids to those names, so the counters stay attached. Other organizations use their GC
InfoBase name.

## Legacy records (kept, no longer read)

These were hand-entered, outdated or unsupported. They are **not modified or deleted**, and the app no longer reads them for Canada:

- the other Canadian documents in `federal_departments` (hand-typed budgets, FTEs, grants and minister names);
- Canadian `department_expenses` (travel and hospitality figures);
- Canadian `budget_validation`;
- Canadian `department_heads`.

Removed from the screens: the hard-coded list of 15 ministries; the "2024-25 Main Estimates" combined budget; the
hand-entered ministers and responsibilities; the travel and hospitality figures; and the "Quarterly" live badge. They
are replaced by official figures and links to the official proactive disclosure searches.

## Updater

`engine/canada-federal-organizations-update.cjs` (library: `engine/lib/canada-federal-organizations.cjs`). It is
deterministic and uses no AI.

```
node engine/canada-federal-organizations-update.cjs --report-dir=<dir>                          # check: 1 read, no write
node engine/canada-federal-organizations-update.cjs --write --approved-sha256=<hash> --report-dir=<dir>   # first creation
node engine/canada-federal-organizations-update.cjs --write --report-dir=<dir>                  # later refreshes
```

Safeguards:

- If any source fails or returns HTML, or the document fails validation (100 to 400 organizations, at least 15
  departments, under 900 KB, https .ca links only), the status is FAILED. Nothing is written and Firestore is not read.
- If the stored document is not the managed one, the status is BLOCKED.
- If fewer than 90 % of the stored organizations remain, more than 10 are removed, or the latest Public Accounts year
  goes backwards, the status is BLOCKED.
- The first creation is BLOCKED unless `--approved-sha256` equals the content hash in the reviewed check report.
- The content hash excludes timestamps. An unchanged hash means UNCHANGED, with no write.
- Before any write, the stored document is backed up locally. The write runs in a transaction that re-checks the
  stored hash, and replaces only this one document. Nothing is ever deleted.

The reports are `federal-organizations-report.json`, `federal-organizations-summary.md` and
`federal-organizations-proposed.json`.

Tests: `node engine/test-federal-organizations.cjs` (in CI); UI tests in `src/utils/canadianOrganizations.test.js` and
`src/canadianMinistries.test.js`.

## Schedule

`.github/workflows/canada-federal-organizations-update.yml` runs on Mondays at 11:10 UTC. Scheduled runs do
**nothing** until the repository variable `CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED` is `true`. Manual runs default to
check. The workflow cannot perform the first creation, because it never passes an approved hash. It uses the existing
`unemployment-updates` environment secret, written to a temporary file that is deleted at the end.

## Activation order (each step needs separate approval)

**Status (2026-12-08):** steps 1 to 5 are complete. Record: `compliance/records/CV-REC-001-2026-12-08-FEDERAL-ORGANIZATIONS-IMPORT-CA.md`.

1. Merge the implementation PR.
2. Run the check locally or by manual dispatch, and review the summary and content hash.
3. Approve the hash, and run `--write --approved-sha256=<hash>` once. Read back and verify in the app.
4. Run a manual "check" dispatch: it should report UNCHANGED.
5. Set `CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED=true` to enable the weekly refresh.

## Known gaps

- **Deputy heads:** not shown. There is no maintainable official dataset (GEDS is too large to filter reliably for this).
- **Audits:** the Office of the Auditor General publishes reports for all of government, not a per-organization
  dataset. The page links to the full list.
- **Contracts, travel and hospitality:** linked to the official proactive disclosure searches, not imported. Government
  Contracts is the next section.
- **Crown corporations:** most are not funded through appropriations, so they usually have no Public Accounts rows.
  The page says so instead of showing zero.
