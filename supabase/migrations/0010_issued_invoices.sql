-- Protect the issued document even when written by a SECURITY DEFINER RPC.
begin;

create function public.wp_guard_issued_invoice() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
  fields constant text[] := array['status','paid_amount','updated_at','updated_by','metadata'];
  marks constant text[] := array[
    'payments','paid','paidAmount','openAmount','paymentStatus','payment',
    'lifecycleStatus','stornoAt','stornoBy','stornoById','stornoRequest','replacedBy','replacedById'
  ];
begin
  -- Always test OLD. Clearing the number or reverting to draft cannot unlock a row.
  if coalesce(old.invoice_number, '') = '' or old.metadata ->> 'lifecycle' = 'draft' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Cannot delete an issued invoice' using errcode = '23514';
  end if;

  -- JSONB subtraction removes only top-level marks. Reject non-object metadata
  -- because applying the same operator to an array would remove array items.
  if jsonb_typeof(coalesce(old.metadata, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(new.metadata, '{}'::jsonb)) <> 'object'
     or to_jsonb(new) - fields is distinct from to_jsonb(old) - fields
     or coalesce(new.metadata, '{}'::jsonb) - marks
        is distinct from coalesce(old.metadata, '{}'::jsonb) - marks then
    raise exception 'Issued invoice content is immutable' using errcode = '23514';
  end if;
  return new;
end $$;

-- Runs before wp_stamp_actor alphabetically, so attempted created_by edits cannot be masked.
create trigger wp_guard_issued_invoice before update or delete on public.invoices
  for each row execute function public.wp_guard_issued_invoice();

commit;
