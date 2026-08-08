create table if not exists public.airguardian_exposure_snapshots (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  level text not null,
  sources jsonb not null default '[]'::jsonb,
  suggestions jsonb not null default '[]'::jsonb,
  total_estimated_reduction_pct numeric,
  created_at timestamptz not null default now()
);

alter table public.airguardian_exposure_snapshots enable row level security;

create policy "exposure_snapshots_owner_all" on public.airguardian_exposure_snapshots for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
