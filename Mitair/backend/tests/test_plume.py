import math

from app.services.analysis import haversine_km
from app.services.plume import HORIZONS_MINUTES, find_at_risk_places, predict_plume


ORIGIN_LAT = 43.25
ORIGIN_LON = 76.9


def _east_offset_lon(lat: float, distance_km: float) -> float:
    km_per_deg_lon = 111.32 * math.cos(math.radians(lat))
    return ORIGIN_LON + distance_km / km_per_deg_lon


def test_due_east_wind_displaces_centroid_east_with_decay() -> None:
    zones = predict_plume(ORIGIN_LAT, ORIGIN_LON, wind_kph=20, wind_direction_deg=90, category="Smoke")
    assert [zone["horizon_minutes"] for zone in zones] == list(HORIZONS_MINUTES)

    zone_60 = next(zone for zone in zones if zone["horizon_minutes"] == 60)
    # Centroid moved east (greater longitude, ~same latitude).
    assert zone_60["centroid_lon"] > ORIGIN_LON
    assert abs(zone_60["centroid_lat"] - ORIGIN_LAT) < 0.01

    displacement = haversine_km(ORIGIN_LAT, ORIGIN_LON, zone_60["centroid_lat"], zone_60["centroid_lon"])
    # Decay applied: nowhere near the raw 20 km an undamped wind*time would give.
    assert 0 < displacement < 20


def test_downwind_place_flagged_upwind_place_never() -> None:
    zones = predict_plume(ORIGIN_LAT, ORIGIN_LON, wind_kph=20, wind_direction_deg=90, category="Smoke")

    place_east = {"name": "Green Valley School", "type": "school", "latitude": ORIGIN_LAT, "longitude": _east_offset_lon(ORIGIN_LAT, 6.0)}
    place_west = {"name": "Upwind Park", "type": "park", "latitude": ORIGIN_LAT, "longitude": ORIGIN_LON - (_east_offset_lon(ORIGIN_LAT, 6.0) - ORIGIN_LON)}

    at_risk = find_at_risk_places(zones, [place_east, place_west])
    flagged_names = {entry["place"]["name"] for entry in at_risk}

    assert "Green Valley School" in flagged_names
    assert "Upwind Park" not in flagged_names

    east_entry = next(entry for entry in at_risk if entry["place"]["name"] == "Green Valley School")
    # Reached within the hour, but not immediately (takes ~an hour to travel 6 km).
    assert east_entry["horizon_minutes"] == 60


def test_zero_horizon_does_not_reach_a_distant_place() -> None:
    zones = predict_plume(ORIGIN_LAT, ORIGIN_LON, wind_kph=20, wind_direction_deg=90, category="Smoke")
    zone_0 = next(zone for zone in zones if zone["horizon_minutes"] == 0)
    place_east = {"name": "School", "latitude": ORIGIN_LAT, "longitude": _east_offset_lon(ORIGIN_LAT, 6.0)}
    assert find_at_risk_places([zone_0], [place_east]) == []
