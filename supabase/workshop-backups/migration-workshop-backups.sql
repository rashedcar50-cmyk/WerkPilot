-- WerkPilot: daily cloud backup of each workshop (owner 03.12.2026).
-- One snapshot per workshop and day (the app sends the whole workshop: customers,
-- vehicles, orders, invoices, ... and its details). 30 days are kept. Only active
-- members of the workshop can read or write its snapshots; restoring is done by
-- the workshop itself in its settings. Safe to run again.
create table if not exists public.workshop_backups (
  id         bigint generated always as identity primary key,
  company_id text not null,
  day        date not null default current_date,
  taken_at   timestamptz not null default now(),
  counts     jsonb not null default '{}'::jsonb,
  data       jsonb not null,
  unique (company_id, day)
);
alter table public.workshop_backups enable row level security;

drop policy if exists "members can view workshop backups" on public.workshop_backups;
create policy "members can view workshop backups" on public.workshop_backups for select
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_backups.company_id and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "members can insert workshop backups" on public.workshop_backups;
create policy "members can insert workshop backups" on public.workshop_backups for insert
  with check (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_backups.company_id and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "members can update workshop backups" on public.workshop_backups;
create policy "members can update workshop backups" on public.workshop_backups for update
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_backups.company_id and cm.user_id = auth.uid() and cm.active = true))
  with check (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_backups.company_id and cm.user_id = auth.uid() and cm.active = true));

-- Keep 30 days per workshop (members have no delete right; this runs as the table owner).
create or replace function public.workshop_backups_prune() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.workshop_backups where company_id = new.company_id and day < new.day - 30;
  return null;
end $$;
drop trigger if exists workshop_backups_prune on public.workshop_backups;
create trigger workshop_backups_prune after insert on public.workshop_backups
  for each row execute function public.workshop_backups_prune();

revoke all on public.workshop_backups from anon;
grant select, insert, update on public.workshop_backups to authenticated;
