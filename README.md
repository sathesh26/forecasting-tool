# Forecasting Tool

A browser-based time-series forecasting application that runs entirely in your browser — no server, no build step, no installation required.

**Live demo:** https://sathesh26.github.io/forecasting-tool/

---

## Features

- **15 forecasting models** — Naive, Seasonal Naive, Moving Average, Weighted MA, Simple Exponential Smoothing, Holt's Linear Trend, Holt-Winters (Additive & Multiplicative), Linear & Polynomial Regression, ARIMA, SARIMA, ETS (AIC-selected), Prophet-style Regression, Theta Method
- **Holdout validation** — opt-in mode that withholds the last H months (H = forecast horizon), refits every model on the earlier data, and scores forecasts on the unseen months
- **Side-by-side comparison** — in-sample metrics (MAE, RMSE, MAPE, R²) on a common scoring window + out-of-sample holdout metrics
- **Interactive charts** — data preview, error comparison, and projection chart with model filter
- **Automated insights** — trend detection, seasonality analysis, anomaly flagging, data quality score
- **CSV/Excel upload** — drag-and-drop or file picker, max 5 MB
- **CSV export** — download full projection with fitted values and all forecast horizons
- **Zero dependencies to install** — just open `index.html` or serve locally

---

## Quick Start

### Option 1: Open directly (simplest)

Double-click `index.html` or run:

```bash
# Windows
start index.html

# macOS
open index.html

# Linux
xdg-open index.html
```

> Works over `file://` — the app reads uploads via `FileReader`. Only Google Fonts needs internet (falls back to system font offline).

### Option 2: Local web server (recommended)

```bash
cd forecasting-tool
python -m http.server 8765
# or: npx serve .
# or: npx http-server -p 8765
```

Open http://127.0.0.1:8765

### Option 3: VS Code Live Server

Right-click `index.html` → **Open with Live Server** (auto-reloads on save).

---

## Usage

1. **Load data** — Click **Load Sample Data** to try the built-in 36-month dataset, or drag your own CSV/Excel file
2. **Configure** — Pick date/value columns, forecast horizon (1–120), seasonal period, and frequency
3. **Select models** — Check/uncheck the 15 models to include
4. **Validation mode** — Keep **Holdout Validation** on (default) to see out-of-sample scores; uncheck for in-sample only
5. **Run** — Click **Execute Forecast**
6. **Review** — Compare models in the table (8 columns), filter the projection chart, read automated insights
7. **Export** — Click **Download CSV** to save results

### Expected result on sample data

| Metric | Value |
|--------|-------|
| Recommended model | Holt-Winters Additive |
| In-sample RMSE (common window) | ~262 |
| Holdout RMSE (12 months) | ~556 |
| Expected change | ~+22.5% |
| Trend | Upward |
| Seasonality | Detected (12-month) |
| Data quality | 100/100 |

---

## Project Structure

```
forecasting-tool/
├── index.html              # All UI markup
├── css/
│   └── styles.css          # Design system, dark theme, responsive
├── js/
│   ├── utils.js            # Metrics, trend/seasonality/anomaly detection, date helpers
│   ├── models.js           # All 15 forecasting models
│   ├── charts.js           # Chart.js wrappers (3 charts)
│   ├── data-loader.js      # CSV/XLSX parsing, sample data generator
│   └── app.js              # App state, DOM events, orchestration, holdout validation
├── lib/                    # Vendored third-party libs (do not edit)
│   ├── chart.umd.min.js    # Chart.js 4.4.0
│   ├── papaparse.min.js    # Papa Parse
│   └── xlsx.full.min.js    # SheetJS
├── data/
│   └── sample_forecast_data.csv   # Frozen 36-month sample
├── docs/
│   ├── ARCHITECTURE.md     # Structure, data flow, wiring map, bug list
│   ├── FORMULAS.md         # Every equation with source line references
│   ├── VERIFICATION.md     # Independent metric + model audit
│   └── WALKTHROUGH.md      # Tutorial: metrics + models worked on sample data
└── dev/                    # Headless audit scripts
    ├── verify-models.js
    ├── audit-metrics.js
    ├── audit-common-window.js
    ├── audit_reference.py
    ├── holdout.js
    └── compute-walkthrough.js
```

Script load order in `index.html`: `utils → models → charts → data-loader → app`.

---

## Automated Verification (headless)

```bash
node dev/verify-models.js         # All 15 models → metric table (own ranges)
node dev/audit-metrics.js         # Independent metric arithmetic
node dev/audit-common-window.js   # Like-for-like ranking on common window
node dev/compute-walkthrough.js   # Every intermediate value
node dev/holdout.js               # 24-month train / 12-month test
python dev/audit_reference.py     # Optional: NumPy/statsmodels/sklearn cross-check
```

---

## Customization

| To change… | Edit |
|------------|------|
| Colours / theme | `css/styles.css` — `:root` custom properties |
| Chart colours | `js/charts.js` — `colors[]` palette |
| App name / branding | `index.html` — `<title>`, `.logo-icon`, `.logo-label`, `.logo-name`, `<h1>`, footer |
| Contact links | `index.html` — `mailto:` and LinkedIn (header, guide modal, footer) |
| Default horizon / seasonality | `index.html` — `<input id="horizon">`, `<select id="seasonalPeriod">` |
| Model checklist | `index.html` — `[data-model]` checkboxes |
| Add a new model | `js/models.js` method + one line in `Models.runAll` + checkbox |
| Sample dataset | `js/data-loader.js` → `generateSampleData()` |
| Export filename | `js/app.js` → `exportCsv()` |
| Metric definitions | `js/utils.js` → `mae / rmse / mape / r2` |
| Holdout split / default | `js/app.js` → `computeValidation()` and `#validationMode` checkbox |

### Adding a model (3 touch points)

```html
<!-- 1. index.html, inside .checkbox-group -->
<label class="checkbox"><input type="checkbox" checked data-model="my_model"/> My Model</label>
```

```js
// 2. js/models.js — must return { name, fitted, forecast }
myModel(data, horizon, sp) {
  const fitted = new Array(data.length).fill(null);
  const forecast = new Array(horizon).fill(Utils.mean(data));
  return { name: 'My Model', fitted, forecast };
}

// 3. js/models.js → runAll()
if (models.my_model) r.push(this.myModel(data, horizon, sp));
```

The comparison table, chart, insights, model dropdown, and CSV export pick it up automatically.

---

## Known Limitations

1. **Excel date cells** — upload reads without `cellDates: true`; date cells become serial numbers. Fix: add `cellDates: true` in `XLSX.read()`.
2. **Recommendation uses in-sample RMSE** — holdout scores are shown but don't drive the "recommended" badge.
3. **Minor initialisation leakage** — Naive/SES/Holt copy first 1–2 values into fitted, slightly inflating scores.
4. **`seasonalPeriod = None`** — coerced to 12 (`parseInt(0) || 12`).
5. **MA/WMA window search** — `k` chosen by SSE, not fixed; chosen `k` stored in `params.window` but not shown in table.
6. **No HTML escaping** — column names and cell values use `innerHTML`; escape before publishing.
7. **Main-thread only** — 15 models run synchronously; holdout validation fits them twice. A Web Worker would remove the freeze.

Full details in `docs/ARCHITECTURE.md` §7 and `docs/WALKTHROUGH.md` Part 5.

---

## License

This project is provided as-is for educational and personal use. The upstream repository has no license file (default copyright applies). If you intend to publish a modified or rebranded version, please contact the original author first.

---

## Credits

Built with:
- [Chart.js](https://www.chartjs.org/) — charting
- [Papa Parse](https://www.papaparse.com/) — CSV parsing
- [SheetJS](https://sheetjs.com/) — Excel parsing
- [Inter font](https://fonts.google.com/specimen/Inter) — typography