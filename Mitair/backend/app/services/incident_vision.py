from __future__ import annotations

import hashlib
import random
import time
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.config import Settings


IncidentCategory = ("Smoke", "Dust", "Haze", "Other")

# Keyword hints mapped to a category. Matched case-insensitively against the note.
CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "Smoke": ("smoke", "fire", "burning", "wildfire", "flame", "дым", "пожар"),
    "Dust": ("dust", "construction", "sand", "digging", "пыль", "стройка"),
    "Haze": ("haze", "smog", "fog", "mist", "смог", "туман", "дымка"),
}


@dataclass
class IncidentClassification:
    category: str
    confidence: float
    visibility_score: float


class IncidentVisionAnalyzer(Protocol):
    def classify(
        self,
        *,
        image_bytes: bytes | None,
        note: str,
    ) -> IncidentClassification: ...


def _matched_category(note: str) -> str | None:
    lowered = note.lower()
    for category, keywords in CATEGORY_KEYWORDS.items():
        if any(keyword in lowered for keyword in keywords):
            return category
    return None


class MockIncidentVisionAnalyzer:
    """Deterministic stand-in classifier.

    Seeds an RNG from the image bytes (or the note when no image is supplied),
    exactly like MockVisionAnalyzer in services/analysis.py, so identical input
    always yields identical output. When the note carries a category keyword the
    result is forced to that category with high confidence; otherwise the RNG
    picks a category and a lower confidence.
    """

    def classify(
        self,
        *,
        image_bytes: bytes | None,
        note: str,
    ) -> IncidentClassification:
        payload = image_bytes or note.encode()
        digest = hashlib.sha256(payload).hexdigest()
        rng = random.Random(int(digest[:12], 16))

        matched = _matched_category(note)
        if matched is not None:
            confidence = round(rng.uniform(0.6, 0.95), 2)
            category = matched
        else:
            category = rng.choice(IncidentCategory)
            confidence = round(rng.uniform(0.4, 0.8), 2)

        visibility_score = round(rng.uniform(0.2, 0.95), 2)
        return IncidentClassification(
            category=category,
            confidence=confidence,
            visibility_score=visibility_score,
        )


class YoloIncidentVisionAdapter:
    """Real scene classifier over HTTP, with a deterministic mock fallback.

    Reads the same Settings.yolo_* config as YoloVisionAdapter in
    services/analysis.py and POSTs the image to `yolo_inference_url`. Falls back
    to the mock only when there is no image or no URL, or when the call fails —
    exact parity with YoloVisionAdapter's fallback-on-missing-config behavior.

    Expected response JSON (any missing field defaults gracefully):
        { "category": "Smoke"|"Dust"|"Haze"|"Other",
          "confidence": 0..1,
          "visibility_score": 0..1 }
    """

    def __init__(self, settings: Settings):
        self.settings = settings
        self.fallback = MockIncidentVisionAnalyzer()

    def classify(
        self,
        *,
        image_bytes: bytes | None,
        note: str,
    ) -> IncidentClassification:
        if not image_bytes or not self.settings.yolo_inference_url:
            return self.fallback.classify(image_bytes=image_bytes, note=note)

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
                        files={"image": ("incident.jpg", image_bytes, "image/jpeg")},
                        data={"note": note},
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
            return self.fallback.classify(image_bytes=image_bytes, note=note)

        category = str(payload.get("category", "Other"))
        if category not in IncidentCategory:
            category = "Other"
        try:
            confidence = round(float(payload.get("confidence", 0.5)), 2)
        except (TypeError, ValueError):
            confidence = 0.5
        try:
            visibility_score = round(float(payload.get("visibility_score", 0.5)), 2)
        except (TypeError, ValueError):
            visibility_score = 0.5

        return IncidentClassification(
            category=category,
            confidence=max(0.0, min(1.0, confidence)),
            visibility_score=max(0.0, min(1.0, visibility_score)),
        )


def _build_incident_analyzer(settings: Settings) -> IncidentVisionAnalyzer:
    if settings.vision_provider == "yolo":
        return YoloIncidentVisionAdapter(settings)
    return MockIncidentVisionAnalyzer()
