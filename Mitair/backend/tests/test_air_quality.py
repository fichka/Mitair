from fastapi.testclient import TestClient
from pathlib import Path

from app.main import app
from app.services.global_air import global_air_service
from app.routers import air_quality as air_quality_router
from ml.air_quality import PM25Forecaster


client = TestClient(app)


def test_air_quality_overview_contract() -> None:
    response = client.get("/api/v1/air-quality/overview")
    assert response.status_code == 200
    payload = response.json()
    assert payload["location"]["name"] == "Almaty"
    assert set(payload["model_forecast"]) == {"h1", "h6", "h12", "h24"}
    assert len(payload["stations"]) >= 5
    assert len(payload["hourly"]) == 12


def test_assistant_returns_contextual_guidance() -> None:
    response = client.post(
        "/api/v1/air-quality/assistant",
        json={"message": "Is it safe to run?", "current_aqi": 58, "locale": "en"},
    )
    assert response.status_code == 200
    assert "exercise" in response.json()["answer"].lower()


def test_assistant_adapts_to_high_aqi_and_locale() -> None:
    response = client.post(
        "/api/v1/air-quality/assistant",
        json={"message": "Можно открыть окна?", "current_aqi": 180, "locale": "ru"},
    )
    assert response.status_code == 200
    assert "держите окна закрытыми" in response.json()["answer"].lower()


def test_assistant_uses_gemini_when_configured(monkeypatch) -> None:
    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"candidates": [{"content": {"parts": [{"text": "Gemini guidance"}]}}]}

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, *_args, **_kwargs):
            return FakeResponse()

    monkeypatch.setattr(air_quality_router.settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(air_quality_router.httpx, "AsyncClient", lambda **_kwargs: FakeClient())
    response = client.post(
        "/api/v1/air-quality/assistant",
        json={"message": "Can I run?", "current_aqi": 58, "locale": "en"},
    )
    assert response.status_code == 200
    assert response.json()["answer"] == "Gemini guidance"
    assert response.json()["source"].startswith("Gemini")


def test_predict_requires_hourly_history() -> None:
    response = client.post(
        "/api/v1/air-quality/predict",
        json={
            "measurements": [
                {"datetime": "2026-07-17T05:00:00Z", "location_id": 101, "pm25": 16.2}
            ]
        },
    )
    assert response.status_code == 422
    assert "169" in response.json()["detail"]


def test_native_lightgbm_weights_load_from_repository_path() -> None:
    weights = Path(__file__).resolve().parents[1] / "ml" / "air_quality" / "weights"
    forecaster = PM25Forecaster(weights)
    assert set(forecaster.models) == {1, 6, 12, 24}


def test_world_endpoint_contract_without_network(monkeypatch) -> None:
    async def fake_world():
        return {
            "updated_at": "2026-07-17T12:00:00+00:00",
            "source": "Open-Meteo CAMS",
            "is_live": True,
            "points": [{"id": 1, "slug": "london", "name": "London", "aqi": 42}],
            "ranking": [{"id": 1, "slug": "london", "name": "London", "aqi": 42}],
        }

    monkeypatch.setattr(global_air_service, "world", fake_world)
    response = client.get("/api/v1/air-quality/world")
    assert response.status_code == 200
    assert response.json()["is_live"] is True
    assert response.json()["points"][0]["slug"] == "london"


def test_city_endpoint_contract_without_network(monkeypatch) -> None:
    async def fake_city(slug: str):
        return None if slug == "missing" else {
            "slug": slug,
            "name": "London",
            "world_rank": 4,
            "pollutants": {"pm2_5": 8.2},
            "weather": {"temperature_2m": 19},
            "hourly": [],
            "daily": [],
            "forecast": {"h1": 8.1, "h6": 8.4, "h12": 9.0, "h24": 7.8},
            "forecast_source": "Open-Meteo CAMS atmospheric forecast",
        }

    monkeypatch.setattr(global_air_service, "city_detail", fake_city)
    response = client.get("/api/v1/air-quality/cities/london")
    assert response.status_code == 200
    assert response.json()["forecast_source"].startswith("Open-Meteo")
    assert client.get("/api/v1/air-quality/cities/missing").status_code == 404


def test_point_and_history_contracts_without_network(monkeypatch) -> None:
    async def fake_point(latitude: float, longitude: float):
        return {"latitude": latitude, "longitude": longitude, "current": {"aqi": 63}, "hourly": [], "data_quality": {"kind": "Estimated"}}

    async def fake_history(latitude: float, longitude: float, days: int):
        return {"latitude": latitude, "longitude": longitude, "days": days, "source": "Open-Meteo CAMS", "values": [{"time": "2026-07-17T12:00", "aqi": 63}]}

    monkeypatch.setattr(global_air_service, "point_detail", fake_point)
    monkeypatch.setattr(global_air_service, "history", fake_history)
    point_response = client.get("/api/v1/air-quality/point?latitude=51.5&longitude=-0.1")
    history_response = client.get("/api/v1/air-quality/history?latitude=51.5&longitude=-0.1&days=7")
    assert point_response.status_code == 200
    assert point_response.json()["data_quality"]["kind"] == "Estimated"
    assert history_response.status_code == 200
    assert history_response.json()["days"] == 7


def test_routes_endpoint_contract_without_network(monkeypatch) -> None:
    async def fake_routes(start_latitude: float, start_longitude: float, end_latitude: float, end_longitude: float, mode: str):
        return {"source": "OpenStreetMap routing + Open-Meteo CAMS", "mode": mode, "routes": [{"id": "route-1", "label": "Cleanest", "distance_km": 2.4}]}

    monkeypatch.setattr(global_air_service, "routes", fake_routes)
    response = client.get("/api/v1/air-quality/routes?start_latitude=51.5&start_longitude=-0.1&end_latitude=51.52&end_longitude=-0.08&mode=walking")
    assert response.status_code == 200
    assert response.json()["routes"][0]["label"] == "Cleanest"
    assert response.json()["mode"] == "walking"


def test_geocode_endpoint_contract_without_network(monkeypatch) -> None:
    async def fake_geocode(query: str, limit: int):
        return {
            "query": query,
            "source": "OpenStreetMap Nominatim",
            "places": [{"id": "1", "name": "Central Park", "label": "Central Park, New York", "latitude": 40.782, "longitude": -73.965}],
        }

    monkeypatch.setattr(global_air_service, "geocode", fake_geocode)
    response = client.get("/api/v1/air-quality/geocode?query=Central%20Park&limit=5")
    assert response.status_code == 200
    assert response.json()["places"][0]["name"] == "Central Park"
    assert response.json()["source"] == "OpenStreetMap Nominatim"
