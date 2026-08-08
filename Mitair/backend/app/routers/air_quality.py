from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

import pandas as pd
import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import get_settings
from app.schemas import ExposureRequest, ExposureScoreOut, ExposureSourceOut
from app.services.exposure import (
    HeuristicExposureModel,
    combine_reductions,
    recommend_reductions,
)
from app.services.global_air import CITIES, global_air_service


router = APIRouter(prefix="/air-quality", tags=["air-quality"])
settings = get_settings()
logger = logging.getLogger("mitair.copilot")


def _build_exposure_model() -> HeuristicExposureModel:
    # exposure_model_provider is reserved for a future ML-backed adapter;
    # only the heuristic implementation exists today.
    return HeuristicExposureModel()


exposure_model = _build_exposure_model()


STATIONS = [
    {"id": 101, "name": "Almaly", "district": "City centre", "latitude": 43.2567, "longitude": 76.9286, "aqi": 58, "pm25": 15.4, "trend": -4},
    {"id": 102, "name": "Medeu", "district": "Foothills", "latitude": 43.2237, "longitude": 76.9578, "aqi": 36, "pm25": 8.7, "trend": -2},
    {"id": 103, "name": "Auezov", "district": "West", "latitude": 43.2381, "longitude": 76.8317, "aqi": 72, "pm25": 21.3, "trend": 6},
    {"id": 104, "name": "Bostandyk", "district": "South", "latitude": 43.2014, "longitude": 76.8922, "aqi": 44, "pm25": 11.2, "trend": -1},
    {"id": 105, "name": "Zhetysu", "district": "North", "latitude": 43.3095, "longitude": 76.9364, "aqi": 89, "pm25": 29.8, "trend": 9},
    {"id": 106, "name": "Nauryzbay", "district": "Upper west", "latitude": 43.2118, "longitude": 76.7552, "aqi": 51, "pm25": 13.1, "trend": 2},
    {"id": 107, "name": "Turksib", "district": "Airport", "latitude": 43.3438, "longitude": 77.0115, "aqi": 104, "pm25": 37.1, "trend": 12},
]

WORLD_RANKING = [
    ("Delhi", "India", 168), ("Lahore", "Pakistan", 154), ("Dhaka", "Bangladesh", 146),
    ("Tashkent", "Uzbekistan", 121), ("Bishkek", "Kyrgyzstan", 113), ("Almaty", "Kazakhstan", 89),
    ("Astana", "Kazakhstan", 67), ("Helsinki", "Finland", 18),
]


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
            raise ValueError("datetime must include a UTC offset")
        return value.astimezone(timezone.utc)

    @field_validator("pm25")
    @classmethod
    def validate_pm25(cls, value: float | None) -> float | None:
        if value is not None and not 0 <= value <= 2000:
            raise ValueError("pm25 must be between 0 and 2000")
        return value


class PredictionRequest(BaseModel):
    measurements: list[Measurement] = Field(min_length=1, max_length=100_000)
    latest_only: bool = True


class AssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    locale: Literal["en", "ru", "kk"] = "en"
    current_aqi: int | None = Field(default=None, ge=0, le=500)


@lru_cache(maxsize=1)
def _forecaster():
    from ml.air_quality import PM25Forecaster

    weights_dir = Path(__file__).resolve().parents[2] / "ml" / "air_quality" / "weights"
    return PM25Forecaster(weights_dir)


_BACKEND_DIR = Path(__file__).resolve().parents[2]
_REPO_ROOT = Path(__file__).resolve().parents[4]
_MODEL_MANIFEST_PATH = _BACKEND_DIR / "ml" / "air_quality" / "weights" / "model_manifest.json"
_EVAL_METRICS_CANDIDATES = (
    _REPO_ROOT / "almaty_air_quality_models" / "reports" / "evaluation_metrics.json",
    _BACKEND_DIR / "ml" / "air_quality" / "reports" / "evaluation_metrics.json",
)


@lru_cache(maxsize=1)
def _load_model_evaluation() -> dict[str, Any]:
    """Reshape the trained Almaty evaluation reports into a UI-friendly payload.

    MAE/RMSE come from the winning model's held-out test split; the baseline is
    the persistence ("last known value") comparison already recorded alongside it
    in evaluation_metrics.json — no numbers are fabricated here.
    """
    eval_path = next((path for path in _EVAL_METRICS_CANDIDATES if path.exists()), None)
    if eval_path is None:
        raise HTTPException(status_code=503, detail="Model evaluation report is not available in this deployment")

    metrics = json.loads(eval_path.read_text(encoding="utf-8"))
    horizons: list[dict[str, Any]] = []
    for key in sorted(metrics, key=lambda item: int(item)):
        entry = metrics[key]
        winner_test = entry["winner"]["test"]
        baseline = entry["baseline_persistence"]
        mae = float(winner_test["mae"])
        baseline_mae = float(baseline["mae"])
        improvement_pct = (baseline_mae - mae) / baseline_mae * 100 if baseline_mae else 0.0
        horizons.append(
            {
                "horizon_hours": int(key),
                "mae": round(mae, 3),
                "rmse": round(float(winner_test["rmse"]), 3),
                "baseline_mae": round(baseline_mae, 3),
                "baseline_rmse": round(float(baseline["rmse"]), 3),
                "improvement_pct": round(improvement_pct, 2),
            }
        )

    manifest: dict[str, Any] = {}
    if _MODEL_MANIFEST_PATH.exists():
        manifest = json.loads(_MODEL_MANIFEST_PATH.read_text(encoding="utf-8"))

    return {
        "horizons": horizons,
        "model_manifest": manifest,
        "baseline": "persistence (last known value)",
        "source": "almaty_air_quality_models/reports/evaluation_metrics.json",
    }


def _aqi_label(aqi: int) -> str:
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Moderate"
    if aqi <= 150:
        return "Unhealthy for sensitive groups"
    if aqi <= 200:
        return "Unhealthy"
    return "Very unhealthy"


@router.get("/overview")
async def overview() -> dict[str, Any]:
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    current = STATIONS[0]
    forecast_values = [58, 55, 51, 48, 45, 43, 47, 52, 59, 64, 61, 54]
    hourly = [
        {
            "time": (now + timedelta(hours=index * 2)).isoformat(),
            "aqi": value,
            "pm25": round(value * 0.265, 1),
            "temperature": 24 + (index % 5),
            "wind_kph": 8 + (index % 4) * 2,
        }
        for index, value in enumerate(forecast_values)
    ]
    model_forecast = {"h1": 15.9, "h6": 17.8, "h12": 19.2, "h24": 14.6}
    return {
        "updated_at": now.isoformat(),
        "location": {"name": "Almaty", "country": "Kazakhstan", "latitude": 43.2389, "longitude": 76.8897},
        "current": {
            **current,
            "label": _aqi_label(current["aqi"]),
            "temperature": 26,
            "humidity": 42,
            "wind_kph": 11,
            "primary_pollutant": "PM2.5",
        },
        "model_forecast": model_forecast,
        "hourly": hourly,
        "stations": STATIONS,
        "ranking": [
            {"rank": index + 1, "city": city, "country": country, "aqi": aqi, "label": _aqi_label(aqi)}
            for index, (city, country, aqi) in enumerate(WORLD_RANKING)
        ],
    }


@router.get("/world")
async def world() -> dict[str, Any]:
    return await global_air_service.world()


@router.get("/cities/{slug}")
async def city_detail(slug: str) -> dict[str, Any]:
    try:
        detail = await global_air_service.city_detail(slug)
    except Exception as error:
        raise HTTPException(status_code=502, detail="Global air-quality provider is unavailable") from error
    if detail is None:
        raise HTTPException(status_code=404, detail="City not found")
    return detail


@router.get("/cities")
async def cities(query: str = "") -> dict[str, Any]:
    normalized = query.strip().lower()
    matches = [
        {"slug": city.slug, "name": city.name, "country": city.country, "latitude": city.latitude, "longitude": city.longitude}
        for city in CITIES
        if not normalized or normalized in city.name.lower() or normalized in city.country.lower()
    ]
    return {"count": len(matches), "cities": matches[:20]}


@router.get("/point")
async def point(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
) -> dict[str, Any]:
    try:
        return await global_air_service.point_detail(latitude, longitude)
    except Exception as error:
        raise HTTPException(status_code=502, detail="Air-quality estimate is temporarily unavailable") from error


@router.get("/history")
async def history(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    days: int = Query(default=7, ge=1, le=7),
) -> dict[str, Any]:
    try:
        return await global_air_service.history(latitude, longitude, days)
    except Exception as error:
        raise HTTPException(status_code=502, detail="Historical air-quality data is temporarily unavailable") from error


@router.get("/geocode")
async def geocode(
    query: str = Query(min_length=2, max_length=160),
    limit: int = Query(default=6, ge=1, le=8),
) -> dict[str, Any]:
    try:
        return await global_air_service.geocode(query, limit)
    except Exception as error:
        raise HTTPException(status_code=502, detail="Place search is temporarily unavailable") from error


@router.get("/routes")
async def routes(
    start_latitude: float = Query(ge=-90, le=90),
    start_longitude: float = Query(ge=-180, le=180),
    end_latitude: float = Query(ge=-90, le=90),
    end_longitude: float = Query(ge=-180, le=180),
    mode: Literal["walking", "running", "cycling", "school"] = "walking",
) -> dict[str, Any]:
    try:
        return await global_air_service.routes(
            start_latitude,
            start_longitude,
            end_latitude,
            end_longitude,
            mode,
        )
    except Exception as error:
        raise HTTPException(status_code=502, detail="Route planning is temporarily unavailable") from error


async def _score_exposure(request: ExposureRequest) -> tuple[Any, list[dict[str, Any]]]:
    """Resolve PM2.5 per activity and return (ExposureScore, point payloads)."""
    try:
        points = await asyncio.gather(
            *[
                global_air_service.point_detail(activity.latitude, activity.longitude)
                for activity in request.activities
            ]
        )
    except Exception as error:
        raise HTTPException(status_code=502, detail="Exposure estimate is temporarily unavailable") from error

    forecast_pm25 = {str(index): point["current"]["pm25"] for index, point in enumerate(points)}
    score = exposure_model.score(
        profile={"health_tags": request.health_tags},
        activities=[activity.model_dump() for activity in request.activities],
        forecast_pm25=forecast_pm25,
    )
    return score, list(points)


@router.get("/model-evaluation")
async def model_evaluation() -> dict[str, Any]:
    return _load_model_evaluation()


@router.post("/exposure")
async def exposure(request: ExposureRequest) -> dict[str, Any]:
    score, _points = await _score_exposure(request)
    result = ExposureScoreOut(
        score_0_100=score.score_0_100,
        level=score.level,
        sources=[
            ExposureSourceOut(label=source.label, share_pct=source.share_pct, pm25_dose=source.pm25_dose)
            for source in score.sources
        ],
    )
    return result.model_dump()


@router.post("/exposure/reduce")
async def exposure_reduce(request: ExposureRequest) -> dict[str, Any]:
    score, points = await _score_exposure(request)

    forecast_pm25_by_hour = {
        str(index): [hour.get("pm25", 0.0) for hour in point.get("hourly", [])]
        for index, point in enumerate(points)
    }

    route_options: list[dict[str, Any]] = []
    if len(request.activities) >= 2:
        origin = request.activities[0]
        destination = request.activities[-1]
        try:
            routes_payload = await global_air_service.routes(
                origin.latitude,
                origin.longitude,
                destination.latitude,
                destination.longitude,
                "walking",
            )
            route_options = routes_payload.get("routes", [])
        except Exception:
            route_options = []

    suggestions = recommend_reductions(
        score,
        [activity.model_dump() for activity in request.activities],
        forecast_pm25_by_hour,
        route_options,
    )
    total = combine_reductions([item["estimated_reduction_pct"] for item in suggestions])
    return {"suggestions": suggestions, "total_estimated_reduction_pct": total}


@router.post("/predict")
async def predict(request: PredictionRequest) -> dict[str, Any]:
    raw = pd.DataFrame([measurement.model_dump() for measurement in request.measurements])
    if raw.empty:
        raise HTTPException(status_code=422, detail="No measurements supplied")

    latest = pd.to_datetime(raw["datetime"], utc=True).max()
    earliest = pd.to_datetime(raw["datetime"], utc=True).min()
    if latest - earliest < pd.Timedelta(hours=168):
        raise HTTPException(status_code=422, detail="At least 169 hourly timestamps of history are required")

    try:
        predictions = _forecaster().predict_raw(raw, latest_only=request.latest_only)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail="Air-quality prediction failed") from error

    predictions["datetime"] = predictions["datetime"].astype(str)
    return {
        "count": len(predictions),
        "model_version": "almaty-residual-lightgbm-2026-01",
        "horizons": [1, 6, 12, 24],
        "predictions": predictions.to_dict(orient="records"),
    }


@router.post("/assistant")
async def assistant(request: AssistantRequest) -> dict[str, str]:
    aqi = request.current_aqi if request.current_aqi is not None else 58
    lowered = request.message.lower()
    if aqi <= 50:
        level = "good"
    elif aqi <= 100:
        level = "moderate"
    elif aqi <= 150:
        level = "sensitive"
    else:
        level = "unhealthy"

    if any(word in lowered for word in ("run", "walk", "exercise", "sport", "спорт", "бег", "жүгір")):
        topic = "exercise"
    elif any(word in lowered for word in ("mask", "маск", "респиратор")):
        topic = "mask"
    elif any(word in lowered for word in ("child", "school", "kid", "реб", "школ", "бала", "мектеп")):
        topic = "child"
    elif any(word in lowered for word in ("window", "ventilat", "окн", "проветр", "терез", "желдет")):
        topic = "window"
    else:
        topic = "general"

    guidance = {
        "en": {
            "good": "Air quality is good right now.",
            "moderate": "Air quality is moderate right now.",
            "sensitive": "Air is unhealthy for sensitive groups right now.",
            "unhealthy": "Air quality is unhealthy right now.",
            "exercise": "Choose a route away from major roads. Reduce or postpone intense outdoor exercise when AQI is above 100.",
            "mask": "A well-fitted N95/FFP2 is most useful near smoke or traffic, especially when AQI is above 100.",
            "child": "Prefer lower-traffic areas and move activity indoors if coughing or eye irritation appears.",
            "window": "Ventilate briefly away from traffic; keep windows closed while AQI is above 150.",
            "general": "Normal plans are reasonable below AQI 100; sensitive people should reduce prolonged exertion if symptoms appear.",
        },
        "ru": {
            "good": "Сейчас качество воздуха хорошее.",
            "moderate": "Сейчас качество воздуха умеренное.",
            "sensitive": "Сейчас воздух вреден для чувствительных групп.",
            "unhealthy": "Сейчас качество воздуха вредное.",
            "exercise": "Выбирайте маршрут вдали от крупных дорог. При AQI выше 100 сократите или отложите интенсивную нагрузку на улице.",
            "mask": "Плотно прилегающий N95/FFP2 особенно полезен рядом с дымом или дорогами при AQI выше 100.",
            "child": "Выбирайте места вдали от дорог; при кашле или раздражении глаз перенесите активность в помещение.",
            "window": "Проветривайте недолго и не со стороны дороги; при AQI выше 150 держите окна закрытыми.",
            "general": "При AQI ниже 100 обычные планы допустимы; чувствительным людям стоит уменьшить длительную нагрузку при симптомах.",
        },
        "kk": {
            "good": "Қазір ауа сапасы жақсы.",
            "moderate": "Қазір ауа сапасы орташа.",
            "sensitive": "Қазір ауа сезімтал топтарға зиянды.",
            "unhealthy": "Қазір ауа сапасы зиянды.",
            "exercise": "Үлкен жолдардан алыс бағытты таңдаңыз. AQI 100-ден асса, қарқынды жаттығуды азайтыңыз немесе кейінге қалдырыңыз.",
            "mask": "Бетке тығыз N95/FFP2 түтін немесе көлік маңында, әсіресе AQI 100-ден асқанда пайдалы.",
            "child": "Көлік аз жерді таңдаңыз; жөтел немесе көз ашуы байқалса, ішке кіріңіз.",
            "window": "Қысқа уақыт және жолға қарамайтын жақтан желдетіңіз; AQI 150-ден асса терезені жабыңыз.",
            "general": "AQI 100-ден төмен болса қалыпты жоспарларға болады; белгі байқалса ұзақ жүктемені азайтыңыз.",
        },
    }
    locale_guidance = guidance[request.locale]
    advice = f"{locale_guidance[level]} {locale_guidance[topic]}"
    if settings.gemini_api_key:
        language_name = {"en": "English", "ru": "Russian", "kk": "Kazakh"}[request.locale]
        prompt = (
            "You are Mitair Copilot, an environmental safety assistant. "
            f"Answer in {language_name}. Use the current US AQI value ({aqi}) as the primary context. "
            "Give concise, practical advice in 2-4 sentences. Never diagnose, prescribe medication, "
            "or claim certainty. Clearly say when a clinician or official alert should take priority. "
            "Do not invent live measurements, sources, times, or places that were not supplied. "
            "Return only the final advice: do not translate or restate the question and do not expose analysis. "
            f"A conservative rules fallback would say: {advice}\n\nUser question: {request.message}"
        )
        endpoint = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{settings.gemini_model}:generateContent"
        )
        try:
            async with httpx.AsyncClient(timeout=settings.gemini_timeout_seconds) as client:
                response = await client.post(
                    endpoint,
                    headers={
                        "x-goog-api-key": settings.gemini_api_key,
                        "Content-Type": "application/json",
                    },
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "thinkingConfig": {"thinkingLevel": "minimal"},
                            "maxOutputTokens": 768,
                        },
                    },
                )
            response.raise_for_status()
            payload = response.json()
            parts = payload.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            gemini_answer = "\n".join(
                part.get("text", "").strip()
                for part in parts
                if isinstance(part, dict) and part.get("text", "").strip()
            ).strip()
            if gemini_answer:
                return {
                    "answer": gemini_answer,
                    "context": f"Current AQI {aqi}",
                    "source": f"Gemini {settings.gemini_model} with Mitair safety context",
                }
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as error:
            logger.warning("gemini_copilot_fallback", extra={"error_type": type(error).__name__})

    return {"answer": advice, "context": f"Current AQI {aqi}", "source": "Mitair explainable guidance rules"}
