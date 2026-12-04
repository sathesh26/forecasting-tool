// Temporary diagnostic: compare Nelder-Mead optimum vs coarse grid for HW/ETS.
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

const hw = Models.holtWinters(values, 12, 12);
console.log('HW params', hw.params.alpha, hw.params.beta, hw.params.gamma, 'SSE', hw.params.sse);
const ets = Models.ets(values, 12, 12, true, true);
console.log('ETS', ets.params.model, ets.params.alpha, ets.params.beta, ets.params.gamma, ets.params.phi, 'SSE', ets.params.sse);

// brute force fine-ish grid using the internal run
const init = Models._hwInit(values, 12, false);
function runHW(a, b, g) {
  let L = init.L, T = init.T;
  const S = init.S.slice();
  let sse = 0, count = 0;
  for (let t = 12; t < values.length; t++) {
    const sPrev = S[t % 12];
    const pred = L + T + sPrev;
    const e = values[t] - pred;
    sse += e * e; count++;
    const pL = L;
    L = a * (values[t] - sPrev) + (1 - a) * (pL + T);
    T = b * (L - pL) + (1 - b) * T;
    S[t % 12] = g * (values[t] - L) + (1 - g) * sPrev;
  }
  return sse;
}
let best = { sse: Infinity };
for (let a = 0.01; a <= 0.991; a += 0.02) {
  for (let b = 0; b <= 0.991; b += 0.02) {
    for (let g = 0.01; g <= 0.991; g += 0.02) {
      const sse = runHW(a, b, g);
      if (sse < best.sse) best = { a, b, g, sse };
    }
  }
}
console.log('grid best', best);

// Check Nelder-Mead on the same function from several starts
for (const x0 of [[0.3, 0.1, 0.1], [0.1, 0.05, 0.1], [0.5, 0.2, 0.3], [best.a, best.b, best.g]]) {
  const x = Models._nelderMead(v => runHW(v[0], v[1], v[2]), x0, [[1e-4, 0.9999], [0, 0.9999], [0, 0.9999]], 350, 1e-10);
  console.log('NM from', x0, '->', x.map(v => +v.toFixed(4)), 'SSE', runHW(x[0], x[1], x[2]).toFixed(2));
}
