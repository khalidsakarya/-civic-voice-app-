# Firestore rules: Canadian news reactions (PROPOSED, NOT DEPLOYED)

`firestore.rules.reactions-proposed` is the deployed 1.2 ruleset (`firestore.rules`, SHA-256 `26ee56dc…c685`) with
two changes: the version line, and one new block for `ca_news_reactions`, inserted before the usage-analytics rule.
Nothing else differs; the test checks this. `firestore.rules` itself is unchanged, and deploying is a separate,
approval-gated decision. The block is independent of the voting (1.3) and community proposals and can be combined
with either.

## Data

| Path | Fields | Who can read | Who can write |
|---|---|---|---|
| `ca_news_reactions/{itemId}` | `like`, `concerned`, `dislike` (integers ≥ 0), `updated` (server time) | Anyone (public totals) | A signed-in Firebase identity, only in the same atomic write as its own ballot change, and only by the step that change implies |
| `ca_news_reactions/{itemId}/ballots/{uid}` | `reaction` (`like`, `concerned` or `dislike`), `created`, `updated` (server times) | The ballot's owner only; never listable | The owner, only together with the matching counter step |

`itemId` must be an official news or Gazette item id (`canada_ca-`, `pmo-` or `canada_gazette-` followed by 16 lowercase
hex characters), as in `news_alerts/ca-official-news`. Legacy `news-alert-ca-…` ids and bills cannot take reactions.

## What the rules enforce

- **One ballot per identity per item.** The ballot's document id is the caller's `request.auth.uid`.
- **Counters follow ballots exactly.** For each of the three fields, the new value must equal the old value plus
  `(after == field ? 1 : 0) − (before == field ? 1 : 0)`, where before and after are the caller's ballot before and
  after the write, read with `get`/`exists` and `getAfter`/`existsAfter`. The counter rule checks this against the
  caller's own ballot, and the ballot rule checks it against the counter, so neither can change alone:
  - cast: ballot created, +1;
  - switch: ballot updated, −1 on the old reaction and +1 on the new one;
  - retract: ballot deleted, −1.
- **No arbitrary totals.** Setting, multi-step, extra or foreign fields, negative values and no-op writes are refused.
- **No personal data.** Ballots may hold only `reaction`, `created` and `updated`. Both times must be the server time,
  and `created` cannot change on a switch.
- **Counters are never deleted.** A ballot can be deleted only by its owner, as a retraction with its −1.
- **Signed out:** read the totals only.

## Cost

Each reaction is one transaction: 1 read of the caller's ballot, 2 writes, and the rule lookups (about 4 document
accesses, billed as reads). Totals are read only for the cards on screen, with one `in` query per 30 ids, and cached
in the browser for 10 minutes.

## Limits (rules cannot do these)

- A new anonymous identity (a private window, cleared storage, another browser or device) can react again. Firebase
  limits anonymous sign-ups per IP address, but the counts are **not one per person** and are not a representative
  sample.
- There is no rate limit. Scripts that create identities can add reactions. Firebase App Check (reCAPTCHA) would block
  most scripts; it is a separate, monitored rollout.
- Well-formed but unknown ids (16 random hex characters) can get counters. The app reads only the ids on screen, so
  these cost storage, not reads.

## Tests

`npm run test:rules:reactions` runs in the Firebase emulator (Java 21+; project `demo-civic-rules`; nothing touches
production). Last run 2026-12-13: **89 passed, 0 failed**.

- **Integrity:** `firestore.rules` is still the deployed 1.2; the proposal differs only by the block and the version
  line; the block matches only `ca_news_reactions` and its ballots.
- **Under the current 1.2 rules:** every reaction read and write is refused, so the feature is inert until deployment.
  Legacy news voting and the official content behave as before.
- **Under the proposal:**
  - The app's own transaction (`src/utils/caNewsReactions.js`) can cast, switch and retract.
  - Stored results are exact: like → concerned → dislike → retract leaves 0/0/0 and no ballot, and `created` is
    kept on a switch. Three visitors' counts equal their ballots.
  - 25 tampering cases are refused.
  - **Concurrency:** after each case, every count equals the number of ballots holding that reaction, and none is
    negative.
    - 12 visitors cast on one item at the same moment, and all 12 are counted.
    - One visitor clicks Like in two tabs at once: at most one ballot.
    - One visitor switches to Concerned and to Dislike in two tabs at once.
    - A retraction races a switch.
    - Two simultaneous hand-made (non-transaction) casts by one visitor: exactly one is accepted.
    - A burst of 40 random reactions by 8 visitors on two items, all at once.

    Transactions re-read the caller's ballot on conflict; counter increments are applied atomically on the server; the
    rules compare each write with the stored state at commit, so a stale or duplicate write is refused rather than
    double-counted.
  - Legacy `news_votes` and `news_vote_counts` and `news_alerts` behave exactly as under 1.2.
- **Mutation check:** each of 8 deliberately weakened copies of the block was caught by at least one failing case:
  - no step check;
  - no owner check;
  - unrestricted ballot fields;
  - unrestricted counter fields;
  - no id check;
  - negative counts;
  - `created` may change;
  - listable ballots.

  Use `CV_RULES_PROPOSED_PATH` to point the test at a mutant.
