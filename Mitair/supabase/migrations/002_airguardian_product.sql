create extension if not exists pgcrypto;

create table if not exists public.airguardian_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Explorer',
  health_tags text[] not null default array['general']::text[],
  language text not null default 'English',
  aqi_standard text not null default 'US AQI',
  personalization_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.airguardian_places (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  place_type text not null check (place_type in ('home','school','work','gym','park','custom')),
  city text not null,
  country text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_km numeric not null default 2 check (radius_km between 0.1 and 100),
  alert_threshold integer not null default 100 check (alert_threshold between 0 and 500),
  created_at timestamptz not null default now()
);

create table if not exists public.airguardian_alerts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id text references public.airguardian_places(id) on delete cascade,
  label text not null,
  alert_kind text not null,
  threshold integer not null default 100 check (threshold between 0 and 500),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.airguardian_reports (
  id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  category text not null,
  note text not null default '',
  city text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  anonymous boolean not null default false,
  media_path text,
  status text not null default 'Unverified',
  confirmations integer not null default 0,
  rejects integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.airguardian_report_votes (
  report_id text not null references public.airguardian_reports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  verdict text not null check (verdict in ('confirm','reject','active','ended')),
  created_at timestamptz not null default now(),
  primary key (report_id, user_id)
);

create table if not exists public.airguardian_school_follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  school_key text not null,
  parent_alerts boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, school_key)
);

alter table public.airguardian_profiles enable row level security;
alter table public.airguardian_places enable row level security;
alter table public.airguardian_alerts enable row level security;
alter table public.airguardian_reports enable row level security;
alter table public.airguardian_report_votes enable row level security;
alter table public.airguardian_school_follows enable row level security;

create policy "profiles_owner_all" on public.airguardian_profiles for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "places_owner_all" on public.airguardian_places for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "alerts_owner_all" on public.airguardian_alerts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "reports_public_read" on public.airguardian_reports for select using (true);
create policy "reports_authenticated_insert" on public.airguardian_reports for insert with check (auth.uid() = user_id);
create policy "reports_owner_update" on public.airguardian_reports for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "report_votes_public_read" on public.airguardian_report_votes for select using (true);
create policy "report_votes_owner_all" on public.airguardian_report_votes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "school_follows_owner_all" on public.airguardian_school_follows for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public)
values ('airguardian-report-media', 'airguardian-report-media', true)
on conflict (id) do nothing;

create policy "report_media_public_read" on storage.objects for select using (bucket_id = 'airguardian-report-media');
create policy "report_media_authenticated_insert" on storage.objects for insert to authenticated
with check (bucket_id = 'airguardian-report-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "report_media_owner_update" on storage.objects for update to authenticated
using (bucket_id = 'airguardian-report-media' and owner_id = auth.uid()::text);
