# Real parent-notification delivery (B3)

## Current state (already implemented)

- `POST /schools/{key}/notify-parents` (`app/routers/schools.py`) returns a
  notification record with `channel: "simulated-demo"`, `delivered: false`.
- The client **persists** it to `airguardian_school_notifications` via
  `persistSchoolNotification` (`mobile/src/air/productStore.ts`) and the School
  tab reads the durable feed via `fetchSchoolNotifications`. Migration
  `006_impact_and_notifications.sql` added the authenticated-insert RLS policy.

So notifications are **recorded and shown**, cross-device. What is missing is
**actual delivery** to a parent's device/phone. This doc covers that.

## Recommended: Expo Push (for app users)

App users already run Expo; this is the lowest-friction real channel.

1. **Capture push tokens.** In the app request permission and read the token:
   ```ts
   import * as Notifications from "expo-notifications";
   const token = (await Notifications.getExpoPushTokenAsync()).data;
   ```
   Store it on the profile: add `push_token text` to `airguardian_profiles`
   (new migration) and include it in `syncStateToSupabase`
   (`productStore.ts`). Parents who follow a school are in
   `airguardian_school_follows`.
2. **Give the backend a Supabase read path.** The FastAPI backend currently has
   **no Supabase client** (see `app/db.py`). To fan out, add a service-role
   client (`supabase-py`) or query Postgres directly via the existing
   `DATABASE_URL`. On `notify-parents`, look up follower `user_id`s for
   `school_key` in `airguardian_school_follows`, join their `push_token`s from
   `airguardian_profiles`.
3. **Send.** POST to Expo's push API:
   ```python
   httpx.post("https://exp.host/--/api/v2/push/send",
              json=[{"to": tok, "title": f"{school_name}: {status}", "body": reason}
                    for tok in tokens])
   ```
   Set `delivered: true`, `channel: "expo-push"` on the stored record.
4. **Config.** Add `MITAIR_PUSH_PROVIDER=expo` (and any Expo access token) to
   `app/config.py`; branch in `notify_parents`.

## Alternative: SMS (Twilio / AWS SNS) for non-app parents

1. Collect a phone number per follower (new column, e.g.
   `airguardian_school_follows.phone_e164`, opt-in only).
2. Add provider keys to `config.py`
   (`twilio_account_sid`, `twilio_auth_token`, `twilio_from`) — mirror the
   existing `llm_*` / `yolo_*` optional-key pattern.
3. In `notify_parents`, send via Twilio:
   ```python
   client.messages.create(to=phone, from_=settings.twilio_from,
                          body=f"{school_name}: {status}. {reason}")
   ```
   Mark `channel: "sms"`, `delivered: true`.

## Backend architecture note

Fan-out delivery is the first feature that genuinely needs the backend to **read
Supabase** (it currently only writes the `scans` SQLAlchemy DB and computes
stateless endpoints). Introduce a small `app/services/supabase_admin.py`
(service-role client) used **only** for this server-side follower lookup + token
fetch; keep all user-scoped writes on the client (RLS) as they are today.

## Privacy / consent (required before shipping)

- Store phone numbers/tokens only with explicit opt-in; document in
  `app/main.py`'s `/privacy` payload.
- Rate-limit notifications per school (reuse `write_rate_limit` in `config.py`).
- Never expose follower contact details in any read endpoint.

## Verify

- Unit: mock the provider client; assert `notify_parents` returns
  `delivered: true` + correct `channel` when a provider is configured, and still
  falls back to `simulated-demo` when not.
- End-to-end: two accounts, one follows Green Valley School; trigger a
  "Move Indoors" status → the follower's device/phone receives the message, and
  the record persists with `delivered: true`.
