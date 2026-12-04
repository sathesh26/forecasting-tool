// Reference holdout check: train on the first 24 months, forecast the last 12.
// The app's "Holdout Validation" mode runs the same split (App.computeValidation).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);
const { values } = DataLoader.extractSeries(DataLoader.generateSampleData(), 'Date', 'Volume');
const H = 12;
const train = values.slice(0, values.length - H);
const test = values.slice(values.length - H);
const flags = { naive: 1, seasonal_naive: 1, moving_average: 1, weighted_ma: 1, ses: 1, holt: 1, hw_add: 1, hw_mult: 1, linear_reg: 1, poly_reg: 1, arima: 1, sarima: 1, ets: 1, prophet: 1, theta: 1 };
const all = Models.runAll(train, { horizon: H, seasonalPeriod: 12, models: flags, hasTrend: true, hasSeasonality: true });
console.log('train', train.length, 'test', test.length);
for (const r of all) {
  const mae = Utils.mae(test, r.forecast), rmse = Utils.rmse(test, r.forecast), mape = Utils.mape(test, r.forecast);
  console.log(r.name.padEnd(30), 'MAE', mae.toFixed(2).padStart(9), 'RMSE', rmse.toFixed(2).padStart(9), 'MAPE', mape.toFixed(2).padStart(6), 'fc', r.forecast.map(v => +v.toFixed(0)).join('/'));
}
