const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);

const csv = fs.readFileSync(path.join(root, 'data/sample_forecast_data.csv'), 'utf8').trim().split(/\r?\n/);
const header = csv[0].split(',');
const di = header.indexOf('Date'), vi = header.indexOf('Volume');
const rows = csv.slice(1).map(line => { const c = line.split(','); return { Date: c[di], Volume: Number(c[vi]) }; });
const { values } = DataLoader.extractSeries(rows, 'Date', 'Volume');

const flags = Object.fromEntries(['naive', 'seasonal_naive', 'moving_average', 'weighted_ma', 'ses', 'holt',
  'hw_add', 'hw_mult', 'linear_reg', 'poly_reg', 'arima', 'sarima', 'ets', 'prophet', 'theta'].map(k => [k, 1]));
const results = Models.runAll(values, { horizon: 12, seasonalPeriod: 12, models: flags, hasTrend: true, hasSeasonality: true });

function metricsFrom(start) {
  return results.map(r => {
    const a = [], p = [];
    for (let i = start; i < values.length; i++) {
      const v = r.fitted[i];
      if (v !== null && Number.isFinite(v)) { a.push(values[i]); p.push(v); }
    }
    if (!a.length) return { name: r.name, n: 0, mae: NaN, rmse: NaN, mape: NaN, r2: NaN };
    return { name: r.name, n: a.length, mae: Utils.mae(a, p), rmse: Utils.rmse(a, p), mape: Utils.mape(a, p), r2: Utils.r2(a, p) };
  });
}

const firsts = results.map(r => r.fitted.findIndex(v => v !== null && Number.isFinite(v)));
const start = Math.max(...firsts);
console.log('\n=== common window: index ' + start + ' onwards (' + (values.length - start) + ' months) ===');
const rows2 = metricsFrom(start).sort((x, y) => x.rmse - y.rmse);
for (const r of rows2) {
  console.log(
    r.name.padEnd(30) + 'N=' + String(r.n).padStart(3) +
    ' MAE=' + r.mae.toFixed(3).padStart(9) +
    ' RMSE=' + r.rmse.toFixed(3).padStart(9) +
    ' MAPE=' + r.mape.toFixed(2).padStart(6) +
    ' R2=' + r.r2.toFixed(4).padStart(8)
  );
}
