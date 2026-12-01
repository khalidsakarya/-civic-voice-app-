/**
 * Pure checks for the scheduled grants / transfers refresh (engine/canada-grants-scheduled-update.cjs).
 * No database, network or file access: plain objects in, plain objects out.
 *
 * Two datasets, two meanings, never mixed:
 *   CA-NS  "Agriculture Funding"  named recipients, Department of Agriculture only
 *   CA-QC  "Government Transfer Spending by Program"  program / category level, NEVER named recipients
 * The rules below pin each dataset's label, data level, source host, licence and wording, and a document that does not
 * match its own rule is refused.
 */

'use strict';

const RULES = {
  'CA-NS': {
    jurisdictionId: 'CA-NS',
    label: 'Agriculture Funding',
    level: 'named_recipients',
    recipientColumn: 'Recipient',
    tileLabel: null,
    typeLabel: 'Funding',
    dept: 'Agriculture',
    purposePrefix: null,
    host: /(^|\.)data\.novascotia\.ca$/,
    licence: /Nova Scotia Open Government Licence/,
    scope: [/Department of Agriculture funding programs only/, /not a list of all provincial grants/i],
    minRecords: 50,
    maxRecords: 100,
    minTotalInSource: 200,
    totalField: 'total_raw_fiscal_year',
    totalBounds: [1e6, 1e8],
    sameFyBand: [0.5, 2],
    newFyBand: [0.2, 5], // year-to-year Agriculture funding legitimately varies a lot (about $4M to $16M so far)
    newFyWarnBand: [0.5, 2],
    maxExcludedShare: 0.1,
    dataKeys: ['fiscal_year', 'records', 'records_stored', 'total_in_source', 'total_raw_top100', 'total_raw_fiscal_year', 'rows_in_fiscal_year'],
  },
  'CA-QC': {
    jurisdictionId: 'CA-QC',
    label: 'Government Transfer Spending by Program',
    level: 'program_category',
    recipientColumn: 'Program',
    tileLabel: 'Transfer Spending',
    typeLabel: 'Program',
    dept: null,
    purposePrefix: 'Largest beneficiary category: ',
    host: /(^|\.)donneesquebec\.ca$/,
    licence: /CC-BY/,
    scope: [/not named recipients/],
    minRecords: 40,
    maxRecords: 100,
    minTotalInSource: 40,
    totalField: 'total_raw_actual_transfers',
    totalBounds: [5e10, 3e11],
    sameFyBand: [0.9, 1.1],
    newFyBand: [0.5, 2],
    newFyWarnBand: [0.85, 1.15],
    maxExcludedShare: 1,
    dataKeys: ['fiscal_year', 'records', 'records_stored', 'total_in_source', 'total_raw_top100', 'total_raw_actual_transfers', 'total_raw_budget_transfers', 'actual_result_rows', 'budget_rows'],
  },
};

const fyStart = (fy) => {
  const m = /^(\d{4})-(\d{4})$/.exec(String(fy || ''));
  return m && Number(m[2]) === Number(m[1]) + 1 ? Number(m[1]) : null;
};
const hostOf = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.hostname : null; } catch (_) { return null; } };
const sameJson = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

/**
 * Structural, label, source and amount validation of a freshly built (and already stripped) document.
 * `errors` block the write; `warnings` are only reported.
 * @param {object} rule one entry of RULES
 */
function validateGrantsDoc(rule, doc, { now = new Date() } = {}) {
  const errors = [];
  const warnings = [];
  if (!rule) return { errors: ['no rule for this jurisdiction'], warnings };
  if (!doc || typeof doc !== 'object') return { errors: ['the builder returned no document'], warnings };

  if (doc.jurisdiction_id !== rule.jurisdictionId) errors.push(`document declares jurisdiction "${doc.jurisdiction_id}", expected "${rule.jurisdictionId}"`);
  if (doc.modal_label !== rule.label || doc.ui_modal_title !== rule.label) errors.push(`label is "${doc.modal_label}", expected "${rule.label}"`);
  if (doc.ui_data_level !== rule.level) errors.push(`ui_data_level is "${doc.ui_data_level}", expected "${rule.level}"`);
  if (doc.ui_recipient_column !== rule.recipientColumn) errors.push(`ui_recipient_column is "${doc.ui_recipient_column}", expected "${rule.recipientColumn}"`);
  if ((doc.ui_tile_label || null) !== rule.tileLabel) errors.push(`ui_tile_label is "${doc.ui_tile_label || ''}", expected "${rule.tileLabel || ''}"`);
  const note = String(doc.ui_scope_note || '');
  for (const re of rule.scope) if (!re.test(note)) errors.push(`ui_scope_note does not contain the required wording ${re}`);

  const start = fyStart(doc.fiscal_year);
  if (start == null) errors.push(`fiscal_year "${doc.fiscal_year}" is not of the form YYYY-YYYY with consecutive years`);
  else if (start > now.getUTCFullYear()) errors.push(`fiscal_year ${doc.fiscal_year} is in the future`);
  if (start != null && !String(doc.reporting_period || '').includes(doc.fiscal_year)) errors.push('reporting_period does not state the fiscal year');

  for (const k of ['source_url', 'resource_url']) {
    const h = hostOf(doc[k]);
    if (!h || !rule.host.test(h)) errors.push(`${k} "${doc[k]}" is not an https URL on the expected official host`);
  }
  if (!rule.licence.test(String(doc.licence || ''))) errors.push(`licence "${doc.licence}" is not the expected licence`);
  if (!doc.licence_note || !doc.data_source) errors.push('licence_note or data_source is missing');

  const recs = Array.isArray(doc.records) ? doc.records : [];
  if (doc.records_stored !== recs.length) errors.push(`records_stored ${doc.records_stored} does not equal the ${recs.length} records`);
  if (recs.length < rule.minRecords || recs.length > rule.maxRecords) errors.push(`${recs.length} records, expected ${rule.minRecords} to ${rule.maxRecords}`);
  if (!Number.isFinite(doc.total_in_source) || doc.total_in_source < recs.length || doc.total_in_source < rule.minTotalInSource) {
    errors.push(`total_in_source ${doc.total_in_source} is below the minimum ${rule.minTotalInSource} or the stored count`);
  }

  const seen = new Set();
  let sum = 0;
  recs.forEach((r, i) => {
    const tag = `record ${i}`;
    if (typeof r.recipientName !== 'string' || !r.recipientName.trim() || r.recipientName.length > 250) errors.push(`${tag}: bad name`);
    if (r.typeLabel !== rule.typeLabel) errors.push(`${tag}: type "${r.typeLabel}", expected "${rule.typeLabel}"`);
    if (rule.dept ? r.dept !== rule.dept : !r.dept) errors.push(`${tag}: department "${r.dept}"`);
    if (!Number.isFinite(r.rawAmount) || r.rawAmount <= 0) errors.push(`${tag}: amount "${r.rawAmount}" is not a positive number`);
    else sum += r.rawAmount;
    if (typeof r.fmtAmount !== 'string' || !r.fmtAmount) errors.push(`${tag}: missing formatted amount`);
    if (r.date !== doc.fiscal_year) errors.push(`${tag}: date "${r.date}" is not the fiscal year`);
    if (!r.purpose || (rule.purposePrefix && !String(r.purpose).startsWith(rule.purposePrefix))) errors.push(`${tag}: purpose is not in the expected form`);
    const key = `${r.recipientName}|${r.dept}|${r.purpose}`;
    if (seen.has(key)) errors.push(`${tag}: duplicate entry`);
    seen.add(key);
    if (i > 0 && recs[i - 1].rawAmount < r.rawAmount) errors.push(`${tag}: not sorted by amount, descending`);
  });
  if (recs.length && Math.abs(sum - doc.total_raw_top100) > Math.max(1, recs.length)) errors.push(`total_raw_top100 ${doc.total_raw_top100} does not match the records (${Math.round(sum)})`);

  const total = doc[rule.totalField];
  if (!Number.isFinite(total) || total < rule.totalBounds[0] || total > rule.totalBounds[1]) errors.push(`${rule.totalField} ${total} is outside the plausible range ${rule.totalBounds.join(' to ')}`);

  if (rule.level === 'named_recipients') {
    if (Number.isFinite(total) && total + 1 < doc.total_raw_top100) errors.push('the fiscal-year total is smaller than the top-100 total');
    const excluded = (doc.blank_recipient_rows_excluded || 0) + (doc.non_positive_rows_excluded || 0);
    if (doc.rows_in_fiscal_year > 0 && excluded / doc.rows_in_fiscal_year > rule.maxExcludedShare) errors.push(`${excluded} of ${doc.rows_in_fiscal_year} source rows were unusable (more than ${rule.maxExcludedShare * 100}%)`);
    if (!(doc.rows_in_fiscal_year >= doc.total_in_source)) errors.push('rows_in_fiscal_year is smaller than the number of entries');
  } else {
    const budget = doc.total_raw_budget_transfers;
    if (!(budget > 0)) errors.push('budget total is missing, so the actual-results total cannot be reconciled');
    else {
      const gap = Math.abs(total - budget) / budget;
      if (gap > 0.15) errors.push(`actual transfers ${total} and budget ${budget} differ by ${(gap * 100).toFixed(1)}% (limit 15%)`);
      else if (gap > 0.05) warnings.push(`actual transfers and budget differ by ${(gap * 100).toFixed(1)}%`);
    }
    if (!(doc.actual_result_rows > 0)) errors.push('no actual-results rows in the source');
  }
  return { errors, warnings };
}

/**
 * Decide what to do by comparing the stored document with the freshly built one.
 *   write_newer_fiscal_year   a later fiscal year that looks complete (within the plausible band of the stored year)
 *   write_revised             same fiscal year, at least one data field differs
 *   skip_unchanged            identical data: nothing is written
 *   refuse_*                  suspicious, incomplete, older, mismatched or missing baseline: the stored snapshot is kept
 */
function compareGrantsWithExisting(rule, existing, doc) {
  const out = { decision: null, reason: null, changedFields: [], ratio: null, previous: null, warnings: [] };
  const refuse = (decision, reason) => Object.assign(out, { decision, reason });
  if (!existing) return refuse('refuse_no_baseline', 'the target document does not exist; the first write for a dataset is a manual, verified write');
  if (existing.ui_data_level !== rule.level || existing.modal_label !== rule.label) {
    return refuse('refuse_mismatch', `the stored document is labelled "${existing.modal_label}" / "${existing.ui_data_level}", expected "${rule.label}" / "${rule.level}"; refusing to mix the two datasets`);
  }
  const oldStart = fyStart(existing.fiscal_year);
  const newStart = fyStart(doc.fiscal_year);
  const oldTotal = existing[rule.totalField];
  if (oldStart == null || !(oldTotal > 0)) return refuse('refuse_no_baseline', 'the stored document has no usable fiscal year or total to compare with');
  out.previous = { fiscal_year: existing.fiscal_year, total: oldTotal, records_stored: existing.records_stored, total_in_source: existing.total_in_source };
  out.ratio = Math.round((doc[rule.totalField] / oldTotal) * 1000) / 1000;

  if (newStart < oldStart) return refuse('refuse_older', `the source's latest fiscal year ${doc.fiscal_year} is older than the stored ${existing.fiscal_year}; keeping the stored snapshot`);
  if (newStart > oldStart) {
    if (out.ratio < rule.newFyBand[0] || out.ratio > rule.newFyBand[1]) {
      return refuse('refuse_suspicious', `the new fiscal year ${doc.fiscal_year} total is ${out.ratio}x the stored ${existing.fiscal_year} (allowed ${rule.newFyBand.join(' to ')}x); it looks incomplete or wrong, so the stored snapshot is kept`);
    }
    if (out.ratio < rule.newFyWarnBand[0] || out.ratio > rule.newFyWarnBand[1]) out.warnings.push(`the new fiscal year total is ${out.ratio}x the previous year`);
    out.decision = 'write_newer_fiscal_year';
    return out;
  }
  // same fiscal year
  if (out.ratio < rule.sameFyBand[0] || out.ratio > rule.sameFyBand[1]) {
    return refuse('refuse_suspicious', `a revision of ${doc.fiscal_year} would change the total to ${out.ratio}x the stored value (allowed ${rule.sameFyBand.join(' to ')}x); the stored snapshot is kept`);
  }
  if (Number.isFinite(existing.total_in_source) && doc.total_in_source < existing.total_in_source * 0.5) {
    return refuse('refuse_incomplete', `the source now lists ${doc.total_in_source} entries, fewer than half of the stored ${existing.total_in_source}; it looks incomplete`);
  }
  if (Number.isFinite(existing.records_stored) && doc.records_stored < existing.records_stored * 0.5) {
    return refuse('refuse_incomplete', `${doc.records_stored} records, fewer than half of the stored ${existing.records_stored}`);
  }
  out.changedFields = rule.dataKeys.filter((k) => !sameJson(existing[k], doc[k]));
  out.decision = out.changedFields.length ? 'write_revised' : 'skip_unchanged';
  return out;
}

/** What a scheduled refresh stores: the built document minus the verification metadata of the original verified write. */
function grantsFieldsToStore(doc) {
  const out = { ...doc };
  delete out.verification_status;
  delete out.cv_data_id;
  return out;
}

/** Provenance for a scheduled write (no credentials, no user names). */
function buildGrantsDataRefresh({ decision, previous, doc, changedFields, refreshedAt, env = process.env }) {
  const event = env.GITHUB_EVENT_NAME;
  const out = {
    mode: event === 'schedule' ? 'scheduled' : event === 'workflow_dispatch' ? 'manual_dispatch' : 'script',
    refreshed_at: refreshedAt,
    decision,
    fiscal_year: doc.fiscal_year,
    previous_fiscal_year: (previous && previous.fiscal_year) || null,
    source_url: doc.source_url,
    resource_url: doc.resource_url,
    records_stored: doc.records_stored,
    total_in_source: doc.total_in_source,
  };
  if (changedFields && changedFields.length) out.changed_fields = changedFields;
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) {
    out.workflow_run_id = String(env.GITHUB_RUN_ID);
    if (env.GITHUB_RUN_ATTEMPT) out.workflow_run_attempt = String(env.GITHUB_RUN_ATTEMPT);
    out.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  }
  return out;
}

/** Markdown for the GitHub Actions job summary and the downloadable report. */
function renderGrantsSummaryMarkdown(report) {
  const s = report.summary;
  const lines = [
    `## Canadian grants and transfers update: ${report.run_type === 'SCHEDULED_CHECK' ? 'check only (nothing written)' : 'write run'}`,
    '',
    `Started ${report.started_at} · project \`${report.firebase_project || 'n/a'}\` · ${s.total_attempted} datasets`,
    '',
    `Written **${s.written}** · would write **${s.would_write}** · unchanged **${s.skipped_unchanged}** · failed **${s.failed}** · warnings **${s.warnings_total}**`,
    '',
    '| Dataset | Level | Result | Fiscal year | Stored | Records | Notes |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of report.datasets) {
    const result = r.status === 'DRY_RUN' ? `would write (${r.decision})` : r.status === 'WRITTEN' ? `written (${r.decision})` : r.status === 'SKIPPED' ? 'unchanged' : 'FAILED';
    const notes = [r.error, ...(r.validation?.warnings || []), ...(r.warnings || [])].filter(Boolean).join('; ').replace(/\|/g, '/');
    lines.push(`| ${r.jurisdiction_id} ${r.modal_label} | ${r.ui_data_level} | ${result} | ${r.fiscal_year || ''} | ${r.previous_fiscal_year || ''} | ${r.records_stored ?? ''} of ${r.total_in_source ?? ''} | ${notes} |`);
  }
  if (s.failed) lines.push('', '**Failed datasets keep their last good Firestore snapshot.** See the run report artifact for details.');
  return `${lines.join('\n')}\n`;
}

module.exports = { RULES, fyStart, validateGrantsDoc, compareGrantsWithExisting, grantsFieldsToStore, buildGrantsDataRefresh, renderGrantsSummaryMarkdown };
