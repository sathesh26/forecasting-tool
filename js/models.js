const Models = {
    // =====================================================================
    // Shared numerical helpers
    // =====================================================================

    _binomial(n, k) {
        if (k < 0 || k > n) return 0;
        let out = 1;
        for (let i = 1; i <= k; i++) out = out * (n - k + i) / i;
        return out;
    },

    // Bounded Nelder-Mead. Parameters outside [lo, hi] are treated as
    // infeasible; the initial point must be feasible.
    _nelderMead(f, x0, bounds, maxIter = 400, tol = 1e-10) {
        const n = x0.length;
        if (!n) return x0.slice();
        const feasible = x => {
            for (let i = 0; i < n; i++) {
                if (x[i] < bounds[i][0] - 1e-12 || x[i] > bounds[i][1] + 1e-12) return false;
            }
            return true;
        };
        const evalF = x => {
            if (!feasible(x)) return Infinity;
            const v = f(x);
            return Number.isFinite(v) ? v : Infinity;
        };

        const step = bounds.map(([lo, hi], i) => {
            const span = hi - lo;
            if (!(span > 1e-12)) return 0;
            return Math.min(span * 0.12, span * 0.4);
        });
        let simplex = [x0.slice()];
        for (let i = 0; i < n; i++) {
            const p = x0.slice();
            if (p[i] + step[i] <= bounds[i][1]) p[i] += step[i];
            else p[i] -= step[i];
            simplex.push(p);
        }
        let fv = simplex.map(evalF);
        let best = simplex[0].slice(), bestV = fv[0];

        for (let it = 0; it < maxIter; it++) {
            const order = simplex.map((_, i) => i).sort((a, b) => fv[a] - fv[b]);
            simplex = order.map(i => simplex[i]);
            fv = order.map(i => fv[i]);
            if (fv[0] < bestV) { bestV = fv[0]; best = simplex[0].slice(); }

            let spread = 0;
            for (let i = 1; i <= n; i++) {
                for (let j = 0; j < n; j++) spread = Math.max(spread, Math.abs(simplex[i][j] - simplex[0][j]));
            }
            if (spread < tol || !Number.isFinite(fv[0])) break;

            const centroid = new Array(n).fill(0);
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) centroid[j] += simplex[i][j] / n;
            const worst = simplex[n];
            const xr = centroid.map((c, j) => c + (c - worst[j]));
            const fr = evalF(xr);
            if (fr < fv[0]) {
                const xe = centroid.map((c, j) => c + 2 * (xr[j] - c));
                const fe = evalF(xe);
                if (fe < fr) { simplex[n] = xe; fv[n] = fe; }
                else { simplex[n] = xr; fv[n] = fr; }
            } else if (fr < fv[n - 1]) {
                simplex[n] = xr; fv[n] = fr;
            } else {
                const xc = centroid.map((c, j) => c + 0.5 * (worst[j] - c));
                const fc = evalF(xc);
                if (fc < fv[n]) { simplex[n] = xc; fv[n] = fc; }
                else {
                    for (let i = 1; i <= n; i++) {
                        simplex[i] = simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j]));
                        fv[i] = evalF(simplex[i]);
                    }
                }
            }
        }
        const idx = fv.indexOf(Math.min(...fv));
        if (fv[idx] < bestV) { bestV = fv[idx]; best = simplex[idx].slice(); }
        return best;
    },

    _inverse(A) {
        const n = A.length;
        const aug = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
        for (let col = 0; col < n; col++) {
            let pivot = col;
            for (let r = col + 1; r < n; r++) {
                if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
            }
            if (Math.abs(aug[pivot][col]) < 1e-14) return null;
            [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
            const p = aug[col][col];
            for (let k = 0; k < 2 * n; k++) aug[col][k] /= p;
            for (let r = 0; r < n; r++) {
                if (r === col) continue;
                const f = aug[r][col];
                if (f === 0) continue;
                for (let k = 0; k < 2 * n; k++) aug[r][k] -= f * aug[col][k];
            }
        }
        return aug.map(row => row.slice(n));
    },

    _olsMulti(X, y) {
        const n = y.length;
        if (!n || !X.length) return null;
        const p = X[0].length;
        const xtx = Array.from({ length: p }, () => Array(p).fill(0));
        const xty = Array(p).fill(0);
        for (let i = 0; i < n; i++) {
            for (let r = 0; r < p; r++) {
                xty[r] += X[i][r] * y[i];
                for (let c = 0; c < p; c++) xtx[r][c] += X[i][r] * X[i][c];
            }
        }
        const inv = this._inverse(xtx);
        if (!inv) return null;
        const coeffs = inv.map(row => row.reduce((s, v, j) => s + v * xty[j], 0));
        let sse = 0;
        for (let i = 0; i < n; i++) {
            let pred = 0;
            for (let j = 0; j < p; j++) pred += X[i][j] * coeffs[j];
            sse += (y[i] - pred) ** 2;
        }
        const sigma2 = sse / Math.max(1, n - p);
        const se = coeffs.map((_, i) => Math.sqrt(Math.max(0, sigma2 * inv[i][i])));
        return { coeffs, se, sse };
    },

    _polyFit(x, y, degree) {
        const n = x.length;
        const xm = Utils.mean(x);
        const xsd = Utils.std(x) || 1;
        const z = x.map(v => (v - xm) / xsd);
        const X = z.map(v => Array.from({ length: degree + 1 }, (_, j) => v ** j));
        const fit = this._olsMulti(X, y);
        if (!fit) return null;
        return {
            coeffs: fit.coeffs,
            predict: (xi) => {
                const zi = (xi - xm) / xsd;
                return fit.coeffs.reduce((s, c, j) => s + c * zi ** j, 0);
            }
        };
    },

    // Augmented Dickey-Fuller t-statistic for a unit root (constant, no trend).
    _adfStat(series) {
        const n = series.length;
        if (n < 10) return 0;
        const k = Math.min(2, Math.max(0, Math.floor(Math.cbrt(n - 1))));
        const dy = [];
        for (let i = 1; i < n; i++) dy.push(series[i] - series[i - 1]);
        const X = [], y = [];
        for (let t = k + 1; t < n; t++) {
            const row = [1, series[t - 1]];
            for (let i = 1; i <= k; i++) row.push(dy[t - i - 1]);
            X.push(row);
            y.push(dy[t - 1]);
        }
        const fit = this._olsMulti(X, y);
        if (!fit || !(fit.se[1] > 0)) return 0;
        return fit.coeffs[1] / fit.se[1];
    },

    _selectDiffOrder(series, maxD = 2) {
        let cur = series.slice(), d = 0;
        while (d < maxD) {
            if (this._adfStat(cur) < -2.87) break;
            const next = [];
            for (let i = 1; i < cur.length; i++) next.push(cur[i] - cur[i - 1]);
            cur = next;
            d++;
            if (cur.length < 8) break;
        }
        return Math.min(d, maxD);
    },

    _diff(series, d) {
        let out = series.slice();
        for (let k = 0; k < d; k++) {
            const next = [];
            for (let i = 1; i < out.length; i++) next.push(out[i] - out[i - 1]);
            out = next;
        }
        return out;
    },

    _seasonalDiff(series, D, m) {
        let out = series.slice();
        for (let k = 0; k < D; k++) {
            const next = [];
            for (let i = m; i < out.length; i++) next.push(out[i] - out[i - m]);
            out = next;
        }
        return out;
    },

    _arLags(p, P, m, phi, Phi) {
        const maxLag = p + P * m;
        const a = new Array(maxLag + 1).fill(0);
        for (let i = 1; i <= p; i++) a[i] += phi[i - 1];
        for (let j = 1; j <= P; j++) a[j * m] += Phi[j - 1];
        for (let i = 1; i <= p; i++) {
            for (let j = 1; j <= P; j++) a[i + j * m] -= phi[i - 1] * Phi[j - 1];
        }
        return a;
    },

    _maLags(q, Q, m, theta, Theta) {
        const maxLag = q + Q * m;
        const b = new Array(maxLag + 1).fill(0);
        for (let i = 1; i <= q; i++) b[i] += theta[i - 1];
        for (let j = 1; j <= Q; j++) b[j * m] += Theta[j - 1];
        for (let i = 1; i <= q; i++) {
            for (let j = 1; j <= Q; j++) b[i + j * m] += theta[i - 1] * Theta[j - 1];
        }
        return b;
    },

    _polyRoots(coeffs) {
        let c = coeffs.slice();
        while (c.length > 1 && Math.abs(c[c.length - 1]) < 1e-14) c.pop();
        const d = c.length - 1;
        if (d < 1) return [];
        const lead = c[d];
        const a = c.map(v => v / lead);
        const radius = 1 + Math.max(...a.slice(0, d).map(Math.abs));
        let roots = Array.from({ length: d }, (_, i) => {
            const ang = 2 * Math.PI * i / d + 0.4;
            return { re: radius * Math.cos(ang), im: radius * Math.sin(ang) };
        });
        const add = (u, v) => ({ re: u.re + v.re, im: u.im + v.im });
        const sub = (u, v) => ({ re: u.re - v.re, im: u.im - v.im });
        const mul = (u, v) => ({ re: u.re * v.re - u.im * v.im, im: u.re * v.im + u.im * v.re });
        const div = (u, v) => {
            const den = v.re * v.re + v.im * v.im + 1e-300;
            return { re: (u.re * v.re + u.im * v.im) / den, im: (u.im * v.re - u.re * v.im) / den };
        };
        const evalPoly = (z) => {
            let pr = 0, pi = 0;
            for (let i = d; i >= 0; i--) {
                const nr = pr * z.re - pi * z.im + a[i];
                const ni = pr * z.im + pi * z.re;
                pr = nr; pi = ni;
            }
            return { re: pr, im: pi };
        };
        for (let iter = 0; iter < 500; iter++) {
            let maxDelta = 0;
            for (let i = 0; i < d; i++) {
                const zi = roots[i];
                const num = evalPoly(zi);
                let den = { re: 1, im: 0 };
                for (let j = 0; j < d; j++) {
                    if (j !== i) den = mul(den, sub(zi, roots[j]));
                }
                const delta = div(num, den);
                roots[i] = sub(zi, delta);
                maxDelta = Math.max(maxDelta, Math.hypot(delta.re, delta.im));
            }
            if (maxDelta < 1e-11) break;
        }
        return roots;
    },

    _rootsOutside(coeffs, isAr) {
        const poly = [1];
        for (let l = 1; l < coeffs.length; l++) poly.push(isAr ? -coeffs[l] : coeffs[l]);
        const roots = this._polyRoots(poly);
        return roots.every(r => Number.isFinite(r.re) && Number.isFinite(r.im) && Math.hypot(r.re, r.im) > 1.0001);
    },

    _armaCss(w, ar, ma, mu, scoreStart) {
        const n = w.length;
        const e = new Array(n).fill(0);
        const start = Math.max(ar.length - 1, ma.length - 1);
        // AICc comparisons are only valid when every candidate order is scored
        // on the same observations. `scoreStart` forces that common window while
        // still letting each model use its own pre-sample for the recursion.
        const begin = Math.max(start, scoreStart || start);
        let sse = 0, count = 0;
        for (let t = 0; t < n; t++) {
            let pred = mu;
            for (let l = 1; l < ar.length; l++) if (t - l >= 0) pred += ar[l] * w[t - l];
            for (let l = 1; l < ma.length; l++) if (t - l >= 0) pred += ma[l] * e[t - l];
            if (t >= start) e[t] = w[t] - pred;
            if (t >= begin) {
                const err = e[t];
                sse += err * err;
                count++;
            }
        }
        return { sse, count, e, start: begin, modelStart: start };
    },

    _armaFit(w, p, q, m, P, Q, scoreStart) {
        const n = w.length;
        if (n < 8) return null;
        const mean = Utils.mean(w);
        const sd = Utils.std(w) || 1;
        const nCoef = p + P + q + Q;

        const make = (x) => {
            const mu = x[0];
            const phi = x.slice(1, 1 + p);
            const Phi = x.slice(1 + p, 1 + p + P);
            const theta = x.slice(1 + p + P, 1 + p + P + q);
            const Theta = x.slice(1 + p + P + q, 1 + p + P + q + Q);
            const ar = this._arLags(p, P, m, phi, Phi);
            const ma = this._maLags(q, Q, m, theta, Theta);
            if (!this._rootsOutside(ar, true) || !this._rootsOutside(ma, false)) return null;
            const css = this._armaCss(w, ar, ma, mu, scoreStart);
            return { mu, phi, Phi, theta, Theta, ar, ma, css };
        };
        const objective = x => {
            const r = make(x);
            return r ? r.css.sse : Infinity;
        };

        const x0 = [mean, ...Array(nCoef).fill(0.05)];
        const bounds = [[mean - 10 * sd, mean + 10 * sd], ...Array(nCoef).fill([-0.98, 0.98])];
        let best = this._nelderMead(objective, x0, bounds, 500, 1e-10);
        let fit = make(best);
        if (!fit) {
            const zero = [mean, ...Array(nCoef).fill(0)];
            best = this._nelderMead(objective, zero, bounds, 500, 1e-10);
            fit = make(best);
        }
        if (!fit) return null;

        const k = 1 + nCoef;
        const count = fit.css.count;
        const denom = count - k - 1;
        fit.aicc = fit.css.sse <= 0 ? -Infinity
            : count * Math.log(fit.css.sse / count) + 2 * k + (denom > 0 ? 2 * k * (k + 1) / denom : Infinity);
        fit.sse = fit.css.sse;
        fit.count = count;
        fit.k = k;
        return fit;
    },

    _armaForecast(w, ar, ma, mu, horizon, e) {
        const wF = w.slice(), eF = e.slice(), out = [];
        for (let k = 0; k < horizon; k++) {
            const t = wF.length;
            let pred = mu;
            for (let l = 1; l < ar.length; l++) if (t - l >= 0) pred += ar[l] * wF[t - l];
            for (let l = 1; l < ma.length; l++) if (t - l >= 0) pred += ma[l] * eF[t - l];
            wF.push(pred);
            eF.push(0);
            out.push(pred);
        }
        return out;
    },

    _integrateDiffForecast(wF, z, d) {
        const zF = z.slice();
        for (const wv of wF) {
            const t = zF.length;
            let val = wv;
            for (let i = 1; i <= d; i++) val += ((i % 2 === 1 ? 1 : -1) * this._binomial(d, i)) * zF[t - i];
            zF.push(val);
        }
        return zF.slice(z.length);
    },

    _integrateSeasonalForecast(zF, y, D, m) {
        const yF = y.slice();
        for (const zv of zF) {
            const t = yF.length;
            let val = zv;
            for (let i = 1; i <= D; i++) val -= ((-1) ** i * this._binomial(D, i)) * yF[t - i * m];
            yF.push(val);
        }
        return yF.slice(y.length);
    },

    _invertFit(fittedW, j, z, y, d, D, m) {
        let val = fittedW;
        const tz = j + d;
        for (let i = 1; i <= d; i++) val += ((i % 2 === 1 ? 1 : -1) * this._binomial(d, i)) * z[tz - i];
        const t = tz + D * m;
        for (let i = 1; i <= D; i++) val -= ((-1) ** i * this._binomial(D, i)) * y[t - i * m];
        return val;
    },

    _arimaResult(data, horizon, spec) {
        const { name, m, p, q, P, Q, d, D, fit, z, w } = spec;
        const fitted = new Array(data.length).fill(null);
        for (let j = fit.css.start; j < w.length; j++) {
            const t = j + D * m + d;
            if (t >= data.length) continue;
            fitted[t] = this._invertFit(w[j] - fit.css.e[j], j, z, data, d, D, m);
        }
        const wF = this._armaForecast(w, fit.ar, fit.ma, fit.mu, horizon, fit.css.e);
        const zF = this._integrateDiffForecast(wF, z, d);
        const forecast = this._integrateSeasonalForecast(zF, data, D, m);
        return {
            name, fitted, forecast,
            params: {
                order: [p, d, q], seasonalOrder: [P, D, Q, m],
                mu: fit.mu, ar: fit.ar, ma: fit.ma,
                phi: fit.phi, Phi: fit.Phi, theta: fit.theta, Theta: fit.Theta,
                aicc: fit.aicc, sse: fit.sse, n: fit.count
            }
        };
    },

    // When a model cannot be fitted on the sample it falls back to a simpler
    // method. Keep the label of the requested model (so the comparison table
    // never shows two rows called "ARIMA") and record the substitution in
    // params.fallback so the UI and docs can be explicit about it.
    _fallback(result, name, reason) {
        return {
            ...result,
            name,
            params: { ...(result.params || {}), fallback: reason }
        };
    },

    // =====================================================================
    // Baseline models
    // =====================================================================

    naive(data, horizon) {
        const n = data.length;
        const fitted = new Array(n).fill(null);
        for (let i = 1; i < n; i++) fitted[i] = data[i - 1];
        const last = data[n - 1];
        return { name: 'Naive Forecast', fitted, forecast: new Array(horizon).fill(last), params: {} };
    },

    seasonalNaive(data, horizon, sp) {
        sp = sp || 12;
        const n = data.length;
        const fitted = new Array(n).fill(null);
        for (let i = sp; i < n; i++) fitted[i] = data[i - sp];
        const forecast = [];
        for (let i = 1; i <= horizon; i++) forecast.push(data[n - sp + ((i - 1) % sp)]);
        return { name: 'Seasonal Naive', fitted, forecast, params: { period: sp } };
    },

    // FPP3 "average method": forecast is the mean of the last k observations
    // and stays flat for every horizon. k is selected by one-step SSE.
    sma(data, horizon) {
        const n = data.length;
        const maxK = Math.min(12, n - 1);
        let best = null;
        for (let k = (n >= 3 ? 2 : 1); k <= maxK; k++) {
            const fitted = new Array(n).fill(null);
            let sse = 0, count = 0;
            for (let t = k; t < n; t++) {
                let s = 0;
                for (let j = t - k; j < t; j++) s += data[j];
                const p = s / k;
                fitted[t] = p;
                sse += (data[t] - p) ** 2;
                count++;
            }
            if (count && (!best || sse < best.sse)) best = { k, fitted, sse };
        }
        if (!best) {
            const last = data[n - 1];
            return { name: 'Moving Average', fitted: new Array(n).fill(null), forecast: new Array(horizon).fill(last), params: { window: 1 } };
        }
        const avg = Utils.mean(data.slice(-best.k));
        return {
            name: 'Moving Average', fitted: best.fitted, forecast: new Array(horizon).fill(avg),
            params: { window: best.k, sse: best.sse }
        };
    },

    wma(data, horizon) {
        const n = data.length;
        const maxK = Math.min(12, n - 1);
        let best = null;
        for (let k = (n >= 3 ? 2 : 1); k <= maxK; k++) {
            const wSum = k * (k + 1) / 2;
            const fitted = new Array(n).fill(null);
            let sse = 0, count = 0;
            for (let t = k; t < n; t++) {
                let s = 0;
                for (let j = 0; j < k; j++) s += data[t - k + j] * (j + 1);
                const p = s / wSum;
                fitted[t] = p;
                sse += (data[t] - p) ** 2;
                count++;
            }
            if (count && (!best || sse < best.sse)) best = { k, fitted, sse };
        }
        if (!best) {
            const last = data[n - 1];
            return { name: 'Weighted Moving Average', fitted: new Array(n).fill(null), forecast: new Array(horizon).fill(last), params: { window: 1 } };
        }
        const wSum = best.k * (best.k + 1) / 2;
        const window = data.slice(-best.k);
        const val = window.reduce((s, v, j) => s + v * (j + 1), 0) / wSum;
        return {
            name: 'Weighted Moving Average', fitted: best.fitted, forecast: new Array(horizon).fill(val),
            params: { window: best.k, sse: best.sse }
        };
    },

    // =====================================================================
    // Exponential smoothing
    // =====================================================================

    _sesFit(data) {
        const n = data.length;
        const run = (alpha) => {
            let level = data[0];
            const fitted = new Array(n).fill(null);
            let sse = 0;
            for (let t = 1; t < n; t++) {
                fitted[t] = level;
                const e = data[t] - level;
                sse += e * e;
                level = alpha * data[t] + (1 - alpha) * level;
            }
            return { alpha, level, fitted, sse };
        };
        const x = this._nelderMead(a => run(a[0]).sse, [0.3], [[1e-4, 0.9999]], 250, 1e-10);
        return run(x[0]);
    },

    ses(data, horizon) {
        const n = data.length;
        if (n < 2) {
            const last = data[n - 1] || 0;
            return { name: 'Simple Exponential Smoothing', fitted: new Array(n).fill(null), forecast: new Array(horizon).fill(last), params: { alpha: 0.5 } };
        }
        const fit = this._sesFit(data);
        return {
            name: 'Simple Exponential Smoothing', fitted: fit.fitted,
            forecast: new Array(horizon).fill(fit.level),
            params: { alpha: fit.alpha, level: fit.level, sse: fit.sse }
        };
    },

    holtLinear(data, horizon) {
        const n = data.length;
        if (n < 3) return this._fallback(this.ses(data, horizon), "Holt's Linear Trend", 'SES (n < 3)');
        const lo = Math.min(...data), hi = Math.max(...data);
        const range = (hi - lo) || 1;
        const run = (alpha, beta, L0, T0) => {
            let L = L0, T = T0;
            const fitted = new Array(n).fill(null);
            let sse = 0;
            for (let t = 1; t < n; t++) {
                const pred = L + T;
                fitted[t] = pred;
                const e = data[t] - pred;
                sse += e * e;
                const pL = L;
                L = alpha * data[t] + (1 - alpha) * (pL + T);
                T = beta * (L - pL) + (1 - beta) * T;
            }
            return { alpha, beta, L0, T0, L, T, fitted, sse };
        };
        // Estimate the initial level/trend together with the smoothing
        // parameters. A poor fixed guess (e.g. b0 = y1 - y0) can trap the
        // smoother far from the least-squares trend, so the initial states are
        // free parameters in the same conditional-SSE objective.
        const x = this._nelderMead(
            v => run(v[0], v[1], v[2], v[3]).sse,
            [0.3, 0.1, data[0], data[1] - data[0]],
            [[1e-4, 0.9999], [0, 0.9999], [lo - range, hi + range], [-2 * range, 2 * range]],
            600, 1e-10
        );
        const fit = run(x[0], x[1], x[2], x[3]);
        const forecast = [];
        for (let h = 1; h <= horizon; h++) forecast.push(fit.L + h * fit.T);
        return {
            name: "Holt's Linear Trend", fitted: fit.fitted, forecast,
            params: { alpha: fit.alpha, beta: fit.beta, level: fit.L, trend: fit.T, initialLevel: fit.L0, initialTrend: fit.T0, sse: fit.sse }
        };
    },

    _hwInit(data, sp, multiplicative) {
        const n = data.length;
        const L = Utils.mean(data.slice(0, sp));
        const T = n >= 2 * sp ? (Utils.mean(data.slice(sp, 2 * sp)) - L) / sp : 0;
        const S = new Array(sp);
        if (multiplicative) {
            for (let i = 0; i < sp; i++) S[i] = L > 0 ? data[i] / L : 1;
            const m = Utils.mean(S);
            for (let i = 0; i < sp; i++) S[i] /= (m || 1);
        } else {
            for (let i = 0; i < sp; i++) S[i] = data[i] - L;
            const m = Utils.mean(S);
            for (let i = 0; i < sp; i++) S[i] -= m;
        }
        return { L, T, S };
    },

    _hwMleRun(data, horizon, sp, multiplicative, x) {
        const n = data.length;
        let k = 0;
        const alpha = x[k++], beta = x[k++], gamma = x[k++];
        let L = x[k++], T = x[k++];
        const S = new Array(sp);
        if (multiplicative) {
            let sum = 0;
            for (let j = 0; j < sp - 1; j++) { S[j] = x[k++]; sum += S[j]; }
            S[sp - 1] = sp - sum;
            if (S.some(v => !(v > 0))) return { sse: Infinity };
        } else {
            let sum = 0;
            for (let j = 0; j < sp - 1; j++) { S[j] = x[k++]; sum += S[j]; }
            S[sp - 1] = -sum;
        }

        const fitted = new Array(n).fill(null);
        let sse = 0;
        const L0 = L, T0 = T, S0 = S.slice();
        for (let t = 0; t < n; t++) {
            const sPrev = S[t % sp];
            const pred = multiplicative ? (L + T) * sPrev : L + T + sPrev;
            if (t >= sp) {
                fitted[t] = pred;
                sse += (data[t] - pred) ** 2;
            }
            const e = data[t] - pred;
            const pL = L;
            if (multiplicative) {
                L = alpha * (data[t] / sPrev) + (1 - alpha) * (pL + T);
                T = beta * (L - pL) + (1 - beta) * T;
                const denom = Math.max(L, 1e-9);
                S[t % sp] = gamma * (data[t] / denom) + (1 - gamma) * sPrev;
            } else {
                L = alpha * (data[t] - sPrev) + (1 - alpha) * (pL + T);
                T = beta * (L - pL) + (1 - beta) * T;
                S[t % sp] = gamma * (data[t] - L) + (1 - gamma) * sPrev;
            }
        }

        const forecast = [];
        for (let h = 1; h <= horizon; h++) {
            const s = S[(n + h - 1) % sp];
            forecast.push(multiplicative ? (L + h * T) * s : L + h * T + s);
        }
        return { fitted, forecast, sse, alpha, beta, gamma, L, T, S, L0, T0, S0 };
    },

    _hwMle(data, horizon, sp, multiplicative) {
        const init = this._hwInit(data, sp, multiplicative);
        const lo = Math.min(...data), hi = Math.max(...data);
        const range = (hi - lo) || 1;
        const x0 = [0.3, 0.1, 0.1, init.L, init.T];
        const bounds = [
            [1e-4, 0.9999], [0, 0.9999], [0, 0.9999],
            [lo - range, hi + range], [-2 * range, 2 * range]
        ];
        for (let j = 0; j < sp - 1; j++) {
            x0.push(init.S[j]);
            bounds.push(multiplicative ? [0.01, 10] : [-3 * range, 3 * range]);
        }
        const objective = v => {
            const r = this._hwMleRun(data, horizon, sp, multiplicative, v);
            return Number.isFinite(r.sse) ? r.sse : Infinity;
        };
        const x = this._nelderMead(objective, x0, bounds, 1200, 1e-9);
        return this._hwMleRun(data, horizon, sp, multiplicative, x);
    },

    holtWinters(data, horizon, sp) {
        sp = sp || 12;
        const n = data.length;
        if (n < 2 * sp) return this._fallback(this.holtLinear(data, horizon), 'Holt-Winters Additive', "Holt's linear trend (n < 2 seasons)");
        const fit = this._hwMle(data, horizon, sp, false);
        return {
            name: 'Holt-Winters Additive', fitted: fit.fitted, forecast: fit.forecast,
            params: { alpha: fit.alpha, beta: fit.beta, gamma: fit.gamma, level: fit.L, trend: fit.T, seasonal: fit.S.slice(), initialLevel: fit.L0, initialTrend: fit.T0, initialSeasonal: fit.S0.slice(), sse: fit.sse }
        };
    },

    holtWintersMult(data, horizon, sp) {
        sp = sp || 12;
        const n = data.length;
        if (n < 2 * sp || data.some(v => v <= 0)) return this._fallback(this.holtWinters(data, horizon, sp), 'Holt-Winters Multiplicative', 'Holt-Winters Additive (n < 2 seasons or non-positive values)');
        const fit = this._hwMle(data, horizon, sp, true);
        return {
            name: 'Holt-Winters Multiplicative', fitted: fit.fitted, forecast: fit.forecast,
            params: { alpha: fit.alpha, beta: fit.beta, gamma: fit.gamma, level: fit.L, trend: fit.T, seasonal: fit.S.slice(), initialLevel: fit.L0, initialTrend: fit.T0, initialSeasonal: fit.S0.slice(), sse: fit.sse }
        };
    },

    // =====================================================================
    // Regression models
    // =====================================================================

    linearRegression(data, horizon) {
        const n = data.length;
        const x = data.map((_, i) => i);
        const fit = this._polyFit(x, data, 1);
        if (!fit) {
            const last = data[n - 1];
            return { name: 'Linear Regression', fitted: new Array(n).fill(last), forecast: new Array(horizon).fill(last), params: {} };
        }
        const fitted = x.map(v => fit.predict(v));
        const forecast = [];
        for (let i = 1; i <= horizon; i++) forecast.push(fit.predict(n - 1 + i));
        return { name: 'Linear Regression', fitted, forecast, params: { coeffs: fit.coeffs } };
    },

    polyRegression(data, horizon) {
        const n = data.length;
        const x = data.map((_, i) => i);
        const fit = this._polyFit(x, data, 2);
        if (!fit) return this._fallback(this.linearRegression(data, horizon), 'Polynomial Regression', 'Linear Regression (singular design)');
        const fitted = x.map(v => fit.predict(v));
        const forecast = [];
        for (let i = 1; i <= horizon; i++) forecast.push(fit.predict(n - 1 + i));
        return { name: 'Polynomial Regression', fitted, forecast, params: { degree: 2, coeffs: fit.coeffs } };
    },

    // =====================================================================
    // ARIMA / SARIMA - conditional-sum-of-squares ARMA with AICc order search
    // =====================================================================

    arima(data, horizon) {
        const n = data.length;
        if (n < 10) return this._fallback(this.holtLinear(data, horizon), 'ARIMA', "Holt's linear trend (n < 10)");
        const d = this._selectDiffOrder(data, 2);
        const z = data.slice();
        const w = this._diff(z, d);
        const maxP = Math.min(2, Math.max(0, Math.floor(w.length / 6)));
        const maxQ = maxP;
        const scoreStart = maxP;
        let best = null;
        for (let p = 0; p <= maxP; p++) {
            for (let q = 0; q <= maxQ; q++) {
                if (w.length - scoreStart < 6) continue;
                const fit = this._armaFit(w, p, q, 1, 0, 0, scoreStart);
                if (!fit) continue;
                if (!best || fit.aicc < best.fit.aicc) {
                    best = { name: 'ARIMA', m: 1, p, q, P: 0, Q: 0, d, D: 0, fit, z, w };
                }
            }
        }
        if (!best) return this._fallback(this.holtLinear(data, horizon), 'ARIMA', "Holt's linear trend (no valid ARIMA order)");
        return this._arimaResult(data, horizon, best);
    },

    sarima(data, horizon, sp) {
        sp = sp || 12;
        const n = data.length;
        if (n < 2 * sp + 4) return this._fallback(this.arima(data, horizon), 'SARIMA', 'ARIMA (n < 2 seasons + 4)');
        const m = sp;
        const D = 1;
        const z = this._seasonalDiff(data, D, m);
        const d = this._selectDiffOrder(z, 2);
        const w = this._diff(z, d);
        const scoreStart = 2 + m;
        if (w.length - scoreStart < 5) return this._fallback(this.arima(data, horizon), 'SARIMA', 'ARIMA (insufficient seasonal sample)');
        let best = null;
        for (let p = 0; p <= 2; p++) {
            for (let q = 0; q <= 2; q++) {
                for (let P = 0; P <= 1; P++) {
                    for (let Q = 0; Q <= 1; Q++) {
                        const fit = this._armaFit(w, p, q, m, P, Q, scoreStart);
                        if (!fit) continue;
                        if (!best || fit.aicc < best.fit.aicc) {
                            best = { name: 'SARIMA', m, p, q, P, Q, d, D, fit, z, w };
                        }
                    }
                }
            }
        }
        if (!best) return this._fallback(this.arima(data, horizon), 'SARIMA', 'ARIMA (no valid seasonal order)');
        return this._arimaResult(data, horizon, best);
    },

    // =====================================================================
    // ETS - additive-error family with AICc model selection
    // =====================================================================

    _etsRun(data, horizon, sp, opts) {
        const n = data.length;
        const { trend, seasonal, damped, alpha, beta, gamma, phi } = opts;
        let level, slope = 0;
        const S = new Array(sp).fill(0);
        let start = 1;

        if (seasonal) {
            start = sp;
            level = Utils.mean(data.slice(0, sp));
            if (trend) {
                slope = n >= 2 * sp ? (Utils.mean(data.slice(sp, 2 * sp)) - level) / sp : 0;
            }
            for (let j = 0; j < sp; j++) S[j] = data[j] - level;
            const meanS = Utils.mean(S);
            for (let j = 0; j < sp; j++) S[j] -= meanS;
        } else {
            level = data[0];
            if (trend) {
                const first = Math.min(sp, n - 1);
                let sum = 0;
                for (let i = 1; i <= first; i++) sum += data[i] - data[i - 1];
                slope = first > 0 ? sum / first : 0;
            }
        }

        const fitted = new Array(n).fill(null);
        let sse = 0, count = 0;
        // Filter from the first observation so the states are warm by the time
        // scoring starts; the first season is initialization, not a real fit.
        for (let t = 0; t < n; t++) {
            const sPrev = seasonal ? S[t % sp] : 0;
            const trendTerm = trend ? phi * slope : 0;
            const pred = level + trendTerm + sPrev;
            if (t >= start) {
                fitted[t] = pred;
                sse += (data[t] - pred) ** 2;
                count++;
            }
            const e = data[t] - pred;
            level = level + trendTerm + alpha * e;
            if (trend) slope = trendTerm + beta * e;
            if (seasonal) S[t % sp] = sPrev + gamma * e;
        }

        const forecast = [];
        for (let h = 1; h <= horizon; h++) {
            let trendSum = 0;
            if (trend) {
                let factor = 1;
                for (let j = 1; j <= h; j++) {
                    factor *= phi;
                    trendSum += factor * slope;
                }
            }
            const s = seasonal ? S[(n + h - 1) % sp] : 0;
            forecast.push(level + trendSum + s);
        }

        const k = 1 + (trend ? 1 : 0) + (seasonal ? 1 : 0) + (damped ? 1 : 0);
        const denom = count - k - 1;
        const aicc = sse <= 0 ? -Infinity
            : count * Math.log(sse / count) + 2 * k + (denom > 0 ? 2 * k * (k + 1) / denom : Infinity);
        return { fitted, forecast, sse, count, aicc, level, slope };
    },

    // State-space ETS with additive errors. Smoothing parameters and the
    // initial states are estimated jointly by minimising the one-step SSE
    // (concentrated Gaussian likelihood), matching standard ETS software.
    _etsMleRun(data, horizon, sp, spec, x) {
        const n = data.length;
        const { trend, seasonal, damped } = spec;
        let k = 0;
        const alpha = x[k++];
        const beta = trend ? x[k++] : 0;
        const gamma = seasonal ? x[k++] : 0;
        const phi = damped ? x[k++] : 1;
        let level = x[k++];
        let slope = trend ? x[k++] : 0;
        const S = new Array(sp).fill(0);
        if (seasonal) {
            let sum = 0;
            for (let j = 0; j < sp - 1; j++) { S[j] = x[k++]; sum += S[j]; }
            S[sp - 1] = -sum;
        }

        const start = seasonal ? sp : 1;
        const fitted = new Array(n).fill(null);
        let sse = 0, count = 0;
        const level0 = level, slope0 = slope, S0 = S.slice();
        for (let t = 0; t < n; t++) {
            const sPrev = seasonal ? S[t % sp] : 0;
            const trendTerm = trend ? phi * slope : 0;
            const pred = level + trendTerm + sPrev;
            if (t >= start) {
                fitted[t] = pred;
                sse += (data[t] - pred) ** 2;
                count++;
            }
            const e = data[t] - pred;
            level = level + trendTerm + alpha * e;
            if (trend) slope = trendTerm + beta * e;
            if (seasonal) S[t % sp] = sPrev + gamma * e;
        }

        const forecast = [];
        for (let h = 1; h <= horizon; h++) {
            let trendSum = 0;
            if (trend) {
                let factor = 1;
                for (let j = 1; j <= h; j++) { factor *= phi; trendSum += factor * slope; }
            }
            forecast.push(level + trendSum + (seasonal ? S[(n + h - 1) % sp] : 0));
        }
        return { fitted, forecast, sse, count, level, slope, S, alpha, beta, gamma, phi, level0, slope0, S0 };
    },

    _etsMle(data, horizon, sp, spec) {
        const n = data.length;
        const { trend, seasonal, damped } = spec;
        const init = this._hwInit(data, sp, false);
        const lo = Math.min(...data), hi = Math.max(...data);
        const range = (hi - lo) || 1;

        const x0 = [0.2];
        const bounds = [[1e-4, 0.9999]];
        if (trend) { x0.push(0.05); bounds.push([0, 0.9999]); }
        if (seasonal) { x0.push(0.1); bounds.push([0, 0.9999]); }
        if (damped) { x0.push(0.98); bounds.push([0.8, 0.9999]); }
        x0.push(seasonal ? init.L : data[0]);
        bounds.push([lo - range, hi + range]);
        if (trend) { x0.push(seasonal ? init.T : (data[1] - data[0])); bounds.push([-2 * range, 2 * range]); }
        if (seasonal) {
            for (let j = 0; j < sp - 1; j++) { x0.push(init.S[j]); bounds.push([-3 * range, 3 * range]); }
        }

        const objective = v => {
            const r = this._etsMleRun(data, horizon, sp, spec, v);
            return Number.isFinite(r.sse) ? r.sse : Infinity;
        };
        const x = this._nelderMead(objective, x0, bounds, 1200, 1e-9);
        const r = this._etsMleRun(data, horizon, sp, spec, x);
        const k = 1 + (trend ? 1 : 0) + (seasonal ? 1 : 0) + (damped ? 1 : 0);
        const denom = r.count - k - 1;
        r.aicc = r.sse <= 0 ? -Infinity
            : r.count * Math.log(r.sse / r.count) + 2 * k + (denom > 0 ? 2 * k * (k + 1) / denom : Infinity);
        r.params = {
            model: 'ETS(A,' + (trend ? (damped ? 'Ad' : 'A') : 'N') + ',' + (seasonal ? 'A' : 'N') + ')',
            alpha: r.alpha, beta: r.beta, gamma: r.gamma, phi: r.phi,
            initialLevel: r.level0, initialTrend: r.slope0, initialSeasonal: r.S0.slice(),
            aicc: r.aicc, sse: r.sse, count: r.count
        };
        return r;
    },

    ets(data, horizon, sp, hasTrend, hasSeasonality) {
        sp = sp || 12;
        const n = data.length;
        if (n < 3) return this._fallback(this.ses(data, horizon), 'ETS (AIC-selected)', 'SES (n < 3)');
        const useSeason = Boolean(hasSeasonality) && sp >= 2 && n >= 2 * sp;
        const trendSpecs = n >= 4
            ? [{ trend: false, damped: false }, { trend: true, damped: false }, { trend: true, damped: true }]
            : [{ trend: false, damped: false }];
        const seasonSpecs = useSeason ? [false, true] : [false];
        let best = null;

        for (const ts of trendSpecs) {
            for (const seasonal of seasonSpecs) {
                const r = this._etsMle(data, horizon, sp, {
                    trend: ts.trend, seasonal, damped: ts.damped
                });
                if (!best || r.aicc < best.aicc) best = r;
            }
        }
        return {
            name: 'ETS (AIC-selected)', fitted: best.fitted, forecast: best.forecast,
            params: { ...best.params, level: best.level, trend: best.slope }
        };
    },

    // =====================================================================
    // Prophet-style regression: piecewise-linear trend + Fourier seasonality
    // =====================================================================

    prophet(data, horizon, sp, hasSeasonality) {
        sp = sp || 12;
        const n = data.length;
        if (!n) return { name: 'Prophet-style Regression', fitted: [], forecast: [], params: {} };
        const K = hasSeasonality && sp >= 4 ? Math.min(4, Math.floor(sp / 2) - 1) : 0;
        const cp = [0.25, 0.5, 0.75];
        const features = (i) => {
            const t = n > 1 ? i / (n - 1) : 0;
            const row = [1, t];
            for (const c of cp) row.push(Math.max(0, t - c));
            for (let k = 1; k <= K; k++) {
                row.push(Math.sin(2 * Math.PI * k * i / sp), Math.cos(2 * Math.PI * k * i / sp));
            }
            return row;
        };
        const X = data.map((_, i) => features(i));
        const fit = this._ridgeFit(X, data, 1e-4);
        const fitted = X.map(row => fit.predict(row));
        const forecast = [];
        for (let h = 0; h < horizon; h++) forecast.push(fit.predict(features(n + h)));
        return {
            name: 'Prophet-style Regression', fitted, forecast,
            params: { changepoints: cp.slice(), fourierOrder: K, ridge: 1e-4 }
        };
    },

    _ridgeFit(X, y, lambda) {
        const p = X[0].length;
        const xtx = Array.from({ length: p }, () => Array(p).fill(0));
        const xty = Array(p).fill(0);
        for (let i = 0; i < X.length; i++) {
            for (let r = 0; r < p; r++) {
                xty[r] += X[i][r] * y[i];
                for (let c = 0; c < p; c++) xtx[r][c] += X[i][r] * X[i][c];
            }
        }
        for (let j = 1; j < p; j++) xtx[j][j] += lambda;
        const coeffs = this._gaussSolve(xtx, xty);
        return { coeffs, predict: row => row.reduce((s, v, j) => s + v * coeffs[j], 0) };
    },

    _gaussSolve(A, b) {
        const n = b.length;
        const aug = A.map((row, i) => [...row, b[i]]);
        for (let i = 0; i < n; i++) {
            let maxR = i;
            for (let r = i + 1; r < n; r++) if (Math.abs(aug[r][i]) > Math.abs(aug[maxR][i])) maxR = r;
            [aug[i], aug[maxR]] = [aug[maxR], aug[i]];
            const pivot = aug[i][i];
            if (Math.abs(pivot) < 1e-12) continue;
            for (let j = 0; j < n; j++) {
                if (j === i) continue;
                const f = aug[j][i] / pivot;
                for (let k = i; k <= n; k++) aug[j][k] -= f * aug[i][k];
            }
        }
        return aug.map((row, i) => Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]);
    },

    // =====================================================================
    // Theta - standard theta(2) = SES with half the OLS drift
    // =====================================================================

    _thetaDeseasonalize(data, sp, hasSeasonality) {
        const n = data.length;
        const applied = Boolean(hasSeasonality) && sp >= 2 && n >= 2 * sp;
        const seasonal = new Array(sp).fill(0);
        if (!applied) return { x: data.slice(), seasonal, applied: false, multiplicative: false };
        const trend = this._ols(data.map((_, i) => i), data);
        const multiplicative = data.every(v => v > 0);
        for (let j = 0; j < sp; j++) {
            let sum = 0, count = 0;
            for (let i = j; i < n; i += sp) {
                const t = Math.max(trend.predict(i), 1e-6);
                sum += multiplicative ? data[i] / t : data[i] - t;
                count++;
            }
            seasonal[j] = count ? sum / count : 0;
        }
        const m = Utils.mean(seasonal);
        if (multiplicative && m > 0) {
            for (let j = 0; j < sp; j++) seasonal[j] /= m;
        } else {
            for (let j = 0; j < sp; j++) seasonal[j] -= m;
        }
        const useMult = multiplicative && m > 0;
        const x = data.map((v, i) => useMult ? v / Math.max(seasonal[i % sp], 1e-6) : v - seasonal[i % sp]);
        return { x, seasonal, applied: true, multiplicative: useMult };
    },

    theta(data, horizon, sp, hasSeasonality) {
        sp = sp || 12;
        const n = data.length;
        if (n < 2) return this._fallback(this.naive(data, horizon), 'Theta Method', 'Naive (n < 2)');
        const dec = this._thetaDeseasonalize(data, sp, hasSeasonality);
        const x = dec.x;
        const trend = this._ols(x.map((_, i) => i), x);
        const ses = this._sesFit(x);
        const alpha = ses.alpha;
        const b0 = trend.slope;
        const reseasonalize = (v, i) => {
            if (!dec.applied) return v;
            return dec.multiplicative ? v * dec.seasonal[i % sp] : v + dec.seasonal[i % sp];
        };
        const fitted = new Array(n).fill(null);
        for (let t = 1; t < n; t++) {
            const drift = 0.5 * b0 * (1 / alpha - Math.pow(1 - alpha, t - 1) / alpha);
            fitted[t] = reseasonalize(ses.fitted[t] + drift, t);
        }
        const forecast = [];
        for (let h = 1; h <= horizon; h++) {
            const drift = 0.5 * b0 * (h - 1 + 1 / alpha - Math.pow(1 - alpha, n) / alpha);
            forecast.push(reseasonalize(ses.level + drift, n + h - 1));
        }
        return {
            name: 'Theta Method', fitted, forecast,
            params: { alpha, b0, seasonal: dec.applied ? (dec.multiplicative ? 'multiplicative' : 'additive') : 'none' }
        };
    },

    _ols(xArr, yArr) {
        const n = xArr.length, xM = Utils.mean(xArr), yM = Utils.mean(yArr);
        let num = 0, den = 0;
        for (let i = 0; i < n; i++) { num += (xArr[i] - xM) * (yArr[i] - yM); den += (xArr[i] - xM) ** 2; }
        const slope = den === 0 ? 0 : num / den;
        const intercept = yM - slope * xM;
        return { slope, intercept, predict: (x) => intercept + slope * x };
    },

    // =====================================================================
    // Orchestrator
    // =====================================================================

    runAll(data, config) {
        const { horizon, seasonalPeriod, models, hasTrend, hasSeasonality } = config;
        const sp = seasonalPeriod || 12;
        const r = [];
        if (models.naive) r.push(this.naive(data, horizon));
        if (models.seasonal_naive) r.push(this.seasonalNaive(data, horizon, sp));
        if (models.moving_average) r.push(this.sma(data, horizon));
        if (models.weighted_ma) r.push(this.wma(data, horizon));
        if (models.ses) r.push(this.ses(data, horizon));
        if (models.holt) r.push(this.holtLinear(data, horizon));
        if (models.hw_add) r.push(this.holtWinters(data, horizon, sp));
        if (models.hw_mult) r.push(this.holtWintersMult(data, horizon, sp));
        if (models.linear_reg) r.push(this.linearRegression(data, horizon));
        if (models.poly_reg) r.push(this.polyRegression(data, horizon));
        if (models.arima) r.push(this.arima(data, horizon));
        if (models.sarima) r.push(this.sarima(data, horizon, sp));
        if (models.ets) r.push(this.ets(data, horizon, sp, hasTrend, hasSeasonality));
        if (models.prophet) r.push(this.prophet(data, horizon, sp, hasSeasonality));
        if (models.theta) r.push(this.theta(data, horizon, sp, hasSeasonality));
        return r;
    }
};
