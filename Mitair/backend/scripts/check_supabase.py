from __future__ import annotations

import asyncio
from pathlib import Path
import sys
from uuid import uuid4

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.config import Settings
from app.services.storage import SupabaseStorageService


async def main() -> None:
    settings = Settings()
    database_url = settings.sqlalchemy_database_url
    if not database_url.startswith("postgresql+asyncpg://"):
        raise SystemExit("DATABASE_URL or MITAIR_DATABASE_URL must point to Supabase Postgres.")
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise SystemExit("MITAIR_SUPABASE_URL and MITAIR_SUPABASE_SERVICE_ROLE_KEY are required.")

    engine_options = {"pool_pre_ping": True}
    if settings.uses_transaction_pooler:
        engine_options["poolclass"] = NullPool
        engine_options["connect_args"] = {
            "prepared_statement_cache_size": 0,
            "statement_cache_size": 0,
            "prepared_statement_name_func": lambda: f"__asyncpg_{uuid4()}__",
        }

    engine = create_async_engine(database_url, **engine_options)
    async with engine.connect() as connection:
        result = await connection.execute(text("select 1"))
        if result.scalar_one() != 1:
            raise SystemExit("Database probe failed.")
        required_tables = (
            "air_quality_stations",
            "airguardian_profiles",
            "airguardian_exposure_snapshots",
            "airguardian_schools",
            "airguardian_school_notifications",
        )
        table_result = await connection.execute(
            text(
                "select table_name from information_schema.tables "
                "where table_schema = 'public' and table_name = any(:table_names)"
            ),
            {"table_names": list(required_tables)},
        )
        existing_tables = set(table_result.scalars())
        missing_tables = sorted(set(required_tables) - existing_tables)
        if missing_tables:
            raise SystemExit(
                "Supabase is reachable, but migrations 001-006 are incomplete. "
                f"Missing tables: {', '.join(missing_tables)}"
            )
    await engine.dispose()

    storage = SupabaseStorageService(settings)
    await storage.ensure_ready()
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.get(
            f"{storage.base_url}/storage/v1/bucket/{storage.bucket}",
            headers=storage.headers,
        )
        response.raise_for_status()

    print("Supabase database and storage checks passed.")


if __name__ == "__main__":
    asyncio.run(main())
