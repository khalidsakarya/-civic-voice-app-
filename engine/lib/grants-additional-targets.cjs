/**
 * Target definitions for the scheduled refresh of the Alberta, British Columbia and New Brunswick grants / payments
 * datasets (engine/canada-grants-additional-update.cjs), plus the pieces they share with the manual write scripts:
 *
 *   - the label / licence / filter wording that engine/canada-{ab,bc,nb}-write-grants.cjs add to the builder output
 *     (kept here once and used by BOTH paths, so a scheduled refresh stores exactly the attribution the verified
 *     manual write did)
 *   - the pre-write guards those scripts apply
 *   - a bounded retry for transient download failures (the Alberta file is about 26 MB)
 *
 * Nothing here touches Firestore or the network by itself.
 */

'use strict';

const caAb = require('./subnational-transparency-ca-ab.cjs');
const caBc = require('./subnational-transparency-ca-bc.cjs');
const caNb = require('./subnational-transparency-ca-nb.cjs');

const AB_LABEL = 'Grants';
const PUBLIC_PAYMENTS_LABEL = 'Public Payments';

// Reviewer-approved exclusion list for BC (2026-08-23): accounting categories that are not real payees.
const BC_FORBIDDEN_AGGREGATE_NAMES = new Set(['PUBLIC DEBT SERVICING COSTS', 'REVENUE REFUNDS', 'MISCELLANEOUS']);

// ─── Wording added to the builder output (shared with the manual write scripts) ───────────────────────────────────────

function decorateAbDoc(doc) {
  doc.licence_note = `${doc.licence || 'Open Government Licence - Alberta'}. Attribution: "Government of Alberta — Grant payments disclosure."`;
  doc.modal_label = AB_LABEL;
  doc.filter_note =
    `Rows with no named recipient are excluded — these are Alberta's own privacy-protected program-level totals ` +
    `for individual assistance/benefit programs (e.g. AISH, income support, seniors benefits), not identifiable ` +
    `payees. ${doc.blank_recipient_rows_excluded || 0} of ${doc.total_rows_in_source || 0} source rows excluded on this basis.`;
  return doc;
}

function decorateBcDoc(doc) {
  doc.licence_note = `${doc.licence || 'Open Government Licence - British Columbia'}. Attribution: "Government of British Columbia — ${doc.data_source ? doc.data_source.split(' — ')[0].replace('Government of British Columbia — ', '') : 'CRF Detailed Schedules of Payments - Other Supplier Payments'}."`;
  doc.modal_label = PUBLIC_PAYMENTS_LABEL;
  doc.filter_note =
    'Reviewer-approved filter (2026-08-23): excludes accounting-category aggregate rows that are not real ' +
    'recipients/payees — "PUBLIC DEBT SERVICING COSTS", "REVENUE REFUNDS", "MISCELLANEOUS". ' +
    `${doc.aggregate_rows_excluded_count || 0} row(s) excluded from this fetch: ${(doc.aggregate_rows_excluded || []).join(', ') || 'none present in this fetch'}.`;
  return doc;
}

function decorateNbDoc(doc) {
  doc.licence_note = 'Government of New Brunswick Open Data Licence. Source: New Brunswick Combined Supplier and Grant Payments (gnb.socrata.com).';
  doc.modal_label = PUBLIC_PAYMENTS_LABEL;
  return doc;
}

// ─── Pre-write guards (counts only; record contents are never quoted) ────────────────────────────────────────────────

/** Alberta: every record must have a recipient and a valid installment count, or the aggregation did not run. */
function assertAbAggregation(doc) {
  const malformed = (doc.records || []).filter((r) => !r.recipientName || !Number.isFinite(r.installmentCount) || r.installmentCount < 1);
  if (malformed.length) throw new Error(`Refusing to write: ${malformed.length} record(s) missing a recipient name or a valid installmentCount; aggregation may not have run correctly.`);
}

/** BC: no reviewer-excluded accounting aggregate may appear among the stored records. */
function assertBcNoAggregates(doc) {
  const violators = (doc.records || []).filter((r) => BC_FORBIDDEN_AGGREGATE_NAMES.has(String(r.recipientName || '').trim().toUpperCase()));
  if (violators.length) throw new Error(`Refusing to write: ${violators.length} accounting-aggregate row(s) present in the top records despite the exclusion filter.`);
}

// ─── Bounded retry for transient failures ────────────────────────────────────────────────────────────────────────────

function isTransientError(err) {
  const code = String((err && (err.code || (err.cause && err.cause.code))) || '');
  if (/^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_)/.test(code)) return true;
  const msg = String((err && err.message) || err);
  return /\bterminated\b|socket hang up|\btimeout\b|timed out|other side closed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|HTTP (429|500|502|503|504)\b/i.test(msg);
}

/**
 * Runs fn up to `attempts` times, retrying only transient errors (network drops, timeouts, HTTP 429/5xx), with a short
 * pause between attempts. Validation, schema and guard errors are never retried. Bounded: at most `attempts` calls.
 */
async function retryTransient(fn, { attempts = 3, delaysMs = [2000, 6000], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), isTransient = isTransientError, onRetry = null } = {}) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return await fn(i);
    } catch (err) {
      if (!isTransient(err)) throw err;
      if (i >= attempts) {
        const e = new Error(`${err.message || err} (transient failure, gave up after ${attempts} attempts)`);
        e.cause = err;
        throw e;
      }
      if (onRetry) onRetry(i, err);
      // eslint-disable-next-line no-await-in-loop
      await sleep(delaysMs[Math.min(i - 1, delaysMs.length - 1)]);
    }
  }
  return undefined; // unreachable
}

const withRetry = (name, fn) => () => retryTransient(fn, {
  attempts: 3,
  onRetry: (i, err) => console.log(`[${name}] transient failure on attempt ${i} (${String(err.message || err).slice(0, 120)}); retrying`),
});

// ─── Targets (same shape as the NS / QC targets in engine/canada-{ns,qc}-write-grants.cjs) ─────────────────────────────

const TARGETS = [
  {
    scriptName: 'canada-ab-write-grants',
    jurisdictionId: 'CA-AB',
    datasetId: 'CV-DATA-AB-003',
    label: AB_LABEL,
    level: null, // AB, BC and NB are labelled through modal_label only (no ui_* fields)
    extraRecordKeys: ['installmentCount'],
    build: withRetry('canada-ab-write-grants', async () => { const d = await caAb.buildGrants(); assertAbAggregation(d); return decorateAbDoc(d); }),
  },
  {
    scriptName: 'canada-bc-write-grants',
    jurisdictionId: 'CA-BC',
    datasetId: 'CV-DATA-BC-003',
    label: PUBLIC_PAYMENTS_LABEL,
    level: null,
    build: withRetry('canada-bc-write-grants', async () => { const d = await caBc.buildGrants(); assertBcNoAggregates(d); return decorateBcDoc(d); }),
  },
  {
    scriptName: 'canada-nb-write-grants',
    jurisdictionId: 'CA-NB',
    datasetId: 'CV-DATA-NB-003',
    label: PUBLIC_PAYMENTS_LABEL,
    level: null,
    build: withRetry('canada-nb-write-grants', async () => decorateNbDoc(await caNb.buildGrants())),
  },
];

module.exports = { AB_LABEL, PUBLIC_PAYMENTS_LABEL, BC_FORBIDDEN_AGGREGATE_NAMES, decorateAbDoc, decorateBcDoc, decorateNbDoc, assertAbAggregation, assertBcNoAggregates, isTransientError, retryTransient, withRetry, TARGETS };
