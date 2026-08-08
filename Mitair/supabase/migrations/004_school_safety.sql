create table if not exists public.airguardian_schools (
  school_key text primary key,
  name text not null,
  city text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  student_count integer not null default 0 check (student_count >= 0),
  status text not null default 'Normal' check (status in ('Normal', 'Caution', 'Move Indoors')),
  status_reason text,
  status_updated_at timestamptz not null default now(),
  is_demo_seed boolean not null default true
);

create table if not exists public.airguardian_school_notifications (
  id text primary key,
  school_key text not null references public.airguardian_schools(school_key) on delete cascade,
  triggered_by_report_id text,
  message text not null,
  sent_at timestamptz not null default now()
);

alter table public.airguardian_schools enable row level security;
alter table public.airguardian_school_notifications enable row level security;

-- Public read: a school-day status must be visible to any parent browsing.
-- Mirrors reports_public_read in 002_airguardian_product.sql. No public insert/update
-- policy: status changes are written by the backend using the service role, which
-- bypasses row level security, so client apps can never mutate these tables.
create policy "schools_public_read" on public.airguardian_schools for select using (true);
create policy "school_notifications_public_read" on public.airguardian_school_notifications for select using (true);

-- Demo Almaty schools. is_demo_seed = true lets the app badge these rows
-- "simulated demo data" (CONTEXT.md requires labeling non-real data).
-- "Green Valley School" sits ~5 km east of the report-smoke-demo coordinates
-- (43.251, 76.91) in productStore.ts, i.e. downwind under the Stage 2 west wind,
-- so the smoke-near-school scenario reproduces plausibly.
insert into public.airguardian_schools (school_key, name, city, latitude, longitude, student_count, is_demo_seed)
values
  ('green-valley-school', 'Green Valley School', 'Almaty', 43.2512, 76.9720, 640, true),
  ('almaty-central-gymnasium', 'Almaty Central Gymnasium', 'Almaty', 43.2567, 76.9286, 910, true),
  ('medeu-district-school', 'Medeu District School', 'Almaty', 43.2231, 76.9570, 520, true),
  ('auezov-lyceum', 'Auezov Lyceum', 'Almaty', 43.2381, 76.8317, 780, true)
on conflict (school_key) do nothing;
