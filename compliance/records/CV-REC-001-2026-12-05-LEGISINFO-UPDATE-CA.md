# CV-REC-001 — Change Record: LEGISinfo bills update (45th Parliament, 1st session)

| Field | Value |
|---|---|
| **Record ID** | CV-REC-001-2026-12-05-LEGISINFO-UPDATE-CA |
| **Status** | Completed and verified |
| **Owner** | Founder / Data Lead |
| **Source** | SRC-FED-008: LEGISinfo (CV-REG-001) |
| **Date** | 2026-12-05; written 03:25:02.890 to 03:25:04.193 UTC |
| **Firebase project** | `civic-voice-5ea94` (verified by the project guard) |
| **Detected by** | Weekly read-only freshness check (`engine/canada-federal-freshness-check.cjs`), first run 2026-12-05 |
| **Writer** | `engine/canada-legisinfo-write.cjs` (guarded; create plus merge; no deletes) |
| **Approved plan SHA-256** | `8ac79e8886e82ef2510ba6a539353dcbd7c93aaa00664f738ecc2351ad2e53f4` |
| **Plan evidence** | `compliance/records/evidence/CV-REC-001-2026-12-05-LEGISINFO-UPDATE-plan-manifest.txt`: 207 `{document id}:{fingerprint}` lines; its SHA-256 is the plan hash (same method as CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA, section 6) |
| **Previous record** | CV-REC-001-2026-12-01-LEGISINFO-IMPORT-CA (205 bills) |

## 1. Change
LEGISinfo data was retrieved at 2026-12-05 03:05:30 UTC.

| | Count | Documents |
|---|---|---|
| Created | 2 | C-300 (Outside the Order of Precedence), S-255 (At second reading in the Senate) |
| Updated (merge) | 16 | C-22, C-222, C-230, C-241, C-255, C-261, C-268, C-31, C-39, C-40, C-42, S-211, S-235, S-246, S-252, S-3: official status plus, where LEGISinfo changed them, latest stage, latest stage date and status category (e.g. C-230 and S-246 to Awaiting royal assent; C-255 and C-261 to Bill defeated) |
| Unchanged | 189 | — |
| Deleted | 0 | — |

The full before and after table is in the review of 2026-12-05.

## 2. Approval and pre-write checks
- Founder approval of this exact plan hash ("CIVIC VOICE CANADA — LEGISINFO PRODUCTION UPDATE APPROVED").
- Review: 0 rejected, 0 warnings, 0 id conflicts, 0 records removed from the source, 0 unexpected fields; 0 vote-id collisions.
- All 18 proposed statuses matched the live LEGISinfo records (checked 03:21 UTC).
- Immediately before writing:
  - the plan hash was recomputed and equalled the approved hash;
  - the dry run reported create 2, update 16, unchanged 189.

## 3. Result
Writer output: "Applied: 18 document(s) written. No document was deleted." Executed once.

## 4. Verification (read-only, compared with a snapshot taken at 03:23:41 UTC before the write)
- The app's public query returns **207** official LEGISinfo bills, all field-for-field identical to the approved plan.
- The documents whose update time changed are **exactly the 18** approved; the other 189 official bills were not touched.
- **Legacy:** the 31 legacy bill documents (10 seeded and 21 legacy) are present with unchanged update times.
- **Votes:** `vote_counts` (`ca-mp:ziad_aboultaif`, `ca-pm`) and all 15 `citizen_votes` records are unchanged.
- Status categories after the update: 97 in progress, 34 royal assent, 58 outside the order of precedence, 18 ended.
- **Production app:** after clearing its cache, it showed "207 bills (45th Parliament)"; C-300, S-255, C-230 and C-255 were displayed with their new statuses. Browsers that cached the list in the previous 6 hours showed 205 until the cache expired.

## 5. Reuse terms
Unchanged: see CV-REG-001, SRC-FED-008 (reuse clarification pending).
