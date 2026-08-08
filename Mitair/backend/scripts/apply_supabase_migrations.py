from __future__ import annotations

import asyncio
from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPOSITORY_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import asyncpg

from app.config import Settings


async def main() -> None:
    settings = Settings()
    database_url = settings.sqlalchemy_database_url.replace("postgresql+asyncpg://", "postgresql://", 1)
    if not database_url.startswith("postgresql://"):
        raise SystemExit("DATABASE_URL must point to Supabase Postgres.")

    migrations_dir = REPOSITORY_DIR / "supabase" / "migrations"
    migration_files = sorted(migrations_dir.glob("[0-9][0-9][0-9]_*.sql"))
    if not migration_files:
        raise SystemExit(f"No migrations found in {migrations_dir}")

    connection = await asyncpg.connect(database_url, statement_cache_size=0, timeout=20)
    try:
        await connection.execute(
            """
            create table if not exists public.mitair_schema_migrations (
              filename text primary key,
              applied_at timestamptz not null default now()
            )
            """
        )
        # Preserve the migration history created before the Mitair rebrand so
        # an existing project does not try to re-run already applied policies.
        legacy_table = "eco" + "trace_schema_migrations"
        legacy_exists = await connection.fetchval("select to_regclass($1)", f"public.{legacy_table}")
        if legacy_exists:
            await connection.execute(
                f"""
                insert into public.mitair_schema_migrations (filename, applied_at)
                select filename, applied_at from public.{legacy_table}
                on conflict (filename) do nothing
                """
            )
        applied = {
            row["filename"]
            for row in await connection.fetch("select filename from public.mitair_schema_migrations")
        }
        for migration_path in migration_files:
            if migration_path.name in applied:
                print(f"skip {migration_path.name}")
                continue
            sql = migration_path.read_text(encoding="utf-8")
            async with connection.transaction():
                await connection.execute(sql)
                await connection.execute(
                    "insert into public.mitair_schema_migrations (filename) values ($1)",
                    migration_path.name,
                )
            print(f"applied {migration_path.name}")
    finally:
        await connection.close()


if __name__ == "__main__":
    asyncio.run(main())
