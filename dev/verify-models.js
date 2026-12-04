// Headless verification harness for the forecasting tool.
// Runs the real js/utils.js + js/models.js + js/data-loader.js in Node (no DOM needed).
// Usage: node dev/verify-models.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
// top-level `const` lives in the context's lexical scope, not on the global object
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);

const rows = DataLoader.generateSampleData();
const { dates, values } = DataLoader.extractSeries(rows, 'Date', 'Volume');

console.log('rows:', rows.length, '| series:', values.length, '| first/last date:',
  Utils.formatDate(dates[0]), '->', Utils.formatDate(dates[dates.length - 1]));
console.log('detected frequency:', Utils.detectFrequency(dates.map(d => Utils.formatDate(d))));
console.log('trend:', Utils.detectTrend(values));
console.log('seasonality(sp=12):', Utils.detectSeasonality(values, 12));
console.log('quality:', Utils.dataQuality(values), '| anomalies:', Utils.detectAnomalies(values));

const modelFlags = {
  naive: 1, seasonal_naive: 1, moving_average: 1, weighted_ma: 1, ses: 1, holt: 1,
  hw_add: 1, hw_mult: 1, linear_reg: 1, poly_reg: 1, arima: 1, sarima: 1,
  ets: 1, prophet: 1, theta: 1
};
const results = Models.runAll(values, {
  horizon: 12, seasonalPeriod: 12, models: modelFlags,
  hasTrend: true, hasSeasonality: true
});

const pad = (s, n) => String(s).padEnd(n);
const num = (v, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : String(v));

// Mirrors App.alignedPairs(): fitted[i] is compared with values[i], never shifted.
function pairs(r) {
  const actual = [], predicted = [];
  r.fitted.forEach((v, i) => {
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      actual.push(values[i]);
      predicted.push(v);
    }
  });
  return { actual, predicted };
}

console.log('\n' + pad('MODEL', 30) + pad('MAE', 10) + pad('RMSE', 10) + pad('MAPE', 9) + pad('R2', 9) + pad('N', 5) + 'fc[0..2]');
for (const r of results) {
  const { actual, predicted } = pairs(r);
  console.log(
    pad(r.name, 30) +
    pad(num(Utils.mae(actual, predicted)), 10) +
    pad(num(Utils.rmse(actual, predicted)), 10) +
    pad(num(Utils.mape(actual, predicted), 2), 9) +
    pad(num(Utils.r2(actual, predicted)), 9) +
    pad(actual.length, 5) +
    r.forecast.slice(0, 3).map(v => num(v, 1)).join(' / ')
  );
}

console.log('\n--- alignment check: fitted[i] vs values[i] ---');
const sma = Models.sma(values, 12, 12);
const firstIdx = sma.fitted.findIndex(v => v !== null);
const smaPairs = pairs(sma);
console.log('first non-null fitted index:', firstIdx, '(window =', firstIdx, ')');
console.log('fitted[firstIdx] =', num(smaPairs.predicted[0]), 'vs values[firstIdx] =', smaPairs.actual[0], '(same month: aligned)');
const oldInS = sma.fitted.filter(v => v !== null);
const oldAct = values.slice(0, oldInS.length);
console.log('old buggy RMSE:', num(Utils.rmse(oldAct, oldInS)), '-> fixed RMSE:', num(Utils.rmse(smaPairs.actual, smaPairs.predicted)));

console.log('\n--- min/max/best selection as app.js does it ---');
const m = results.map(r => {
  const { actual, predicted } = pairs(r);
  return { name: r.name, rmse: Utils.rmse(actual, predicted), mape: Utils.mape(actual, predicted) };
}).filter(x => Number.isFinite(x.rmse));
console.log('best by RMSE:', m.reduce((a, b) => (a.rmse < b.rmse ? a : b)).name);
console.log('best by MAPE (table highlight):', m.reduce((a, b) => (a.mape < b.mape ? a : b)).name);
