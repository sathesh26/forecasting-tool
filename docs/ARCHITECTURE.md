# Forecasting Tool — Architecture & Porting Reference

Source analysed: `https://sathesh26.github.io/forecasting-tool/`
Repo: `https://github.com/sathesh26/forecasting-tool` (branch `main`, GitHub Pages, root folder)
Local copy: `C:\Users\lenovo\Documents\Default Project\forecasttool`
(original clone used for the analysis: `C:\Users\lenovo\AppData\Local\Temp\opencode\ft-src`)

Companion docs in this folder: `FORMULAS.md` (every equation) and `WALKTHROUGH.md`
(the formulas worked out numerically on `data/sample_forecast_data.csv`).

---

## 1. What it actually is

A **100% client-side static web app**. No server, no database, no API calls, no build step.
Everything (file parsing, all 15 forecasting models, charts, CSV export) runs in the browser.

- Total hand-written code: ~55 KB (HTML 36 KB + CSS 23 KB + 5 JS files ~53 KB)
- Third-party libraries: `lib/` = 1.1 MB of vendored minified JS (Chart.js, PapaParse, SheetJS)
- Deployment: plain static files on GitHub Pages → any static host works (Netlify, Vercel, S3, nginx)
- No `package.json`, no bundler, no tests, no CI, no README, **no LICENSE file**

### Language / tech inventory

| Layer | Technology | Notes |
|---|---|---|
| Markup | HTML5 | `index.html`, single page, all "views" are `<div>`s toggled with `.hidden` |
| Styling | Plain CSS3 | `css/styles.css`, 276 lines, CSS custom properties, dark theme, 2 media queries (1024px, 640px) |
| Logic | **JavaScript ES6** (vanilla, no framework) | 5 files, ~1,100 lines total. Plain object literals (`const Utils = {...}`), no classes, no modules, no imports |
| Charting | **Chart.js 4.4.0** (UMD, vendored) | `window.Chart` |
| CSV parsing | **Papa Parse** (vendored) | `window.Papa` |
| Excel parsing | **SheetJS / xlsx** (vendored) | `window.XLSX` |
| Fonts | Google Fonts – Inter | external request to fonts.googleapis.com |
| Icons | Inline SVG | hand-pasted Lucide-style paths |
| Persistence | none | no localStorage, no cookies, nothing leaves the browser |

There is **no Python, no backend language, no SQL, no framework**. If you were expecting a Python/Flask app, it isn't one — that's actually why it can be forked and re-hosted trivially.

---

## 2. File map — who does what

```
forecasttool/
├── index.html            DOM skeleton + every UI section + inline SVG icons + inline onclick
├── css/styles.css        complete design system, all components, 2 responsive breakpoints
├── js/
│   ├── utils.js          pure helpers: mean/std/mae/rmse/mape/r2, trend/seasonality/
│   │                     anomaly detection, date parsing + date stepping
│   ├── models.js         THE MATH. 15 forecasting models + runAll() dispatcher
│   ├── charts.js         Chart.js wrappers (3 chart types), instance lifecycle
│   ├── data-loader.js    CSV/Excel -> array of row objects -> {dates[], values[]};
│   │                     sample-data generator; sample CSV/Excel download
│   └── app.js            App singleton: state, DOM events, orchestration, rendering,
│                         table building, CSV export
├── lib/                  vendored third-party minified libs (do not edit)
├── data/                 sample_forecast_data.csv (frozen 36-month reference dataset)
├── docs/                 ARCHITECTURE.md, FORMULAS.md, WALKTHROUGH.md
└── dev/                  verify-models.js, compute-walkthrough.js (Node, not shipped)
```

**Load order matters** (`index.html` bottom). They are global `const` objects, not modules:

```html
<script src="lib/papaparse.min.js"></script>   <!-- defines Papa  -->
<script src="lib/xlsx.full.min.js"></script>   <!-- defines XLSX  -->
<script src="lib/chart.umd.min.js"></script>   <!-- defines Chart -->
...
<script src="js/utils.js"></script>        <!-- Utils       -->
<script src="js/models.js"></script>       <!-- Models  (uses Utils)      -->
<script src="js/charts.js"></script>       <!-- Charts  (uses Chart, App) -->
<script src="js/data-loader.js"></script>  <!-- DataLoader (uses Utils, Papa, XLSX) -->
<script src="js/app.js"></script>          <!-- App (uses everything), boots on DOMContentLoaded -->
```

`charts.js` reads `App.state.frequency` at render time, so `App` must exist before a chart is drawn (it does, by then).

---

## 3. Runtime architecture

```
                        ┌──────────────────────────────────────────┐
                        │              index.html (DOM)            │
                        │  #step1Card  #step2Card  #section-preview│
                        │  #section-comparison  #section-results   │
                        └───────────────┬──────────────────────────┘
                                        │ ids / classes
                        ┌───────────────▼──────────────────────────┐
                        │            App  (js/app.js)              │
                        │  state: rawData, columns, dateCol,       │
                        │         valueCol, dates[], values[],     │
                        │         frequency, forecastResults[]     │
                        │  role: event wiring + orchestration      │
                        └───┬──────────┬──────────┬───────────┬────┘
                            │          │          │           │
              ┌─────────────▼──┐  ┌────▼─────┐ ┌──▼───────┐ ┌─▼──────────┐
              │  DataLoader    │  │  Utils   │ │  Models  │ │   Charts   │
              │ file -> rows   │  │ metrics, │ │ 15 models│ │ Chart.js   │
              │ rows -> series │  │ detect,  │ │ runAll() │ │ wrappers   │
              │ sample data    │  │ dates    │ │          │ │            │
              └───────┬────────┘  └──────────┘ └──────────┘ └────────────┘
                      │
        Papa (CSV) ───┤
        XLSX (Excel) ─┘
```

Dependency direction: `app.js` depends on all four; `models.js` and `utils.js` are **pure** (no DOM,
no globals besides each other) — which is exactly why they are the easy part to port to another language.

---

## 4. End-to-end data flow

### 4.1 Upload → series

1. User drops/picks a file → `#fileInput` `change` → `App.handleFile(file)` *(app.js:97)*
2. `DataLoader.loadFile(file)` *(data-loader.js:33)* dispatches on extension:
   - `.csv` / `.txt` → `DataLoader.parseCSV` → `Papa.parse(file, {header:true, dynamicTyping:true})`
   - `.xlsx` / `.xls` → `DataLoader.parseExcel` → `FileReader.readAsArrayBuffer` → `XLSX.read(buffer)` → `XLSX.utils.sheet_to_json(sheet)` (first sheet only)
3. Result = `Array<{ [columnName]: value }>`
4. `App.loadIntoState(data)` *(app.js:108)*:
   - `columns = Object.keys(data[0])`
   - `detectDateColumn()` — looks for header keywords `date|time|month|year|week|day|period|timestamp`, validates first 5 rows parse as dates; else first fully-date-parseable column; else column 0
   - `detectValueColumn()` — first column whose first 10 values are numeric; else last column
5. `DataLoader.extractSeries(rows, dateCol, valueCol)` *(data-loader.js:68)*:
   - `Utils.parseDate(String(row[dateCol]))` per row; `Number(row[valueCol])`
   - **drops any row where date is unparseable or value is NaN**
   - sorts ascending by date
   - returns `{ dates: Date[], values: number[] }`
6. `Utils.detectFrequency(dates)` *(utils.js:66)* → `'D' | 'W' | 'M' | 'Q' | 'Y'` based on average gap of first 9 diffs
7. → populate the two `<select>`s, reveal `#step2Card`, render preview + chart

### 4.2 Configure → run

`#btnRunForecast` click → `App.runForecast()` *(app.js:164)*:

```
updateSeries()                      re-read date/value columns
sp        = seasonalPeriod || 12     ← note: "None" (0) becomes 12
horizon   = horizon input || 12
freq      = frequency select         ← if != 'auto', overrides auto-detected
models    = { naive:true, holt:true, ... } from every [data-model] checkbox
validation = #validationMode checkbox     ← holdout check on/off (default on)
trend     = Utils.detectTrend(values)
season    = Utils.detectSeasonality(values, sp)
hasTrend  = trend.direction !== 'Flat'
hasSeason = season.detected
        ↓
setTimeout(400ms)  ← just to let the spinner paint; computation is synchronous
        ↓
Models.runAll(values, {horizon, seasonalPeriod: sp, models, hasTrend, hasSeasonality})
        ↓
validation ? App.computeValidation(models, sp, horizon) : null
        ↓
renderPreview() → renderComparison() → renderResults() → reveal sections
```

`App.computeValidation()` *(app.js:231)* re-runs the selected models on `values[0 … n−H]` with
`H = min(horizon, n − max(sp, 4))`, forecasts the withheld `H` months, and stores
`state.validation = { available, trainSize, testSize, testStart, testEnd, byName }`.

### 4.3 Result contract (the important interface)

Every model returns the **same shape** — remember this if you port or add models:

```js
{
  name:     string,              // display name, also used as the <select> value / CSV header
  fitted:   (number|null)[],     // length === data.length; index i = in-sample prediction for i
  forecast: number[]             // length === horizon; index 0 = next period after last observation
}
```

`fitted[i] === null` means "no in-sample prediction available at this index".

### 4.4 Rendering

- `App.renderPreview()` *(app.js:151)* — 6 stat cards (`DataLoader.getStats`), first 100 raw rows, `Charts.renderDataChart`
- `App.renderComparison()` *(app.js:282)* — per-model MAE/RMSE/MAPE/R² table on the common window (`commonStart`/`alignedPairs`) plus **Holdout RMSE/MAPE** from `computeValidation`; highlights best per column, `Charts.renderComparisonChart` (MAE, RMSE, Holdout RMSE bars)
- `App.renderValidationNote()` *(app.js:311)* — names the withheld months, the training size and the best holdout model; explains the columns when validation is off/unavailable
- `App.renderResults()` *(app.js:328)* — picks best model by lowest common-window RMSE, fills 10 KPI cards, adds the holdout RMSE for the recommended model, generates insight sentences, builds the big Date×Model table (history rows + horizon rows), `Charts.renderForecastChart`
- `App.exportCsv()` *(app.js:430)* — `Blob` + `URL.createObjectURL` + synthetic `<a download>` → `forecast_results.csv`

---

## 5. Where the calculations happen (per model)

All in `js/models.js`. Each is a plain method on the `Models` object, called by `Models.runAll` *(models.js:1100)*.

| Checkbox `data-model` | Method | Lines | Actual algorithm | Hyper-parameters |
|---|---|---|---|---|
| `naive` | `naive` | 430–436 | Last value carried forward | – |
| `seasonal_naive` | `seasonalNaive` | 438–446 | Repeat value from `sp` periods ago; first `sp` fitted cells are warm-up `null` | `sp` |
| `moving_average` | `sma` | 450–476 | Mean of the last `k` values; `k` chosen from 2…min(12, n−1) by one-step SSE; flat forecast | `k` auto |
| `weighted_ma` | `wma` | 478–507 | Linear weights 1…k (oldest → newest); same `k` search; flat forecast | `k` auto |
| `ses` | `ses` | 513–543 | Level-only exponential smoothing; α optimised by Nelder–Mead on SSE | α auto |
| `holt` | `holtLinear` | 545–582 | Holt level+trend; α, β, ℓ₀, b₀ optimised jointly by Nelder–Mead on SSE | α, β, initials auto |
| `hw_add` | `holtWinters` | 671–681 | Additive Holt-Winters; α, β, γ and initial states optimised by Nelder–Mead; first season warm-up | α, β, γ, initials auto, `sp` |
| `hw_mult` | `holtWintersMult` | 682–696 | Multiplicative HW; falls back to additive if any value ≤ 0 or n < 2·sp | same |
| `linear_reg` | `linearRegression` | 697–710 | OLS `y = a + b·t` | – |
| `poly_reg` | `polyRegression` | 711–725 | Degree-2 OLS on standardised time via `(XᵀX)⁻¹Xᵀy` | degree fixed 2 |
| `arima` | `arima` | 726–749 | ADF-selected `d`, CSS/OLS ARMA(p,q) search, AICc order selection, one-step fitted values | p,q ≤2, d ≤2 |
| `sarima` | `sarima` | 750–781 | Seasonal difference `D=1`, then ARMA(p,q)(P,Q)ₘ search by AICc, CSS/OLS; common score window | p,q ≤2, P,Q ≤1 |
| `ets` | `ets` | 938–966 | Additive ETS family: trend ∈ {none, add, damped-add} × season ∈ {none, add}; α/β/γ/φ and initial states optimised; selects by AICc | all auto |
| `prophet` | `prophet` | 967–992 | Piecewise-linear trend at fixed changepoints {0.25, 0.5, 0.75} + Fourier seasonality (up to 4 pairs); ridge fit (λ = 1e-4) | `sp`, fixed changepoints |
| `theta` | `theta` | 1057–1086 | **Standard θ=2**: seasonal adjustment, SES(α by Nelder–Mead), OLS slope `b₀`, Hyndman–Billah SES+drift; one-step fitted values | α auto, θ=2 fixed |

Shared numeric helpers in `models.js`: `_nelderMead` (15), `_inverse` (86), `_olsMulti` (108),
`_polyFit` (134), `_adfStat` / `_selectDiffOrder` (152/170), `_armaCss` / `_armaFit` (278/301),
`_fallback` (418), `_sesFit` (513), `_hwMle` (650), `_etsMle` (900), `_ridgeFit` (993),
`_gaussSolve` (1008), `_thetaDeseasonalize` (1030), `_ols` (1087).

### Metrics & diagnostics — `js/utils.js`

| Function | Line | Formula |
|---|---|---|
| `mean` | 2 | `Σx / n` |
| `std` | 7 | population SD (÷ n, not n−1) |
| `percentile` | 16 | linear interpolation on sorted array |
| `mae` | 25 | `mean(|actual − predicted|)` |
| `rmse` | 33 | `sqrt(mean((actual − predicted)²))` |
| `mape` | 41 | `mean(|(a−p)/a|)·100`, **skips `|a| ≤ 0.001`** |
| `r2` | 53 | `1 − SSres/SStot` (returns 0 if variance is 0) |
| `detectFrequency` | 66 | avg day-gap of first 9 diffs → D ≤1.5, W ≤8, M ≤35, Q ≤100, else Y |
| `detectTrend` | 82 | OLS slope + R²; **direction thresholds: slope > 0.5 = Upward, < −0.5 = Downward** (absolute units!) |
| `detectSeasonality` | 100 | `strength = 1 − Var(residual by index mod sp)/Var(y)`; detected if > 0.15 |
| `detectAnomalies` | 127 | Tukey fence with **2.0 × IQR** |
| `dataQuality` | 141 | 100 − 5·missing − 3·anomalies − 2·(12−n if n<12) − 10 if CV of first diffs > 2 |
| `parseDate` | 158 | native `Date` first, then `a/b/c` heuristic (DD/MM vs MM/DD, 2-digit year) |
| `nextDate` | 179 | steps by D/W/M/Q/Y for forecast labels |

**Selected model = lowest in-sample RMSE** (`renderResults`, `app.js:328`), computed on `fitted` vs
`values`. The comparison table separately shows a **Holdout RMSE/MAPE** from
`App.computeValidation()`; the recommendation itself is still chosen by in-sample fit, not holdout.

---

## 6. The wiring map (id → handler → effect)

Use this table when you rename or restructure the UI.

| Element id | Event | Handler | Effect |
|---|---|---|---|
| `.nav-item[data-view]` | click | `App.navigate(view)` | scrolls to section / opens guide modal |
| `#uploadZone` | click/dragover/drop | `App.handleFile` | opens picker or accepts dropped file |
| `#fileInput` | change | `App.handleFile` | parse → `loadIntoState` |
| `#btnSampleCsv` | click | `DataLoader.downloadSampleCSV` | generates 36-month sample, downloads CSV |
| `#btnSampleExcel` | click | `DataLoader.downloadSampleExcel` | same, as .xlsx via XLSX.writeFile |
| `#btnTrySample` | click | `App.loadSample` | loads sample into the app |
| `#dateCol`, `#valueCol` | change | `App.onColumnChange` | re-extract series, re-render preview + chart |
| `#horizon` | (read on run) | – | forecast length, 1–120 |
| `#seasonalPeriod` | (read on run) | – | 0/4/7/12/52 → `sp`; **0 is coerced to 12** |
| `#frequency` | (read on run) | – | `auto` keeps detected, else forces D/W/M/Q/Y |
| `[data-model]` checkboxes | (read on run) | – | which models run |
| `#validationMode` | (read on run) | `App.computeValidation` | enables the holdout columns; H = horizon |
| `#btnRunForecast` | click | `App.runForecast` | runs pipeline |
| `#btnExportCsv` | click | `App.exportCsv` | downloads results |
| `#resultModelSelect` | change | `App.updateForecastChart` | filters forecast chart to one model / all |
| `#menuToggle` | click | inline | mobile sidebar toggle |
| `#btnGuide`, `#modalClose`, `#guideModal` | click / Esc | `App.showGuide/hideGuide` | modal |

Rendered/updated by JS: `#dataStats`, `#dataTableHead/Body`, `#comparisonBody`, `#validationNote`,
`#recModelName`, `#recRMSE`, `#recHoldout`, `#resultChangePct/Desc`, `#resultTrendDir/Desc`,
`#resultSeasonInfo/Desc`, `#qualityScore/Fill/Anomalies`, `#histAvg/Obs`, `#forecastAvg/Periods`,
`#peakForecast/Date`, `#lowForecast/Date`, `#anomalyCount`, `#insightsBody`, `#forecastHead/Body`.
Canvases: `#dataChart`, `#comparisonChart`, `#forecastChart`.

---

## 7. Known limitations & bugs (read before you build on it)

These were *real* issues in the upstream code, verified by reading it. Items 1, 4, 5 and 7 are
fully or substantially **fixed in this local copy**, item 2 is **partly fixed** (holdout scores are
now displayed), and the 12-point Seasonal Naive part of item 3 is fixed too. Fixing them changes
which model is "recommended" (Prophet → Holt-Winters Additive), so be deliberate.

### Correctness / statistics
1. **[FIXED] Metric misalignment for leading-`null` models.** Upstream `renderComparison` did
   `inS = fitted.filter(v => v !== null)` then `act = values.slice(0, inS.length)`. For MA/WMA the
   first `ws` values are `null`, so `inS` was shifted by `ws` relative to `act` and the moving averages
   were scored against the **wrong block of actuals**. This copy adds `App.alignedPairs()` and
   compares `fitted[i]` only with `values[i]`. It also adds `App.commonStart()` so every model is
   scored on the same window. Sample MA/WMA own-range RMSE is now 1,912.71 / 1,907.08, and
   1,972.49 / 1,848.56 on the 10-month common window.
2. **[PARTLY FIXED] In-sample ranking, now with a holdout check beside it.** The MAE/RMSE/MAPE/R²
   columns are still in-sample fit, and `recommended` is still the lowest in-sample RMSE. The app now
   also withholds the last H months, refits every model on the earlier months, and shows **Holdout
   RMSE/MAPE**. That exposes the real gap (Holt-Winters Additive 262.14 in-sample vs 555.60 holdout)
   instead of hiding it. A full fix would rank by rolling-origin validation and show intervals.
3. **[FIXED for Seasonal Naive; minor leakage remains in naive / SES / Holt]**
   `seasonalNaive` used to set `fitted[i] = data[i]` for the first `sp` points, i.e. 12 exact
   matches counted as predictions; its RMSE fell from 1,498.57 to the honest **1,835.37** once
   those points became `null`. `naive`/`ses` still copy `data[0]` (and Holt also `data[1]`) into the
   first fitted cells, so 1–2 exact matches remain; the effect is under 2% on RMSE.
   See `docs/VERIFICATION.md`.
4. **[FIXED] ARIMA/SARIMA returned `fitted = all null`.** Upstream their `inS` was empty → MAE and
   RMSE were `Infinity`, MAPE was `0`, R² was `0`; the fake **MAPE 0.00 was highlighted as "best"**.
   This copy builds one-step-ahead in-sample fits and selects the order by AICc: ARIMA picks
   `(0,1,2)+const` (33 scored months, own-range RMSE **1,414.97**), SARIMA picks
   `(0,0,1)(0,1,0)[12]+const` (10 scored months, RMSE **320.97**). Still in-sample: coefficients come
   from all 36 months, so this is fit quality, not a holdout score.
5. **[IMPROVED, still limited] "ARIMA" / "SARIMA" families.** Both now estimate MA terms and search
   `p,q ≤ 2` (plus `P,Q ≤ 1` seasonal terms) by AICc, with CSS/OLS rather than MLE. There is no
   exogenous input, no mean/variance break detection, and no forecast interval. ETS is now a genuine
   additive ETS family, but it searches only the additive branch (no multiplicative error or
   seasonality).
6. **"None" seasonality is impossible.** `parseInt(value) || 12` turns `0` into `12`, so the
   "None" option behaves exactly like "Monthly (12)".
7. **[FIXED] MA/WMA window is no longer hard-capped at 6.** `k` is searched over
   2…min(12, n−1) by one-step SSE (12 on the sample). The chosen `k` is in `params.window` but is
   not displayed in the comparison table.
8. **`detectTrend` threshold is in absolute units** (`|slope| > 0.5`). For a series in millions, any
   slope looks like a trend; for a 0–1 series, nothing does. Should be relative (e.g. % of mean per period).
9. **`detectSeasonality` inflates strength when there's a trend**, because the baseline variance
   includes the trend. Expect false "seasonality detected".
10. **[FIXED] Degree-2 polynomial time axis is standardised** (`z = (t − t̄)/sd(t)`) before solving
    the normal equations, so the x⁴ terms no longer cause catastrophic cancellation.
11. **No confidence intervals, no prediction bounds, no residual diagnostics anywhere.** Single point
    forecasts only.

### Data handling
12. **Excel date bug (serious).** `XLSX.read(..., {type:'array'})` without `{cellDates:true}` returns
    Excel serial numbers for date cells. `Utils.parseDate("45292")` fails → **every row is dropped** →
    empty series → models produce `undefined`/`NaN`. Excel uploads work only if dates are text.
    Fix: `XLSX.read(buf, {type:'array', cellDates:true})`.
13. **Ambiguous date parsing.** `new Date("01/02/2024")` is US-style (Jan 2) and short-circuits the
    DD/MM fallback. `new Date("20240101")` is not a date. `parseDate` never sees Excel serials.
14. **Rows with thousands separators** (`"1,234"`) become `Number("1,234") = NaN` → silently dropped.
15. `seasonalNaive` with `sp > data.length` indexes negative → `undefined` forecasts. No guard.
16. Duplicate dates are kept; no regularity enforcement (missing months are silently treated as adjacent).
17. `dynamicTyping` can convert a date string like `"20240101"` to the number `20240101`.
18. Auto-detected frequency is effectively dead: `#frequency` defaults to `M` (selected in HTML) and
    `runForecast` overrides the detected value unless the user chooses "Auto".

### Code / product
19. **No escaping before `innerHTML`.** Column names and cell values from the uploaded file are
    interpolated raw (`app.js:159-160`, `125-126`). A crafted CSV with `<img onerror=...>` in a header
    can execute script in the page context. Low impact (local-only, no credentials) but fix it if you
    publish. Use `textContent` / an `escapeHtml` helper.
20. **Synchronous computation on the main thread.** 15 models × numerical searches run inside one
    `setTimeout`; big files freeze the tab. A Web Worker would fix it with no UI change.
21. Hard-coded brand everywhere (see §9), no i18n, no persistence, no unit tests, no error boundary
    beyond `alert()`.

---

## 8. Porting it to another language / stack

Because `utils.js` + `models.js` are pure functions with no DOM dependency, the port is mechanical.
Keep the `{fitted[], forecast[]}` contract and everything downstream (tables, charts, export) stays identical.

### 8.1 If you stay in the browser (recommended first step)

| Refactor | Why |
|---|---|
| Split into ES modules (`import { Models } from './models.js'`) | kills global-order fragility |
| Add Vite (or nothing — `type="module"` works on Pages) | optional bundling/HMR |
| Add Vitest/Jest tests for `Utils.*` and `Models.*` | the math is the risky part |
| `cellDates: true` + index-aligned metrics + a real train/test split | fixes items 1, 2, 12 |
| Wrap the run in a Web Worker | removes UI freeze |

Framework swap: **React/Next/Vue/Svelte** — keep `utils.js`/`models.js` as plain TS modules untouched,
replace only `app.js` (state → hooks/store) and `charts.js` (Chart.js → `react-chartjs-2`, Recharts, ECharts, Plotly).

### 8.2 If you want a Python backend

| JS today | Python equivalent |
|---|---|
| `Papa.parse` | `pandas.read_csv` |
| `XLSX.read / sheet_to_json` | `pandas.read_excel` (openpyxl) |
| `Utils.mean/std/percentile` | `numpy.mean/std/percentile` |
| `Utils.mae/rmse/mape/r2` | `sklearn.metrics.mean_absolute_error`, `mean_squared_error`, `mean_absolute_percentage_error`, `r2_score` |
| `Models.holtWinters / holtLinear / ses` | `statsmodels.tsa.holtwinters.ExponentialSmoothing(...).fit()` (real ETS, AIC-based) |
| `Models.arima / sarima` | `statsmodels.tsa.arima.model.ARIMA` / `pmdarima.auto_arima(seasonal=True)` |
| `Models.prophet` | `prophet.Prophet()` (real changepoints + uncertainty) |
| `Models.linearRegression / polyRegression` | `numpy.polyfit` / `sklearn.linear_model` |
| `Utils.detectAnomalies` | `scipy.stats.iqr` or `sklearn.ensemble.IsolationForest` |
| `Utils.detectSeasonality` | `statsmodels.tsa.seasonal.seasonal_decompose` |
| `App.exportCsv` | `df.to_csv()` / `StreamingResponse` |
| `charts.js` | Plotly / ECharts / Altair on the front end |

Minimal API contract so the frontend stays swappable:

```
POST /api/forecast        multipart/form-data
  file, dateCol, valueCol, horizon, sp, frequency, models[]

200 application/json
{
  "series": { "dates": ["2024-01-01", ...], "values": [123, ...] },
  "diagnostics": { "trend": {...}, "seasonality": {...}, "quality": 92, "anomalies": [3,17] },
  "models": [
    { "name": "Holt-Winters Additive",
      "fitted": [null, ...], "forecast": [...],
      "lower": [...], "upper": [...],           // NEW: confidence bands
      "metrics": { "mae": 1.2, "rmse": 2.1, "mape": 3.4, "r2": 0.91 },
      "params": { "alpha": 0.3, "beta": 0.05, "gamma": 0.1 } }
  ],
  "recommended": "Holt-Winters Additive"
}
```

Fastest path to a Python prototype: **Streamlit** (`st.file_uploader` → `pandas` → `st.line_chart`) —
you can rebuild 80% of this tool in ~150 lines. Then move to FastAPI + React if you need a real product.

### 8.3 Equivalence checklist when you port

- [ ] Date parsing accepts ISO, `DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM`, Excel serials
- [ ] Series sorted ascending; rows with bad date/value dropped (log how many)
- [ ] `fitted` array length == `len(values)`, `forecast` length == `horizon`
- [ ] Metrics computed **index-aligned** and on a **holdout** window
- [ ] Best model by RMSE **only among models with a finite RMSE**
- [ ] Forecast labels stepped by the chosen frequency (month-end bugs are common)
- [ ] CSV export column order: `Date, Actual, <model1>, <model2>, ...`

---

## 9. Publishing your own copy on GitHub (rebrand checklist)

### 9.1 Hosting mechanics
1. Fork the repo (or create an empty repo and copy the 5 files + `lib/`).
2. Rename the repo → your Pages URL becomes `https://<your-user>.github.io/<repo-name>/`.
3. Repo → **Settings → Pages → Source: Deploy from a branch → `main` → `/ (root)`** → Save.
   There is no build step; the files are served as-is.
4. Custom domain: add a `CNAME` file at the root containing e.g. `forecast.yourdomain.com`, then
   point a CNAME DNS record at `<your-user>.github.io`.
5. Everything must use **relative** paths (`css/styles.css`, `js/app.js`) — they already are, which is
   why it works from a subpath. Do not introduce `/css/...` absolute paths.

### 9.2 Every place the brand/identity lives

`index.html`:
- `<title>Forecasting Tool</title>`
- `<meta name="description" ...>`, `<meta name="author" content="Sathesh">`, `<meta name="keywords">`
- `.logo-icon` text `FT` (appears twice: header + footer, at 42px and 48px)
- `.logo-label` → `Predictive`, `.logo-name` → `Forecasting Tool` (twice)
- `<h1>Your Forecasting Workspace</h1>`, hero paragraph
- `<button id="btnGuide">` + modal `<h2 id="guideModalTitle">User Guide</h2>`
- `#guideContent` and `#aboutContent` copy
- footer: "Enjoyed the tool? Spread the word", `mailto:sathesh26@gmail.com`,
  `https://www.linkedin.com/in/mastermind00181`, `© 2026 Forecasting Tool`
- inline `onclick="App.navigate('guide')"` / `('about')` in the footer
- `contact` / `Email Me` / `LinkedIn` links (3 copies: header, modal, footer)

`js/app.js`: `a.download = 'forecast_results.csv'`
`js/data-loader.js`: `a.download = 'sample_forecast_data.csv'`, `XLSX.writeFile(..., 'sample_forecast_data.xlsx')`
`css/styles.css`: colour tokens at the top (`--purple-*`, `--violet-*`, `--emerald-*`) — change these to re-theme without touching markup. Chart colours are hard-coded in `js/charts.js` (`#9333ea`, the `colors[]` palette) and must be changed to match.

Sample dataset is generated in `DataLoader.generateSampleData` *(data-loader.js:98)* — 36 months × 6
columns (`Date, Volume, AHT, Required_FTE, Sales, Revenue`). Replace it with your own domain's sample.

### 9.3 Licensing — read this before republishing
The repo has **no `LICENSE` file**, which under GitHub's terms means **default copyright: all rights
reserved**. Anybody may *view* and *fork* it on GitHub, but publicly redistributing a modified copy
(especially under a new name) is not clearly permitted.

Practical options, in order of safety:
1. **Email the author** (`sathesh26@gmail.com` is in the page) and ask for permission / a license — cheapest.
2. **Write your own implementation.** Forecast formulas and algorithms are not copyrightable; the code
   is. Use this document as the spec, write your own JS/Python, and you own it outright.
3. Keep the fork **private**, or give clear attribution and don't imply it's yours.

If you publish, add a `LICENSE` (MIT is typical) and a `README` with attribution if derived.

---

## 10. Adding a 16th model (the 4-touch-point pattern)

1. `index.html` — add `<label class="checkbox"><input type="checkbox" checked data-model="my_model"/> My Model</label>`
2. `js/models.js` — add `myModel(data, horizon, sp) { ...; return { name: 'My Model', fitted, forecast }; }`
3. `js/models.js` → `runAll` — add `if (models.my_model) r.push(this.myModel(data, horizon, sp));`
4. Done. Comparison table, charts, insights, CSV export and the model `<select>` all pick it up
   automatically because they iterate `state.forecastResults` and read `.name/.fitted/.forecast`.

To add **confidence intervals**, change the result contract to include `lower[]`/`upper[]`, then in
`app.js` append them as extra Chart.js datasets (e.g. `fill: '-1'`) — no other change needed.

---

## 11. 60-second mental model

- **UI** = `index.html` sections + `css/styles.css` classes; navigation just scrolls and unhides.
- **State** = one object: `App.state`.
- **Numbers in** = `DataLoader` (Papa/XLSX → `{dates, values}`).
- **Numbers out** = `Models.runAll` → array of `{name, fitted, forecast}`.
- **Scores** = `Utils.mae/rmse/mape/r2` over `fitted` vs `values`.
- **Pictures** = `Charts` (Chart.js) fed from the same arrays.
- **Export** = string concat → `Blob` → download.
- **Publish** = push static files, enable Pages. No server exists anywhere.
