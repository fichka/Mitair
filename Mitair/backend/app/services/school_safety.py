from __future__ import annotations

from typing import Any

from app.services.plume import find_at_risk_places


# PM2.5 bands (µg/m³) roughly aligned with US AQI breakpoints.
ELEVATED_PM25 = 35.0   # "moderate"/elevated — warrants caution
UNHEALTHY_PM25 = 55.0  # unhealthy — move activities indoors

# A plume reaching the school within this window is treated as imminent.
IMMINENT_MINUTES = 60


# Demo Almaty schools mirroring supabase/migrations/004_school_safety.sql. This
# FastAPI backend holds no Supabase client (see app/db.py — SQLAlchemy only), so,
# like the incidents endpoint, it serves seeded demo data rather than querying the
# schools table the client reads directly. is_demo_seed lets the app badge them
# "simulated demo data".
DEMO_SCHOOLS: list[dict[str, Any]] = [
    {"school_key": "green-valley-school", "name": "Green Valley School", "city": "Almaty", "latitude": 43.2512, "longitude": 76.9720, "student_count": 640, "is_demo_seed": True},
    {"school_key": "almaty-central-gymnasium", "name": "Almaty Central Gymnasium", "city": "Almaty", "latitude": 43.2567, "longitude": 76.9286, "student_count": 910, "is_demo_seed": True},
    {"school_key": "medeu-district-school", "name": "Medeu District School", "city": "Almaty", "latitude": 43.2231, "longitude": 76.9570, "student_count": 520, "is_demo_seed": True},
    {"school_key": "auezov-lyceum", "name": "Auezov Lyceum", "city": "Almaty", "latitude": 43.2381, "longitude": 76.8317, "student_count": 780, "is_demo_seed": True},
]


def get_demo_school(school_key: str) -> dict[str, Any] | None:
    return next((school for school in DEMO_SCHOOLS if school["school_key"] == school_key), None)


def compute_school_status(
    school: dict,
    current_pm25: float,
    active_zones: list[dict] | None,
) -> dict:
    """Decide a school-day status from local PM2.5 and any incident plume.

    Returns ``{status, reason}`` where status is a DB value:
    "Normal" | "Caution" | "Move Indoors" (the last presented to users as
    "Move Outdoor Activities Indoors").
    """
    reach_minutes: int | None = None
    if active_zones:
        school_place = {
            "name": school["name"],
            "type": "school",
            "latitude": school["latitude"],
            "longitude": school["longitude"],
        }
        hits = find_at_risk_places(active_zones, [school_place])
        if hits:
            reach_minutes = hits[0]["horizon_minutes"]

    imminent = reach_minutes is not None and reach_minutes <= IMMINENT_MINUTES
    approaching = reach_minutes is not None and reach_minutes > IMMINENT_MINUTES

    if current_pm25 >= UNHEALTHY_PM25 or imminent:
        if imminent:
            reason = f"A predicted pollution incident reaches the school within {reach_minutes} minutes."
        else:
            reason = f"Local PM2.5 is unhealthy ({current_pm25:.0f} µg/m³)."
        return {"status": "Move Indoors", "reason": reason}

    if current_pm25 >= ELEVATED_PM25 or approaching:
        if approaching:
            reason = f"A predicted pollution incident may reach the school in about {reach_minutes} minutes."
        else:
            reason = f"Local PM2.5 is elevated ({current_pm25:.0f} µg/m³)."
        return {"status": "Caution", "reason": reason}

    return {
        "status": "Normal",
        "reason": "Air quality is acceptable and no incident is heading toward the school.",
    }
