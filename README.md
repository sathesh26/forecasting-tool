# forecasttool — local copy

Static, 100% client-side time-series forecasting app (15 models, in-sample + holdout validation, charts, CSV export).
No backend, no build step, no dependencies to install.

- **Upstream:** https://sathesh26.github.io/forecasting-tool/ · https://github.com/sathesh26/forecasting-tool
- **Location:** `C:\Users\lenovo\Documents\Default Project\forecasttool`
- **Docs:** `docs/ARCHITECTURE.md` (structure + wiring + bugs) · `docs/FORMULAS.md` (all equations) · `docs/WALKTHROUGH.md` (worked numbers on the sample data) · `docs/VERIFICATION.md` (independent metric/model audit)

> ⚠️ The upstream repo has **no LICENSE file** = default copyright (all rights reserved).
> Keep this copy for personal study/testing. Ask the author before publishing a modified or
> rebranded version — `sathesh26@gmail.com` is in the page. See §6.

---

## 1. Structure

```
forecasttool/
├── index.html                  all UI markup (sections are hidden/shown <div>s)
├── css/
│   └── styles.css              design system, dark theme, 2 breakpoints
├── js/
│   ├── utils.js                metrics + trend/seasonality/anomaly detection + date helpers
│   ├── models.js               all 15 forecasting models  ← the maths lives here
│   ├── charts.js               Chart.js wrappers (3 charts)
│   ├── data-loader.js          CSV/XLSX parsing, sample data generator
│   └── app.js                  App state + all DOM events + orchestration + holdout validation
├── lib/                        vendored third-party libs (do NOT edit)
│   ├── chart.umd.min.js        Chart.js 4.4.0
│   ├── papaparse.min.js        Papa Parse
│   └── xlsx.full.min.js        SheetJS
├── data/
│   └── sample_forecast_data.csv   frozen 36-month sample used by the docs
├── docs/
│   ├── ARCHITECTURE.md         structure, data flow, wiring map, bug list, porting guide
│   ├── FORMULAS.md             every equation with source line references
│   ├── VERIFICATION.md         independent metric + model audit with external references
│   └── WALKTHROUGH.md          plain-English tutorial: metrics + models worked on the real data
└── dev/
    ├── verify-models.js        headless run of all 15 models → metric table (own ranges)
    ├── audit-metrics.js        recomputes every metric with independent loops
    ├── audit-common-window.js  ranks all models on the same 10-month window
    ├── audit_reference.py      NumPy/statsmodels/scikit-learn cross-check (optional deps)
    ├── holdout.js              24-month train / 12-month test check
    └── compute-walkthrough.js  prints every intermediate value behind WALKTHROUGH.md
```

Script load order in `index.html` matters: `utils → models → charts → data-loader → app`.

---

## 2. Run it locally

### Option A — just open the file (simplest)

```powershell
Start-Process "C:\Users\lenovo\Documents\Default Project\forecasttool\index.html"
```

Works over `file://`: the app reads uploads with `FileReader`, not `fetch`. Only the Google Fonts
request needs internet (falls back to a system font offline).

### Option B — local web server (closest to production)

```powershell
cd "C:\Users\lenovo\Documents\Default Project\forecasttool"
python -m http.server 8765 --bind 127.0.0.1
```

Open <http://127.0.0.1:8765>. Stop with `Ctrl+C`.
Node alternative: `npx serve .` or `npx http-server -p 8765`.

Stop a server left running in the background:

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*8765*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

### Option C — VS Code Live Server
Right-click `index.html` → *Open with Live Server*. Auto-reloads on save.

---

## 3. Test it

### Manual checklist

1. **Load sample** → *Load Sample Data*. Expect *Set Up Your Forecast*, Data Overview `Rows 36`,
   `Mean 15165.47`, purple line chart.
2. **Change columns** → set *Value Column* to `Sales` or `Revenue`; table + chart update.
3. **Run** → *Execute Forecast*. Spinner ~0.4 s + model fit time, then a 15-row comparison
   (8 columns: in-sample MAE/RMSE/MAPE/R² + holdout RMSE/MAPE), results cards, 48-row detailed
   table (36 history + 12 forecast), 17 columns.
4. **Expected result on the sample** → recommended **Holt-Winters Additive**, in-sample RMSE
   ≈ 262.14, holdout RMSE ≈ **555.60**, change ≈ **+22.5 %** (forecast avg 18,577.73 vs history
   15,165.47), trend Upward, seasonality Detected (12), quality 100/100.
   (The in-app generator uses today's month as the anchor, so a month offset can shift the numbers
   slightly. The frozen CSV in `data/` reproduces the exact figures in `docs/WALKTHROUGH.md`.)
5. **Validation mode** → the *Holdout Validation* checkbox (on by default) withholds the last H
   months (H = forecast horizon), fits every model only on the earlier months, and scores its
   forecasts on the withheld months. Turn it off to see `—` in the two holdout columns.
6. **Filter chart** → pick one model in the *Projection Chart* dropdown.
7. **Export** → *Download CSV* → `forecast_results.csv` with header
   `Date,Actual,"Naive Forecast",…` and 36 + 12 rows.
8. **Upload your own** → CSV with one date column and one numeric column.
   Avoid `.xlsx` with real date cells until you apply the fix in §5.1.
9. **Bad input** → CSV with no numeric column → `alert()` with an error.

### Automated (no browser)

```powershell
cd "C:\Users\lenovo\Documents\Default Project\forecasttool"
node dev/verify-models.js        # all 15 models -> MAE/RMSE/MAPE/R2 table (own ranges)
node dev/audit-metrics.js        # independent metric arithmetic -> temp JSON
node dev/audit-common-window.js  # like-for-like ranking on 2026-03..2026-12
node dev/compute-walkthrough.js  # every intermediate number, incl. hand-checkable arithmetic
node dev/holdout.js              # train on 24 months, test on the last 12 (same split as the app's holdout mode)
python dev/audit_reference.py    # optional: NumPy/statsmodels/sklearn cross-check
```

---

## 4. Where to change things

| I want to… | Edit |
|---|---|
| Change colours / theme | `css/styles.css` — `:root` custom properties at the top |
| Change chart colours | `js/charts.js` — `colors[]` palette + hard-coded `#9333ea` |
| Rename the app | `index.html` — `<title>`, `.logo-icon` (`FT`), `.logo-label`, `.logo-name`, `<h1>`, footer, `#guideContent`, `#aboutContent` |
| Change contact links | `index.html` — `mailto:` and LinkedIn (3 places: header, guide modal, footer) |
| Change default horizon / seasonality | `index.html` — `<input id="horizon" value="12">`, `<select id="seasonalPeriod">` |
| Add / remove a model from the checklist | `index.html` — the `[data-model]` checkboxes |
| Add a new model | `js/models.js` method + one line in `Models.runAll` + checkbox (see below) |
| Change the sample dataset | `js/data-loader.js` → `generateSampleData()` |
| Change export filename | `js/app.js` → `exportCsv()` (`forecast_results.csv`) |
| Change metric definitions | `js/utils.js` → `mae / rmse / mape / r2` |
| Change the holdout split / turn it off by default | `js/app.js` → `computeValidation()` and the `#validationMode` checkbox in `index.html` |

### Adding a model (3 touch points)

```js
// 1. index.html, inside the .checkbox-group
<label class="checkbox"><input type="checkbox" checked data-model="my_model"/> My Model</label>

// 2. js/models.js — must return { name, fitted, forecast }
myModel(data, horizon, sp) {
  const fitted = new Array(data.length).fill(null);
  const forecast = new Array(horizon).fill(Utils.mean(data));
  return { name: 'My Model', fitted, forecast };
},

// 3. js/models.js → runAll()
if (models.my_model) r.push(this.myModel(data, horizon, sp));
```

The comparison table, chart, insights, model dropdown and CSV export pick it up automatically.

---

## 5. Bug status in this local copy

Full detail: `docs/ARCHITECTURE.md` §7 and `docs/WALKTHROUGH.md` Part 5.

**Fixed here** (the upstream behaviour is described in the docs for comparison):

- **Metric alignment.** `App.alignedPairs()` (`js/app.js`) now scores `fitted[i]` against
  `values[i]`. Leading nulls are skipped, not removed. Moving Average's own-range RMSE changed
  from the misleading 1,486.49 to 1,912.71 (1,972.49 on the common window).
- **Common scoring window.** `App.commonStart()` starts every model's score at the latest first
  finite fitted index, so all rows in the comparison table use the same 10 months. The table shows
  an `N` column so the common window is visible.
- **ARIMA/SARIMA in-sample fits and order search.** `js/models.js` estimates ARMA coefficients by
  CSS/OLS and selects `(p,d,q)` / `(P,D,Q)_m` by AICc. ARIMA has 33 scored months (own-range RMSE
  1,414.97); SARIMA has 10 after seasonal warm-up (own-range RMSE 320.97). Neither is the
  recommended model on the common window.
- **Seasonal Naive leakage.** Its first 12 fitted values used to be copies of the actuals, giving
  12 free perfect predictions. They are now `null` warm-up cells; the score fell from RMSE 1,498.57
  to the honest 1,835.37. See `docs/VERIFICATION.md`.
- **Model definitions aligned with their names.** ETS is now an AICc-selected additive ETS family
  with jointly optimised smoothing parameters and initial states (not an alias of
  Holt-Winters/Holt/SES); Prophet-style now uses a changepoint trend plus Fourier seasonality (not a
  straight line plus average month offsets); Theta is now the standard θ=2 SES-with-drift method with
  one-step fitted values (not a look-ahead blend). Own-range scores: ETS 276.23, Prophet-style
  485.72, Theta 467.81. All five fixed-model rows are rebuilt independently in
  `dev/audit_reference.py`.

**Still inherited from upstream:**

1. **Excel dates break uploads.** `js/data-loader.js:22` reads without `cellDates`, so date cells
   become serial numbers (`45292`) and every row is dropped. One-word fix:
   ```js
   const wb = XLSX.read(e.target.result, { type: 'array', cellDates: true });
   ```
2. **In-sample scores still drive the recommendation** — the comparison table now also shows a
   genuine holdout RMSE/MAPE, but "recommended" is still the lowest *in-sample* common-window RMSE.
   On this sample both pick Holt-Winters Additive; on other data they can disagree. Holdout numbers
   are not a 2027 guarantee either: they measure one withheld block, not every possible future.
3. **Minor initialisation leakage** — `naive`/`ses`/`holt` copy `data[0]` (and Holt `data[1]`)
   into the first fitted cells, so 1–2 exact matches are counted. The effect is < 2% on RMSE;
   Seasonal Naive's 12-point leak was fixed here.
4. **`seasonalPeriod = None` doesn't work** — `parseInt(0) || 12` coerces it to 12.
5. **MA/WMA windows are searched, not fixed** — `k` ranges over 2…min(12, n−1) and is chosen by SSE.
   The chosen `k` is stored in `params.window` but is not shown in the comparison table.
6. **`innerHTML` with raw CSV values** — column names and cells are not escaped. Fix before publishing.
7. **Main-thread computation** — 15 models run synchronously, and holdout validation fits them a
   second time on the shorter training window; a Web Worker would remove the freeze.

---

## 6. Local git (optional)

```powershell
cd "C:\Users\lenovo\Documents\Default Project\forecasttool"
git init
git add .
git commit -m "Initial import of forecasting tool"
```

Add a `LICENSE` before making any repo public. Upstream has none, so ask the author first or
rewrite the code from `docs/FORMULAS.md` — algorithms are free to implement, the source is not.
