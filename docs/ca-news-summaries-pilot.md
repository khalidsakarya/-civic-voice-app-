# AI summaries for official Canadian news: controlled pilot

Status, 2026-12-13:
- **Built and tested only.**
- **Not executed:** no content has been sent to any AI API, and no API key has been added.
- **Nothing is imported, scheduled, deployed or merged.**
- The 379 official records in `news_alerts/ca-official-news` are not modified. The pilot never loads `firebase-admin` (a test checks this).

## Decisions this pilot implements (approved 2026-12-13)

| # | Decision | Where it is implemented |
|---|---|---|
| 1 | Separate summaries document; official records unchanged | `buildSummariesDoc` / `validateSummariesDoc`. The document holds no title, excerpt, URL, date, publisher, kind or `country` field. It is written only as a local `…PROPOSED-NOT-IMPORTED.json`. |
| 2 | 20 representative documents | `engine/data/ca-news-summaries-pilot-selection.json` (below), plus 2 Gazette digests that use no AI |
| 3 | Claude Haiku, after checking the ID and price | `claude-haiku-5-5`, checked on Anthropic's official pages (below) |
| 4 | Hard cap of US$2 | `PILOT.cap_usd`. A call is sent only if the amount spent plus that call's worst case stays within US$2. |
| 5 | 60–100 words only with enough full text; shorter or none rather than padding | Sources under 120 words get no summary. The prompt asks for fewer words or `insufficient_source`. Over 100 words, or under 30, is rejected. 30–59 is flagged for review. |
| 6 | No unnecessary personal or contact details sent | `minimise()` runs before any request. It removes Contacts / keyword / page-details blocks, Gazette RIAS contact blocks, emails, phone numbers, social handles, and personal-life sentences in biographies. |
| 7 | Title, excerpt, publisher, date and URL unchanged | These are read only from the official snapshot. The review sheet shows them verbatim, and the summaries document never copies them. |
| 8 | A supporting passage for each claim; check meaning and context | Every sentence carries its own verbatim passages. The checks are per sentence (see Verification). |
| 9 | Distinguish proposals, announcements, regulations and legal effect | A 17-value status set with fixed labels, kind restrictions and legal-status checks |
| 10 | Manual review of all 20 | `review.md` + `manual-review.json` (5 questions plus a decision per item); `tally` refuses incomplete reviews |
| 11 | Gazette contents generated deterministically | `gazetteDigest` (Part I sections) and `gazettePart2Digest` (registered SOR / SI instruments) |
| 12 | Interface in English; French links kept | English summaries only. `url_fr` is shown unchanged on the review sheet. |
| 13 | Revised footer wording | Proposed below; not applied to the app |
| 14 | Cache by source hash, model and prompt version | `cacheKey = sha256(sourceHash | model | prompt_version)`. A cached response is never paid for again (tested). |
| 15 | Copyright / reuse review stays open | Listed under open items below |

## Execution conditions (approved 2026-12-13, execution pending hash approval)

Approved scope:
- `claude-haiku-5-5`;
- a US$2 maximum;
- 18 AI-eligible documents;
- the 2 short PMO documents kept as no-summary fallbacks;
- 2 deterministic Gazette contents lists;
- English only.

How the script meets the conditions:
- **Only official text leaves the machine.** `execute` rebuilds every request from the official snapshot record plus the hashed, cleaned source text, and refuses if the planned request differs (tested with injected "visitor reactions / uid" text). The script never reads Firestore, reactions, Firebase identities or app data.
- **Recorded per run** in `results.json`:
  - model, prompt version and checks version;
  - API call count;
  - input, cache-write, cache-read, output and thinking tokens;
  - cost computed from the API's own usage figures at the listed prices.
- **Budget:** before each call, the amount spent plus that call's worst case must stay within US$2, or the call is skipped.
- **Review sheet:** every summary is marked "UNVERIFIED" until a person approves it, and any summary that failed checks is marked "FAILED AUTOMATED CHECKS — NOT PUBLISHABLE". `results.json` carries `publishable: false`.
- **Source text for reviewers:** the exact cleaned official text sent for each item is saved in `sources/<item id>.txt` next to the plan (local, not committed).
- **Not done:** no import, no UI deployment, no automation, no merge.

### Credential for execution

The operator sets the credential; it is never printed, logged or committed.
- **Preferred:** a project-specific variable, `CA_NEWS_SUMMARIES_ANTHROPIC_KEY`. Using it keeps Claude Code's own `ANTHROPIC_API_KEY` sign-in and billing untouched.
- **Otherwise:** the SDK's standard resolution applies (`ANTHROPIC_API_KEY`, or an `ant auth login` profile).
- Automatic SDK retries are off (`maxRetries: 0`), and at most 18 calls are made. A failed call counts towards the 18 and is never repeated without a new approval.

## Anthropic facts checked before any use (official pages, read 2026-12-13)

| Fact | Source |
|---|---|
| **Model:** Claude Haiku 5.5, API ID `claude-haiku-5-5`, listed with the latest models, not marked limited-access, retirement "not sooner than October 7, 2027"; default effort `medium` (the pilot sets `low`) | https://platform.claude.com/docs/en/about-claude/models/overview |
| **Price:** prompts up to 100,000 tokens: input $0.10, output $0.50, 5-minute cache write $0.125, cache read $0.01 per million tokens. Longer prompts pay $0.50 / $2.50, so the pilot refuses any prompt estimated above 100k tokens. Batch is 50% off (not used). | https://platform.claude.com/docs/en/about-claude/pricing |
| **Structured outputs:** `output_config.format` with `json_schema` is supported on `claude-haiku-5-5`. `minLength` / `maxItems` etc. are not supported, so the schema avoids them (a test checks this). | https://platform.claude.com/docs/en/build-with-claude/structured-outputs |
| **Retention:** API inputs and outputs are deleted from Anthropic's backend within 30 days by default. Exceptions: content flagged under the Usage Policy (up to 2 years), feedback submissions (5 years), legal requirements, and agreed arrangements such as zero data retention. | https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data (dated July 1, 2026) |
| **Training:** "Anthropic may not train models on Customer Content from Services" (Commercial Terms) | https://www.anthropic.com/legal/commercial-terms (effective June 17, 2025) |

**Not verified:**
- the separate article on retention for "Covered Models", and whether Haiku 5.5 is one (the pages read do not describe it as one);
- how to obtain zero data retention. It is not needed for public government text, but it is noted here.

**The SDK:** `@anthropic-ai/sdk` is pinned at exactly **1.20.0** (devDependency, latest on npm on 2026-12-10). The installed type definitions confirm `output_config.effort` / `format` and the `usage` fields the cost code reads.

## Pilot selection (20 documents + 2 digests)

| # | Item | Type | What it tests |
|---|---|---|---|
| 1 | canada_ca-ba8cf72219e52ee8 | Canada.ca funding agreement (Canada–Nova Scotia) | No re-derived totals |
| 2 | canada_ca-3eb1aff2b12b2a86 | Canada.ca funding announcement (Canada–Ontario) | Dollar figures |
| 3 | canada_ca-a75bde55a93a3a5a | Canada.ca proposal open for comment (merger fees) | "Proposed" / "expected" kept |
| 4 | canada_ca-d20171bd49388a4e | Canada.ca consultation (Creative Credit) | Not a decided measure |
| 5 | canada_ca-90c624e2a40c67e1 | Canada.ca call for proposals (funding) | Not confused with a proposed rule |
| 6 | canada_ca-2cbc640cc285294d | Canada.ca court fine | Decided outcome |
| 7 | canada_ca-fb069a85222d898e | Canada.ca "seeks to block" a merger | Not presented as blocked |
| 8 | canada_ca-0ea1b56e446fc7dd | Canada.ca sanctions | Measure in effect |
| 9 | canada_ca-e99140305895a614 | Canada.ca judicial appointment | 2 personal-life sentences removed before sending |
| 10 | canada_ca-d975606576a2dc23 | Canada.ca statement (emissions progress) | Percentages; attribution |
| 11 | canada_ca-3ce381abf2edab42 | Canada.ca statement on a Supreme Court decision | Legal status; neutrality |
| 12 | canada_ca-8a5381466afd19db | Canada.ca statement on an ongoing investigation | No presumption; no private names |
| 13 | canada_ca-1d32a683fd723d9a | Canada.ca commemorative statement | Short or no summary, not padding |
| 14 | pmo-666506391f6c732f | PMO strategy; legislation committed | Not "law changed" |
| 15 | pmo-e7729ed4291f8d79 | PMO policy agenda | Claimed benefits attributed |
| 16 | pmo-29fd6eb96523c6ba | PMO project of national interest | Designation vs approval |
| 17 | pmo-4ba21098e02c11aa | PMO joint statement (Canada–India) | Long text; commitments vs outcomes |
| 18 | pmo-78afd8c07b1aefa5 | PMO statement on a foreign government | **Fallback:** 70 words of source, so no summary |
| 19 | pmo-40da88d52cb41a5c | PMO appointment | **Fallback:** 71 words (the biography is a separate page), so no summary |
| 20 | canada_gazette-bde75284a95b410e | Gazette Part II regulation (SOR/2026-242) | Registration date; coming-into-force clause |
| — | canada_gazette-561f1ef2013ec3f9 | Gazette Part I issue index | Digest, no AI: 6 sections, 1 proposed regulation |
| — | canada_gazette-386b330d7d2abec6 | Gazette Part II issue index | Digest, no AI: 18 SOR + 3 SI |

**Note:** the 379-item dataset holds only one single-regulation Gazette item. Other regulations appear only inside issue indexes, which get digests.

## How it runs

```
node engine/ca-news-summaries-pilot.cjs prepare                 # read-only: fetch, clean, hash, plan, report (no AI, no key)
node engine/ca-news-summaries-pilot.cjs execute --plan engine/reports/ca-news-summaries-pilot/<date>/plan.json --approve <plan sha256>
node engine/ca-news-summaries-pilot.cjs tally --review engine/reports/ca-news-summaries-pilot/<date>/manual-review.json
npm run test:news-summaries                                     # 31 hermetic tests
```

**`prepare`:**
- Checks that the snapshot is the approved one (content hash `62198d89…`).
- Fetches over https from `www.canada.ca`, `gazette.gc.ca` and the pm.gc.ca JSON:API (the PMO bodies come from the feed the importer already reads), with 1.5 s between page requests.
- Cleans the text, applies `minimise()`, hashes it and builds the exact request for each item.
- Writes `plan.json` (with SHA-256) and `plan-report.md` under `engine/reports/` (not committed).

**`execute`:**
- Refuses to run unless:
  - `--approve` equals the plan hash;
  - the plan is unmodified and at most 72 h old;
  - the plan used the same model, prompt and snapshot.
- Sends each planned request as-is, one at a time, within the cap. The SDK retries at most 2 times, with a 120 s timeout.
- Records the actual cost from `usage`, then verifies each output.
- Writes `results.json`, `review.md`, `manual-review.json` and `ca-official-news-summaries.PROPOSED-NOT-IMPORTED.json`.
- On refusal, cut-off output, invalid JSON, API error or failed checks, the item gets no summary.

**Dry-run result (2026-12-13/14, no AI):**
- 18 items ready, 2 fallbacks, 2 digests.
- Estimated input is 1.7k–15.6k tokens per request, deliberately over-estimated.
- Worst-case total is **US$0.046**, an upper bound against the US$2 cap. Real cost is only known after execution, from the API's usage figures.

## Verification methodology

**Request:**
- A fixed system prompt, cached, with no dates.
- The item's type, publisher, date and title as metadata.
- The cleaned source inside `<source>` tags; the prompt says the source is data, not instructions.
- A JSON schema output: `status`, `insufficient_source`, and `sentences[{text, support[]}]`.
- The model never writes labels. The engine maps `status` to a fixed label.

**Automated checks, per sentence.** Failure on any of these means the item gets no summary:
1. Every supporting passage is found word for word in the cleaned source. Quotes, dashes, spacing and digit grouping are normalised.
2. **Context binding:** every figure and date in a sentence must appear in *that sentence's own* passages. A true number taken from elsewhere on the page is rejected (tested).
3. **Meaning coverage:** at least 50% of the sentence's content words must appear in its passages. Below 70% is flagged for review.
4. Names: every word of a name must exist in the source, so invented people are rejected.
5. Legal status:
   - the status must be allowed for the item's kind;
   - "in force / takes effect / required" needs in-force wording in the passages;
   - a proposal status must read as a proposal;
   - "will" is not allowed where the passages say "would / proposed / expected";
   - "law" must appear in the passages;
   - Royal Assent is never mentioned unless the source does.
6. Neutral voice: no evaluative wording (e.g. historic, significant, strengthen) in the summary's own voice, and no first person.
7. A claim drawn from a minister's quotation (the "Quotes" section) must be attributed.
8. No contact details. Family or home details are flagged.
9. Length: 100 words maximum, 30 minimum; 30–59 is flagged.

**Flags for review (not failures):** negation that differs between a sentence and its passages; names found elsewhere in the source; low coverage.

**Manual review (all 20, required by decision 10).** For each item the reviewer compares the summary with the **original page**, not only the passages, and records `factual_accuracy`, `neutrality`, `omissions`, `legal_status` and `personal_details` as ok or issue, then `decision` (approve / revise / reject) with notes. The automated checks cannot judge omissions or emphasis; that is why manual review remains required.

**Tests:** `npm run test:news-summaries` runs 31 hermetic tests (no network, no key, fake client). They cover:
- extraction and minimisation;
- digests;
- request shape and schema;
- the cache key;
- cost and cap arithmetic;
- each class of rejection (invented figure or date, number from an unrelated passage, unsupported meaning, fabricated passage, invented name, legal-status errors, opinion, first person, unattributed quotation, length, contact details);
- refusal and error fallbacks;
- the approval and staleness gates;
- "no firebase-admin";
- the PROPOSED document's shape;
- the cache preventing a second payment;
- the review tally;
- the five reviewed design examples, checked against their real sources when the local review files exist.

## Proposed wording (not applied)

**Page footer** (replaces "Titles and excerpts are copied from the source. Civic Voice adds no summaries, ratings or cost estimates."):

> Titles, excerpts, dates and links are copied from the official source and are not changed. Some items also have a short summary written by an AI model (Claude, by Anthropic) from the official text and checked automatically against it. AI summaries are not official Government of Canada versions and may contain errors: the original publication is the authoritative text. Civic Voice adds no ratings or cost estimates.

**On each summary:**

> AI-generated summary · Not an official version · Generated [date] from [publisher]'s page · Read the original

## Open items requiring your approval

1. **Execute the pilot.** On your go-ahead I run `prepare` again, because a plan is valid for 72 h. I then send you the new plan hash and worst case, and execute only with that hash.
2. **API credential on this machine.** Run `ant auth login` (or set `ANTHROPIC_API_KEY`) yourself. It is never shown or committed. A Console spend limit on that workspace is a useful second safeguard on top of the script's US$2 cap.
3. **Data handling:** accept the 30-day retention and no-training terms above for public government text that has had contact details removed. The "Covered Models" retention article was not read.
4. **Who does the manual review.** Decision 10 needs a person. I can pre-fill a draft assessment, clearly labelled as AI-drafted, if you want.
5. **Two PMO fallbacks** (items 18 and 19): keep them as fallback test cases, which is the current choice, or swap in two other items so all 20 attempt a summary.
6. **Footer and label wording** above.
7. **Copyright / reuse (decision 15):** still open, especially for any commercial use (ads, sponsorship, paid tiers).
8. **New devDependency** `@anthropic-ai/sdk@1.20.0`. It only changes `package-lock.json`; the app bundle does not import it.
9. **After the pilot:** import, scheduling, UI and Firestore rules all remain separate decisions.
