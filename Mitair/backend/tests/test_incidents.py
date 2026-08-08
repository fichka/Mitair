import math

from fastapi.testclient import TestClient

from app.main import app
from app.services.global_air import global_air_service


client = TestClient(app)

ORIGIN_LAT = 43.25
ORIGIN_LON = 76.9


def _east_lon(lat: float, distance_km: float) -> float:
    return ORIGIN_LON + distance_km / (111.32 * math.cos(math.radians(lat)))


def _mock_point(monkeypatch, *, wind_kph=20.0, wind_from_deg=270.0, pm25=48.0):
    async def fake_point_detail(latitude: float, longitude: float):
        return {
            "latitude": latitude,
            "longitude": longitude,
            "current": {
                "aqi": 120,
                "pm25": pm25,
                "wind_kph": wind_kph,
                "wind_direction_deg": wind_from_deg,  # meteorological "from"
            },
            "hourly": [{"pm25": 20.0}, {"pm25": 22.0}, {"pm25": 21.0}],
            "data_quality": {"kind": "Estimated"},
        }

    monkeypatch.setattr(global_air_service, "point_detail", fake_point_detail)


def test_impact_surfaces_downwind_school(monkeypatch) -> None:
    # Wind FROM the west (270°) -> plume travels east (90°); school sits 6 km east.
    _mock_point(monkeypatch, wind_kph=20.0, wind_from_deg=270.0)

    response = client.post(
        "/api/v1/incidents/report-abc/impact",
        json={
            "latitude": ORIGIN_LAT,
            "longitude": ORIGIN_LON,
            "category": "Smoke",
            "note": "Heavy smoke rising near the market",
            "similar_report_count": 3,
            "nearby_places": [
                {"name": "Green Valley School", "type": "school", "latitude": ORIGIN_LAT, "longitude": _east_lon(ORIGIN_LAT, 6.0)},
                {"name": "Upwind Clinic", "type": "work", "latitude": ORIGIN_LAT, "longitude": ORIGIN_LON - (_east_lon(ORIGIN_LAT, 6.0) - ORIGIN_LON)},
            ],
        },
    )
    assert response.status_code == 200
    payload = response.json()

    # Classification forced to Smoke by the note keyword.
    assert payload["classification"]["category"] == "Smoke"

    # at_risk_places surfaces the downwind school (not the upwind clinic).
    risk_names = {entry["place"]["name"] for entry in payload["at_risk_places"]}
    assert "Green Valley School" in risk_names
    assert "Upwind Clinic" not in risk_names

    school = next(e for e in payload["at_risk_places"] if e["place"]["name"] == "Green Valley School")
    assert school["horizon_minutes"] == 60  # consistent with Task 2.2 zones

    # summary_text names the same place, no hardcoding.
    assert "Green Valley School" in payload["summary_text"]
    assert "Smoke" in payload["summary_text"]

    # High confidence (vision keyword + pm2.5 anomaly + 3 similar reports) -> "Verified".
    assert payload["confidence"] >= 0.7
    assert payload["summary_text"].startswith("Verified")

    # Four horizon zones present.
    assert [z["horizon_minutes"] for z in payload["zones"]] == [0, 30, 60, 180]


def test_impact_rejects_bad_base64(monkeypatch) -> None:
    _mock_point(monkeypatch)
    response = client.post(
        "/api/v1/incidents/report-xyz/impact",
        json={
            "latitude": ORIGIN_LAT,
            "longitude": ORIGIN_LON,
            "category": "Dust",
            "note": "dust cloud",
            "image_base64": "!!!not-base64!!!",
            "nearby_places": [],
        },
    )
    assert response.status_code == 422


def test_impact_no_nearby_places_still_succeeds(monkeypatch) -> None:
    _mock_point(monkeypatch)
    response = client.post(
        "/api/v1/incidents/r1/impact",
        json={"latitude": ORIGIN_LAT, "longitude": ORIGIN_LON, "category": "Haze", "note": "haze", "nearby_places": []},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["at_risk_places"] == []
    assert "near the reported point" in payload["summary_text"]
