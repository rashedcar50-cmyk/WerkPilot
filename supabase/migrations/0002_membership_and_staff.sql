-- WerkPilot | Scoped RLS, staff, accountant and final activity role matrix
begin;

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
revoke all on function public.wp_member_role(text) from public, anon;
grant execute on function public.wp_member_role(text) to authenticated;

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

create or replace function public.wp_staff_directory(p_company text)
returns table (user_id uuid, display_name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.display_name, m.role, m.active from public.company_memberships m
   where m.company_id = p_company and public.wp_member_role(p_company) is not null
$$;
revoke all on function public.wp_staff_directory(text) from public, anon;
grant execute on function public.wp_staff_directory(text) to authenticated;

create policy company_read on public.companies for select to authenticated
  using (public.wp_member_role(id) is not null);

grant select, insert, update, delete on public.customers to authenticated;
create policy member_access on public.customers for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.customers as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'base'))
  with check (public.wp_staff_can(company_id, 'base'));
create trigger wp_stamp_actor before insert or update on public.customers
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.vehicles to authenticated;
create policy member_access on public.vehicles for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.vehicles as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'base'))
  with check (public.wp_staff_can(company_id, 'base'));
create trigger wp_stamp_actor before insert or update on public.vehicles
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.repairs to authenticated;
create policy member_access on public.repairs for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.repairs as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'workshop'))
  with check (public.wp_staff_can(company_id, 'workshop'));
create trigger wp_stamp_actor before insert or update on public.repairs
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.appointments to authenticated;
create policy member_access on public.appointments for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.appointments as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'workshop'))
  with check (public.wp_staff_can(company_id, 'workshop'));
create trigger wp_stamp_actor before insert or update on public.appointments
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.inventory to authenticated;
create policy member_access on public.inventory for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.inventory as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'stock'))
  with check (public.wp_staff_can(company_id, 'stock'));
create trigger wp_stamp_actor before insert or update on public.inventory
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.purchases to authenticated;
create policy member_access on public.purchases for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.purchases as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'purchase'))
  with check (public.wp_staff_can(company_id, 'purchase'));
create trigger wp_stamp_actor before insert or update on public.purchases
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.expenses to authenticated;
create policy member_access on public.expenses for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_access on public.expenses as restrictive for all to authenticated
  using (public.wp_staff_can(company_id, 'books'))
  with check (public.wp_staff_can(company_id, 'books'));
create trigger wp_stamp_actor before insert or update on public.expenses
  for each row execute function public.wp_stamp_actor();

grant select, insert, update, delete on public.invoices to authenticated;
create policy member_access on public.invoices for all to authenticated
  using (public.wp_member_role(company_id) is not null)
  with check (public.wp_member_role(company_id) is not null);
create policy staff_read on public.invoices as restrictive for select to authenticated
  using (public.wp_staff_can(company_id, 'billing_read'));
create policy staff_insert on public.invoices as restrictive for insert to authenticated
  with check (public.wp_staff_can(company_id, 'billing'));
create policy staff_update on public.invoices as restrictive for update to authenticated
  using (public.wp_staff_can(company_id, 'billing'))
  with check (public.wp_staff_can(company_id, 'billing'));
create policy staff_delete on public.invoices as restrictive for delete to authenticated
  using (public.wp_staff_can(company_id, 'billing'));
create trigger wp_stamp_actor before insert or update on public.invoices
  for each row execute function public.wp_stamp_actor();

commit;
