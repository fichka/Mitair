from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_model_evaluation_returns_real_report_numbers() -> None:
    response = client.get("/api/v1/air-quality/model-evaluation")
    assert response.status_code == 200
    payload = response.json()

    horizons = {h["horizon_hours"]: h for h in payload["horizons"]}
    assert set(horizons) == {1, 6, 12, 24}

    # Real numbers sourced from evaluation_metrics.json (winner test vs persistence baseline).
    h1 = horizons[1]
    assert h1["mae"] == 2.383
    assert h1["baseline_mae"] == 2.624
    assert abs(h1["improvement_pct"] - 9.19) < 0.05
    # Model beats the persistence baseline at every horizon.
    assert all(h["mae"] < h["baseline_mae"] for h in payload["horizons"])

    # Manifest passthrough.
    assert payload["model_manifest"]["horizons_hours"] == [1, 6, 12, 24]
