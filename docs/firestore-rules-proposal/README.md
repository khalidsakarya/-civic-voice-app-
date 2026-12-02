# Firestore rules proposal (NOT DEPLOYED)

**Decision package (deployed baseline, exact diff, readiness results, deploy and rollback steps): [DEPLOYMENT.md](DEPLOYMENT.md).**

`firestore.rules.proposed` is `firestore.rules` plus three narrow changes (search for `PROPOSED`). **This PR does not change `firestore.rules`, `firebase.json` or anything deployed.** Deploying is a separate decision.

## The three changes

| Collection | Change | Why |
|---|---|---|
| `bills` | public read only if `officialSource == 'legisinfo'` **or** `jurisdiction != 'CA'`; additionally `get` refuses ids matching `ca-bill-*`. Writes stay Admin-only. | Hides the ten seeded bills and the legacy generated Canadian records from direct reads and queries. US/UK/AU are unchanged. |
| `vote_counts` | `create`/`update` refused for ids matching `ca-bill:cabill*` | No new votes on the seeded bills' identifiers. **Reads stay open on every document.** |
| `citizen_votes` | `create` additionally refused when `politicianId` matches `ca-bill:cabill*` | Same, for the vote log. |

## Design points found while testing
- **Rules are not filters.** A query is allowed only if the rule is provable from its constraints. That is why the app's Canadian query filters `country == 'CA'` **and** `officialSource == 'legisinfo'`, and why `jurisdiction == 'CA'` or an unfiltered `bills` list is refused. The other `bills` queries in the app filter `jurisdiction` to US/UK/AU and keep working.
- **Do not restrict `vote_counts` reads per document.** The app lists the whole collection at start-up; a per-document restriction makes that list fail for everyone (proved by a mutation test). Note `vote_counts` appears in two `match` blocks (Section 2 and Section 3) whose allowances are OR-ed; the proposal narrows the one that grants `create`/`update` and leaves Section 2 (`write: false`) as is.
- Only the dev-only Firestore debug panel lists `bills` unfiltered; it would be refused (acceptable; it is not a public feature).
- The ingestion's comparison reads legacy Canadian bills; after deployment use `--admin-read`.

## Tests (143 checks, Firebase Firestore Emulator, nothing touches production)

```powershell
npm run test:rules        # needs Java 21+; starts the emulator on 127.0.0.1:8085 with project demo-civic-rules
```
`engine/test-firestore-rules.cjs` runs the app's real access patterns against **both** the current and the proposed rules:
- legitimate flows give the **same** result under both: US/UK/AU bill queries, the new official Canadian query (limit 500), official bill `get`, whole-collection `vote_counts` list, MP / US-bill / official-Canadian-bill / province votes (`increment`, merge, switch), `citizen_votes` creation and its field/shape rules, news / department / survey votes, analytics, FCM tokens, provincial bills, elections, members, and "no client access" collections;
- the only differences are the intended ones: the ten seeded documents, legacy Canadian documents, the old `country == 'CA', limit(30)` query, `jurisdiction == 'CA'` and the unfiltered list are refused; writes to, and new `citizen_votes` for, `ca-bill:cabill*` are refused (all ten identifiers, including an update of a pre-existing counter);
- result shape: the Canadian query returns exactly the official bills; US/UK/AU lists are unchanged; the seeded documents and counter still exist (the rules hide them, nothing is deleted).

Mutation checks (broken rule files must fail the tests): dropping the `jurisdiction != 'CA'` branch fails the US/UK/AU queries; removing the `citizen_votes` clause fails ten seeded-identifier checks; restricting `vote_counts` reads fails the start-up list. Set `CV_RULES_PROPOSED_PATH` to point the test at a different rules file.

## Before requesting deployment (checklist)
1. The writer has been approved and run, and the app shows the official bills (otherwise the Canadian list is empty either way).
2. This PR's app is live in **both** Vercel projects (the old query `country == 'CA', limit(30)` stops working under the proposal; cached old clients would see an empty bill list until they update).
3. `npm run test:rules` is green on the commit being deployed.
4. Deploy with `firebase deploy --only firestore:rules` from a checkout whose `firestore.rules` equals the proposal; keep the previous file for rollback (redeploying it restores today's behaviour immediately). The Firebase console shows the live rules for comparison first.

## Known limits
- Votes can still be written by anyone for any **other** identifier; that is the existing anonymous-voting design and not changed here.
- The seeded vote identifiers are matched by prefix (`ca-bill:cabill`). Official bills use `ca-bill:legisinfo...`, which cannot match it (proved for every possible bill number in `engine/test-legisinfo.cjs`).
