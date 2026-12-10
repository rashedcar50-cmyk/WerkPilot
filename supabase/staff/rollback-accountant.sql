-- Rückgängig zu migration-accountant.sql: Stand von migration-staff.sql wiederherstellen.
create or replace function public.wp_staff_can(p_company text, p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case public.wp_member_role(p_company)
      when 'developer'  then true
      when 'manager'    then true
      when 'office'     then p_area in ('base','workshop','billing','stock','cash','profile_read')
      when 'accountant' then p_area in ('base','workshop','billing','stock','books','cash','profile_read')
      when 'mechanic'   then p_area in ('base','workshop','profile_read')
      when 'warehouse'  then p_area in ('stock','profile_read')
      else false end
  ), false);
$$;
do $$
declare r record;
begin
  for r in select * from (values ('invoices','billing'), ('cash_entries','cash'), ('cash_closings','cash'), ('purchases','stock')) v(tbl, ar) loop
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name=r.tbl and column_name='company_id') then
      execute format('drop policy if exists %I on public.%I', 'wp staff role read', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role insert', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role update', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role delete', r.tbl);
      execute format('drop policy if exists %I on public.%I', 'wp staff role', r.tbl);
      execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.wp_staff_can(company_id::text, %L)) with check (public.wp_staff_can(company_id::text, %L))',
                     'wp staff role', r.tbl, r.ar, r.ar);
    end if;
  end loop;
end $$;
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
