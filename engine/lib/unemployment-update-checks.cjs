/**
 * Pure checks for the scheduled unemployment refresh (engine/canada-unemployment-batch-write.cjs --scheduled).
 * No database, network or file access here: everything takes plain objects and returns plain objects.
 *
 * Provincial series (Statistics Canada Table 14-10-0287-01) are MONTHLY rates. Territorial series (Table 14-10-0292-01)
 * are seasonally adjusted THREE-MONTH MOVING AVERAGES. The two shapes are kept strictly apart: each has its own series
 * field, frequency value, source table and wording, and a document is refused if it mixes them.
 */

'use strict';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EXPECTED_POINTS = 24;

const SHAPES = {
  provincial: {
    kind: 'provincial',
    frequency: 'monthly',
    seriesField: 'unemployment_series_monthly',
    otherSeriesField: 'unemployment_series_rolling_3_month',
    table: '14-10-0287-01',
    pid: '1410028701',
    warnJump: 2,
  },
  territorial: {
    kind: 'territorial',
    frequency: 'rolling_3_month',
    seriesField: 'unemployment_series_rolling_3_month',
    otherSeriesField: 'unemployment_series_monthly',
    table: '14-10-0292-01',
    pid: '1410029201',
    warnJump: 4,
  },
};

const NAMES = {
  'CA-AB': 'Alberta', 'CA-BC': 'British Columbia', 'CA-MB': 'Manitoba', 'CA-NB': 'New Brunswick',
  'CA-NL': 'Newfoundland and Labrador', 'CA-NS': 'Nova Scotia', 'CA-NT': 'Northwest Territories', 'CA-NU': 'Nunavut',
  'CA-ON': 'Ontario', 'CA-PE': 'Prince Edward Island', 'CA-QC': 'Quebec', 'CA-SK': 'Saskatchewan', 'CA-YT': 'Yukon',
};

/** Which shape a jurisdiction uses is decided by its table, never by guesswork. */
function shapeFor(entry) {
  if (entry.table === SHAPES.territorial.table) return SHAPES.territorial;
  if (entry.table === SHAPES.provincial.table) return SHAPES.provincial;
  throw new Error(`${entry.id}: unsupported Statistics Canada table "${entry.table}"`);
}

const monthIndex = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return Number(m[1]) * 12 + (Number(m[2]) - 1);
};
const labelFor = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period));
  return m ? `${MONTH_LABELS[Number(m[2]) - 1]} ${m[1]}` : null;
};

/**
 * Structural and range validation of a freshly built document. `errors` block the write; `warnings` are reported only.
 * @param {{ id: string, table: string }} entry
 * @param {object} doc builder output
 * @param {{ now?: Date }} [opts]
 */
function validateUnemploymentDoc(entry, doc, { now = new Date() } = {}) {
  const errors = [];
  const warnings = [];
  const shape = shapeFor(entry);
  const name = NAMES[entry.id];
  if (!name) errors.push(`no expected jurisdiction name for ${entry.id}`);
  if (!doc || typeof doc !== 'object') return { errors: ['the builder returned no document'], warnings, shape };

  if (doc.jurisdiction_id !== entry.id) errors.push(`document declares jurisdiction "${doc.jurisdiction_id}", expected "${entry.id}"`);
  if (doc.unemployment_frequency !== shape.frequency) errors.push(`unemployment_frequency is "${doc.unemployment_frequency}", expected "${shape.frequency}" (${shape.kind})`);
  if (doc[shape.otherSeriesField] != null) errors.push(`the ${shape.kind} document must not carry ${shape.otherSeriesField}`);

  const source = String(doc.unemployment_source || '');
  if (!source.includes(shape.table)) errors.push(`unemployment_source does not name Table ${shape.table}`);
  if (!String(doc.unemployment_source_url || '').includes(`pid=${shape.pid}`)) errors.push(`unemployment_source_url does not point to table ${shape.pid}`);
  const period = String(doc.unemployment_reporting_period || '');
  if (shape.kind === 'territorial') {
    if (!/three-month moving average/i.test(source)) errors.push('territorial source text must say "three-month moving average"');
    if (!/three-month moving average/i.test(period) || /^\s*monthly/i.test(period)) errors.push('territorial reporting period must describe a three-month moving average and not begin "Monthly"');
  } else if (/three-month|rolling|moving average/i.test(`${source} ${period}`)) {
    errors.push('provincial text must not describe a moving average (provinces are monthly rates)');
  }

  const series = doc[shape.seriesField];
  if (!Array.isArray(series)) {
    errors.push(`${shape.seriesField} is missing`);
    return { errors, warnings, shape };
  }
  if (series.length !== EXPECTED_POINTS) errors.push(`${series.length} points, expected ${EXPECTED_POINTS}`);

  let prevIdx = null;
  series.forEach((p, i) => {
    const idx = monthIndex(p && p.period);
    if (idx == null) { errors.push(`point ${i}: bad period "${p && p.period}"`); return; }
    if (prevIdx != null && idx !== prevIdx + 1) errors.push(`point ${i}: periods are not consecutive months (${p.period})`);
    prevIdx = idx;
    if (p.period_label !== labelFor(p.period)) errors.push(`point ${i}: period_label "${p.period_label}" does not match ${p.period}`);
    for (const k of ['jurisdiction', 'national_average']) {
      const v = p[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 40) errors.push(`point ${i}: ${k} "${v}" is not a rate between 0 and 40`);
    }
    if (name && p[name] !== p.jurisdiction) errors.push(`point ${i}: the "${name}" value does not equal the jurisdiction value`);
    if (p['CA Average'] !== p.national_average) errors.push(`point ${i}: "CA Average" does not equal national_average`);
  });

  const last = series[series.length - 1];
  if (last) {
    if (doc.unemployment_latest_rate !== last.jurisdiction) errors.push('unemployment_latest_rate does not equal the last point');
    if (doc.unemployment_latest_period !== last.period_label) errors.push('unemployment_latest_period does not equal the last point label');
    const lastIdx = monthIndex(last.period);
    const nowIdx = now.getUTCFullYear() * 12 + now.getUTCMonth();
    if (lastIdx != null && lastIdx > nowIdx) errors.push(`the latest period ${last.period} is in the future`);
    if (lastIdx != null && nowIdx - lastIdx > 4) warnings.push(`the latest period ${last.period} is more than 4 months old`);
    const prev = series[series.length - 2];
    if (prev && typeof prev.jurisdiction === 'number' && typeof last.jurisdiction === 'number') {
      const jump = Math.round(Math.abs(last.jurisdiction - prev.jurisdiction) * 10) / 10;
      if (jump > shape.warnJump) warnings.push(`large one-period change: ${prev.jurisdiction}% to ${last.jurisdiction}% (${jump} points)`);
    }
  }

  const annual = doc.unemployment_rate;
  if (!Array.isArray(annual) || !annual.length || !annual.every((a) => a && a.year && typeof a[name] === 'number')) {
    errors.push('unemployment_rate (yearly values) is missing or malformed');
  }
  return { errors, warnings, shape };
}

/**
 * Decide what to do by comparing the stored document with the freshly built one.
 *   write_newer      the new series ends in a later month
 *   write_revised    same last month, but at least one value differs (Statistics Canada revision)
 *   skip_unchanged   identical: nothing is written
 *   refuse_*         the stored document is not a usable baseline, or the new data is OLDER than what is stored
 */
function compareWithExisting(existing, doc, shape) {
  const stored = existing && existing[shape.seriesField];
  if (existing && existing.unemployment_frequency !== shape.frequency) {
    return { decision: 'refuse_mismatch', reason: `the stored document has unemployment_frequency "${existing.unemployment_frequency}", expected "${shape.frequency}" (${shape.kind}); refusing to mix the two`, changedPoints: 0 };
  }
  if (!Array.isArray(stored) || !stored.length) {
    return { decision: 'refuse_no_baseline', reason: `the stored document has no ${shape.seriesField}; the first write for a jurisdiction is a manual, verified write`, changedPoints: 0 };
  }
  const fresh = doc[shape.seriesField];
  const oldLast = stored[stored.length - 1].period;
  const newLast = fresh[fresh.length - 1].period;
  const previous = { period: oldLast, label: existing.unemployment_latest_period || labelFor(oldLast), rate: existing.unemployment_latest_rate ?? null };
  if (newLast > oldLast) return { decision: 'write_newer', previous, changedPoints: null };
  if (newLast < oldLast) {
    return { decision: 'refuse_older', reason: `the new data ends ${newLast}, older than the stored ${oldLast}; keeping the stored document`, previous, changedPoints: 0 };
  }
  const byPeriod = new Map(stored.map((p) => [p.period, p]));
  let changed = 0;
  for (const p of fresh) {
    const o = byPeriod.get(p.period);
    if (!o || o.jurisdiction !== p.jurisdiction || o.national_average !== p.national_average) changed += 1;
  }
  if (stored.length !== fresh.length) changed += Math.abs(stored.length - fresh.length);
  return { decision: changed ? 'write_revised' : 'skip_unchanged', previous, changedPoints: changed };
}

/**
 * The fields a scheduled refresh may write: the unemployment_* fields only (plus jurisdiction_id). It never touches
 * cv_data_id, verification_status, licence_note, reporting_period or data_status, so a refresh cannot overwrite the
 * verification metadata of the original verified write, or the other datasets that share a document (Ontario).
 */
function unemploymentFieldsOnly(doc) {
  const out = { jurisdiction_id: doc.jurisdiction_id };
  for (const [k, v] of Object.entries(doc)) if (k.startsWith('unemployment_') && v !== undefined) out[k] = v;
  return out;
}

/** Provenance for a scheduled write (no credentials, no user names). */
function buildDataRefresh({ decision, previous, latestPeriod, shape, refreshedAt, env = process.env }) {
  const event = env.GITHUB_EVENT_NAME;
  const out = {
    mode: event === 'schedule' ? 'scheduled' : event === 'workflow_dispatch' ? 'manual_dispatch' : 'script',
    refreshed_at: refreshedAt,
    decision,
    source_table: shape.table,
    measure: shape.kind === 'territorial' ? 'three-month moving average (seasonally adjusted)' : 'monthly rate (seasonally adjusted)',
    latest_period: latestPeriod,
    previous_latest_period: (previous && previous.label) || null,
  };
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) {
    out.workflow_run_id = String(env.GITHUB_RUN_ID);
    if (env.GITHUB_RUN_ATTEMPT) out.workflow_run_attempt = String(env.GITHUB_RUN_ATTEMPT);
    out.workflow_run_url = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  }
  return out;
}

/** Markdown for the GitHub Actions job summary and the downloadable report. */
function renderSummaryMarkdown(report) {
  const s = report.summary;
  const lines = [
    `## Canadian unemployment update: ${report.run_type === 'SCHEDULED_CHECK' ? 'check only (nothing written)' : 'write run'}`,
    '',
    `Started ${report.started_at} · project \`${report.firebase_project || 'n/a'}\` · ${s.total_attempted} jurisdictions`,
    '',
    `Written **${s.written}** · would write **${s.would_write}** · unchanged **${s.skipped_unchanged}** · failed **${s.failed}** · warnings **${s.warnings_total}**`,
    '',
    '| Jurisdiction | Measure | Result | Latest | Previous | Notes |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of report.datasets) {
    const result = r.status === 'DRY_RUN' ? `would write (${r.decision})` : r.status === 'WRITTEN' ? `written (${r.decision})` : r.status === 'SKIPPED' ? 'unchanged' : `FAILED`;
    const latest = r.latest_rate != null ? `${r.latest_rate}% (${r.latest_period})` : '';
    const prev = r.previous_latest_rate != null ? `${r.previous_latest_rate}% (${r.previous_latest_period})` : '';
    const notes = [r.error, ...(r.validation?.warnings || []), ...(r.warnings || [])].filter(Boolean).join('; ').replace(/\|/g, '/');
    lines.push(`| ${r.jurisdiction_id} | ${r.kind} | ${result} | ${latest} | ${prev} | ${notes} |`);
  }
  if (s.failed) lines.push('', '**Failed jurisdictions keep their last good Firestore data.** See the run report artifact for details.');
  return `${lines.join('\n')}\n`;
}

module.exports = { SHAPES, NAMES, EXPECTED_POINTS, shapeFor, labelFor, validateUnemploymentDoc, compareWithExisting, unemploymentFieldsOnly, buildDataRefresh, renderSummaryMarkdown };
