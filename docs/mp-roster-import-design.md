# Canadian MP roster: assessment (2026-12-03) and guarded import design

Status: **design for review. Nothing has been written, migrated or deleted.** The assessment used one official download and one controlled read-only pass over Firestore (60 member documents, 1 vote counter, and the `politicianId` field of 9 `citizen_votes` via read-only Admin credentials).

## 1. Assessment results

### Official roster (House of Commons)
- Source: `https://www.ourcommons.ca/members/en/search/xml` (same data as `.../search/csv`). Fields: `PersonId` (stable), official first/last name, honorific, constituency, province/territory, caucus, start date, end date.
- **336 current MPs**, no end dates, unique Person IDs and ridings, no missing core fields. **343 seats -> 7 vacant.** The feed does not list vacant ridings; naming them needs the official list of 343 electoral districts (see 3.6).
- Caucus: Liberal 173, Conservative 136, Bloc Québécois 21, NDP 5, Green 1. Provinces: ON 119, QC 75, BC 43, AB 37, MB 14, SK 13, NS 11, NB 10, NL 7, PE 4, YT/NT/NU 1 each.
- Official member page: `https://www.ourcommons.ca/members/en/<PersonId>` (resolves).

### Firestore `members` (jurisdiction `CA`)
- **60 documents = 20 MPs x 3 copies** (ids `ca-legislator-<slug>` from 2026-03-15, `ca-<slug>` from 2026-04-04, `<slug>` from 2026-05-11). The copies agree on every field. All 20 are Alberta MPs, all still sitting, and riding and party match the official roster.
- **Existing: 20 of 336 official MPs. Missing: 316.** Outdated: none among the 20 (party and riding current). Duplicates: every one of the 20 appears 3 times.
- Source of these documents: `openparliament.ca` (a third-party site); photos are hot-linked from `openparliament.ca`.
- Other jurisdictions in `members`: 20 more documents (80 in total).

### What the app does today
- `fetchMPs` reads `members` where `jurisdiction == 'CA'` with **`limit(50)`**, in document-id order: it returns 50 of the 60 documents, i.e. **duplicates of the same 20 MPs** (20 `ca-legislator-*`, 30 bare slugs). No other MPs exist to show.
- Counts shown fall back to a hard-coded **338** when `summary_stats` has no value; the official figures are 336 sitting members, 343 seats.

### Votes and their identifiers
- MP votes are keyed by name: `toVoteId('ca-mp', name)` = `ca-mp:` + lower-case name, spaces to `_`, other characters removed.
- Existing MP votes: **`ca-mp:ziad_aboultaif`, 8 `citizen_votes` + 1 `vote_counts` aggregate**; plus one test record `test-pol-001`. Ziad Aboultaif's official Person ID is 89156; the official name gives the same identifier, so this vote history is preserved automatically.
- Of the 20 stored MPs, **6 records would get a different vote id if the official name were used** (for example `ca-mp:amanpreet_s_gill` -> `ca-mp:amanpreet_gill`, `ca-mp:jasraj_singh_hallan` -> `ca-mp:jasraj_hallan`). None of those currently has votes, but the design must not let identifiers drift (see 3.3).
- No two official MPs collide under `toVoteId` today.

### Source reuse and licence
- No explicit open-data licence was found for the members feed on ourcommons.ca.
- The House's published permission covers reproduction of the **proceedings** of the House and its committees: permitted **if accurate and not presented as official; not for commercial purposes or financial gain**; other uses need written authorization from the Office of the Speaker. The roster is factual (names, ridings, parties), which carries low copyright risk, but the reuse terms should be confirmed.
- **Photos**: official portraits are House material; the current hot-linking from openparliament.ca should be replaced or confirmed. Recommendation: v1 shows no photo (or links to the official member page) until reuse is confirmed.
- **Recommendation:** write to the Office of the Speaker (or the House's open-data contact) describing Civic Voice's non-commercial civic use, and record the answer in `compliance/` before the import. The same permission governs LEGISinfo content already imported (accurate, not presented as official: the app links every bill to its official page). **If the platform will carry advertising, paid features or other revenue, written authorization is needed first.**

## 2. Decisions needed before implementation
1. Licence: confirm reuse (or obtain written authorization), and decide photos (none / official link / authorised official portrait).
2. Whether to keep showing the 20 legacy openparliament records anywhere (recommended: no; keep them in Firestore, hidden like the seeded bills).

## 3. Import design (mirrors the approved LEGISinfo pipeline)

### 3.1 Scripts
- `engine/canada-mp-roster-ingest.cjs` (**read-only**): download the XML, validate, normalise, read Firestore (public REST; `--admin-read` for hidden legacy documents), write a review package (`mp-roster-proposed-docs.json`, `mp-roster-comparison.json`, `mp-roster-run-summary.md`) with a **plan SHA-256** over the documents' non-volatile fields.
- `engine/canada-mp-roster-write.cjs` (**guarded writer, separately approved**): dry run by default; `--apply --approved-plan-sha256=<hash>`; project guard (`civic-voice-5ea94`) before the first read; **create-only** for new ids, merge only for documents that are already official roster records; aborts the whole run if any target id holds a non-official document; never deletes; touches no other collection.
- Hermetic tests with trimmed real fixtures, as for LEGISinfo.

### 3.2 Document (`members/ca-mp-<PersonId>`)
`jurisdiction: 'CA'`, `chamber: 'House of Commons'`, `officialSource: 'ourcommons'`, `personId`, `name` (official `First Last`), `firstName`, `lastName`, `honorific`, `riding`, `province`, `party` (official caucus short name), `startDate`, `status: 'sitting'`, `sourceUrl` (`https://www.ourcommons.ca/members/en/<PersonId>`), **`voteId`**, `data_source {name, publisher, url, licence_note}`, `retrieved_at`, `last_updated`. No photos, biographies, contact details or generated analysis in the first import.

### 3.3 Vote-identifier preservation
- Every document stores an explicit `voteId`, which never changes once written.
- For an MP who already has a legacy record, `voteId` = the identifier derived from the **legacy** name (e.g. `ca-mp:amanpreet_s_gill`), so any existing votes stay attached; otherwise it is derived from the official name.
- The comparison report lists every `voteId`, flags any that differ from the official-name form, and fails on a collision; it also lists every existing `ca-mp:*` identifier in `vote_counts` and `citizen_votes` and requires each to map to exactly one MP (today: `ca-mp:ziad_aboultaif` -> 89156).
- App change: MP voting and vote display use `mp.voteId || toVoteId('ca-mp', mp.name)`, so older records keep working.

### 3.4 Validation (a failing record is rejected; any rejection blocks the writer)
300 to 343 members; unique Person IDs and ridings; province in the 13 provinces and territories; non-empty names, riding and caucus; start date in the past; no end date; per-province seat counts do not exceed the official distribution; `voteId` unique and present.

### 3.5 App integration (fixes the 50-MP limit)
- Query `members` where `jurisdiction == 'CA'` and `officialSource == 'ourcommons'`, `limit(400)` (official records only, so duplicates and legacy rows never consume the limit), sorted by last name.
- Load only when the Canadian section is opened, through the 24 h browser cache from the start-up read reduction PR: about 336 reads per new browser per day instead of on every visit.
- Counts: "336 MPs · 7 vacant seats" from the data (seat total 343 held as a validated constant), replacing the hard-coded 338.
- MP detail links to the official member page.
- Static and component tests; no rules change needed (`members` is already public read-only).

### 3.6 Vacancies
The roster gives 343 - 336 = 7. To name the vacant ridings, the ingestion also needs the official list of 343 federal electoral districts (Elections Canada, 2023 Representation Order); vacant = official districts not held by a sitting MP. Until that source is added, the app shows the count only.

### 3.7 Legacy records
The 60 legacy documents stay untouched (no deletes). They are not selected by the new query. Hiding them through rules can be proposed later in the same way as the seeded bills.

### 3.8 Rollout (each step separately approved)
1. Licence decision recorded.
2. PR: ingestion, writer and tests (no writes).
3. Read-only run; review package and plan hash.
4. Approval of the exact hash; one guarded write (expected: 336 creates, 0 updates).
5. Read-back verification.
6. PR: app integration (query, cache, counts, `voteId`), production smoke test.
7. Later: monthly read-only check, by-elections and departures (end dates) proposed as updates for approval.
