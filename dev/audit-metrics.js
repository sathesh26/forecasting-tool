// Independent metric audit.
//
// Runs the real js/utils.js + js/models.js against the frozen CSV, then
// recomputes MAE / RMSE / MAPE / R2 with separate, deliberately plain code.
// Writes the raw fitted/forecast arrays to a temp JSON file so that
// dev/audit_reference.py can compare them with NumPy / statsmodels.
//
// Usage: node dev/audit-metrics.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);

// ---- frozen sample -------------------------------------------------------
const csv = fs.readFileSync(path.join(root, 'data/sample_forecast_data.csv'), 'utf8').trim().split(/\r?\n/);
const header = csv[0].split(',');
const dateIdx = header.indexOf('Date');
const valueIdx = header.indexOf('Volume');
const rawRows = csv.slice(1).map(line => {
  const cells = line.split(',');
  return { Date: cells[dateIdx], Volume: Number(cells[valueIdx]) };
});
const { dates, values } = DataLoader.extractSeries(rawRows, 'Date', 'Volume');

console.log('CSV rows:', rawRows.length, '| series:', values.length,
  '|', Utils.formatDate(dates[0]), '->', Utils.formatDate(dates[dates.length - 1]));
console.log('first values:', values.slice(0, 4).join(', '), '| last:', values[values.length - 1]);

// ---- independent metric implementations ---------------------------------
// Intentionally written differently from js/utils.js: same definitions, no
// shared helpers, so a copy/paste bug in Utils cannot hide here.
function plainMAE(actual, predicted) {
  if (actual.length === 0) return NaN;
  let total = 0;
  for (let i = 0; i < actual.length; i++) total += Math.abs(actual[i] - predicted[i]);
  return total / actual.length;
}
function plainRMSE(actual, predicted) {
  if (actual.length === 0) return NaN;
  let total = 0;
  for (let i = 0; i < actual.length; i++) {
    const e = actual[i] - predicted[i];
    total += e * e;
  }
  return Math.sqrt(total / actual.length);
}
function plainMAPE(actual, predicted) {
  let total = 0, n = 0;
  for (let i = 0; i < actual.length; i++) {
    if (Math.abs(actual[i]) > 1e-12) { total += Math.abs((actual[i] - predicted[i]) / actual[i]); n++; }
  }
  return n === 0 ? NaN : (total / n) * 100;
}
function plainR2(actual, predicted) {
  if (actual.length === 0) return NaN;
  let mean = 0;
  for (let i = 0; i < actual.length; i++) mean += actual[i];
  mean /= actual.length;
  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < actual.length; i++) {
    ssRes += (actual[i] - predicted[i]) ** 2;
    ssTot += (actual[i] - mean) ** 2;
  }
  return ssTot === 0 ? NaN : 1 - ssRes / ssTot;
}

// Same index alignment rule the app uses (and that the earlier bug broke):
// fitted[i] can only be scored against values[i].
function pairs(result) {
  const actual = [], predicted = [];
  result.fitted.forEach((v, i) => {
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      actual.push(values[i]);
      predicted.push(v);
    }
  });
  return { actual, predicted };
}

const modelFlags = {
  naive: 1, seasonal_naive: 1, moving_average: 1, weighted_ma: 1, ses: 1, holt: 1,
  hw_add: 1, hw_mult: 1, linear_reg: 1, poly_reg: 1, arima: 1, sarima: 1,
  ets: 1, prophet: 1, theta: 1
};
const results = Models.runAll(values, {
  horizon: 12, seasonalPeriod: 12, models: modelFlags,
  hasTrend: true, hasSeasonality: true
});

let maxDiff = 0;
const rows = [];
console.log('\n' + 'MODEL'.padEnd(30) + 'N'.padStart(3) + '  firstFit  ' +
  'MAE(app)'.padStart(11) + 'MAE(indep)'.padStart(12) +
  'RMSE(app)'.padStart(12) + 'RMSE(indep)'.padStart(13) +
  'MAPE(app)'.padStart(11) + 'MAPE(indep)'.padStart(12) + '  match');
for (const r of results) {
  const { actual, predicted } = pairs(r);
  const app = {
    mae: Utils.mae(actual, predicted),
    rmse: Utils.rmse(actual, predicted),
    mape: Utils.mape(actual, predicted),
    r2: Utils.r2(actual, predicted)
  };
  const indep = {
    mae: plainMAE(actual, predicted),
    rmse: plainRMSE(actual, predicted),
    mape: plainMAPE(actual, predicted),
    r2: plainR2(actual, predicted)
  };
  const diffs = ['mae', 'rmse', 'mape', 'r2'].map(k => Math.abs(app[k] - indep[k]));
  const rowMax = Math.max(...diffs);
  maxDiff = Math.max(maxDiff, rowMax);
  const firstFit = r.fitted.findIndex(v => v !== null && Number.isFinite(v));
  rows.push({
    name: r.name, n: actual.length, firstFit,
    fitted: r.fitted, forecast: r.forecast,
    params: r.params || null,
    appMetrics: app, independentMetrics: indep
  });
  console.log(
    r.name.padEnd(30) + String(actual.length).padStart(3) + String(firstFit).padStart(11) +
    app.mae.toFixed(6).padStart(11) + indep.mae.toFixed(6).padStart(12) +
    app.rmse.toFixed(6).padStart(12) + indep.rmse.toFixed(6).padStart(13) +
    app.mape.toFixed(6).padStart(11) + indep.mape.toFixed(6).padStart(12) +
    '  ' + (rowMax < 1e-9 ? 'OK' : 'DIFF ' + rowMax)
  );
}
console.log('\nmax |app - independent| across all 15 models:', maxDiff);

// Sanity: fitted arrays must not contain values the model could not know at
// that point (look-ahead checks are done per model in audit_reference.py).
const out = {
  generatedAt: new Date().toISOString(),
  dates: dates.map(d => Utils.formatDate(d)),
  values,
  rows
};
const outPath = path.join(os.tmpdir(), 'forecasttool-audit.json');
fs.writeFileSync(outPath, JSON.stringify(out));
console.log('wrote', outPath);
