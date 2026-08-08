import math

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.services import demo_scenario
from app.services.demo_scenario import DEMO_SCENARIO, is_demo_incident
from app.services.global_air import global_air_service
from app.services.seed import seed_airguardian_demo_scenario


client = TestClient(app)

SMOKE_LAT = DEMO_SCENARIO["latitude"]
SMOKE_LON = DEMO_SCENARIO["longitude"]


def _enable_demo_mode(monkeypatch) -> None:
    monkeypatch.setattr(demo_scenario, "get_settings", lambda: Settings(demo_mode=True))


def _east_lon(lat: float, distance_km: float) -> float:
    return SMOKE_LON + distance_km / (111.32 * math.cos(math.radians(lat)))


def test_demo_override_off_by_default() -> None:
    # Production default: no coordinate hijack of live weather.
    assert is_demo_incident(SMOKE_LAT, SMOKE_LON) is False


def test_seed_returns_scenario_and_school_exists() -> None:
    import asyncio

    scenario = asyncio.run(seed_airguardian_demo_scenario())
    assert scenario["report_id"] == "report-smoke-demo"
    assert scenario["school_key"] == "green-valley-school"


def test_is_demo_incident_matches_only_the_demo_point(monkeypatch) -> None:
    _enable_demo_mode(monkeypatch)
    assert is_demo_incident(SMOKE_LAT, SMOKE_LON) is True
    assert is_demo_incident(SMOKE_LAT, SMOKE_LON + 5) is False


def test_demo_point_uses_fixed_wind_regardless_of_live_weather(monkeypatch) -> None:
    _enable_demo_mode(monkeypatch)
    # Live weather reports wind FROM the east (90) — that would push a plume WEST,
    # away from the school. The demo override must ignore it and use the fixed
    # westerly wind so the eastward school is still flagged.
    async def adverse_point_detail(latitude: float, longitude: float):
        return {
            "latitude": latitude,
            "longitude": longitude,
            "current": {"pm25": 30.0, "wind_kph": 18.0, "wind_direction_deg": 90.0},
            "hourly": [{"pm25": 20.0}],
        }

    monkeypatch.setattr(global_air_service, "point_detail", adverse_point_detail)

    response = client.post(
        f"/api/v1/incidents/{DEMO_SCENARIO['report_id']}/impact",
        json={
            "latitude": SMOKE_LAT,
            "longitude": SMOKE_LON,
            "category": "Smoke",
            "note": DEMO_SCENARIO["note"],
            "nearby_places": [
                {"name": "Green Valley School", "type": "school", "latitude": 43.2512, "longitude": 76.9720},
            ],
        },
    )
    assert response.status_code == 200
    payload = response.json()

    # Fixed demo wind was applied (from 270°, not the adverse 90°).
    assert payload["wind"]["direction_deg"] == 270.0
    # School downwind is flagged despite the adverse live wind.
    assert "Green Valley School" in {e["place"]["name"] for e in payload["at_risk_places"]}
    assert "Green Valley School" in payload["summary_text"]
