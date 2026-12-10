# Government Statistics (Canada): official Statistics Canada indicators

The Canadian Government Statistics page (Federal hub → Government Stats) shows national indicators for Canada as a whole,
from Statistics Canada. Each card shows:

- the latest published value, with its unit;
- its own reference period;
- its status (preliminary or revised, where Statistics Canada says so);
- its release date and publication frequency;
- a link to its source table, and the table's notes.

Small charts are drawn only from stored published values, and only when there are at least three.

**Sources.**
- The national unemployment rate: its own verified record, `social_stats/CA_unemploymentRate` (table 14-10-0287-01). It
  is updated by `engine/canada-federal-unemployment-update.cjs` and is unchanged by this work. See
  `docs/federal-unemployment-update.md`.
- 14 further indicators: one document, `federal_departments/ca-federal-statistics`. Register entry: SRC-FED-016.

Licence: Statistics Canada Open Licence (https://www.statcan.gc.ca/en/terms-conditions/open-licence).

**Code.**

| Part | File |
|---|---|
| Indicator list, source checks and builder | `engine/lib/canada-federal-statistics.cjs` |
| Guarded updater | `engine/canada-federal-statistics-update.cjs` |
| Disabled workflow | `.github/workflows/canada-federal-statistics-update.yml` |
| Engine tests | `engine/test-federal-statistics-update.cjs` |
| App helpers | `src/utils/canadianStatistics.js` |
| App page | `src/components/CaGovernmentStats.jsx` |
| App tests | `src/utils/canadianStatistics.test.js` |
| Legacy cards (hidden for Canada) | `CA_QUARANTINE.governmentStatsLegacy` in `src/utils/caQuarantine.js` |

## The indicators

Each indicator is one Statistics Canada series, identified by table and coordinate. On every run the updater checks it
against the table metadata:

- the table title;
- that the table is current;
- the frequency;
- the member name at each position of the coordinate;
- the unit code;
- the scale of every value.

| Indicator | Table | Coordinate | Series | Reference period |
|---|---|---|---|---|
| Consumer prices (CPI), 12-month change | 18-10-0004-01 | 2.2 | Canada · All-items (index 2002 = 100) | Month |
| Real GDP, quarterly change | 36-10-0104-01 | 1.7.1.30 | Chained (2017) dollars percentage change · seasonally adjusted at annual rates · GDP at market prices | Quarter (not annualized) |
| Population | 17-10-0009-01 | 1 | Canada, quarterly estimates | Date (January 1, April 1, July 1, October 1) |
| Poverty rate (Market Basket Measure) | 11-10-0135-01 | 1.1.7.2 | All persons · Market basket measure, 2023 base · percentage of persons in low income | Year |
| Child poverty rate (Market Basket Measure) | 11-10-0135-01 | 1.2.7.2 | Persons under 18 years · same measure | Year |
| Income inequality (Gini coefficient) | 11-10-0134-01 | 1.3 | Adjusted after-tax income | Year |
| Crime Severity Index | 35-10-0026-01 | 1.1 | Canada · Crime severity index (2006 = 100) | Year |
| Homicide rate | 35-10-0068-01 | 1.2 | Homicide rates per 100,000 population | Year |
| Life expectancy at birth | 13-10-0114-01 | 1.1.1.8 | Three-year life tables · 0 years · both sexes · life expectancy (ex) | Three years (reference year 2022 = 2022 to 2024) |
| Adult obesity (measured) | 13-10-0373-01 | 1.2.1.5.1 | Canadian Health Measures Survey, measured BMI · Obese · both sexes · 18 to 79 · percent | Survey cycle (labelled by its last year) |
| New housing price index | 18-10-0205-01 | 1.1 | Canada · Total (house and land), December 2016 = 100 | Month |
| Emergency shelter beds | 14-10-0353-01 | 1.1.6.2 | Emergency shelter · total target population · number of beds | Year |
| Adults with a tertiary education | 37-10-0130-01 | 2.6.1.1 | Canada · Tertiary education · 25 to 64 · total gender (Labour Force Survey, January to December average) | Year |
| Immigrants (new permanent residents) | 17-10-0008-01 | 1.3 | Canada · Immigrants | July 1 to June 30 |

**Wording rules.**
- **Derived value:** the CPI card is the only derived value. It shows the 12-month change of the all-items index,
  rounded half-up to one decimal as in Statistics Canada's releases, and the published index values it comes from. It
  matched The Daily for every month from October 2025 to October 2026.
- **Poverty:** uses the official Market Basket Measure (2023 base), Canada's Official Poverty Line. It is never a low
  income measure or an OECD figure.
- **Obesity:** measured, never self-reported. The updater checks the table title.
- **Shelter beds:** a count of emergency shelter capacity, **not** a count of people experiencing homelessness.
- **Immigrants:** people granted permanent residence, counted over July 1 to June 30. Temporary residents are not
  included.

**Status.**
- Statistics Canada's preliminary and revised symbols are kept.
- Some tables name their preliminary periods only in a footnote, and the updater reads those footnotes:
  - population: "preliminary postcensal from July 1, 2026";
  - life tables: "2021/2023 and 2022/2024";
  - immigrants: "preliminary for 2025/2026".
- If any of these footnotes is reworded, the run stops (FAILED) for review.
- Quality letters (A to E) are stored. Values Statistics Canada marks too unreliable (F) or unavailable stop the run.

## Not included, and why

| Candidate | Reason |
|---|---|
| Average rent | No official national figure. Table 34-10-0133-01 (CMHC Rental Market Survey) has 247 areas and no Canada total. Table 46-10-0092-01 covers census metropolitan areas only and is experimental. |
| Housing starts | Table 34-10-0158-01 is CMHC data, provided under the CMHC Licence Agreement for the Use of Data, not the Statistics Canada Open Licence. Deferred until a CMHC licence review. |
| Bank of Canada policy rate, and other non-Statistics Canada providers | Deferred until after this first implementation, by decision of 2026-12-10. |

The legacy Canadian cards are hidden, not deleted:

- **Wrong:**
  - median home price (actually the new housing price index);
  - student debt (actually compulsory fees);
  - literacy (a duplicate of graduation);
  - CPI (actually CPIX);
  - poverty (an OECD 2020 figure);
  - mental health access (a mismatched OECD series).
- **Outdated or without an official Statistics Canada source:**
  - road fatalities (2020);
  - school funding (2023/24);
  - overdoses, hospital wait times and opioid hospitalizations;
  - minimum wage and the bank rate;
  - evictions and food banks (no source at all).

Their `social_stats` records stay in Firestore. The legacy collection-deleting uploader must never be run.

## Updater

- **Requests:** each run makes two Statistics Canada requests (the metadata of all 13 tables, then all 14 series) and
  one Firestore read.
- **All or nothing:** all indicators are rebuilt together. If any indicator cannot be read or fails a check, the run is
  FAILED and nothing is written. There are no partial updates.
- **Different release schedules:** CPI and new housing prices are monthly; GDP and population quarterly; the others
  yearly or occasional. One run picks up whichever changed.
  - The document is written only when its content hash changed.
  - The report lists the indicators that changed.
- **Blocked runs (BLOCKED, nothing written):**
  - the stored document was not written by this updater;
  - any indicator's latest reference period would go backwards.
- **Writes:** only `federal_departments/ca-federal-statistics`, after a local backup, in a transaction that re-checks the
  stored document. Nothing is ever deleted, and `social_stats` is not touched.

## Runbook

1. **Check** (read-only; one Firestore read):

   ```
   node engine/canada-federal-statistics-update.cjs --report-dir=<dir>
   ```

   The run writes these files to the report directory:
   - `federal-statistics-summary.md`, which includes the plan SHA-256 and a table of every indicator's latest period,
     value, status and release date;
   - `federal-statistics-report.json`;
   - `federal-statistics-proposed.json`.
2. **First import**, only after the hash is approved:

   ```
   node engine/canada-federal-statistics-update.cjs --write --approved-sha256=<approved hash>
   ```

   It creates the one document. It is refused when:
   - the hash differs;
   - a document with that id already exists and was not written by this updater.
3. **Later refreshes:** the workflow is disabled until the repository variable `CA_STATISTICS_AUTO_UPDATE_ENABLED` is
   `true`.
   - It is scheduled for weekdays at 14:15 UTC, after Statistics Canada's 8:30 a.m. Eastern releases.
   - Manual runs default to check.
   - The workflow never passes an approval hash, so it cannot make the first import.

**Reads in the app:** two documents per visit, each cached for 24 hours (`federal_statistics:CA:v1` and
`social_stats:CA_unemploymentRate:v1`). For Canada, the page no longer runs the 30-document `social_stats` query, nor the
`analytics_data`, `budget_data` or `government_stats` reads.

**Before the first import:** the page shows the unemployment card and says the other indicators are not available.
