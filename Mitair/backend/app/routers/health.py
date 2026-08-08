from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx
from fastapi import APIRouter

from app.config import get_settings


router = APIRouter(tags=["health"])
settings = get_settings()


async def _probe_http(url: str, *, headers: dict[str, str] | None = None) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            response = await client.get(url, headers=headers)
        status = "ok" if response.status_code < 500 else "degraded"
        return {"status": status, "http_status": response.status_code, "url": url}
    except httpx.HTTPError as exc:
        return {"status": "unreachable", "url": url, "error": str(exc)}


def _yolo_health_url(inference_url: str) -> str:
    parts = urlsplit(inference_url)
    path = parts.path.rstrip("/")
    if path.endswith("/infer"):
        path = f"{path[:-len('/infer')]}/health"
    else:
        path = f"{path}/health"
    return urlunsplit((parts.scheme, parts.netloc, path, "", ""))


@router.get("/health")
async def health() -> dict[str, Any]:
    providers: dict[str, dict[str, Any]] = {}

    if settings.weather_provider == "open-meteo":
        providers["weather"] = await _probe_http(
            "https://api.open-meteo.com/v1/forecast?latitude=44.8488&longitude=65.4823&current=temperature_2m"
        )
    else:
        providers["weather"] = {"status": "disabled", "provider": settings.weather_provider}

    if settings.object_context_provider == "osm":
        providers["osm"] = await _probe_http("https://overpass-api.de/api/status")
    else:
        providers["osm"] = {"status": "disabled", "provider": settings.object_context_provider}

    if settings.vision_provider == "yolo" and settings.yolo_inference_url:
        yolo_headers = None
        if settings.yolo_api_key:
            yolo_headers = {"Authorization": f"{settings.yolo_auth_scheme} {settings.yolo_api_key}".strip()}
        providers["yolo"] = await _probe_http(_yolo_health_url(settings.yolo_inference_url), headers=yolo_headers)
    else:
        providers["yolo"] = {"status": "disabled", "provider": settings.vision_provider}

    if settings.explanation_provider == "llm" and settings.llm_api_url:
        llm_headers = None
        if settings.llm_api_key:
            llm_headers = {"Authorization": f"Bearer {settings.llm_api_key}"}
        providers["llm"] = await _probe_http(settings.llm_api_url, headers=llm_headers)
    else:
        providers["llm"] = {"status": "disabled", "provider": settings.explanation_provider}

    providers["gemini"] = {
        "status": "configured" if settings.gemini_api_key else "disabled",
        "model": settings.gemini_model,
    }

    overall = "ok"
    if any(item.get("status") in {"degraded", "unreachable"} for item in providers.values()):
        overall = "degraded"

    return {"status": overall, "providers": providers}
