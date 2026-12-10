-- WerkPilot: Mitarbeiter-Zugänge mit Rollen (Eigentümer 09.12.2026).
-- Sicher wiederholbar. Rückgängig: rollback-staff.sql. Danach immer auch migration-accountant.sql ausführen (Rolle Buchhaltung, 10.12.2026).
--
-- Rollen je Werkstatt (company_memberships.role):
--   developer, manager  Inhaber: alles
--   office              Büro: Kunden, Fahrzeuge, Aufträge, Termine, Rechnungen/KV, Einkauf/Lager, Kasse
--   accountant          Buchhaltung: wie Büro + Ausgaben/Buchhaltung
--   mechanic            Mechaniker: Kunden, Fahrzeuge, Aufträge, Termine -- keine Preise, Rechnungen, Kasse
--   warehouse           Lager: Einkauf und Lager
-- Lohn, Sicherungen, Werkstatt-Einstellungen (schreiben) und Altbestand-Tabellen: nur Inhaber.
--
-- Umsetzung: die vorhandenen "members can ..."-Regeln bleiben unverändert (Werkstatt-Trennung).
-- Dazu kommt je Tabelle eine RESTRICTIVE-Regel; Postgres verlangt dann BEIDE. Für Inhaber ändert sich nichts.
-- Belegnummern und Storno (security definer) prüfen zusätzlich die Rolle.
-- Jede Zeile der Arbeitstabellen bekommt created_by / updated_by (wer hat angelegt / zuletzt geändert).
--
-- Vorprüfung (nur lesen): select role, active, count(*) from company_memberships group by 1,2;

-- 1) Rolle und Rechte ---------------------------------------------------------------------------
alter table public.company_memberships add column if not exists display_name text not null default '';
alter table public.company_memberships add column if not exists invited_by uuid;
alter table public.company_memberships add column if not exists updated_at timestamptz not null default now();
create unique index if not exists company_memberships_company_user_uq on public.company_memberships (company_id, user_id);

create or replace function public.wp_member_role(p_company text) returns text
language sql stable security definer set search_path = public as $$
  select m.role from public.company_memberships m
   where m.company_id = p_company and m.user_id = auth.uid() and m.active
   order by case m.role when 'developer' then 0 when 'manager' then 1 else 2 end
   limit 1
$$;

create or replace function public.wp_staff_can(p_company text, p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.wp_member_role(p_company)
    when 'developer'  then true
    when 'manager'    then true
    when 'office'     then p_area in ('base','workshop','billing','stock','cash','profile_read')
    when 'accountant' then p_area in ('base','workshop','billing','stock','books','cash','profile_read')
    when 'mechanic'   then p_area in ('base','workshop','profile_read')
    when 'warehouse'  then p_area in ('stock','profile_read')
    else false end
$$;

revoke all on function public.wp_member_role(text) from public, anon;
revoke all on function public.wp_staff_can(text,text) from public, anon;
grant execute on function public.wp_member_role(text) to authenticated;
grant execute on function public.wp_staff_can(text,text) to authenticated;

-- 2) Zusätzliche (restriktive) Regeln je Tabelle ---------------------------------------------------
do $$
declare r record; t text; area text;
begin
  for r in select * from (values
      ('customers','base'), ('vehicles','base'),
      ('repairs','workshop'), ('appointments','workshop'),
      ('invoices','billing'),
      ('purchases','stock'), ('inventory','stock'),
      ('expenses','books'),
      ('cash_entries','cash'), ('cash_closings','cash'),
      ('workshop_backups','admin'),
      -- Altbestand (von der App nicht benutzt): nur Inhaber
      ('employees','admin'), ('payroll','admin'), ('estimates','admin'), ('estimate_items','admin'),
      ('invoice_items','admin'), ('payments','admin'), ('bank_transactions','admin'), ('journal','admin'),
      ('time_entries','admin'), ('work_orders','admin'), ('suppliers','admin'), ('inventory_movements','admin'),
      ('attachments','admin'), ('app_settings','admin'), ('activity_logs','admin')
    ) v(tbl, ar)
  loop
    t := r.tbl; area := r.ar;
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t and column_name='company_id') then
      execute format('drop policy if exists %I on public.%I', 'wp staff role', t);
      execute format('create policy %I on public.%I as restrictive for all to authenticated '
                     'using (public.wp_staff_can(company_id::text, %L)) with check (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role', t, area, area);
    end if;
  end loop;
end $$;

-- Werkstatt-Angaben: alle Mitglieder lesen (Briefkopf), nur Inhaber ändern.
drop policy if exists "wp staff role read" on public.workshop_profiles;
drop policy if exists "wp staff role insert" on public.workshop_profiles;
drop policy if exists "wp staff role update" on public.workshop_profiles;
create policy "wp staff role read" on public.workshop_profiles as restrictive for select to authenticated
  using (public.wp_staff_can(company_id, 'profile_read'));
create policy "wp staff role insert" on public.workshop_profiles as restrictive for insert to authenticated
  with check (public.wp_staff_can(company_id, 'admin'));
create policy "wp staff role update" on public.workshop_profiles as restrictive for update to authenticated
  using (public.wp_staff_can(company_id, 'admin')) with check (public.wp_staff_can(company_id, 'admin'));

-- Belegfotos (Einkauf / Ausgaben) und Sicherungsdateien.
drop policy if exists "wp staff role files" on storage.objects;
create policy "wp staff role files" on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'stock' end))
  with check (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'stock' end));

-- 3) Belegnummern und Storno: nur wer Rechnungen bearbeiten darf ------------------------------------
do $$
declare f text; src text; n int;
begin
  foreach f in array array['public.next_document_number(text,text,integer,uuid,integer)',
                           'public.cancel_invoice(text,bigint,uuid,integer,text,jsonb)']
  loop
    src := pg_get_functiondef(f::regprocedure);
    if position('wp_staff_can(p_company, ''billing'')' in src) > 0 then continue; end if;   -- schon umgestellt
    n := (length(src) - length(replace(src, 'public.wp_is_member(p_company)', ''))) / length('public.wp_is_member(p_company)');
    if n <> 1 then raise exception 'unexpected body of % (% checks)', f, n; end if;
    execute replace(src, 'public.wp_is_member(p_company)', 'public.wp_staff_can(p_company, ''billing'')');
  end loop;
end $$;

-- 4) Wer hat angelegt / geändert -------------------------------------------------------------------
create or replace function public.wp_stamp_actor() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;            -- Server / SQL-Editor: unverändert
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.created_by := old.created_by;                         -- bleibt, wer angelegt hat
  end if;
  new.updated_by := auth.uid();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['customers','vehicles','repairs','appointments','invoices','purchases','inventory','expenses']
  loop
    execute format('alter table public.%I add column if not exists created_by uuid', t);
    execute format('alter table public.%I add column if not exists updated_by uuid', t);
    execute format('drop trigger if exists wp_stamp_actor on public.%I', t);
    execute format('create trigger wp_stamp_actor before insert or update on public.%I for each row execute function public.wp_stamp_actor()', t);
  end loop;
end $$;

-- 5) Namen der Mitarbeiter für die eigene Werkstatt (für "erstellt von") --------------------------
create or replace function public.wp_staff_directory(p_company text)
returns table (user_id uuid, display_name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.display_name, m.role, m.active from public.company_memberships m
   where m.company_id = p_company and public.wp_member_role(p_company) is not null
$$;
revoke all on function public.wp_staff_directory(text) from public, anon;
grant execute on function public.wp_staff_directory(text) to authenticated;

-- 6) Sicherheitslücke aus der Anfangszeit: die alte Tabelle "companies" war für jeden (auch ohne Anmeldung)
--    les- und schreibbar. Die App benutzt sie nicht; Mitglieder behalten ihre Leseregel.
drop policy if exists "wp_companies_all" on public.companies;

-- Prüfung danach (nur lesen):
--   select tablename, policyname, permissive from pg_policies where policyname like 'wp staff role%' order by 1;
--   select position('wp_staff_can' in pg_get_functiondef('public.cancel_invoice(text,bigint,uuid,integer,text,jsonb)'::regprocedure)) > 0;
