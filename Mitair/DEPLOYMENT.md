# Mitair Production Deployment

Recommended production shape:

- Supabase: Auth, Postgres, Storage
- Railway: FastAPI backend
- Modal: YOLO inference API
- Expo/Android: release APK built with the public Railway API URL

## Supabase

Enable Email authentication in Authentication > Providers. Hosted Supabase projects usually require email confirmation by default, so either keep confirmation enabled and test the email flow, or disable it for a faster private demo.

Create or verify:

- Postgres shared/session pooler connection string
- Storage bucket: `scan-media`
- Publishable key for the mobile app
- Service role key for the backend only

Production backend database URL format:

```env
MITAIR_DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:5432/postgres
```

## Railway Backend

Deploy from the `backend` directory. The backend has:

- `backend/Dockerfile`
- `backend/railway.json`
- `/health` healthcheck

Set these Railway variables:

```env
MITAIR_APP_NAME=Mitair API
MITAIR_API_PREFIX=/api/v1
MITAIR_BASE_URL=https://<your-railway-domain>
MITAIR_DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:5432/postgres
MITAIR_CORS_ORIGINS=*
MITAIR_PUBLIC_API_KEY=<shared-mobile-write-key>
MITAIR_SUPABASE_AUTH_REQUIRED=true
MITAIR_STORAGE_PROVIDER=supabase
MITAIR_SUPABASE_URL=https://<project-ref>.supabase.co
MITAIR_SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
MITAIR_SUPABASE_STORAGE_BUCKET=scan-media
MITAIR_WEATHER_PROVIDER=open-meteo
MITAIR_OBJECT_CONTEXT_PROVIDER=osm
MITAIR_VISION_PROVIDER=yolo
MITAIR_YOLO_INFERENCE_URL=https://<your-modal-app>.modal.run/infer
MITAIR_YOLO_API_KEY=<optional-yolo-api-key>
MITAIR_YOLO_AUTH_SCHEME=Bearer
MITAIR_EXPLANATION_PROVIDER=llm
MITAIR_LLM_API_URL=https://api.openai.com/v1/responses
MITAIR_LLM_API_KEY=<openai-key>
MITAIR_LLM_MODEL=gpt-4o-mini
MITAIR_SEED_ON_STARTUP=false
```

Generate the public Railway domain after the service deploys, then update `MITAIR_BASE_URL`.

## Modal YOLO

The Modal app is defined in `modal_yolo.py` and includes:

- `GET /health`
- `POST /infer`
- ONNX model bundled from `notebooks/microplastic_yolov8s/weights/best.onnx`

Deploy from the repository root:

```powershell
pip install modal
modal setup
modal deploy modal_yolo.py
```

If you set `MITAIR_YOLO_API_KEY` in Modal, set the same value in Railway. The backend sends it as:

```http
Authorization: Bearer <MITAIR_YOLO_API_KEY>
```

## Mobile APK

After Railway gives a public URL, update:

```env
EXPO_PUBLIC_API_BASE_URL=https://<your-railway-domain>/api/v1
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
EXPO_PUBLIC_MITAIR_API_KEY=<shared-mobile-write-key>
```

Then rebuild the release APK.
