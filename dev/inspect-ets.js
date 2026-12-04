// Temporary diagnostic: ETS MLE fit vs statsmodels reference.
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
const t0 = Date.now();
const ets = Models.ets(values, 12, 12, true, true);
console.log('ms', Date.now() - t0);
console.log(ets.params);
console.log('fitted first/last', ets.fitted.findIndex(v => v != null), ets.fitted.filter(v => v != null).length);
console.log('forecast', ets.forecast.map(v => +v.toFixed(1)));
const hw = Models.holtWinters(values, 12, 12);
console.log('HW', hw.params.alpha.toFixed(3), hw.params.beta.toFixed(3), hw.params.gamma.toFixed(3), 'sse', hw.params.sse.toFixed(0));
