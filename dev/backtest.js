// Temporary diagnostic: out-of-sample backtest on the bundled sample.
// Train on the first 24 months, forecast the last 12 (2026), compare to actual.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);
const rows = DataLoader.generateSampleData();
const { values } = DataLoader.extractSeries(rows, 'Date', 'Volume');
const H = 12;
const train = values.slice(0, values.length - H);
const test = values.slice(values.length - H);
const flags = { naive: 1, seasonal_naive: 1, moving_average: 1, weighted_ma: 1, ses: 1, holt: 1, hw_add: 1, hw_mult: 1, linear_reg: 1, poly_reg: 1, arima: 1, sarima: 1, ets: 1, prophet: 1, theta: 1 };
const all = Models.runAll(train, { horizon: H, seasonalPeriod: 12, models: flags, hasTrend: true, hasSeasonality: true });
const scored = all.map(r => {
  const fc = r.forecast;
  const mae = Utils.mae(test, fc);
  const rmse = Utils.rmse(test, fc);
  const mape = Utils.mape(test, fc);
  return { name: r.name, mae, rmse, mape, fc };
}).filter(r => Number.isFinite(r.rmse)).sort((a, b) => a.rmse - b.rmse);
console.log('=== holdout 2026 (train 24, test 12) ===');
for (const r of scored) console.log(r.name.padEnd(30), 'MAE', r.mae.toFixed(2).padStart(9), 'RMSE', r.rmse.toFixed(2).padStart(9), 'MAPE', r.mape.toFixed(2).padStart(6), 'fc0..2', r.fc.slice(0, 3).map(v => v.toFixed(0)).join('/'));

// One-step-ahead rolling origin over the last 12 months.
console.log('\n=== rolling one-step over last 12 months ===');
const one = all.map(r => ({ name: r.name })).filter(r => r.name);
const stepScores = [];
for (const r of all) {
  let sse = 0, sae = 0, smape = 0, n = 0;
  for (let i = values.length - H; i < values.length; i++) {
    const tr = values.slice(0, i);
    const res = Models.runAll(tr, { horizon: 1, seasonalPeriod: 12, models: flags, hasTrend: true, hasSeasonality: true }).find(x => x.name === r.name);
    if (!res) continue;
    const p = res.forecast[0];
    if (!Number.isFinite(p)) continue;
    const a = values[i];
    sse += (a - p) ** 2; sae += Math.abs(a - p); smape += Math.abs(a - p) / Math.max(1, Math.abs(a)); n++;
  }
  stepScores.push({ name: r.name, rmse: Math.sqrt(sse / n), mae: sae / n, mape: smape / n * 100, n });
}
stepScores.sort((a, b) => a.rmse - b.rmse);
for (const r of stepScores) console.log(r.name.padEnd(30), 'MAE', r.mae.toFixed(2).padStart(9), 'RMSE', r.rmse.toFixed(2).padStart(9), 'MAPE', r.mape.toFixed(2).padStart(6), 'n', r.n);
