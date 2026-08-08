from __future__ import annotations

import hashlib
import random
from datetime import datetime

import httpx

from app.config import get_settings


OBJECT_LIBRARY = [
    ("Landfill runoff", 0.93),
    ("Industrial discharge", 0.9),
    ("Wastewater infrastructure", 0.88),
    ("Agricultural runoff", 0.82),
    ("Urban stormwater", 0.68),
]

TERRITORY_TYPES = ["urban-edge", "residential", "agricultural", "industrial-belt", "riverside"]
settings = get_settings()

OSM_KEYWORD_WEIGHTS = {
    "landfill": ("Landfill runoff", 0.93),
    "wastewater": ("Wastewater infrastructure", 0.88),
    "sewage": ("Wastewater infrastructure", 0.88),
    "industrial": ("Industrial discharge", 0.9),
    "factory": ("Industrial discharge", 0.9),
    "plant": ("Industrial discharge", 0.9),
    "farm": ("Agricultural runoff", 0.82),
    "agri": ("Agricultural runoff", 0.82),
    "storm": ("Urban stormwater", 0.68),
    "drain": ("Urban stormwater", 0.68),
}


def _classify_osm_feature(tag_text: str) -> tuple[str, float] | None:
    lowered = tag_text.lower()
    for keyword, mapped in OSM_KEYWORD_WEIGHTS.items():
        if keyword in lowered:
            return mapped
    return None


async def _fetch_overpass_nearby_objects(latitude: float, longitude: float) -> list[dict[str, float | int | str]]:
    radius_m = 2500
    query = f"""
    [out:json][timeout:20];
    (
      nwr(around:{radius_m},{latitude},{longitude})["landuse"];
      nwr(around:{radius_m},{latitude},{longitude})["man_made"];
      nwr(around:{radius_m},{latitude},{longitude})["industrial"];
      nwr(around:{radius_m},{latitude},{longitude})["amenity"~"waste|recycling|wastewater|sewage|sanitary_dump_station"];
      nwr(around:{radius_m},{latitude},{longitude})["waterway"~"drain|ditch|canal"];
    );
    out center tags;
    """.strip()

    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post("https://overpass-api.de/api/interpreter", data=query)
        response.raise_for_status()
        payload = response.json()

    elements = payload.get("elements", [])
    objects: list[dict[str, float | int | str]] = []
    for element in elements[:60]:
        tags = element.get("tags", {}) or {}
        tag_text = " ".join(f"{key}:{value}" for key, value in tags.items())
        classified = _classify_osm_feature(tag_text)
        if not classified:
            continue

        feature_lat = element.get("lat") or (element.get("center") or {}).get("lat")
        feature_lon = element.get("lon") or (element.get("center") or {}).get("lon")
        if feature_lat is None or feature_lon is None:
            continue

        label, base_score = classified
        distance_m = int(round(haversine_km(latitude, longitude, float(feature_lat), float(feature_lon)) * 1000))
        objects.append(
            {
                "type": label,
                "distance_m": max(1, distance_m),
                "relevance": round(max(0.25, base_score - distance_m / 5000), 2),
            }
        )

    objects.sort(key=lambda item: float(item["relevance"]), reverse=True)
    return objects[:8]


def _seed_from_context(latitude: float, longitude: float, sampled_at: datetime) -> int:
    digest = hashlib.sha256(f"{latitude:.4f}:{longitude:.4f}:{sampled_at.date()}".encode()).hexdigest()
    return int(digest[:12], 16)


async def build_environment_context(
    *,
    latitude: float,
    longitude: float,
    sampled_at: datetime,
    water_source_type: str,
) -> dict:
    seed = _seed_from_context(latitude, longitude, sampled_at)
    rng = random.Random(seed)

    precipitation: float | None = None
    wind_speed: float | None = None
    temperature: float | None = None
    humidity: int | None = None

    if settings.weather_provider == "open-meteo":
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": latitude,
                        "longitude": longitude,
                        "current": "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m",
                    },
                )
            response.raise_for_status()
            current = response.json().get("current", {})
            precipitation = float(current.get("precipitation", 0.0))
            wind_speed = float(current.get("wind_speed_10m", 0.0))
            temperature = float(current.get("temperature_2m", 0.0))
            humidity = int(current.get("relative_humidity_2m", 0))
        except (httpx.HTTPError, ValueError, TypeError):
            precipitation = None

    if precipitation is None or wind_speed is None or temperature is None or humidity is None:
        precipitation = round(rng.uniform(0.0, 12.0), 1)
        wind_speed = round(rng.uniform(1.2, 9.4), 1)
        temperature = round(rng.uniform(8.0, 31.0), 1)
        humidity = int(rng.uniform(32, 87))

    territory_type = TERRITORY_TYPES[seed % len(TERRITORY_TYPES)]

    nearby_objects: list[dict[str, float | int | str]] | list[dict[str, float | str | int]] = []
    if settings.object_context_provider == "osm":
        try:
            nearby_objects = await _fetch_overpass_nearby_objects(latitude, longitude)
        except (httpx.HTTPError, ValueError, TypeError):
            nearby_objects = []

    if not nearby_objects:
        selection = OBJECT_LIBRARY[:]
        rng.shuffle(selection)
        for label, base_score in selection[: rng.randint(2, 4)]:
            distance_m = rng.randint(180, 2400)
            nearby_objects.append(
                {
                    "type": label,
                    "distance_m": distance_m,
                    "relevance": round(max(0.25, base_score - distance_m / 5000), 2),
                }
            )

    weather_context = {
        "summary": "live-open-meteo" if settings.weather_provider == "open-meteo" else "archived-demo-context",
        "temperature_c": temperature,
        "humidity_pct": humidity,
        "wind_speed_mps": wind_speed,
        "precipitation_mm": precipitation,
        "water_source_type": water_source_type,
    }

    return {
        "weather_context": weather_context,
        "nearby_objects": nearby_objects,
        "territory_type": territory_type,
    }


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    from math import atan2, cos, radians, sin, sqrt

    radius = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return radius * 2 * atan2(sqrt(a), sqrt(1 - a))
