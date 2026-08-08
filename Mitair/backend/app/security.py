from __future__ import annotations

import logging
import secrets
import time
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.config import get_settings

logger = logging.getLogger("mitair.api")

PUBLIC_COMPUTATION_PATHS = {
    "/air-quality/assistant",
    "/air-quality/exposure",
    "/air-quality/exposure/reduce",
}


def bearer_token_from_request(request: Request) -> str | None:
    auth_header = request.headers.get("authorization", "")
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    return token


async def resolve_supabase_user(request: Request) -> dict[str, Any] | None:
    if getattr(request.state, "supabase_user_resolved", False):
        return getattr(request.state, "supabase_user", None)

    request.state.supabase_user_resolved = True
    request.state.supabase_user = None

    settings = get_settings()
    if not (settings.supabase_url and settings.supabase_service_role_key):
        return None

    token = bearer_token_from_request(request)
    if not token:
        return None

    auth_url = f"{settings.supabase_url.rstrip('/')}/auth/v1/user"
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {token}",
    }
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            response = await client.get(auth_url, headers=headers)
    except httpx.HTTPError:
        return None
    if response.status_code != 200:
        return None

    user = response.json()
    request.state.supabase_user = user
    return user


class FixedWindowRateLimiter:
    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def allow(self, *, key: str, bucket: str, limit: int, window_seconds: int) -> bool:
        now = time.monotonic()
        hits = self._hits[(key, bucket)]
        while hits and now - hits[0] >= window_seconds:
            hits.popleft()
        if len(hits) >= limit:
            return False
        hits.append(now)
        return True


class ApiProtectionMiddleware(BaseHTTPMiddleware):
    def __init__(self, app) -> None:
        super().__init__(app)
        self.settings = get_settings()
        self.rate_limiter = FixedWindowRateLimiter()

    async def dispatch(self, request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        if not request.url.path.startswith(self.settings.api_prefix):
            return await call_next(request)

        client_key = self._client_key(request)
        bucket, limit = self._bucket_for(request)
        if not self.rate_limiter.allow(
            key=client_key,
            bucket=bucket,
            limit=limit,
            window_seconds=self.settings.rate_limit_window_seconds,
        ):
            return JSONResponse({"detail": "Rate limit exceeded"}, status_code=429)

        if self._requires_write_auth(request) and not await self._has_valid_write_auth(request):
            return JSONResponse({"detail": self._write_auth_error_detail()}, status_code=401)

        return await call_next(request)

    def _client_key(self, request: Request) -> str:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            return forwarded_for.split(",", 1)[0].strip()
        return request.client.host if request.client else "unknown"

    def _bucket_for(self, request: Request) -> tuple[str, int]:
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            if request.url.path == f"{self.settings.api_prefix}/scans":
                return "upload", self.settings.upload_rate_limit
            return "write", self.settings.write_rate_limit
        return "read", self.settings.read_rate_limit

    def _requires_write_auth(self, request: Request) -> bool:
        relative_path = request.url.path.removeprefix(self.settings.api_prefix)
        is_school_status = relative_path.startswith("/schools/") and relative_path.endswith("/status")
        if relative_path in PUBLIC_COMPUTATION_PATHS or is_school_status:
            return False
        return bool(
            (self.settings.public_api_key or self.settings.supabase_auth_required)
            and request.method in {"POST", "PUT", "PATCH", "DELETE"}
        )

    async def _has_valid_write_auth(self, request: Request) -> bool:
        return self._has_valid_api_key(request) or await self._has_valid_supabase_token(request)

    def _write_auth_error_detail(self) -> str:
        if self.settings.public_api_key and not self.settings.supabase_auth_required:
            return "Missing or invalid API key"
        if self.settings.supabase_auth_required and not self.settings.public_api_key:
            return "Missing or invalid Supabase token"
        return "Missing or invalid write credentials"

    def _has_valid_api_key(self, request: Request) -> bool:
        configured_key = self.settings.public_api_key
        legacy_header = "x-" + "eco" + "trace-api-key"
        provided_key = request.headers.get("x-mitair-api-key") or request.headers.get(legacy_header)
        return bool(configured_key and provided_key and secrets.compare_digest(provided_key, configured_key))

    async def _has_valid_supabase_token(self, request: Request) -> bool:
        return await resolve_supabase_user(request) is not None


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        started_at = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        logger.info(
            "request_completed",
            extra={
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response
