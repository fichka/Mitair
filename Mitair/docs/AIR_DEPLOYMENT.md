# Mitair deployment

## Web on Vercel

Set the Vercel project root to `mobile`. `mobile/vercel.json` exports the Expo web application into `dist` and rewrites application routes to `index.html`.

```env
EXPO_PUBLIC_API_BASE_URL=https://your-fastapi-host.example/api/v1
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
EXPO_PUBLIC_MITAIR_API_KEY=
```

Set the backend CORS value to the deployed web origins:

```env
MITAIR_CORS_ORIGINS=["https://your-project.vercel.app","https://airguardian.example"]
```

The inherited `MITAIR_` backend variable prefix remains for compatibility with existing deployments.

## Supabase

Run both migrations in order:

1. `supabase/migrations/001_air_quality.sql`
2. `supabase/migrations/002_airguardian_product.sql`

The second migration creates profiles, saved places, alert rules, reports, verification votes, school follows and the `airguardian-report-media` storage bucket. Row-level security restricts private records to their owner; community reports are public-read and authenticated-write.

Configure Google OAuth in Supabase Auth and add these redirect URLs:

- `mitair://auth/callback` for Android
- the Vercel production URL and preview URLs used by the web app
- the local Expo web URL during development

Never expose the Supabase service-role key in Expo/Vercel client variables.

## FastAPI

Important Mitair endpoints:

- `GET /api/v1/air-quality/world`
- `GET /api/v1/air-quality/cities`
- `GET /api/v1/air-quality/cities/{slug}`
- `GET /api/v1/air-quality/point?latitude=&longitude=`
- `GET /api/v1/air-quality/history?latitude=&longitude=&days=7`
- `GET /api/v1/air-quality/routes?...`
- `POST /api/v1/air-quality/assistant`
- `POST /api/v1/air-quality/predict`

The world service caches provider responses for ten minutes. Route responses combine real OSM geometry with CAMS grid exposure estimates. Public OSM routing is suitable for evaluation; production traffic should use a managed or self-hosted routing service with an SLA.

OpenAQ v3 requires an `X-API-Key`. Add it as a backend-only secret when official-station ingestion is implemented; do not put it in Expo public variables.

## Modal forecast service

```powershell
modal deploy modal_air_quality.py
```

The Modal service is the **Almaty-only** residual LightGBM inference endpoint. Run the batch at minute 10 of each hour, fetch 10–14 days of hourly Almaty station history, score all stations together and upsert 1/6/12/24-hour results. Global forecasts continue to use CAMS.

## Voice input

`expo-speech-recognition` requires a native rebuild after plugin or permission changes. Web speech recognition depends on browser support; the UI shows a clear fallback message when unavailable.

## Android

Android Studio is installed at `C:\Program Files\Android\Android Studio`. The OneDrive workspace contains the Cyrillic path segment `Документы`, which breaks some Windows NDK/Ninja paths. Build from an ASCII-only staging directory.

```powershell
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
$env:NODE_ENV='development'

# From an ASCII-only copy of mobile/
npm ci
npx expo prebuild --platform android --clean
.\android\gradlew.bat assembleDebug
```

The Android package is `ai.mitair.app`; the OAuth scheme is `mitair`.

## Production readiness still requiring operator secrets/infrastructure

- Supabase project URL, publishable key and Google OAuth credentials.
- Hosted FastAPI URL and production CORS origins.
- Modal authentication and scheduled Almaty model batch.
- Push-token registration plus a scheduled alert evaluator.
- OpenAQ key or other official-station contracts for station-level provenance.
- Managed routing and tile providers for production traffic volume.
