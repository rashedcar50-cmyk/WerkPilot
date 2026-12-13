-- Requires 0001, 0002 and 0012. No changes to issued invoice rows or totals.
begin;

create function public.wp_guard_purchase_original() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if old.original_invoice is not null then
    if tg_op='DELETE' then
      raise exception 'Purchase has an original invoice' using errcode='42501';
    end if;
    if new.company_id is distinct from old.company_id or new.id is distinct from old.id
       or (new.original_invoice - 'edits' - 'void') is distinct from (old.original_invoice - 'edits' - 'void')
       or (old.original_invoice ? 'void' and new.original_invoice->'void' is distinct from old.original_invoice->'void') then
      raise exception 'Purchase original or void record cannot be removed or replaced' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.original_invoice ? 'void' and
     (coalesce(btrim(new.original_invoice #>> '{void,reason}'),'')='' or
      coalesce(btrim(new.original_invoice #>> '{void,at}'),'')='') then
    raise exception 'A dated void reason is required';
  end if;
  return new;
end $$;

create trigger wp_guard_purchase_original before update or delete on public.purchases
  for each row execute function public.wp_guard_purchase_original();

-- One insert wins across devices and profiles. No authenticated UPDATE or DELETE.
create table public.issued_invoice_xml (
  company_id text not null,
  invoice_number text not null,
  profile text not null check (profile in ('en16931','xrechnung')),
  xml text not null check (length(xml)>0),
  sha256 text not null check (sha256=encode(pg_catalog.sha256(convert_to(xml,'UTF8')),'hex')),
  created_at timestamptz not null default now(),
  primary key (company_id,invoice_number)
);
alter table public.issued_invoice_xml enable row level security;
revoke all on public.issued_invoice_xml from public, anon, authenticated;
grant select on public.issued_invoice_xml to authenticated;
grant insert (company_id, invoice_number, profile, xml, sha256) on public.issued_invoice_xml to authenticated;
create policy read_issued_xml on public.issued_invoice_xml for select to authenticated
  using (public.wp_staff_can(company_id,'billing_read'));
create policy archive_issued_xml on public.issued_invoice_xml for insert to authenticated
  with check (public.wp_staff_can(company_id,'billing') and invoice_number<>'' and exists (
    select 1 from public.invoices i where i.company_id=issued_invoice_xml.company_id
      and i.invoice_number=issued_invoice_xml.invoice_number
      and coalesce(i.metadata->>'lifecycle','') not in ('draft','void')
  ));
commit;
