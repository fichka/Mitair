from app.config import Settings
from app.services.incident_vision import (
    MockIncidentVisionAnalyzer,
    YoloIncidentVisionAdapter,
    _build_incident_analyzer,
)


def test_classify_is_deterministic_for_identical_input() -> None:
    analyzer = MockIncidentVisionAnalyzer()
    first = analyzer.classify(image_bytes=b"same-photo-bytes", note="")
    second = analyzer.classify(image_bytes=b"same-photo-bytes", note="")
    assert first == second


def test_smoke_keyword_forces_smoke_with_high_confidence() -> None:
    analyzer = MockIncidentVisionAnalyzer()
    result = analyzer.classify(image_bytes=None, note="Thick smoke from a fire near the park")
    assert result.category == "Smoke"
    assert result.confidence > 0.5


def test_dust_keyword_forces_dust_with_high_confidence() -> None:
    analyzer = MockIncidentVisionAnalyzer()
    result = analyzer.classify(image_bytes=None, note="Construction dust blowing across the road")
    assert result.category == "Dust"
    assert result.confidence > 0.5


def test_no_keyword_yields_valid_category() -> None:
    analyzer = MockIncidentVisionAnalyzer()
    result = analyzer.classify(image_bytes=None, note="Something in the air")
    assert result.category in {"Smoke", "Dust", "Haze", "Other"}


def test_factory_falls_back_to_mock_without_yolo_provider() -> None:
    settings = Settings(vision_provider="mock")
    assert isinstance(_build_incident_analyzer(settings), MockIncidentVisionAnalyzer)


def test_factory_yolo_adapter_falls_back_without_image_or_url() -> None:
    settings = Settings(vision_provider="yolo")  # no yolo_inference_url
    analyzer = _build_incident_analyzer(settings)
    assert isinstance(analyzer, YoloIncidentVisionAdapter)
    result = analyzer.classify(image_bytes=None, note="smoke everywhere")
    assert result.category == "Smoke"
    assert result.confidence > 0.5


def test_yolo_adapter_parses_real_model_response(monkeypatch) -> None:
    settings = Settings(vision_provider="yolo", yolo_inference_url="http://model.local/classify")
    analyzer = YoloIncidentVisionAdapter(settings)

    class _Resp:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"category": "Dust", "confidence": 0.83, "visibility_score": 0.42}

    class _Client:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, *a, **k):
            return _Resp()

    monkeypatch.setattr("app.services.incident_vision.httpx.Client", _Client)
    result = analyzer.classify(image_bytes=b"real-jpeg-bytes", note="")
    assert result.category == "Dust"
    assert result.confidence == 0.83
    assert result.visibility_score == 0.42
