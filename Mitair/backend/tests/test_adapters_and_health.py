import unittest
from io import BytesIO
from importlib.util import find_spec
from urllib.parse import urlparse
from uuid import uuid4
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient
from PIL import Image

from app.config import get_settings
from app.routers import health as health_router
from app.services.analysis import LlmExplanationAdapter, SourceInferenceEngine, YoloVisionAdapter


def _jpeg_bytes() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (64, 64), "#114455").save(buffer, format="JPEG")
    return buffer.getvalue()


def _write_headers() -> dict[str, str]:
    api_key = get_settings().public_api_key
    return {"X-Mitair-Api-Key": api_key} if api_key else {}


class LlmAdapterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.settings = get_settings().model_copy(deep=True)
        self.settings.llm_api_url = "https://llm.example.test/v1/responses"
        self.settings.llm_api_key = "test-key"
        self.settings.llm_max_retries = 2
        self.settings.llm_retry_backoff_seconds = 0.01
        self.adapter = LlmExplanationAdapter(self.settings)

    def _call_explain(self) -> dict:
        return self.adapter.explain(
            danger_level="medium",
            risk_score=48,
            source_type="Industrial discharge",
            weather_context={"precipitation_mm": 12, "wind_speed_mps": 4},
            particle_count=9,
            has_image=True,
        )

    @patch("app.services.analysis.time.sleep")
    @patch("app.services.analysis.httpx.Client")
    def test_parses_structured_payload_from_choices_message_content_json(self, client_cls: MagicMock, _sleep: MagicMock) -> None:
        response = MagicMock()
        response.status_code = 200
        response.raise_for_status.return_value = None
        response.json.return_value = {
            "choices": [
                {
                    "message": {
                        "content": '{"explanation":"Structured output","recommendations":["a","b","c"]}'
                    }
                }
            ]
        }

        client = MagicMock()
        client.post.return_value = response
        client.__enter__.return_value = client
        client.__exit__.return_value = None
        client_cls.return_value = client

        result = self._call_explain()

        self.assertEqual(result["explanation"], "Structured output")
        self.assertEqual(result["recommendations"], ["a", "b", "c"])

    @patch("app.services.analysis.time.sleep")
    @patch("app.services.analysis.httpx.Client")
    def test_retries_on_server_error_then_succeeds(self, client_cls: MagicMock, sleep_mock: MagicMock) -> None:
        first = MagicMock()
        first.status_code = 503
        first.raise_for_status.side_effect = httpx.HTTPStatusError(
            "server err",
            request=httpx.Request("POST", self.settings.llm_api_url),
            response=httpx.Response(503),
        )

        second = MagicMock()
        second.status_code = 200
        second.raise_for_status.return_value = None
        second.json.return_value = {
            "output_json": {
                "explanation": "Recovered",
                "recommendations": ["r1", "r2", "r3"],
            }
        }

        client = MagicMock()
        client.post.side_effect = [first, second]
        client.__enter__.return_value = client
        client.__exit__.return_value = None
        client_cls.return_value = client

        result = self._call_explain()

        self.assertEqual(result["explanation"], "Recovered")
        self.assertEqual(client.post.call_count, 2)
        sleep_mock.assert_called_once()


class YoloAdapterTests(unittest.TestCase):
    @patch("app.services.analysis.time.sleep")
    @patch("app.services.analysis.httpx.Client")
    def test_retries_and_passes_auth_header(self, client_cls: MagicMock, sleep_mock: MagicMock) -> None:
        settings = get_settings().model_copy(deep=True)
        settings.yolo_inference_url = "https://yolo.example.test/infer"
        settings.yolo_api_key = "token"
        settings.yolo_auth_scheme = "Bearer"
        settings.yolo_max_retries = 2
        settings.yolo_retry_backoff_seconds = 0.01

        first = MagicMock()
        first.status_code = 502
        first.raise_for_status.side_effect = httpx.HTTPStatusError(
            "bad gateway",
            request=httpx.Request("POST", settings.yolo_inference_url),
            response=httpx.Response(502),
        )

        second = MagicMock()
        second.status_code = 200
        second.raise_for_status.return_value = None
        second.json.return_value = {
            "detections": [{"label": "microplastic", "confidence": 0.81, "x": 0.2, "y": 0.3, "width": 0.1, "height": 0.1}],
            "particle_count": 1,
            "image_width": 100,
            "image_height": 120,
        }

        client = MagicMock()
        client.post.side_effect = [first, second]
        client.__enter__.return_value = client
        client.__exit__.return_value = None
        client_cls.return_value = client

        adapter = YoloVisionAdapter(settings)
        result = adapter.analyze(
            image_bytes=b"fake-image",
            latitude=51.2,
            longitude=71.4,
            water_source_type="groundwater",
            note="sample",
        )

        self.assertEqual(result.analysis_mode, "yolo")
        self.assertEqual(result.particle_count, 1)
        self.assertEqual(client.post.call_count, 2)
        sleep_mock.assert_called_once()

        first_call_kwargs = client.post.call_args_list[0].kwargs
        self.assertEqual(first_call_kwargs["headers"]["Authorization"], "Bearer token")


class HealthRouterTests(unittest.IsolatedAsyncioTestCase):
    async def test_health_maps_provider_statuses(self) -> None:
        fake_settings = get_settings().model_copy(deep=True)
        fake_settings.weather_provider = "open-meteo"
        fake_settings.object_context_provider = "osm"
        fake_settings.vision_provider = "yolo"
        fake_settings.yolo_inference_url = "https://yolo.example.test/infer"
        fake_settings.explanation_provider = "llm"
        fake_settings.llm_api_url = "https://llm.example.test/v1"

        with patch.object(health_router, "settings", fake_settings):
            with patch.object(health_router, "_probe_http", new_callable=AsyncMock) as probe_mock:
                probe_mock.side_effect = [
                    {"status": "ok", "http_status": 200},
                    {"status": "degraded", "http_status": 503},
                    {"status": "ok", "http_status": 200},
                    {"status": "unreachable", "error": "timeout"},
                ]

                payload = await health_router.health()

        self.assertEqual(payload["status"], "degraded")
        self.assertEqual(payload["providers"]["weather"]["status"], "ok")
        self.assertEqual(payload["providers"]["osm"]["status"], "degraded")
        self.assertEqual(payload["providers"]["yolo"]["status"], "ok")
        self.assertEqual(payload["providers"]["llm"]["status"], "unreachable")
        self.assertEqual(probe_mock.await_count, 4)


class SourceInferenceRuleTests(unittest.TestCase):
    def test_landfill_rule_triggers_with_rainfall_and_distance_threshold(self) -> None:
        engine = SourceInferenceEngine()
        result = engine.infer(
            nearby_objects=[
                {"type": "Landfill runoff", "distance_m": 1300, "relevance": 0.8},
                {"type": "Industrial discharge", "distance_m": 900, "relevance": 0.7},
            ],
            territory_type="urban-edge",
            risk_score=72,
            weather_context={"precipitation_mm": 26.0},
        )
        self.assertEqual(result["source_type"], "Landfill runoff")
        self.assertIn("Rule trigger", result["source_summary"])

    def test_agricultural_rule_triggers_in_agri_zone(self) -> None:
        engine = SourceInferenceEngine()
        result = engine.infer(
            nearby_objects=[
                {"type": "Agricultural runoff", "distance_m": 850, "relevance": 0.76},
            ],
            territory_type="agricultural",
            risk_score=44,
            weather_context={"precipitation_mm": 5.0},
        )
        self.assertEqual(result["source_type"], "Agricultural runoff")
        self.assertIn("agricultural runoff", result["source_summary"].lower())

    def test_landfill_rule_does_not_trigger_below_rainfall_threshold(self) -> None:
        engine = SourceInferenceEngine()
        result = engine.infer(
            nearby_objects=[
                {"type": "Landfill runoff", "distance_m": 1500, "relevance": 0.81},
                {"type": "Industrial discharge", "distance_m": 600, "relevance": 0.9},
            ],
            territory_type="urban-edge",
            risk_score=61,
            weather_context={"precipitation_mm": 19.9},
        )
        self.assertEqual(result["source_type"], "Industrial discharge")

    def test_agricultural_rule_does_not_trigger_outside_distance_threshold(self) -> None:
        engine = SourceInferenceEngine()
        result = engine.infer(
            nearby_objects=[
                {"type": "Agricultural runoff", "distance_m": 1001, "relevance": 0.9},
                {"type": "Wastewater infrastructure", "distance_m": 400, "relevance": 0.75},
            ],
            territory_type="agricultural",
            risk_score=50,
            weather_context={"precipitation_mm": 9.0},
        )
        self.assertEqual(result["source_type"], "Wastewater infrastructure")


@unittest.skipIf(find_spec("aiosqlite") is None, "aiosqlite is required for API-level create_scan tests")
class CreateScanApiTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.main import app

        self.app = app
        self.write_headers = _write_headers()
        self._as_user("test-user")
        self.client = TestClient(app, raise_server_exceptions=True)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        self.client.__exit__(None, None, None)

    def _as_user(self, user_id: str | None) -> None:
        from app.auth_deps import get_required_user_id

        async def override_user_id() -> str:
            return user_id or "test-user"

        self.app.dependency_overrides[get_required_user_id] = override_user_id

    @patch("app.routers.scans.build_environment_context", new_callable=AsyncMock)
    @patch("app.routers.scans.analyzer")
    @patch("app.routers.scans.explainer")
    def test_create_scan_includes_confidence_pct(
        self,
        explainer_mock: MagicMock,
        analyzer_mock: MagicMock,
        context_mock: AsyncMock,
    ) -> None:
        context_mock.return_value = {
            "weather_context": {"precipitation_mm": 4.0, "wind_speed_mps": 2.1},
            "nearby_objects": [{"type": "Urban stormwater", "distance_m": 700, "relevance": 0.61}],
            "territory_type": "residential",
        }
        analyzer_mock.analyze.return_value = MagicMock(
            detections=[
                {
                    "label": "microplastic particle",
                    "confidence": 0.8,
                    "x": 0.2,
                    "y": 0.3,
                    "width": 0.1,
                    "height": 0.1,
                }
            ],
            particle_count=1,
            image_width=900,
            image_height=1200,
            analysis_mode="mock",
        )
        explainer_mock.explain.return_value = {
            "explanation": "ok",
            "recommendations": ["r1", "r2", "r3"],
        }

        response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Test",
                "collector_name": "QA",
                "note": "n",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "L1",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T10:00:00",
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertIn("confidence", payload)
        self.assertIn("confidence_pct", payload)
        self.assertAlmostEqual(payload["confidence_pct"], round(payload["confidence"] * 100, 1), places=1)

    @patch("app.routers.scans.build_environment_context", new_callable=AsyncMock)
    @patch("app.routers.scans.analyzer")
    @patch("app.routers.scans.explainer")
    def test_create_scan_stays_stable_when_adapters_fail_and_fallback_used(
        self,
        explainer_mock: MagicMock,
        analyzer_mock: MagicMock,
        context_mock: AsyncMock,
    ) -> None:
        context_mock.return_value = {
            "weather_context": {"precipitation_mm": 22.0, "wind_speed_mps": 5.4},
            "nearby_objects": [{"type": "Landfill runoff", "distance_m": 1200, "relevance": 0.83}],
            "territory_type": "urban-edge",
        }
        analyzer_mock.analyze.return_value = MagicMock(
            detections=[],
            particle_count=0,
            image_width=900,
            image_height=1200,
            analysis_mode="mock",
        )
        explainer_mock.explain.return_value = {
            "explanation": "fallback explanation",
            "recommendations": ["repeat sample", "control sample", "lab verify"],
        }

        response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Fallback",
                "collector_name": "QA",
                "note": "adapter outage",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "L2",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T10:05:00",
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["analysis_mode"], "mock")
        self.assertEqual(payload["explanation"], "fallback explanation")
        self.assertIn("confidence_pct", payload)

    @patch("app.routers.scans.build_environment_context", new_callable=AsyncMock)
    @patch("app.routers.scans.analyzer")
    @patch("app.routers.scans.explainer")
    def test_feed_and_heatmap_include_verdict_aggregation(
        self,
        explainer_mock: MagicMock,
        analyzer_mock: MagicMock,
        context_mock: AsyncMock,
    ) -> None:
        context_mock.return_value = {
            "weather_context": {"precipitation_mm": 12.0, "wind_speed_mps": 2.0},
            "nearby_objects": [{"type": "Urban stormwater", "distance_m": 500, "relevance": 0.7}],
            "territory_type": "residential",
        }
        analyzer_mock.analyze.return_value = MagicMock(
            detections=[],
            particle_count=0,
            image_width=900,
            image_height=1200,
            analysis_mode="mock",
        )
        explainer_mock.explain.return_value = {
            "explanation": "ok",
            "recommendations": ["r1", "r2", "r3"],
        }

        create_response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Verdict Aggregation Case",
                "collector_name": "QA",
                "note": "n",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "L3",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T10:10:00",
            },
        )
        self.assertEqual(create_response.status_code, 200)
        scan_id = create_response.json()["id"]

        comment_payloads = [
            {"author_name": "A", "body": "agree", "verdict": "confirm"},
            {"author_name": "B", "body": "agree too", "verdict": "confirm"},
            {"author_name": "C", "body": "no", "verdict": "reject"},
        ]
        for payload in comment_payloads:
            comment_response = self.client.post(
                f"/api/v1/scans/{scan_id}/comments",
                headers=self.write_headers,
                json=payload,
            )
            self.assertEqual(comment_response.status_code, 200)

        feed_response = self.client.get("/api/v1/feed")
        self.assertEqual(feed_response.status_code, 200)
        feed_items = feed_response.json()
        target_feed = next(item for item in feed_items if item["scan"]["id"] == scan_id)
        self.assertEqual(target_feed["confirm_count"], 2)
        self.assertEqual(target_feed["reject_count"], 1)
        self.assertEqual(target_feed["verdict_status"], "confirmed")

        heatmap_response = self.client.get("/api/v1/heatmap")
        self.assertEqual(heatmap_response.status_code, 200)
        heatmap_points = heatmap_response.json()
        target_point = next(item for item in heatmap_points if item["scan_id"] == scan_id)
        self.assertEqual(target_point["confirm_count"], 2)
        self.assertEqual(target_point["reject_count"], 1)
        self.assertEqual(target_point["verdict_status"], "confirmed")

    @patch("app.routers.scans.build_environment_context", new_callable=AsyncMock)
    @patch("app.routers.scans.analyzer")
    @patch("app.routers.scans.explainer")
    def test_authenticated_scan_history_is_scoped_to_current_user(
        self,
        explainer_mock: MagicMock,
        analyzer_mock: MagicMock,
        context_mock: AsyncMock,
    ) -> None:
        context_mock.return_value = {
            "weather_context": {"precipitation_mm": 7.0, "wind_speed_mps": 2.3},
            "nearby_objects": [{"type": "Urban stormwater", "distance_m": 500, "relevance": 0.7}],
            "territory_type": "residential",
        }
        analyzer_mock.analyze.return_value = MagicMock(
            detections=[],
            particle_count=0,
            image_width=900,
            image_height=1200,
            analysis_mode="mock",
        )
        explainer_mock.explain.return_value = {
            "explanation": "ok",
            "recommendations": ["r1", "r2", "r3"],
        }
        user_a = f"user-a-{uuid4()}"
        user_b = f"user-b-{uuid4()}"

        self._as_user(user_a)
        user_a_response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "User A private scan",
                "collector_name": "A",
                "note": "private a",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "A point",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T10:20:00",
            },
        )
        self.assertEqual(user_a_response.status_code, 200)
        user_a_scan_id = user_a_response.json()["id"]

        self._as_user(user_b)
        user_b_response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "User B private scan",
                "collector_name": "B",
                "note": "private b",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "B point",
                "latitude": "44.8588",
                "longitude": "65.4923",
                "sampled_at": "2026-05-16T10:25:00",
            },
        )
        self.assertEqual(user_b_response.status_code, 200)
        user_b_scan_id = user_b_response.json()["id"]

        user_b_list = self.client.get("/api/v1/scans").json()
        user_b_ids = {item["id"] for item in user_b_list}
        self.assertIn(user_b_scan_id, user_b_ids)
        self.assertNotIn(user_a_scan_id, user_b_ids)

        user_b_detail_for_a = self.client.get(f"/api/v1/scans/{user_a_scan_id}")
        self.assertEqual(user_b_detail_for_a.status_code, 404)

        user_b_feed = self.client.get("/api/v1/feed").json()
        user_b_feed_ids = {item["scan"]["id"] for item in user_b_feed}
        self.assertIn(user_b_scan_id, user_b_feed_ids)
        self.assertNotIn(user_a_scan_id, user_b_feed_ids)


@unittest.skipIf(find_spec("aiosqlite") is None, "aiosqlite is required for API workflow tests")
class EndToEndApiWorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.main import app

        self.app = app
        self.write_headers = _write_headers()
        from app.auth_deps import get_required_user_id

        async def override_user_id() -> str:
            return "test-user"

        self.app.dependency_overrides[get_required_user_id] = override_user_id
        self.client = TestClient(app, raise_server_exceptions=True)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        self.client.__exit__(None, None, None)

    def test_scan_image_comment_export_and_analytics_workflow(self) -> None:
        create_response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Full workflow sample",
                "collector_name": "QA",
                "note": "End-to-end workflow validation",
                "water_source_type": "river",
                "location_method": "manual",
                "location_label": "Workflow river point",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T11:00:00",
            },
            files={"image": ("sample.jpg", _jpeg_bytes(), "image/jpeg")},
        )

        self.assertEqual(create_response.status_code, 200)
        scan = create_response.json()
        scan_id = scan["id"]
        self.assertEqual(scan["title"], "Full workflow sample")
        self.assertGreater(scan["particle_count"], 0)
        self.assertTrue(scan["image_url"].endswith(".jpg"))
        self.assertTrue(scan["overlay_url"].endswith("-overlay.jpg"))
        self.assertGreater(len(scan["detections"]), 0)

        for media_url in [scan["image_url"], scan["overlay_url"]]:
            media_path = urlparse(media_url).path
            media_response = self.client.get(media_path)
            self.assertEqual(media_response.status_code, 200)
            self.assertTrue(media_response.headers["content-type"].startswith("image/"))

        detail_response = self.client.get(f"/api/v1/scans/{scan_id}")
        self.assertEqual(detail_response.status_code, 200)
        detail = detail_response.json()
        self.assertEqual(detail["id"], scan_id)
        self.assertEqual(detail["confidence_pct"], round(detail["confidence"] * 100, 1))

        comment_response = self.client.post(
            f"/api/v1/scans/{scan_id}/comments",
            headers=self.write_headers,
            json={"author_name": "QA reviewer", "body": "Looks consistent.", "verdict": "confirm"},
        )
        self.assertEqual(comment_response.status_code, 200)

        csv_response = self.client.get(f"/api/v1/scans/{scan_id}/export.csv")
        self.assertEqual(csv_response.status_code, 200)
        self.assertEqual(csv_response.headers["content-type"].split(";")[0], "text/csv")
        self.assertIn("Full workflow sample", csv_response.text)

        pdf_response = self.client.get(f"/api/v1/scans/{scan_id}/export.pdf")
        self.assertEqual(pdf_response.status_code, 200)
        self.assertEqual(pdf_response.headers["content-type"], "application/pdf")
        self.assertTrue(pdf_response.content.startswith(b"%PDF"))

        geojson_response = self.client.get("/api/v1/exports.geojson")
        self.assertEqual(geojson_response.status_code, 200)
        geojson = geojson_response.json()
        self.assertEqual(geojson["type"], "FeatureCollection")
        target_feature = next(item for item in geojson["features"] if item["properties"]["id"] == scan_id)
        self.assertEqual(target_feature["geometry"]["coordinates"], [scan["longitude"], scan["latitude"]])

        kml_response = self.client.get("/api/v1/exports.kml")
        self.assertEqual(kml_response.status_code, 200)
        self.assertEqual(kml_response.headers["content-type"], "application/vnd.google-earth.kml+xml")
        self.assertIn("<kml", kml_response.text)
        self.assertIn("Full workflow sample", kml_response.text)

        feed_response = self.client.get("/api/v1/feed")
        self.assertEqual(feed_response.status_code, 200)
        feed_item = next(item for item in feed_response.json() if item["scan"]["id"] == scan_id)
        self.assertEqual(feed_item["confirm_count"], 1)
        self.assertEqual(feed_item["verdict_status"], "confirmed")

        heatmap_response = self.client.get("/api/v1/heatmap")
        self.assertEqual(heatmap_response.status_code, 200)
        heatmap_point = next(item for item in heatmap_response.json() if item["scan_id"] == scan_id)
        self.assertEqual(heatmap_point["confirm_count"], 1)
        self.assertEqual(heatmap_point["verdict_status"], "confirmed")

    def test_delete_comment_and_scan_workflow(self) -> None:
        create_response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Moderation sample",
                "collector_name": "QA",
                "note": "Moderation validation",
                "water_source_type": "river",
                "location_method": "manual",
                "location_label": "Moderation point",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T12:00:00",
            },
        )
        self.assertEqual(create_response.status_code, 200)
        scan_id = create_response.json()["id"]

        comment_response = self.client.post(
            f"/api/v1/scans/{scan_id}/comments",
            headers=self.write_headers,
            json={"author_name": "Moderator", "body": "Remove later", "verdict": "note"},
        )
        self.assertEqual(comment_response.status_code, 200)
        comment_id = comment_response.json()["id"]

        delete_comment_response = self.client.delete(
            f"/api/v1/scans/{scan_id}/comments/{comment_id}",
            headers=self.write_headers,
        )
        self.assertEqual(delete_comment_response.status_code, 200)
        self.assertEqual(delete_comment_response.json()["status"], "deleted")

        delete_scan_response = self.client.delete(f"/api/v1/scans/{scan_id}", headers=self.write_headers)
        self.assertEqual(delete_scan_response.status_code, 200)
        self.assertEqual(delete_scan_response.json()["status"], "deleted")

        detail_response = self.client.get(f"/api/v1/scans/{scan_id}")
        self.assertEqual(detail_response.status_code, 404)


if __name__ == "__main__":
    unittest.main()
