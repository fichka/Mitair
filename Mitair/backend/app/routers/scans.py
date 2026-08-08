from __future__ import annotations

import csv
import io
from collections import defaultdict
from html import escape
from pathlib import Path
from uuid import uuid4

from PIL import Image, UnidentifiedImageError
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth_deps import get_required_user_id
from app.config import get_settings
from app.db import get_session
from app.models import ParticleDetection, Scan, ScanComment
from app.schemas import (
    CommentIn,
    CommentOut,
    DashboardOut,
    DetectionOut,
    FeedItemOut,
    HeatPointOut,
    MapConfigOut,
    ScanDetail,
    ScanSummary,
    TimelineBucketOut,
)
from app.services.analysis import (
    ExplanationEngine,
    LlmExplanationAdapter,
    MockVisionAnalyzer,
    RiskScoringEngine,
    SourceInferenceEngine,
    YoloVisionAdapter,
    haversine_km,
    render_overlay,
)
from app.services.context import build_environment_context
from app.services.storage import build_storage_service
from app.validation import parse_danger_level, parse_iso_datetime, validate_coordinates


router = APIRouter(prefix="/scans", tags=["scans"])
utility_router = APIRouter(tags=["analytics"])
settings = get_settings()
storage = build_storage_service(settings)


def _build_analyzer() -> MockVisionAnalyzer | YoloVisionAdapter:
    if settings.vision_provider == "yolo":
        return YoloVisionAdapter(settings)
    return MockVisionAnalyzer()


def _build_explainer() -> ExplanationEngine | LlmExplanationAdapter:
    if settings.explanation_provider == "llm":
        return LlmExplanationAdapter(settings)
    return ExplanationEngine()


analyzer = _build_analyzer()
scorer = RiskScoringEngine()
inferencer = SourceInferenceEngine()
explainer = _build_explainer()
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_LIST_LIMIT = 200
IMAGE_FORMAT_EXTENSIONS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}
IMAGE_CONTENT_TYPES = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def asset_url(relative_path: str | None) -> str | None:
    return storage.public_url(relative_path)


def validate_image_bytes(image_bytes: bytes) -> str:
    try:
        with Image.open(io.BytesIO(image_bytes)) as image:
            image.verify()
            image_format = image.format
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=422, detail="Uploaded file is not a valid image") from exc

    if image_format not in IMAGE_FORMAT_EXTENSIONS:
        allowed = ", ".join(sorted(IMAGE_FORMAT_EXTENSIONS))
        raise HTTPException(status_code=415, detail=f"Unsupported image format. Allowed formats: {allowed}")
    return IMAGE_FORMAT_EXTENSIONS[image_format]


def to_summary(scan: Scan) -> ScanSummary:
    return ScanSummary(
        id=scan.id,
        title=scan.title,
        collector_name=scan.collector_name,
        location_label=scan.location_label,
        latitude=scan.latitude,
        longitude=scan.longitude,
        sampled_at=scan.sampled_at,
        created_at=scan.created_at,
        danger_level=scan.danger_level,
        risk_score=scan.risk_score,
        confidence=scan.confidence,
        confidence_pct=round(scan.confidence * 100, 1),
        particle_count=scan.particle_count,
        source_type=scan.source_type,
        image_url=asset_url(scan.image_path),
        overlay_url=asset_url(scan.overlay_path),
    )


def to_detail(scan: Scan) -> ScanDetail:
    return ScanDetail(
        **to_summary(scan).model_dump(),
        note=scan.note,
        water_source_type=scan.water_source_type,
        location_method=scan.location_method,
        explanation=scan.explanation,
        source_summary=scan.source_summary,
        recommendations=scan.recommendations,
        score_breakdown=scan.score_breakdown,
        weather_context=scan.weather_context,
        nearby_objects=scan.nearby_objects,
        territory_type=scan.territory_type,
        analysis_mode=scan.analysis_mode,
        detections=[],
        comments=[CommentOut.model_validate(comment) for comment in scan.comments],
    )


def with_detections(scan: Scan) -> ScanDetail:
    detail = to_detail(scan)
    detail.detections = [
        DetectionOut.model_validate(detection)
        for detection in scan.detections
    ]
    return detail


def _verdict_aggregation(comments: list[ScanComment]) -> tuple[int, int, str]:
    confirm_count = sum(1 for item in comments if item.verdict == "confirm")
    reject_count = sum(1 for item in comments if item.verdict == "reject")
    if confirm_count == 0 and reject_count == 0:
        status = "unreviewed"
    elif confirm_count > reject_count:
        status = "confirmed"
    elif reject_count > confirm_count:
        status = "rejected"
    else:
        status = "contested"
    return confirm_count, reject_count, status


def _scan_owner_filter(user_id: str | None):
    return Scan.user_id.is_(None) if user_id is None else Scan.user_id == user_id


async def _load_all_scans(session: AsyncSession, user_id: str | None) -> list[Scan]:
    result = await session.execute(
        select(Scan)
        .where(_scan_owner_filter(user_id))
        .options(selectinload(Scan.comments), selectinload(Scan.detections))
        .order_by(Scan.sampled_at.desc(), Scan.created_at.desc())
    )
    return list(result.scalars().unique().all())


@router.get("", response_model=list[ScanSummary])
async def list_scans(
    search: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    danger_level: str | None = None,
    limit: int = 100,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> list[ScanSummary]:
    if limit < 1 or limit > MAX_LIST_LIMIT:
        raise HTTPException(status_code=422, detail=f"limit must be between 1 and {MAX_LIST_LIMIT}")
    query = (
        select(Scan)
        .where(_scan_owner_filter(current_user_id))
        .options(selectinload(Scan.comments), selectinload(Scan.detections))
        .order_by(Scan.sampled_at.desc(), Scan.created_at.desc())
        .limit(limit)
    )
    if search:
        needle = search.lower()
        like_pattern = f"%{needle}%"
        query = query.where(
            or_(
                func.lower(Scan.title).like(like_pattern),
                func.lower(Scan.location_label).like(like_pattern),
                func.lower(Scan.note).like(like_pattern),
            )
        )
    if start_date:
        start_dt = parse_iso_datetime(start_date, "start_date")
        query = query.where(Scan.sampled_at >= start_dt)
    if end_date:
        end_dt = parse_iso_datetime(end_date, "end_date")
        query = query.where(Scan.sampled_at <= end_dt)
    danger_level_value = parse_danger_level(danger_level)
    if danger_level_value:
        query = query.where(Scan.danger_level == danger_level_value)

    result = await session.execute(query)
    scans = list(result.scalars().unique().all())
    return [to_summary(scan) for scan in scans]


@router.post("", response_model=ScanDetail)
async def create_scan(
    title: str = Form(...),
    collector_name: str = Form("Volunteer"),
    note: str = Form(""),
    water_source_type: str = Form("groundwater"),
    location_method: str = Form("manual"),
    location_label: str = Form("Unnamed location"),
    latitude: float = Form(...),
    longitude: float = Form(...),
    sampled_at: str = Form(...),
    locale: str = Form("en"),
    image: UploadFile | None = File(default=None),
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> ScanDetail:
    sampled_dt = parse_iso_datetime(sampled_at, "sampled_at")
    validate_coordinates(latitude, longitude)

    if image and image.content_type and not image.content_type.startswith("image/"):
        raise HTTPException(status_code=415, detail="Only image uploads are supported")

    if image is not None:
        declared_size = getattr(image, "size", None)
        if isinstance(declared_size, int) and declared_size > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Image is too large. Max size is {MAX_IMAGE_BYTES // (1024 * 1024)}MB",
            )

    image_bytes = await image.read() if image else None
    if image_bytes and len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image is too large. Max size is {MAX_IMAGE_BYTES // (1024 * 1024)}MB",
        )

    uploads_dir = settings.uploads_dir
    overlays_dir = settings.overlays_dir
    uploads_dir.mkdir(parents=True, exist_ok=True)
    overlays_dir.mkdir(parents=True, exist_ok=True)

    image_rel_path: str | None = None
    source_path: Path | None = None
    if image_bytes:
        extension = validate_image_bytes(image_bytes)
        file_name = f"{uuid4()}{extension}"
        image_rel_path = f"uploads/{file_name}"
        source_path = uploads_dir / file_name
        await storage.save_bytes(image_rel_path, image_bytes, IMAGE_CONTENT_TYPES[extension])
        if not source_path.exists():
            source_path.write_bytes(image_bytes)

    existing_scans = await _load_all_scans(session, current_user_id)
    local_history = [
        {"risk_score": scan.risk_score}
        for scan in existing_scans
        if haversine_km(latitude, longitude, scan.latitude, scan.longitude) <= 2.5
    ]
    context = await build_environment_context(
        latitude=latitude,
        longitude=longitude,
        sampled_at=sampled_dt,
        water_source_type=water_source_type,
    )
    try:
        analysis = analyzer.analyze(
            image_bytes=image_bytes,
            latitude=latitude,
            longitude=longitude,
            water_source_type=water_source_type,
            note=note,
        )
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=422, detail="Uploaded file is not a valid image") from exc
    scoring = scorer.score(
        detections=analysis.detections,
        weather_context=context["weather_context"],
        nearby_objects=context["nearby_objects"],
        local_history=local_history,
        water_source_type=water_source_type,
        has_image=image_bytes is not None,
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
        has_image=image_bytes is not None,
        language=locale if locale in {"en", "ru", "kk"} else "en",
    )

    overlay_rel_path: str | None = None
    overlay_path: Path | None = None
    if image_bytes or analysis.detections:
        overlay_name = f"{uuid4()}-overlay.jpg"
        overlay_path = overlays_dir / overlay_name
        render_overlay(
            source_path=source_path,
            output_path=overlay_path,
            detections=analysis.detections,
            risk_score=scoring["risk_score"],
            location_label=location_label,
        )
        overlay_rel_path = f"overlays/{overlay_name}"
        await storage.save_file(overlay_rel_path, overlay_path, "image/jpeg")

    scan = Scan(
        user_id=current_user_id,
        title=title,
        collector_name=collector_name,
        note=note,
        water_source_type=water_source_type,
        location_method=location_method,
        location_label=location_label,
        latitude=latitude,
        longitude=longitude,
        sampled_at=sampled_dt,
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
    for detection in analysis.detections:
        scan.detections.append(ParticleDetection(**detection))
    session.add(scan)
    await session.commit()
    await session.refresh(scan, attribute_names=["detections", "comments"])
    return with_detections(scan)


@router.get("/{scan_id}", response_model=ScanDetail)
async def get_scan(
    scan_id: str,
    locale: str = Query("en"),
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> ScanDetail:
    result = await session.execute(
        select(Scan)
        .where(Scan.id == scan_id, _scan_owner_filter(current_user_id))
        .options(selectinload(Scan.comments), selectinload(Scan.detections))
    )
    scan = result.scalars().first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    detail = with_detections(scan)
    language = locale if locale in {"en", "ru", "kk"} else "en"
    narrative = explainer.explain(
        danger_level=scan.danger_level,
        risk_score=scan.risk_score,
        source_type=scan.source_type,
        weather_context=scan.weather_context,
        particle_count=scan.particle_count,
        has_image=scan.image_path is not None,
        language=language,
    )
    detail.explanation = narrative["explanation"]
    detail.recommendations = narrative["recommendations"]
    return detail


@router.post("/{scan_id}/comments", response_model=CommentOut)
async def add_comment(
    scan_id: str,
    payload: CommentIn,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> CommentOut:
    result = await session.execute(select(Scan).where(Scan.id == scan_id, _scan_owner_filter(current_user_id)))
    scan = result.scalars().first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    comment = ScanComment(
        scan_id=scan_id,
        author_name=payload.author_name,
        body=payload.body,
        verdict=payload.verdict,
    )
    session.add(comment)
    await session.commit()
    await session.refresh(comment)
    return CommentOut.model_validate(comment)


@router.delete("/{scan_id}")
async def delete_scan(
    scan_id: str,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    result = await session.execute(select(Scan).where(Scan.id == scan_id, _scan_owner_filter(current_user_id)))
    scan = result.scalars().first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    await session.execute(delete(ParticleDetection).where(ParticleDetection.scan_id == scan_id))
    await session.execute(delete(ScanComment).where(ScanComment.scan_id == scan_id))
    await session.execute(delete(Scan).where(Scan.id == scan_id))
    await session.commit()
    return {"status": "deleted", "scan_id": scan_id}


@router.delete("/{scan_id}/comments/{comment_id}")
async def delete_comment(
    scan_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    result = await session.execute(
        select(ScanComment)
        .join(Scan, Scan.id == ScanComment.scan_id)
        .where(ScanComment.id == comment_id, ScanComment.scan_id == scan_id, _scan_owner_filter(current_user_id))
    )
    comment = result.scalars().first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    await session.delete(comment)
    await session.commit()
    return {"status": "deleted", "comment_id": comment_id}


@router.get("/{scan_id}/export.csv")
async def export_scan_csv(
    scan_id: str,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> Response:
    result = await session.execute(
        select(Scan)
        .where(Scan.id == scan_id, _scan_owner_filter(current_user_id))
        .options(selectinload(Scan.comments), selectinload(Scan.detections))
    )
    scan = result.scalars().first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["field", "value"])
    writer.writerow(["title", scan.title])
    writer.writerow(["location_label", scan.location_label])
    writer.writerow(["coordinates", f"{scan.latitude},{scan.longitude}"])
    writer.writerow(["sampled_at", scan.sampled_at.isoformat()])
    writer.writerow(["water_source_type", scan.water_source_type])
    writer.writerow(["risk_score", scan.risk_score])
    writer.writerow(["danger_level", scan.danger_level])
    writer.writerow(["confidence", scan.confidence])
    writer.writerow(["source_type", scan.source_type])
    writer.writerow(["particle_count", scan.particle_count])
    writer.writerow(["explanation", scan.explanation])

    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{scan.share_code}.csv"'},
    )


@router.get("/{scan_id}/export.pdf")
async def export_scan_pdf(
    scan_id: str,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    result = await session.execute(
        select(Scan)
        .where(Scan.id == scan_id, _scan_owner_filter(current_user_id))
        .options(selectinload(Scan.comments), selectinload(Scan.detections))
    )
    scan = result.scalars().first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    pdf_buffer = io.BytesIO()
    pdf = canvas.Canvas(pdf_buffer, pagesize=A4)
    width, height = A4
    y = height - 72
    pdf.setFont("Helvetica-Bold", 18)
    pdf.drawString(72, y, f"Mitair Report: {scan.title}")
    y -= 32
    pdf.setFont("Helvetica", 11)
    lines = [
        f"Location: {scan.location_label} ({scan.latitude:.5f}, {scan.longitude:.5f})",
        f"Sampled at: {scan.sampled_at.isoformat()}",
        f"Water source: {scan.water_source_type}",
        f"Risk score: {scan.risk_score}/100 ({scan.danger_level})",
        f"Confidence: {scan.confidence}",
        f"Most likely source: {scan.source_type}",
        f"Particle count: {scan.particle_count}",
        "",
        "Explanation:",
        scan.explanation,
        "",
        "Recommendations:",
    ]
    for line in lines:
        pdf.drawString(72, y, line[:100])
        y -= 18
    for recommendation in scan.recommendations:
        pdf.drawString(88, y, f"- {recommendation[:90]}")
        y -= 18
    pdf.showPage()
    pdf.save()
    pdf_buffer.seek(0)

    return StreamingResponse(
        pdf_buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{scan.share_code}.pdf"'},
    )


@utility_router.get("/dashboard", response_model=DashboardOut)
async def dashboard(
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> DashboardOut:
    owner_filter = _scan_owner_filter(current_user_id)
    stats_result = await session.execute(
        select(
            func.count(Scan.id),
            func.coalesce(func.sum(case((Scan.danger_level == "high", 1), else_=0)), 0),
            func.coalesce(func.avg(Scan.risk_score), 0.0),
            func.coalesce(func.sum(case((Scan.risk_score >= 70, 1), else_=0)), 0),
        )
        .where(owner_filter)
    )
    total, high_risk, average, hotspots = stats_result.one()

    top_sources_result = await session.execute(
        select(Scan.source_type, func.count(Scan.id).label("count"))
        .where(owner_filter)
        .group_by(Scan.source_type)
        .order_by(func.count(Scan.id).desc())
        .limit(5)
    )
    top_sources = [{"source_type": source, "count": count} for source, count in top_sources_result.all()]

    newest_result = await session.execute(
        select(Scan)
        .where(owner_filter)
        .order_by(Scan.sampled_at.desc(), Scan.created_at.desc())
        .limit(5)
    )
    newest_scans = list(newest_result.scalars().all())

    return DashboardOut(
        total_scans=int(total),
        high_risk_scans=int(high_risk),
        average_risk_score=round(float(average), 1),
        active_hotspots=int(hotspots),
        top_source_types=top_sources,
        newest_scans=[to_summary(scan) for scan in newest_scans],
    )


@utility_router.get("/heatmap", response_model=list[HeatPointOut])
async def heatmap(
    start_date: str | None = None,
    end_date: str | None = None,
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> list[HeatPointOut]:
    query = select(
        Scan.id,
        Scan.latitude,
        Scan.longitude,
        Scan.risk_score,
        Scan.danger_level,
        Scan.sampled_at,
        Scan.title,
        func.coalesce(func.sum(case((ScanComment.verdict == "confirm", 1), else_=0)), 0).label("confirm_count"),
        func.coalesce(func.sum(case((ScanComment.verdict == "reject", 1), else_=0)), 0).label("reject_count"),
    ).outerjoin(ScanComment, ScanComment.scan_id == Scan.id).where(_scan_owner_filter(current_user_id))
    if start_date:
        start_dt = parse_iso_datetime(start_date, "start_date")
        query = query.where(Scan.sampled_at >= start_dt)
    if end_date:
        end_dt = parse_iso_datetime(end_date, "end_date")
        query = query.where(Scan.sampled_at <= end_dt)

    query = query.group_by(
        Scan.id,
        Scan.latitude,
        Scan.longitude,
        Scan.risk_score,
        Scan.danger_level,
        Scan.sampled_at,
        Scan.title,
        Scan.created_at,
    ).order_by(Scan.sampled_at.desc(), Scan.created_at.desc())

    result = await session.execute(query)
    rows = result.all()
    points: list[HeatPointOut] = []
    for scan_id, latitude, longitude, risk_score, danger_level, sampled_at, title, confirm_count, reject_count in rows:
        if confirm_count == 0 and reject_count == 0:
            verdict_status = "unreviewed"
        elif confirm_count > reject_count:
            verdict_status = "confirmed"
        elif reject_count > confirm_count:
            verdict_status = "rejected"
        else:
            verdict_status = "contested"
        points.append(
            HeatPointOut(
                scan_id=scan_id,
                latitude=latitude,
                longitude=longitude,
                weight=round(risk_score / 100, 2),
                danger_level=danger_level,
                confirm_count=int(confirm_count),
                reject_count=int(reject_count),
                verdict_status=verdict_status,
                sampled_at=sampled_at,
                title=title,
            )
        )
    return points


@utility_router.get("/heatmap/timeline", response_model=list[TimelineBucketOut])
async def heatmap_timeline(
    mode: str = "month",
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> list[TimelineBucketOut]:
    scans = await _load_all_scans(session, current_user_id)
    grouped: dict[str, list[Scan]] = defaultdict(list)
    for scan in scans:
        bucket = scan.sampled_at.strftime("%Y-%m" if mode == "month" else "%Y-%m-%d")
        grouped[bucket].append(scan)

    rows: list[TimelineBucketOut] = []
    for bucket in sorted(grouped.keys()):
        items = grouped[bucket]
        rows.append(
            TimelineBucketOut(
                bucket=bucket,
                label=bucket,
                points=len(items),
                average_risk_score=round(sum(item.risk_score for item in items) / len(items), 1),
                high_risk_points=sum(1 for item in items if item.risk_score >= 70),
            )
        )
    return rows


@utility_router.get("/feed", response_model=list[FeedItemOut])
async def feed(
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> list[FeedItemOut]:
    result = await session.execute(
        select(Scan)
        .where(_scan_owner_filter(current_user_id))
        .options(selectinload(Scan.comments))
        .order_by(Scan.sampled_at.desc(), Scan.created_at.desc())
        .limit(20)
    )
    scans = list(result.scalars().unique().all())
    items: list[FeedItemOut] = []
    for scan in scans:
        latest_comment = scan.comments[-1] if scan.comments else None
        confirm_count, reject_count, verdict_status = _verdict_aggregation(scan.comments)
        items.append(
            FeedItemOut(
                scan=to_summary(scan),
                comment_count=len(scan.comments),
                confirm_count=confirm_count,
                reject_count=reject_count,
                verdict_status=verdict_status,
                latest_comment=CommentOut.model_validate(latest_comment) if latest_comment else None,
            )
        )
    return items


@utility_router.get("/exports.geojson")
async def export_geojson(
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict[str, object]:
    scans = await _load_all_scans(session, current_user_id)
    features = []
    for scan in scans:
        confirm_count, reject_count, verdict_status = _verdict_aggregation(scan.comments)
        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [scan.longitude, scan.latitude],
                },
                "properties": {
                    "id": scan.id,
                    "title": scan.title,
                    "location_label": scan.location_label,
                    "risk_score": scan.risk_score,
                    "danger_level": scan.danger_level,
                    "confidence_pct": round(scan.confidence * 100, 1),
                    "source_type": scan.source_type,
                    "particle_count": scan.particle_count,
                    "sampled_at": scan.sampled_at.isoformat(),
                    "confirm_count": confirm_count,
                    "reject_count": reject_count,
                    "verdict_status": verdict_status,
                },
            }
        )
    return {"type": "FeatureCollection", "features": features}


@utility_router.get("/exports.kml")
async def export_kml(
    current_user_id: str = Depends(get_required_user_id),
    session: AsyncSession = Depends(get_session),
) -> Response:
    scans = await _load_all_scans(session, current_user_id)
    placemarks = []
    for scan in scans:
        placemarks.append(
            "\n".join(
                [
                    "<Placemark>",
                    f"<name>{escape(scan.title)}</name>",
                    f"<description>{escape(f'Risk {scan.risk_score}/100 ({scan.danger_level}); source: {scan.source_type}')}</description>",
                    f"<Point><coordinates>{scan.longitude},{scan.latitude},0</coordinates></Point>",
                    "</Placemark>",
                ]
            )
        )
    body = "\n".join(
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<kml xmlns="http://www.opengis.net/kml/2.2">',
            "<Document>",
            "<name>Mitair observations</name>",
            *placemarks,
            "</Document>",
            "</kml>",
        ]
    )
    return Response(
        content=body,
        media_type="application/vnd.google-earth.kml+xml",
        headers={"Content-Disposition": 'attachment; filename="mitair-observations.kml"'},
    )


@utility_router.get("/maps/config", response_model=MapConfigOut)
async def map_config() -> MapConfigOut:
    return MapConfigOut(
        provider="google" if settings.google_maps_api_key else settings.default_map_provider,
        google_maps_enabled=bool(settings.google_maps_api_key),
    )
