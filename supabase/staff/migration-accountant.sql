-- WerkPilot: Rolle "Buchhaltung" nur für die Buchhaltung (Inhaber 10.12.2026). Sicher wiederholbar.
-- Voraussetzung: migration-staff.sql ist ausgeführt. Rückgängig: rollback-accountant.sql.
--
-- accountant  liest Rechnungen und Kassenbuch (nur lesen), erfasst Ausgaben und Einkaufsbelege.
--             Keine Kunden, Fahrzeuge, Aufträge, Termine, Lager. Keine Belegnummern, kein Storno.
-- Neue Bereiche: billing_read, cash_read (lesen), purchase (Einkauf ohne Lager).
-- Für Inhaber, Büro, Mechaniker und Lager ändert sich nichts an dem, was sie sehen und tun dürfen.

create or replace function public.wp_staff_can(p_company text, p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case public.wp_member_role(p_company)
      when 'developer'  then true
      when 'manager'    then true
      when 'office'     then p_area in ('base','workshop','billing','billing_read','stock','purchase','cash','cash_read','profile_read')
      when 'accountant' then p_area in ('books','purchase','billing_read','cash_read','profile_read')
      when 'mechanic'   then p_area in ('base','workshop','profile_read')
      when 'warehouse'  then p_area in ('stock','purchase','profile_read')
      else false end
  ), false);
$$;
revoke all on function public.wp_staff_can(text,text) from public, anon;
grant execute on function public.wp_staff_can(text,text) to authenticated;

-- Rechnungen und Kasse: lesen mit *_read, schreiben nur mit dem vollen Bereich. Einkauf: eigener Bereich.
do $$
declare r record;
begin
  for r in select * from (values ('invoices','billing'), ('cash_entries','cash'), ('cash_closings','cash')) v(tbl, ar) loop
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=r.tbl and column_name='company_id') then
      execute format('drop policy if exists %I on public.%I', 'wp staff role', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role read', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role insert', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role update', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role delete', r.tbl);
      execute format('create policy %I on public.%I as restrictive for select to authenticated using (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role read', r.tbl, r.ar || '_read');
      execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role insert', r.tbl, r.ar);
      execute format('create policy %I on public.%I as restrictive for update to authenticated using (public.wp_staff_can(company_id::text, %L)) with check (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role update', r.tbl, r.ar, r.ar);
      execute format('create policy %I on public.%I as restrictive for delete to authenticated using (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role delete', r.tbl, r.ar);
    end if;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='purchases' and column_name='company_id') then
    drop policy if exists "wp staff role" on public.purchases;
    create policy "wp staff role" on public.purchases as restrictive for all to authenticated
      using (public.wp_staff_can(company_id::text, 'purchase')) with check (public.wp_staff_can(company_id::text, 'purchase'));
  end if;
end $$;

-- Belegfotos: Ausgaben -> books, sonst (Einkauf) -> purchase; Sicherungen -> nur Inhaber.
drop policy if exists "wp staff role files" on storage.objects;
create policy "wp staff role files" on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'purchase' end))
  with check (bucket_id not in ('workshop-receipts','workshop-backup-files')
         or public.wp_staff_can((storage.foldername(name))[1],
              case when bucket_id = 'workshop-backup-files' then 'admin'
                   when (storage.foldername(name))[2] = 'ausgaben' then 'books' else 'purchase' end));

-- Kontrolle (nur lesen):
--   select tablename, policyname, cmd from pg_policies where policyname like 'wp staff role%'
--     and tablename in ('invoices','cash_entries','cash_closings','purchases') order by 1,2;
