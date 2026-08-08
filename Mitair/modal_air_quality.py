from pathlib import Path

import modal


app = modal.App("airguardian-almaty-air-quality")
package_dir = Path("backend/ml")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "fastapi==0.116.1",
        "lightgbm==4.6.0",
        "numpy==2.3.5",
        "pandas==2.2.3",
        "pydantic==2.11.9",
    )
    .add_local_dir(package_dir, "/root/ml", copy=True)
)


@app.function(image=image, cpu=2, memory=2048, timeout=120, scaledown_window=300)
@modal.asgi_app()
def forecast_api():
    import sys
    from datetime import datetime, timezone

    import pandas as pd
    from fastapi import FastAPI, HTTPException
    from pydantic import BaseModel, ConfigDict, Field, field_validator

    sys.path.insert(0, "/root")
    from ml.air_quality import PM25Forecaster

    forecaster = PM25Forecaster("/root/ml/air_quality/weights")
    api = FastAPI(title="Mitair Almaty PM2.5 Forecast API", version="1.0.0")

    class Measurement(BaseModel):
        model_config = ConfigDict(extra="ignore")

        datetime: datetime
        location_id: int
        pm25: float | None = None
        pm1: float | None = None
        pm10: float | None = None
        relativehumidity: float | None = None
        temperature: float | None = None
        um003: float | None = None
        lat: float | None = None
        lon: float | None = None
        provider_name: str = "unknown"

        @field_validator("datetime")
        @classmethod
        def require_timezone(cls, value: datetime) -> datetime:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("datetime must include a timezone")
            return value.astimezone(timezone.utc)

    class Request(BaseModel):
        measurements: list[Measurement] = Field(min_length=1, max_length=100_000)

    @api.get("/health")
    async def health():
        return {"status": "ok", "model": "almaty-residual-lightgbm-2026-01", "horizons": [1, 6, 12, 24]}

    @api.post("/predict")
    async def predict(request: Request):
        raw = pd.DataFrame([item.model_dump() for item in request.measurements])
        times = pd.to_datetime(raw["datetime"], utc=True)
        if times.max() - times.min() < pd.Timedelta(hours=168):
            raise HTTPException(status_code=422, detail="At least 169 hourly timestamps are required")
        try:
            predictions = forecaster.predict_raw(raw, latest_only=True)
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        predictions["datetime"] = predictions["datetime"].astype(str)
        return {
            "count": len(predictions),
            "model_version": "almaty-residual-lightgbm-2026-01",
            "predictions": predictions.to_dict(orient="records"),
        }

    return api
