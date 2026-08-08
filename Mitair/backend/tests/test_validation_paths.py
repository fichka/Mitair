import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.security import FixedWindowRateLimiter
from app.schemas import CommentIn
from app.services.storage import LocalStorageService, SupabaseStorageService
from app.validation import parse_danger_level, parse_iso_datetime, validate_coordinates


def _write_headers() -> dict[str, str]:
    api_key = get_settings().public_api_key
    return {"X-Mitair-Api-Key": api_key} if api_key else {}


class ValidationPathTests(unittest.TestCase):
    def test_parse_iso_datetime_rejects_invalid_value(self) -> None:
        with self.assertRaises(HTTPException) as context:
            parse_iso_datetime("not-a-date", "sampled_at")
        self.assertEqual(context.exception.status_code, 422)
        self.assertIn("Invalid sampled_at", str(context.exception.detail))

    def test_validate_coordinates_rejects_out_of_range_latitude(self) -> None:
        with self.assertRaises(HTTPException) as context:
            validate_coordinates(91.0, 30.0)
        self.assertEqual(context.exception.status_code, 422)

    def test_validate_coordinates_rejects_out_of_range_longitude(self) -> None:
        with self.assertRaises(HTTPException) as context:
            validate_coordinates(44.8, 181.0)
        self.assertEqual(context.exception.status_code, 422)

    def test_parse_danger_level_rejects_unknown_value(self) -> None:
        with self.assertRaises(HTTPException) as context:
            parse_danger_level("critical")
        self.assertEqual(context.exception.status_code, 422)

    def test_parse_danger_level_normalizes_valid_value(self) -> None:
        self.assertEqual(parse_danger_level(" HIGH "), "high")

    def test_comment_schema_rejects_invalid_verdict(self) -> None:
        with self.assertRaises(ValidationError):
            CommentIn(author_name="NGO", body="Review", verdict="unknown")

    def test_comment_schema_rejects_empty_author(self) -> None:
        with self.assertRaises(ValidationError):
            CommentIn(author_name="", body="Review", verdict="note")


class SettingsParsingTests(unittest.TestCase):
    def test_cors_origin_list_accepts_comma_separated_env_value(self) -> None:
        settings = Settings(cors_origins="https://app.example.com, https://admin.example.com")

        self.assertEqual(
            settings.cors_origin_list,
            ["https://app.example.com", "https://admin.example.com"],
        )

    def test_sqlalchemy_database_url_normalizes_supabase_postgres_scheme(self) -> None:
        settings = Settings(database_url="postgresql://postgres:secret@db.example.supabase.co:5432/postgres")

        self.assertEqual(
            settings.sqlalchemy_database_url,
            "postgresql+asyncpg://postgres:secret@db.example.supabase.co:5432/postgres",
        )

    def test_sqlalchemy_database_url_encodes_reserved_password_characters(self) -> None:
        settings = Settings(database_url="postgresql://postgres:p@ss%word!@db.example.supabase.co:5432/postgres")

        self.assertEqual(
            settings.sqlalchemy_database_url,
            "postgresql+asyncpg://postgres:p%40ss%25word%21@db.example.supabase.co:5432/postgres",
        )

    def test_sqlalchemy_database_url_keeps_asyncpg_scheme(self) -> None:
        settings = Settings(database_url="postgresql+asyncpg://postgres:secret@db.example.supabase.co:5432/postgres")

        self.assertEqual(
            settings.sqlalchemy_database_url,
            "postgresql+asyncpg://postgres:secret@db.example.supabase.co:5432/postgres",
        )

    @patch.dict("os.environ", {"DATABASE_URL": "postgresql://postgres:secret@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres?pgbouncer=true"})
    def test_sqlalchemy_database_url_uses_plain_database_url_env_and_strips_pgbouncer_param(self) -> None:
        settings = Settings(database_url="sqlite+aiosqlite:///./data/mitair.db")

        self.assertEqual(
            settings.sqlalchemy_database_url,
            "postgresql+asyncpg://postgres:secret@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres",
        )
        self.assertTrue(settings.uses_transaction_pooler)

    def test_direct_supabase_url_is_not_treated_as_transaction_pooler(self) -> None:
        settings = Settings(database_url="postgresql://postgres:secret@db.example.supabase.co:5432/postgres")

        self.assertFalse(settings.uses_transaction_pooler)


class StorageServiceTests(unittest.IsolatedAsyncioTestCase):
    def test_local_storage_builds_backend_media_url(self) -> None:
        settings = Settings(base_url="https://api.example.com")
        storage = LocalStorageService(settings)

        self.assertEqual(
            storage.public_url("uploads/sample.jpg"),
            "https://api.example.com/media/uploads/sample.jpg",
        )

    @patch("app.services.storage.httpx.AsyncClient")
    async def test_supabase_storage_uploads_with_service_role_headers(self, client_cls) -> None:
        settings = Settings(
            storage_provider="supabase",
            supabase_url="https://project.supabase.co",
            supabase_service_role_key="service-role",
            supabase_storage_bucket="scan-media",
        )
        response = MagicMock()
        response.raise_for_status.return_value = None

        client = AsyncMock()
        client.post.return_value = response
        client.__aenter__.return_value = client
        client.__aexit__.return_value = None
        client_cls.return_value = client

        storage = SupabaseStorageService(settings)
        saved_path = await storage.save_bytes("uploads/sample.jpg", b"image-bytes", "image/jpeg")

        self.assertEqual(saved_path, "uploads/sample.jpg")
        client.post.assert_awaited_once()
        _, kwargs = client.post.call_args
        self.assertEqual(
            client.post.call_args.args[0],
            "https://project.supabase.co/storage/v1/object/scan-media/uploads/sample.jpg",
        )
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer service-role")
        self.assertEqual(kwargs["headers"]["apikey"], "service-role")
        self.assertEqual(kwargs["headers"]["Content-Type"], "image/jpeg")

    @patch("app.services.storage.httpx.AsyncClient")
    async def test_supabase_storage_ensure_ready_creates_missing_public_bucket(self, client_cls) -> None:
        settings = Settings(
            storage_provider="supabase",
            supabase_url="https://project.supabase.co",
            supabase_service_role_key="service-role",
            supabase_storage_bucket="scan-media",
        )
        get_response = MagicMock()
        get_response.status_code = 404
        create_response = MagicMock()
        create_response.raise_for_status.return_value = None

        client = AsyncMock()
        client.get.return_value = get_response
        client.post.return_value = create_response
        client.__aenter__.return_value = client
        client.__aexit__.return_value = None
        client_cls.return_value = client

        storage = SupabaseStorageService(settings)
        await storage.ensure_ready()

        client.get.assert_awaited_once_with(
            "https://project.supabase.co/storage/v1/bucket/scan-media",
            headers=storage.headers,
        )
        client.post.assert_awaited_once()
        _, kwargs = client.post.call_args
        self.assertEqual(client.post.call_args.args[0], "https://project.supabase.co/storage/v1/bucket")
        self.assertTrue(kwargs["json"]["public"])
        self.assertEqual(kwargs["json"]["file_size_limit"], 10 * 1024 * 1024)

    def test_cors_origin_list_accepts_json_env_value(self) -> None:
        settings = Settings(cors_origins='["https://app.example.com", "https://admin.example.com"]')

        self.assertEqual(
            settings.cors_origin_list,
            ["https://app.example.com", "https://admin.example.com"],
        )


class SecurityTests(unittest.TestCase):
    def test_rate_limiter_rejects_after_limit_within_window(self) -> None:
        limiter = FixedWindowRateLimiter()

        self.assertTrue(limiter.allow(key="client", bucket="upload", limit=2, window_seconds=60))
        self.assertTrue(limiter.allow(key="client", bucket="upload", limit=2, window_seconds=60))
        self.assertFalse(limiter.allow(key="client", bucket="upload", limit=2, window_seconds=60))

    def test_protected_write_requires_api_key_when_configured(self) -> None:
        from app.security import ApiProtectionMiddleware

        test_settings = Settings(
            public_api_key="test-public-key",
            read_rate_limit=10,
            write_rate_limit=10,
            upload_rate_limit=10,
        )
        app = FastAPI()

        @app.post("/api/v1/scans")
        async def protected_route() -> dict[str, bool]:
            return {"ok": True}

        with patch("app.security.get_settings", return_value=test_settings):
            app.add_middleware(ApiProtectionMiddleware)
            with TestClient(app) as client:
                missing_key_response = client.post("/api/v1/scans")
                valid_key_response = client.post(
                    "/api/v1/scans",
                    headers={"X-Mitair-Api-Key": "test-public-key"},
                )

        self.assertEqual(missing_key_response.status_code, 401)
        self.assertEqual(valid_key_response.status_code, 200)

    def test_read_routes_do_not_require_api_key(self) -> None:
        from app.security import ApiProtectionMiddleware

        test_settings = Settings(public_api_key="test-public-key")
        app = FastAPI()

        @app.get("/api/v1/dashboard")
        async def public_read_route() -> dict[str, bool]:
            return {"ok": True}

        with patch("app.security.get_settings", return_value=test_settings):
            app.add_middleware(ApiProtectionMiddleware)
            with TestClient(app) as client:
                response = client.get("/api/v1/dashboard")

        self.assertEqual(response.status_code, 200)


class ReliabilityApiTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.main import app
        from app.auth_deps import get_required_user_id

        self.app = app
        self.write_headers = _write_headers()
        async def override_user_id() -> str:
            return "test-user"

        self.app.dependency_overrides[get_required_user_id] = override_user_id
        self.client = TestClient(app, raise_server_exceptions=True)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.app.dependency_overrides.clear()
        self.client.__exit__(None, None, None)

    def test_database_file_is_not_exposed_as_static_media(self) -> None:
        response = self.client.get("/media/mitair.db")

        self.assertEqual(response.status_code, 404)

    def test_scan_list_rejects_unbounded_limit(self) -> None:
        response = self.client.get("/api/v1/scans?limit=10000")

        self.assertEqual(response.status_code, 422)
        self.assertIn("limit must be between", response.json()["detail"])

    def test_map_config_does_not_expose_google_maps_key(self) -> None:
        from app.routers import scans as scans_router

        fake_settings = scans_router.settings.model_copy(deep=True)
        fake_settings.google_maps_api_key = "secret-key"

        with patch.object(scans_router, "settings", fake_settings):
            response = self.client.get("/api/v1/maps/config")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["google_maps_enabled"])
        self.assertNotIn("google_maps_api_key", payload)

    def test_create_scan_rejects_invalid_image_bytes_before_persisting(self) -> None:
        response = self.client.post(
            "/api/v1/scans",
            headers=self.write_headers,
            data={
                "title": "Invalid image",
                "collector_name": "QA",
                "note": "bad bytes",
                "water_source_type": "groundwater",
                "location_method": "manual",
                "location_label": "L1",
                "latitude": "44.8488",
                "longitude": "65.4823",
                "sampled_at": "2026-05-16T10:00:00",
            },
            files={"image": ("sample.jpg", b"not-an-image", "image/jpeg")},
        )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["detail"], "Uploaded file is not a valid image")

    def test_privacy_route_states_mitair_scope(self) -> None:
        response = self.client.get("/privacy")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["product"], "Mitair")
        self.assertIn("not medical diagnosis", payload["scope"])

    def test_request_logging_middleware_emits_safe_request_summary(self) -> None:
        with self.assertLogs("mitair.api", level="INFO") as logs:
            response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(any("request_completed" in item for item in logs.output))


if __name__ == "__main__":
    unittest.main()
