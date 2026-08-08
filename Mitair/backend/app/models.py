from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def generate_id() -> str:
    return str(uuid4())


class Scan(Base):
    __tablename__ = "scans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_id)
    user_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(140))
    collector_name: Mapped[str] = mapped_column(String(80), default="Volunteer")
    note: Mapped[str] = mapped_column(Text, default="")
    water_source_type: Mapped[str] = mapped_column(String(40))
    location_method: Mapped[str] = mapped_column(String(20), default="manual")
    location_label: Mapped[str] = mapped_column(String(140))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    sampled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    risk_score: Mapped[int] = mapped_column(Integer)
    danger_level: Mapped[str] = mapped_column(String(20))
    confidence: Mapped[float] = mapped_column(Float)
    source_type: Mapped[str] = mapped_column(String(80))
    source_summary: Mapped[str] = mapped_column(Text)
    explanation: Mapped[str] = mapped_column(Text)
    recommendations: Mapped[list[str]] = mapped_column(JSON, default=list)
    score_breakdown: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    weather_context: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    nearby_objects: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    territory_type: Mapped[str] = mapped_column(String(40), default="urban-edge")
    image_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    overlay_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    particle_count: Mapped[int] = mapped_column(Integer, default=0)
    analysis_mode: Mapped[str] = mapped_column(String(20), default="mock")
    share_code: Mapped[str] = mapped_column(String(24), default=lambda: generate_id()[:8])

    detections: Mapped[list["ParticleDetection"]] = relationship(
        back_populates="scan",
        cascade="all, delete-orphan",
        order_by="ParticleDetection.id",
    )
    comments: Mapped[list["ScanComment"]] = relationship(
        back_populates="scan",
        cascade="all, delete-orphan",
        order_by="ScanComment.created_at",
    )


class ParticleDetection(Base):
    __tablename__ = "particle_detections"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_id)
    scan_id: Mapped[str] = mapped_column(ForeignKey("scans.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(60), default="microplastic particle")
    confidence: Mapped[float] = mapped_column(Float)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    width: Mapped[float] = mapped_column(Float)
    height: Mapped[float] = mapped_column(Float)

    scan: Mapped["Scan"] = relationship(back_populates="detections")


class ScanComment(Base):
    __tablename__ = "scan_comments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_id)
    scan_id: Mapped[str] = mapped_column(ForeignKey("scans.id", ondelete="CASCADE"))
    author_name: Mapped[str] = mapped_column(String(80))
    body: Mapped[str] = mapped_column(Text)
    verdict: Mapped[str] = mapped_column(String(20), default="note")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    scan: Mapped["Scan"] = relationship(back_populates="comments")
