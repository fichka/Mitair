from __future__ import annotations

import hashlib
import io
import json
import math
import random
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import httpx
from PIL import Image, ImageDraw, ImageFont

from app.config import Settings


@dataclass
class AnalysisResult:
    detections: list[dict[str, float | str]]
    particle_count: int
    image_width: int
    image_height: int
    analysis_mode: str


class VisionAnalyzer(Protocol):
    def analyze(
        self,
        *,
        image_bytes: bytes | None,
        latitude: float,
        longitude: float,
        water_source_type: str,
        note: str,
    ) -> AnalysisResult: ...


class MockVisionAnalyzer:
    def analyze(
        self,
        *,
        image_bytes: bytes | None,
        latitude: float,
        longitude: float,
        water_source_type: str,
        note: str,
    ) -> AnalysisResult:
        payload = image_bytes or f"{latitude}:{longitude}:{water_source_type}:{note}".encode()
        digest = hashlib.sha256(payload).hexdigest()
        rng = random.Random(int(digest[:12], 16))

        width, height = 900, 1200
        if image_bytes:
            with Image.open(io.BytesIO(image_bytes)) as image:
                width, height = image.size

        particle_count = 0 if not image_bytes else rng.randint(8, 24)
        detections: list[dict[str, float | str]] = []
        for _ in range(particle_count):
            box_w = rng.uniform(0.04, 0.12)
            box_h = rng.uniform(0.03, 0.11)
            x = rng.uniform(0.03, 0.92 - box_w)
            y = rng.uniform(0.04, 0.92 - box_h)
            detections.append(
                {
                    "label": "microplastic particle",
                    "confidence": round(rng.uniform(0.46, 0.92), 2),
                    "x": round(x, 4),
                    "y": round(y, 4),
                    "width": round(box_w, 4),
                    "height": round(box_h, 4),
                }
            )

        return AnalysisResult(
            detections=detections,
            particle_count=particle_count,
            image_width=width,
            image_height=height,
            analysis_mode="mock",
        )


class YoloVisionAdapter:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.fallback = MockVisionAnalyzer()

    def analyze(
        self,
        *,
        image_bytes: bytes | None,
        latitude: float,
        longitude: float,
        water_source_type: str,
        note: str,
    ) -> AnalysisResult:
        if not image_bytes or not self.settings.yolo_inference_url:
            return self.fallback.analyze(
                image_bytes=image_bytes,
                latitude=latitude,
                longitude=longitude,
                water_source_type=water_source_type,
                note=note,
            )

        headers: dict[str, str] = {}
        if self.settings.yolo_api_key:
            headers["Authorization"] = f"{self.settings.yolo_auth_scheme} {self.settings.yolo_api_key}".strip()

        payload: dict[str, Any] | None = None
        max_attempts = max(1, self.settings.yolo_max_retries + 1)
        for attempt in range(max_attempts):
            try:
                with httpx.Client(timeout=self.settings.yolo_timeout_seconds) as client:
                    response = client.post(
                        self.settings.yolo_inference_url,
                        headers=headers or None,
                        files={"image": ("sample.jpg", image_bytes, "image/jpeg")},
                        data={
                            "latitude": str(latitude),
                            "longitude": str(longitude),
                            "water_source_type": water_source_type,
                            "note": note,
                        },
                    )
                if response.status_code >= 500 and attempt < max_attempts - 1:
                    time.sleep(self.settings.yolo_retry_backoff_seconds * (attempt + 1))
                    continue
                response.raise_for_status()
                payload = response.json()
                break
            except (httpx.RequestError, httpx.TimeoutException):
                if attempt < max_attempts - 1:
                    time.sleep(self.settings.yolo_retry_backoff_seconds * (attempt + 1))
                    continue
                payload = None
                break
            except (httpx.HTTPStatusError, ValueError, TypeError):
                payload = None
                break

        if payload is None:
            return self.fallback.analyze(
                image_bytes=image_bytes,
                latitude=latitude,
                longitude=longitude,
                water_source_type=water_source_type,
                note=note,
            )

        detections_raw = payload.get("detections", [])
        detections: list[dict[str, float | str]] = []
        for item in detections_raw:
            try:
                detections.append(
                    {
                        "label": str(item.get("label", "microplastic particle")),
                        "confidence": round(float(item.get("confidence", 0.5)), 2),
                        "x": round(float(item.get("x", 0.1)), 4),
                        "y": round(float(item.get("y", 0.1)), 4),
                        "width": round(float(item.get("width", 0.1)), 4),
                        "height": round(float(item.get("height", 0.1)), 4),
                    }
                )
            except (TypeError, ValueError):
                continue

        image_width = int(payload.get("image_width", 900))
        image_height = int(payload.get("image_height", 1200))
        particle_count = int(payload.get("particle_count", len(detections)))

        return AnalysisResult(
            detections=detections,
            particle_count=max(0, particle_count),
            image_width=image_width,
            image_height=image_height,
            analysis_mode="yolo",
        )


class RiskScoringEngine:
    SOURCE_WEIGHTS = {
        "Landfill runoff": 24,
        "Industrial discharge": 26,
        "Wastewater infrastructure": 22,
        "Agricultural runoff": 19,
        "Urban stormwater": 15,
    }
    WATER_TYPE_WEIGHTS = {
        "groundwater": 9,
        "river": 7,
        "lake": 6,
        "tap": 2,
        "reservoir": 8,
        "other": 5,
    }

    def score(
        self,
        *,
        detections: list[dict[str, Any]],
        weather_context: dict[str, Any],
        nearby_objects: list[dict[str, Any]],
        local_history: list[dict[str, Any]],
        water_source_type: str,
        has_image: bool,
    ) -> dict[str, Any]:
        particle_count = len(detections)
        avg_confidence = (
            sum(float(item["confidence"]) for item in detections) / particle_count if particle_count else 0.0
        )
        visual_signal = min(42.0, particle_count * 1.7 + avg_confidence * 19.0) if has_image else 0.0
        context_signal = sum(
            self.SOURCE_WEIGHTS.get(item["type"], 10) * float(item["relevance"]) / 10 for item in nearby_objects
        )
        weather_signal = (
            float(weather_context.get("precipitation_mm", 0)) * 0.85
            + float(weather_context.get("wind_speed_mps", 0)) * 0.9
            + self.WATER_TYPE_WEIGHTS.get(water_source_type, 5)
        )
        nearby_avg = (
            sum(int(item["risk_score"]) for item in local_history) / len(local_history) if local_history else 18
        )
        history_signal = min(18.0, nearby_avg / 5 + len(local_history) * 1.5)
        score = round(min(100.0, visual_signal + context_signal + weather_signal + history_signal))

        if score >= 70:
            danger_level = "high"
        elif score >= 35:
            danger_level = "medium"
        else:
            danger_level = "low"

        context_completeness = 0.72 if nearby_objects else 0.45
        confidence = min(
            0.98,
            0.35
            + (0.28 if has_image else 0.0)
            + min(0.18, particle_count * 0.01)
            + context_completeness * 0.2,
        )

        breakdown = [
            {
                "label": "Visual signal",
                "value": round(visual_signal, 1),
                "reason": "Bounding boxes and particle density from the uploaded filter image." if has_image else "No image provided, so visual signal is omitted.",
            },
            {
                "label": "Nearby objects",
                "value": round(context_signal, 1),
                "reason": "Landfills, industry, wastewater and runoff zones increase screening risk.",
            },
            {
                "label": "Weather and source",
                "value": round(weather_signal, 1),
                "reason": "Recent precipitation, wind and water source type affect transport risk.",
            },
            {
                "label": "Local history",
                "value": round(history_signal, 1),
                "reason": "Nearby historical scans raise or lower confidence in the hotspot pattern.",
            },
        ]

        return {
            "risk_score": int(score),
            "danger_level": danger_level,
            "confidence": round(confidence, 2),
            "score_breakdown": breakdown,
        }


class SourceInferenceEngine:
    def infer(
        self,
        *,
        nearby_objects: list[dict[str, Any]],
        territory_type: str,
        risk_score: int,
        weather_context: dict[str, Any] | None = None,
    ) -> dict[str, str]:
        weather_context = weather_context or {}
        rainfall_mm = float(weather_context.get("precipitation_mm", 0) or 0)

        landfill_candidates = [
            item
            for item in nearby_objects
            if str(item.get("type", "")).lower() == "landfill runoff"
        ]
        nearest_landfill = min(
            (int(item.get("distance_m", 999999)) for item in landfill_candidates),
            default=None,
        )
        if nearest_landfill is not None and nearest_landfill <= 2000 and rainfall_mm >= 20:
            source_type = "Landfill runoff"
            summary = (
                f"Rule trigger: likely landfill filtrate impact. Nearest landfill-linked object is ~{nearest_landfill} meters away "
                f"and recent rainfall is {rainfall_mm:.1f} mm, increasing transport through runoff."
            )
        else:
            agricultural_candidates = [
                item
                for item in nearby_objects
                if str(item.get("type", "")).lower() == "agricultural runoff"
            ]
            nearest_agri = min(
                (int(item.get("distance_m", 999999)) for item in agricultural_candidates),
                default=None,
            )
            if territory_type == "agricultural" and nearest_agri is not None and nearest_agri <= 1000:
                source_type = "Agricultural runoff"
                summary = (
                    f"Rule trigger: likely agricultural runoff. Territory is agricultural and nearest farm-linked object "
                    f"is ~{nearest_agri} meters from the sample."
                )
            elif nearby_objects:
                ranked = sorted(
                    nearby_objects,
                    key=lambda item: float(item["relevance"]) * (1 / max(1, int(item["distance_m"]))),
                    reverse=True,
                )
                top = ranked[0]
                source_type = top["type"]
                distance_m = int(top["distance_m"])
                summary = (
                    f"Most probable driver is {source_type.lower()} because it is the strongest nearby risk object "
                    f"within roughly {distance_m} meters of the sample location."
                )
            else:
                source_type = "Diffuse local runoff"
                summary = (
                    f"No strong mapped object was found, so the system attributes the signal to diffuse runoff in a {territory_type} zone."
                )

        if risk_score >= 70:
            summary += " The score is high enough to prioritize a follow-up laboratory check."
        elif risk_score >= 35:
            summary += " The score suggests the point should stay on the monitoring watchlist."
        else:
            summary += " The score is low, so this point is more useful as a baseline comparison sample."

        return {
            "source_type": source_type,
            "source_summary": summary,
        }


class ExplanationEngine:
    def explain(
        self,
        *,
        danger_level: str,
        risk_score: int,
        source_type: str,
        weather_context: dict[str, Any],
        particle_count: int,
        has_image: bool,
        language: str = "en",
    ) -> dict[str, Any]:
        if language == "ru":
            level_copy = {
                "high": "Приоритетный хотспот",
                "medium": "Точка наблюдения среднего риска",
                "low": "Базовая точка низкого риска",
            }[danger_level]
            visual_phrase = (
                f"YOLO выделил {particle_count} возможных частиц на изображении фильтра."
                if has_image
                else "Фото не приложено, поэтому оценка основана на координатах и экологическом контексте."
            )
            summary = (
                f"{level_copy}. Mitair присвоил риск {risk_score}/100. {visual_phrase} "
                f"Контекст рядом с точкой указывает на вероятный источник: {source_type.lower()}. "
                f"Осадки: {weather_context.get('precipitation_mm', 0)} мм, скорость ветра: {weather_context.get('wind_speed_mps', 0)} м/с."
            )
            return {
                "explanation": summary,
                "recommendations": [
                    "Повторите пробу в этой точке в течение 7 дней.",
                    "Возьмите контрольную пробу выше по течению или вне зоны воздействия.",
                    "Для высоких рисков подтвердите результат лабораторно перед публичными выводами.",
                ],
            }
        if language == "kk":
            level_copy = {
                "high": "Жоғары басымдықтағы хотспот",
                "medium": "Орташа қауіптегі бақылау нүктесі",
                "low": "Төмен қауіптегі базалық нүкте",
            }[danger_level]
            visual_phrase = (
                f"YOLO сүзгі суретінен {particle_count} ықтимал бөлшек тапты."
                if has_image
                else "Фото тіркелмеген, сондықтан баға координаттар мен экологиялық контекске сүйенеді."
            )
            summary = (
                f"{level_copy}. Mitair қауіп деңгейін {risk_score}/100 деп бағалады. {visual_phrase} "
                f"Жақын контекст ықтимал көз ретінде {source_type.lower()} көрсетеді. "
                f"Жауын-шашын: {weather_context.get('precipitation_mm', 0)} мм, жел: {weather_context.get('wind_speed_mps', 0)} м/с."
            )
            return {
                "explanation": summary,
                "recommendations": [
                    "Осы нүктеде 7 күн ішінде қайта сынама алыңыз.",
                    "Әсер аймағынан тыс немесе жоғары жақтан бақылау сынамасын алыңыз.",
                    "Жоғары қауіп нүктелерін жария қорытындыға дейін зертханада растаңыз.",
                ],
            }
        level_copy = {
            "high": "High priority hotspot",
            "medium": "Moderate watchlist point",
            "low": "Low-risk baseline point",
        }[danger_level]
        visual_phrase = (
            f"The mock CV adapter highlighted {particle_count} candidate particles on the filter image."
            if has_image
            else "No photo was attached, so this result depends entirely on coordinates and environmental context."
        )
        summary = (
            f"{level_copy}. Mitair assigned a risk score of {risk_score}/100. {visual_phrase} "
            f"Nearby context suggests {source_type.lower()} as the most likely source. "
            f"Recent precipitation is {weather_context.get('precipitation_mm', 0)} mm and wind speed is {weather_context.get('wind_speed_mps', 0)} m/s, "
            "which increases the chance of transport through surface runoff and disturbed sediment."
        )

        next_steps = [
            "Repeat the sample at the same point within 7 days to confirm trend stability.",
            "Take one control sample upstream or outside the suspected impact zone.",
            "Escalate high-risk points to laboratory verification before public claims are made.",
        ]
        return {
            "explanation": summary,
            "recommendations": next_steps,
        }


class LlmExplanationAdapter:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.fallback = ExplanationEngine()

    def explain(
        self,
        *,
        danger_level: str,
        risk_score: int,
        source_type: str,
        weather_context: dict[str, Any],
        particle_count: int,
        has_image: bool,
        language: str = "en",
    ) -> dict[str, Any]:
        if not self.settings.llm_api_url or not self.settings.llm_api_key:
            return self.fallback.explain(
                danger_level=danger_level,
                risk_score=risk_score,
                source_type=source_type,
                weather_context=weather_context,
                particle_count=particle_count,
                has_image=has_image,
                language=language,
            )

        language_name = {"ru": "Russian", "kk": "Kazakh"}.get(language, "English")
        prompt = (
            "You are an environmental risk assistant. Provide concise, cautious explanations for volunteer pre-screening. "
            f"Write the explanation and recommendations in {language_name}. "
            "Return JSON with keys: explanation (string), recommendations (array of 3 short strings). "
            f"danger_level={danger_level}; risk_score={risk_score}; source_type={source_type}; "
            f"precipitation_mm={weather_context.get('precipitation_mm', 0)}; wind_speed_mps={weather_context.get('wind_speed_mps', 0)}; "
            f"particle_count={particle_count}; has_image={has_image}."
        )
        headers = {
            "Authorization": f"Bearer {self.settings.llm_api_key}",
            "Content-Type": "application/json",
        }
        body = {
            "model": self.settings.llm_model,
            "input": prompt,
        }

        payload: dict[str, Any] | None = None
        max_attempts = max(1, self.settings.llm_max_retries + 1)
        for attempt in range(max_attempts):
            try:
                with httpx.Client(timeout=self.settings.llm_timeout_seconds) as client:
                    response = client.post(self.settings.llm_api_url, headers=headers, json=body)
                if response.status_code >= 500 and attempt < max_attempts - 1:
                    time.sleep(self.settings.llm_retry_backoff_seconds * (attempt + 1))
                    continue
                response.raise_for_status()
                payload = response.json()
                break
            except (httpx.RequestError, httpx.TimeoutException):
                if attempt < max_attempts - 1:
                    time.sleep(self.settings.llm_retry_backoff_seconds * (attempt + 1))
                    continue
                payload = None
                break
            except (httpx.HTTPStatusError, ValueError, TypeError):
                payload = None
                break

        if payload is None:
            return self.fallback.explain(
                danger_level=danger_level,
                risk_score=risk_score,
                source_type=source_type,
                weather_context=weather_context,
                particle_count=particle_count,
                has_image=has_image,
                language=language,
            )

        parsed = self._extract_structured_response(payload)
        if not parsed:
            return self.fallback.explain(
                danger_level=danger_level,
                risk_score=risk_score,
                source_type=source_type,
                weather_context=weather_context,
                particle_count=particle_count,
                has_image=has_image,
                language=language,
            )

        return parsed

    def _extract_structured_response(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        candidates: list[Any] = [
            payload,
            payload.get("output_json"),
            payload.get("result"),
            payload.get("data"),
        ]
        choices = payload.get("choices")
        if isinstance(choices, list) and choices:
            message = choices[0].get("message", {}) if isinstance(choices[0], dict) else {}
            candidates.append(message)
            candidates.append(message.get("parsed"))
            candidates.append(message.get("json"))
            candidates.append(message.get("content"))
        candidates.append(payload.get("output_text"))

        for candidate in candidates:
            parsed = self._normalize_candidate(candidate)
            if parsed:
                return parsed
        return None

    def _normalize_candidate(self, candidate: Any) -> dict[str, Any] | None:
        data: dict[str, Any] | None = None
        if isinstance(candidate, dict):
            data = candidate
        elif isinstance(candidate, str):
            text = candidate.strip()
            if not text:
                return None
            try:
                loaded = json.loads(text)
            except json.JSONDecodeError:
                return None
            if isinstance(loaded, dict):
                data = loaded

        if not isinstance(data, dict):
            return None

        explanation = data.get("explanation")
        recommendations = data.get("recommendations")
        if not isinstance(explanation, str) or not explanation.strip():
            return None
        if not isinstance(recommendations, list):
            return None

        clean_recommendations = [str(item).strip() for item in recommendations if str(item).strip()]
        if not clean_recommendations:
            return None

        return {
            "explanation": explanation.strip(),
            "recommendations": clean_recommendations[:5],
        }


def render_overlay(
    *,
    source_path: Path | None,
    output_path: Path,
    detections: list[dict[str, Any]],
    risk_score: int,
    location_label: str,
) -> None:
    if source_path and source_path.exists():
        with Image.open(source_path) as source_image:
            image = source_image.convert("RGB")
    else:
        image = Image.new("RGB", (900, 1200), "#102a43")
        draw = ImageDraw.Draw(image)
        for idx in range(0, 1200, 40):
            draw.line([(0, idx), (900, idx)], fill="#1f4c6a", width=1)
        for idx in range(0, 900, 40):
            draw.line([(idx, 0), (idx, 1200)], fill="#1f4c6a", width=1)
        draw.rounded_rectangle((72, 72, 828, 230), radius=30, outline="#89cff0", width=4)
        draw.text((110, 112), "Mitair Demo Sample", fill="white")
        draw.text((110, 156), location_label, fill="#c6f1ff")

    draw = ImageDraw.Draw(image)
    color = "#22c55e" if risk_score < 35 else "#f59e0b" if risk_score < 70 else "#ef4444"
    font = ImageFont.load_default()
    for detection in detections:
        x1 = int(float(detection["x"]) * image.width)
        y1 = int(float(detection["y"]) * image.height)
        x2 = int((float(detection["x"]) + float(detection["width"])) * image.width)
        y2 = int((float(detection["y"]) + float(detection["height"])) * image.height)
        draw.rounded_rectangle((x1, y1, x2, y2), radius=8, outline=color, width=4)
        draw.text((x1 + 4, max(4, y1 - 18)), f'{float(detection["confidence"]):.2f}', fill=color, font=font)

    draw.rounded_rectangle((28, 28, 440, 110), radius=20, fill="#06131f")
    draw.text((48, 48), f"Risk score: {risk_score}/100", fill=color, font=font)
    image.save(output_path, format="JPEG", quality=92)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
