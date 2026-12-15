# Canadian news AI summaries — initial import and UI (prepared, not run)

Status: **prepared for review. Nothing imported, published, deployed or scheduled. No AI API calls.**

## What is imported

One new document: `news_alerts/ca-official-news-summaries`. It is separate from the official document `news_alerts/ca-official-news`, which is never read for writing or changed.

| Part | Content | Origin |
|---|---|---|
| `summaries` | Founder-approved AI summaries only (rows in `manual-review.json` with `editorial_approval.status = APPROVED` and `publication_ready = true`), each re-validated against its saved official source text at build time | AI-drafted, editor-approved |
| `contents_lists` | Two Canada Gazette issue contents lists | Extracted from the official table of contents. `generated_by: 'none'`, not AI |

These are never included:
- the 4 rejected pilot outputs (retained locally only)
- the 2 no-summary fallbacks
- any item whose editorial approval is pending (currently: the Intelligence Strategy, revision 3)

No official field (title, excerpt, url, dates, publisher) is copied into the document, and there is no top-level `country` field.

Existing rules already allow reading `news_alerts` and forbid client writes, so **no rules change is needed**.

## Hashes

- **Approved content hash.** SHA-256 of the key-sorted JSON of `{item_id: {summary, status, status_label, source_url, source_sha256, text_origin}}`. This is exactly the text and label the founder approved.
- **Import plan hash.** SHA-256 of the whole document except `built_at` and `data_refresh`. The write requires this value.

## Steps (each needs separate approval)

1. **Build (local, done):**

   ```
   node engine/ca-news-summaries-import.cjs build --review=<manual-review.json> --pilot-plan=<plan.json> --official=<official-news-proposed.json> --out=<dir>
   ```

2. **Check (2 Firestore reads, no write):**

   ```
   node engine/ca-news-summaries-import.cjs check --doc=<dir>/ca-official-news-summaries.proposed.json
   ```

   It confirms that every summary and contents list matches an item in the stored official document with the same url, and that the summaries document does not exist yet.

3. **Write (first import only):**

   ```
   node engine/ca-news-summaries-import.cjs write --doc=<...proposed.json> --approved-sha256=<import plan hash>
   ```

   It runs the same checks, then one transaction that **creates** the document and refuses if it already exists. It never uses `set` or `update`, and never touches `ca-official-news`. Later updates need a separate, approved process. There is no scheduling.

4. **UI:** set `REACT_APP_CA_NEWS_SUMMARIES=true` at build time. While the flag is off, the app reads nothing, and the news page is exactly as today.

## UI behaviour

- **Placement:** under the official excerpt there is a collapsed `<details>` labelled **"AI summary · not an official version"**.
- **Contents:** the status label (for example, "Legal proceeding — not decided") and the summary.
- **Attribution:** "Drafted by AI (Anthropic Claude) from the official text, checked against that text and approved by a Civic Voice editor. This is not an official Government of Canada version and may leave out details", followed by a link to the original.
- **When a summary is shown:**
  - Its `source_url` must equal the official item's url.
  - It must be plain text of 100 words or fewer.
  - It must be marked `generated_by: 'ai'` and `editorial_review: 'founder_approved'`.
  - Anything else shows the official card unchanged, with the official excerpt as the fallback.
- **Official fields:** titles, excerpts, dates, publisher and links are rendered exactly as before.
- **Gazette issues:** a separate collapsed section, "Contents of this issue", labelled "Extracted from the official table of contents. Not AI-generated."
- **Footer:**
  - With summaries: it notes that AI summaries are marked, are not official versions, and link to the original.
  - Without summaries: it keeps "Civic Voice adds no summaries, ratings or cost estimates."
- **Reads:** one read of the summaries document, cached for 30 minutes, only on the news page and only when the flag is on.

## Tests

- `npm run test:news-summaries-import` (9 engine tests): selection, exclusions, hashes, validation, create-only write and blocking conditions.
- `src/caNewsSummaries.test.js` (5 UI tests): collapsed section, attribution, disclaimer and source link, unchanged official fields, fallbacks, and the Gazette "not AI-generated" label.

## Open decisions

- Intelligence Strategy revision 3 wording (pending founder confirmation). Once it is confirmed, rebuild; the document will then hold 14 summaries.
- Approval of the import (step 3) and of the UI flag (step 4).
- Copyright and reuse review (pilot decision 15).
