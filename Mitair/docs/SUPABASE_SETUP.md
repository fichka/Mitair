# Supabase and authentication setup

Updated: 2026-07-21

## Values needed from the project owner

Safe to share in chat:

- Supabase Project URL (`https://<project-ref>.supabase.co`)
- client Publishable key (or legacy `anon` key)
- the public HTTPS URL of the deployed FastAPI backend, including `/api/v1`
- whether email confirmation should be mandatory

Keep local; do not paste into chat or commit:

- Supabase `service_role` key
- Postgres pooler connection string / database password
- Google OAuth Client ID and Client Secret
- Android release keystore and its passwords

## Supabase dashboard

1. Create a project and apply `supabase/migrations/001` through `006` in filename order. From `backend/`, run `.\.venv\Scripts\python.exe scripts\apply_supabase_migrations.py`, or use the Supabase SQL editor.
2. Create the private Storage bucket `scan-media` if the migrations have not created it.
3. In Authentication → URL Configuration, set the production Site URL and allow these redirect URLs while developing:
   - `http://127.0.0.1:8081/**`
   - `http://localhost:8081/**`
   - `mitair://auth/callback`
4. Enable Email authentication. Choose whether new users must confirm their email.
5. To enable Google, create OAuth credentials in Google Cloud, set Supabase's callback URI as an authorized redirect URI, then enter the Client ID and Client Secret in Authentication → Providers → Google. The callback has the form `https://<project-ref>.supabase.co/auth/v1/callback`.

## Local environment

Copy `mobile/.env.local.example` to `mobile/.env.local` and set:

```dotenv
EXPO_PUBLIC_API_BASE_URL=https://api.example.com/api/v1
EXPO_PUBLIC_SUPABASE_URL=https://PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Copy `backend/.env.example` to `backend/.env` and set the server-only values. Both target files are ignored by the repository-wide `.gitignore`.

Validate the connection from `backend/`:

```powershell
.\.venv\Scripts\python.exe scripts\check_supabase.py
```

## Security boundary

The publishable key is intentionally embedded in the web/Android client and is constrained by Row Level Security. The `service_role` key bypasses RLS and must exist only on the backend. Copilot and other stateless estimates are available to guests but remain rate-limited; reports, votes, parent notifications, and private user data require a valid session.
