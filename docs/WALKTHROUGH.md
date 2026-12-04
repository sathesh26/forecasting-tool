# The Plain-English Guide to the Forecast Tool

This file explains the same thing three ways: first in six sentences, then with tiny numbers you can
do in your head, then with the real 36-month sample. No maths background needed.

Read it top to bottom once. The later sections reuse the same three ideas, so it gets easier as you go.

> This local copy includes five fixes described in Part 5: metrics now compare `fitted[i]` with
> `values[i]`, every model is scored on the same months, ARIMA/SARIMA now produce real past
> predictions, Seasonal Naive no longer scores its first 12 actuals as perfect predictions, and the
> holdout check is built into the app (in-sample and out-of-sample RMSE side by side).
> Where a number changed, the old upstream value is shown beside the new one.

---

## The whole thing in six sentences

1. You give the app a column of numbers in date order — here, monthly `Volume` for 3 years.
2. A **model** is a recipe that looks at those numbers and writes down two lists: what it *would have*
   predicted for each past month, and what it predicts for the next 12 months.
3. The past list is called **fitted**. The future list is called **forecast**.
4. We **grade** the fitted list against what actually happened using four scores: MAE, RMSE, MAPE, R².
5. The model with the lowest **RMSE** gets labelled "recommended".
6. Different recipes capture different patterns: last value, average, trend, season, or all of them.

That's it. Everything else is detail.

---

## Words you'll see (and what they really mean)

| Word | Plain meaning |
|---|---|
| **y** | the actual number for a month (e.g. `y[0]` = Jan 2024 = 11,261) |
| **ŷ** (say "y-hat") or **P** | the model's prediction for that same month |
| **error** / **residual** | actual minus prediction: `e = A − P` |
| **fitted** | the list of predictions for months that already happened (graded) |
| **forecast** | the list of predictions for months that haven't happened yet (not graded) |
| **n** | how many months of history you have (here `n = 36`) |
| **h** | how many months ahead you're predicting (here `h = 12`) |
| **m** or **sp** | the seasonal period: 12 for monthly data (one full year) |
| **in-sample** | "graded on months the model was allowed to study" — like practising on the exam paper |

---

# Part 0 — The data

`data/sample_forecast_data.csv` has 36 monthly rows, Jan 2024 → Dec 2026. We only use `Volume`:

| # | Month | Volume | | # | Month | Volume |
|---|---|---|---|---|---|---|
| 0 | 2024-01 | 11,261 | | 24 | 2026-01 | 13,658 |
| 1 | 2024-02 | 11,064 | | 25 | 2026-02 | 14,293 |
| 2 | 2024-03 | 11,334 | | 26 | 2026-03 | 15,376 |
| 3 | 2024-04 | 12,670 | | 27 | 2026-04 | 15,568 |
| 4 | 2024-05 | 13,236 | | 28 | 2026-05 | 16,550 |
| 5 | 2024-06 | 12,961 | | 29 | 2026-06 | 16,952 |
| 6 | 2024-07 | 13,957 | | 30 | 2026-07 | 17,847 |
| 7 | 2024-08 | 13,900 | | 31 | 2026-08 | 17,472 |
| 8 | 2024-09 | 13,172 | | 32 | 2026-09 | 16,103 |
| 9 | 2024-10 | 13,840 | | 33 | 2026-10 | 17,904 |
| 10 | 2024-11 | 15,504 | | 34 | 2026-11 | 20,195 |
| 11 | 2024-12 | 17,789 | | 35 | 2026-12 | 20,979 |

Three things to notice, because the models are hunting for exactly these:

- **It goes up over time.** ~11k in early 2024 → ~21k in late 2026. That's the **trend**.
- **December is always high** (17,789 then 20,195 then 20,979) and **January is always low**.
  That repeating yearly shape is the **seasonality**.
- **Not every month fits the pattern** (e.g. April 2024 jumps to 12,670). That's the **noise**.

Average = **15,165.47**, minimum = 11,064, maximum = 20,979.

---

# Part 1 — What the app means by "model"

Every model — from the dumbest to the fanciest — is just a recipe that fills in two columns:

```
MONTH        ACTUAL     FITTED (recipe's guess)   FORECAST (recipe's future)
Jan 2024     11,261     ?                          —
Feb 2024     11,064     ?                          —
...                                                  12 future months
Dec 2026     20,979     ?                          ?
Jan 2027     —          —                          ?
```

- **FITTED** = what the recipe *would have said* for months we already know. We can grade this.
- **FORECAST** = what it says for months we don't know. We can't grade this — that's the whole point
  of the tool, to guess it.

Think of a student. **Fitted** is the practice test they did while studying (we can mark it).
**Forecast** is the real exam (we can't mark it yet). We choose the student with the best practice
score and hope it carries over.

---

# Part 2 — Grading: the four metrics

We'll grade the dumbest possible model first, because the arithmetic is easy:

> **Naive recipe:** "next month will be exactly like this month."

To keep the sums short we use only the **first 6 months**. The app uses all 36 — same steps.

## Step 1 — Put actual and prediction side by side

| Month | Actual `A` | Naive prediction `P` |
|---|---|---|
| Jan | 11,261 | 11,261 |
| Feb | 11,064 | 11,261 |
| Mar | 11,334 | 11,064 |
| Apr | 12,670 | 11,334 |
| May | 13,236 | 12,670 |
| Jun | 12,961 | 13,236 |

For January there is no previous month, so the recipe copies January itself — that's why the first
error is exactly zero.

## Step 2 — How wrong was each guess?

```
error = actual − prediction
```

| Month | Actual | Prediction | Error |
|---|---|---|---|
| Jan | 11,261 | 11,261 | **0** |
| Feb | 11,064 | 11,261 | **−197** (over-guessed) |
| Mar | 11,334 | 11,064 | **+270** (under-guessed) |
| Apr | 12,670 | 11,334 | **+1,336** (way under) |
| May | 13,236 | 12,670 | **+566** |
| Jun | 12,961 | 13,236 | **−275** |

Notice Feb (−197) and Jun (−275) point one way, Mar/Apr/May the other. If we simply averaged the
errors, they'd partly cancel and make the model look better than it is. So all four metrics get rid
of the signs — either by taking the **absolute value** or by **squaring**.

---

## Metric 1 — MAE: "average miss, in units"

**M**ean **A**bsolute **E**rror. Take the absolute value of each error, then average.

```
|0| + |−197| + |270| + |1,336| + |566| + |−275|
=    0  +   197  +  270  +  1,336  +  566  +  275
= 2,644

MAE = 2,644 ÷ 6 months = 440.67
```

**What it means:** the guess is off by about **441 units** per month, on a series that averages
12,088 over this stretch — roughly **3.6 %**. Same unit as the data (units of Volume), so you can
read it directly: "we're typically wrong by 441 units."

**Good/bad:** lower is better. Compare it to the size of the numbers — 441 on 12,000 is decent;
441 on 600 would be terrible.

---

## Metric 2 — RMSE: "average miss, but big misses hurt more"

**R**oot **M**ean **S**quared **E**rror. Square each error (this also kills the minus signs),
average, then square-root to get back to normal units.

| Month | Error | Error² |
|---|---|---|
| Jan | 0 | 0 |
| Feb | −197 | 38,809 |
| Mar | 270 | 72,900 |
| Apr | **1,336** | **1,784,896** ← dominates everything |
| May | 566 | 320,356 |
| Jun | −275 | 75,625 |

```
sum of squares = 2,292,586
average        = 2,292,586 ÷ 6 = 382,097.67
RMSE           = √382,097.67   = 618.14
```

**What it means:** a typical miss of **618 units**, but weighted toward the worst month. That single
April error of 1,336 is 78 % of the total squared error.

### Why square instead of using absolute values?

Two forecasts, four months each:

```
Forecast A errors:  0, 0, 0, 10      → MAE = 2.5    RMSE = 5.0
Forecast B errors:  2.5, 2.5, 2.5, 2.5 → MAE = 2.5    RMSE = 2.5
```

Same MAE — but A has one disastrous month and B is consistently a bit off. RMSE punishes A and picks
B. **That's why the app ranks models by RMSE**: it prefers steady, reliable forecasts to ones that
are usually right but occasionally catastrophic.

Rule of thumb: `RMSE ÷ MAE` tells you how uneven the errors are. Here `618 ÷ 441 = 1.40` — noticeably
uneven, thanks to April. Close to 1.0 means the errors are all about the same size.

---

## Metric 3 — MAPE: "average miss, as a percentage"

**M**ean **A**bsolute **P**ercentage **E**rror. For each month, divide the error by the actual, turn
it into a percentage, then average.

| Month | \|error\| ÷ actual × 100 |
|---|---|
| Jan | 0 ÷ 11,261 = **0.00 %** |
| Feb | 197 ÷ 11,064 = **1.78 %** |
| Mar | 270 ÷ 11,334 = **2.38 %** |
| Apr | 1,336 ÷ 12,670 = **10.54 %** |
| May | 566 ÷ 13,236 = **4.28 %** |
| Jun | 275 ÷ 12,961 = **2.12 %** |

```
MAPE = (0 + 1.78 + 2.38 + 10.54 + 4.28 + 2.12) ÷ 6 = 21.11 ÷ 6 = 3.52 %
```

**What it means:** forecasts are off by **3.5 %** on average. Because it's a percentage it has no
units, so it's the one metric you can use to compare a `Volume` column with a `Revenue` column.

**Careful:** it breaks when actuals are near zero (dividing by ~0 explodes), which is why the code
skips months where the actual is 0.001 or less.

---

## Metric 4 — R²: "how much better than a dumb guess?"

R² (say "R-squared") answers a different question: *compared to just predicting the average every
single month, how much better is this model?*

The dumb baseline for our 6 months:

```
average = (11,261 + 11,064 + 11,334 + 12,670 + 13,236 + 12,961) ÷ 6
        = 72,526 ÷ 6 = 12,087.67
```

Now measure two piles of squared distances:

- **SStot** = how far the actual values sit from that flat average line (the total "wiggle" to explain)
- **SSres** = how far the actual values sit from **your model's** predictions (the wiggle left over)

```
Month  Actual    (Actual − 12,087.67)²
Jan    11,261          683,378
Feb    11,064        1,047,894
Mar    11,334          568,014
Apr    12,670          339,112
May    13,236        1,318,669
Jun    12,961          762,711
                      ---------
SStot               = 4,719,777.33

SSres (from RMSE)   = 2,292,586.00

R² = 1 − SSres ÷ SStot
   = 1 − 2,292,586 ÷ 4,719,777.33
   = 1 − 0.4857
   = 0.5143
```

**What it means:** the model explains **51.4 %** of the month-to-month variation. The scale:

| R² | Plain meaning |
|---|---|
| **1.00** | perfect — all wiggle explained |
| **0.51** | explains about half |
| **0.00** | no better than always saying "the average" |
| **−0.58** | **worse** than saying "the average" (the old, flawed Theta fit did this) |

Negative R² looks odd but it's legitimate: a model can be so wrong that you'd have been better off
ignoring it and predicting the mean.

---

## The four metrics on one card

| Metric | Units | Answers | Lower/higher better |
|---|---|---|---|
| **MAE** | same as data | "how far off, typically?" | lower |
| **RMSE** | same as data | "how far off, with big misses punished?" | **lower — the app's winner rule** |
| **MAPE** | % | "how far off, relatively?" | lower |
| **R²** | none | "how much better than the average?" | higher |

---

## Check yourself (answers at the bottom)

1. A model predicts `[10, 20, 30]` and the actual values are `[12, 18, 33]`. What is its MAE?
2. Two models have MAE 5. Model X has RMSE 5.1, model Y has RMSE 12. Which one has one huge miss?
3. R² = 0.0 — what does that literally mean?

<details>
<summary>Answers</summary>

1. Errors `−2, +2, −3` → absolute `2, 2, 3` → sum 7 → MAE = **2.33**.
2. **Y** — the gap between RMSE and MAE means the errors are uneven (one big one).
3. The model is exactly as good as predicting the average every time — no skill at all.

</details>

---

# Part 3 — The models, from dumb to clever

Each model is just a different rule for filling in `fitted` and `forecast`. They all add one more
idea to the previous one.

```
last value  →  last year's value  →  smoothing  →  + trend  →  + season  →  fancy variants
  naive        seasonal naive        SES/MA        Holt        Holt-Winters    ARIMA, Prophet…
```

## 3.1 Naive — "same as last month"

```
prediction for month t = actual of month t−1
forecast for every future month = the last actual = 20,979
```

That's the entire model. On the full 36 months: **RMSE 1,760.72, R² 0.46** (own range), or
1,194.09 on the common 10-month window.

Why it isn't last place: the series is fairly smooth month to month, so copying last month is
surprisingly okay.

## 3.2 Seasonal naive — "same as the same month last year"

This is the first *aha* moment. The rule is:

```
prediction for month t = actual from 12 months earlier
```

Because we have exactly 3 years and want 12 months ahead, the forecast is **literally the last 12
numbers, reused**:

```
Jan 2027 ← Jan 2026 = 13,658     Jul 2027 ← Jul 2026 = 17,847
Feb 2027 ← Feb 2026 = 14,293     Aug 2027 ← Aug 2026 = 17,472
Mar 2027 ← Mar 2026 = 15,376     Sep 2027 ← Sep 2026 = 16,103
Apr 2027 ← Apr 2026 = 15,568     Oct 2027 ← Oct 2026 = 17,904
May 2027 ← May 2026 = 16,550     Nov 2027 ← Nov 2026 = 20,195
Jun 2027 ← Jun 2026 = 16,952     Dec 2027 ← Dec 2026 = 20,979
```

**RMSE 1,835.37, scored on 24 months** (1,799.37 on the common window). The first 12 months have no
prior year, so they are left blank rather than filled with the actuals. It reproduces the December
peak, but on this sample it is still worse than plain naive (1,760.72): the year-over-year level
shifts a lot between 2024 and 2026.

## 3.3 SES — "a running average that leans on recent months"

**S**imple **E**xponential **S**moothing keeps one number called the **level** — its current best
guess of "where the series is right now". Each month it nudges the level toward the new actual:

```
new level = α × this month's actual + (1 − α) × old level
```

`α` (alpha) is between 0 and 1 and controls how much it trusts the newest month. The app optimises
α numerically and keeps the value with the smallest total squared error. Here it picks
**α = 0.582367**.

First two months by hand (`1 − α = 0.417633`):

```
start:  level = 11,261

Feb:  prediction = 11,261
      new level  = 0.582367 × 11,064 + 0.417633 × 11,261
                 = 6,443.30 + 4,702.97 = 11,146.27

Mar:  prediction = 11,146.27
      new level  = 0.582367 × 11,334 + 0.417633 × 11,146.27
                 = 6,600.55 + 4,655.05 = 11,255.60
```

After 36 months the level is **20,160.51**, and the forecast is that number repeated 12 times — a
flat line. **Own-range RMSE 1,742.04** (common-window 1,382.95). It has no concept of trend or
December.

**Why "exponential"?** Each update multiplies the old level by 0.4 again, so a month from 5 years ago
has been shrunk to almost nothing. Recent months dominate.

## 3.4 Moving average and weighted moving average

**Moving average** = "predict this month with the average of the last k months." The code searches
k = 2…12 and keeps the one with the lowest one-step error; on this data it picks **k = 12**. The
first prediction is therefore Jan 2025:

```
prediction for Jan 2025 = average(Jan…Dec 2024)
                        = 160,688 ÷ 12 = 13,390.67
actual Jan 2025                             = 12,793
error                                       = +597.67  (too high)
```

It lags behind a rising series: by the time it averages the last 12 months, the series has moved on.

**Weighted** moving average fixes that by giving newer months bigger weights 1,2,3,…,12:

```
(1×11,261 + 2×11,064 + … + 12×17,789) ÷ (12×13/2)
= 1,111,876 ÷ 78 = 14,254.82
```

Now it's ~864 higher than the plain average. On this particular first prediction that overshoots
Jan 2025's 12,793 even more (error +1,461.82), because December is weighted most heavily. Across
the whole history the two are a dead heat: own-range RMSE 1,912.71 for the plain average and
1,907.08 for the weighted one. Both lag the trend badly compared with the seasonal models.

## 3.5 Holt — "add a trend line"

Holt keeps **two** numbers: the level (where we are) and the trend (how fast we're climbing).
Predictions add them together:

```
prediction for next month = level + trend
```

On this data the optimiser settles at `level = 18,621.31`, `trend = +205.15 per month`:

```
Jan 2027 = 18,621.31 + 205.15      = 18,826.46
Feb 2027 = 18,621.31 + 2×205.15    = 19,031.61
Mar 2027 = 18,621.31 + 3×205.15    = 19,236.75
```

**RMSE 1,537.45.** The trend is there, but it still doesn't know about December, so it barely beats
naive. Notice that α collapsed to ~0.0001 and β to ~0: the best Holt fit on this short series is
effectively a fixed straight line through the whole history.

## 3.6 Holt-Winters (additive) — "level + trend + month-of-year"

This is the model that finally gets it. It keeps **three** things:

- `L` = level — where the series is now
- `T` = trend — how fast it's rising per month
- `S[month]` = a seasonal offset — how far above/below the trend each calendar month usually sits

Prediction:

```
prediction = L + T + S[month]
```

The initial level, trend and 12 seasonal offsets are **free parameters**, started from the first two
years and then optimised together with α, β and γ. The optimiser finds:

```
L₀ = 15,568.97
T₀ = +500.43 per month
S₀[Jan] = −2,071.39   (January starts ~2,071 below trend)
S₀[Dec] = +3,596.47   (December starts ~3,596 above)
```

and **α = 0.224583, β = 0.078673, γ = 0.000069**. After 36 months the final state is:

```
L        = 17,671.27
T        = +139.47 per month
S[Jan]   = −2,071.54
S[Feb]   = −2,287.58
```

**Building the forecast by hand:**

```
Jan 2027 = L + 1×T + S[Jan] = 17,671.27 + 139.47 − 2,071.54 = 15,739.20
Feb 2027 = L + 2×T + S[Feb] = 17,671.27 + 278.94 − 2,287.58 = 15,662.62
Mar 2027 = L + 3×T + S[Mar] = 17,671.27 + 418.41 − 1,034.23 = 17,055.45
```

Read the January line out loud: *"the trend says ~17,811 by January, but January always runs ~2,072
below trend, so expect ~15,739."* That sentence is the whole model.

**Own-range RMSE 298.07, R² 0.982; on the common 10-month window RMSE 262.14, R² 0.978.** Compare
with naive's 1,760.72 / 0.46. Nothing changed except accounting for the month of the year — errors
dropped by ~85%.

**Multiplicative variant:** instead of *adding* the seasonal offset it *multiplies* by a factor.
On this data the fitted factors end up at **January 0.867** (13 % below trend) and **December 1.216**
(22 % above). Better when the seasonal swing grows with the level; here it scores own-range RMSE
320.61 — slightly worse than additive.

## 3.7 Prophet-style — "a trend that can bend + smooth yearly waves"

Same three ingredients as Holt-Winters, but written as a regression instead of a smoothing loop:

```
1. put time on a 0…1 scale
2. trend = straight line + three extra pieces that let the slope change
           at 25 %, 50 % and 75 % of the history (the "changepoints")
3. season = four sine/cosine pairs that can draw a smooth yearly wave
4. prediction = trend + season
```

The trend is *piecewise linear*: it starts with one slope, then is allowed to bend a little at each
changepoint. The seasonal part is not a separate offset for each month; it is a smooth Fourier curve.
Both are fitted together by ridge regression, which keeps the extra bend and wave coefficients from
running away.

```
Jan 2027 forecast = trend(Jan 2027) + smooth seasonal(Jan) = 16,986.57
```

**Own-range RMSE 485.72, R² 0.961; common-window RMSE 379.84.** It is behind the three
seasonal-smoothing models. It is closer to real Prophet than the previous "OLS line + average month
offsets", but it still fixes the changepoints by hand and has no holidays or uncertainty intervals.
That is why the label says **Prophet-style**, not Prophet.

## 3.8 ETS — "try the sensible exponential-smoothing family, keep the best"

ETS means **Error, Trend, Seasonal**. This implementation always uses additive error and tries:

```
trend:     none  |  additive  |  additive with damping
seasonal:  none  |  additive
```

Each candidate is the familiar level/trend/season update:

```
guess  = level + trend + seasonal offset
error  = actual − guess
level  = level + trend + α × error
trend  = trend + β × error
season = seasonal + γ × error
```

The smoothing parameters *and* the initial states are optimised, then the candidate with the lowest
**AICc** wins — a score that rewards fit but charges a penalty for extra parameters. On this data it
chooses **ETS(A,A,A)**: additive trend, additive season, no damping, with α = 0.000798,
β = 0.022799, γ = 0.037748, φ = 1.

```
Jan 2027 = level + 1×trend + seasonal[Jan]
         = 17,706.21 + 147.996 − 2,051.40 = 15,802.81
```

**Own-range RMSE 276.23 on 24 scored months, R² 0.985; common-window RMSE 271.60.** It lands almost
on top of Holt-Winters — expected, because `ETS(A,A,A)` is the state-space form of additive
Holt-Winters. The two rows are not duplicates: the parameters and the AICc choice are estimated
separately, and they differ slightly. It is still an additive-only ETS, not the full statsmodels
model space.

## 3.9 Theta — "smooth the short term, then add half the trend"

Theta is easiest to remember as **SES plus a drift**:

```
1. remove the yearly pattern (if there is one)
2. smooth the remainder with SES and choose α by least squared error
3. measure the straight-line slope b₀ of the remainder
4. each one-step fitted value = SES guess + 0.5 × b₀ × [1/α − (1−α)^(t−1)/α]
5. each future value          = final SES level + 0.5 × b₀ × [h−1 + 1/α − (1−α)^n/α]
6. add the yearly pattern back
```

The `0.5 ×` is the θ = 2 case: the theta line with θ = 2 is exactly SES plus half the OLS drift
(Hyndman–Billah). On this sample α = 0.61399, b₀ = 151.4245, and the seasonal adjustment is
multiplicative.

```
Jan 2027 = 15,784.47
```

**Own-range RMSE 467.81 on 35 scored months, R² 0.962; common-window RMSE 465.90.** The old version
used the *final* SES level for every historical month, which quietly peeked at the future and
produced the fake RMSE of 3,094.84. The standard one-step version is competitive with Prophet-style
here, but behind the seasonal-smoothing models.

## 3.10 The rest, in one line each

| Model | What it adds | Own-range RMSE here | Verdict |
|---|---|---|---|
| **ARIMA** | ARMA on the month-to-month change, order chosen by AICc | 1,415 | 33 scored months; selected `(0,1,2)+const` |
| **SARIMA** | ARMA on the year-over-year change, seasonal order chosen by AICc | 321 | 10 scored months; selected `(0,0,1)(0,1,0)[12]+const` |
| **ETS** | picks the best additive trend/season combination by AICc | 276 | 24 scored months; selected ETS(A,A,A) |
| **Theta** | SES plus half the OLS trend, with seasonal adjustment | 468 | 35 scored months; standard θ=2, no look-ahead |
| **Linear regression** | a straight line only | 1,499 | decent, no season |
| **Polynomial (degree 2)** | a curved line only | 1,496 | barely different from straight |
| **Weighted MA** | recent months weighted 1–12 | 1,907 | lags the trend |
| **Moving average** | average of the last 12 months | 1,913 | lags the trend |
| **SES** | running level only | 1,742 | flat forecast |
| **Naive** | repeat last month | 1,761 | no trend, no season |

**How ARIMA/SARIMA now get past predictions:** they make a *one-step* guess and check it immediately.

- ARIMA: "March 2024 was 11,334; the model predicts the April change as +230.91 →
  guess 11,564.91 for April." Compare to the real 12,670, record the error, move on. It needs the
  first few changes, so Jan–Mar 2024 are blank.
- SARIMA: "March 2025 was 13,709; the model predicts the March-2026 change as +1,520.18 →
  guess 15,229.18 for March 2026." Compare to the real 15,376, record the error, move on. Seasonal
  estimation needs a full year plus warm-up, so the first 26 months are blank.

Only the filled months are graded — 33 for ARIMA, 10 for SARIMA on its own range.

---

## 3.11 The "so what?" comparison

Same data, two models, side by side:

| | Naive | Holt-Winters Additive |
|---|---|---|
| Understands the upward trend? | no | yes |
| Understands December is busy? | no | yes |
| Own-range RMSE (units) | 1,760.72 | 298.07 |
| Common-window RMSE (units) | 1,194.09 | 262.14 |
| 12-month holdout RMSE (units) | 3,607.55 | **555.60** |
| Share of variation explained (R², own range) | 46 % | 98 % |
| Jan 2027 forecast | 20,979 | 15,739 |

Naive says January will be the highest month of the year — because December was. Holt-Winters says
January will be one of the *lowest* — because that's what January always is. That difference is the
value of the whole tool.

---

# Part 4 — Reading the app screen

When you click **Execute Forecast**, you get cards and a table. Here's what each is telling you:

| On screen | What it means |
|---|---|
| **Recommended Model** | the model with the lowest *in-sample* common-window RMSE (**262.14 → Holt-Winters Additive**; ETS is 271.60) |
| **Holdout RMSE (on the card)** | how the same recommended model scored on the last 12 months when they were withheld (**555.60**). This is the honest "unseen future" number, not a fit score. |
| **Expected Change +22.5 %** | average of the 12 Holt-Winters forecasts vs average of history: `(18,577.73 − 15,165.47) ÷ 15,165.47` |
| **Detected Trend: Upward** | the best-fit straight line has a positive slope (here +187.6/month) |
| **Seasonality: Detected (12)** | months repeat a yearly pattern; "strength 64 %" means month-of-year explains ~64 % of the variation |
| **Data Quality 100/100** | heuristic score: missing values, outliers, short history |
| **Historical / Forecast Average** | 15,165.47 vs 18,577.73 (using the recommended model) |
| **Peak / Lowest Forecast** | Dec 2027 = 22,941.37 and Feb 2027 = 15,662.62 |
| **Anomalies** | months outside 2×IQR of the rest; 0 here |
| **Validation Mode checkbox** | in step 2, on by default. It withholds the last H months (H = your forecast horizon), fits every model only on the earlier months, then scores the forecasts on the withheld months. |
| **Comparison table** | 8 columns: in-sample `N`/MAE/RMSE/MAPE/R² on the common 10 months, then **Holdout RMSE** and **Holdout MAPE** on the withheld 12 months. |
| **Validation note** | under the table: which months were withheld, how many months were used for fitting, and which model had the lowest holdout RMSE. |
| **Detailed Numbers** | every actual + every model's fitted/future number, row by row |

**In-sample vs holdout, in one sentence:** in-sample RMSE (262.14) asks *"how closely did the fitted
line track months the model was allowed to see?"*; holdout RMSE (555.60) asks *"how wrong was it on
months it never saw?"* Both are real; the second is the better guide to 2027. No model predicts the
future exactly with zero error.

The split is a single 24-month train / 12-month test block. It proves the models are not merely
memorising history, but it is still only one test year. A different starting point (rolling-origin
validation) would give a range rather than one number.

---

# Part 5 — The fixes that changed the numbers

Good to know if you compare this copy with the upstream site or an older screenshot.

### Fix 1 — Moving average was graded against the wrong months

Moving average has no prediction for the first k months (it needs k months of history first), so its
`fitted` list starts with blanks. The old code removed the blanks and compared the remaining
predictions against the **first** N actuals instead of the **last** N:

```
should be:   prediction for Jan 2025 … Dec 2026  vs  actual Jan 2025 … Dec 2026
upstream:    prediction for Jan 2025 … Dec 2026  vs  actual Jan 2024 … Dec 2025   ← wrong
this copy:   prediction for Jan 2025 … Dec 2026  vs  actual Jan 2025 … Dec 2026   ✓
```

| | MAE | RMSE |
|---|---:|---:|
| upstream app (misaligned) | 1,227.51 | 1,486.49 |
| this local copy (own range) | **1,408.78** | **1,912.71** |
| this local copy (common window) | **1,455.43** | **1,972.49** |

Because a moving average lags a rising series, it under-predicts relative to where the series has
moved; comparing it to older, lower actuals used to hide part of that error. The new
`App.alignedPairs()` simply keeps the month index: `fitted[i]` is compared only with `values[i]`.
This also affects weighted MA.

### Fix 2 — ARIMA/SARIMA had no past predictions to grade

Upstream those two models returned `fitted = null, null, … ` for all 36 months. With zero comparisons:

- MAE and RMSE became `Infinity`
- MAPE became `0.00` (the code returns 0 when there is nothing to average)
- the table highlighted that fake `0.00` as "best MAPE"

This copy gives both models real one-step-ahead fitted values and searches their orders by AICc, so
they are scored properly:

| Model | Warm-up blanks | Scored months | MAE | RMSE | MAPE |
|---|---:|---:|---:|---:|---:|
| ARIMA `(0,1,2)+const` | 3 | 33 | 1,024.86 | 1,414.97 | 6.61 % |
| SARIMA `(0,0,1)(0,1,0)[12]+const` | 26 | 10 | 268.41 | **320.97** | **1.55 %** |

SARIMA's `1.55 %` is now a genuine score, not an empty-array artifact. It does **not** win the
common-window comparison, because only 10 months remain after its seasonal warm-up. The overall
recommendation is **Holt-Winters Additive** at common-window RMSE 262.14, replacing the old
Prophet-style row (515.00). If any model ever has no numeric fitted values, it is left out of the
comparison table instead of showing fake `Infinity`/`0`.

**One honest caveat:** all four scores are still *in-sample*. ARIMA's coefficients were estimated
using all 36 months, including months its `fitted` values are being checked against. So 1,414.97
means "fit to this history", not "proven forecast error for 2027". The 24/12-month holdout in
`docs/VERIFICATION.md` is a better guide.

### Fix 3 — Seasonal Naive was grading the answers

Upstream filled the first 12 fitted values with the actuals themselves:

```js
fitted[i] = pi >= 0 ? data[pi] : data[i];   // i < 12 -> data[i], a perfect "prediction"
```

That is 12 free zero-error months in a 36-month score. They are now `null` warm-up cells, so the
model is graded only from Jan 2025 onward:

| Seasonal Naive | Before | After |
|---|---:|---:|
| Scored months | 36 | 24 |
| MAE | 1,172.47 | 1,758.71 |
| RMSE | 1,498.57 | 1,835.37 |
| MAPE | 7.34 % | 11.01 % |
| R² | 0.629 | 0.334 |

It no longer looks better than plain naive. The forecast is unchanged (the last 12 values, reused).
The full independent audit is in `docs/VERIFICATION.md`.

### Fix 4 — Models were graded on different amounts of history

Even after the alignment fix, each model was still scored on its own fitted range: 36 months for the
regressions, 33 for ARIMA, 26 for Holt-Winters, only 10 for SARIMA. A model with a short warm-up was
therefore graded on a different stretch of data, which makes the RMSE values hard to compare.

`App.commonStart()` now finds the latest first-finite fitted index across all selected models (26
here) and scores every model from that month onward. The comparison table shows the resulting `N`
(10). The ranking becomes:

| Rank | Model | Common-window RMSE |
|---:|---|---:|
| 1 | **Holt-Winters Additive** | **262.14** |
| 2 | ETS (AIC-selected) | 271.60 |
| 3 | Holt-Winters Multiplicative | 272.21 |
| 4 | SARIMA | 320.97 |
| 5 | Prophet-style | 379.84 |
| 6 | Theta | 465.90 |
| 7 | ARIMA | 1,001.26 |

This is still an in-sample comparison — the common window makes the models comparable, not the test
out-of-sample. The 24/12-month holdout is the honest forecast check, and it is now computed inside
the app (see Fix 5).

### Fix 5 — The holdout check is now visible in the app

Before, the honest out-of-sample number existed only in `dev/holdout.js`. Now step 2 has a
**Holdout Validation** checkbox (on by default). When it is on:

```
1. take the last H months out of the history   (H = forecast horizon, 12 here)
2. fit every selected model on the earlier 24 months only
3. forecast the 12 withheld months
4. compare those forecasts with the real 2026 values
5. put the result in the table as "Holdout RMSE" / "Holdout MAPE"
```

The recommendation still uses the in-sample common-window RMSE, so the table now shows both:
262.14 (fit) and 555.60 (unseen months) for Holt-Winters Additive. On this sample the holdout also
ranks Holt-Winters Additive first; see `docs/VERIFICATION.md` for the full 15-model holdout table.

This is one fixed 24/12 split, not a rolling-origin test. It is a sanity check on real forecasting
skill, not a guarantee about 2027. No model predicts the future exactly with zero error.

---

# Part 6 — Cheat sheet

**The four scores**

```
MAE  = average of |actual − prediction|
RMSE = square root of (average of (actual − prediction)²)
MAPE = average of |actual − prediction| ÷ actual × 100
R²   = 1 − (sum of squared prediction errors) ÷ (sum of squared gaps from the mean)
```

**The models**

```
naive            prediction = last month's actual
seasonal naive   prediction = same month last year
moving average   prediction = average of last k months
SES              running level, nudged by α each month
Holt             level + trend
Holt-Winters     level + trend + month-of-year offset
ETS              pick the best additive trend/season smoothing by AICc
Prophet-style    bending trend + smooth Fourier yearly wave
Theta            SES + half the OLS trend, with seasonal adjustment
```

**The workflow**

```
data → each model fills fitted[] and forecast[] → score fitted[] with MAE/RMSE/MAPE/R²
     → lowest RMSE = "recommended" → export forecast[]
```

**The one thing to remember:** a model is only as good as the pattern it can express. If your data
has a yearly cycle, use something that has a "month of year" slot — that single idea is what takes
the own-range error from 1,760.72 down to 298.07 on this dataset (and 1,194.09 → 262.14 on the
common window).

---

*Reproduce every number: `node dev/compute-walkthrough.js` from the `forecasttool` folder.*
