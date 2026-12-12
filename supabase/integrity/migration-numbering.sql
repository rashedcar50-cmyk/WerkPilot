-- WerkPilot: Belegnummern und Storno vom Server (Entwurf 05.12.2026, auf Postgres 16 getestet; ids sind bigint wie in der Produktion).
-- Vor dem Anwenden: (1) Sicherung der Tabelle invoices (siehe rollback-numbering.sql, Kopf), (2) Abschnitt "Vorprüfung" ausführen:
-- sie muss 0 Zeilen liefern, sonst Doppelnummern zuerst klären.
--
-- Vorprüfung:
--   select company_id, invoice_number, count(*) from public.invoices
--   where coalesce(invoice_number,'') <> '' group by 1,2 having count(*) > 1;

create table if not exists public.document_counters (
  company_id text not null, series text not null, year integer not null,
  last_value integer not null default 0,
  primary key (company_id, series, year)
);
create table if not exists public.document_requests (
  request_id uuid primary key, company_id text not null, series text not null, year integer not null,
  value integer not null, created_at timestamptz not null default now()
);
alter table public.document_counters enable row level security;
alter table public.document_requests enable row level security;
-- keine Policies: nur die Funktionen unten (security definer) dürfen die Tabellen lesen und schreiben.

create or replace function public.wp_is_member(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_memberships m
                 where m.company_id = p_company and m.user_id = auth.uid() and m.active)
$$;

-- Nächste Nummer einer Reihe (RE, ST) je Werkstatt und Jahr. Dieselbe p_request liefert immer dieselbe Nummer.
-- p_min: eine Nummer, die das Gerät schon kennt, wird nie erneut vergeben.
create or replace function public.next_document_number(p_company text, p_series text, p_year integer, p_request uuid, p_min integer default 1)
returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.wp_is_member(p_company) then raise exception 'not a member of this workshop' using errcode = '42501'; end if;
  if p_series not in ('RE','ST') then raise exception 'unknown series'; end if;
  perform pg_advisory_xact_lock(hashtext(p_request::text));
  select value into v from public.document_requests where request_id = p_request and company_id = p_company and series = p_series and year = p_year;
  if found then return v; end if;
  insert into public.document_counters as c (company_id, series, year, last_value)
  values (p_company, p_series, p_year, greatest(coalesce(p_min,1), 1))
  on conflict (company_id, series, year) do update set last_value = greatest(c.last_value + 1, coalesce(p_min,1))
  returning last_value into v;
  insert into public.document_requests (request_id, company_id, series, year, value) values (p_request, p_company, p_series, p_year, v);
  return v;
end $$;

-- Storno in EINER Transaktion: prüft, dass die Rechnung noch nicht storniert ist, vergibt die ST-Nummer, schreibt das
-- Stornobeleg (Beträge = Original mit umgekehrtem Vorzeichen) und markiert das Original. Gleiche p_request => gleiches Ergebnis.
create or replace function public.cancel_invoice(p_company text, p_original bigint, p_request uuid, p_year integer, p_prefix text, p_doc jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.invoices%rowtype; n integer; num text; new_id bigint; at_ts timestamptz := now(); md jsonb;
begin
  if not public.wp_is_member(p_company) then raise exception 'not a member of this workshop' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('inv' || p_original::text));
  select * into o from public.invoices where id = p_original and company_id = p_company for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  md := coalesce(o.metadata, '{}'::jsonb);
  if md ->> 'stornoById' is not null then
    if md ->> 'stornoRequest' = p_request::text then
      return jsonb_build_object('status','same','number',md ->> 'stornoBy','id',md ->> 'stornoById','at',md ->> 'stornoAt');
    end if;
    return jsonb_build_object('status','already','number',md ->> 'stornoBy');
  end if;
  if coalesce(md ->> 'stornoOf','') <> '' or coalesce(o.invoice_number,'') = '' then raise exception 'NOT_FOUND'; end if;
  n := public.next_document_number(p_company, 'ST', p_year, p_request, 1);
  num := 'ST-' || p_prefix || '-' || p_year || '-' || lpad(n::text, greatest(4, length(n::text)), '0');
  insert into public.invoices (company_id, customer_id, vehicle_id, invoice_number, status, issue_date,
                               subtotal, tax_amount, total_amount, paid_amount, metadata, updated_at)
  values (o.company_id, o.customer_id, o.vehicle_id, num, 'paid', at_ts::date,
          -o.subtotal, -o.tax_amount, -o.total_amount, 0,
          coalesce(p_doc,'{}'::jsonb) || jsonb_build_object('stornoOf', o.id::text, 'stornoOfNumber', o.invoice_number, 'type','Stornorechnung'), at_ts)
  returning id into new_id;
  update public.invoices set metadata = md || jsonb_build_object('lifecycleStatus','storno','stornoAt',at_ts,'stornoBy',num,'stornoById',new_id::text,'stornoRequest',p_request::text),
                             updated_at = at_ts
   where id = o.id;
  return jsonb_build_object('status','created','number',num,'id',new_id::text,'at',at_ts);
end $$;

revoke all on function public.next_document_number(text,text,integer,uuid,integer) from public;
revoke all on function public.cancel_invoice(text,bigint,uuid,integer,text,jsonb) from public;
grant execute on function public.next_document_number(text,text,integer,uuid,integer) to authenticated;
grant execute on function public.cancel_invoice(text,bigint,uuid,integer,text,jsonb) to authenticated;

-- Startwerte der Zähler aus den vorhandenen Belegen (höchste Nummer je Werkstatt, Reihe und Jahr).
insert into public.document_counters (company_id, series, year, last_value)
select company_id, split_part(invoice_number,'-',1), split_part(invoice_number,'-',3)::integer, max(split_part(invoice_number,'-',4)::integer)
from public.invoices
where invoice_number ~ '^(RE|ST)-[A-Z0-9]+-[0-9]{4}-[0-9]{4,}$'
group by 1,2,3
on conflict (company_id, series, year) do update set last_value = greatest(public.document_counters.last_value, excluded.last_value);

-- Zwei Belege mit derselben Nummer in einer Werkstatt sind danach unmöglich.
create unique index if not exists invoices_company_number_uq on public.invoices (company_id, invoice_number)
  where coalesce(invoice_number,'') <> '';

-- Supabase gibt neuen Funktionen von sich aus auch "anon" das Ausführungsrecht. Ohne Anmeldung lehnt wp_is_member zwar ab,
-- trotzdem wird das Recht entzogen (nachgetragen 05.12.2026 nach der Prüfung in der Produktion).
revoke execute on function public.next_document_number(text,text,integer,uuid,integer) from anon;
revoke execute on function public.cancel_invoice(text,bigint,uuid,integer,text,jsonb) from anon;
revoke execute on function public.wp_is_member(text) from anon;
