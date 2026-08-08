import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.security import ApiProtectionMiddleware, FixedWindowRateLimiter
from app.services.storage import LocalStorageService


class ApiKeyEdgeTests(unittest.TestCase):
    """Edge cases not covered by the happy-path tests in test_validation_paths.py."""

    def _make_app(self, settings: Settings) -> FastAPI:
        app = FastAPI()

        @app.post("/api/v1/scans")
        async def protected_route() -> dict[str, bool]:
            return {"ok": True}

        with patch("app.security.get_settings", return_value=settings):
            app.add_middleware(ApiProtectionMiddleware)
        return app

    def test_protected_write_rejects_wrong_api_key(self) -> None:
        settings = Settings(public_api_key="correct-key", supabase_auth_required=False, upload_rate_limit=10)
        app = self._make_app(settings)

        with patch("app.security.get_settings", return_value=settings):
            with TestClient(app) as client:
                response = client.post(
                    "/api/v1/scans",
                    headers={"X-Mitair-Api-Key": "wrong-key"},
                )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Missing or invalid API key")

    def test_protected_write_does_not_require_key_when_no_key_configured(self) -> None:
        # When the operator has not provisioned an API key the middleware
        # must NOT block writes, otherwise local dev breaks.
        settings = Settings(public_api_key=None, supabase_auth_required=False, upload_rate_limit=10)
        app = self._make_app(settings)

        with patch("app.security.get_settings", return_value=settings):
            with TestClient(app) as client:
                response = client.post("/api/v1/scans")

        self.assertEqual(response.status_code, 200)

    def test_stateless_copilot_computation_stays_available_to_guests(self) -> None:
        settings = Settings(public_api_key="correct-key", supabase_auth_required=True)
        app = FastAPI()

        @app.post("/api/v1/air-quality/assistant")
        async def public_computation() -> dict[str, bool]:
            return {"ok": True}

        with patch("app.security.get_settings", return_value=settings):
            app.add_middleware(ApiProtectionMiddleware)
            with TestClient(app) as client:
                response = client.post("/api/v1/air-quality/assistant")

        self.assertEqual(response.status_code, 200)

    def test_rate_limiter_separates_buckets(self) -> None:
        limiter = FixedWindowRateLimiter()
        # exhaust upload bucket
        self.assertTrue(limiter.allow(key="ip", bucket="upload", limit=1, window_seconds=60))
        self.assertFalse(limiter.allow(key="ip", bucket="upload", limit=1, window_seconds=60))
        # write bucket is independent
        self.assertTrue(limiter.allow(key="ip", bucket="write", limit=1, window_seconds=60))
        # read bucket is independent
        self.assertTrue(limiter.allow(key="ip", bucket="read", limit=1, window_seconds=60))

    def test_rate_limiter_separates_keys(self) -> None:
        limiter = FixedWindowRateLimiter()
        self.assertTrue(limiter.allow(key="ip-a", bucket="upload", limit=1, window_seconds=60))
        self.assertFalse(limiter.allow(key="ip-a", bucket="upload", limit=1, window_seconds=60))
        # different client key, same bucket — must still pass
        self.assertTrue(limiter.allow(key="ip-b", bucket="upload", limit=1, window_seconds=60))


class LocalStorageEdgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_local_storage_public_url_handles_none(self) -> None:
        settings = Settings(base_url="https://api.example.com")
        storage = LocalStorageService(settings)
        self.assertIsNone(storage.public_url(None))
        self.assertIsNone(storage.public_url(""))

    async def test_local_storage_normalises_windows_separators(self) -> None:
        settings = Settings(base_url="https://api.example.com")
        storage = LocalStorageService(settings)
        self.assertEqual(
            storage.public_url("uploads\\nested\\file.jpg"),
            "https://api.example.com/media/uploads/nested/file.jpg",
        )

    async def test_local_storage_save_bytes_writes_file(self) -> None:
        with TemporaryDirectory() as tmp:
            settings = Settings(
                base_url="https://api.example.com",
                database_url=f"sqlite+aiosqlite:///{tmp}/test.db",
            )
            # Point data_dir at the temporary directory via monkey-patched
            # backend_dir. Settings.data_dir derives from backend_dir/'data'.
            with patch.object(Settings, "backend_dir", new=Path(tmp)):
                storage = LocalStorageService(settings)
                rel = await storage.save_bytes("uploads/a.bin", b"abc", "image/jpeg")
                self.assertEqual(rel, "uploads/a.bin")
                self.assertEqual((Path(tmp) / "data" / "uploads" / "a.bin").read_bytes(), b"abc")


if __name__ == "__main__":
    unittest.main()
