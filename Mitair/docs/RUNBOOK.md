# Mitair — Deployment & Operations Runbook

Operational guide for running Mitair in production. Covers backend
deployment, mobile distribution, on-call procedures, and disaster recovery.

> Audience: engineering on-call.

---

## 1. System overview

```
Android (Expo) ──HTTPS──▶ FastAPI backend ──▶ Postgres / SQLite
   AsyncStorage              /api/v1/*           Supabase Storage
   Offline queue             rate-limit + auth   Open-Meteo (weather)
                             vision adapter      Overpass (OSM)
                             explanation engine  YOLO endpoint (optional)
                             storage abstraction LLM endpoint (optional)
```

Adapters are **fail-soft**: any misconfigured or unreachable provider falls
back to the deterministic mock/rule engine. The volunteer workflow never
blocks on optional providers.

---

## 2. Environments

| Env | Backend | Database | Storage | Providers |
| --- | --- | --- | --- | --- |
| **Dev** | uvicorn 127.0.0.1:8000 | SQLite `data/mitair.db` | Local FS | all `demo` / `mock` |
| **Staging** | Containerised | Postgres single instance | Supabase Storage | YOLO/LLM optional; weather/OSM live |
| **Prod** | Containers behind TLS LB | Managed Postgres / Supabase pooler | Supabase Storage | YOLO/LLM enabled when keys provisioned |

Mobile build channels:

| Channel | Command | API target |
| --- | --- | --- |
| Dev | `npm run android` | `http://10.0.2.2:8000/api/v1` |
| Staging APK | `npm run android:assemble-release` | staging URL |
| Play release | `npm run android:bundle-release` | prod URL |

---

## 3. Required environment variables

### Backend (`MITAIR_*`)

Database & networking
- `MITAIR_API_PREFIX` (default `/api/v1`) — keep in sync with mobile.
- `MITAIR_BASE_URL` — used to build asset URLs for the local storage backend.
- `MITAIR_DATABASE_URL` / `DATABASE_URL` — Postgres in prod. Supabase pooler
  on port `6543` is auto-detected; `pgbouncer` query param is stripped.
- `MITAIR_CORS_ORIGINS` — comma-separated allowed Origins.

Security
- `MITAIR_PUBLIC_API_KEY` — when set, all write endpoints require header
  `x-mitair-api-key`. Mobile pairs it via `EXPO_PUBLIC_MITAIR_API_KEY`.
- `MITAIR_RATE_LIMIT_WINDOW_SECONDS` (default 60)
- `MITAIR_READ_RATE_LIMIT` (default 240) — GETs per window.
- `MITAIR_WRITE_RATE_LIMIT` (default 30) — POST/PUT/PATCH/DELETE per window.
- `MITAIR_UPLOAD_RATE_LIMIT` (default 10) — `POST /scans` per window (protects YOLO cost).

Storage
- `MITAIR_STORAGE_PROVIDER` — `local` or `supabase`.
- `MITAIR_SUPABASE_URL`, `MITAIR_SUPABASE_SERVICE_ROLE_KEY`,
  `MITAIR_SUPABASE_STORAGE_BUCKET` — required when supabase is selected.

Providers
- `MITAIR_WEATHER_PROVIDER` — `demo` or `open-meteo`.
- `MITAIR_OBJECT_CONTEXT_PROVIDER` — `demo` or `osm`.
- `MITAIR_VISION_PROVIDER` — `mock` or `yolo`. YOLO needs
  `MITAIR_YOLO_INFERENCE_URL`, optional `_API_KEY`, `_AUTH_SCHEME`,
  `_TIMEOUT_SECONDS`, `_MAX_RETRIES`, `_RETRY_BACKOFF_SECONDS`.
- `MITAIR_EXPLANATION_PROVIDER` — `rule` or `llm`. LLM needs
  `MITAIR_LLM_API_URL`, `_API_KEY`, `_MODEL`, `_TIMEOUT_SECONDS`,
  `_MAX_RETRIES`, `_RETRY_BACKOFF_SECONDS`.

Misc
- `MITAIR_DEFAULT_MAP_PROVIDER` (default `osm`) — surfaced by `/maps/config`.
- `MITAIR_GOOGLE_MAPS_API_KEY` — surfaced by `/maps/config`. Mobile needs
  its own `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` for the native map.
- `MITAIR_SEED_ON_STARTUP` (default `true`) — disable on prod once real
  data exists.

### Mobile (`EXPO_PUBLIC_*`)

- `EXPO_PUBLIC_API_BASE_URL` — full URL including `/api/v1`.
- `EXPO_PUBLIC_MITAIR_API_KEY` — must match backend.
- `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` — if empty, the in-app map placeholder is
  rendered instead of MapView (no crash).

---

## 4. Backend deploy

1. Build a container image with `app/`, `requirements.txt`, and empty
   `data/`, `data/uploads/`, `data/overlays/` directories.
2. **Schema**: backend currently uses `Base.metadata.create_all` at startup.
   Before any destructive schema change introduce Alembic
   (`alembic init alembic` + revision per change).
3. Roll the new image with `MITAIR_SEED_ON_STARTUP=false` once real data
   exists in prod.
4. Smoke test from outside the VPC:
   ```bash
   curl -fsS https://api.example.com/health
   curl -fsS https://api.example.com/api/v1/scans?limit=1
   ```
5. Confirm `/health` returns `status: ok`. `status: degraded` only means an
   optional provider is unhealthy — Mitair keeps serving via fallbacks.

---

## 5. Mobile distribution

1. `cd Mitair/mobile`
2. Populate `.env.local` with prod values (see RELEASE_APK.md).
3. `npm ci && npm run typecheck`
4. `npm run android:prebuild`
5. `npm run android:bundle-release` → upload AAB to Play Console
   (`android/app/build/outputs/bundle/release/app-release.aab`).
6. Stage in Play Console "Internal testing" track first; promote to closed
   testing after smoke-checks pass on 3+ device classes.

Mobile smoke checklist:
- Top bar shows "Mitair" brand and an in-line title.
- All 4 tabs render content (no clipped Capture/Community).
- Burger drawer opens, navigation rail fills the modal.
- With airplane mode ON, submitting a scan queues it (pending pill shows
  `1`), and disabling airplane mode auto-flushes.
- With `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` empty, Atlas shows the placeholder.

---

## 6. Monitoring & alerting

Required signals:
- HTTP 5xx rate on `/api/v1/*` over 5 minutes (alert above 1%).
- Latency p95 on `POST /api/v1/scans` (alert above 5s — YOLO call).
- `/health` overall status (alert when `unreachable` for 3 polls in a row).
- Database connection pool saturation (Postgres `numbackends` vs `max_connections`).
- Supabase Storage bucket size growth (cost guardrail).
- 429 rate from rate limiter (signal for bot activity or under-provisioning).

Recommended logging:
- Structured JSON per request: method, path, status, duration_ms, ip_hash,
  api_key_present, bucket.
- Adapter fallback events: log when YOLO/LLM falls back to mock/rule and
  why (timeout vs HTTP error vs invalid payload).

---

## 7. Incident playbook

### Backend returns 5xx
1. Check container logs for stack traces.
2. Curl `/health` — is `providers.weather` / `providers.osm` /
   `providers.yolo` / `providers.llm` `unreachable`?
   - If yes, that single provider is degraded; user impact is partial.
   - Adapter fallbacks should still allow scans to complete.
3. Curl `GET /api/v1/scans?limit=1` to isolate database connectivity vs
   provider issues.
4. If database is the culprit, check pool saturation and Supabase pooler
   status.

### Mobile users report blank screens
1. They are on a stale build that pre-dates the offline-banner fix.
   Promote the latest Play release.
2. If on the latest build but stuck, ask them to toggle airplane mode and
   tap Retry — banner state will resolve.
3. If the burger drawer is still empty, the rail flex fix never made it to
   that build — rebuild and republish.

### Map crashes on Atlas tab
1. Confirm `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is set in the production
   build's `.env.local` (or `extra.googleMapsApiKey`).
2. Confirm the key is whitelisted for the **Android Maps SDK** in Google
   Cloud Console with package name `ai.mitair.app`.
3. Rebuild and ship — runtime config changes do **not** affect the native
   manifest; the placeholder will keep rendering otherwise.

### Rate limit storm
1. Inspect logs for repeated IPs — the limiter is per-IP per bucket.
2. If a legitimate user is locked out, increase `WRITE_RATE_LIMIT` or
   `UPLOAD_RATE_LIMIT` temporarily.
3. For prolonged abuse, place an upstream WAF rule.

---

## 8. Disaster recovery

- **Database snapshot policy**: nightly logical backup (`pg_dump`) retained
  for 14 days, plus continuous WAL archive for the last 24 hours.
- **Storage snapshot**: Supabase has its own retention; for `local`
  storage, rsync `data/uploads/` and `data/overlays/` to a separate bucket
  on the same cadence as the database backup.
- **Restore drill**: run quarterly. Spin up a staging container pointing
  at the most recent backup, then run pytest. The drill is documented as
  passing when `pytest` exits 0 and a manual `POST /api/v1/scans` returns
  a valid `ScanDetail`.
- **Mobile rollback**: keep the previous Play AAB in the Console; staged
  rollouts default to 20% so a halt + rollback is feasible within the
  same business day.

---

## 9. Periodic tasks

| Cadence | Task |
| --- | --- |
| Daily | Eyeball `/health` and the 5xx dashboard. |
| Weekly | Review rate-limit 429 counts; tune thresholds. |
| Monthly | Rotate `MITAIR_PUBLIC_API_KEY` and `YOLO_API_KEY` / `LLM_API_KEY`. |
| Quarterly | DR restore drill (section 8). |
| Quarterly | `pip install -U` dry run; review `npm audit`. |
| Each release | Run the mobile smoke checklist (section 5). |
