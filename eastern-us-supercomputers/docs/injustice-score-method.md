# Cumulative impact score and tract layers: data inventory and method

The score was called the "injustice score" until Nov 27, 2026. It is now the **cumulative impact score**: a neutral name for a screening index, closer to the terms courts and agencies use.

Method decisions recorded Nov 11, 2026. Area: the 290 census tracts (2020 boundaries) in Shelby County, TN and DeSoto County, MS.
Exposure start dates differ by site: Colossus 1 (Memphis) mid-2024; xAI turbines in Southaven about Aug 2025.

## 1. What data exists, by layer

"Post" means a data year after the site's exposure start. Everything listed was fetched and checked unless marked otherwise.

| Layer | Best public source | Geography | Years (baseline → post) | Post-exposure data? | Notes |
|---|---|---|---|---|---|
| Asthma | CDC PLACES (BRFSS model) | Tract | 2018–2023 | **No** | Modeled, with confidence intervals. CDC: cannot detect local effects. 2018–21 carried from 2010 tracts (approx.). |
| Cancer | CDC PLACES | Tract | 2018–2023 | **No** | Definition changed in 2022 (adds melanoma): two separate series, never one trend. |
| COPD (added) | CDC PLACES | Tract | 2018–2023 | **No** | Same caveats as asthma. |
| ER visits (asthma) | CDC Tracking Network (TN hospital data) | Tract, Shelby only | 2012–16 … 2015–19 | **No** | No public data for DeSoto at any level. Newer data only via paid data-use agreements (TN, MS, HCUP). |
| Stand-in: school chronic absenteeism | TN Dept. of Education; MS Report Card | School points | TN 2018-19 → 2024-25; MS → 2025-26 | **Yes**, both sites | Weak, confounded proxy (asthma is one cause of absence among many). Only health-adjacent series that varies within a county after exposure. |
| Stand-in: respiratory deaths, preterm birth | CDC WONDER (provisional), MSDH, March of Dimes | County | → 2024 (MSDH, PeriStats); WONDER → 2025–26 (not yet pulled) | WONDER only | County-level: the same value for every tract, so county trend panel only, not in the tract score. WONDER county queries require accepting CDC's data-use agreement. |
| Race | ACS 5-year | Tract | 2017–21 … 2020–24 | Barely (2020–24 includes a few post months) | Shown, **not in the score**. |
| Income / poverty | ACS 5-year | Tract | 2017–21 … 2020–24 | Barely | Margins of error are large at tract level; shown with each value. |
| Air: modeled PM2.5, ozone | CDC/EPA downscaler | Tract | 2018–2022 | **No** | 2023 onward drawn as "no modeled estimate", never carried forward on the air layer itself. |
| Air: regulatory monitors | EPA AirData | Points | 2018–2025 (2026 preliminary) | Yes, but far away | Nearest monitor 14.5 km from Colossus 1, 18.6 km from Southaven. No NO2, SO2, formaldehyde or PM2.5 monitor near either site. |
| Air: monitoring gap | Derived from EPA monitor list | Tract | 2018–2025 | Yes | Distance from each tract to the nearest working monitor, per pollutant and year. |
| Air: NO2 from satellite (TROPOMI) | NASA GES DISC HAQAST monthly Level 3, 0.01° (HAQ_TROPOMI_NO2_CONUS_M_L3 v2.4, doi:10.5067/MKJG22GUOD34), from ESA Level 2 at qa ≥ 0.75 (`tools/build_no2.py` → `data/inputs/no2_satellite.json`) | Tract: area-weighted mean of ~1 km cells (satellite footprint ~5.5 × 3.5 km, so neighbouring tracts share information) | 2019–2025 full years; 2026 Jan–Sep (partial, labelled in `basis`) | **Yes** | Scored in Air. Only continuous before/after air source; all 290 tracts every year. Annual = equal-weight mean of monthly means. Column amount, not ground-level concentration. ESA changed the processor (v2.4–2.6 → v2.7.1) on 7 Sep 2024 without reprocessing earlier years. A Jan–Sep mean ran 4–10% below the full-year mean in 2019–2025. Free NASA Earthdata token, with the GES DISC app approved. |
| Air: community sensors (PurpleAir) | PurpleAir API v1: public outdoor sensors within 10 km of Colossus 1 or the Southaven turbines (`tools/build_purpleair.py` → `data/purpleair.geojson`) | Points (6 sensors: 4 within 10 km of Colossus 1, 3 of Southaven; 2 and 1 within 5 km) | Daily averages → monthly and annual means, 2024 → Nov 2026 (only one sensor reported in 2024 for more than a few weeks) | **Yes** | **Not scored**; separate labeled layer. Non-regulatory. EPA US-wide correction applied (Barkjohn et al. 2021, Eq. 10, with its A/B channel screen); uncorrected readings kept alongside. The correction was fit on PA-II sensors; 3 of the 6 are PA-II-FLEX and 1 reports no humidity (uncorrected only). A month needs ≥75% valid days; a year needs every quarter ≥75%. Names withheld, locations rounded to ~100 m, so operators are not identified (SCHD has disputed MCAP / CEEJH community sensor data). Private sensors and the SCHD South Memphis station are not in this layer. |
| Air: City of Memphis tests, Jun 2025 | City of Memphis | 3 points, 1 day each | 2025 | — | All "not detected", but detection limits far above normal outdoor levels. Shown with that caveat. |
| Noise | BTS / Esri transportation noise model | 30 m grid | 2016, 2020 (values); 2018, 2022 (tiles only) | **No** for turbines | Road, rail, air only; cannot show turbine noise. Values ≤45 dB mean "below model threshold". |
| Noise: turbines | Haley v. X.AI complaint | Points | 2026 | Alleged | Behind a court login; press figures conflict. |
| Turbines | xAI record (MDEQ order, complaint, permits) | Points | Aug 2024 → Jul 2026, dated | **Yes** | Already on the map. |
| Generation sites | EIA-860 | Points | Operating and retirement years | Yes | Allen, TVA Southaven CC, solar farms. |
| Substations | OpenStreetMap | Points | Today only (25 of 135 dated) | — | Present-day locations, labeled as such. |
| Powerlines / transmission | HIFLD + OSM years | Lines | Build years (partly estimated) | Yes | Already on the map. |
| Permits and decisions | Our decisions record | Points (3 sites) | Nov 2024 → Oct 2026, dated | **Yes** | Icons by type: permit, appeal, lawsuit, ruling, injunction motion. |
| Authority | Census TIGERweb | Lines | Current | — | Shown, not in the score. |
| Testimonies | Users' notes; future published testimony | Points | — | — | Shown, not in the score. |

## 2. Score method (as built)

**Unit and years.** One score per tract per year, 2019 through 2026, on 2020 tracts.

**Components** (race, authority and testimonies excluded, as specified):

| Category | Inputs | Direction |
|---|---|---|
| Health | Asthma, cancer, COPD (PLACES); asthma ER (Shelby, 2015–19); school chronic absenteeism minus the county average that year, from schools within 8 km in the same state, inverse-distance weighted | Higher = worse |
| Income | Median household income in 2024 dollars (BLS CPI-U), poverty rate | Lower income / more poverty = worse |
| Noise | Transportation noise, tract mean dB | Louder = worse |
| Air | Modeled PM2.5 and ozone; satellite NO2 (if enabled) | Higher = worse |
| Infrastructure proximity | Fossil capacity (coal, gas, oil, other) online that year, including xAI turbines, weighted by distance: weight = e^(−d / 2 km), and exactly zero beyond 8 km (5 mi). xAI turbines: highest count recorded in the year, or the most recent earlier record if none (a permit counts as its permitted units), times the average unit size. Substations and transmission lines are shown but **not scored**: almost none have dates, so they can't be placed in time | Closer and larger = worse |
| Legal activity | Events at each site from their date onward, weighted by type and by distance from the site: weight = e^(−d / 5 km), zero beyond 15 km. Injunction motions and rulings count 3; lawsuits, court filings and rulings, notices of intent to sue and appeals count 2; permits, applications, hearings, orders and votes count 1. Events tied to no site and property purchases are not counted | More and closer = worse |

**Scaling: ranked across all years together.** Each input is converted to a percentile against every tract in every year from 2019 to 2026 combined: the share of all tract-years with a strictly less burdened value (0 = least burdened, 100 = most). Ties get the same rank, and a value of zero (for example, no plant within 8 km) ranks 0. Cancer is ranked separately within 2019–2021 and within 2022–2023 because its definition changed. Ranking all years together means a tract's score can rise over time, for example when turbines arrive nearby. Ranking each year separately would hide that. The result is a 0–100 score that says how a tract-year compares with all tract-years in the two counties. It is not an absolute measure of harm.

**Weights: health first (decided Nov 27, 2026).** Everyone has a right to a healthy environment, and pollution and noise challenge it directly. Default category weights: Health 3, Air pollution 2, Noise 2, Power plants and turbines nearby 1, Income and poverty 1, Legal activity nearby 1. Readers can change them with the sliders; the weights used are printed with every export. Each category's weight is shared among its inputs (absenteeism counts a quarter as much as the other health inputs), so every input has its own share of the total.

**No assumptions: missing data is left out (decided Nov 27, 2026; replaces the Nov 11 "gaps count as burden" rule).** Community leaders advised that courts look down on scores built on assumed values. So:
- No value is ever filled in, carried forward or given a stand-in score. An input with no data for a tract in a year is simply left out.
- The score is the weighted average of the inputs that were measured, using each input's share of the total weight.
- **Coverage** is the share of the total weight that was measured. A tract-year gets a score only if coverage is at least 50% (decided Nov 27, 2026). Below that it has **no score** and is drawn hatched on the map, so missing data cannot be mistaken for a low or high value.
- The tract details, the ZIP card and the PDF list every input as measured (with its value and data year) or "no data: left out", and give the coverage.

With the default weights and satellite NO₂ included (added Nov 27, 2026), typical coverage by year is: 2019 80%, 2020 91%, 2021 71%, 2022 73%, 2023 63%, 2024 42%, 2025 32%, 2026 25%. So every resident tract has a score for 2019–2023 and none for 2024–2026: health data (CDC PLACES) end with 2023, modeled air with 2022, noise exists only for 2020, and ACS income with 2020–24. The map says this plainly for those years and points to what was measured after xAI arrived (satellite NO₂, power plants and turbines nearby, legal activity, distance to monitors, school absenteeism). Satellite NO₂ for 2026 covers January–September only and is not comparable with full years; it also cannot tell sources apart, so a rise near the Southaven turbines may come from TVA's Southaven gas plant nearby as well.

**Display.** The cumulative layer is drawn as one smooth heat surface: tract scores on a ~200 m Web Mercator grid, smoothed with a Gaussian of about 0.5 km. Smoothing uses scored tracts only (normalized convolution) and paints only cells inside scored tracts, so it never puts a value into a tract without one. The surface is for display; popups give each tract's exact numbers. Single-input views stay as plain tract maps.

**ZIP search.** Residents can enter a ZIP code. The map uses Census ZIP Code Tabulation Areas (2020) and the ZCTA-to-tract relationship file (`tools/build_zips.py` → `data/zips.geojson`); the lookup runs in the browser and the ZIP is not sent to any service (it does appear in the page's own share link). The card shows straight-line distances from the nearest part of the ZIP to Colossus 1, Colossus 2 and the Southaven turbines; turbine counts and legal actions at sites within 10 mi; the score of the tract where most of the ZIP's residents live, with the range across the ZIP's tracts (no blended ZIP average, which would assume people are spread evenly); and, for the inputs measured both before and after xAI arrived, 2023 against the year shown.

**One timeline.** The whole map runs on one timeline, January 2019 to December 2026, marked at Colossus 1 (mid-2024) and the Southaven turbines (about Aug 2025). Neighborhood data follow the calendar year; turbine counts and decisions run through the end of the month; power plants use EIA-860 through 2025; transmission lines are shown as today's network at every date (most build years are estimates).

**Tracts with no residents are not scored.** Tracts with fewer than 100 residents (ACS 2020–2024) are left out of the ranking and the score and drawn as "no residents": 47157980100, 47157980200, 47157980300 (Colossus 1's own tract) and 47157980402.

**Known carry-forward in one input.** "Power plants and turbines nearby" (generation proximity) is built by the pipeline with two carry-forwards that this rule would not allow: years after 2025 use the 2025 EIA plant fleet, and xAI turbines use the most recent earlier record at a site, with a permit counted as its permitted units. The map footnotes this wherever the input is shown as before/after evidence. Whether to rebuild it from dated inventory records only is an open decision.

**Reading the score over time.** The mix of inputs changes from year to year (noise exists only for 2020, ER visits only for 2019, health through 2023, modeled air through 2022). Leaving gaps out does not remove that effect: a year's score can move because a source started or stopped reporting. Compare scores across years with care, and compare single inputs that exist in both years when the question is what changed. Known issue: because all years are ranked together, modeled ozone mostly reflects the year (weather, 2020) rather than place.

**Air monitoring gap is scored (decided Nov 11, 2026).** Distance from the tract to the nearest working regulatory monitor, per pollutant (PM2.5, NO2, SO2, ozone) and year, is an input in the Air category. Farther means worse.

**School absenteeism is scored at a low default weight (decided Nov 11, 2026).** It counts within Health at a quarter of the weight of the other health inputs: each school's rate minus its county's average that year, averaged over schools within 8 km in the same state (closer schools count more). Tennessee and Mississippi are never mixed. School years count in the year they end; 2019-20 and 2020-21 are left out (COVID). Tennessee has no 2025-26 data yet and Mississippi has none for 2024-25 at school level, so in those years that state's tracts have no absenteeism value (left out).

**Shown with the score, every time:** the weights used, the data year behind every input, and a statement that the score is a screening index built from public data, not a finding of harm or liability.

**Optional:** a disparity readout that shows the average score by tract racial makeup (race is shown alongside, not used to compute the score). Useful for disparate-impact arguments; off unless wanted.

## 3. Access being set up (only the project owner can do these)
- **NASA Earthdata login** (free): satellite NO2, 2018 to present. Strongly recommended.
- **CDC WONDER**: county respiratory deaths and preterm births through 2025–26 require accepting CDC's data-use agreement in the browser.
- **PurpleAir API key**: sensor history near both sites.
- **CourtListener / PACER login**: the Haley noise complaint and other filings.
- **Data requests** (slow, may cost money): TN Dept. of Health and MS State Dept. of Health hospital discharge and ER data.
