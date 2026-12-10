-- WerkPilot: Aktivitätsprotokoll in der Cloud, Mitarbeiter und Arbeitszeiten (Inhaber 10.12.2026).
-- Sicher wiederholbar. Voraussetzung: staff/migration-staff.sql und staff/migration-accountant.sql.
-- Rückgängig: rollback-activity.sql.
--
-- 1) wp_activity: jede Änderung an Kunden, Fahrzeugen, Aufträgen, Terminen, Rechnungen, Einkauf, Lager,
--    Ausgaben, Kasse, Werkstatt-Angaben, Mitarbeitern und Arbeitszeiten schreibt die DATENBANK selbst
--    (Trigger, mit auth.uid()); dazu meldet die App Anmeldung, Abmeldung, geöffnete Seiten, Drucken/PDF.
--    Wer, Rolle und Name setzt der Server; niemand kann Einträge ändern oder löschen. Lesen: nur Inhaber.
-- 2) wp_employees, wp_time_entries: Mitarbeiterliste und Arbeitszeiten (Kommen/Gehen) in der Cloud.
--    Lesen: Inhaber und Buchhaltung; ändern: Inhaber; Kommen/Gehen bucht jede Person für sich selbst.

-- Bereiche: staff_read (Inhaber, Buchhaltung). Rest wie migration-accountant.sql.
create or replace function public.wp_staff_can(p_company text, p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case public.wp_member_role(p_company)
      when 'developer'  then true
      when 'manager'    then true
      when 'office'     then p_area in ('base','workshop','billing','billing_read','stock','purchase','cash','cash_read','profile_read')
      when 'accountant' then p_area in ('books','purchase','billing_read','cash_read','profile_read','staff_read')
      when 'mechanic'   then p_area in ('base','workshop','profile_read')
      when 'warehouse'  then p_area in ('stock','purchase','profile_read')
      else false end
  ), false);
$$;
revoke all on function public.wp_staff_can(text,text) from public, anon;
grant execute on function public.wp_staff_can(text,text) to authenticated;

-- 1) Aktivitätsprotokoll ---------------------------------------------------------------------------
create table if not exists public.wp_activity (
  id          bigserial primary key,
  company_id  text not null,
  at          timestamptz not null default now(),
  user_id     uuid,
  user_name   text not null default '',
  role        text not null default '',
  source      text not null default 'app',      -- db = von der Datenbank erfasst, app = von der App gemeldet
  action      text not null,                    -- insert / update / delete / login / logout / page / print / ...
  entity      text not null default '',         -- Tabelle oder Seite
  entity_id   text not null default '',
  label       text not null default '',         -- z. B. Rechnungsnummer, Kennzeichen, Name
  changes     jsonb,                            -- update: {feld:[alt,neu]}; delete: alter Datensatz
  device      text not null default ''
);
create index if not exists wp_activity_company_at on public.wp_activity (company_id, at desc);
create index if not exists wp_activity_company_user_at on public.wp_activity (company_id, user_id, at desc);
alter table public.wp_activity enable row level security;
revoke all on public.wp_activity from anon;
revoke update, delete, truncate on public.wp_activity from authenticated;
grant select, insert on public.wp_activity to authenticated;
grant usage on sequence public.wp_activity_id_seq to authenticated;

drop policy if exists "wp activity read" on public.wp_activity;
drop policy if exists "wp activity app insert" on public.wp_activity;
create policy "wp activity read" on public.wp_activity for select to authenticated
  using (public.wp_staff_can(company_id, 'admin'));
create policy "wp activity app insert" on public.wp_activity for insert to authenticated
  with check (public.wp_member_role(company_id) is not null and source = 'app');

-- Wer: immer vom Server (die App kann keinen anderen Namen eintragen).
create or replace function public.wp_activity_who() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text; rl text;
begin
  new.user_id := auth.uid();
  new.at := now();
  if new.source is distinct from 'db' then new.source := 'app'; end if;
  select m.display_name, m.role into nm, rl from public.company_memberships m
   where m.company_id = new.company_id and m.user_id = auth.uid() and m.active
   order by case m.role when 'developer' then 0 when 'manager' then 1 else 2 end limit 1;
  if coalesce(nm,'') = '' then select u.email into nm from auth.users u where u.id = auth.uid(); end if;
  new.user_name := left(coalesce(nm,''), 120);
  new.role := coalesce(rl,'');
  new.action := left(new.action, 40); new.entity := left(new.entity, 60);
  new.entity_id := left(new.entity_id, 80); new.label := left(new.label, 200); new.device := left(new.device, 120);
  if new.changes is not null and pg_column_size(new.changes) > 20000 then
    new.changes := jsonb_build_object('_gekuerzt', true);
  end if;
  return new;
end $$;
drop trigger if exists wp_activity_who on public.wp_activity;
create trigger wp_activity_who before insert on public.wp_activity for each row execute function public.wp_activity_who();

-- Änderungen an Arbeitstabellen: von der Datenbank selbst erfasst.
create or replace function public.wp_log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare n jsonb; o jsonb; r jsonb; ch jsonb; cid text; lbl text;
begin
  if auth.uid() is null then return null; end if;            -- Server-Jobs und SQL-Editor: nicht protokolliert
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  r := coalesce(n, o);
  cid := r->>'company_id';
  if cid is null then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(e.key, jsonb_build_array(o->e.key, e.value)) into ch
      from jsonb_each(n) e
     where e.key not in ('updated_at','updated_by','created_at','created_by')
       and (o->e.key) is distinct from e.value;
    if ch is null then return null; end if;                  -- nichts geändert (z. B. erneutes Hochladen)
  elsif tg_op = 'DELETE' then
    ch := o;
  end if;
  lbl := coalesce(nullif(r->>'invoice_number',''), nullif(r->>'purchase_number',''), nullif(r->>'plate',''),
                  nullif(r->>'name',''), nullif(r->>'display_name',''),
                  nullif(r->>'description',''), nullif(r->>'note',''), nullif(r->>'item',''), nullif(r->>'employee_id',''), '');
  insert into public.wp_activity(company_id, source, action, entity, entity_id, label, changes)
  values (cid, 'db', lower(tg_op), tg_table_name,
          coalesce(r->>'id', r->>'seq', r->>'number', r->>'user_id', ''), left(lbl, 200), ch);
  return null;
end $$;

-- 2) Mitarbeiter und Arbeitszeiten -----------------------------------------------------------------
create table if not exists public.wp_employees (
  company_id   text not null,
  id           text not null,
  name         text not null default '',
  job          text not null default '',
  phone        text not null default '',
  email        text not null default '',
  salary       numeric,
  hourly_rate  numeric,
  hire_date    date,
  active       boolean not null default true,
  user_id      uuid,                                  -- verknüpfter Zugang (für Kommen/Gehen)
  note         text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid,
  updated_by   uuid,
  primary key (company_id, id)
);
create table if not exists public.wp_time_entries (
  company_id   text not null,
  id           text not null,
  employee_id  text not null,
  work_date    date not null,
  start_at     timestamptz,
  end_at       timestamptz,
  break_min    integer not null default 0,
  note         text not null default '',
  kind         text not null default 'manual',        -- clock = Kommen/Gehen, manual = nachgetragen
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid,
  updated_by   uuid,
  primary key (company_id, id),
  check (end_at is null or start_at is null or end_at >= start_at),
  check (break_min between 0 and 600)
);
create index if not exists wp_time_entries_emp_date on public.wp_time_entries (company_id, employee_id, work_date);

-- eigener Mitarbeiter-Datensatz der angemeldeten Person
create or replace function public.wp_is_my_employee(p_company text, p_employee text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.wp_employees e
                  where e.company_id = p_company and e.id = p_employee and e.user_id = auth.uid() and e.active)
     and public.wp_member_role(p_company) is not null
$$;
revoke all on function public.wp_is_my_employee(text,text) from public, anon;
grant execute on function public.wp_is_my_employee(text,text) to authenticated;

alter table public.wp_employees enable row level security;
alter table public.wp_time_entries enable row level security;
revoke all on public.wp_employees, public.wp_time_entries from anon;
grant select, insert, update, delete on public.wp_employees, public.wp_time_entries to authenticated;

drop policy if exists "wp emp read" on public.wp_employees;
drop policy if exists "wp emp write" on public.wp_employees;
create policy "wp emp read" on public.wp_employees for select to authenticated
  using (public.wp_staff_can(company_id, 'staff_read') or (user_id = auth.uid() and public.wp_member_role(company_id) is not null));
create policy "wp emp write" on public.wp_employees for all to authenticated
  using (public.wp_staff_can(company_id, 'admin')) with check (public.wp_staff_can(company_id, 'admin'));

drop policy if exists "wp time read" on public.wp_time_entries;
drop policy if exists "wp time owner" on public.wp_time_entries;
drop policy if exists "wp time own insert" on public.wp_time_entries;
drop policy if exists "wp time own update" on public.wp_time_entries;
create policy "wp time read" on public.wp_time_entries for select to authenticated
  using (public.wp_staff_can(company_id, 'staff_read') or public.wp_is_my_employee(company_id, employee_id));
create policy "wp time owner" on public.wp_time_entries for all to authenticated
  using (public.wp_staff_can(company_id, 'admin')) with check (public.wp_staff_can(company_id, 'admin'));
-- Kommen/Gehen für sich selbst: nur heute, nur Stempelzeiten, offene Buchung schließen.
create policy "wp time own insert" on public.wp_time_entries for insert to authenticated
  with check (public.wp_is_my_employee(company_id, employee_id) and kind = 'clock'
              and work_date between current_date - 1 and current_date + 1 and end_at is null);
create policy "wp time own update" on public.wp_time_entries for update to authenticated
  using (public.wp_is_my_employee(company_id, employee_id) and kind = 'clock' and end_at is null)
  with check (public.wp_is_my_employee(company_id, employee_id) and kind = 'clock'
              and end_at is not null and end_at <= now() + interval '5 minutes');

-- Selbst gestempelt: Zeiten vom Server (keine nachträglich erfundenen Uhrzeiten).
create or replace function public.wp_time_clock_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is not null and not public.wp_staff_can(new.company_id, 'admin') then
    if tg_op = 'INSERT' then
      new.start_at := now(); new.work_date := (now() at time zone 'Europe/Berlin')::date; new.end_at := null;
    else
      new.start_at := old.start_at; new.work_date := old.work_date; new.employee_id := old.employee_id;
      new.end_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists wp_time_clock_guard on public.wp_time_entries;
create trigger wp_time_clock_guard before insert or update on public.wp_time_entries
  for each row execute function public.wp_time_clock_guard();

-- 3) Trigger: wer hat angelegt/geändert + Protokoll ---------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['wp_employees','wp_time_entries'] loop
    execute format('drop trigger if exists wp_stamp_actor on public.%I', t);
    execute format('create trigger wp_stamp_actor before insert or update on public.%I for each row execute function public.wp_stamp_actor()', t);
  end loop;
  foreach t in array array['customers','vehicles','repairs','appointments','invoices','purchases','inventory','expenses',
                           'cash_entries','cash_closings','workshop_profiles','wp_employees','wp_time_entries'] loop
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t) then
      execute format('drop trigger if exists wp_log_change on public.%I', t);
      execute format('create trigger wp_log_change after insert or update or delete on public.%I for each row execute function public.wp_log_change()', t);
    end if;
  end loop;
end $$;

-- Kontrolle (nur lesen):
--   select event_object_table, count(*) from information_schema.triggers where trigger_name='wp_log_change' group by 1 order by 1;
--   select tablename, policyname from pg_policies where tablename in ('wp_activity','wp_employees','wp_time_entries') order by 1,2;
