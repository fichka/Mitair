# Mitair Build Plan — Prompts for AI Web-Developer

Source positioning doc: `CONTEXT.md`. Codebase: `Mitair/` (repo already contains an `Mitair` product surface under `Mitair/mobile/src/air/`, backed by FastAPI in `Mitair/backend/`, Supabase in `Mitair/supabase/migrations/`, and trained PM2.5 models in `almaty_air_quality_models/` / `Mitair/backend/ml/air_quality/`).

## Current state (verified by reading the repo)

- **Mobile**: `MitairApp.tsx`, `ProductScreens.tsx`, `productStore.ts` (local + Supabase sync for profile/places/alerts/reports/school follows), `AirMap.native.tsx` / `.web.tsx`, `api.ts`, `types.ts`.
- **Backend**: `routers/air_quality.py` (`overview`, `world`, `cities`, `point`, `history`, `routes`, `predict`, `assistant`), `routers/scans.py` (full photo-analysis pipeline for the sister Mitair product: mock/real vision adapter, explanation engine, heatmap, dashboard, feed, exports — **this is the pattern to clone for Incident-to-Impact**), `services/analysis.py` (`VisionAnalyzer` protocol, `MockVisionAnalyzer`, `YoloVisionAdapter` — swappable mock↔real).
- **DB**: `002_airguardian_product.sql` already has `airguardian_profiles`, `airguardian_places`, `airguardian_alerts`, `airguardian_reports`, `airguardian_report_votes`, `airguardian_school_follows` with RLS.
- **Gap vs CONTEXT.md**: no Personal Exposure Score, no exposure-reduction recommendation engine, no plume/impact-zone prediction, no school status automation, no explainability panel, no model-evaluation surface, no "simulated demo data" labeling, no tiering.

Everything below is scoped to close that gap using the **existing patterns** (mock/real adapter split, service-layer separation, RLS-scoped Supabase tables, tab-based `ProductScreens.tsx`).

---

## Stage 1 — Personal Exposure Digital Twin

### Task 1.1 — Backend: exposure scoring service + endpoint
```
ROLE: Senior FastAPI backend engineer working in Mitair/backend/app.

CONTEXT: Study app/services/analysis.py for the mock/real adapter pattern (Protocol + MockX + RealXAdapter,
selected in a `_build_x()` factory like in routers/scans.py). Study routers/air_quality.py for router
conventions (async def, dict[str, Any] returns, Settings from app.config). Study app/schemas.py for Pydantic
model style (ConfigDict(from_attributes=True), Annotated + StringConstraints).

TASK: Create app/services/exposure.py implementing a Personal Exposure Digital Twin scorer.
- Define `ExposureSource` (label: str, share_pct: float, pm25_dose: float) and `ExposureScore`
  (score_0_100: int, level: "Low"|"Medium"|"High"|"Very High", sources: list[ExposureSource]) dataclasses.
- Define protocol `ExposureModel` with `.score(*, profile: dict, activities: list[dict], forecast_pm25: dict) -> ExposureScore`.
- Implement `HeuristicExposureModel`: combine each activity's (duration_minutes, pm25_at_location, activity_type
  in "commute"|"walk"|"run"|"stationary", transport_speed_kph) into a dose using minute-weighted PM2.5 exposure,
  with a breathing-rate multiplier per activity_type (running > walking > stationary) and a sensitivity
  multiplier from health_tags (child/older-adult/asthma/pregnancy/athlete -> higher weight; general -> 1.0).
  Normalize total dose to 0-100 against a daily WHO-guideline reference dose. Sort sources by share_pct desc.
- Add `app/schemas.py` models: `ActivityIn` (label, activity_type, duration_minutes, latitude, longitude,
  transport_speed_kph: float | None), `ExposureRequest` (health_tags: list[str], activities: list[ActivityIn]),
  `ExposureSourceOut`, `ExposureScoreOut`.
- Add to routers/air_quality.py: `POST /air-quality/exposure` accepting ExposureRequest, resolving PM2.5 per
  activity via the existing point-forecast helper used by `/point`, and returning ExposureScoreOut.

CONSTRAINTS: No new third-party deps. Keep the mock/heuristic model swappable behind the same Protocol pattern
used elsewhere so a future ML model can replace it without touching the router. Do not touch scans.py.

ACCEPTANCE: `POST /air-quality/exposure` with a sample payload (school commute + evening walk + return commute)
returns a score, a level, and sources whose share_pct sums to ~100. Add a pytest in backend/tests mirroring the
style of existing tests, covering: high-duration commute dominates the breakdown; child health_tag raises score
vs general for identical activities.
```

### Task 1.2 — Backend: "Reduce My Exposure" recommendation engine
```
ROLE: Same backend engineer, continuing app/services/exposure.py.

CONTEXT: Task 1.1's ExposureModel now returns a score + sources. routers/air_quality.py's `/routes` endpoint
already returns SafeRoute options with exposure_score per route (see app/schemas.py / air_quality.py `routes`
handler and mobile/src/air/types.ts `SafeRoute`).

TASK: Add `recommend_reductions(score: ExposureScore, activities: list[ActivityIn], forecast_pm25_by_hour: dict,
route_options: list[dict]) -> list[dict]` to services/exposure.py. Generate up to 4 ranked suggestions, each:
{ action: str (e.g. "Leave 35 minutes later"), kind: "delay"|"reroute"|"reschedule"|"avoid-zone",
  estimated_reduction_pct: float, rationale: str }. Rules:
- "delay": scan forecast_pm25_by_hour for the activity's hour window; if a later departure within +60min lowers
  average PM2.5 by >=10%, propose it with the measured pct drop.
- "reroute": if any route_options[].exposure_score is materially lower than the current one, propose "Choose the
  <label> route" with pct = (current_exposure - alt_exposure) / current_exposure * 100.
- "reschedule": for non-commute activities, mirror the delay logic against forecast_pm25_by_hour.
- "avoid-zone": if a source's pm25_dose disproportionately dominates share_pct (>35%), suggest avoiding that
  location/time.
Sort by estimated_reduction_pct desc, cap at 4. Add `total_estimated_reduction_pct` = weighted combination
(not naive sum — apply diminishing returns: 1 - product(1 - pct_i/100)).

Wire into router as `POST /air-quality/exposure/reduce` (body: ExposureRequest, response: { suggestions: [...],
total_estimated_reduction_pct: float }).

ACCEPTANCE: Given a demo payload where an alternate route halves exposure_score, the response includes a
"reroute" suggestion whose estimated_reduction_pct matches the computed delta, and total_estimated_reduction_pct
is strictly less than the sum of individual suggestions (diminishing returns holds).
```

### Task 1.3 — DB: exposure event log
```
ROLE: Backend engineer authoring a Supabase migration.

CONTEXT: Follow the exact style of Mitair/supabase/migrations/002_airguardian_product.sql: `create table if
not exists`, RLS enabled + owner-scoped policies, text/uuid PK conventions already used for
airguardian_places/airguardian_alerts.

TASK: Create Mitair/supabase/migrations/003_exposure_twin.sql with:
- `airguardian_exposure_snapshots(id text pk, user_id uuid fk auth.users, score int check 0-100, level text,
  sources jsonb not null default '[]', suggestions jsonb not null default '[]',
  total_estimated_reduction_pct numeric, created_at timestamptz default now())`.
- RLS: owner-only all (auth.uid() = user_id), matching the pattern of `places_owner_all` /
  `alerts_owner_all` in 002_airguardian_product.sql.

ACCEPTANCE: Migration applies cleanly after 002; policy names don't collide with existing ones.
```

### Task 1.4 — Frontend: "Your Exposure Today" card
```
ROLE: Senior React Native (Expo) engineer working in Mitair/mobile/src/air.

CONTEXT: Read ProductScreens.tsx for the existing tab/card visual language (spacing, ui.tsx primitives) and
productStore.ts for ProductState/ProductProfile shape and the AsyncStorage+Supabase sync pattern. Read
types.ts for existing response shapes (SafeRoute, HourlyForecast) — extend it, don't fork a parallel type
system. Read api.ts for the fetch-wrapper convention (authHeaders, throw on !response.ok, typed return).

TASK:
1. In types.ts, add: ExposureSource, ExposureScore (mirroring Task 1.1's ExposureScoreOut),
   ExposureSuggestion, ExposureReductionResponse (mirroring Task 1.2).
2. In api.ts, add `fetchExposureScore(apiBaseUrl, request: ExposureRequest)` and
   `fetchExposureReductions(apiBaseUrl, request: ExposureRequest)` following the existing fetch pattern exactly
   (same error-throw style as fetchPointDetail).
3. Create mobile/src/air/ExposureTwin.tsx exporting `ExposureCard`: shows "Your Exposure Today", the
   score/100 with level-colored badge (reuse existing color tokens from theme.ts if present, else match
   AQI color bands already used in ui.tsx), a horizontal stacked bar of top sources with % labels, and a
   "Reduce My Exposure" button.
4. Tapping the button opens a bottom sheet / modal listing suggestions from fetchExposureReductions, each
   with action, estimated_reduction_pct, rationale, and a closing line:
   "Suggested changes may reduce today's estimated PM2.5 exposure by {total_estimated_reduction_pct}%."
5. Mount `<ExposureCard />` at the top of the "overview" tab in MitairApp.tsx / ProductScreens.tsx,
   deriving `activities` for the request from the user's `places` (home/school/work) in productStore
   ProductState — build a simple default daily itinerary (home→school commute, school stay, return commute)
   when no explicit itinerary exists.

CONSTRAINTS: Match existing component style (functional components, existing spacing/typography tokens, no
new UI library). Must render correctly in both AirMap.native.tsx and AirMap.web.tsx contexts since this repo
targets Expo web too — do not import RN-only APIs without a .web-safe fallback if ui.tsx doesn't already
abstract them.

ACCEPTANCE: Overview tab shows a live exposure score sourced from the backend (not hardcoded), the Reduce
button round-trips to /air-quality/exposure/reduce, and the measured total reduction % renders exactly as
returned by the API (no client-side re-derivation).
```

---

## Stage 2 — Incident-to-Impact Engine

### Task 2.1 — Backend: incident vision analysis (clone scans.py's adapter pattern)
```
ROLE: Backend engineer working in Mitair/backend/app.

CONTEXT: routers/scans.py + services/analysis.py implement the exact pipeline needed here for the sister
product (mock/real vision adapter behind a Protocol, image validation via validate_image_bytes in
app/validation.py, storage via services/storage.py). Reuse these primitives; do not reinvent image handling.

TASK: Create app/services/incident_vision.py:
- `IncidentClassification` dataclass: category ("Smoke"|"Dust"|"Haze"|"Other"), confidence: float,
  visibility_score: float.
- `IncidentVisionAnalyzer` Protocol with `.classify(*, image_bytes: bytes | None, note: str) -> IncidentClassification`.
- `MockIncidentVisionAnalyzer`: same seeded-hash-to-deterministic-output approach as MockVisionAnalyzer in
  services/analysis.py (hash image bytes or note+coords to seed an rng, pick category weighted by keyword
  hints in `note`, e.g. "smoke"/"fire" -> Smoke).
- `_build_incident_analyzer()` factory mirroring `_build_analyzer()` in scans.py, reading the same
  Settings.yolo_* config for a future real adapter swap-in point (stub the real branch to fall back to mock
  for now, matching YoloVisionAdapter's fallback-on-missing-config behavior).

ACCEPTANCE: classify() is deterministic for identical input (same test-repeatability guarantee as
MockVisionAnalyzer), and returns Smoke/Dust with >0.5 confidence when note text contains matching keywords.
```

### Task 2.2 — Backend: wind-driven plume spread + impact zones
```
ROLE: Backend engineer, same module family.

CONTEXT: app/services/global_air.py and routers/air_quality.py already fetch weather (wind_kph, and check
whether wind direction is available — grep for "wind" across services/global_air.py and services/context.py
before assuming a field name; adapt to whatever field actually exists, adding wind_direction_deg if missing
from the upstream weather provider response mapping).

TASK: Create app/services/plume.py:
- `predict_plume(origin_lat, origin_lon, wind_kph, wind_direction_deg, category) -> list[dict]` returning 4
  entries for horizons [0, 30, 60, 180] (minutes): each `{ horizon_minutes, polygon: list[[lat,lon]],
  centroid_lat, centroid_lon, radius_km }`.
- Model: a cone/ellipse extending downwind, length_km = wind_kph * (horizon_minutes/60) * decay_factor
  (decay_factor ~0.6 to avoid unrealistic straight-line spread), width growing with distance (simple
  Gaussian-plume-inspired widening, not a literal atmospheric solver — this is a demo-grade approximation,
  document that in a docstring). Category affects a base intensity constant (Smoke spreads further than Dust).
  Generate the polygon as N points along the cone edges using bearing math (haversine destination-point
  formula) — check if a haversine helper already exists in services/global_air.py or app/utils before writing
  a new one.
- `find_at_risk_places(zones: list[dict], places: list[dict]) -> list[dict]`: for each zone horizon, point-in-
  polygon (or centroid+radius distance) test against a `places` list (lat/lon/name/type), return
  { place, horizon_minutes, eta_label } for first horizon where risk crosses in.

ACCEPTANCE: Unit test: due-east wind at 20 km/h produces a polygon whose centroid at horizon=60 is
displaced eastward from origin by a plausible distance (not the full 20km — decay applied); a place placed
exactly on that downwind line at ~6km is flagged at horizon>=60 minutes, a place upwind is never flagged.
```

### Task 2.3 — Backend: incident report → impact chain endpoint
```
ROLE: Backend engineer wiring Tasks 2.1 + 2.2 + existing report infra together.

CONTEXT: Read routers/scans.py's create_scan handler end-to-end (image upload → validate → analyze →
explain → persist → to_detail) — the impact endpoint follows the identical Detect→Predict→Explain shape
the CONTEXT.md doc asks for, just for air incidents instead of water scans. Reports are already persisted
client-side via productStore.ts `CommunityReport` + synced to Supabase `airguardian_reports`
(002_airguardian_product.sql) — this task adds the *backend intelligence* on top of that existing table,
it does not replace it.

TASK: Add a new router app/routers/incidents.py, included in app/main.py alongside the existing routers
(check main.py for the `app.include_router(...)` pattern first).
- `POST /incidents/{report_id}/impact`: body { latitude, longitude, category, note, image_base64: str | None,
  nearby_places: list[{name, type, latitude, longitude}] }. Pipeline:
  1. classify via incident_vision (Task 2.1)
  2. look up current wind_kph/direction + nearby sensor PM2.5 delta for the point (reuse services used by
     `/air-quality/point`)
  3. predict_plume (Task 2.2)
  4. find_at_risk_places against nearby_places
  5. compute a `confidence` blending vision confidence + sensor anomaly presence + count of similar recent
     reports within 2km/60min (accept a `similar_report_count` int in the request body rather than querying
     Supabase directly from Python, since reports live in Supabase and this backend doesn't currently hold a
     Supabase client for that table — check app/db.py first in case one already exists before assuming this).
  Return: { classification, wind: {kph, direction_deg}, zones (from 2.2), at_risk_places, confidence,
  summary_text: str } where summary_text is a template like: "Verified {category} incident detected {distance}
  {direction} of your location. Based on current wind conditions, pollution may reach {place} within
  {range} minutes." (fill from computed data, never hardcode a place name).

ACCEPTANCE: Given a synthetic Green-Valley-School-style nearby_places entry downwind, the endpoint's
summary_text and at_risk_places both surface that place with a horizon consistent with Task 2.2's zones.
```

### Task 2.4 — Frontend: wire community report submission to the impact chain
```
ROLE: React Native engineer in mobile/src/air.

CONTEXT: productStore.ts already has CommunityReport + uploadReportImage (Supabase Storage upload) and
ProductScreens.tsx already has a report-creation flow (grep ProductScreens.tsx for "CommunityReport" /
"report" to find the exact screen/handler names before editing — do not assume a component name that
doesn't exist).

TASK:
1. Add `fetchIncidentImpact(apiBaseUrl, payload)` to api.ts calling `POST /incidents/{report_id}/impact`
   (Task 2.3), typed against new `IncidentImpact` type added to types.ts (classification, wind, zones,
   at_risk_places, confidence, summary_text).
2. In the existing report-submission handler, after `uploadReportImage` succeeds (or immediately if no
   image), call fetchIncidentImpact with the report's coords/category/note and the user's saved `places`
   (from ProductState) as `nearby_places`. Store the returned IncidentImpact on the report locally (extend
   CommunityReport type with `impact?: IncidentImpact`) and update `status` to "AI Supported" if
   confidence crosses a threshold you define (document the threshold in a comment — this is a judgment call,
   not derivable from existing code).
3. Surface a result card on the report detail view with the four CONTEXT.md-specified actions as buttons:
   "View Impact Area" (jumps map to the zone), "Notify School" (Task 3.5 dependency — stub a TODO call if
   Stage 3 isn't done yet), "Find Safer Route" (deep-link into the existing routes tab pre-filled with the
   incident zone as an avoid-area), "Explain Prediction" (opens a modal rendering summary_text +
   classification.confidence + wind + at_risk_places — this doubles as the Stage 4 explainability component,
   so build it as a reusable `<ExplainPredictionModal impact={...} />` you can also mount from Forecast/Routes
   later).

ACCEPTANCE: Submitting a report with a photo produces a visible impact summary within the same screen flow,
using only data returned by the backend (no fabricated numbers in the UI).
```

### Task 2.5 — Frontend: impact-zone map overlay
```
ROLE: React Native + web map engineer.

CONTEXT: Read AirMap.native.tsx, AirMap.web.tsx, and mapHtml.ts together — this project renders the native
map via a WebView running mapHtml.ts (check this assumption by reading mapHtml.ts's structure before writing
overlay code) while .web.tsx likely uses a browser-native map library. Any new overlay must be added to BOTH
paths using whatever primitive each already uses for drawing shapes (circles/polygons) — do not introduce a
single cross-platform mapping library if one isn't already present.

TASK: Add a `drawImpactZones(zones: IncidentImpact["zones"])` capability to both map paths: render each
horizon's polygon as a semi-transparent ring, color intensity decreasing with horizon (0min = solid red-orange,
180min = faint), with a small time-label chip ("now", "+30m", "+1h", "+3h") anchored at each polygon's edge
along the downwind bearing. Tapping a zone shows a callout with the same summary_text/confidence used in
Task 2.4's card.

ACCEPTANCE: After submitting a demo smoke report, the map (both native WebView path and web path) visibly
shows four concentric/offset rings expanding downwind, not just a single "Smoke reported" pin.
```

---

## Stage 3 — School Safety

### Task 3.1 — DB: schools registry
```
ROLE: Backend engineer authoring a migration.

CONTEXT: Match 002_airguardian_product.sql conventions exactly (RLS, `text` PK for demo-seedable IDs,
`airguardian_school_follows` already references `school_key text` — reuse that same key space).

TASK: Mitair/supabase/migrations/004_school_safety.sql:
- `airguardian_schools(school_key text pk, name text, city text, latitude double precision, longitude
  double precision, student_count int, status text not null default 'Normal' check (status in ('Normal',
  'Caution','Move Indoors')), status_reason text, status_updated_at timestamptz default now(), is_demo_seed
  boolean not null default true)`.
- `airguardian_school_notifications(id text pk, school_key text fk, triggered_by_report_id text, message text,
  sent_at timestamptz default now())`.
- RLS: public read on airguardian_schools (status must be visible to any parent browsing, mirror the
  `reports_public_read` policy shape from 002); owner-scoped write only via service role (no public insert
  policy — status changes come from the backend, not client apps).
- Seed 3-5 demo Almaty schools via `insert ... on conflict do nothing`, explicitly including a
  "Green Valley School" row near the coordinates already used for demo reports in productStore.ts's
  `initialReports` (read that file's report-smoke-demo coordinates and place this school plausibly
  downwind of them, consistent with the Stage 2 demo scenario).

ACCEPTANCE: Migration applies after 003; `is_demo_seed=true` rows are clearly distinguishable so the app can
badge them "simulated demo data" per CONTEXT.md's requirement to label non-real data.
```

### Task 3.2 — Backend: school status engine + endpoints
```
ROLE: Backend engineer, app/services/school_safety.py.

CONTEXT: Task 2.3's incident endpoint already computes at_risk_places with horizon ETAs. Task 3.1 adds the
schools table (queried via Supabase from the client today — check app/db.py to see whether this FastAPI
backend already talks to Postgres/Supabase directly; if not, this endpoint may need to accept school data as
input rather than querying it, matching how Task 2.3 avoided a direct Supabase dependency — follow whichever
precedent app/db.py establishes).

TASK: Add `compute_school_status(school: dict, current_pm25: float, active_zones: list[dict] | None) -> dict`
returning { status, reason }. Rules: Normal if current_pm25 below a moderate threshold and no zone overlaps
the school; Caution if pm25 elevated OR a zone reaches the school beyond 60min; "Move Outdoor Activities
Indoors" (maps to DB status "Move Indoors") if pm25 unhealthy OR a zone reaches the school within 60min.
Add router app/routers/schools.py: `GET /schools`, `GET /schools/{school_key}/status` (recomputes live from
current pm25 + any active incident zones passed as query/body), `POST /schools/{school_key}/notify-parents`
(body: message, triggered_by_report_id) — writes a notification record and returns it (mark clearly in the
response that this is a simulated/demo notification channel, not a real push/SMS integration, unless one
already exists elsewhere in the repo — check config.py for any SMS/push provider keys before claiming
otherwise).

ACCEPTANCE: Feeding the Green Valley School coordinates + a Task 2.2-style zone that reaches it within 45-70
minutes flips status to "Move Indoors" with a reason string mentioning the incident.
```

### Task 3.3 — Frontend: School tab wiring
```
ROLE: React Native engineer, ProductScreens.tsx "school" tab.

CONTEXT: `followedSchools: string[]` already exists in productStore ProductState and syncs to
`airguardian_school_follows`. Find the current School tab render function in ProductScreens.tsx before
adding new UI — extend it, don't duplicate it.

TASK:
1. Add fetchSchools/fetchSchoolStatus/notifySchoolParents to api.ts + types.ts (School, SchoolNotification).
2. School tab: list followed schools with a status banner (color-coded Normal/Caution/Move Indoors) and
   status_reason text. If any followed school's status is not Normal, surface a prominent alert at the top of
   the Overview tab too (reuse the SmartAlert kind="school" pattern already defined in productStore.ts's
   SmartAlert type).
3. Wire Task 2.4's "Notify School" button to `notifySchoolParents`, and show sent notifications in the School
   tab as a feed item.
4. Any school row seeded via `is_demo_seed=true` (Task 3.1) must render a small "Simulated demo data" badge.

ACCEPTANCE: Toggling a demo incident (Stage 2 flow) visibly changes Green Valley School's status banner and
produces a notification feed entry, without a full app reload.
```

---

## Stage 4 — Explainability & Model Evaluation

### Task 4.1 — Backend: model evaluation endpoint
```
ROLE: Backend engineer, app/routers/air_quality.py (or a new routers/model_eval.py if main.py's
include_router list suggests one router per domain — check main.py first).

CONTEXT: almaty_air_quality_models/reports/evaluation_metrics.json and metrics_summary.csv already contain
MAE/RMSE per horizon (read these files to get the exact schema before writing the endpoint — do not invent
field names). Mitair/backend/ml/air_quality/weights/model_manifest.json describes the deployed model.

TASK: Add `GET /air-quality/model-evaluation` returning the contents of evaluation_metrics.json reshaped as
{ horizons: [{ horizon_hours, mae, rmse, baseline_mae, baseline_rmse, improvement_pct }], model_manifest:
{...contents of model_manifest.json...} }, where baseline_* comes from whatever baseline comparison already
exists in the reports directory (persistence/climatology baseline — check metrics_summary.csv columns; if no
baseline is present in the existing reports, compute a naive "last known value" baseline server-side from
recent history data instead of fabricating numbers).

ACCEPTANCE: Endpoint returns real numbers sourced from the existing reports/ files, not placeholders.
```

### Task 4.2 — Frontend: Model Evaluation + Impact metrics panel
```
ROLE: React Native engineer, "analytics" tab in ProductScreens.tsx.

CONTEXT: This tab already exists per types.ts's AirTab union ("analytics"). Find its current content before
extending.

TASK: Add a "Model Evaluation" section: bar/line comparison of MAE per horizon (1h/6h/12h/24h) vs baseline,
sourced from Task 4.1's endpoint — reuse whatever charting approach is already used elsewhere in the app
(grep for any existing chart component before adding a new charting dependency). Add an "Impact" section
showing product-level demo metrics: average avoidable exposure reduction (derive from the
`total_estimated_reduction_pct` values returned by Stage 1's endpoint, aggregated client-side across the
session — label this "session demo metric", not a claimed production statistic), alert lead time (from
Task 2.3's horizon data on triggered incidents this session).

ACCEPTANCE: Panel renders live numbers from the backend/session state, and every number that is
demo-session-derived (not from real historical data) is visibly labeled as such per CONTEXT.md's requirement.
```

### Task 4.3 — Frontend: reusable Explain Prediction component
```
ROLE: React Native engineer.

CONTEXT: Task 2.4 already sketched `<ExplainPredictionModal impact={...} />` for incidents. Generalize it.

TASK: Refactor into `mobile/src/air/ExplainPrediction.tsx` exporting a generic
`<ExplainPredictionCard factors={ { label, value, weight }[] } confidence={number} summary={string} />`,
reusable from: the incident impact card (Task 2.4), the forecast tab (explain why today's forecast is what
it is — factors: recent trend, wind, historical pattern), and the routes comparison (why route A scores lower
exposure than route B — factors: distance through high-PM segments, duration, time-of-day). Each call site
supplies its own factors array; the component only renders.

ACCEPTANCE: Same visual component appears in three tabs (community/incident, forecast, routes) with
context-appropriate factors, no copy-pasted modal markup across files.
```

---

## Stage 5 — Business Model, Positioning & Demo Polish

### Task 5.1 — Tier gating scaffold
```
ROLE: React Native engineer, productStore.ts + ProductScreens.tsx.

CONTEXT: ProductProfile currently has no plan/tier field.

TASK: Add `plan: "Free" | "Plus" | "Schools" | "Cities"` to ProductProfile (default "Free"), synced to
Supabase like the rest of the profile (extend syncStateToSupabase's upsert payload — also add the column to
a new migration 005_plan_tiers.sql on airguardian_profiles, following the ALTER TABLE style consistent with
how the other migrations add columns/tables). Gate: multiple saved profiles/itineraries and exposure history
(beyond today) behind Plus; the Model Evaluation + city-wide incident analytics view behind Schools/Cities.
Gating = a simple upsell card in place of the feature, not a hard block — this is a demo, not a real paywall
(do not integrate a real payment provider unless one is already present in the repo — check package.json /
config.py for Stripe or similar before assuming there is none).

ACCEPTANCE: Switching `plan` in a debug/profile screen changes which sections render full content vs an
upsell card, with copy matching CONTEXT.md's Free/Plus/Schools/Cities feature lists.
```

### Task 5.2 — Seed a deterministic judge demo scenario
```
ROLE: Backend engineer, app/services/seed.py.

CONTEXT: Read seed.py's current seeding approach for the Mitair scans product (likely seeds demo Scan rows)
before adding a parallel seed path — match its style (idempotent, safe to re-run).

TASK: Add `seed_airguardian_demo_scenario()`: ensures the Task 3.1 Green Valley School row exists, ensures a
"smoke near school" community report exists at a location/time such that Task 2.2's plume model + Task 3.2's
status engine deterministically produce a "Move Indoors" status when the impact endpoint is called with wind
blowing toward the school — i.e. pick fixed demo wind_direction_deg/kph inputs (or a fixed mock point) so the
judge demo reproduces reliably rather than depending on live weather. Clearly log/comment that this seed path
is for demo purposes.

ACCEPTANCE: Running the seed then walking through Stage 2's flow (submit report → impact → School tab)
reliably reproduces the CONTEXT.md "smoke near school" scenario end-to-end without relying on real-time
weather variance.
```

### Task 5.3 — Positioning copy pass
```
ROLE: Frontend/copy engineer touching Onboarding.tsx and any marketing/about strings.

CONTEXT: CONTEXT.md gives exact target phrasing: "Mitair is an AI exposure prevention platform that
predicts how pollution will affect a specific person, identifies emerging environmental incidents and
recommends the action that minimizes their exposure." and "Mitair is built as a global platform,
starting with parents and schools as the highest-impact entry market."

TASK: Update Onboarding.tsx's headline/subhead copy to lead with the exposure-prevention positioning (not
"AQI monitoring app" framing), and reference parents/schools as the initial audience in the onboarding flow's
value-prop screen. Do not touch functional logic in this file, copy only.

ACCEPTANCE: First onboarding screen's headline matches the "measures the decision, not just the air" framing
from CONTEXT.md, in the app's existing supported languages if Onboarding.tsx already has i18n hooks (check
i18n.ts before assuming English-only).
```

---

## How to use this doc

Feed each fenced prompt block to the AI web-developer **one at a time, in order within a stage** (later tasks
in a stage assume earlier ones landed — e.g. 2.4 needs 2.1-2.3's endpoint). Stages 1 and 2 are the two
CONTEXT.md calls "the winning MVP combination" (Personal Exposure Digital Twin + Incident-to-Impact Engine);
do those first if time-boxed. Stage 3 (School Safety) is the demo payoff that ties 1+2 together. Stages 4-5
are what turn a working prototype into something that scores on the "quality of solution," "MVP," and
"business model" rubric lines from CONTEXT.md.
