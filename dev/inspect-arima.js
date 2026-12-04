// Temporary diagnostic: ARIMA/SARIMA selected orders, fit coverage, params.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Models, DataLoader } = vm.runInContext('({ Models, DataLoader })', ctx);
const rows = DataLoader.generateSampleData();
const { values } = DataLoader.extractSeries(rows, 'Date', 'Volume');

for (const [label, r] of [['ARIMA', Models.arima(values, 12)], ['SARIMA', Models.sarima(values, 12, 12)]]) {
  const idx = r.fitted.map((v, i) => v == null ? null : i).filter(v => v != null);
  console.log(label, 'order', r.params.order, 'seasonal', r.params.seasonalOrder, 'mu', r.params.mu?.toFixed(3),
    'aicc', r.params.aicc?.toFixed(2), 'n', r.params.n);
  console.log('  fitted range', idx[0], '->', idx[idx.length - 1], 'count', idx.length);
  console.log('  fitted head', idx.slice(0, 5).map(i => `${i}:${r.fitted[i].toFixed(1)}`).join(' '));
  console.log('  forecast', r.forecast.map(v => +v.toFixed(1)));
}

// Examine the seasonal-diff series lengths
const z = Models._seasonalDiff(values, 1, 12);
console.log('orig', values.length, 'seasonal-diff', z.length, 'd', Models._selectDiffOrder(z, 2));
const d = Models._selectDiffOrder(z, 2);
const w = Models._diff(z, d);
console.log('w length', w.length, 'adf z', Models._adfStat(z).toFixed(2), 'adf w', Models._adfStat(w).toFixed(2));
