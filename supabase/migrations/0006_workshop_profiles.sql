-- WerkPilot | workshop_profiles and staff role restrictions
begin;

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

revoke all on public.workshop_profiles from anon, authenticated;
grant select, insert, update on public.workshop_profiles to authenticated;

create policy "wp staff role read" on public.workshop_profiles as restrictive for select to authenticated
  using (public.wp_staff_can(company_id, 'profile_read'));
create policy "wp staff role insert" on public.workshop_profiles as restrictive for insert to authenticated
  with check (public.wp_staff_can(company_id, 'admin'));
create policy "wp staff role update" on public.workshop_profiles as restrictive for update to authenticated
  using (public.wp_staff_can(company_id, 'admin')) with check (public.wp_staff_can(company_id, 'admin'));

commit;
