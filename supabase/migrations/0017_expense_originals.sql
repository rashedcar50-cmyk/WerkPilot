-- Requires 0012, 0014 and 0015. One guard for received invoices (purchases and expenses) and for the link between a
-- cash expense and its withdrawal in the cash book. Apply after 0016. Replaces the purchases guard of 0014.
begin;

-- Original document: no delete, no replacing or removing it, edits is the current difference to the
-- parsed original (an object field -> value, see invoice-receive.js withEdits; a reverted correction drops its key), a void needs a reason and a valid, not future date.
create function public.wp_original_guard(tg text, old_doc jsonb, new_doc jsonb, old_company text, new_company text, old_id bigint, new_id bigint)
returns void language plpgsql set search_path = pg_catalog as $$
begin
  if new_doc is not null and new_doc ? 'void' and (old_doc is null or not old_doc ? 'void') then
    if coalesce(btrim(new_doc #>> '{void,reason}'),'')='' or coalesce(btrim(new_doc #>> '{void,at}'),'')='' then
      raise exception 'A dated void reason is required';
    end if;
    begin
      if (new_doc #>> '{void,at}')::timestamptz not between '2000-01-01' and now()+interval '1 day' then raise exception 'x'; end if;
    exception when others then raise exception 'A dated void reason is required'; end;
  end if;
  if old_doc is null then return; end if;
  if tg='DELETE' then raise exception 'Record has an original invoice' using errcode='42501'; end if;
  if new_company is distinct from old_company or new_id is distinct from old_id
     or new_doc is null
     or (new_doc - 'edits' - 'void') is distinct from (old_doc - 'edits' - 'void')
     or (old_doc ? 'void' and new_doc->'void' is distinct from old_doc->'void')
     or (new_doc ? 'edits' and jsonb_typeof(new_doc->'edits') is distinct from 'object') then
    raise exception 'Original, earlier edits or void record cannot be removed or replaced' using errcode='42501';
  end if;
end $$;

create or replace function public.wp_guard_purchase_original() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform public.wp_original_guard(tg_op,
    case when tg_op='INSERT' then null else old.original_invoice end,
    case when tg_op='DELETE' then null else new.original_invoice end,
    case when tg_op='INSERT' then null else old.company_id end,
    case when tg_op='DELETE' then null else new.company_id end,
    case when tg_op='INSERT' then null else old.id end,
    case when tg_op='DELETE' then null else new.id end);
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger wp_guard_purchase_original on public.purchases;
create trigger wp_guard_purchase_original before insert or update or delete on public.purchases
  for each row execute function public.wp_guard_purchase_original();

create function public.wp_guard_expense() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  link text; old_link text := case when tg_op='INSERT' then '' else coalesce(old.metadata->>'cashOperation','') end;
  op public.cash_operations%rowtype;
begin
  perform public.wp_original_guard(tg_op,
    case when tg_op='INSERT' then null else old.original_invoice end,
    case when tg_op='DELETE' then null else new.original_invoice end,
    case when tg_op='INSERT' then null else old.company_id end,
    case when tg_op='DELETE' then null else new.company_id end,
    case when tg_op='INSERT' then null else old.id end,
    case when tg_op='DELETE' then null else new.id end);
  if tg_op<>'INSERT' then
    -- A booked cash expense keeps its date, amount, payment method and link, and is never deleted.
    if old_link<>'' then
      if tg_op='DELETE' then raise exception 'Cash expense is booked in the cash book' using errcode='42501'; end if;
      if new.company_id is distinct from old.company_id or new.expense_date is distinct from old.expense_date or new.total_amount is distinct from old.total_amount or new.payment_method is distinct from old.payment_method
         or coalesce(new.metadata->>'cashOperation','') is distinct from old_link then
        raise exception 'Cash expense is booked in the cash book' using errcode='42501';
      end if;
    end if;
  end if;
  -- A draft saved before signing is not deleted while its withdrawal is reserved or finished.
  if tg_op='DELETE' and coalesce(old.metadata #>> '{cashPending,key}','')<>'' and exists(select 1 from public.cash_operations c
       where c.company_id=old.company_id and c.idempotency_key=old.metadata #>> '{cashPending,key}' and c.state<>'aborted') then
    raise exception 'The withdrawal of this draft is reserved or booked' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if;
  link := coalesce(new.metadata->>'cashOperation','');
  -- The key of a draft stays until its withdrawal is settled: it may only go when that withdrawal was aborted, never
  -- existed, or is the one this expense is being linked to.
  if tg_op='UPDATE' and coalesce(old.metadata #>> '{cashPending,key}','')<>''
     and (new.metadata #>> '{cashPending,key}' is distinct from old.metadata #>> '{cashPending,key}' or new.company_id is distinct from old.company_id)
     and exists(select 1 from public.cash_operations c where c.company_id=old.company_id
       and c.idempotency_key=old.metadata #>> '{cashPending,key}' and c.state<>'aborted' and c.id::text is distinct from link) then
    raise exception 'The withdrawal of this draft is reserved or booked' using errcode='42501';
  end if;
  if link<>'' and link is distinct from old_link then
    -- Lower case only: the unique index below compares text, so one withdrawal has exactly one spelling.
    if link !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Cash link is not a valid operation id' using errcode='23514';
    end if;
    select * into op from public.cash_operations where id=link::uuid;
    if not found or op.company_id is distinct from new.company_id or op.state<>'finished' or op.kind<>'withdrawal'
       or op.amount is distinct from -coalesce(new.total_amount,0) or new.payment_method is distinct from 'cash'
       or new.expense_date is distinct from op.business_date
       or exists(select 1 from public.expenses e where e.metadata->>'cashOperation'=link and e.id is distinct from new.id) then
      raise exception 'Cash link does not match a finished withdrawal of this amount and day' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
-- One expense per withdrawal, enforced against concurrent inserts too.
create unique index expenses_cash_operation_once on public.expenses ((metadata->>'cashOperation')) where coalesce(metadata->>'cashOperation','')<>'';
revoke all on function public.wp_guard_expense(), public.wp_guard_purchase_original(), public.wp_original_guard(text,jsonb,jsonb,text,text,bigint,bigint) from public,anon,authenticated;

create trigger wp_guard_expense before insert or update or delete on public.expenses
  for each row execute function public.wp_guard_expense();

commit;
