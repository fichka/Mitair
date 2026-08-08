from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ParticleDetection, Scan, ScanComment
from app.services.demo_scenario import DEMO_SCENARIO
from app.services.school_safety import get_demo_school
from app.services.analysis import (
    ExplanationEngine,
    MockVisionAnalyzer,
    RiskScoringEngine,
    SourceInferenceEngine,
    render_overlay,
)
from app.services.context import build_environment_context
from app.services.storage import StorageService


logger = logging.getLogger(__name__)


async def seed_airguardian_demo_scenario() -> dict:
    """DEMO ONLY. Prepare the reproducible "smoke near school" judge scenario.

    Idempotent and safe to re-run. This does NOT write to the scans database:
    Mitair schools live in the DEMO_SCHOOLS registry (served by the schools
    router) and community reports are client-side / Supabase-synced, so there is
    no local table to seed here. Its job is to (1) verify the Green Valley School
    row exists, and (2) surface the canonical scenario — including the FIXED wind
    inputs that routers/incidents.py applies for the demo point — so the walkthrough
    (submit report -> impact -> School tab) reproduces a "Move Indoors" outcome
    without depending on live-weather variance.
    """
    school = get_demo_school(DEMO_SCENARIO["school_key"])
    if school is None:
        logger.warning(
            "[demo] Green Valley School (%s) is missing from the school registry.",
            DEMO_SCENARIO["school_key"],
        )
    else:
        logger.info(
            "[demo] Mitair smoke-near-school scenario ready: report %s at (%s, %s) -> %s; "
            "fixed wind %s km/h from %s deg (plume travels east toward the school).",
            DEMO_SCENARIO["report_id"],
            DEMO_SCENARIO["latitude"],
            DEMO_SCENARIO["longitude"],
            school["name"],
            DEMO_SCENARIO["wind_kph"],
            DEMO_SCENARIO["wind_direction_deg"],
        )
    return DEMO_SCENARIO


KYZYLORDA_CENTER = (44.8488, 65.4823)
SEED_POINTS = [
    ("Canal intake near school district", 44.8519, 65.4701, "groundwater"),
    ("Riverside volunteer filter", 44.8407, 65.4952, "river"),
    ("Suburban borehole checkpoint", 44.8604, 65.5202, "groundwater"),
    ("Stormwater outflow control", 44.8349, 65.4633, "reservoir"),
    ("Industrial edge test point", 44.8724, 65.5005, "lake"),
    ("Agricultural channel sample", 44.8183, 65.5511, "river"),
]


def _create_placeholder_image(target: Path, label: str) -> None:
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (900, 1200), "#0b1f33")
    draw = ImageDraw.Draw(image)
    draw.ellipse((110, 160, 790, 840), outline="#64d2ff", width=6)
    draw.text((100, 940), "Demo filter residue capture", fill="white")
    draw.text((100, 990), label, fill="#bee8ff")
    image.save(target, format="JPEG", quality=90)


async def seed_if_empty(
    session: AsyncSession,
    uploads_dir: Path,
    overlays_dir: Path,
    storage: StorageService,
) -> None:
    existing = await session.scalar(select(Scan.id).limit(1))
    if existing:
        return

    analyzer = MockVisionAnalyzer()
    scorer = RiskScoringEngine()
    inferencer = SourceInferenceEngine()
    explainer = ExplanationEngine()

    for index, (title, lat, lng, water_source_type) in enumerate(SEED_POINTS):
        sampled_at = datetime.now(timezone.utc) - timedelta(days=index * 3 + 1)
        image_name = f"seed-{index + 1}.jpg"
        overlay_name = f"seed-{index + 1}-overlay.jpg"
        image_path = uploads_dir / image_name
        overlay_path = overlays_dir / overlay_name
        _create_placeholder_image(image_path, title)
        image_bytes = image_path.read_bytes()
        image_rel_path = f"uploads/{image_name}"
        overlay_rel_path = f"overlays/{overlay_name}"
        await storage.save_bytes(image_rel_path, image_bytes, "image/jpeg")
        context = await build_environment_context(
            latitude=lat,
            longitude=lng,
            sampled_at=sampled_at,
            water_source_type=water_source_type,
        )
        analysis = analyzer.analyze(
            image_bytes=image_bytes,
            latitude=lat,
            longitude=lng,
            water_source_type=water_source_type,
            note=title,
        )
        scoring = scorer.score(
            detections=analysis.detections,
            weather_context=context["weather_context"],
            nearby_objects=context["nearby_objects"],
            local_history=[],
            water_source_type=water_source_type,
            has_image=True,
        )
        inferred = inferencer.infer(
            nearby_objects=context["nearby_objects"],
            territory_type=context["territory_type"],
            risk_score=scoring["risk_score"],
            weather_context=context["weather_context"],
        )
        narrative = explainer.explain(
            danger_level=scoring["danger_level"],
            risk_score=scoring["risk_score"],
            source_type=inferred["source_type"],
            weather_context=context["weather_context"],
            particle_count=analysis.particle_count,
            has_image=True,
        )
        render_overlay(
            source_path=image_path,
            output_path=overlay_path,
            detections=analysis.detections,
            risk_score=scoring["risk_score"],
            location_label=title,
        )
        await storage.save_file(overlay_rel_path, overlay_path, "image/jpeg")
        scan = Scan(
            id=str(uuid4()),
            title=title,
            collector_name="Seed Volunteer",
            note="Seeded demo observation for the hackathon workflow.",
            water_source_type=water_source_type,
            location_method="manual",
            location_label=title,
            latitude=lat,
            longitude=lng,
            sampled_at=sampled_at,
            risk_score=scoring["risk_score"],
            danger_level=scoring["danger_level"],
            confidence=scoring["confidence"],
            source_type=inferred["source_type"],
            source_summary=inferred["source_summary"],
            explanation=narrative["explanation"],
            recommendations=narrative["recommendations"],
            score_breakdown=scoring["score_breakdown"],
            weather_context=context["weather_context"],
            nearby_objects=context["nearby_objects"],
            territory_type=context["territory_type"],
            image_path=image_rel_path,
            overlay_path=overlay_rel_path,
            particle_count=analysis.particle_count,
            analysis_mode=analysis.analysis_mode,
        )
        scan.comments.append(
            ScanComment(
                author_name="Local NGO",
                body="Useful baseline point for comparing later volunteer samples.",
                verdict="confirm",
            )
        )
        for detection in analysis.detections:
            scan.detections.append(ParticleDetection(**detection))
        session.add(scan)

    await session.commit()
