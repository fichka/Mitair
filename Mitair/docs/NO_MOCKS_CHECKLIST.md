# Mitair — Run Without Mocks: deployment checklist

Tracks the "Function Fully Without Mocks" review. Code fixes are done; the items
below are the deployment/infra steps that switch the real paths on.

## Done in code (verified: backend 87 tests pass, `tsc --noEmit` clean)

- **B1** — real incident classifier branch in `YoloIncidentVisionAdapter.classify`
  (`app/services/incident_vision.py`), and the client now sends the photo as
  `image_base64` (`MitairApp.uriToBase64` → `fetchIncidentImpact`).
- **B2** — `fetchSchools` reads `airguardian_schools` from Supabase (backend
  `/schools` is fallback only); `POST /schools/{key}/status` accepts real school
  coords in the body.
- **B4** — the demo wind override is gated behind `MITAIR_DEMO_MODE` (default
  off); production never hijacks live wind.
- **B5** — `city_detail.forecast_source` no longer falsely claims the LightGBM
  model; it honestly reports Open-Meteo CAMS.
- **P1–P4 / B3 writes** — `airguardian_reports.impact`, `airguardian_school_follows`,
  `airguardian_report_votes`, `airguardian_exposure_snapshots`, and
  `airguardian_school_notifications` are now written by the client
  (`productStore.ts` + `ExposureTwin.tsx` + `MitairApp.tsx`), guarded by
  `SUPABASE_IS_CONFIGURED`. Migration `006_impact_and_notifications.sql` adds the
  `impact` column and the notifications insert policy.

## C1 — backend production env (providers off demo)

```
MITAIR_VISION_PROVIDER=yolo
MITAIR_YOLO_INFERENCE_URL=https://<your-incident-classifier>/classify
MITAIR_YOLO_API_KEY=<key>            # optional
MITAIR_WEATHER_PROVIDER=open-meteo    # scans context only
MITAIR_OBJECT_CONTEXT_PROVIDER=osm    # scans context only
MITAIR_EXPLANATION_PROVIDER=llm       # scans explanation only
MITAIR_LLM_API_URL=...  MITAIR_LLM_API_KEY=...
MITAIR_STORAGE_PROVIDER=supabase
MITAIR_SEED_ON_STARTUP=false          # stop seeding demo scans
MITAIR_SUPABASE_AUTH_REQUIRED=true    # if login mandatory
MITAIR_DEMO_MODE=false                # true only for the judge walkthrough
```

## C3 — Supabase + migrations

- Provision a Supabase project. Backend env: `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `DATABASE_URL` (pooler).
- Expo `.env.local`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  (replace the `your-project-ref` / `sb_publishable_...` placeholders — else all
  sync/auth/storage silently no-op).
- Apply migrations **in order**: `001 → 002 → 003 → 004 → 005 → 006`.
  Ordering matters: `005` adds `airguardian_profiles.plan`, which the client
  already upserts — a missing `005` makes every profile upsert 400.
- Seed real schools into `airguardian_schools` with `is_demo_seed=false` (keep the
  4 demo rows for the judge demo).

## C4 — API base URL

Set `EXPO_PUBLIC_API_BASE_URL` to the deployed HTTPS backend. Local dev: web uses
`http://127.0.0.1:8001/api/v1`, Android emulator uses `http://10.0.2.2:8001/api/v1`.
Backend binds `:8001` (`--host 0.0.0.0` for physical devices/LAN).

## Remaining (infra / out-of-repo, not code)

- Deploy a real smoke/dust/haze scene classifier behind `MITAIR_YOLO_INFERENCE_URL`
  (response `{category, confidence, visibility_score}`). No such model ships in-repo.
- Real parent-notification delivery (Expo Push / Twilio / SNS) — notifications are
  now persisted but still `channel:"simulated-demo"` until a provider is wired.
- Cross-device **read/hydration**: writes now populate every table, but
  `loadProductState` still hydrates from local AsyncStorage only. To show another
  device's cloud data (places/reports/follows/snapshots) on first load, add a
  Supabase pull in `loadProductState`.
- Optional honesty cleanups: delete legacy `AirQualityApp.tsx` + `fetchAirQualityOverview`
  (dead hardcoded `/overview`); badge/remove the 2 `initialReports` demo rows.

## Verify end-to-end (no mocks)

1. `cd Mitair/backend && python -m pytest -q` (87 pass).
2. `cd Mitair/mobile && npm run typecheck` (clean).
3. Configure Supabase + providers + `MITAIR_DEMO_MODE=false`; submit a report
   with a photo → classifier category from pixels → live wind → plume → School tab
   from a real `airguardian_schools` row → notify parents → reload: `impact`,
   follows, votes, and exposure snapshots are present in Supabase.
