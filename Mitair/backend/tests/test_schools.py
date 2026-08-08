import math

from fastapi.testclient import TestClient

from app.main import app
from app.services.global_air import global_air_service
from app.services.plume import predict_plume
from app.services.school_safety import compute_school_status, get_demo_school


client = TestClient(app)

# report-smoke-demo coordinates from productStore.ts initialReports.
SMOKE_LAT = 43.251
SMOKE_LON = 76.91


def _east_lon(lat: float, distance_km: float) -> float:
    return SMOKE_LON + distance_km / (111.32 * math.cos(math.radians(lat)))


def _mock_pm25(monkeypatch, pm25: float) -> None:
    async def fake_point_detail(latitude: float, longitude: float):
        return {"latitude": latitude, "longitude": longitude, "current": {"pm25": pm25}, "hourly": []}

    monkeypatch.setattr(global_air_service, "point_detail", fake_point_detail)


def test_incident_reaching_school_flips_to_move_indoors() -> None:
    # Smoke west of the school; wind from the west (270) -> plume travels east.
    zones = predict_plume(SMOKE_LAT, SMOKE_LON, wind_kph=20, wind_direction_deg=90, category="Smoke")
    school = {"name": "Green Valley School", "latitude": SMOKE_LAT, "longitude": _east_lon(SMOKE_LAT, 6.0)}

    result = compute_school_status(school, current_pm25=12.0, active_zones=zones)
    assert result["status"] == "Move Indoors"
    assert "incident" in result["reason"].lower()


def test_clean_air_no_zone_is_normal() -> None:
    school = get_demo_school("green-valley-school")
    result = compute_school_status(school, current_pm25=10.0, active_zones=[])
    assert result["status"] == "Normal"


def test_elevated_pm25_without_incident_is_caution() -> None:
    school = get_demo_school("green-valley-school")
    result = compute_school_status(school, current_pm25=40.0, active_zones=[])
    assert result["status"] == "Caution"


def test_list_schools_endpoint() -> None:
    response = client.get("/api/v1/schools")
    assert response.status_code == 200
    payload = response.json()
    assert payload["is_demo_data"] is True
    assert any(s["school_key"] == "green-valley-school" for s in payload["schools"])
    assert all(s["is_demo_seed"] for s in payload["schools"])


def test_status_endpoint_with_incident_zone(monkeypatch) -> None:
    _mock_pm25(monkeypatch, pm25=12.0)
    # A live incident plume that reaches the school within the hour.
    reaching = predict_plume(SMOKE_LAT, SMOKE_LON, wind_kph=20, wind_direction_deg=90, category="Smoke")

    response = client.post(
        "/api/v1/schools/green-valley-school/status",
        json={"active_zones": reaching},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] in {"Caution", "Move Indoors"}
    assert payload["school_key"] == "green-valley-school"


def test_notify_parents_is_simulated_demo() -> None:
    response = client.post(
        "/api/v1/schools/green-valley-school/notify-parents",
        json={"message": "Outdoor activities moved indoors due to smoke.", "triggered_by_report_id": "report-smoke-demo"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["channel"] == "simulated-demo"
    assert payload["delivered"] is False
    assert payload["triggered_by_report_id"] == "report-smoke-demo"


def test_notify_unknown_school_404() -> None:
    response = client.post(
        "/api/v1/schools/nope/notify-parents",
        json={"message": "test"},
    )
    assert response.status_code == 404
