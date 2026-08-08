from __future__ import annotations

from typing import Any

from app.config import get_settings


# ---------------------------------------------------------------------------
# DEMO ONLY. Canonical "smoke near school" scenario from CONTEXT.md.
#
# The smoke report sits ~5 km west of Green Valley School. The wind below blows
# FROM the west (meteorological 270°), so the plume travels east toward the
# school. These FIXED wind inputs let the judge demo reproduce a "Move Indoors"
# outcome deterministically instead of depending on live-weather variance.
#
# Coordinates match productStore.ts `report-smoke-demo` and the Green Valley
# School row seeded in supabase/migrations/004_school_safety.sql.
# ---------------------------------------------------------------------------
DEMO_SCENARIO: dict[str, Any] = {
    "report_id": "report-smoke-demo",
    "latitude": 43.251,
    "longitude": 76.91,
    "category": "Smoke",
    "note": "A light smoke plume is visible near the north side of the park.",
    "school_key": "green-valley-school",
    # Meteorological "wind from" bearing; incidents.py rotates 180° to the
    # downwind travel bearing (90° = due east, toward the school).
    "wind_direction_deg": 270.0,
    "wind_kph": 20.0,
}

# Any incident within this box of the demo point uses the fixed demo wind.
DEMO_POINT_EPSILON_DEG = 0.01


def is_demo_incident(latitude: float, longitude: float) -> bool:
    # Never override real weather in production. Only the seeded judge demo
    # (MITAIR_DEMO_MODE=true) applies the fixed wind at the demo point.
    if not get_settings().demo_mode:
        return False
    return (
        abs(latitude - DEMO_SCENARIO["latitude"]) <= DEMO_POINT_EPSILON_DEG
        and abs(longitude - DEMO_SCENARIO["longitude"]) <= DEMO_POINT_EPSILON_DEG
    )
