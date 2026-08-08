# Wiring the trained LightGBM model into live forecasts (B5)

## Current state

The Almaty PM2.5 LightGBM model is **real and trained** (`backend/ml/air_quality/`,
weights `pm25_delta_h{1,6,12,24}.lgb.txt`, evaluated in
`almaty_air_quality_models/reports/`). It is reachable **only** via
`POST /air-quality/predict` (`app/routers/air_quality.py`), which nothing in the
live UI calls. The Almaty city forecast shown in the app comes from **Open-Meteo
CAMS**, not the model.

To stop over-claiming, `city_detail.forecast_source`
(`app/services/global_air.py`) was corrected to honestly say **Open-Meteo CAMS**.
This doc explains how to make the model actually drive the Almaty forecast so the
"Mitair LightGBM" label can truthfully return.

## Why it is blocked without new data

`PM25Forecaster.predict_raw` (`ml/air_quality/predict.py`) + the feature builder
(`ml/air_quality/feature_engineering.py`) require **≥169 consecutive hourly rows**
per station with this exact schema (see `Measurement` in
`routers/air_quality.py` and `model_manifest.json` `features`):

```
datetime, location_id, pm25, pm1, pm10, relativehumidity, temperature,
um003, lat, lon, provider_name
```

Open-Meteo's history endpoint (`global_air.history`) provides
`pm25, pm10, no2, ozone, aqi` — but **not** `pm1`, `um003`, `provider_code`, or
per-station `location_id`. So the model cannot be fed from Open-Meteo. A real
**station feed** matching the training schema is required. The model was trained
on such a feed (validation/test windows in `model_manifest.json` point at
2025-07…2025-10 station data).

## Required data source

Connect an **hourly station feed for Almaty** that carries `pm1` and `um003`
(particle counts). Options:

- **OpenAQ v3** — the repo README already notes it needs an `X-API-Key`; add the
  key and ingest the Almaty stations, preserving `location_id` and provider.
- A direct sensor/provider API for the Almaty network used in training.

Persist rolling history so ≥169 h is always available (a small `pm25_history`
table keyed by `location_id, datetime`, or reuse the Supabase Postgres).

## Implementation steps

1. **Ingestion job** (new, e.g. `app/services/station_feed.py` + a scheduled
   task): every hour, pull the Almaty stations into the history store with the
   full `Measurement` schema. Backfill ≥169 h on first run.
2. **Internal forecast helper** (extend `app/services/global_air.py` or a new
   `app/services/almaty_forecast.py`):
   ```python
   from app.routers.air_quality import _forecaster   # or move _forecaster to a service
   def almaty_model_forecast() -> dict:
       frame = load_recent_measurements(hours=169)     # DataFrame, model schema
       preds = _forecaster().predict_raw(frame, latest_only=True)
       # preds has per-horizon pm25; reduce to {h1,h6,h12,h24}
       return {"h1": ..., "h6": ..., "h12": ..., "h24": ...}
   ```
   `_forecaster()` already lru-caches the boosters from
   `ml/air_quality/weights`. Consider moving `_forecaster` out of the router into
   a service to avoid a router→service import cycle.
3. **Use it in `city_detail`** (`global_air.py`, the block that builds `forecast`
   and `forecast_source`): when `slug == "almaty"` and the model output is
   available, set `forecast = almaty_model_forecast()` and restore
   `forecast_source = "Mitair LightGBM (Almaty only)"`. Keep the Open-Meteo
   fallback (and its honest label) when the feed/model is unavailable, so the app
   never fabricates.
4. **Optionally** expose `GET /air-quality/almaty-forecast` for debugging and to
   let the client show the model output explicitly.

## Guardrails (keep it honest)

- Only label output "LightGBM" when the numbers **came from** `predict_raw`. If
  the feed is stale (<169 h) or the model errors, fall back to Open-Meteo **and**
  the Open-Meteo label. Never relabel Open-Meteo data as the model.
- The model is Almaty-only (documented in `README.md`); never apply it to other
  cities.

## Verify

- Add a test feeding a synthetic 169-row frame into `almaty_model_forecast()` and
  asserting 4 finite horizons (mirror `tests/test_air_quality.py::test_native_lightgbm_weights_load_from_repository_path`).
- Compare live model output against `/model-evaluation` MAE bands as a sanity check.
- End-to-end: open Almaty city detail → `forecast_source` reads
  "Mitair LightGBM (Almaty only)" **only** when the feed is fresh.
