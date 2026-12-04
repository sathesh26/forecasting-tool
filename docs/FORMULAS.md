# Formulae Reference — every calculation in the tool

All notation below maps 1:1 to the source. File + line numbers are given for each block.
`y_1 … y_n` = the historical value column, sorted ascending by date.
`h` = horizon (forecast steps), `m` = seasonal period (`sp`), `t = 1 … n`.
`ŷ_t` = fitted (in-sample) value at `t`, `f_h` = forecast `h` steps after `y_n`.

> This local copy contains four fixes: metrics are **index-aligned** (`fitted[i]` vs `values[i]`),
> ARIMA/SARIMA now produce **one-step-ahead fitted values**, Seasonal Naive no longer scores its
> first 12 actuals as perfect predictions, and the app can now report a **holdout RMSE** alongside
> the in-sample scores. The original upstream behaviour is noted where it explains the old
> `Infinity` / `0.00` results.

> Convention in the code: `fitted` has **length n** (with `null` where no prediction exists) and
> `forecast` has **length h**. Indexing is 0-based in JS, 1-based in this document.

---

## 0. Pre-processing

### 0.1 Series extraction — `data-loader.js:68`
For each row: `d = parseDate(row[dateCol])`, `v = Number(row[valueCol])`.
Keep the row only if `d` is a valid date **and** `v` is not `NaN`. Sort ascending by `d`.

So silently dropped: blank cells, `"1,234"` (→ NaN), unparseable dates, Excel serial numbers.

### 0.2 Date parsing — `utils.js:158`
```
1) d = new Date(str)                  // ISO yyyy-mm-dd, yyyy/mm/dd, RFC strings
2) if invalid and str splits into 3 parts on / - . :
      a>12            -> new Date(c, b-1, a)      // D/M/Y
      c in 1..99      -> new Date(2000+c, a-1, b) // D/M/YY
      otherwise       -> new Date(c, a-1, b)      // Y/M/D
3) else null
```
Note: step 1 already resolves `"01/02/2024"` as **US M/D/Y**, so the D/M/Y branch is mostly unreachable for that form.

### 0.3 Frequency detection — `utils.js:66`
Average gap `ḡ` (days) over the first 9 consecutive pairs:
```
ḡ ≤ 1.5 → 'D'    ḡ ≤ 8 → 'W'    ḡ ≤ 35 → 'M'    ḡ ≤ 100 → 'Q'    else 'Y'
```

### 0.4 Forecast dates — `utils.js:179`
`nextDate(last, freq, i)` adds `i` days / `7i` days / `i` months / `3i` months / `i` years.

---

## 1. Accuracy metrics — `utils.js:25–64`

Let `A` = actual slice, `P` = fitted slice, `n = min(|A|,|P|)`.

```
MAE  = (1/n) · Σ |A_i − P_i|
RMSE = sqrt( (1/n) · Σ (A_i − P_i)² )
MAPE = (100/n') · Σ |(A_i − P_i)/A_i|      over i where |A_i| > 0.001 ; n' = count of those
R²   = 1 − SSres/SStot
       SSres = Σ (A_i − P_i)²
       SStot = Σ (A_i − Ā)²          with Ā = mean(A)
       if SStot = 0 → R² = 0
```

**How the app builds A and P now** (`App.commonStart` at `app.js:205`, `App.alignedPairs` at
`app.js:216`; used by `renderComparison` and the result cards):

```js
start = max over selected models of (first index with a finite fitted value)
for each i >= start where fitted[i] is finite:
    A.push(values[i])        // actual from the SAME month
    P.push(fitted[i])
```

Leading `null`s are **skipped, not removed**, so months never shift. Upstream instead did
`filter(v => v !== null)` then `values.slice(0, inS.length)`, which slid MA/WMA predictions onto
earlier actuals (MA RMSE 1,486.49 instead of 1,912.71). Models whose `fitted` has no numeric values
are omitted from the table and recommendation.

The common start is what makes the displayed RMSE values comparable: on this sample it is index 26,
so every model in the table is scored on the same 10 months. Without it, SARIMA's 10-month score
would be compared against a 36-month score from linear regression.

`Utils.mae/rmse/mape/r2` still return `Infinity`/`0` if called with empty arrays (`utils.js`), but
the app filters those rows out.

**Ranking:** `recommended = argmin common-window RMSE` (`app.js:328`). With the fixes,
**Holt-Winters Additive wins at 262.14**. On their own ranges the ordering at the top is the same
(Holt-Winters Additive 298.07, ETS 276.23, Holt-Winters Multiplicative 320.61).

### 1.1 Holdout validation — `App.computeValidation`, `app.js:231`

The table can show a second, out-of-sample score for every model. It is computed separately from the
in-sample columns above:

```
H     = min(horizon, n − max(sp, 4))      // H = forecast horizon unless history is too short
train = y_1 … y_(n−H)
test  = y_(n−H+1) … y_n
for each selected model:
    fit only on train
    forecast H steps: f_1 … f_H
    holdout MAE  = mae(test, f)
    holdout RMSE = rmse(test, f)
    holdout MAPE = mape(test, f)
    holdout R²   = r2(test, f)
```

The formulas are the same as §1, but `A` is the withheld block and `P` is the model's genuine
multi-step forecast for it. On the sample this is 24 months of training and 12 months of test, so
Holt-Winters Additive scores 262.14 in-sample and **555.60 holdout**. The holdout columns are off when
`#validationMode` is unchecked. This is a single fixed split, not rolling-origin validation, and the
recommendation is still chosen by in-sample RMSE.

---

## 2. Diagnostics — `utils.js:82–156`

### 2.1 Trend (OLS on time index) — `utils.js:82`
```
x_t = t,  x̄ = (n−1)/2,  ȳ = mean(y)
b = Σ (x_t − x̄)(y_t − ȳ) / Σ (x_t − x̄)²
a = ȳ − b·x̄
R² = r2(y, a + b·x)
direction = b > 0.5 ? 'Upward' : b < −0.5 ? 'Downward' : 'Flat'
strength  = |R²|
```
`0.5` is in **raw units**, not relative to the data scale — unit-dependent flag.
`hasTrend = direction !== 'Flat'` and `hasSeasonality` are what the UI uses to enable model
components; `ets()` still searches both trend and seasonal on/off rather than trusting them blindly.

### 2.2 Seasonality strength — `utils.js:100`
```
if n < 2m → not detected
μ = mean(y)
s_j = mean{ y_t : t ≡ j (mod m) },  j = 0 … m−1
Var_total   = (1/n) Σ (y_t − μ)²
Var_within  = (1/n) Σ (y_t − s_{t mod m})²
strength    = max(0, 1 − Var_within / Var_total)
detected    = strength > 0.15          (UI shows round(100·strength) as "%")
```
Equivalent to a one-way ANOVA R² of "month of year" — a trend inflates `Var_total`, so strength is
overstated when the series also trends.

### 2.3 Anomalies (Tukey fence) — `utils.js:127`
```
Q1 = percentile(25), Q3 = percentile(75), IQR = Q3 − Q1
lower = Q1 − 2.0·IQR      ← note 2.0, textbook is 1.5
upper = Q3 + 2.0·IQR
anomaly if y < lower or y > upper
```
`percentile` uses linear interpolation: `idx = p/100·(n−1)`, then interpolate between floor/ceil.

### 2.4 Data quality score — `utils.js:141`
```
score = 100
      − 5 · (# missing/NaN)                 // always 0 here; missing rows were dropped earlier
      − 3 · (# anomalies)
      − 2 · max(0, 12 − n)                  // penalise short histories
      − 10  if std(Δy)/mean(|Δy|) > 2       // erratic first differences
score = clamp(round(score), 0, 100)
```
`std` is population SD (÷ n).

---

## 3. Models — `js/models.js`

Grid and numerical searches minimise **in-sample one-step SSE** `Σ (y_t − ŷ_t)²`; the regression
models use ordinary/ridge least squares. Each model then forecasts from its final state.

### 3.1 Naive — `models.js` `naive()`
```
ŷ_1 = y_1                      (leak: perfect first point)
ŷ_t = y_{t−1}   t ≥ 2
f_h = y_n      for all h
```

### 3.2 Seasonal Naive — `models.js` `seasonalNaive()`
```
ŷ_t = y_{t−m}  for t > m, else null       (first m months are warm-up)
f_h = y_{n−m+((h−1) mod m)+1}
```
No guard for `m > n` → `y` at negative index → `undefined`.

### 3.3 Simple Moving Average — `models.js` `sma()`
```
k ∈ [2, min(12, n−1)] chosen by argmin Σ_{t≥k} (y_t − ŷ_t)²
ŷ_t = (1/k) Σ_{j=1..k} y_{t−j}          for t ≥ k, else null
f_h = mean(y_{n−k+1} … y_n)             for every h   (flat, not recursive)
```
The chosen `k` is stored in `params.window` and shown by the audit scripts; on the sample it is 12.

### 3.4 Weighted Moving Average — `models.js` `wma()`
```
same k search; weights w_j = j for j = 1..k (oldest → newest), W = k(k+1)/2
ŷ_t = ( Σ_{j=1..k} j · y_{t−k+j} ) / W
f_h = ( Σ_{j=1..k} j · y_{n−k+j} ) / W      (flat, not recursive)
```

### 3.5 Simple Exponential Smoothing — `models.js` `ses()`
```
ℓ_1 = y_1
ŷ_t = ℓ_{t−1}
ℓ_t = α·y_t + (1−α)·ℓ_{t−1}
f_h = ℓ_n  (flat)
α ∈ [1e-4, 0.9999] chosen by Nelder–Mead on Σ_{t≥2} (y_t − ŷ_t)²
```
On the sample α = 0.582367, SSE = 106,214,841.1, final level = 20,160.5079.

### 3.6 Holt's Linear Trend — `models.js` `holtLinear()`
```
ℓ_0, b_0 are free initial states
ŷ_t = ℓ_{t−1} + b_{t−1}
ℓ_t = α·y_t + (1−α)(ℓ_{t−1} + b_{t−1})
b_t = β(ℓ_t − ℓ_{t−1}) + (1−β)·b_{t−1}
f_h = ℓ_n + h·b_n
```
`α`, `β`, `ℓ_0` and `b_0` are estimated jointly by Nelder–Mead on the one-step SSE (not a
fixed grid). On the sample α ≈ 0.0001, β ≈ 0, so the fitted model is effectively a fixed linear
trend: ℓ_0 = 11,440.68, b_0 = 205.15, final ℓ = 18,621.31, final b = 205.15, SSE = 82,731,180.6.

### 3.7 Holt-Winters Additive — `models.js` `holtWinters()`
Initial states and smoothing parameters are all free parameters; requires `n ≥ 2m`, else the
result is labelled `Holt-Winters Additive` with `params.fallback` set to Holt's linear trend.
```
ℓ_0, b_0 and s_0…s_{m−1} are optimised (Σ s_j = 0, so m−1 free seasonal values)
for t = 0 … n−1:
  ŷ_t = ℓ_t + b_t + s_{t mod m}              (scored only for t ≥ m)
  ℓ_{t+1} = α(y_t − s_{t mod m}) + (1−α)(ℓ_t + b_t)
  b_{t+1} = β(ℓ_{t+1} − ℓ_t) + (1−β)·b_t
  s_{t mod m} ← γ(y_t − ℓ_{t+1}) + (1−γ)·s_{t mod m}
f_h = ℓ_n + h·b_n + s_{(n+h−1) mod m}
```
`α`, `β`, `γ` and every initial state are estimated by Nelder–Mead on the one-step SSE over the
post-warm-up months. On the sample: α = 0.224583, β = 0.078673, γ = 0.000069, SSE = 2,132,244.9,
final ℓ = 17,671.27, final b = 139.47, f₁ = 15,739.20.

### 3.8 Holt-Winters Multiplicative — `models.js` `holtWintersMult()`
Same optimisation and warm-up as additive; falls back to additive (with the multiplicative label
and `params.fallback`) when `n < 2m` or any `y ≤ 0`.
```
s_j initialised positive, with the last value forced so the m values sum to m
ŷ_t = (ℓ_t + b_t) · s_{t mod m}
ℓ_{t+1} = α·(y_t / s_{t mod m}) + (1−α)(ℓ_t + b_t)
b_{t+1} = β(ℓ_{t+1} − ℓ_t) + (1−β)·b_t
s_{t mod m} ← γ·(y_t / max(ℓ_{t+1}, 1e-9)) + (1−γ)·s_{t mod m}
f_h = (ℓ_n + h·b_n) · s_{(n+h−1) mod m}
```
Sample fit: α = 0.224842, β = 0.091451, γ ≈ 0.0000033, SSE = 2,466,924.0.


### 3.9 Linear Regression — `models.js` `linearRegression()`
```
b = Σ (t − t̄)(y_t − ȳ) / Σ (t − t̄)² ,   a = ȳ − b·t̄
ŷ_t = a + b·t
f_h = a + b·(n + h − 1)          ← continues the same index grid (0-based n−1 + h)
```

### 3.10 Polynomial Regression, degree 2 — `models.js` `polyRegression()`
Time is standardised first, `z_t = (t − t̄)/sd(t)`, then the 3×3 normal equations
`(XᵀX) a = Xᵀy` with `X = [1, z, z²]` are solved by matrix inversion:
```
a = (XᵀX)⁻¹ Xᵀy
ŷ_t = a0 + a1·z_t + a2·z_t²
f_h = a0 + a1·z_{n+h−1} + a2·z_{n+h−1}²
```
Standardising `t` keeps the design matrix well-conditioned. If the inverse fails, the model
returns the linear-regression result with the `Polynomial Regression` name and a
`params.fallback` note.

### 3.11 ARIMA — AICc order search, CSS estimation, `models.js` `arima()`
```
requires n ≥ 10, else falls back to Holt (labelled ARIMA, params.fallback set)
d = ADF-based differencing order ∈ {0,1,2}
w = Δ^d y
maxP = maxQ = min(2, floor(|w| / 6))
for p = 0…maxP, q = 0…maxQ:
    fit ARMA(p,q) with constant μ by conditional sum of squares (CSS)
    coefficients estimated by Nelder–Mead; AR/MA roots must lie outside the unit circle
    AICc = N·ln(SSE/N) + 2k + 2k(k+1)/(N−k−1),  k = 1 + p + q
choose the candidate with the lowest AICc
```
All candidates are scored on the same window `N = |w| − maxP` so their AICc values are
comparable. One-step fitted values are produced by inverting the differencing for every scored
`w_t`; forecasts are generated recursively from the ARMA equation and then integrated.

On the sample the search selects **ARIMA(0,1,2) + constant**: μ = 230.909,
θ = (−0.382682, −0.617156), AICc = 485.65, N = 33. Forecasts: 19,985.3 / 19,416.8 / 19,647.7.

### 3.12 SARIMA — seasonal ARIMA with AICc search, `models.js` `sarima()`
```
requires n ≥ 2m + 4, else falls back to ARIMA (labelled SARIMA, params.fallback set)
z = Δ_m y                                  (D = 1 seasonal difference)
d = ADF-based differencing order on z ∈ {0,1,2}
w = Δ^d z
score window starts after 2 + m observations (common to every candidate)
for p,q ∈ 0…2 and P,Q ∈ 0…1:
    fit SARMA(p,q)(P,Q)_m with constant μ by CSS, roots constrained outside the unit circle
    AICc as above with k = 1 + p + q + P + Q
choose the candidate with the lowest AICc
```
On the sample the search selects **SARIMA(0,0,1)(0,1,0)[12] + constant**: μ = 1,779.056,
θ₁ = −0.980, AICc = 121.14, N = 10. Forecasts: 15,612.3 / 16,072.1 / 17,155.1.

Caveat: only 10 months remain after the seasonal difference and warm-up, and θ₁ sits on the
−0.98 optimisation bound. The in-sample fit is excellent, but this is a fragile estimate; see
the holdout results in `docs/VERIFICATION.md`.

### 3.13 ETS — additive-error family selected by AICc, `models.js` `ets()`
```
Components: ETS(A, T, S) with additive error, T ∈ {N, A, Ad}, S ∈ {N, A}
State:      ℓ = level, b = slope, s = seasonal offset (m phases, Σs = 0)
Prediction: ŷ_t = ℓ + φ·b + s_{t mod m}
Error:      e_t = y_t − ŷ_t
Update:     ℓ ← ℓ + φ·b + α·e_t
            b ← φ·b + β·e_t
            s_{t mod m} ← s_{t mod m} + γ·e_t
Forecast:   f_h = ℓ_n + Σ_{j=1..h} φ^j·b_n + s_{(n+h−1) mod m}
```
Every parameter — α, β, γ, φ and **all initial states** (ℓ_0, b_0 and m−1 free seasonal
values) — is estimated by Nelder–Mead on the one-step SSE. The recursion filters from `t = 0`,
but the first season is treated as warm-up, so scoring starts at `t = m` when a seasonal
component is selected. AICc uses `N` scored points and
`k = 1 + [trend] + [seasonal] + [damped]`.

Only the additive-error family is searched (no multiplicative error or multiplicative
seasonality). On the sample it selects **ETS(A,A,A)**: α = 0.000798, β = 0.022799,
γ = 0.037748, φ = 1, SSE = 1,831,331.03, AICc = 277.02, N = 24. Forecasts:
15,802.8 / 15,728.6 / 17,129.2.

Caveat: with 36 observations the full MLE has a high parameter-to-data ratio (15 free
parameters in the selected form). Its in-sample fit is the best of the exponential-smoothing
models, but the 12-month holdout score is worse than Holt-Winters; see
`docs/VERIFICATION.md` §6.

### 3.14 Prophet-style Regression — `models.js` `prophet()`
```
t_i = i/(n−1)                                  normalised time, 0…1
g(i) = β₀ + β₁·t_i + Σ_c δ_c·max(0, t_i − c)  piecewise-linear trend
s(i) = Σ_{k=1..K} [ a_k·sin(2πki/m) + b_k·cos(2πki/m) ]
ŷ_i = g(i) + s(i)
f_h = g(n+h−1) + s(n+h−1)
```
Fixed changepoints at `c ∈ {0.25, 0.5, 0.75}` (`K = min(4, ⌊m/2⌋ − 1)` Fourier pairs,
`m = 12`). Coefficients are fitted by ridge regression with `λ = 1e-4`, penalising every term
except the intercept. This mirrors Prophet's trend + Fourier seasonality design, but the
changepoints are fixed rather than inferred, there are no holidays, no logistic growth and no
uncertainty intervals. Label remains **"Prophet-style"** for that reason.

### 3.15 Theta — standard θ = 2 SES-with-drift, `models.js` `theta()`
```
1. Seasonal adjustment (only if n ≥ 2m):
     fit OLS trend g(t) = a + b·t to y
     multiplicative if all y > 0:  s_j = mean(y_t / g(t) : t ≡ j),  then s_j ← s_j / mean(s)
     otherwise additive:          s_j = mean(y_t − g(t) : t ≡ j),  then s_j ← s_j − mean(s)
     x_t = y_t / s_{t mod m}   (multiplicative)   or   x_t = y_t − s_{t mod m}   (additive)
2. Fit SES on x by Nelder–Mead over α, minimising one-step SSE.
3. Fit b₀ = OLS slope of x on t.
4. One-step in-sample fit (t = 1…n−1):
     drift_t = 0.5·b₀·[1/α − (1−α)^(t−1)/α]
     ŷ_t = reseasonalise(SES_fitted_t + drift_t)
5. Forecast (h = 1…H):
     f_h = reseasonalise(level_n + 0.5·b₀·[h − 1 + 1/α − (1−α)^n/α])
```
This is the Hyndman–Billah (2003) result that the θ = 2 theta line is equivalent to SES plus half
the OLS drift; θ = 2 is the default from Assimakopoulos–Nikolopoulos (2000). The old
implementation used the *final* SES level for every historical fitted value, which leaked future
information and produced the meaningless RMSE of 3,094.84. The standard one-step version scores
own-range RMSE 467.81 on 35 months (465.90 on the common 10-month window), with α = 0.61399 and
b₀ = 151.4245.

---

## 4. Worked example — bundled sample data

36 monthly rows, `Volume` column. `mean = 15,165.47`, `std = 2,459.14`, `min = 11,064`,
`max = 20,979`, `sum = 545,957`. Detected frequency `M`, trend `Upward` (slope 187.6, R² 0.628),
seasonality `detected, m = 12, strength 64%`, quality `100/100`, 0 anomalies.

The comparison table now scores every model on the **same months** — the latest 10 months for
which every model has a finite one-step fitted value (index 26 onward; warm-up periods are
skipped). This is what the browser shows. Reproduce with `node dev/audit-common-window.js` or
`node dev/compute-walkthrough.js`.

| Model | N | MAE | RMSE | MAPE % | R² | f₁ |
|---|---:|---:|---:|---:|---:|---:|
| **Holt-Winters Additive** | 10 | **204.59** | **262.14** | **1.17** | **0.9779** | 15,739.20 |
| ETS (AIC-selected) | 10 | 209.64 | 271.60 | 1.20 | 0.9762 | 15,802.81 |
| Holt-Winters Multiplicative | 10 | 211.25 | 272.21 | 1.17 | 0.9761 | 15,375.39 |
| SARIMA | 10 | 268.41 | 320.97 | 1.55 | 0.9668 | 15,612.25 |
| Prophet-style Regression | 10 | 309.69 | 379.84 | 1.79 | 0.9535 | 16,986.57 |
| Theta Method | 10 | 382.90 | 465.90 | 2.17 | 0.9301 | 15,784.47 |
| ARIMA | 10 | 858.23 | 1,001.26 | 4.95 | 0.6771 | 19,985.35 |
| Naive | 10 | 1,017.40 | 1,194.09 | 5.74 | 0.5408 | 20,979.00 |
| Polynomial (2) | 10 | 1,057.79 | 1,289.01 | 6.00 | 0.4649 | 18,860.61 |
| Holt's Linear Trend | 10 | 1,081.16 | 1,309.91 | 6.15 | 0.4474 | 18,826.46 |
| Linear Regression | 10 | 1,070.07 | 1,334.67 | 6.04 | 0.4263 | 18,636.87 |
| SES | 10 | 1,163.76 | 1,382.95 | 6.40 | 0.3840 | 20,160.51 |
| Seasonal Naive | 10 | 1,735.40 | 1,799.37 | 9.99 | −0.0428 | 13,658.00 |
| Weighted MA | 10 | 1,435.27 | 1,848.56 | 7.66 | −0.1006 | 17,918.86 |
| Moving Average | 10 | 1,455.43 | 1,972.49 | 7.68 | −0.2531 | 16,908.08 |

Recommended = **Holt-Winters Additive** (lowest common-window RMSE, 262.14). The best MAPE is
also 1.17% (Holt-Winters Additive and Multiplicative). Using the additive forecast, the average
of the next 12 months is 18,577.73, **+22.5%** versus the historical mean of 15,165.47.

Fitted parameters on this sample:

- Holt-Winters Additive: α = 0.224583, β = 0.078673, γ = 0.000069, SSE = 2,132,244.9.
- ETS: `ETS(A,A,A)`, α = 0.000798, β = 0.022799, γ = 0.037748, φ = 1,
  SSE = 1,831,331.03, AICc = 277.02.
- ARIMA: `(0,1,2)` with constant, μ = 230.909, MA coefficients −0.382682 / −0.617156.
- SARIMA: `(0,0,1)(0,1,0)[12]` with constant, μ = 1,779.056, θ₁ = −0.980.
- Prophet-style: 3 fixed changepoints, 4 Fourier pairs, ridge λ = 1e-4.
- Theta: α = 0.61399, b₀ = 151.4245, multiplicative seasonal adjustment.

These are **in-sample fit scores**. They say how closely each fitted line tracks 2024–2026, not
how accurately any model will forecast 2027. See `docs/VERIFICATION.md` for the holdout and
rolling-origin checks.

Upstream, before these fixes, the recommendation was Prophet-style at 515.00 and SARIMA showed a
fake MAPE of 0.00.

---

## 5. Where the code deviates from the textbook

| Model | Code actually does | Textbook / production equivalent |
|---|---|---|
| ARIMA | ARMA(p≤2,q≤2) on ADF-differenced y, AICc order search, CSS/OLS | `statsmodels ARIMA(p,d,q)` / `auto_arima` with MLE |
| SARIMA | ARMA(p≤2,q≤2)(P≤1,Q≤1)_m, D=1, AICc order search, CSS/OLS | `SARIMAX` with seasonal order, MLE |
| ETS | additive-error ETS family, optimised parameters/initials, AICc selection | `statsmodels ETSModel` with full model space |
| Prophet | piecewise trend (fixed changepoints) + Fourier terms, ridge | `prophet` with inferred changepoints + intervals |
| Theta | standard θ=2 SES-with-drift, one-step fits | statsmodels `ThetaModel` / `forecast::thetaf` |
| All metrics | in-sample fit on a common window | rolling-origin / holdout validation |
| All forecasts | point estimate | point + prediction interval |
| Moving average scores | index-aligned comparison in this copy | upstream used the wrong actual window |
| ARIMA/SARIMA fitted | one-step-ahead in-sample values added here | upstream returned all `null` |

---

## 6. If you re-implement (recommended formulas to use instead)

```
Holdout:      train = y_1…y_{n−k},  test = y_{n−k+1}…y_n   (k = m or h)
Metrics:      MAE, RMSE, MAPE, MASE, plus R²   computed on test only
Best model:   argmin test RMSE among finite scores
Intervals:    σ̂ = std(residuals);  ŷ ± z_{1−α/2}·σ̂·sqrt(1 + 1/n)   (approx)
Seasonality:  STL or seasonal_decompose on the training window
Trend flag:   slope relative to mean: |b| / |ȳ| > 0.01 per period
Anomalies:    1.5·IQR (Tukey) or robust z-score |y − median| / (1.4826·MAD) > 3.5
```
