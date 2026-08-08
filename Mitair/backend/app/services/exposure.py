from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Protocol


WHO_DAILY_REFERENCE_DOSE = 15.0 * 24.0  # WHO 24h PM2.5 guideline (ug/m3) x hours/day, sensitivity=1.0

BREATHING_RATE_MULTIPLIER = {
    "stationary": 1.0,
    "walk": 1.4,
    "run": 2.2,
    "commute": 1.1,
}
COMMUTE_VEHICLE_SPEED_KPH = 25.0
COMMUTE_VEHICLE_MULTIPLIER = 0.6

HEALTH_TAG_SENSITIVITY = {
    "general": 1.0,
    "child": 1.3,
    "older-adult": 1.25,
    "asthma": 1.4,
    "allergies": 1.15,
    "athlete": 1.15,
    "pregnancy": 1.2,
}

SCORE_LEVEL_BANDS = (
    (25, "Low"),
    (50, "Medium"),
    (75, "High"),
)

# Recommendation tuning
DELAY_OFFSETS_MINUTES = (15, 30, 45, 60)
MIN_MATERIAL_REDUCTION_PCT = 10.0  # a suggestion must save at least this much to surface
DOMINANT_SOURCE_SHARE_PCT = 35.0  # a single source above this share justifies an avoid-zone tip
MAX_SUGGESTIONS = 4


@dataclass
class ExposureSource:
    label: str
    share_pct: float
    pm25_dose: float


@dataclass
class ExposureScore:
    score_0_100: int
    level: str
    sources: list[ExposureSource] = field(default_factory=list)


class ExposureModel(Protocol):
    def score(
        self,
        *,
        profile: dict,
        activities: list[dict],
        forecast_pm25: dict,
    ) -> ExposureScore: ...


def _breathing_multiplier(activity: dict) -> float:
    activity_type = activity.get("activity_type", "stationary")
    if activity_type == "commute":
        speed = activity.get("transport_speed_kph")
        if speed is not None and speed >= COMMUTE_VEHICLE_SPEED_KPH:
            return COMMUTE_VEHICLE_MULTIPLIER
    return BREATHING_RATE_MULTIPLIER.get(activity_type, 1.0)


def _sensitivity_multiplier(health_tags: list[str]) -> float:
    if not health_tags:
        return HEALTH_TAG_SENSITIVITY["general"]
    return max(HEALTH_TAG_SENSITIVITY.get(tag, 1.0) for tag in health_tags)


def _score_level(score_0_100: int) -> str:
    for ceiling, label in SCORE_LEVEL_BANDS:
        if score_0_100 <= ceiling:
            return label
    return "Very High"


class HeuristicExposureModel:
    """Rule-based Personal Exposure Digital Twin scorer.

    Combines each activity's duration and resolved PM2.5 into a minute-weighted
    dose, scaled by a breathing-rate multiplier per activity type and a
    sensitivity multiplier derived from the user's health tags. Swappable
    behind the ExposureModel protocol so a future ML-backed model can replace
    it without touching the router (see _build_exposure_model in
    routers/air_quality.py).
    """

    def score(
        self,
        *,
        profile: dict,
        activities: list[dict],
        forecast_pm25: dict,
    ) -> ExposureScore:
        sensitivity = _sensitivity_multiplier(profile.get("health_tags", []))

        sources: list[ExposureSource] = []
        total_dose = 0.0
        for index, activity in enumerate(activities):
            pm25 = float(forecast_pm25.get(str(index), 0.0))
            duration_minutes = float(activity.get("duration_minutes", 0.0))
            breathing = _breathing_multiplier(activity)
            dose = pm25 * duration_minutes * breathing * sensitivity / 60.0
            total_dose += dose
            sources.append(
                ExposureSource(
                    label=activity.get("label") or f"Activity {index + 1}",
                    share_pct=0.0,
                    pm25_dose=round(dose, 2),
                )
            )

        for source in sources:
            source.share_pct = round(source.pm25_dose / total_dose * 100, 1) if total_dose > 0 else 0.0
        sources.sort(key=lambda source: source.share_pct, reverse=True)

        score_0_100 = min(100, round(total_dose / WHO_DAILY_REFERENCE_DOSE * 100))
        return ExposureScore(
            score_0_100=score_0_100,
            level=_score_level(score_0_100),
            sources=sources,
        )


def _pm25_at_minute(series: list[float], minute: float) -> float:
    """Linearly interpolate an hourly PM2.5 series at an arbitrary minute offset."""
    if not series:
        return 0.0
    hour = minute / 60.0
    low = int(math.floor(hour))
    high = low + 1
    fraction = hour - low
    low = max(0, min(low, len(series) - 1))
    high = max(0, min(high, len(series) - 1))
    return series[low] * (1 - fraction) + series[high] * fraction


def _window_average(series: list[float], start_minute: float, duration_minutes: float) -> float:
    """Mean interpolated PM2.5 over an activity window, sampled every 10 minutes."""
    if not series or duration_minutes <= 0:
        return 0.0
    samples = list(range(0, int(duration_minutes) + 1, 10)) or [0]
    values = [_pm25_at_minute(series, start_minute + offset) for offset in samples]
    return sum(values) / len(values)


def _best_later_departure(series: list[float], duration_minutes: float) -> tuple[int, float] | None:
    """Return (offset_minutes, reduction_pct) for the best later start, or None."""
    current = _window_average(series, 0.0, duration_minutes)
    if current <= 0:
        return None
    best: tuple[int, float] | None = None
    for offset in DELAY_OFFSETS_MINUTES:
        later = _window_average(series, float(offset), duration_minutes)
        reduction = (current - later) / current * 100
        if reduction >= MIN_MATERIAL_REDUCTION_PCT and (best is None or reduction > best[1]):
            best = (offset, round(reduction, 1))
    return best


def combine_reductions(percentages: list[float]) -> float:
    """Combine independent reduction percentages with diminishing returns.

    total = 1 - product(1 - pct_i / 100). Always <= the naive sum, and never
    exceeds 100%, because two actions cutting the same exposure do not stack
    linearly.
    """
    remaining = 1.0
    for pct in percentages:
        remaining *= 1 - max(0.0, pct) / 100
    return round((1 - remaining) * 100, 1)


def recommend_reductions(
    score: ExposureScore,
    activities: list[dict],
    forecast_pm25_by_hour: dict,
    route_options: list[dict],
) -> list[dict]:
    """Rank up to MAX_SUGGESTIONS concrete actions that lower today's exposure.

    forecast_pm25_by_hour is keyed by stringified activity index -> an hourly
    PM2.5 series starting "now" at that activity's location (same keying as the
    forecast_pm25 dict consumed by HeuristicExposureModel.score).
    """
    suggestions: list[dict] = []
    handled_labels: set[str] = set()

    # reroute: compare the worst available route against the cleanest one.
    materially_clean_routes = [route for route in route_options if route.get("exposure_score") is not None]
    if len(materially_clean_routes) >= 2:
        current = max(materially_clean_routes, key=lambda route: route["exposure_score"])
        cleanest = min(materially_clean_routes, key=lambda route: route["exposure_score"])
        current_exposure = float(current["exposure_score"])
        alt_exposure = float(cleanest["exposure_score"])
        if current_exposure > 0 and alt_exposure <= current_exposure * (1 - MIN_MATERIAL_REDUCTION_PCT / 100):
            reduction = round((current_exposure - alt_exposure) / current_exposure * 100, 1)
            label = cleanest.get("label") or "cleaner"
            suggestions.append(
                {
                    "action": f"Choose the {label} route",
                    "kind": "reroute",
                    "estimated_reduction_pct": reduction,
                    "rationale": (
                        f"The {label} route carries an exposure score of {alt_exposure:g} "
                        f"versus {current_exposure:g} on the higher-exposure option."
                    ),
                }
            )

    # delay (commute) / reschedule (everything else): shift the activity to a cleaner window.
    for index, activity in enumerate(activities):
        series = forecast_pm25_by_hour.get(str(index)) or []
        best = _best_later_departure(series, float(activity.get("duration_minutes", 0.0)))
        if best is None:
            continue
        offset, reduction = best
        label = activity.get("label") or f"Activity {index + 1}"
        handled_labels.add(label)
        if activity.get("activity_type") == "commute":
            suggestions.append(
                {
                    "action": f"Leave {offset} minutes later",
                    "kind": "delay",
                    "estimated_reduction_pct": reduction,
                    "rationale": (
                        f"PM2.5 along {label} is forecast to fall by {reduction:g}% "
                        f"if you depart {offset} minutes later."
                    ),
                }
            )
        else:
            suggestions.append(
                {
                    "action": f"Move {label} {offset} minutes later",
                    "kind": "reschedule",
                    "estimated_reduction_pct": reduction,
                    "rationale": (
                        f"Rescheduling {label} by {offset} minutes lowers its forecast "
                        f"PM2.5 by {reduction:g}%."
                    ),
                }
            )

    # avoid-zone: a single dominant source with no better shift available.
    for source in score.sources:
        if source.share_pct <= DOMINANT_SOURCE_SHARE_PCT or source.label in handled_labels:
            continue
        suggestions.append(
            {
                "action": f"Avoid {source.label}",
                "kind": "avoid-zone",
                "estimated_reduction_pct": round(source.share_pct, 1),
                "rationale": (
                    f"{source.label} drives {source.share_pct:g}% of today's estimated "
                    f"exposure; skipping or relocating it removes most of that dose."
                ),
            }
        )
        handled_labels.add(source.label)

    suggestions.sort(key=lambda item: item["estimated_reduction_pct"], reverse=True)
    return suggestions[:MAX_SUGGESTIONS]
