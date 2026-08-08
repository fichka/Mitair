from fastapi.testclient import TestClient

from app.main import app
from app.services.exposure import (
    ExposureScore,
    ExposureSource,
    HeuristicExposureModel,
    combine_reductions,
    recommend_reductions,
)
from app.services.global_air import global_air_service


client = TestClient(app)


def test_exposure_endpoint_contract_without_network(monkeypatch) -> None:
    async def fake_point_detail(latitude: float, longitude: float):
        return {
            "latitude": latitude,
            "longitude": longitude,
            "current": {"aqi": 80, "pm25": 32.0},
            "hourly": [],
            "data_quality": {"kind": "Estimated"},
        }

    monkeypatch.setattr(global_air_service, "point_detail", fake_point_detail)

    response = client.post(
        "/api/v1/air-quality/exposure",
        json={
            "health_tags": ["general"],
            "activities": [
                {"label": "Commute to school", "activity_type": "commute", "duration_minutes": 25, "latitude": 43.25, "longitude": 76.9},
                {"label": "Evening walk", "activity_type": "walk", "duration_minutes": 40, "latitude": 43.24, "longitude": 76.91},
                {"label": "Commute home", "activity_type": "commute", "duration_minutes": 25, "latitude": 43.25, "longitude": 76.9},
            ],
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert 0 <= payload["score_0_100"] <= 100
    assert payload["level"] in {"Low", "Medium", "High", "Very High"}
    total_share = sum(source["share_pct"] for source in payload["sources"])
    assert 99.0 <= total_share <= 101.0


def test_high_duration_commute_dominates_breakdown() -> None:
    model = HeuristicExposureModel()
    score = model.score(
        profile={"health_tags": ["general"]},
        activities=[
            {"label": "Long commute", "activity_type": "commute", "duration_minutes": 90, "transport_speed_kph": 10},
            {"label": "Short walk", "activity_type": "walk", "duration_minutes": 10},
        ],
        forecast_pm25={"0": 40.0, "1": 40.0},
    )
    assert score.sources[0].label == "Long commute"
    assert score.sources[0].share_pct > score.sources[1].share_pct


def test_child_health_tag_raises_score_vs_general() -> None:
    model = HeuristicExposureModel()
    activities = [{"label": "Walk", "activity_type": "walk", "duration_minutes": 60}]
    forecast_pm25 = {"0": 40.0}

    general_score = model.score(profile={"health_tags": ["general"]}, activities=activities, forecast_pm25=forecast_pm25)
    child_score = model.score(profile={"health_tags": ["child"]}, activities=activities, forecast_pm25=forecast_pm25)

    assert child_score.score_0_100 > general_score.score_0_100


def test_reroute_reduction_matches_halved_exposure() -> None:
    score = ExposureScore(
        score_0_100=60,
        level="High",
        sources=[ExposureSource(label="Commute", share_pct=100.0, pm25_dose=20.0)],
    )
    route_options = [
        {"label": "Fastest", "exposure_score": 40.0},
        {"label": "Cleanest", "exposure_score": 20.0},
    ]

    suggestions = recommend_reductions(score, activities=[], forecast_pm25_by_hour={}, route_options=route_options)

    reroute = next(item for item in suggestions if item["kind"] == "reroute")
    assert reroute["estimated_reduction_pct"] == 50.0
    assert "Cleanest" in reroute["action"]


def test_total_reduction_applies_diminishing_returns() -> None:
    # Two 50% actions must not naively sum to 100%.
    assert combine_reductions([50.0, 50.0]) == 75.0
    assert combine_reductions([50.0, 20.0]) < 70.0


def test_exposure_reduce_endpoint_contract_without_network(monkeypatch) -> None:
    descending_hourly = [{"pm25": pm} for pm in (40.0, 34.0, 28.0, 22.0, 18.0, 16.0)]

    async def fake_point_detail(latitude: float, longitude: float):
        return {
            "latitude": latitude,
            "longitude": longitude,
            "current": {"aqi": 90, "pm25": 40.0},
            "hourly": descending_hourly,
            "data_quality": {"kind": "Estimated"},
        }

    async def fake_routes(start_latitude, start_longitude, end_latitude, end_longitude, mode):
        return {
            "source": "test",
            "mode": mode,
            "routes": [
                {"id": "route-1", "label": "Fastest", "exposure_score": 40.0},
                {"id": "route-2", "label": "Cleanest", "exposure_score": 20.0},
            ],
        }

    monkeypatch.setattr(global_air_service, "point_detail", fake_point_detail)
    monkeypatch.setattr(global_air_service, "routes", fake_routes)

    response = client.post(
        "/api/v1/air-quality/exposure/reduce",
        json={
            "health_tags": ["general"],
            "activities": [
                {"label": "Commute to school", "activity_type": "commute", "duration_minutes": 30, "latitude": 43.25, "longitude": 76.9},
                {"label": "Commute home", "activity_type": "commute", "duration_minutes": 30, "latitude": 43.24, "longitude": 76.91},
            ],
        },
    )
    assert response.status_code == 200
    payload = response.json()

    kinds = {item["kind"] for item in payload["suggestions"]}
    assert "reroute" in kinds
    assert "delay" in kinds

    individual_sum = sum(item["estimated_reduction_pct"] for item in payload["suggestions"])
    assert payload["total_estimated_reduction_pct"] < individual_sum
