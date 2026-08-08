create table if not exists public.air_quality_stations (
  location_id bigint primary key,
  name text not null,
  district text,
  latitude double precision not null,
  longitude double precision not null,
  provider_name text not null default 'unknown',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.air_quality_measurements (
  location_id bigint not null references public.air_quality_stations(location_id),
  measured_at timestamptz not null,
  pm25 real,
  pm1 real,
  pm10 real,
  relative_humidity real,
  temperature real,
  um003 real,
  quality_flags jsonb not null default '{}'::jsonb,
  primary key (location_id, measured_at)
);

create table if not exists public.air_quality_forecasts (
  location_id bigint not null references public.air_quality_stations(location_id),
  forecast_created_at timestamptz not null,
  target_time timestamptz not null,
  horizon_hours smallint not null check (horizon_hours in (1, 6, 12, 24)),
  pm25_predicted real not null check (pm25_predicted >= 0),
  model_version text not null,
  primary key (location_id, forecast_created_at, horizon_hours)
);

create index if not exists air_quality_measurements_latest_idx
  on public.air_quality_measurements (location_id, measured_at desc);

create index if not exists air_quality_forecasts_target_idx
  on public.air_quality_forecasts (location_id, target_time desc);

alter table public.air_quality_stations enable row level security;
alter table public.air_quality_measurements enable row level security;
alter table public.air_quality_forecasts enable row level security;

create policy "Public stations are readable" on public.air_quality_stations for select using (true);
create policy "Public measurements are readable" on public.air_quality_measurements for select using (true);
create policy "Public forecasts are readable" on public.air_quality_forecasts for select using (true);

-- Writes are intentionally reserved for the backend service-role key.
