-- Requires 0001..0014. One atomic cutover. Back up and reconcile offline devices first.
-- Provision real register versions as owner. Retire a version by setting valid_to before
-- inserting its successor. No register or fiscal credentials are invented here.
begin;
lock table public.invoices, public.cash_entries, public.cash_closings in access exclusive mode;

create table public.cash_registers (
  company_id text not null, register_id text not null check (btrim(register_id) not in ('','legacy')),
  location text not null check (btrim(location)<>''), serial text not null check (btrim(serial)<>''),
  name text not null check (btrim(name)<>''), valid_from timestamptz not null default clock_timestamp(),
  valid_to timestamptz, primary key(company_id,register_id,valid_from),
  check (valid_to is null or valid_to>valid_from)
);
create unique index wp_active_register on public.cash_registers(company_id,register_id) where valid_to is null;

create table public.cash_operations (
  id uuid primary key default gen_random_uuid(), company_id text not null, register_id text not null,
  register_version timestamptz not null, seq integer not null check(seq>0),
  kind text not null check(kind in ('opening','sale','deposit','refund','withdrawal')),
  amount numeric(12,2) not null check(amount<>0), invoice_id bigint references public.invoices(id),
  invoice_number text not null default '', note text not null default '', reverses integer not null default 0,
  idempotency_key text not null check(btrim(idempotency_key)<>''), state text not null default 'reserved'
    check(state in ('reserved','finished','aborted')), business_date date not null, dsfinvk_version text not null default '2.4',
  created_by uuid not null default auth.uid(), created_at timestamptz not null,
  resolved_by uuid, resolved_at timestamptz, abort_reason text, receipt jsonb,
  unique(company_id,idempotency_key), unique(company_id,register_id,seq),
  foreign key(company_id,register_id,register_version) references public.cash_registers(company_id,register_id,valid_from)
);
create unique index wp_reserved_invoice on public.cash_operations(invoice_id) where state='reserved';
create unique index wp_cash_counter_entry on public.cash_operations(company_id,register_id,reverses)
  where reverses>0 and state<>'aborted';

create table public.fiscal_transactions (
  operation_id uuid not null references public.cash_operations(id), position integer not null,
  process_type text not null, provider text not null, tx_number text not null,
  started_at timestamptz not null, finished_at timestamptz not null check(finished_at>=started_at),
  serial text not null, counter bigint not null check(counter>0), signature text not null,
  state text not null check(state='finished'), payload jsonb not null,
  primary key(operation_id,position), unique(serial,counter)
);
alter table public.cash_entries drop constraint cash_entries_pkey,
  add column register_id text not null default 'legacy', add column business_date date,
  add column operation_id uuid unique references public.cash_operations(id), add column receipt jsonb,
  add primary key(company_id,register_id,seq);
alter table public.cash_closings drop constraint cash_closings_pkey,
  add column register_id text not null default 'legacy', add column business_date date,
  add column counted numeric(12,2), add column difference numeric(12,2),
  add primary key(company_id,register_id,number);
update public.cash_entries set business_date=(at at time zone 'Europe/Berlin')::date;
update public.cash_closings set business_date=(at at time zone 'Europe/Berlin')::date;
alter table public.cash_entries alter column business_date set not null;
alter table public.cash_closings alter column business_date set not null,
  add check(register_id='legacy' or (counted is not null and difference is not null));

create table public.invoice_payments (
  id bigint generated always as identity primary key, company_id text not null,
  invoice_id bigint not null references public.invoices(id) deferrable initially deferred,
  amount numeric(12,2) not null check(amount<>0), method text not null, payment_date date not null,
  operation_id uuid unique references public.cash_operations(id), idempotency_key text not null,
  movement jsonb not null, created_by uuid default auth.uid(), created_at timestamptz not null default clock_timestamp(),
  unique(invoice_id,idempotency_key)
);
alter table public.cash_registers enable row level security;
alter table public.cash_operations enable row level security;
alter table public.fiscal_transactions enable row level security;
alter table public.invoice_payments enable row level security;
revoke all on public.cash_registers, public.cash_operations, public.fiscal_transactions, public.invoice_payments
  from public, anon, authenticated;
grant select on public.cash_registers, public.cash_operations, public.fiscal_transactions, public.invoice_payments to authenticated;
create policy wp_register_read on public.cash_registers for select to authenticated using (public.wp_staff_can(company_id,'cash_read'));
create policy wp_op_read on public.cash_operations for select to authenticated using (public.wp_staff_can(company_id,'cash_read'));
create policy wp_fiscal_read on public.fiscal_transactions for select to authenticated using (
  exists(select 1 from public.cash_operations op where op.id=operation_id and public.wp_staff_can(op.company_id,'cash_read')));
create policy wp_payment_read on public.invoice_payments for select to authenticated using (public.wp_staff_can(company_id,'billing_read'));

-- Retain every legacy movement, including repeated external IDs. Never manufacture a TSE reference.
alter table public.invoices add column payment_ledger boolean not null default true;
insert into public.invoice_payments(company_id,invoice_id,amount,method,payment_date,idempotency_key,movement,created_by,created_at)
select i.company_id,i.id,(m->>'amount')::numeric,coalesce(m->>'method','legacy'),
       coalesce(nullif(m->>'date','')::date,i.issue_date),'import:'||n,m,i.updated_by,coalesce(i.updated_at,i.created_at,now())
from public.invoices i cross join lateral jsonb_array_elements(nullif(i.metadata->'payments','null'::jsonb)) with ordinality as p(m,n)
where coalesce(i.invoice_number,'')<>'' and coalesce(i.metadata->>'lifecycle','')<>'draft'
order by i.id,n;
insert into public.invoice_payments(company_id,invoice_id,amount,method,payment_date,idempotency_key,movement,created_by,created_at)
select i.company_id,i.id,i.paid_amount,coalesce(i.metadata->>'payment','legacy'),i.issue_date,'import:balance',
  jsonb_build_object('id','legacy','amount',i.paid_amount,'method',coalesce(i.metadata->>'payment','open'),
    'date',i.issue_date,'note','Altbestand'),i.updated_by,coalesce(i.updated_at,i.created_at,now())
from public.invoices i where i.paid_amount>0 and coalesce(i.invoice_number,'')<>'' and coalesce(i.metadata->>'lifecycle','')<>'draft'
and not exists(select 1 from public.invoice_payments p where p.invoice_id=i.id);

-- Fail the entire cutover on ambiguous balances. Resolve source discrepancies before retrying.
create function public.wp_check_payment_import() returns void language plpgsql set search_path=pg_catalog as $$
begin
  if exists(select 1 from public.invoices i where coalesce(i.invoice_number,'')<>'' and i.total_amount>0
    and coalesce(i.metadata->>'lifecycle','')<>'draft' and
    (coalesce(i.paid_amount,0)<>coalesce((select sum(amount) from public.invoice_payments where invoice_id=i.id),0)
      or ((i.status='paid' or i.metadata->>'paid'='true') and coalesce(i.paid_amount,0)<>i.total_amount))) then
    raise exception 'Reconcile historical invoice payments before migration';
  end if;
end $$;
select public.wp_check_payment_import();
drop function public.wp_check_payment_import();

-- Runs after the immutable-content check in 0010. Even the old marks RPC cannot
-- replace payment history. An initial card/transfer is captured in the issue transaction.
create function public.wp_ledger_projection() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
  md jsonb := coalesce(new.metadata,'{}'); first_issue boolean := tg_op='INSERT';
  paid numeric; movements jsonb; method text; stamp timestamptz:=clock_timestamp();
begin
  new.payment_ledger:=true;
  if jsonb_typeof(md)<>'object' then raise exception 'Invalid invoice metadata'; end if;
  if coalesce(new.invoice_number,'')='' or md->>'lifecycle'='draft' then return new; end if;
  if tg_op='UPDATE' then
    first_issue:=coalesce(old.invoice_number,'')='' or coalesce(old.metadata->>'lifecycle','')='draft';
    if not first_issue then
      if md->>'lifecycleStatus' is distinct from old.metadata->>'lifecycleStatus'
        and exists(select 1 from public.cash_operations where invoice_id=new.id and state='reserved')
        then raise exception 'Reconcile reserved cash operation first'; end if;
      md:=(md-'payment') || (case when old.metadata ? 'payment' then jsonb_build_object('payment',old.metadata->'payment') else '{}'::jsonb end);
    end if;
  end if;
  if first_issue and new.total_amount>0 and coalesce(new.paid_amount,0)<>0 then
    method:=md->>'payment';
    if method is null or method not in ('card','bank') or new.paid_amount<>new.total_amount
       or not public.wp_staff_can(new.company_id,'billing') then raise exception 'Use payment RPC'; end if;
    insert into public.invoice_payments(company_id,invoice_id,amount,method,payment_date,idempotency_key,movement)
    values(new.company_id,new.id,new.paid_amount,method,(stamp at time zone 'Europe/Berlin')::date,'issue',
      jsonb_build_object('id','issue','amount',new.paid_amount,'method',method,'date',(stamp at time zone 'Europe/Berlin')::date,'note',''));
  end if;
  select coalesce(sum(amount),0),coalesce(jsonb_agg(movement order by id),'[]') into paid,movements
    from public.invoice_payments where invoice_id=new.id and company_id=new.company_id;
  new.paid_amount:=paid;
  new.status:=case when paid>=new.total_amount then 'paid' when paid>0 then 'partial' else 'open' end;
  new.metadata:=md || jsonb_build_object('payments',movements,'paidAmount',paid,'paid',new.status='paid','paymentStatus',new.status,
    'openAmount',case when md->>'lifecycleStatus'='storno' then 0 else greatest(0,new.total_amount-paid) end);
  new.updated_at:=stamp;
  return new;
end $$;
create trigger wp_ledger_projection before insert or update on public.invoices
  for each row execute function public.wp_ledger_projection();

-- Publish the authoritative arrays immediately, including imported aggregate balances.
update public.invoices set updated_at=clock_timestamp()
  where coalesce(invoice_number,'')<>'' and coalesce(metadata->>'lifecycle','')<>'draft';

create function public.wp_post_payment(p_company text,p_invoice bigint,p_key text,p_amount numeric,p_method text,p_date date,p_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare doc public.invoices%rowtype; prior public.invoice_payments%rowtype; mov jsonb;
begin
  if public.wp_staff_can(p_company,'billing') is not true then raise exception 'Denied' using errcode='42501'; end if;
  select * into doc from public.invoices where company_id=p_company and id=p_invoice for update;
  if not found or coalesce(doc.invoice_number,'')='' or doc.metadata->>'lifecycle' in ('draft','void') or coalesce(doc.total_amount,0)<=0 then raise exception 'Invoice unavailable'; end if;
  select * into prior from public.invoice_payments where invoice_id=p_invoice and idempotency_key=p_key;
  if found then
    if prior.amount is distinct from p_amount or prior.method is distinct from p_method or prior.payment_date is distinct from p_date
      or prior.movement->>'note' is distinct from p_note then raise exception 'Idempotency conflict'; end if;
    return doc.metadata->'payments';
  end if;
  if p_method is null or p_method not in ('card','bank') or nullif(btrim(p_key),'') is null or p_key like 'cash:%'
     or p_amount is null or abs(p_amount)>9999999999.99 or p_amount=0 or p_amount<>round(p_amount,2) or p_date is null or p_date>(clock_timestamp() at time zone 'Europe/Berlin')::date
     or coalesce(doc.paid_amount,0)+p_amount not between 0 and doc.total_amount or (p_amount>0 and doc.metadata->>'lifecycleStatus'='storno')
     or exists(select 1 from public.cash_operations where invoice_id=p_invoice and state='reserved') then raise exception 'Invalid or reserved payment'; end if;
  mov:=jsonb_build_object('id',p_key,'amount',p_amount,'date',p_date,'method',p_method,'note',p_note);
  insert into public.invoice_payments(company_id,invoice_id,amount,method,payment_date,idempotency_key,movement)
    values(p_company,p_invoice,p_amount,p_method,p_date,p_key,mov);
  update public.invoices set updated_at=clock_timestamp() where id=p_invoice returning metadata->'payments' into mov;
  return mov;
end $$;

create function public.wp_cash_begin(p_company text,p_register text,p_kind text,p_amount numeric,p_invoice bigint,
  p_idempotency_key text,p_note text default '',p_reverses integer default 0)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  reg public.cash_registers%rowtype; op public.cash_operations%rowtype; doc public.invoices%rowtype;
  stamp timestamptz; day_key date; next_seq integer;
  delta numeric:=case when p_kind in ('refund','withdrawal') then -p_amount else p_amount end;
begin
  if public.wp_staff_can(p_company,'cash') is not true then raise exception 'Denied' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_register)::text,0));
  select * into op from public.cash_operations where company_id=p_company and idempotency_key=p_idempotency_key;
  if found then
    if row(op.register_id,op.kind,op.amount,op.invoice_id,op.note,op.reverses)
       is distinct from row(p_register,p_kind,delta,p_invoice,p_note,p_reverses) then raise exception 'Idempotency conflict'; end if;
    select * into strict reg from public.cash_registers where company_id=p_company and register_id=p_register and valid_from=op.register_version;
    return to_jsonb(op)||jsonb_build_object('register',to_jsonb(reg));
  end if;
  if p_amount is null or p_amount>9999999999.99 or p_amount<=0 or p_amount<>round(p_amount,2) or p_reverses<0
    or ((p_kind in ('deposit','withdrawal','opening') or p_reverses>0) and btrim(p_note)='')
    or (p_invoice is not null and p_kind not in ('sale','refund')) then raise exception 'Invalid booking'; end if;
  select * into reg from public.cash_registers where company_id=p_company and register_id=p_register
    and valid_from<=clock_timestamp() and valid_to is null for share;
  if not found then raise exception 'Register inactive'; end if;
  if p_reverses>0 and not exists(select 1 from public.cash_operations where company_id=p_company and register_id=p_register
      and seq=p_reverses and state='finished' and reverses=0 and amount=-delta and invoice_id is not distinct from p_invoice
      and p_kind=case when kind='sale' then 'refund' when kind='refund' then 'sale'
        when amount>0 then 'withdrawal' else 'deposit' end) then raise exception 'Invalid correction'; end if;
  if p_kind='opening' and exists(select 1 from public.cash_operations where company_id=p_company and register_id=p_register
      and state<>'aborted') then raise exception 'Opening must be first'; end if;
  if p_invoice is not null then
    if public.wp_staff_can(p_company,'billing') is not true then raise exception 'Denied' using errcode='42501'; end if;
    select * into doc from public.invoices where company_id=p_company and id=p_invoice for update;
    if not found or coalesce(doc.invoice_number,'')='' or doc.metadata->>'lifecycle' in ('draft','void')
       or coalesce(doc.total_amount,0)<=0 or coalesce(doc.paid_amount,0)+delta not between 0 and doc.total_amount
       or (delta>0 and doc.metadata->>'lifecycleStatus'='storno') then raise exception 'Invalid invoice payment'; end if;
  end if;
  stamp:=clock_timestamp();
  day_key:=(stamp at time zone 'Europe/Berlin')::date;
  if p_reverses=0 and exists(select 1 from public.cash_closings where company_id=p_company and register_id=p_register
      and business_date=day_key) then raise exception 'Business date closed'; end if;
  select coalesce(max(seq),0)+1 into next_seq from public.cash_operations where company_id=p_company and register_id=p_register;
  insert into public.cash_operations(company_id,register_id,register_version,seq,kind,amount,invoice_id,invoice_number,
    note,reverses,idempotency_key,business_date,created_at)
  values(p_company,p_register,reg.valid_from,next_seq,p_kind,delta,p_invoice,coalesce(doc.invoice_number,''),
    p_note,p_reverses,p_idempotency_key,day_key,stamp) returning * into op;
  return to_jsonb(op)||jsonb_build_object('register',to_jsonb(reg),'fresh',true);
end $$;

create function public.wp_cash_finish(p_operation uuid,p_tse jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  op public.cash_operations%rowtype; reg public.cash_registers%rowtype; tx jsonb; txs jsonb;
  idx integer:=0; result jsonb; mov jsonb; stamp timestamptz;
begin
  select * into op from public.cash_operations where id=p_operation for update;
  if not found or public.wp_staff_can(op.company_id,'cash') is not true
     or (op.invoice_id is not null and public.wp_staff_can(op.company_id,'billing') is not true)
     then raise exception 'Denied' using errcode='42501'; end if;
  if op.state='finished' then return op.receipt; end if;
  if op.state<>'reserved' then raise exception 'Aborted operation'; end if;
  txs:=case when jsonb_typeof(p_tse)='array' then p_tse else jsonb_build_array(p_tse) end;
  if jsonb_array_length(txs)=0 then raise exception 'Missing TSE'; end if;
  for tx in select value from jsonb_array_elements(txs) loop
    idx:=idx+1;
    if jsonb_typeof(tx)<>'object' or tx->>'state' is distinct from 'finished'
      or exists(select 1 from unnest(array['processType','provider','serial','signature','start','finish']) as k
        where jsonb_typeof(tx->k) is distinct from 'string' or btrim(tx->>k)='')
      or coalesce(tx->>'txNumber','') !~ '^[1-9][0-9]*$' or coalesce(tx->>'counter','') !~ '^[1-9][0-9]*$'
      or not isfinite((tx->>'start')::timestamptz) or not isfinite((tx->>'finish')::timestamptz)
      then raise exception 'Invalid TSE evidence'; end if;
    insert into public.fiscal_transactions(operation_id,position,process_type,provider,tx_number,started_at,finished_at,
      serial,counter,signature,state,payload)
    values(op.id,idx,tx->>'processType',tx->>'provider',tx->>'txNumber',(tx->>'start')::timestamptz,
      (tx->>'finish')::timestamptz,tx->>'serial',(tx->>'counter')::bigint,tx->>'signature',tx->>'state',tx);
  end loop;
  select * into strict reg from public.cash_registers where company_id=op.company_id and register_id=op.register_id and valid_from=op.register_version;
  stamp:=clock_timestamp();
  if op.invoice_id is not null then
    perform 1 from public.invoices where id=op.invoice_id and company_id=op.company_id for update;
    if not found then raise exception 'Invoice missing'; end if;
    mov:=jsonb_build_object('id','cash:'||op.id,'amount',op.amount,'method','cash','date',op.business_date,
      'note',op.note,'cashSeq',op.seq,'registerId',op.register_id,'operationId',op.id);
    insert into public.invoice_payments(company_id,invoice_id,amount,method,payment_date,operation_id,idempotency_key,movement)
    values(op.company_id,op.invoice_id,op.amount,'cash',op.business_date,op.id,mov->>'id',mov);
    update public.invoices set updated_at=stamp where id=op.invoice_id;
  end if;
  result:=jsonb_build_object('operationId',op.id,'companyId',op.company_id,'seq',op.seq,'registerId',reg.register_id,
    'registerVersion',reg.valid_from,'registerSerial',reg.serial,'registerName',reg.name,'location',reg.location,'type',op.kind,'amount',op.amount,
    'at',op.created_at,'finishedAt',stamp,'businessDate',op.business_date,'invoiceId',op.invoice_id,'invoiceNumber',op.invoice_number,
    'note',op.note,'user',op.created_by,'reverses',op.reverses,'tse',txs->0,'transactions',txs,
    'dsfinvkVersion',op.dsfinvk_version,'payment',mov);
  insert into public.cash_entries(company_id,register_id,seq,type,amount,at,invoice_id,invoice_number,note,user_name,
    reverses,tse,business_date,operation_id,receipt)
  values(op.company_id,op.register_id,op.seq,op.kind,op.amount,op.created_at,coalesce(op.invoice_id::text,''),op.invoice_number,
    op.note,op.created_by::text,op.reverses,txs->0,op.business_date,op.id,result);
  update public.cash_operations set state='finished',resolved_at=stamp,resolved_by=auth.uid(),receipt=result where id=op.id;
  return result;
end $$;

create function public.wp_cash_abort(p_operation uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare op public.cash_operations%rowtype;
begin
  select * into op from public.cash_operations where id=p_operation for update;
  if not found or public.wp_staff_can(op.company_id,'cash') is not true then raise exception 'Denied' using errcode='42501'; end if;
  if op.state='aborted' and op.abort_reason=p_reason then return to_jsonb(op); end if;
  if op.state<>'reserved' or nullif(btrim(p_reason),'') is null then raise exception 'Abort refused'; end if;
  update public.cash_operations set state='aborted',abort_reason=p_reason,resolved_by=auth.uid(),resolved_at=clock_timestamp()
    where id=p_operation returning * into op;
  return to_jsonb(op);
end $$;

create function public.wp_cash_close(p_company text,p_register text,p_business_date date,p_counted numeric)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare stamp timestamptz; first_seq integer; last_seq integer; num integer; expected numeric; opening numeric; result jsonb;
begin
  if public.wp_staff_can(p_company,'cash') is not true then raise exception 'Denied' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_register)::text,0));
  stamp:=clock_timestamp();
  if p_counted is null or p_counted not between 0 and 9999999999.99 or p_counted<>round(p_counted,2)
     or p_business_date is null or p_business_date>(stamp at time zone 'Europe/Berlin')::date then raise exception 'Invalid count or date'; end if;
  if exists(select 1 from public.cash_operations where company_id=p_company and register_id=p_register and state='reserved')
    then raise exception 'Reserved operation'; end if;
  select coalesce(max(number),0)+1,coalesce(max(to_seq),0)+1 into num,first_seq from public.cash_closings
    where company_id=p_company and register_id=p_register;
  select max(seq) into last_seq from public.cash_entries where company_id=p_company and register_id=p_register
    and seq>=first_seq and business_date=p_business_date;
  if last_seq is null or exists(select 1 from public.cash_entries where company_id=p_company and register_id=p_register
    and seq between first_seq and last_seq and business_date<>p_business_date) then raise exception 'Close earliest open business date'; end if;
  select coalesce(sum(amount),0),coalesce(sum(amount) filter(where seq<first_seq),0) into expected,opening
    from public.cash_entries where company_id=p_company and register_id=p_register and seq<=last_seq;
  result:=jsonb_build_object('number',num,'companyId',p_company,'registerId',p_register,'businessDate',p_business_date,
    'at',stamp,'user',auth.uid(),'fromSeq',first_seq,'toSeq',last_seq,'openingBalance',opening,
    'expected',expected,'counted',p_counted,'difference',p_counted-expected);
  insert into public.cash_closings(company_id,register_id,number,at,user_name,from_seq,to_seq,report,business_date,counted,difference)
    values(p_company,p_register,num,stamp,auth.uid()::text,first_seq,last_seq,result,p_business_date,p_counted,p_counted-expected);
  return result;
end $$;

revoke all on function public.wp_ledger_projection() from public,anon,authenticated;
revoke all on function public.wp_cash_begin(text,text,text,numeric,bigint,text,text,integer),
  public.wp_cash_finish(uuid,jsonb), public.wp_cash_abort(uuid,text), public.wp_cash_close(text,text,date,numeric),
  public.wp_post_payment(text,bigint,text,numeric,text,date,text) from public,anon,authenticated;
grant execute on function public.wp_cash_begin(text,text,text,numeric,bigint,text,text,integer),
  public.wp_cash_finish(uuid,jsonb), public.wp_cash_abort(uuid,text), public.wp_cash_close(text,text,date,numeric),
  public.wp_post_payment(text,bigint,text,numeric,text,date,text) to authenticated;
revoke insert on public.cash_entries, public.cash_closings from public,anon,authenticated;
drop policy cash_entries_insert on public.cash_entries;
drop policy cash_closings_insert on public.cash_closings;
commit;
