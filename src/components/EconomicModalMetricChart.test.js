import fs from 'fs';
import path from 'path';

// Territorial unemployment is a seasonally adjusted THREE-MONTH MOVING AVERAGE (Statistics Canada 14-10-0292-01).
// The "CA Average" stored next to it is the MONTHLY Canada rate, so the two are not comparable and the chart must not
// plot them side by side. Provincial (monthly) and annual charts keep the comparison bar.
// Static check on purpose: Recharts renders nothing useful at jsdom's zero size.

const src = fs.readFileSync(path.join(__dirname, 'EconomicModalMetricChart.jsx'), 'utf8').replace(/\r\n/g, '\n');
const block = src.slice(src.indexOf("chartKey === 'unemployment'"), src.indexOf("chartKey === 'gdp'"));

describe('unemployment chart: rolling 3-month series has no Canada comparison bar', () => {
  test('the bar keys are cut to the jurisdiction only for rolling_3_month period series', () => {
    expect(block).toMatch(
      /const unempBarKeys = unempChartUsesPeriod && unempFrequency === 'rolling_3_month' \? unempKeys\.slice\(0, 1\) : unempKeys;/
    );
  });
  test('bars and legend are driven by unempBarKeys, never by the full key list', () => {
    expect(block).toMatch(/unempBarKeys\.length > 1/);
    expect(block).toMatch(/dataKey=\{unempBarKeys\[0\]\}/);
    expect(block).toMatch(/dataKey=\{unempBarKeys\[1\]\}/);
    expect(block).not.toMatch(/dataKey=\{unempKeys\[/);
    expect(block).not.toMatch(/unempKeys\.length > 1/);
  });
  test('monthly provincial and annual charts are unchanged: any other frequency keeps all keys', () => {
    // the only branch that slices is the rolling_3_month one
    expect((block.match(/unempKeys\.slice\(/g) || []).length).toBe(1);
    expect(block).toMatch(/: unempKeys;/);
    expect(block).toMatch(/Monthly unemployment rate \(%\) — official series/);
    expect(block).toMatch(/Annual rate \(%\) vs/);
  });
  test('the rolling description stays accurate', () => {
    expect(block).toMatch(/Rolling 3-month unemployment rate \(%\)/);
  });
});
