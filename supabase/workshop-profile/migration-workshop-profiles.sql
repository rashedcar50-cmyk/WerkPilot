-- WerkPilot: the workshop's own details (name, address, tax data, logo,
-- invoice settings) are kept with the workshop in the cloud, so they are the
-- same on every device the workshop signs in from (owner 03.12.2026).
-- One row per workshop. Access exactly like every other table: only active
-- members of that workshop (company_memberships). Safe to run again.
create table if not exists public.workshop_profiles (
  company_id text primary key,
  profile    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.workshop_profiles enable row level security;

drop policy if exists "members can view workshop profile" on public.workshop_profiles;
create policy "members can view workshop profile" on public.workshop_profiles for select
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_profiles.company_id and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "members can insert workshop profile" on public.workshop_profiles;
create policy "members can insert workshop profile" on public.workshop_profiles for insert
  with check (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_profiles.company_id and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "members can update workshop profile" on public.workshop_profiles;
create policy "members can update workshop profile" on public.workshop_profiles for update
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_profiles.company_id and cm.user_id = auth.uid() and cm.active = true))
  with check (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_profiles.company_id and cm.user_id = auth.uid() and cm.active = true));

revoke all on public.workshop_profiles from anon;
grant select, insert, update on public.workshop_profiles to authenticated;
