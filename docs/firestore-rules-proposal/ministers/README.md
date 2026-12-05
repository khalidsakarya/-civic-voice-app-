# Proposed read-only rule for `ministers` (NOT DEPLOYED)

`firestore.rules.ministers-proposed` is the deployed `firestore.rules` (version 1.1) plus one block (search for `PROPOSED (ministers)`):

```
match /ministers/{docId} {
  allow read:  if resource.data.jurisdiction == 'CA' && resource.data.officialSource == 'ourcommons-ministry';
  allow write: if false;
}
```

**Nothing deployed changes:** `firestore.rules` and `firebase.json` are untouched. Deploying is a separate, approval-gated decision (see `docs/ministry-roster-activation.md`, step 6).

## Why this shape
- `ministers` holds only the official federal ministry, written by the guarded Admin writer `engine/canada-ministry-write.cjs`. Clients never write.
- Reads are allowed only for official Canadian records. Rules are not filters, so a list query must carry both filters; the app's query does (`jurisdiction == 'CA'`, `officialSource == 'ourcommons-ministry'`). An unfiltered list or a non-official document is refused.
- Today the default-deny rule refuses every client read of `ministers`. The app therefore keeps `CA_CABINET_ACTIVATION = 'pending'` (no read) until both the import and this rule are live.

## Tests
- `npm run test:rules:ministers` (Firebase emulator; Java 21+; project `demo-civic-rules`; nothing touches production): 39 checks, comparing the deployed rules with the proposal.
  - Deployed rules: every `ministers` read and write is refused.
  - Proposal: the app query returns exactly the official records; a get of an official record is allowed; non-official or non-Canadian documents, unfiltered lists, lists filtered only by jurisdiction, and every client create/update/merge/delete are refused.
  - Both: `department_heads` (CA and US), `members`, `vote_counts` (incl. `ca-pm` and MP votes) and `citizen_votes` behave identically.
  - Mutation checks: `allow read: if true` fails 4 checks; `allow write: if true` fails 4 checks.
- `engine/test-ministry-roster.cjs` (CI): the proposal equals `firestore.rules` except the banner and this block, and `firestore.rules` has no `ministers` rule.

## Deploying (after approval only)
1. The ministry import has been approved, applied and verified.
2. Copy this file over `firestore.rules`, set the banner to "1.2 (deployed …)", and run `npm run test:rules:ministers` and `npm run test:rules`.
3. `firebase deploy --only firestore:rules`. Keep the previous `firestore.rules` for rollback (redeploying it restores today's behaviour immediately).
