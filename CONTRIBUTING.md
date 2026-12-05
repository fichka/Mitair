# Contributing to Mitair

Thanks for your interest in Mitair. Issues and pull requests are welcome in English, Russian or Kazakh.

## Repository layout

| Path | What it is |
|---|---|
| `Mitair/mobile/` | Expo + React Native Android app (TypeScript) |
| `Mitair/backend/` | FastAPI API, provider adapters, exposure engine, tests |
| `Mitair/backend/ml/air_quality/` | LightGBM PM2.5 inference package and weights used by the API |
| `almaty_air_quality_models/` | Training, retraining and evaluation artifacts for the Almaty PM2.5 model |
| `Mitair/supabase/migrations/` | Database schema and Row Level Security policies |
| `Mitair/docs/` | Deployment, security, runbook and implementation notes |
| `landing/` | Static landing page with the Android APK |

## Backend

```bash
cd Mitair/backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pytest -q
python -m uvicorn app.main:app --port 8001 --reload
```

Without a `.env` file the API runs in demo mode (SQLite, mock providers), which is also what the tests expect. Do not run the test suite against a production `.env`: with Supabase Auth required, anonymous write scenarios correctly fail with `401`.

## Mobile app

```bash
cd Mitair/mobile
npm ci
cp .env.local.example .env.local   # set EXPO_PUBLIC_API_BASE_URL to your backend
npm run typecheck
npm start
```

Only public values belong in `EXPO_PUBLIC_*` variables. Server secrets (Supabase service role key, Gemini key) stay in the backend `.env`.

## Before opening a pull request

- `python -m pytest -q` passes in `Mitair/backend`
- `npm run typecheck` passes in `Mitair/mobile`
- New backend behaviour comes with a test
- Keep data provenance honest: anything estimated or simulated must stay labelled as such in the API response and the UI (see `Mitair/docs/NO_MOCKS_CHECKLIST.md`)

CI runs both checks on every pull request.

## Good places to start

These come from the roadmap in the README:

1. Connect a live Almaty station feed and use the LightGBM forecaster in the live pipeline (`Mitair/docs/IMPLEMENTING_LIGHTGBM_FORECAST.md`)
2. Replace the synthetic fallback in incident photo classification with a real Smoke / Dust / Haze classifier (`Mitair/docs/IMPLEMENTING_INCIDENT_CLASSIFIER.md`)
3. Deliver School Safety alerts through Expo Push (`Mitair/docs/IMPLEMENTING_PARENT_NOTIFICATIONS.md`)
4. Add Redis-backed rate limiting and managed routing for production load

## Security

Please do not open public issues for vulnerabilities; contact the maintainer privately through GitHub instead. The security posture and release checklist are in `Mitair/docs/SECURITY.md`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
