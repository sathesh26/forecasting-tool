# Independent model audit for the forecasting tool.
#
# Reads the raw fitted/forecast arrays exported by dev/audit-metrics.js,
# recomputes the same models from their textbook equations, and compares them
# with statsmodels / scikit-learn reference implementations.
#
# Usage:
#   node dev/audit-metrics.js
#   <audit-venv>/python.exe dev/audit_reference.py
import json
import os
import tempfile
import warnings
from math import comb

import numpy as np
import pandas as pd
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    mean_absolute_percentage_error,
    r2_score,
)

warnings.filterwarnings("ignore")

AUDIT = os.path.join(tempfile.gettempdir(), "forecasttool-audit.json")
with open(AUDIT, encoding="utf-8") as fh:
    audit = json.load(fh)

y = np.array(audit["values"], dtype=float)
n = len(y)
h = 12
sp = 12
app = {row["name"]: row for row in audit["rows"]}


def as_array(values):
    return np.array([np.nan if v is None else v for v in values], dtype=float)


def metrics(actual, predicted):
    actual = np.asarray(actual, dtype=float)
    predicted = np.asarray(predicted, dtype=float)
    return {
        "mae": mean_absolute_error(actual, predicted),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "mape": mean_absolute_percentage_error(actual, predicted) * 100,
        "r2": r2_score(actual, predicted),
    }


def aligned(fitted):
    mask = np.isfinite(fitted)
    return y[mask], fitted[mask]


print("=" * 78)
print("1. METRIC DEFINITIONS: app values vs scikit-learn")
print("=" * 78)
print(f"{'MODEL':30}{'metric':7}{'app':>13}{'sklearn':>14}{'diff':>12}")
worst = 0.0
for name, row in app.items():
    for key, value in row["appMetrics"].items():
        ref = metrics(*aligned(as_array(row["fitted"])))[key]
        worst = max(worst, abs(value - ref))
        print(f"{name:30}{key:7}{value:13.6f}{ref:14.6f}{abs(value-ref):12.2e}")
print(f"\nworst metric difference: {worst:.2e}")

# ---------------------------------------------------------------------------
# 2. Rebuild each model from its equations
# ---------------------------------------------------------------------------
def ols(x, target):
    X = np.column_stack([np.ones(len(x)), x])
    beta, *_ = np.linalg.lstsq(X, target, rcond=None)
    return beta  # intercept, slope


def ar_estimate(series, p):
    rows, target = [], []
    for i in range(p, len(series)):
        rows.append([1.0] + [series[i - j - 1] for j in range(p)])
        target.append(series[i])
    beta, *_ = np.linalg.lstsq(np.array(rows), np.array(target), rcond=None)
    return beta[0], beta[1:]


def ses_grid(data):
    best = None
    for a in np.arange(0.05, 0.951, 0.05):
        level = data[0]
        fitted = [level]
        for i in range(1, len(data)):
            fitted.append(level)
            level = a * data[i] + (1 - a) * level
        sse = np.sum((data[1:] - np.array(fitted[1:])) ** 2)
        if best is None or sse < best[0]:
            best = (sse, a, level, np.array(fitted))
    return best


def holt_grid(data):
    best = None
    for a in np.arange(0.1, 0.91, 0.1):
        for b in np.arange(0.05, 0.601, 0.05):
            level = data[0]
            trend = data[1] - data[0]
            fitted = [level]
            for i in range(1, len(data)):
                fitted.append(level + trend)
                prev = level
                level = a * data[i] + (1 - a) * (prev + trend)
                trend = b * (level - prev) + (1 - b) * trend
            sse = np.sum((data[1:] - np.array(fitted[1:])) ** 2)
            if best is None or sse < best[0]:
                best = (sse, a, b, level, trend, np.array(fitted))
    return best


def ets_fit(data, params, horizon, sp):
    """Rebuild the additive ETS recursion from the selected component string."""
    components = params["model"][4:-1].split(",")
    trend = components[1].startswith("A")
    seasonal = components[2] == "A"
    alpha, beta = params["alpha"], params["beta"]
    gamma, phi = params["gamma"], params["phi"]
    n = len(data)
    score_start = sp if seasonal else 1
    level = params.get("initialLevel", data[0])
    slope = params.get("initialTrend", 0.0) if trend else 0.0
    season = np.array(params.get("initialSeasonal", np.zeros(sp)), dtype=float) if seasonal else np.zeros(sp)

    fitted = np.full(n, np.nan)
    for t in range(n):
        s_prev = season[t % sp] if seasonal else 0.0
        trend_term = phi * slope if trend else 0.0
        pred = level + trend_term + s_prev
        if t >= score_start:
            fitted[t] = pred
        e = data[t] - pred
        level = level + trend_term + alpha * e
        if trend:
            slope = trend_term + beta * e
        if seasonal:
            season[t % sp] = s_prev + gamma * e

    forecast = []
    for h in range(1, horizon + 1):
        trend_sum, factor = 0.0, 1.0
        if trend:
            for _ in range(1, h + 1):
                factor *= phi
                trend_sum += factor * slope
        s = season[(n + h - 1) % sp] if seasonal else 0.0
        forecast.append(level + trend_sum + s)
    return fitted, np.array(forecast)


def prophet_rebuild(data, params, horizon):
    """Rebuild the changepoint + Fourier ridge regression."""
    n = len(data)
    cps = params["changepoints"]
    order = params["fourierOrder"]
    lam = params["ridge"]

    def features(i):
        t = i / (n - 1) if n > 1 else 0.0
        row = [1.0, t] + [max(0.0, t - c) for c in cps]
        for k in range(1, order + 1):
            row += [np.sin(2 * np.pi * k * i / 12), np.cos(2 * np.pi * k * i / 12)]
        return row

    X = np.array([features(i) for i in range(n)])
    xtx = X.T @ X
    xty = X.T @ data
    for j in range(1, xtx.shape[0]):
        xtx[j, j] += lam
    try:
        coef = np.linalg.solve(xtx, xty)
    except np.linalg.LinAlgError:
        coef, *_ = np.linalg.lstsq(xtx, xty, rcond=None)
    fitted = X @ coef
    forecast = np.array([np.dot(features(n + h), coef) for h in range(horizon)])
    return fitted, forecast


def theta_rebuild(data, params, sp, horizon):
    """Hyndman-Billah theta(2) = SES with half-slope drift, reseasonalised."""
    n = len(data)
    alpha = params["alpha"]
    b0 = params["b0"]
    multiplicative = params["seasonal"] == "multiplicative"
    applied = params["seasonal"] != "none"
    seasonal = np.zeros(sp)
    if applied:
        intercept, slope = ols(np.arange(n), data)
        trend_fit = intercept + slope * np.arange(n)
        for j in range(sp):
            vals = []
            for i in range(j, n, sp):
                t = max(trend_fit[i], 1e-6)
                vals.append(data[i] / t if multiplicative else data[i] - t)
            seasonal[j] = np.mean(vals) if vals else 0.0
        m = seasonal.mean()
        if multiplicative and m > 0:
            seasonal /= m
        else:
            seasonal -= m
            multiplicative = False
        x = data / np.maximum(seasonal[np.arange(n) % sp], 1e-6) if multiplicative \
            else data - seasonal[np.arange(n) % sp]
    else:
        x = data.copy()

    level = x[0]
    ses_fit = np.full(n, np.nan)
    for t in range(1, n):
        ses_fit[t] = level
        level = alpha * x[t] + (1 - alpha) * level

    fitted = np.full(n, np.nan)
    for t in range(1, n):
        drift = 0.5 * b0 * (1 / alpha - (1 - alpha) ** (t - 1) / alpha)
        value = ses_fit[t] + drift
        fitted[t] = value * seasonal[t % sp] if multiplicative else value + seasonal[t % sp]
    forecast = []
    for step in range(1, horizon + 1):
        drift = 0.5 * b0 * (step - 1 + 1 / alpha - (1 - alpha) ** n / alpha)
        value = level + drift
        forecast.append(value * seasonal[(n + step - 1) % sp] if multiplicative
                        else value + seasonal[(n + step - 1) % sp])
    return fitted, np.array(forecast)


def hw_grid(data, multiplicative=False):
    best = None
    for a in (0.1, 0.3, 0.5):
        for b in (0.05, 0.2):
            for g in (0.1, 0.3):
                level = data[:12].mean()
                trend = (data[12:24].mean() - data[:12].mean()) / 12
                if multiplicative:
                    season = data[:12] / level
                else:
                    season = data[:12] - level
                fitted = np.zeros(len(data))
                for i in range(12):
                    fitted[i] = (level + trend) * season[i] if multiplicative else level + trend + season[i]
                for i in range(12, len(data)):
                    s = season[i % 12]
                    fitted[i] = (level + trend) * s if multiplicative else level + trend + s
                    prev = level
                    if multiplicative:
                        level = a * (data[i] / max(s, 0.001)) + (1 - a) * (prev + trend)
                        trend = b * (level - prev) + (1 - b) * trend
                        season[i % 12] = g * (data[i] / max(level, 0.001)) + (1 - g) * s
                    else:
                        level = a * (data[i] - s) + (1 - a) * (prev + trend)
                        trend = b * (level - prev) + (1 - b) * trend
                        season[i % 12] = g * (data[i] - level) + (1 - g) * s
                sse = np.sum((data[12:] - fitted[12:]) ** 2)
                if best is None or sse < best[0]:
                    best = (sse, a, b, g, level, trend, season.copy(), fitted)
    return best


def rebuild_arma(params):
    """Rebuild the app's CSS ARIMA/SARIMA from its exported coefficients."""
    p, d, q = params["order"]
    P, D, Q, m = params["seasonalOrder"]
    ar = np.array(params["ar"], dtype=float)
    ma = np.array(params["ma"], dtype=float)
    mu = params["mu"]

    z = y.copy()
    for _ in range(D):
        z = z[m:] - z[:-m]
    w = z.copy()
    for _ in range(d):
        w = np.diff(w)
    nw = len(w)

    e = np.zeros(nw)
    preds = np.zeros(nw)
    model_start = max(len(ar) - 1, len(ma) - 1)
    for t in range(nw):
        pred = mu
        for lag in range(1, len(ar)):
            if t - lag >= 0:
                pred += ar[lag] * w[t - lag]
        for lag in range(1, len(ma)):
            if t - lag >= 0:
                pred += ma[lag] * e[t - lag]
        preds[t] = pred
        if t >= model_start:
            e[t] = w[t] - pred

    fit = np.full(n, np.nan)
    for j in range(model_start, nw):
        val = preds[j]
        tz = j + d
        for i in range(1, d + 1):
            val += (1 if i % 2 == 1 else -1) * comb(d, i) * z[tz - i]
        t = tz + D * m
        for i in range(1, D + 1):
            val -= ((-1) ** i) * comb(D, i) * y[t - i * m]
        if t < n:
            fit[t] = val

    wf, ef = list(w), list(e)
    out = []
    for _ in range(h):
        t = len(wf)
        pred = mu
        for lag in range(1, len(ar)):
            if t - lag >= 0:
                pred += ar[lag] * wf[t - lag]
        for lag in range(1, len(ma)):
            if t - lag >= 0:
                pred += ma[lag] * ef[t - lag]
        wf.append(pred)
        ef.append(0.0)
        out.append(pred)

    zf = list(z)
    for wv in out:
        t = len(zf)
        val = wv
        for i in range(1, d + 1):
            val += (1 if i % 2 == 1 else -1) * comb(d, i) * zf[t - i]
        zf.append(val)

    yf = list(y)
    for zv in zf[len(z):]:
        t = len(yf)
        val = zv
        for i in range(1, D + 1):
            val -= ((-1) ** i) * comb(D, i) * yf[t - i * m]
        yf.append(val)
    return fit, np.array(yf[len(y):])


def build_reference(name):
    if name == "Naive Forecast":
        fit = np.full(n, np.nan)
        fit[1:] = y[:-1]
        return fit, np.full(h, y[-1])
    if name == "Seasonal Naive":
        fit = np.full(n, np.nan)
        fit[sp:] = y[:-sp]
        return fit, np.array([y[n - sp + i] for i in range(h)])
    if name == "Moving Average":
        k = app[name]["params"]["window"]
        fit = np.full(n, np.nan)
        for i in range(k, n):
            fit[i] = y[i - k:i].mean()
        return fit, np.full(h, y[-k:].mean())
    if name == "Weighted Moving Average":
        k = app[name]["params"]["window"]
        weights = np.arange(1, k + 1)
        fit = np.full(n, np.nan)
        for i in range(k, n):
            fit[i] = np.dot(y[i - k:i], weights) / weights.sum()
        return fit, np.full(h, np.dot(y[-k:], weights) / weights.sum())
    if name == "Simple Exponential Smoothing":
        a = app[name]["params"]["alpha"]
        level = y[0]
        fit = np.full(n, np.nan)
        for i in range(1, n):
            fit[i] = level
            level = a * y[i] + (1 - a) * level
        return fit, np.full(h, level)
    if name == "Holt's Linear Trend":
        p = app[name]["params"]
        a, b = p["alpha"], p["beta"]
        level, trend = p["initialLevel"], p["initialTrend"]
        fit = np.full(n, np.nan)
        for i in range(1, n):
            pred = level + trend
            fit[i] = pred
            prev = level
            level = a * y[i] + (1 - a) * (prev + trend)
            trend = b * (level - prev) + (1 - b) * trend
        fc = np.array([level + i * trend for i in range(1, h + 1)])
        return fit, fc
    if name == "Holt-Winters Additive":
        p = app[name]["params"]
        a, b, g = p["alpha"], p["beta"], p["gamma"]
        level, trend, season = p["initialLevel"], p["initialTrend"], np.array(p["initialSeasonal"])
        fit = np.full(n, np.nan)
        for i in range(n):
            s = season[i % sp]
            pred = level + trend + s
            if i >= sp:
                fit[i] = pred
            prev = level
            level = a * (y[i] - s) + (1 - a) * (prev + trend)
            trend = b * (level - prev) + (1 - b) * trend
            season[i % sp] = g * (y[i] - level) + (1 - g) * s
        fc = np.array([level + i * trend + season[(n + i - 1) % sp] for i in range(1, h + 1)])
        return fit, fc
    if name == "Holt-Winters Multiplicative":
        p = app[name]["params"]
        a, b, g = p["alpha"], p["beta"], p["gamma"]
        level, trend, season = p["initialLevel"], p["initialTrend"], np.array(p["initialSeasonal"])
        fit = np.full(n, np.nan)
        for i in range(n):
            s = season[i % sp]
            pred = (level + trend) * s
            if i >= sp:
                fit[i] = pred
            prev = level
            level = a * (y[i] / s) + (1 - a) * (prev + trend)
            trend = b * (level - prev) + (1 - b) * trend
            season[i % sp] = g * (y[i] / max(level, 1e-9)) + (1 - g) * s
        fc = np.array([(level + i * trend) * season[(n + i - 1) % sp] for i in range(1, h + 1)])
        return fit, fc
    if name == "Linear Regression":
        x = np.arange(n)
        intercept, slope = ols(x, y)
        return intercept + slope * x, np.array([intercept + slope * i for i in range(n, n + h)])
    if name == "Polynomial Regression":
        x = np.arange(n)
        coef = np.polyfit(x, y, 2)
        return np.polyval(coef, x), np.polyval(coef, np.arange(n, n + h))
    if name == "ARIMA":
        return rebuild_arma(app[name]["params"])
    if name == "SARIMA":
        return rebuild_arma(app[name]["params"])
    if name == "ETS (AIC-selected)":
        return ets_fit(y, app[name]["params"], h, sp)
    if name == "Prophet-style Regression":
        return prophet_rebuild(y, app[name]["params"], h)
    if name == "Theta Method":
        return theta_rebuild(y, app[name]["params"], sp, h)
    raise KeyError(name)


print("\n" + "=" * 78)
print("2. APP OUTPUT vs TEXTBOOK REBUILD (same equations, independent code)")
print("=" * 78)
print(f"{'MODEL':30}{'max|fit diff|':>16}{'max|fc diff|':>14}{'verdict':>12}")
rebuild = {}
for name, row in app.items():
    fit_ref, fc_ref = build_reference(name)
    fit_app = as_array(row["fitted"])
    both = np.isfinite(fit_app) & np.isfinite(fit_ref)
    fit_diff = np.max(np.abs(fit_app[both] - fit_ref[both])) if both.any() else np.nan
    fc_diff = np.max(np.abs(np.array(row["forecast"]) - fc_ref))
    rebuild[name] = (fit_ref, fc_ref)
    ok = (fit_diff < 1e-6) and (fc_diff < 1e-6)
    print(f"{name:30}{fit_diff:16.2e}{fc_diff:14.2e}{'MATCH' if ok else 'DIFF':>12}")

# ---------------------------------------------------------------------------
# 3. Reference libraries
# ---------------------------------------------------------------------------
import statsmodels.api as sm
from statsmodels.tsa.holtwinters import ExponentialSmoothing, Holt, SimpleExpSmoothing
from statsmodels.tsa.statespace.sarimax import SARIMAX
from statsmodels.tsa.forecasting.theta import ThetaModel

print("\n" + "=" * 78)
print("3. APP vs statsmodels REFERENCE")
print("=" * 78)
print("In-sample RMSE is shown on the comparable valid range (warm-up excluded).")
print(f"{'MODEL':54}{'RMSE':>9}  n")


def app_stats(name):
    fit = as_array(app[name]["fitted"])
    valid = np.isfinite(fit)
    rmse = float(np.sqrt(np.mean((y[valid] - fit[valid]) ** 2)))
    return rmse, int(valid.sum()), int(np.argmax(valid)) if valid.any() else -1


def sm_stats(fitted_values, skip=0):
    fv = np.asarray(fitted_values, dtype=float)
    valid = np.isfinite(fv)
    if skip:
        valid[:skip] = False
    rmse = float(np.sqrt(np.mean((y[valid] - fv[valid]) ** 2)))
    return rmse, int(valid.sum())


def show(label, rmse, count):
    print(f"{label:54}{rmse:9.3f}  {count}")


def fc_line(label, forecast):
    print(f"{label:54}" + "  ".join(f"{v:9.1f}" for v in np.asarray(forecast)[:3]))


# SES
try:
    ses = SimpleExpSmoothing(y, initialization_method="estimated").fit(optimized=True)
    show(f"SES statsmodels (alpha={ses.model.params['smoothing_level']:.3f})", *sm_stats(ses.fittedvalues, skip=1))
    fc_line("  SES statsmodels forecast (h=1..3)", ses.forecast(h))
except Exception as exc:
    print("SES reference failed:", exc)
show("SES app (Nelder-Mead alpha=%.2f)" % app["Simple Exponential Smoothing"]["params"]["alpha"], *app_stats("Simple Exponential Smoothing")[0:2])
fc_line("  SES app forecast (h=1..3)", app["Simple Exponential Smoothing"]["forecast"])

# Holt
try:
    holt = Holt(y, initialization_method="estimated").fit(optimized=True)
    show(f"Holt statsmodels (a={holt.model.params['smoothing_level']:.3f}, b={holt.model.params['smoothing_trend']:.3f}, damped=False)",
         *sm_stats(holt.fittedvalues, skip=1))
    fc_line("  Holt statsmodels forecast (h=1..3)", holt.forecast(h))
except Exception as exc:
    print("Holt reference failed:", exc)
show("Holt app (alpha/beta + initial states optimized)", *app_stats("Holt's Linear Trend")[0:2])
fc_line("  Holt app forecast (h=1..3)", app["Holt's Linear Trend"]["forecast"])

# Holt-Winters
hw_models = {}
for seasonal, app_name in (("add", "Holt-Winters Additive"), ("mul", "Holt-Winters Multiplicative")):
    try:
        hw = ExponentialSmoothing(
            y, trend="add", seasonal=seasonal, seasonal_periods=sp,
            initialization_method="estimated",
        ).fit(optimized=True)
        hw_models[seasonal] = hw
        p = hw.model.params
        show("HW-%s statsmodels (a=%.2f, b=%.2f, g=%.2f, optimized)" % (
            seasonal, p["smoothing_level"], p["smoothing_trend"], p["smoothing_seasonal"]),
            *sm_stats(hw.fittedvalues, skip=sp))
        fc_line("  HW-%s statsmodels forecast (h=1..3)" % seasonal, hw.forecast(h))
    except Exception as exc:
        print("HW-%s reference failed:" % seasonal, exc)
    show("HW-%s app (a/b/g + initial states optimized)" % seasonal, *app_stats(app_name)[0:2])
    fc_line("  HW-%s app forecast (h=1..3)" % seasonal, app[app_name]["forecast"])

# ARIMA
try:
    arima = SARIMAX(y, order=(2, 1, 0), trend="c").fit(disp=False)
    show("ARIMA(2,1,0)+const statsmodels (fixed order, MLE)", *sm_stats(arima.fittedvalues, skip=3))
    print("  params:", np.round(arima.params, 3).tolist())
    fc_line("  ARIMA statsmodels forecast (h=1..3)", arima.forecast(h))
except Exception as exc:
    print("ARIMA reference failed:", exc)
show("ARIMA app (AICc order search, CSS+OLS)", *app_stats("ARIMA")[0:2])
fc_line("  ARIMA app forecast (h=1..3)", app["ARIMA"]["forecast"])

# SARIMA
try:
    sarima = SARIMAX(y, order=(2, 0, 0), seasonal_order=(0, 1, 0, sp), trend="c").fit(disp=False)
    show("SARIMA(2,0,0)(0,1,0)[12]+const statsmodels (fixed order, MLE)", *sm_stats(sarima.fittedvalues, skip=14))
    print("  params:", np.round(sarima.params, 3).tolist())
    fc_line("  SARIMA statsmodels forecast (h=1..3)", sarima.forecast(h))
except Exception as exc:
    print("SARIMA reference failed:", exc)
show("SARIMA app (AICc order search, CSS+OLS)", *app_stats("SARIMA")[0:2])
fc_line("  SARIMA app forecast (h=1..3)", app["SARIMA"]["forecast"])

# Theta
try:
    theta = ThetaModel(y, period=sp).fit()
    fc_line("Theta statsmodels forecast (period=12, h=1..3)", theta.forecast(h))
except Exception as exc:
    print("Theta reference failed:", exc)
show("Theta app (theta=2 SES + drift, seasonal adjust)", *app_stats("Theta Method")[0:2])
fc_line("  Theta app forecast (h=1..3)", app["Theta Method"]["forecast"])

# ETS
print("\n  Selected ETS form:", app["ETS (AIC-selected)"]["params"]["model"],
      "| alpha/beta/gamma/phi:",
      [round(app["ETS (AIC-selected)"]["params"][k], 4) for k in ("alpha", "beta", "gamma", "phi")])
try:
    from statsmodels.tsa.exponential_smoothing.ets import ETSModel
    comps = app["ETS (AIC-selected)"]["params"]["model"][4:-1].split(",")
    trend_comp = "add" if comps[1].startswith("A") else None
    seasonal_comp = "add" if comps[2] == "A" else None
    damped = "d" in comps[1]
    ets = ETSModel(
        y, error="add", trend=trend_comp, seasonal=seasonal_comp,
        seasonal_periods=sp if seasonal_comp else None, damped_trend=damped,
    ).fit(disp=False)
    show("ETS statsmodels (same form, MLE)", *sm_stats(ets.fittedvalues, skip=sp if seasonal_comp else 1))
    fc_line("  ETS statsmodels forecast (h=1..3)", ets.forecast(h))
except Exception as exc:
    print("ETS reference failed:", exc)
show("ETS app (AIC-selected additive family)", *app_stats("ETS (AIC-selected)")[0:2])
fc_line("  ETS app forecast (h=1..3)", app["ETS (AIC-selected)"]["forecast"])

# ---------------------------------------------------------------------------
# 3b. Two scored arrays that are not strict one-step fits
# ---------------------------------------------------------------------------
print("\n" + "=" * 78)
print("3b. IMPACT OF EXCLUDING NON-ONE-STEP / SELF-FITTED POINTS")
print("=" * 78)

# Seasonal naive used to fill the first 12 fitted values with the actuals.
old_sn_fit = np.full(n, np.nan)
old_sn_fit[:sp] = y[:sp]
for i in range(sp, n):
    old_sn_fit[i] = y[i - sp]
print(f"{'Seasonal Naive: old fit (first 12 = actual)':54}"
      f"{np.sqrt(np.mean((y - old_sn_fit) ** 2)):9.3f}  36")
show("Seasonal Naive: fixed (first 12 warm-up null)", *sm_stats(as_array(app["Seasonal Naive"]["fitted"])))

# Theta: the old implementation used the final SES level for every fitted
# point (look-ahead). The new one is a genuine one-step theta(2) fit.
_, alpha, ses_level, ses_fit = ses_grid(y)
x = np.arange(n)
intercept, slope = ols(x, y)
old_theta_fit = 0.5 * (intercept + slope * x) + 0.5 * ses_level
print(f"{'Theta: old look-ahead blend (for comparison only)':54}"
      f"{np.sqrt(np.mean((y - old_theta_fit) ** 2)):9.3f}  36")
show("Theta: new standard theta(2) one-step fitted", *sm_stats(as_array(app["Theta Method"]["fitted"])))

# ARIMA/SARIMA warm-up counts for comparison.
for name in ("ARIMA", "SARIMA", "Naive Forecast", "Simple Exponential Smoothing", "Holt's Linear Trend"):
    rmse, count, first = app_stats(name)
    print(f"{name:54}{rmse:9.3f}  {count}  first fitted index={first}")

# ---------------------------------------------------------------------------
# 4. Look-ahead checks in fitted values
# ---------------------------------------------------------------------------
print("\n" + "=" * 78)
print("4. LOOK-AHEAD / SELF-PREDICTION CHECKS")
print("=" * 78)
for name, row in app.items():
    fit = as_array(row["fitted"])
    valid = np.isfinite(fit)
    exact = np.sum(np.isclose(fit[valid], y[valid], rtol=0, atol=1e-9))
    first = int(np.argmax(valid)) if valid.any() else -1
    print(f"{name:30} first fitted index={first:2d}  exact copies of actual={exact}")
