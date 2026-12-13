-- WerkPilot | cash and staff/migration-accountant.sql
begin;

create table if not exists public.cash_entries (
  company_id text not null,
  seq integer not null check (seq > 0),
  type text not null check (type in ('opening','sale','deposit','refund','withdrawal')),
  amount numeric(12,2) not null check (amount <> 0),
  at timestamptz not null,
  invoice_id text not null default '',
  invoice_number text not null default '',
  note text not null default '',
  user_name text not null default '',
  reverses integer not null default 0,
  tse jsonb not null,
  created_at timestamptz not null default now(),
  primary key (company_id, seq)
);
create table if not exists public.cash_closings (
  company_id text not null,
  number integer not null check (number > 0),
  at timestamptz not null,
  user_name text not null default '',
  from_seq integer not null,
  to_seq integer not null check (to_seq >= from_seq),
  report jsonb not null,
  created_at timestamptz not null default now(),
  primary key (company_id, number)
);
alter table public.cash_entries enable row level security;
alter table public.cash_closings enable row level security;
-- Lesen und Einfügen nur für aktive Mitglieder der Werkstatt; keine UPDATE-/DELETE-Policy = unveränderlich.
create policy cash_entries_select on public.cash_entries for select using (
  exists (select 1 from public.company_memberships m where m.company_id = cash_entries.company_id and m.user_id = auth.uid() and m.active));
create policy cash_entries_insert on public.cash_entries for insert with check (
  exists (select 1 from public.company_memberships m where m.company_id = cash_entries.company_id and m.user_id = auth.uid() and m.active));
create policy cash_closings_select on public.cash_closings for select using (
  exists (select 1 from public.company_memberships m where m.company_id = cash_closings.company_id and m.user_id = auth.uid() and m.active));
create policy cash_closings_insert on public.cash_closings for insert with check (
  exists (select 1 from public.company_memberships m where m.company_id = cash_closings.company_id and m.user_id = auth.uid() and m.active));

revoke all on public.cash_entries from anon, authenticated;
grant select, insert on public.cash_entries to authenticated;
create policy staff_read on public.cash_entries as restrictive for select to authenticated
  using (public.wp_staff_can(company_id, 'cash_read'));
create policy staff_insert on public.cash_entries as restrictive for insert to authenticated
  with check (public.wp_staff_can(company_id, 'cash'));

revoke all on public.cash_closings from anon, authenticated;
grant select, insert on public.cash_closings to authenticated;
create policy staff_read on public.cash_closings as restrictive for select to authenticated
  using (public.wp_staff_can(company_id, 'cash_read'));
create policy staff_insert on public.cash_closings as restrictive for insert to authenticated
  with check (public.wp_staff_can(company_id, 'cash'));

commit;
