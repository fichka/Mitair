# Mitair — Security Audit Checklist

This document captures the security posture of Mitair and the
checks that must pass before a production release. It is informed by the
OWASP API Security Top 10 (2023) and the mobile attack surface of an Expo
SDK 55 / React Native 0.83 client.

> Threat model: a small public API serving volunteer-submitted scans and
> a single Android app. There is **no user account system**; volunteers are
> anonymous and gate-kept only by rate limiting and an optional shared API
> key.

---

## 1. Current posture summary

| Area | Control | Status |
| --- | --- | --- |
| Transport | TLS required in prod | ✅ Operational (deployed behind LB) |
| Authentication | Shared `x-mitair-api-key` on writes | ✅ Implemented in `ApiProtectionMiddleware` |
| Authorization | No user identities; all writes are anonymous | ⚠️ Accepted limitation — gated by API key + rate limit |
| Rate limiting | Per-(IP, bucket) fixed window | ✅ `FixedWindowRateLimiter` in `app/security.py` |
| Input validation | Pydantic + Pillow `verify()` + explicit format whitelist | ✅ JPEG / PNG / WEBP only |
| Upload size | 10 MB hard cap, declared-size + read-size check | ✅ Enforced in `routers/scans.py` |
| Coordinate validation | `validate_coordinates` | ✅ |
| Date parsing | `parse_iso_datetime` | ✅ |
| CORS | Explicit allow-list | ✅ via `MITAIR_CORS_ORIGINS` |
| Secret handling | env vars only, never committed | ✅ |
| SQL injection | SQLAlchemy parameterised queries | ✅ |
| Path traversal | Filenames derive from `uuid4()` only | ✅ |
| Static asset listing | `StaticFiles` exposes only `uploads/` and `overlays/` | ✅ |
| Mobile transport | Uses `EXPO_PUBLIC_API_BASE_URL`; reject `http://` in prod builds | ⚠️ Manual — verified during release smoke checklist |
| Mobile secret storage | Only `EXPO_PUBLIC_*` (non-sensitive by design) plus pending scan queue in `AsyncStorage` | ✅ |
| Logging | Structured request logs (recommended); no PII beyond IP and scan content | ⚠️ Recommendation, not yet enforced |

---

## 2. OWASP API Top 10 (2023) mapping

| ID | Risk | Mitair status |
| --- | --- | --- |
| API1 | Broken object level authorization | ✅ No multi-tenant data; every scan is publicly visible by design. |
| API2 | Broken authentication | ✅ Anonymous reads, single shared API key on writes; no session state. |
| API3 | Broken object property level authorization | ✅ Pydantic response schemas explicitly whitelist fields. |
| API4 | Unrestricted resource consumption | ✅ Rate limit + 10 MB upload cap + image format whitelist + adapter timeouts (`YOLO_TIMEOUT_SECONDS`, `LLM_TIMEOUT_SECONDS`). |
| API5 | Broken function level authorization | ✅ Only `GET` endpoints accept unauthenticated requests when API key is set. |
| API6 | Unrestricted access to sensitive business flows | ⚠️ A single attacker can still flood with valid scans. Mitigation: tighten `UPLOAD_RATE_LIMIT`, add proof-of-work or captcha on Capture if abuse appears. |
| API7 | Server side request forgery | ✅ The only outbound requests are to fixed provider URLs from config (`OPEN-METEO`, `OVERPASS`, `YOLO_INFERENCE_URL`, `LLM_API_URL`). User input never composes these URLs. |
| API8 | Security misconfiguration | ⚠️ Production must verify CORS, rate limits, and `SEED_ON_STARTUP=false`. See section 4. |
| API9 | Improper inventory management | ✅ Versioned `/api/v1` prefix; only one production version at a time. |
| API10 | Unsafe consumption of third-party APIs | ✅ All third-party adapters parse defensively (`try/except` around `response.json()`, type-coerced fields, fall back to mock/rule on any error). |

---

## 3. Mobile-specific checks

| # | Check | Notes |
| --- | --- | --- |
| M1 | Production builds point at `https://` only | Verified in release smoke checklist (section 5 of RUNBOOK). |
| M2 | `EXPO_PUBLIC_*` variables contain no secret material | `EXPO_PUBLIC_MITAIR_API_KEY` is a shared client identifier, not a per-user secret. Treat as a coarse abuse-prevention token. |
| M3 | Google Maps key restricted | Restrict the Android Maps SDK key by package name `ai.mitair.app` and SHA1 in Google Cloud Console. |
| M4 | AsyncStorage contents | Persists locale, last-known-good snapshot, and pending scan queue. No tokens, passwords, or PII beyond what the volunteer typed. |
| M5 | Image URIs in queue | Stored as opaque content URIs; the OS handles permission. If cache eviction kills the URI before flush, upload fails gracefully (caught + attempt counter bumped). |
| M6 | Permissions | Camera + Location + Photo library only. Declared in `app.config.ts`. No `READ_PHONE_STATE`, no contacts, no background location. |
| M7 | Deep links | None registered yet. Adding any in the future requires a separate review for intent-redirect risks. |
| M8 | WebView usage | None. The app is fully native React Native; no embedded webviews. |

---

## 4. Pre-production checklist (must pass before each release)

Backend
- [ ] `MITAIR_PUBLIC_API_KEY` is set (32+ random bytes, hex-encoded).
- [ ] `MITAIR_CORS_ORIGINS` only lists hosts you control.
- [ ] `MITAIR_SEED_ON_STARTUP=false` once real data exists.
- [ ] All `*_API_KEY` env vars (`YOLO_API_KEY`, `LLM_API_KEY`,
      `SUPABASE_SERVICE_ROLE_KEY`) provisioned from a secret manager — not
      committed, not in container env files baked into images.
- [ ] TLS terminates at the LB and HTTP→HTTPS redirect is enabled.
- [ ] Rate-limit thresholds reviewed against expected legitimate volume.
- [ ] Database backups configured (see RUNBOOK section 8).
- [ ] `pytest` exits 0 in CI.
- [ ] Container runs as non-root (recommended for the deploy target).

Mobile
- [ ] `npm run typecheck` exits 0.
- [ ] `EXPO_PUBLIC_API_BASE_URL` uses `https://`.
- [ ] `EXPO_PUBLIC_MITAIR_API_KEY` matches backend's
      `MITAIR_PUBLIC_API_KEY`.
- [ ] Google Maps Android key is restricted to package + SHA1.
- [ ] AAB is signed with the long-term upload keystore and the keystore is
      stored outside the repo.
- [ ] Smoke checklist in RUNBOOK section 5 passed.

---

## 5. Threats explicitly accepted

- **Anonymous abuse of writes.** With no account system, a determined
  attacker who learns the shared API key can spam scans. Mitigation is
  rate limiting + key rotation + per-IP throttling. Promotion to per-user
  auth is a future workstream.
- **Volunteer can submit incorrect or malicious GPS / images.** This is
  the nature of citizen science. The community-review feature
  (`POST /scans/{id}/comments` with `verdict`) and dashboard verdict
  aggregation are the social mitigation; future work should add an admin
  delete + ban-by-IP path.
- **No PII redaction.** Volunteers may type names or addresses into
  `note`. Operators should communicate this in the privacy notice and
  consider future content-moderation tooling.

---

## 6. Recommended next steps (not blocking v1)

1. Add Alembic so schema migrations are auditable and reversible.
2. Add `/admin` endpoints behind a stronger auth (admin tokens) for delete
   + ban operations.
3. Emit structured JSON logs and ship them to a SIEM (Datadog / Grafana
   Loki / Elastic).
4. Run `npm audit` and `pip-audit` in CI and surface high-severity
   findings on PRs.
5. Configure Content-Security-Policy and HSTS at the load balancer.
6. Switch the rate limiter to a Redis-backed implementation when running
   more than one backend instance — the current in-memory limiter is
   per-process.
