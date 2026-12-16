-- Tabah Werkstatt | 10-day trial and company verification for self-registered workshops (owner 16.12.2026)
-- Requires 0001 (company_memberships) and 0007 (private storage conventions).
-- Workshops WITHOUT a row in workshop_access (all workshops invited by the owner) are never limited.
-- Only the server functions (service role) write these tables; workshops can only read their own rows.
begin;

create table if not exists public.workshop_access (
  company_id    text primary key,
  trial_ends_at timestamptz not null default (now() + interval '10 days'),
  plan          text not null default 'trial' check (plan in ('trial', 'active', 'locked')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.workshop_access enable row level security;

drop policy if exists "members read own access" on public.workshop_access;
create policy "members read own access" on public.workshop_access for select to authenticated
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_access.company_id and cm.user_id = auth.uid() and cm.active = true));

create table if not exists public.workshop_verifications (
  company_id    text primary key,
  legal_name    text not null default '',
  legal_form    text not null default '',
  register_no   text not null default '',
  tax_no        text not null default '',
  vat_id        text not null default '',
  street        text not null default '',
  zip           text not null default '',
  city          text not null default '',
  country       text not null default 'DE',
  docs          jsonb not null default '[]'::jsonb,
  status        text not null default 'draft'
                check (status in ('draft', 'submitted', 'needs_review', 'verified', 'rejected')),
  checks        jsonb not null default '{}'::jsonb,
  submitted_at  timestamptz,
  checked_at    timestamptz,
  reviewed_at   timestamptz,
  review_note   text not null default '',
  updated_at    timestamptz not null default now()
);
alter table public.workshop_verifications enable row level security;

drop policy if exists "members read own verification" on public.workshop_verifications;
create policy "members read own verification" on public.workshop_verifications for select to authenticated
  using (exists (select 1 from public.company_memberships cm
    where cm.company_id = workshop_verifications.company_id and cm.user_id = auth.uid() and cm.active = true));

revoke all on public.workshop_access, public.workshop_verifications from anon, authenticated;
grant select on public.workshop_access, public.workshop_verifications to authenticated;
grant select, insert, update, delete on public.workshop_access, public.workshop_verifications to service_role;

-- Private bucket for the uploaded company papers: <company_id>/<file>. Members upload and read their own
-- folder; the platform owner reads them in the Supabase dashboard.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-verification', 'company-verification', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "members upload company papers" on storage.objects;
create policy "members upload company papers" on storage.objects for insert to authenticated
  with check (bucket_id = 'company-verification' and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

drop policy if exists "members read company papers" on storage.objects;
create policy "members read company papers" on storage.objects for select to authenticated
  using (bucket_id = 'company-verification' and exists (select 1 from public.company_memberships cm
    where cm.company_id = (storage.foldername(name))[1] and cm.user_id = auth.uid() and cm.active = true));

commit;
