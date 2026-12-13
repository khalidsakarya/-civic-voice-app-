# Canadian News & Announcements: official sources

The Canadian News & Announcements page (`src/components/CaOfficialNews.jsx`) shows only official information, from
one managed Firestore document, `news_alerts/ca-official-news`, plus Royal Assent from the LEGISinfo bills the app
already loads. Register entries: CV-REG-001 SRC-FED-020 to SRC-FED-022 (and SRC-FED-008 for bills).

| Type shown | Source | What it means |
|---|---|---|
| News release, Statement | Canada.ca News Centre feeds (all departments) | Published by the department named on the card |
| News release, Statement | Office of the Prime Minister (pm.gc.ca) | Published by the Office of the Prime Minister |
| Canada Gazette, Part I | gazette.gc.ca RSS | A weekly issue: notices and **proposed** regulations (not yet law) |
| Canada Gazette, Part II | gazette.gc.ca RSS | An issue of **official** regulations, as registered; each states when it comes into force |
| Royal Assent | LEGISinfo bills (`bills` collection) | The bill became an Act. Coming into force may be later and is **not** tracked |

Stored per item: type, source, publisher, official title, an excerpt copied word for word (Canada.ca's own teaser, or
the first paragraph of a PMO page, at most 300 characters), publication time with offset, the original link and the
French link where the source pairs one. Canada Gazette links are checked against the year's official list of issues
(the feed has carried a broken link); a correction is reported in the run summary. Nothing is generated: no AI, summaries, categories, costs or impact scores.
Not in v1: PMO speeches, readouts and media advisories; individual Gazette regulations; coming-into-force dates.

## Legacy records

The 26 Canadian `news_alerts` records written on 2026-05-23 by the old civic-voice-engine (`newsAlertsFetcher.js`,
Claude Haiku enrichment) are kept but never read by the Canadian page; their votes (`news_votes`, `news_vote_counts`)
are kept too. The new document has no `country` field, so the legacy `where('country', '==', …)` query never returns
it. The old engine's scheduler still contains a 6-hourly news job (`node src/scheduler.js`, `--now`, `--news-alerts`)
that would add more legacy records if someone ran it with its `.env`; they would not appear on the Canadian page.

## Runs

Check (download, validate, compare with the stored document; one Firestore read; nothing written):

```
node engine/canada-official-news-update.cjs --report-dir=<dir>
```

The report directory receives `official-news-summary.md`, `official-news-report.json` and
`official-news-proposed.json` with its plan SHA-256.

First import, only after the plan hash is approved, within 72 hours of the check (writes exactly the reviewed
snapshot; nothing is downloaded):

```
node engine/canada-official-news-update.cjs --write --plan=<dir>/official-news-proposed.json --approved-sha256=<hash>
```

**Done 2026-12-13 (approved):** created `news_alerts/ca-official-news` in `civic-voice-5ea94` at 19:58:22 UTC from plan
`f5c4cf17a271e2fbec7aed7c27773b49ffc05be2eb41b9b23703e9364bd8e76a` (379 records, sources retrieved 19:48:24 UTC, content
SHA-256 `62198d89259efa2d66e6d6c6a59a88d3d35ca8570fca7c3268831467f6b83814`); read-back verified. Legacy records unchanged.

Later refreshes: `--write` alone (writes only when the content changed). The workflow
`.github/workflows/canada-official-news-update.yml` runs three times a day only when the repository variable
`CA_NEWS_AUTO_UPDATE_ENABLED` is `true`; manual runs default to check. The variable is not set: automatic refresh remains disabled.

A run FAILS (nothing written) when a feed cannot be read, redirects off its official host or changes structure, an
item has a bad link or date, a count is implausible, a source is stale or the document is too large. It is BLOCKED
when most items, or most of one source, would disappear, or when the stored document is not managed by the updater.
