// Prints every intermediate value used in docs/WALKTHROUGH.md, computed from
// data/sample_forecast_data.csv using the app's own js/utils.js and js/models.js.
// Usage: node dev/compute-walkthrough.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Math, Date, Number, isNaN, Array, Object, String, Infinity });
for (const f of ['js/utils.js', 'js/models.js', 'js/data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { Utils, Models, DataLoader } = vm.runInContext('({ Utils, Models, DataLoader })', ctx);

// --- parse the frozen CSV exactly like the browser does -------------------
const text = fs.readFileSync(path.join(root, 'data/sample_forecast_data.csv'), 'utf8').trim();
const lines = text.split(/\r?\n/);
const head = lines[0].split(',');
const rows = lines.slice(1).map(l => {
  const cells = l.split(',');
  const o = {};
  head.forEach((h, i) => { const v = cells[i]; o[h] = v !== '' && !isNaN(Number(v)) ? Number(v) : v; });
  return o;
});
const { dates, values } = DataLoader.extractSeries(rows, 'Date', 'Volume');
const n = values.length;
const r6 = x => Math.round(x * 1e6) / 1e6;
const f = (x, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : String(x));

console.log('=== 0. DATA ===');
console.log('rows:', n, '| date range:', Utils.formatDate(dates[0]), '->', Utils.formatDate(dates[n - 1]));
console.log('first 12 volumes:', values.slice(0, 12).join(', '));
console.log('last 12 volumes:', values.slice(-12).join(', '));
console.log('mean', f(Utils.mean(values)), '| std', f(Utils.std(values)),
  '| min', Utils.min(values), '| max', Utils.max(values), '| sum', Utils.sum(values));
console.log('freq:', Utils.detectFrequency(dates.map(d => Utils.formatDate(d))));

// --- 1. metrics on a 6-row window, naive forecast -------------------------
console.log('\n=== 1. METRICS WORKED EXAMPLE (first 6 rows, naive one-step) ===');
const A = values.slice(0, 6);
const P = [A[0], A[0], A[1], A[2], A[3], A[4]];   // naive fitted: y[0], y[t-1]
console.log('actual   A:', A.join(', '));
console.log('predicted P:', P.join(', '));
const res = A.map((a, i) => a - P[i]);
console.log('residual e=A-P:', res.map(v => r6(v)).join(', '));
console.log('|e|      :', res.map(v => Math.abs(v)).join(', '), '=> sum', Utils.sum(res.map(Math.abs)));
console.log('e^2      :', res.map(v => v * v).join(', '), '=> sum', Utils.sum(res.map(v => v * v)));
console.log('|e/A|*100:', A.map((a, i) => r6(Math.abs(res[i] / a) * 100)).join(', '));
const mA = Utils.mean(A);
console.log('mean(A)  :', f(mA), '| SStot = Σ(A-mean)^2 =', f(Utils.sum(A.map(a => (a - mA) ** 2))));
console.log('MAE  =', f(Utils.mae(A, P), 6), '| RMSE =', f(Utils.rmse(A, P), 6),
  '| MAPE =', f(Utils.mape(A, P), 6), '| R2 =', f(Utils.r2(A, P), 6));

// --- 2. OLS trend ---------------------------------------------------------
console.log('\n=== 2. LINEAR REGRESSION (all 36) ===');
const lr = Models.linearRegression(values, 12);
const xbar = (n - 1) / 2, ybar = Utils.mean(values);
let num = 0, den = 0;
for (let i = 0; i < n; i++) { num += (i - xbar) * (values[i] - ybar); den += (i - xbar) ** 2; }
const b = num / den, a = ybar - b * xbar;
console.log('xbar =', xbar, '| ybar =', f(ybar), '| Σ(x-xbar)(y-ybar) =', f(num, 2), '| Σ(x-xbar)^2 =', den);
console.log('slope b =', f(b, 6), '| intercept a =', f(a, 6));
console.log('fitted[0] =', f(lr.fitted[0]), '| fitted[35] =', f(lr.fitted[35]));
console.log('forecast 1..3:', lr.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

// --- 3. SES ---------------------------------------------------------------
console.log('\n=== 3. SES (Nelder-Mead) ===');
const ses = Models.ses(values, 12);
console.log('alpha =', f(ses.params.alpha, 6), '| SSE =', f(ses.params.sse, 1),
  '| final level =', f(ses.params.level, 4));
console.log('forecast (flat):', f(ses.forecast[0], 4), 'x 12');

// --- 4. Holt --------------------------------------------------------------
console.log('\n=== 4. HOLT (Nelder-Mead over alpha, beta and initial states) ===');
const holt = Models.holtLinear(values, 12);
console.log('alpha =', f(holt.params.alpha, 6), '| beta =', f(holt.params.beta, 6),
  '| SSE =', f(holt.params.sse, 1));
console.log('initial L0 =', f(holt.params.initialLevel, 4),
  '| initial T0 =', f(holt.params.initialTrend, 4));
console.log('final level L =', f(holt.params.level, 4), '| final trend T =', f(holt.params.trend, 4));
console.log('f1 = L+T =', f(holt.params.level + holt.params.trend, 4),
  '| f2 =', f(holt.params.level + 2 * holt.params.trend, 4));
console.log('model forecast 1..3:', holt.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

// --- 5. Holt-Winters additive --------------------------------------------
console.log('\n=== 5. HOLT-WINTERS ADDITIVE ===');
const m = 12;
const hw = Models.holtWinters(values, 12, 12);
const hp = hw.params;
console.log('chosen alpha/beta/gamma =', f(hp.alpha, 6), '/', f(hp.beta, 6), '/', f(hp.gamma, 6),
  '| SSE =', f(hp.sse, 1));
console.log('initial L0 =', f(hp.initialLevel, 4), '| initial T0 =', f(hp.initialTrend, 4));
console.log('initial S[0..3] =', hp.initialSeasonal.slice(0, 4).map(v => f(v, 2)).join(', '));
console.log('final L =', f(hp.level, 4), '| final T =', f(hp.trend, 4));
console.log('final S[0..3] =', hp.seasonal.slice(0, 4).map(v => f(v, 2)).join(', '));
console.log('f1 = L + T + S[n%12] =', f(hp.level + hp.trend + hp.seasonal[n % m], 4));
console.log('model forecast 1..3:', hw.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

// --- 6. seasonal naive ----------------------------------------------------
console.log('\n=== 6. SEASONAL NAIVE ===');
const sn = Models.seasonalNaive(values, 12, 12);
console.log('last 12 values (= forecast 1..12):', sn.forecast.join(', '));

// --- 7. moving average ----------------------------------------------------
console.log('\n=== 7. MOVING AVERAGE (window chosen by SSE) ===');
const sma = Models.sma(values, 12, 12);
const k = sma.params.window;
console.log('chosen window k =', k, '| SSE =', f(sma.params.sse, 1));
console.log(`fitted[${k}] = mean(values[0..${k - 1}]) =`, f(sma.fitted[k], 4),
  `(actual at ${k} =`, values[k], ')');
console.log('last k values:', values.slice(-k).join(', '));
console.log('forecast (flat last-k mean) =', f(sma.forecast[0], 4), 'x 12');
console.log('first non-null index =', sma.fitted.findIndex(v => v !== null));

// --- 8. ETS, Prophet-style, Theta -----------------------------------------
console.log('\n=== 8. ETS / PROPHET-STYLE / THETA ===');
const ets = Models.ets(values, 12, 12, true, true);
console.log('ETS selected:', ets.params.model,
  '| alpha', ets.params.alpha, '| beta', ets.params.beta,
  '| gamma', ets.params.gamma, '| phi', ets.params.phi);
console.log('ETS SSE =', f(ets.params.sse, 2), '| AICc =', f(ets.params.aicc, 4),
  '| first non-null fitted =', ets.fitted.findIndex(v => v !== null));
console.log('ETS forecast 1..3:', ets.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

const pro = Models.prophet(values, 12, 12, true);
console.log('Prophet changepoints =', pro.params.changepoints.join(', '),
  '| Fourier order =', pro.params.fourierOrder, '| ridge =', pro.params.ridge);
console.log('Prophet forecast 1..3:', pro.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

const th = Models.theta(values, 12, 12, true);
console.log('Theta alpha =', f(th.params.alpha, 2), '| b0 =', f(th.params.b0, 4),
  '| seasonal =', th.params.seasonal, '| first non-null fitted =',
  th.fitted.findIndex(v => v !== null));
console.log('Theta forecast 1..3:', th.forecast.slice(0, 3).map(v => f(v, 2)).join(', '));

// --- 9. alignment fix: fitted[i] is now scored against values[i] -----------
console.log('\n=== 9. ALIGNMENT FIX: app vs old buggy behaviour ===');
function alignedScore(r) {
  const act = [], pred = [];
  r.fitted.forEach((v, i) => { if (v !== null && v !== undefined && Number.isFinite(v)) { act.push(values[i]); pred.push(v); } });
  return { mae: Utils.mae(act, pred), rmse: Utils.rmse(act, pred), mape: Utils.mape(act, pred), r2: Utils.r2(act, pred) };
}
function oldBuggyScore(r) {
  const inS = r.fitted.filter(v => v !== null);
  const act = values.slice(0, inS.length);
  return { mae: Utils.mae(act, inS), rmse: Utils.rmse(act, inS) };
}
console.log('MA   fixed app:', JSON.stringify(alignedScore(sma), (k, v) => typeof v === 'number' ? r6(v) : v));
console.log('MA   old buggy app:', JSON.stringify(oldBuggyScore(sma), (k, v) => typeof v === 'number' ? r6(v) : v));

// --- 10. final comparison table ------------------------------------------
console.log('\n=== 10. COMPARISON TABLE (common window, as app.js now computes it) ===');
const flags = Object.fromEntries(['naive', 'seasonal_naive', 'moving_average', 'weighted_ma', 'ses', 'holt',
  'hw_add', 'hw_mult', 'linear_reg', 'poly_reg', 'arima', 'sarima', 'ets', 'prophet', 'theta'].map(k => [k, 1]));
const results = Models.runAll(values, {
  horizon: 12, seasonalPeriod: 12, models: flags,
  hasTrend: true, hasSeasonality: true
});
const start = Math.max(...results.map(r => r.fitted.findIndex(v => v !== null && Number.isFinite(v))));
console.log('common window starts at index', start, '=>', n - start, 'months');
for (const r of results) {
  const act = [], pred = [];
  for (let i = start; i < n; i++) {
    if (Number.isFinite(r.fitted[i])) { act.push(values[i]); pred.push(r.fitted[i]); }
  }
  if (!act.length) continue;
  console.log(f(r.name, 30), 'N', String(act.length).padStart(2),
    'MAE', f(Utils.mae(act, pred), 3), 'RMSE', f(Utils.rmse(act, pred), 3),
    'MAPE', f(Utils.mape(act, pred), 2), 'R2', f(Utils.r2(act, pred), 3),
    'f1', f(r.forecast[0], 2));
}
