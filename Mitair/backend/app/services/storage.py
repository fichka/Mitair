from __future__ import annotations

from pathlib import Path
import json
from typing import Protocol

import httpx

from app.config import Settings


class StorageService(Protocol):
    def public_url(self, relative_path: str | None) -> str | None: ...

    async def ensure_ready(self) -> None: ...

    async def save_bytes(self, relative_path: str, content: bytes, content_type: str) -> str: ...

    async def save_file(self, relative_path: str, source_path: Path, content_type: str) -> str: ...


class LocalStorageService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def public_url(self, relative_path: str | None) -> str | None:
        if not relative_path:
            return None
        normalized = relative_path.replace("\\", "/")
        return f"{self.settings.base_url}/media/{normalized}"

    async def ensure_ready(self) -> None:
        self.settings.uploads_dir.mkdir(parents=True, exist_ok=True)
        self.settings.overlays_dir.mkdir(parents=True, exist_ok=True)

    async def save_bytes(self, relative_path: str, content: bytes, content_type: str) -> str:
        del content_type
        target = self.settings.data_dir / relative_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
        return relative_path

    async def save_file(self, relative_path: str, source_path: Path, content_type: str) -> str:
        return await self.save_bytes(relative_path, source_path.read_bytes(), content_type)


class SupabaseStorageService:
    def __init__(self, settings: Settings):
        if not settings.supabase_url or not settings.supabase_service_role_key:
            raise ValueError("Supabase storage requires MITAIR_SUPABASE_URL and MITAIR_SUPABASE_SERVICE_ROLE_KEY")
        self.settings = settings
        self._local_fallback = LocalStorageService(settings)
        self._use_local_fallback = False
        self.base_url = settings.supabase_url.rstrip("/")
        self.bucket = settings.supabase_storage_bucket
        self.headers = {
            "Authorization": f"Bearer {settings.supabase_service_role_key}",
            "apikey": settings.supabase_service_role_key,
        }

    def public_url(self, relative_path: str | None) -> str | None:
        if not relative_path:
            return None
        if self._use_local_fallback:
            return self._local_fallback.public_url(relative_path)
        normalized = relative_path.replace("\\", "/")
        return f"{self.base_url}/storage/v1/object/public/{self.bucket}/{normalized}"

    async def ensure_ready(self) -> None:
        if self._use_local_fallback:
            await self._local_fallback.ensure_ready()
            return
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.get(f"{self.base_url}/storage/v1/bucket/{self.bucket}", headers=self.headers)
                if response.status_code == 200:
                    return
                missing_bucket = response.status_code == 404
                if not missing_bucket and response.status_code == 400:
                    try:
                        payload = response.json()
                    except json.JSONDecodeError:
                        payload = {}
                    missing_bucket = str(payload.get("message", "")).lower() == "bucket not found"
                if not missing_bucket:
                    response.raise_for_status()

                create_response = await client.post(
                    f"{self.base_url}/storage/v1/bucket",
                    headers={**self.headers, "Content-Type": "application/json"},
                    json={
                        "id": self.bucket,
                        "name": self.bucket,
                        "public": True,
                        "file_size_limit": 10 * 1024 * 1024,
                        "allowed_mime_types": ["image/jpeg", "image/png", "image/webp"],
                    },
                )
                create_response.raise_for_status()
        except httpx.HTTPError:
            self._use_local_fallback = True
            await self._local_fallback.ensure_ready()

    async def save_bytes(self, relative_path: str, content: bytes, content_type: str) -> str:
        if self._use_local_fallback:
            return await self._local_fallback.save_bytes(relative_path, content, content_type)
        normalized = relative_path.replace("\\", "/")
        url = f"{self.base_url}/storage/v1/object/{self.bucket}/{normalized}"
        headers = {
            **self.headers,
            "Content-Type": content_type,
            "x-upsert": "true",
        }
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.post(url, headers=headers, content=content)
            response.raise_for_status()
            return normalized
        except httpx.HTTPError:
            self._use_local_fallback = True
            return await self._local_fallback.save_bytes(relative_path, content, content_type)

    async def save_file(self, relative_path: str, source_path: Path, content_type: str) -> str:
        return await self.save_bytes(relative_path, source_path.read_bytes(), content_type)


def build_storage_service(settings: Settings) -> StorageService:
    if settings.storage_provider.lower() == "supabase":
        return SupabaseStorageService(settings)
    return LocalStorageService(settings)
