-- Rückgängig zu migration-activity.sql. Das Protokoll und die Mitarbeiter-/Zeittabellen bleiben als Daten
-- erhalten (nicht gelöscht); es werden nur Trigger entfernt und die Rolle Buchhaltung wie vorher gesetzt.
do $$
declare t text;
begin
  foreach t in array array['customers','vehicles','repairs','appointments','invoices','purchases','inventory','expenses',
                           'cash_entries','cash_closings','workshop_profiles','wp_employees','wp_time_entries'] loop
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t) then
      execute format('drop trigger if exists wp_log_change on public.%I', t);
    end if;
  end loop;
end $$;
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
