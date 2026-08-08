from functools import lru_cache
import json
import os
from pathlib import Path
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit, urlunsplit

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


# Promote pre-rebrand process variables so existing deployments continue to
# boot while operators migrate secrets to the MITAIR_* namespace.
_LEGACY_ENV_PREFIX = "ECO" + "TRACE_"
for _key, _value in tuple(os.environ.items()):
    if _key.startswith(_LEGACY_ENV_PREFIX):
        os.environ.setdefault(f"MITAIR_{_key[len(_LEGACY_ENV_PREFIX):]}", _value)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="MITAIR_",
        env_file=".env",
        extra="ignore",
    )

    app_name: str = "Mitair API"
    api_prefix: str = "/api/v1"
    base_url: str = "http://127.0.0.1:8000"
    database_url: str = "sqlite+aiosqlite:///./data/mitair.db"
    cors_origins: str | list[str] = Field(
        default_factory=lambda: [
            "http://localhost:8081",
            "http://127.0.0.1:8081",
            "http://localhost:4174",
            "http://127.0.0.1:4174",
        ]
    )
    default_map_provider: str = "osm"
    google_maps_api_key: str | None = None
    public_api_key: str | None = None
    rate_limit_window_seconds: int = 60
    read_rate_limit: int = 240
    write_rate_limit: int = 30
    upload_rate_limit: int = 10
    storage_provider: str = "local"
    supabase_url: str | None = None
    supabase_service_role_key: str | None = None
    supabase_auth_required: bool = False
    supabase_storage_bucket: str = "scan-media"
    weather_provider: str = "demo"
    object_context_provider: str = "demo"
    vision_provider: str = "mock"
    exposure_model_provider: str = "heuristic"
    demo_mode: bool = False
    yolo_inference_url: str | None = None
    yolo_api_key: str | None = None
    yolo_auth_scheme: str = "Bearer"
    yolo_timeout_seconds: float = 10.0
    yolo_max_retries: int = 2
    yolo_retry_backoff_seconds: float = 0.5
    explanation_provider: str = "rule"
    llm_api_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 12.0
    llm_max_retries: int = 2
    llm_retry_backoff_seconds: float = 0.6
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.5-flash"
    gemini_timeout_seconds: float = 20.0
    seed_on_startup: bool = True

    @property
    def backend_dir(self) -> Path:
        return Path(__file__).resolve().parent.parent

    @property
    def data_dir(self) -> Path:
        return self.backend_dir / "data"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def overlays_dir(self) -> Path:
        return self.data_dir / "overlays"

    @property
    def effective_database_url(self) -> str:
        return os.getenv("DATABASE_URL") or self.database_url

    @property
    def sqlalchemy_database_url(self) -> str:
        database_url = self._normalize_database_scheme(self.effective_database_url)
        database_url = self._remove_unsupported_database_query_params(database_url)
        return self._encode_database_credentials(database_url)

    @property
    def uses_transaction_pooler(self) -> bool:
        parsed = urlsplit(self.sqlalchemy_database_url)
        hostname = parsed.hostname or ""
        return parsed.port == 6543 or "pooler.supabase.com" in hostname

    @staticmethod
    def _normalize_database_scheme(database_url: str) -> str:
        if database_url.startswith("postgresql://"):
            return database_url.replace("postgresql://", "postgresql+asyncpg://", 1)
        if database_url.startswith("postgres://"):
            return database_url.replace("postgres://", "postgresql+asyncpg://", 1)
        return database_url

    @staticmethod
    def _encode_database_credentials(database_url: str) -> str:
        if not database_url.startswith("postgresql+asyncpg://"):
            return database_url
        parsed = urlsplit(database_url)
        if "@" not in parsed.netloc or ":" not in parsed.netloc.rsplit("@", 1)[0]:
            return database_url

        userinfo, hostinfo = parsed.netloc.rsplit("@", 1)
        username, password = userinfo.split(":", 1)
        encoded_userinfo = f"{quote(unquote(username), safe='')}:{quote(unquote(password), safe='')}"
        return urlunsplit((parsed.scheme, f"{encoded_userinfo}@{hostinfo}", parsed.path, parsed.query, parsed.fragment))

    @staticmethod
    def _remove_unsupported_database_query_params(database_url: str) -> str:
        if not database_url.startswith(("postgresql://", "postgres://", "postgresql+asyncpg://")):
            return database_url
        parsed = urlsplit(database_url)
        query_items = [(key, value) for key, value in parse_qsl(parsed.query, keep_blank_values=True) if key != "pgbouncer"]
        return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query_items), parsed.fragment))

    @property
    def cors_origin_list(self) -> list[str]:
        if isinstance(self.cors_origins, str):
            if self.cors_origins.strip().startswith("["):
                loaded = json.loads(self.cors_origins)
                if isinstance(loaded, list):
                    return [str(origin).strip() for origin in loaded if str(origin).strip()]
            return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
        return self.cors_origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
