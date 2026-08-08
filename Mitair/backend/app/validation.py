from __future__ import annotations

from datetime import datetime

from fastapi import HTTPException

DANGER_LEVELS = {"low", "medium", "high"}


def parse_iso_datetime(value: str, field_name: str) -> datetime:
    try:
        return datetime.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid {field_name}. Use ISO 8601 format, for example: 2026-05-16T09:00:00",
        ) from exc


def validate_coordinates(latitude: float, longitude: float) -> None:
    if not (-90 <= latitude <= 90):
        raise HTTPException(status_code=422, detail="Latitude must be in the range [-90, 90]")
    if not (-180 <= longitude <= 180):
        raise HTTPException(status_code=422, detail="Longitude must be in the range [-180, 180]")


def parse_danger_level(danger_level: str | None) -> str | None:
    if not danger_level:
        return None
    normalized = danger_level.strip().lower()
    if normalized not in DANGER_LEVELS:
        allowed = ", ".join(sorted(DANGER_LEVELS))
        raise HTTPException(status_code=422, detail=f"Invalid danger_level. Allowed values: {allowed}")
    return normalized
