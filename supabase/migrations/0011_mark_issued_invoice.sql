-- Keep immutable invoice content on the server, including unknown metadata keys.
begin;

create function public.mark_issued_invoice(
  p_company text, p_id bigint, p_marks jsonb, p_status text, p_paid_amount numeric
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  allowed constant text[] := array[
    'payments','paid','paidAmount','openAmount','paymentStatus','payment',
    'lifecycleStatus','stornoAt','stornoBy','stornoById','stornoRequest','replacedBy','replacedById'
  ];
  doc public.invoices%rowtype;
  stamped timestamptz;
begin
  if not public.wp_staff_can(p_company, 'billing') then
    raise exception 'Billing permission required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_marks) is distinct from 'object' or exists (
    select 1 from jsonb_object_keys(p_marks) as k(key) where not (k.key = any(allowed))
  ) then
    raise exception 'Unsupported invoice mark' using errcode = '22023';
  end if;
  select * into doc from public.invoices
    where company_id = p_company and id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if coalesce(doc.invoice_number, '') = '' or doc.metadata ->> 'lifecycle' = 'draft' then
    return jsonb_build_object('draft', true);
  end if;

  update public.invoices
     set metadata = coalesce(metadata, '{}'::jsonb) || p_marks,
         status = p_status, paid_amount = p_paid_amount, updated_at = clock_timestamp()
   where company_id = p_company and id = p_id
   returning updated_at into stamped;
  return jsonb_build_object('updated_at', stamped);
end $$;

revoke all on function public.mark_issued_invoice(text,bigint,jsonb,text,numeric) from public, anon;
grant execute on function public.mark_issued_invoice(text,bigint,jsonb,text,numeric) to authenticated;

commit;
