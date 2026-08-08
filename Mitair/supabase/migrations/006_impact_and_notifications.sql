-- P1: persist the incident impact prediction (classification, wind, zones,
-- at_risk_places, confidence, summary_text) alongside the report so it survives
-- reload and appears on other devices.
alter table public.airguardian_reports
  add column if not exists impact jsonb;

-- B3: let authenticated users record a parent notification (School Safety). The
-- table previously had public read but no insert policy, so nothing could write
-- to it. Reads stay public (parents browsing); writes require a signed-in user.
create policy "school_notifications_authenticated_insert" on public.airguardian_school_notifications
  for insert to authenticated with check (auth.uid() is not null);
