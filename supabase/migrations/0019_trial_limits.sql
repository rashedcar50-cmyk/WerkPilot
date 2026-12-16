-- Tabah Werkstatt | Trial limits (owner 16.12.2026): 5 paid scans per trial workshop, and a server-side lock after the trial.
-- Requires 0002 (wp_member_role), 0003 (wp_is_member), 0018 (workshop_access).
-- Workshops without a row in workshop_access (the owner's own workshop, workshops invited by the owner) are never limited or locked.
begin;

-- Is this workshop locked? (self-registered, plan not "active", and plan "locked" or the 10 trial days are over)
create or replace function public.wp_workshop_locked(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workshop_access a
                  where a.company_id = p_company and a.plan <> 'active'
                    and (a.plan = 'locked' or a.trial_ends_at <= now()))
$$;
revoke all on function public.wp_workshop_locked(text) from public, anon;
grant execute on function public.wp_workshop_locked(text) to authenticated, service_role;

-- The two helpers behind almost every row policy and server function now answer "no" for a locked workshop.
create or replace function public.wp_member_role(p_company text) returns text
language sql stable security definer set search_path = public as $$
  select m.role from public.company_memberships m
   where m.company_id = p_company and m.user_id = auth.uid() and m.active
     and not public.wp_workshop_locked(p_company)
   order by case m.role when 'developer' then 0 when 'manager' then 1 else 2 end
   limit 1
$$;
create or replace function public.wp_is_member(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_memberships m
                 where m.company_id = p_company and m.user_id = auth.uid() and m.active
                   and not public.wp_workshop_locked(p_company))
$$;

-- One restrictive policy per table that carries a company_id: it applies on top of every existing policy (also those that check company_memberships directly).
drop policy if exists wp_trial_lock on public.customers;
create policy wp_trial_lock on public.customers as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.vehicles;
create policy wp_trial_lock on public.vehicles as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.inventory;
create policy wp_trial_lock on public.inventory as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.purchases;
create policy wp_trial_lock on public.purchases as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.repairs;
create policy wp_trial_lock on public.repairs as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.appointments;
create policy wp_trial_lock on public.appointments as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.expenses;
create policy wp_trial_lock on public.expenses as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.invoices;
create policy wp_trial_lock on public.invoices as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.document_counters;
create policy wp_trial_lock on public.document_counters as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.document_requests;
create policy wp_trial_lock on public.document_requests as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.cash_entries;
create policy wp_trial_lock on public.cash_entries as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.cash_closings;
create policy wp_trial_lock on public.cash_closings as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.workshop_backups;
create policy wp_trial_lock on public.workshop_backups as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.workshop_profiles;
create policy wp_trial_lock on public.workshop_profiles as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.wp_activity;
create policy wp_trial_lock on public.wp_activity as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.wp_employees;
create policy wp_trial_lock on public.wp_employees as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.wp_time_entries;
create policy wp_trial_lock on public.wp_time_entries as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.issued_invoice_xml;
create policy wp_trial_lock on public.issued_invoice_xml as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.cash_registers;
create policy wp_trial_lock on public.cash_registers as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.cash_operations;
create policy wp_trial_lock on public.cash_operations as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.invoice_payments;
create policy wp_trial_lock on public.invoice_payments as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.fiscal_config;
create policy wp_trial_lock on public.fiscal_config as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));
drop policy if exists wp_trial_lock on public.fiscal_clients;
create policy wp_trial_lock on public.fiscal_clients as restrictive for all to authenticated using (not public.wp_workshop_locked(company_id)) with check (not public.wp_workshop_locked(company_id));

-- Private files of a locked workshop (company papers for the verification stay reachable on purpose).
drop policy if exists wp_trial_lock_storage on storage.objects;
create policy wp_trial_lock_storage on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('workshop-receipts', 'workshop-backup-files') or not public.wp_workshop_locked((storage.foldername(name))[1]))
  with check (bucket_id not in ('workshop-receipts', 'workshop-backup-files') or not public.wp_workshop_locked((storage.foldername(name))[1]));

-- 5 paid scans (OCR) per trial workshop. Counted per distinct image, so the same picture sent to a second reader counts once.
create table if not exists public.workshop_ocr_images (
  company_id text not null,
  image_hash text not null,
  created_at timestamptz not null default now(),
  primary key (company_id, image_hash)
);
alter table public.workshop_ocr_images enable row level security;
revoke all on public.workshop_ocr_images from anon, authenticated;
grant select, insert, update, delete on public.workshop_ocr_images to service_role;

-- Called only by the OCR edge functions (service role). 'ok' | 'trial_limit' | 'locked' | 'denied'
create or replace function public.consume_ocr(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public as $$
declare r record; trial_company text; n integer;
begin
  -- Unlimited: a member of a workshop that is not self-registered, or whose plan is "active".
  for r in select a.plan from public.company_memberships m
             left join public.workshop_access a on a.company_id = m.company_id
            where m.user_id = p_user and m.active loop
    if r.plan is null or r.plan = 'active' then return 'ok'; end if;
  end loop;
  select m.company_id into trial_company
    from public.company_memberships m join public.workshop_access a on a.company_id = m.company_id
   where m.user_id = p_user and m.active and a.plan = 'trial' and a.trial_ends_at > now()
   order by a.trial_ends_at desc limit 1;
  if trial_company is null then
    if exists (select 1 from public.company_memberships m where m.user_id = p_user and m.active) then return 'locked'; end if;
    return 'denied';
  end if;
  if exists (select 1 from public.workshop_ocr_images where company_id = trial_company and image_hash = p_hash) then return 'ok'; end if;
  select count(*) into n from public.workshop_ocr_images where company_id = trial_company;
  if n >= 5 then return 'trial_limit'; end if;
  insert into public.workshop_ocr_images (company_id, image_hash) values (trial_company, p_hash) on conflict do nothing;
  return 'ok';
end $$;
revoke all on function public.consume_ocr(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_ocr(uuid, text) to service_role;

commit;
