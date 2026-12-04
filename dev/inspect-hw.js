// Temporary diagnostic: HW initialization variants.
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
const sp = 12, n = values.length;

function run(initMode, a, b, g, warm) {
  const L0 = Utils.mean(values.slice(0, sp));
  const T0 = (Utils.mean(values.slice(sp, 2 * sp)) - L0) / sp;
  let L = L0, T = T0;
  const S = [];
  for (let i = 0; i < sp; i++) S.push(values[i] - L);
  if (initMode === 'center') {
    const m = Utils.mean(S);
    for (let i = 0; i < sp; i++) S[i] -= m;
  }
  const fitted = new Array(n).fill(null);
  let sse = 0, count = 0;
  const start = warm ? 0 : sp;
  for (let t = start; t < n; t++) {
    const sPrev = S[t % sp];
    const pred = L + T + sPrev;
    const e = values[t] - pred;
    if (t >= sp) { sse += e * e; count++; }
    const pL = L;
    L = a * (values[t] - sPrev) + (1 - a) * (pL + T);
    T = b * (L - pL) + (1 - b) * T;
    S[t % sp] = g * (values[t] - L) + (1 - g) * sPrev;
  }
  return { rmse: Math.sqrt(sse / count), count };
}
for (const mode of ['raw', 'center']) {
  for (const warm of [false, true]) {
    let best = { rmse: Infinity };
    for (let a = 0.01; a <= 0.991; a += 0.02) {
      for (let b = 0; b <= 0.991; b += 0.02) {
        for (let g = 0.01; g <= 0.991; g += 0.02) {
          const r = run(mode, a, b, g, warm);
          if (r.rmse < best.rmse) best = { a, b, g, ...r };
        }
      }
    }
    console.log(mode, 'warm=' + warm, best);
  }
}
