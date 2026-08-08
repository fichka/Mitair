from __future__ import annotations

from datetime import datetime
from typing import Annotated
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


CommentVerdict = Annotated[str, StringConstraints(pattern=r"^(note|confirm|reject)$")]
ActivityType = Annotated[str, StringConstraints(pattern=r"^(commute|walk|run|stationary)$")]


class DetectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    label: str
    confidence: float
    x: float
    y: float
    width: float
    height: float


class CommentIn(BaseModel):
    author_name: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    body: Annotated[str, StringConstraints(min_length=1, max_length=1200)]
    verdict: CommentVerdict = "note"


class CommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    author_name: str
    body: str
    verdict: str
    created_at: datetime


class ScanSummary(BaseModel):
    id: str
    title: str
    collector_name: str
    location_label: str
    latitude: float
    longitude: float
    sampled_at: datetime
    created_at: datetime
    danger_level: str
    risk_score: int
    confidence: float
    confidence_pct: float
    particle_count: int
    source_type: str
    image_url: str | None = None
    overlay_url: str | None = None


class ScanDetail(ScanSummary):
    note: str
    water_source_type: str
    location_method: str
    explanation: str
    source_summary: str
    recommendations: list[str]
    score_breakdown: list[dict[str, Any]]
    weather_context: dict[str, Any]
    nearby_objects: list[dict[str, Any]]
    territory_type: str
    analysis_mode: str
    detections: list[DetectionOut]
    comments: list[CommentOut]


class DashboardOut(BaseModel):
    total_scans: int
    high_risk_scans: int
    average_risk_score: float
    active_hotspots: int
    top_source_types: list[dict[str, Any]]
    newest_scans: list[ScanSummary]


class HeatPointOut(BaseModel):
    scan_id: str
    latitude: float
    longitude: float
    weight: float
    danger_level: str
    confirm_count: int = 0
    reject_count: int = 0
    verdict_status: str = "unreviewed"
    sampled_at: datetime
    title: str


class TimelineBucketOut(BaseModel):
    bucket: str
    label: str
    points: int
    average_risk_score: float
    high_risk_points: int


class FeedItemOut(BaseModel):
    scan: ScanSummary
    comment_count: int
    confirm_count: int = 0
    reject_count: int = 0
    verdict_status: str = "unreviewed"
    latest_comment: CommentOut | None


class MapConfigOut(BaseModel):
    provider: str
    google_maps_enabled: bool


class ActivityIn(BaseModel):
    label: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    activity_type: ActivityType
    duration_minutes: float = Field(ge=1, le=720)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    transport_speed_kph: float | None = Field(default=None, ge=0, le=200)


class ExposureRequest(BaseModel):
    health_tags: list[str] = Field(default_factory=list, max_length=8)
    activities: list[ActivityIn] = Field(min_length=1, max_length=12)


class ExposureSourceOut(BaseModel):
    label: str
    share_pct: float
    pm25_dose: float


class ExposureScoreOut(BaseModel):
    score_0_100: int
    level: str
    sources: list[ExposureSourceOut]


class IncidentPlaceIn(BaseModel):
    name: Annotated[str, StringConstraints(min_length=1, max_length=120)]
    type: Annotated[str, StringConstraints(min_length=1, max_length=40)] = "place"
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class IncidentImpactRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    category: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    note: Annotated[str, StringConstraints(max_length=1200)] = ""
    image_base64: str | None = Field(default=None, max_length=15_000_000)
    similar_report_count: int = Field(default=0, ge=0, le=1000)
    nearby_places: list[IncidentPlaceIn] = Field(default_factory=list, max_length=50)


class SchoolStatusRequest(BaseModel):
    active_zones: list[dict[str, Any]] = Field(default_factory=list, max_length=8)
    # Optional real-school coords (from the airguardian_schools table the client
    # reads). When present, status is computed for these instead of a demo row.
    name: Annotated[str, StringConstraints(min_length=1, max_length=120)] | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class NotifyParentsRequest(BaseModel):
    message: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    triggered_by_report_id: str | None = Field(default=None, max_length=120)
