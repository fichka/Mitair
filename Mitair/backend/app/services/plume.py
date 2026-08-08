from __future__ import annotations

import math

from app.services.analysis import haversine_km


EARTH_RADIUS_KM = 6371.0088

HORIZONS_MINUTES = (0, 30, 60, 180)

# How much the raw downwind travel is damped. A literal wind * time overstates
# plume reach because pollutant concentration disperses and settles; ~0.6 keeps
# the demo cone plausible rather than a straight advection ray.
DECAY_FACTOR = 0.6

# Fraction of downwind distance used as the cone half-width — a crude
# Gaussian-plume-inspired widening, NOT an atmospheric solver.
WIDTH_RATIO = 0.3

# Category base intensity: Smoke lofts and travels further than heavier Dust.
CATEGORY_INTENSITY = {
    "Smoke": 0.9,
    "Haze": 0.8,
    "Other": 0.75,
    "Dust": 0.65,
}
DEFAULT_INTENSITY = 0.75

# Number of samples per cone edge when tracing the polygon.
CONE_SAMPLES = 6


def _destination_point(
    lat: float,
    lon: float,
    bearing_deg: float,
    distance_km: float,
) -> tuple[float, float]:
    """Great-circle destination given an origin, bearing and distance (haversine direct formula)."""
    if distance_km <= 0:
        return (lat, lon)
    angular = distance_km / EARTH_RADIUS_KM
    bearing = math.radians(bearing_deg)
    lat1 = math.radians(lat)
    lon1 = math.radians(lon)
    lat2 = math.asin(
        math.sin(lat1) * math.cos(angular)
        + math.cos(lat1) * math.sin(angular) * math.cos(bearing)
    )
    lon2 = lon1 + math.atan2(
        math.sin(bearing) * math.sin(angular) * math.cos(lat1),
        math.cos(angular) - math.sin(lat1) * math.sin(lat2),
    )
    return (math.degrees(lat2), math.degrees(lon2))


def _point_in_polygon(lat: float, lon: float, polygon: list[list[float]]) -> bool:
    """Even-odd ray-cast test. polygon is a list of [lat, lon] vertices."""
    if len(polygon) < 3:
        return False
    inside = False
    count = len(polygon)
    j = count - 1
    for i in range(count):
        yi, xi = polygon[i][0], polygon[i][1]
        yj, xj = polygon[j][0], polygon[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _cone_polygon(
    origin_lat: float,
    origin_lon: float,
    bearing_deg: float,
    length_km: float,
) -> list[list[float]]:
    """Trace a downwind cone: apex at origin, widening with distance to the tip."""
    if length_km <= 0:
        return [[origin_lat, origin_lon]]
    left: list[list[float]] = []
    right: list[list[float]] = []
    for step in range(CONE_SAMPLES + 1):
        distance = length_km * step / CONE_SAMPLES
        half_width = max(0.05, distance * WIDTH_RATIO)
        center_lat, center_lon = _destination_point(origin_lat, origin_lon, bearing_deg, distance)
        left_lat, left_lon = _destination_point(center_lat, center_lon, bearing_deg - 90, half_width)
        right_lat, right_lon = _destination_point(center_lat, center_lon, bearing_deg + 90, half_width)
        left.append([left_lat, left_lon])
        right.append([right_lat, right_lon])
    # left edge apex->tip, then right edge tip->apex, closing the ring.
    return left + list(reversed(right))


def predict_plume(
    origin_lat: float,
    origin_lon: float,
    wind_kph: float,
    wind_direction_deg: float,
    category: str,
) -> list[dict]:
    """Predict a demo-grade downwind pollution spread for four time horizons.

    This is a coarse approximation, not an atmospheric dispersion solver. The
    plume is modelled as a cone extending downwind whose length is
    ``wind_kph * (horizon_minutes / 60) * DECAY_FACTOR * category_intensity`` and
    whose half-width grows linearly with distance (WIDTH_RATIO).

    ``wind_direction_deg`` is the bearing the plume TRAVELS toward (downwind),
    degrees clockwise from north. Meteorological "wind from" readings (such as
    Open-Meteo ``wind_direction_10m``) must be converted with ``(deg + 180) % 360``
    before being passed here.

    Returns one dict per horizon in HORIZONS_MINUTES:
    ``{horizon_minutes, polygon: list[[lat, lon]], centroid_lat, centroid_lon, radius_km}``.
    """
    intensity = CATEGORY_INTENSITY.get(category, DEFAULT_INTENSITY)
    zones: list[dict] = []
    for horizon in HORIZONS_MINUTES:
        length_km = max(0.0, wind_kph) * (horizon / 60) * DECAY_FACTOR * intensity
        polygon = _cone_polygon(origin_lat, origin_lon, wind_direction_deg, length_km)
        centroid_lat, centroid_lon = _destination_point(
            origin_lat, origin_lon, wind_direction_deg, length_km / 2
        )
        half_width_tip = max(0.05, length_km * WIDTH_RATIO)
        zones.append(
            {
                "horizon_minutes": horizon,
                "polygon": polygon,
                "centroid_lat": round(centroid_lat, 6),
                "centroid_lon": round(centroid_lon, 6),
                "radius_km": round(length_km / 2 + half_width_tip, 3),
            }
        )
    return zones


def _eta_label(horizon_minutes: int) -> str:
    if horizon_minutes <= 0:
        return "now"
    return f"in ~{horizon_minutes} min"


def find_at_risk_places(zones: list[dict], places: list[dict]) -> list[dict]:
    """For each place, report the first horizon whose plume polygon contains it.

    ``places`` entries carry at least ``latitude`` and ``longitude`` (and usually
    ``name``/``type``). Places never reached by any horizon are omitted.
    """
    ordered = sorted(zones, key=lambda zone: zone["horizon_minutes"])
    at_risk: list[dict] = []
    for place in places:
        lat = float(place["latitude"])
        lon = float(place["longitude"])
        for zone in ordered:
            if _point_in_polygon(lat, lon, zone["polygon"]):
                at_risk.append(
                    {
                        "place": place,
                        "horizon_minutes": zone["horizon_minutes"],
                        "eta_label": _eta_label(zone["horizon_minutes"]),
                    }
                )
                break
    return at_risk
