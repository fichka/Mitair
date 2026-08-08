-- Subscription tier for each user profile. Added as a nullable-safe column with a
-- default so existing rows adopt the free tier without a backfill step.
alter table public.airguardian_profiles
  add column if not exists plan text not null default 'Free'
  check (plan in ('Free', 'Plus', 'Schools', 'Cities'));
