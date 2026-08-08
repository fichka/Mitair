# Mitair

Mitair is a universal Expo + FastAPI environmental-safety platform for Android and responsive web. It turns worldwide air-quality estimates, weather, forecasts, community evidence and personal preferences into clear daily decisions.

Mitair is the active application exported by `mobile/App.tsx`. The repository's earlier microplastic console remains available in `mobile/LegacyApp.tsx` for compatibility and research reference.

## Strong v1 product surfaces

- **Overview** — current AQI, PM2.5, PM10, weather, personal risk, best outdoor window, saved places and incidents.
- **Global Map** — real Leaflet/OpenStreetMap map with 24 worldwide city nodes, live and +1/+3/+6/+12/+24 hour AQI, PM2.5, PM10, temperature, wind and rain layers.
- **Forecast** — 24-hour pollutant chart, confidence disclosure and explainable forecast factors.
- **Safe Routes** — real OpenStreetMap route geometry with CAMS exposure estimates for walking, running, cycling and school trips.
- **AI Health Copilot** — contextual guidance, quick actions and microphone speech-to-text on supported Android/iOS/web runtimes.
- **Community** — pollution reports, optional photo, anonymous mode, confirmations, rejection signals and verification levels.
- **School Safety** — school-day forecast, activity status, parent alerts, nearby verified incidents and shareable guidance.
- **Saved Places and Smart Alerts** — private local-first persistence with Supabase synchronization when configured.
- **Historical Analytics** — seven days of CAMS history, daily metrics and an explainable summary.
- **Profile** — Google/email authentication, health-sensitivity profiles, language and AQI standard preferences.
- **Production states** — skeleton loading, last-known offline fallback, empty states, provider errors and permission-denied guidance.

Desktop uses full left navigation. Mobile uses Home, Map, Copilot, Community and Profile tabs, with the remaining tools available in Profile and a persistent **+ Report** action.

## Data provenance

- Current global air data and atmospheric forecasts: **Open-Meteo Air Quality / CAMS**.
- Weather: **Open-Meteo global weather forecast**.
- Basemap and route geometry: **OpenStreetMap / Leaflet** and the public OSM routing service.
- Arbitrary-coordinate and route exposure values are explicitly labeled **Estimated**. They are not presented as readings from a physical sensor.
- OpenAQ v3 was evaluated, but it requires an `X-API-Key`; production station ingestion should add that key and preserve its station metadata.
- The bundled residual LightGBM weights are valid **only for Almaty**. Every other city is labeled as CAMS forecast data; the application never claims that the Almaty model is global.

## Repository layout

```text
mobile/
  App.tsx                         Mitair entry point
  src/air/MitairApp.tsx      application shell and state orchestration
  src/air/ProductScreens.tsx      strong-v1 screens and functional modals
  src/air/AirMap.*.tsx            web/native Leaflet bridge
  src/air/productStore.ts         local-first state + Supabase sync
backend/
  app/routers/air_quality.py      world, city, point, history, route, assistant and ML APIs
  app/services/global_air.py      Open-Meteo/CAMS and OSM routing adapters
  ml/air_quality/                 Almaty-only trained LightGBM package
supabase/migrations/
  001_air_quality.sql             air measurements and forecasts
  002_airguardian_product.sql     profiles, places, alerts, reports, votes and report media
modal_air_quality.py              Modal-hosted Almaty inference API
docs/design-references/           supplied IQAir/Weather/Slopes/Oportun/Strava/Duolingo references
```

## Run locally

Port `8000` is occupied by another Docker project on the target workstation, so Mitair defaults to `8001` locally.

```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001

cd ..\mobile
copy .env.local.example .env.local
npm ci
npm run web
```

Android emulator builds use `http://10.0.2.2:8001/api/v1` by default. A physical device needs `EXPO_PUBLIC_API_BASE_URL` set to a reachable HTTPS backend or LAN host.

## Verification

```powershell
cd backend
python -m pytest -q

cd ..\mobile
npm run typecheck
npm run build:web
npx expo export --platform android --output-dir dist-android
```

Current result: **55 backend tests pass**, TypeScript passes, and the Vercel web export succeeds.

## Deployment

See [docs/AIR_DEPLOYMENT.md](docs/AIR_DEPLOYMENT.md) for Vercel, Supabase, Google OAuth, Modal, CORS, STT and Android instructions.

## Almaty model results

| Horizon | Persistence MAE | Model MAE | Improvement |
|---:|---:|---:|---:|
| 1 hour | 2.624 | 2.383 | 9.2% |
| 6 hours | 6.981 | 5.466 | 21.7% |
| 12 hours | 8.559 | 6.499 | 24.1% |
| 24 hours | 7.941 | 7.234 | 8.9% |

The inference API requires at least 169 UTC hourly timestamps. Production should score all available Almaty stations together and upsert the four horizons once per hourly batch.
