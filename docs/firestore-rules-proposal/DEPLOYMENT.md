# Firestore rules: deployment decision package (prepared 2026-12-01; NOT deployed)

Nothing in this folder is deployed. `firebase.json` and `firestore.rules` are unchanged by this package, and no workflow deploys rules.

## 1. Deployed baseline (what is live now)
| | |
|---|---|
| Project | `civic-voice-5ea94` |
| Live ruleset id | `24324266-ee99-4cb6-ad17-eae344a4d843` (created 2026-08-16 02:56 UTC) |
| Read with | Admin SDK `securityRules().getFirestoreRuleset()` (read-only), 2026-12-01 |
| SHA-256 (line endings normalised to LF) | `b48fa9033ec99802057127b2049fd910eefa64ccb78ea885efc6d373bf9bc7d0` |
| Equals repo `firestore.rules` | yes, byte for byte after line-ending normalisation |
| Frozen copy (the rollback source) | `docs/firestore-rules-proposal/firestore.rules.baseline-deployed` |

## 2. The exact proposal
File: `docs/firestore-rules-proposal/firestore.rules.proposed` (SHA-256 normalised: `8f8b5eded8558a699fba5b04ec78db4ab69330939085ae8a12d27d920a3212ed`). It differs from the baseline in exactly these hunks (everything else is identical):

```diff
-// Version: 1.0 (draft — pending Firebase console deployment)
+// Version: 1.1 PROPOSAL (NOT DEPLOYED) — see docs/firestore-rules-proposal/README.md
+// Changes vs 1.0 are marked  PROPOSED (3 narrow changes: bills read, vote_counts write, citizen_votes create)
 
-    match /bills/{docId}                 { allow read: if true; allow write: if false; }
+    match /bills/{billId} {
+      allow get:  if !billId.matches('ca-bill-.*')
+                  && (resource.data.officialSource == 'legisinfo' || resource.data.jurisdiction != 'CA');
+      allow list: if resource.data.officialSource == 'legisinfo' || resource.data.jurisdiction != 'CA';
+      allow write: if false;
+    }
 
 citizen_votes (create):
                     && request.resource.data.country     is string
+                    && !request.resource.data.politicianId.matches('ca-bill:cabill.*');
 
 vote_counts:
       allow read:   if true;
-      allow create: if true;
-      allow update: if true;
+      allow create: if !docId.matches('ca-bill:cabill.*');
+      allow update: if !docId.matches('ca-bill:cabill.*');
       allow delete: if false;
```
(plus explanatory `// PROPOSED:` comments; see the file). Effect: the ten seeded `ca-bill-*` documents and the 21 legacy Canadian records become unreadable to clients (they are not deleted); US/UK/AU and the official bills are unchanged; no new `citizen_votes` or `vote_counts` writes for the seeded identifiers `ca-bill:cabill…`; all other collections and rules are untouched.

## 3. Readiness checks (all run 2026-12-01)
| Check | Result |
|---|---|
| 205 official bills imported and verified | yes (read-back: 205/205, 0 mismatches) |
| App's official-only query live in **both** Vercel projects | yes; both serve main `e79c83c` and list all 205 bills |
| Deployed ruleset equals the frozen baseline | yes (`check-rules-readiness.cjs --phase=pre --live-rules`) |
| 143 emulator tests, baseline vs proposal | 143 passed, 0 failed (`npm run test:rules`) |
| Every legitimate civic-voting / read flow identical under both | yes (included in the 143) |
| Live pre-deployment probe | 10/10 (205 official bills queryable; US/UK/AU queries OK; `vote_counts` start-up list OK; `citizen_votes` unreadable; 236 Canadian documents = 205 official + 31 preserved) |
| Seeded documents and votes preserved | yes; the rules hide, nothing deletes |
| Rollback tested | yes: the emulator suite loads both rulesets; rollback = redeploying the baseline file |
| Auto-deploy of rules anywhere | none (no workflow, no script) |

Known effects to accept before deploying: (a) visitors on old cached app copies would see no Canadian bills (the old query is refused); (b) the dev-only Firestore debug panel's unfiltered `bills` list is refused; (c) `canada-legisinfo-ingest.cjs` needs `--admin-read` for its comparison afterwards; (d) anyone can still vote on any *other* identifier (existing anonymous-voting design, unchanged).

## 4. How to deploy (when you decide to; each step is separate)
1. Pre-flight, read-only (must be 10/10): `node engine/check-rules-readiness.cjs --phase=pre --live-rules`
2. Promote the proposal in a PR: copy `firestore.rules.proposed` over `firestore.rules`, and change only the two banner lines (`// Version:` and `// Changes vs 1.0`) to `// Version: 1.1 (deployed <date>)`. CI plus `engine/test-rules-readiness.cjs` allow exactly this (banner lines only). Merging does **not** deploy.
3. Deploy: `firebase deploy --only firestore:rules --project civic-voice-5ea94`
4. Post-flight, read-only (must be all PASS): `node engine/check-rules-readiness.cjs --phase=post --live-rules`
5. Open the app in both production projects: Legislative Hub lists 205 bills, a US/UK/AU legislative page loads, voting on an MP still works (that one is a manual check with a real vote you choose to cast).

## 5. Rollback (any time, takes effect within about a minute)
```powershell
# restore exactly the ruleset that was live before the change
Copy-Item docs\firestore-rules-proposal\firestore.rules.baseline-deployed firestore.rules
firebase deploy --only firestore:rules --project civic-voice-5ea94
node engine/check-rules-readiness.cjs --phase=pre --live-rules      # back to baseline: 10/10
```
Alternative with no repo change: in the Firebase console, Firestore, Rules, open the rules history and republish ruleset `24324266-ee99-4cb6-ad17-eae344a4d843`. Rolling back loses nothing: the rules change no data.

## 6. Tooling in this package
- `engine/check-rules-readiness.cjs` (read-only pre/post probe; `--live-rules` also compares the deployed ruleset with the baseline/proposal), tested by `engine/test-rules-readiness.cjs` (hermetic; also asserts the proposal differs from the baseline only in the intended places).
- `engine/test-firestore-rules.cjs` (emulator, 143 checks) now takes its baseline from the frozen file, so it stays valid after promotion.
