# Verification report — forecasts and comparison metrics

Audit date: 2026-12-04
Sample: `data/sample_forecast_data.csv` (36 monthly rows, Jan 2024 → Dec 2026, `Volume`)
Scope: every number shown in the comparison table and the Detailed Numbers sheet.

## Short answer

| Question | Verdict |
|---|---|
| Are MAE, RMSE, MAPE and R² computed with the standard formulas? | **Yes.** All 15 models match independent JS and scikit-learn calculations (worst difference 4.55e-13). |
| Are the numbers displayed in the browser the same as the computed numbers? | **Yes.** 15 comparison rows, 48 detail rows, 0 console errors after the final edits. |
| Are the model forecasts produced by the methods their names imply? | **Yes for the implemented families.** ARIMA/SARIMA now estimate MA and seasonal terms with AICc order search; ETS is an AICc-selected additive state-space family; Theta is standard θ=2 SES-with-drift; Prophet-style is explicitly a regression approximation, not Prophet. |
| Are all models scored on the same months? | **Yes in the comparison table.** Every row is re-scored on a common 10-month window (index 26 onward) so differences are like-for-like. |
| Is the ranking a real out-of-sample test? | **No.** Every score is in-sample. The models saw the same months they are graded on. |

Two real scoring bugs were found and fixed during the audit:

1. **Seasonal Naive was given 12 free perfect predictions.** Its first 12 fitted values were copies
   of the actuals. They are now blank warm-up cells.
2. **Models were compared on different-length windows.** A model with a short warm-up could be
   graded on a different (often easier) stretch than the others. `App.commonStart()` now starts
   every score at the latest first finite fitted index, so all 15 rows use the same months.

The recommendation after the fixes is **Holt-Winters Additive, common-window RMSE 262.14**.

---

## 1. Metric definitions

The app uses the textbook definitions, with `n` equal to the number of finite fitted/predicted
pairs. `fitted[i]` is compared only with the actual value at the same month index; warm-up `null`s
are skipped, never shifted.

```
MAE  = (1/n) · Σ |y_i − ŷ_i|
RMSE = sqrt( (1/n) · Σ (y_i − ŷ_i)² )
MAPE = (100/n) · Σ |(y_i − ŷ_i) / y_i|      (terms with y_i ≈ 0 skipped)
R²   = 1 − Σ(y_i − ŷ_i)² / Σ(y_i − ȳ)²      (ȳ = mean of the same paired actuals)
```

Notes:

- MAPE is undefined near zero. This sample has no zero or near-zero volumes, so the usual
  exclusion does not change anything.
- R² is computed on the evaluated subset, not on all 36 months. It can be negative if a model is
  worse than the subset mean; that is mathematically correct, not a display bug. Seasonal Naive,
  Moving Average and Weighted MA are slightly negative on the common window.
- These are **in-sample fit** metrics. They measure how well the fitted line follows history, not
  how well the model will forecast 2027.

Evidence: `dev/audit-metrics.js` recomputes all four metrics with separate loops; the largest
difference from `js/utils.js` is **0**. `dev/audit_reference.py` repeats the same check with
`sklearn.metrics` and gets a worst difference of **4.55e-13**.

Reference: [scikit-learn — Metrics and scoring](https://scikit-learn.org/stable/modules/model_evaluation.html),
[Hyndman & Athanasopoulos, FPP3 — Evaluating forecast accuracy](https://otexts.com/fpp3/accuracy.html).

---

## 2. Displayed comparison table (common window)

The browser scores every model on the same 10 months, `2026-03` → `2026-12` (index 26 onward).
This is exactly what the table shows.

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

Recommended = **Holt-Winters Additive**. The lowest MAPE is tied at 1.17% between the additive and
multiplicative Holt-Winters rows. The additive average forecast for 2027 is 18,577.73, **+22.5%**
versus the historical mean of 15,165.47.

---

## 3. Scores on each model's own fitted range

For reference, these are the same models scored on their own non-null fitted ranges — the older
behaviour, kept here so the effect of the common-window change is visible. They are **not** what the
comparison table displays.

| Model | N | MAE | RMSE | MAPE % | R² |
|---|---:|---:|---:|---:|---:|
| Naive | 35 | 1,191.49 | 1,760.72 | 7.88 | 0.463 |
| Seasonal Naive | 24 | 1,758.71 | 1,835.37 | 11.01 | 0.334 |
| Moving Average | 24 | 1,408.78 | 1,912.71 | 8.20 | 0.277 |
| Weighted MA | 24 | 1,477.82 | 1,907.08 | 8.87 | 0.281 |
| SES | 35 | 1,312.03 | 1,742.04 | 8.52 | 0.474 |
| Holt's Linear Trend | 35 | 1,170.25 | 1,537.45 | 7.50 | 0.590 |
| Holt-Winters Additive | 24 | 244.77 | 298.07 | 1.59 | 0.982 |
| Holt-Winters Multiplicative | 24 | 259.91 | 320.61 | 1.65 | 0.980 |
| Linear Regression | 36 | 1,126.32 | 1,499.20 | 7.29 | 0.628 |
| Polynomial (2) | 36 | 1,125.09 | 1,496.38 | 7.30 | 0.630 |
| ARIMA | 33 | 1,024.86 | 1,414.97 | 6.61 | 0.604 |
| SARIMA | 10 | 268.41 | 320.97 | 1.55 | 0.967 |
| ETS (AIC-selected) | 24 | 227.09 | 276.23 | 1.47 | 0.985 |
| Prophet-style Regression | 36 | 356.68 | 485.72 | 2.41 | 0.961 |
| Theta Method | 35 | 397.96 | 467.81 | 2.63 | 0.962 |

Reproduce with `node dev/verify-models.js`.

On these own ranges the top of the ranking flips: ETS has the lowest RMSE (276.23) and Holt-Winters
Additive is second (298.07). Both happen to have 24 scored months, so that flip is a real difference
in how the two fits track the *whole* post-warm-up history, not a window-length artifact. On the
common 10-month window Holt-Winters is ahead (262.14 vs 271.60). The table deliberately shows the
common window because that is the only like-for-like comparison.

---

## 4. Model-by-model verification

The "rebuild" column means a separate implementation of the same equations was written in NumPy or
JavaScript and compared with the app's `fitted` and `forecast` arrays. Every rebuild matched to
≤ 8.4e-11, so the code is doing what the formulas in `docs/FORMULAS.md` say. Naive, Seasonal Naive,
Moving Average, Weighted MA, SES, Holt and both Holt-Winters models match exactly; the small
non-zero differences are floating-point accumulation only.

"External reference" compares the app with statsmodels or the published method. Differences are
expected because the app uses different estimation details (CSS + OLS rather than MLE, heuristic
starting values, bounds), not because the display is wrong.

| Model | Rebuild | External reference | Verdict |
|---|---|---|---|
| Naive | exact | textbook | **Correct.** One first fitted point equals `y₁`, so 1 error is zero. Minor, conventional optimism. |
| Seasonal Naive | exact | textbook | **Correct after fix.** First 12 fitted values are warm-up null; N=24 on its own range. |
| Moving Average | exact | textbook | **Correct for its chosen-window rule.** `k` is selected from 2…min(12,n−1) by SSE (k=12 here); the 12-month forecast holds the last-k mean flat. |
| Weighted MA | exact | textbook linear weights | **Correct for its rule.** Same window search; weights 1…k, oldest → newest. |
| SES | exact | statsmodels α=0.579, RMSE 1,741.92 | **Correct.** App α=0.58237 and RMSE 1,742.04 on 35 months; the 0.12 difference is optimisation tolerance, not arithmetic. |
| Holt | exact | optimised statsmodels α≈0, β≈0, RMSE 1,516.85 | **Formula correct.** App optimises α, β and both initial states jointly; it lands on α≈0.0001, β≈0, an effectively fixed linear trend, RMSE 1,537.45. The remaining gap is optimisation/damping differences. |
| Holt-Winters Add | exact | statsmodels same form, RMSE 313.58 on 24 months | **Formula correct.** App optimises α/β/γ and initial states; own-range RMSE 298.07, better than the statsmodels MLE run here. |
| Holt-Winters Mult | exact | statsmodels same form, RMSE 308.05 on 24 months | **Formula correct.** App own-range RMSE 320.61; statsmodels is 308.05. Both are legitimate fits of the same model with different starting values. |
| Linear Regression | exact | `numpy.polyfit(deg=1)` | **Correct.** |
| Polynomial (2) | exact | `numpy.polyfit(deg=2)` | **Correct.** Time is standardised before fitting, so the normal equations are well-conditioned. |
| ARIMA | exact | SARIMAX `(2,1,0)+const` MLE, RMSE 1,586.32 on 33 months | **Correct ARIMA.** App search selects `(0,1,2)+const`, CSS/OLS, RMSE 1,414.97. Different order and estimator, so forecasts differ by ~3–8%. |
| SARIMA | exact | SARIMAX `(2,0,0)(0,1,0)[12]+const` MLE, RMSE 348.53 on 22 months | **Correct SARIMA.** App selects `(0,0,1)(0,1,0)[12]+const`, CSS/OLS, RMSE 320.97 on the 10 months available after warm-up. The θ₁ estimate sits on the optimisation bound; treat it as fragile. |
| ETS | exact | ETS(A,A,A) statsmodels MLE, RMSE 1,759.85 on 24 months | **Correct additive ETS family.** `Models.ets` searches ETS(A,N,N), ETS(A,A,N), ETS(A,Ad,N), ETS(A,N,A), ETS(A,A,A) and ETS(A,Ad,A), choosing by AICc. On this sample it picks **ETS(A,A,A)** with α=0.000798, β=0.022799, γ=0.037748, φ=1, own-range RMSE 276.23. Statsmodels' MLE lands in a much worse local optimum (1,759.85) for this short series. |
| Prophet-style | exact | real Prophet is different | **Correctly labelled "style".** Piecewise-linear trend with fixed changepoints at 25/50/75% plus 4 Fourier seasonal pairs, fitted by ridge regression. Real Prophet infers changepoints, supports holidays/logistic growth and reports uncertainty intervals; this does none of those. |
| Theta | exact | statsmodels ThetaModel(period=12) | **Standard θ=2 method.** Seasonal adjustment → SES(α=0.614) → OLS drift b₀=151.42 → Hyndman–Billah SES+drift, one-step fitted values. Own-range RMSE 467.81 on 35 months. The statsmodels first forecast is 15,063 vs app 15,784; the difference comes from its different seasonal adjustment/decomposition. |

References:

- [FPP3 — Simple forecasting methods](https://otexts.com/fpp3/simple-methods.html)
- [FPP3 — Exponential smoothing](https://otexts.com/fpp3/expsmooth.html)
- [FPP3 — ARIMA models](https://otexts.com/fpp3/arima.html)
- [statsmodels — ExponentialSmoothing](https://www.statsmodels.org/stable/generated/statsmodels.tsa.holtwinters.ExponentialSmoothing.html)
- [statsmodels — SARIMAX](https://www.statsmodels.org/stable/generated/statsmodels.tsa.statespace.sarimax.SARIMAX.html)
- [statsmodels — ThetaModel](https://www.statsmodels.org/stable/generated/statsmodels.tsa.forecasting.theta.ThetaModel.html)
- [Assimakopoulos & Nikolopoulos (2000), The theta model](https://doi.org/10.1016/S0169-2070(00)00070-4)
- [Hyndman & Billah (2003), Unmasking the Theta method](https://doi.org/10.1016/S0169-2070(01)00143-1)
- [Prophet — Trend changepoints](https://facebook.github.io/prophet/docs/trend_changepoints.html)

---

## 5. The common-window change

Warm-up lengths differ by model:

- Moving Average / Weighted MA: first 12 months blank (chosen k = 12) → 24 scored on their own range.
- ARIMA: first 3 months blank → 33 scored.
- SARIMA: first 26 months blank → 10 scored.
- Seasonal Naive, Holt-Winters, ETS: first season blank → 24 scored.
- Theta: the first month has no one-step drift fit → 35 scored.
- Everything else: 36 scored.

Comparing RMSE values computed over different windows is not like-for-like. `App.commonStart()`
takes the maximum first-finite index across all selected models (26 on this sample) and every row
is scored from there. That is the 10-month table in §2.

Reproduce with `node dev/audit-common-window.js`.

---

## 6. What this does and does not prove

**Proves:** the displayed MAE/RMSE/MAPE/R² are the correct functions of the arrays the app
produces; the arrays are the correct output of the documented equations; the browser shows those
numbers without a rendering or rounding mistake.

**Does not prove:** that Holt-Winters Additive will be the best model for 2027. All coefficients
in the main comparison table were estimated on the same 36 months that were scored. There is no
rolling-origin cross-validation and no prediction interval. 262.14 is a fit score, not a forecast
guarantee. The app now also computes the holdout split below and displays it as separate
**Holdout RMSE / MAPE** columns, which is a better guide than the in-sample table.

The `dev/holdout.js` experiment (train on the first 24 months, test the last 12) gives a different,
more sober picture: Holt-Winters Additive is still best of the 15, but its holdout RMSE is 555.60
and its MAPE is 2.81%, not 1.17%. That is the number to quote when someone asks how the model does
on months it has not seen. See §7.

For a production comparison, use rolling-origin evaluation on the same dates for all models and
report MASE or scaled errors alongside RMSE.

---

## 7. Holdout result (24-month train / 12-month test)

`node dev/holdout.js` fits every model on 2024-01 → 2025-12 and scores the held-out 2026 months.
The app's **Holdout Validation** mode performs the same computation (`App.computeValidation`,
`app.js:231`); the table below is the independent reference for those columns.

| Rank | Model | Holdout MAE | Holdout RMSE | Holdout MAPE % |
|---:|---|---:|---:|---:|
| 1 | **Holt-Winters Additive** | **456.38** | **555.60** | **2.81** |
| 2 | Holt-Winters Multiplicative | 496.21 | 606.55 | 2.98 |
| 3 | ETS (AIC-selected) | 568.49 | 693.49 | 3.47 |
| 4 | Theta Method | 540.40 | 765.34 | 3.35 |
| 5 | Prophet-style Regression | 658.74 | 883.46 | 4.17 |
| 6 | Seasonal Naive | 1,710.42 | 1,789.86 | 10.20 |
| 7 | Holt's Linear Trend | 1,916.98 | 2,128.36 | 12.11 |
| 8 | Linear Regression | 1,943.48 | 2,159.48 | 12.28 |
| 9 | Weighted MA | 1,712.56 | 2,204.87 | 9.77 |
| 10 | Moving Average | 2,117.81 | 2,692.54 | 11.71 |
| 11 | ARIMA | 2,530.76 | 2,862.03 | 16.10 |
| 11 | SARIMA *(fell back to ARIMA)* | 2,530.76 | 2,862.03 | 16.10 |
| 13 | Polynomial (2) | 2,902.45 | 3,068.73 | 18.01 |
| 14 | SES | 3,191.48 | 3,607.43 | 20.35 |
| 14 | Naive | 3,191.58 | 3,607.55 | 20.35 |

The holdout confirms the in-sample top two but widens the error substantially: Holt-Winters
Additive's RMSE rises from 262.14 (in-sample, common window) to 555.60, and its MAPE from 1.17% to
2.81%. The in-sample 1.17% is optimistic because the model was tuned on the same months. SARIMA's
`n = 24` training history is too short for its seasonal warm-up, so it takes the documented
fallback and produces the same forecasts as ARIMA in this test.

---

## 8. Reproduce this audit

```bash
# 1. Metric arithmetic (no dependencies)
node dev/audit-metrics.js

# 2. Independent Python reference; needs numpy, pandas, scipy, scikit-learn, statsmodels
python dev/audit_reference.py

# 3. Common-window ranking
node dev/audit-common-window.js

# 4. Existing all-model table (own fitted ranges)
node dev/verify-models.js

# 5. Holdout check
node dev/holdout.js
```

`dev/audit-metrics.js` also writes the raw arrays to
`%TEMP%/forecasttool-audit.json`, which `dev/audit_reference.py` reads.
