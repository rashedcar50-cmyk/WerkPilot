-- Apply only after review. One repair parts version can be booked at most once.
begin;

-- A later stale repair edit must not clear an already committed booking.
-- Compare multisets so line order and prices can change without losing duplicates.
create function public.keep_booked_parts() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  was jsonb;
  now_parts jsonb;
begin
  -- Old rows can hold free text instead of a JSON list (review Claude 13.12.2026): such a row has no
  -- booked parts to protect and must stay editable, so an unreadable value never blocks the update.
  begin
    was := coalesce(nullif(old.parts,'')::jsonb,'[]'::jsonb);
    now_parts := coalesce(nullif(new.parts,'')::jsonb,'[]'::jsonb);
  exception when others then
    return new;
  end;
  if jsonb_typeof(was) <> 'array' or jsonb_typeof(now_parts) <> 'array' then return new; end if;
  if exists (
    select coalesce(nullif(p->>'sku',''),p->>'name'),p->>'qty'
    from jsonb_array_elements(was) as line(p)
    where jsonb_typeof(p)='object' and p->>'consumed'='true'
    except all
    select coalesce(nullif(p->>'sku',''),p->>'name'),p->>'qty'
    from jsonb_array_elements(now_parts) as line(p)
    where jsonb_typeof(p)='object' and p->>'consumed'='true'
  ) then raise exception 'Reload booked parts before editing'; end if;
  return new;
end $$;

create trigger keep_booked_parts before update of parts on public.repairs
  for each row when (old.parts is distinct from new.parts)
  execute function public.keep_booked_parts();

create function public.consume_repair_stock(
  p_company text, p_repair bigint, p_before jsonb, p_changes jsonb, p_add jsonb
) returns jsonb language plpgsql security invoker set search_path = pg_catalog as $$
declare
  current_parts jsonb;
  booked jsonb;
  movement jsonb;
  part jsonb;
  idx integer;
  item public.inventory%rowtype;
  amount numeric;
  balances jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_before) is distinct from 'array'
     or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)=0 then
    raise exception 'Invalid stock booking';
  end if;
  select coalesce(nullif(parts,'')::jsonb,'[]'::jsonb) into current_parts
    from public.repairs where id=p_repair and company_id=p_company for update;
  if not found then raise exception 'Repair unavailable'; end if;
  booked := p_before;
  if p_add is not null then
    if jsonb_typeof(p_add) <> 'object' or jsonb_array_length(p_changes)<>1
       or (p_changes->0->>'idx')::integer is distinct from jsonb_array_length(p_before) then
      raise exception 'Invalid new part';
    end if;
    booked := booked || jsonb_build_array(p_add);
  end if;

  -- Lock stock in a consistent order even for repairs sharing several articles.
  for movement in select value from jsonb_array_elements(p_changes) order by (value->>'stock')::bigint loop
    idx := (movement->>'idx')::integer;
    part := booked->idx;
    amount := (part->>'qty')::numeric;
    if idx is null or idx<0 or part is null or coalesce((part->>'consumed')::boolean,false)
       or jsonb_typeof(part->'qty') not in ('number','string') or amount is null
       or amount<=0 or amount::text in ('NaN','Infinity') then
      raise exception 'Invalid part';
    end if;
    select * into item from public.inventory
      where company_id=p_company and id=(movement->>'stock')::bigint for update;
    if not found or (case when coalesce(part->>'sku','')<>''
        then item.sku is distinct from part->>'sku'
        else item.name is distinct from part->>'name' end) then
      raise exception 'Stock item unavailable';
    end if;
    booked := jsonb_set(booked,array[idx::text,'consumed'],'true'::jsonb);
    if current_parts=p_before then
      update public.inventory set qty=qty-amount, updated_at=clock_timestamp()
        where company_id=p_company and id=item.id and qty>=amount returning qty into item.qty;
      if not found then raise exception 'Insufficient or inaccessible stock'; end if;
    end if;
    balances := balances || jsonb_build_object(item.id::text,item.qty);
  end loop;
  if current_parts=p_before then
    update public.repairs set parts=booked::text where company_id=p_company and id=p_repair;
    if not found then raise exception 'Repair write refused'; end if;
  elsif current_parts<>booked then
    raise exception 'Repair changed, reload before booking';
  end if;
  -- An identical retry after a lost response returns the committed state.
  return jsonb_build_object('stock',balances,'parts',booked);
end $$;

revoke all on function public.consume_repair_stock(text,bigint,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.consume_repair_stock(text,bigint,jsonb,jsonb,jsonb) to authenticated;

commit;
