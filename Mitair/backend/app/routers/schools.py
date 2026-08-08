from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException

from app.config import get_settings
from app.schemas import NotifyParentsRequest, SchoolStatusRequest
from app.services.global_air import global_air_service
from app.services.school_safety import DEMO_SCHOOLS, compute_school_status, get_demo_school


router = APIRouter(prefix="/schools", tags=["schools"])
settings = get_settings()

# No SMS/push provider is configured in app/config.py, so parent notifications are
# a simulated demo channel — recorded and returned, not actually delivered.
NOTIFICATION_CHANNEL = "simulated-demo"


@router.get("")
async def list_schools() -> dict[str, Any]:
    return {"count": len(DEMO_SCHOOLS), "schools": DEMO_SCHOOLS, "is_demo_data": True}


@router.post("/{school_key}/status")
async def school_status(school_key: str, payload: SchoolStatusRequest | None = None) -> dict[str, Any]:
    # Prefer real school coords sent by the client (from the airguardian_schools
    # table); fall back to the demo registry for the offline/judge path.
    if payload and payload.latitude is not None and payload.longitude is not None:
        school = {
            "name": payload.name or school_key,
            "latitude": payload.latitude,
            "longitude": payload.longitude,
            "is_demo_seed": False,
        }
    else:
        school = get_demo_school(school_key)
        if school is None:
            raise HTTPException(status_code=404, detail="School not found")

    try:
        point = await global_air_service.point_detail(school["latitude"], school["longitude"])
    except Exception as error:
        raise HTTPException(status_code=502, detail="Air-quality conditions are temporarily unavailable") from error

    current_pm25 = float(point.get("current", {}).get("pm25") or 0.0)
    active_zones = payload.active_zones if payload else []
    result = compute_school_status(school, current_pm25, active_zones)

    return {
        "school_key": school_key,
        "name": school["name"],
        "current_pm25": round(current_pm25, 1),
        "is_demo_seed": school.get("is_demo_seed", True),
        **result,
    }


@router.post("/{school_key}/notify-parents")
async def notify_parents(school_key: str, request: NotifyParentsRequest) -> dict[str, Any]:
    school = get_demo_school(school_key)
    if school is None:
        raise HTTPException(status_code=404, detail="School not found")

    notification = {
        "id": f"notif-{uuid4().hex[:12]}",
        "school_key": school_key,
        "triggered_by_report_id": request.triggered_by_report_id,
        "message": request.message,
        "sent_at": datetime.now(timezone.utc).isoformat(),
        "channel": NOTIFICATION_CHANNEL,
        "delivered": False,
        "note": "Simulated demo notification — no real push/SMS provider is configured.",
    }
    return notification
