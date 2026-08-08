from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.config import get_settings
from app.db import Base, engine, SessionLocal
from app.routers.health import router as health_router
from app.routers.air_quality import router as air_quality_router
from app.routers.incidents import router as incidents_router
from app.routers.schools import router as schools_router
from app.routers.scans import router as scans_router
from app.routers.scans import utility_router
from app.security import ApiProtectionMiddleware, RequestLoggingMiddleware
from app.services.seed import seed_airguardian_demo_scenario, seed_if_empty
from app.services.storage import build_storage_service


settings = get_settings()
storage = build_storage_service(settings)
settings.data_dir.mkdir(parents=True, exist_ok=True)
settings.uploads_dir.mkdir(parents=True, exist_ok=True)
settings.overlays_dir.mkdir(parents=True, exist_ok=True)


async def _ensure_scan_user_id_column(connection) -> None:
    dialect = connection.dialect.name
    if dialect == "sqlite":
        columns = await connection.execute(text("PRAGMA table_info(scans)"))
        if "user_id" not in {row[1] for row in columns.fetchall()}:
            await connection.execute(text("ALTER TABLE scans ADD COLUMN user_id VARCHAR(64)"))
        await connection.execute(text("CREATE INDEX IF NOT EXISTS ix_scans_user_id ON scans (user_id)"))
        return

    if dialect == "postgresql":
        await connection.execute(text("ALTER TABLE scans ADD COLUMN IF NOT EXISTS user_id VARCHAR(64)"))
        await connection.execute(text("CREATE INDEX IF NOT EXISTS ix_scans_user_id ON scans (user_id)"))
        return


async def _ensure_utc_datetime_columns(connection) -> None:
    if connection.dialect.name != "postgresql":
        return
    await connection.execute(
        text(
            "alter table scans alter column sampled_at type timestamptz "
            "using sampled_at at time zone 'UTC'"
        )
    )
    await connection.execute(
        text(
            "alter table scans alter column created_at type timestamptz "
            "using created_at at time zone 'UTC'"
        )
    )
    await connection.execute(
        text(
            "alter table scan_comments alter column created_at type timestamptz "
            "using created_at at time zone 'UTC'"
        )
    )

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.uploads_dir.mkdir(parents=True, exist_ok=True)
    settings.overlays_dir.mkdir(parents=True, exist_ok=True)
    await storage.ensure_ready()
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
        await _ensure_scan_user_id_column(connection)
        await _ensure_utc_datetime_columns(connection)
    if settings.seed_on_startup:
        async with SessionLocal() as session:
            await seed_if_empty(session, settings.uploads_dir, settings.overlays_dir, storage)
        await seed_airguardian_demo_scenario()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)
app.add_middleware(ApiProtectionMiddleware)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/media/uploads", StaticFiles(directory=settings.uploads_dir), name="uploads")
app.mount("/media/overlays", StaticFiles(directory=settings.overlays_dir), name="overlays")

app.include_router(health_router)
app.include_router(air_quality_router, prefix=settings.api_prefix)
app.include_router(incidents_router, prefix=settings.api_prefix)
app.include_router(schools_router, prefix=settings.api_prefix)
app.include_router(scans_router, prefix=settings.api_prefix)
app.include_router(utility_router, prefix=settings.api_prefix)


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": "Mitair API is running"}


@app.get("/privacy")
async def privacy() -> dict[str, object]:
    return {
        "product": "Mitair",
        "scope": "Environmental safety guidance using measured, estimated and forecast air-quality data; not medical diagnosis.",
        "collected_data": [
            "account name and authentication identifiers when a user signs in",
            "private saved places and alert preferences",
            "optional health-sensitivity preferences used for guidance",
            "community reports, approximate coordinates, notes, and optional media",
        ],
        "usage": "Data is used to personalize environmental guidance, monitor selected places, deliver alerts, and verify community incidents.",
        "retention": "Authenticated users can request account deletion; deployment operators must configure retention for reports and media.",
        "sharing": "Public community views may show report content and approximate incident locations, never a private saved home address.",
        "contact": "Configure an operator contact before public production launch.",
    }
