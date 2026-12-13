-- Apply after 0015. Keep wp_edge out of PostgREST exposed schemas.
begin;
create schema wp_edge;
revoke all on schema wp_edge from public,anon,authenticated;
grant usage on schema wp_edge to authenticated;

create table public.fiscal_config (
  company_id text not null, provider text not null default 'fiskaly' check(provider='fiskaly'),
  environment text not null check(environment in ('TEST','LIVE')),
  tss_id uuid primary key default gen_random_uuid(), tss_serial text,
  state text not null default 'PENDING' check(state in ('PENDING','CREATED','UNINITIALIZED','INITIALIZED','DISABLING','DISABLED')),
  created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
  created_by uuid not null default auth.uid(), disabled_by uuid, disable_reason text,
  unique(company_id,tss_id)
);
create unique index fiscal_current on public.fiscal_config(company_id) where state<>'DISABLED';

create table public.fiscal_clients (
  company_id text not null, register_id text not null check(btrim(register_id) not in ('','legacy')),
  client_id uuid primary key default gen_random_uuid(), tss_id uuid not null,
  client_serial text not null check(btrim(client_serial)<>''), name text not null check(btrim(name)<>''),
  location text not null check(btrim(location)<>''), register_version timestamptz,
  state text not null default 'PENDING' check(state in ('PENDING','REGISTERED','RETIRING','DEREGISTERED')),
  test_id uuid not null default gen_random_uuid(), test_receipt jsonb,
  created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
  retired_at timestamptz, retired_by uuid, retire_reason text,
  foreign key(company_id,tss_id) references public.fiscal_config(company_id,tss_id),
  foreign key(company_id,register_id,register_version) references public.cash_registers(company_id,register_id,valid_from),
  unique(tss_id,client_serial), unique(company_id,register_id,register_version)
);
create unique index fiscal_active_client on public.fiscal_clients(company_id,register_id) where state<>'DEREGISTERED';
alter table public.fiscal_config enable row level security;
alter table public.fiscal_clients enable row level security;
revoke all on public.fiscal_config, public.fiscal_clients from public, anon, authenticated;
grant select on public.fiscal_config, public.fiscal_clients to authenticated;
create policy fiscal_config_read on public.fiscal_config for select to authenticated using (public.wp_staff_can(company_id,'cash_read'));
create policy fiscal_clients_read on public.fiscal_clients for select to authenticated using (public.wp_staff_can(company_id,'cash_read'));

alter table public.cash_operations add column fiscal_client_id uuid references public.fiscal_clients(client_id),
  add column outage_at timestamptz, add column outage_reason text, add column outage_by uuid,
  add column cancellation_reason text;

-- Persist UUIDs BEFORE any remote PUT. No PIN, PUK, bearer or key material enters this RPC.
create function wp_edge.manage(p_company text,p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  cfg public.fiscal_config%rowtype; c public.fiscal_clients%rowtype;
  reg text:=p->>'register'; stamp timestamptz; reason text:=nullif(btrim(p->>'reason'),'');
begin
  if public.wp_staff_can(p_company,'admin') is not true then raise exception 'DENIED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fiscal:'||p_company,0));
  select * into cfg from public.fiscal_config where company_id=p_company and state<>'DISABLED' for update;
  if p_action='allocate' and not found then
    insert into public.fiscal_config(company_id,environment) values(p_company,p->>'environment') returning * into cfg;
  end if;
  if cfg.tss_id is null or cfg.environment is distinct from p->>'environment' or
    (p_action<>'allocate' and cfg.tss_id is distinct from (p->>'tss')::uuid) then raise exception 'CONFIG_MISMATCH'; end if;
  if p_action='allocate' then return to_jsonb(cfg); end if;
  if p_action='sync' then
    if not (cfg.state=p->>'state' or (cfg.state='PENDING' and p->>'state'='CREATED')
      or (cfg.state in ('PENDING','CREATED') and p->>'state'='UNINITIALIZED')
      or (cfg.state='UNINITIALIZED' and p->>'state'='INITIALIZED')
      or (cfg.state='DISABLING' and p->>'state'='DISABLED')) then raise exception 'INVALID_STATE'; end if;
    if cfg.tss_serial is not null and cfg.tss_serial is distinct from p->>'serial' then raise exception 'CONFIG_MISMATCH'; end if;
    update public.fiscal_config set state=p->>'state', tss_serial=p->>'serial',updated_at=clock_timestamp()
      where tss_id=cfg.tss_id returning * into cfg;
    return to_jsonb(cfg);
  end if;
  if p_action='disable' then
    if cfg.state not in ('INITIALIZED','UNINITIALIZED','DISABLING') or reason is null or
      exists(select 1 from public.fiscal_clients where tss_id=cfg.tss_id and state<>'DEREGISTERED')
      then raise exception 'RETIRE_FIRST'; end if;
    update public.fiscal_config set state='DISABLING',disable_reason=coalesce(disable_reason,reason),
      disabled_by=coalesce(disabled_by,auth.uid()),updated_at=clock_timestamp() where tss_id=cfg.tss_id returning * into cfg;
    return to_jsonb(cfg);
  end if;
  if cfg.state<>'INITIALIZED' then raise exception 'TSS_NOT_INITIALIZED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,reg)::text,0));
  select * into c from public.fiscal_clients where tss_id=cfg.tss_id and register_id=reg and state<>'DEREGISTERED' for update;
  if p_action='allocate_client' then
    if c.client_id is null then
      if exists(select 1 from public.cash_registers where company_id=p_company and register_id=reg and valid_to is null)
        then raise exception 'REGISTER_CONFLICT'; end if;
      insert into public.fiscal_clients(company_id,register_id,tss_id,client_serial,name,location)
        values(p_company,reg,cfg.tss_id,p->>'serial',p->>'name',p->>'location') returning * into c;
    end if;
    if c.state='RETIRING' or row(c.client_serial,c.name,c.location) is distinct from row(p->>'serial',p->>'name',p->>'location')
      then raise exception 'REGISTER_CONFLICT'; end if;
    return to_jsonb(c);
  end if;
  if c.client_id is null or c.client_id is distinct from (p->>'client')::uuid then raise exception 'CLIENT_UNKNOWN'; end if;
  stamp:=clock_timestamp();
  if p_action='registered' and c.state='PENDING' then
    insert into public.cash_registers(company_id,register_id,serial,name,location,valid_from)
      values(p_company,reg,c.client_serial,c.name,c.location,stamp);
    update public.fiscal_clients set state='REGISTERED', register_version=stamp where client_id=c.client_id returning * into c;
  elsif p_action='test' and c.state='REGISTERED' and cfg.environment='TEST' then
    update public.fiscal_clients set test_receipt=coalesce(test_receipt,p->'receipt') where client_id=c.client_id returning * into c;
  elsif p_action='retire' and c.state in ('REGISTERED','RETIRING') and reason is not null then
    if exists(select 1 from public.cash_operations where company_id=p_company and register_id=reg and state='reserved')
      then raise exception 'RESERVED'; end if;
    update public.fiscal_clients set state='RETIRING',retire_reason=coalesce(retire_reason,reason),
      retired_by=coalesce(retired_by,auth.uid()) where client_id=c.client_id returning * into c;
  elsif p_action='retired' and c.state='RETIRING' then
    update public.cash_registers set valid_to=stamp where company_id=p_company and register_id=reg and valid_from=c.register_version;
    update public.fiscal_clients set state='DEREGISTERED',retired_at=stamp where client_id=c.client_id returning * into c;
  elsif not (p_action='registered' and c.state='REGISTERED') then raise exception 'INVALID_STATE'; end if;
  return to_jsonb(c);
end $$;

-- Direct browser RPC must not be able to submit arbitrary evidence or abort a signed transaction.
revoke execute on function public.wp_cash_begin(text,text,text,numeric,bigint,text,text,integer),
  public.wp_cash_finish(uuid,jsonb),public.wp_cash_abort(uuid,text) from public,anon,authenticated;

create function wp_edge.booking(p_company text,p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  cfg public.fiscal_config%rowtype; c public.fiscal_clients%rowtype; op public.cash_operations%rowtype;
  request jsonb:=p->'args'; reg text:=request->>'p_register'; start_result jsonb; doc jsonb;
begin
  if public.wp_staff_can(p_company,'cash') is not true then raise exception 'DENIED'; end if;
  select * into cfg from public.fiscal_config where company_id=p_company and state='INITIALIZED'
    and tss_id=(p->>'tss')::uuid and environment=p->>'environment' for share;
  if not found then raise exception 'TSS_NOT_INITIALIZED'; end if;
  if p_action='begin' then
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,reg)::text,0));
    select * into c from public.fiscal_clients where tss_id=cfg.tss_id and register_id=reg and state='REGISTERED' for share;
    if not found then raise exception 'CLIENT_UNKNOWN'; end if;
    start_result:=public.wp_cash_begin(p_company,reg,request->>'p_kind',(request->>'p_amount')::numeric,
      (request->>'p_invoice')::bigint,request->>'p_idempotency_key',coalesce(request->>'p_note',''),coalesce((request->>'p_reverses')::integer,0));
    if start_result->>'fresh'='true' then
      update public.cash_operations set fiscal_client_id=c.client_id where id=(start_result->>'id')::uuid;
    end if;
  end if;
  select * into op from public.cash_operations where company_id=p_company and id=coalesce((start_result->>'id')::uuid,(p->>'id')::uuid) for update;
  if not found then raise exception 'UNKNOWN_OPERATION'; end if;
  select * into c from public.fiscal_clients where client_id=op.fiscal_client_id and tss_id=cfg.tss_id
    and register_id=op.register_id and register_version=op.register_version and state='REGISTERED';
  if not found then raise exception 'CLIENT_UNKNOWN'; end if;
  if p_action='finish' then return public.wp_cash_finish(op.id,p->'tse'); end if;
  if p_action='abort' then return public.wp_cash_abort(op.id,op.cancellation_reason); end if;
  if p_action in ('outage','cancel_intent') and op.state='reserved' then
    if nullif(btrim(p->>'reason'),'') is null then raise exception 'REASON_REQUIRED'; end if;
    if p_action='outage' then
      update public.cash_operations set outage_at=clock_timestamp(),outage_by=auth.uid(),outage_reason=p->>'reason'
        where id=op.id and outage_at is null;
    else
      update public.cash_operations set cancellation_reason=p->>'reason' where id=op.id and cancellation_reason is null;
    end if;
    select * into op from public.cash_operations where id=op.id;
  end if;
  select jsonb_build_object('date',issue_date,'total',total_amount,'net',subtotal,'vat',tax_amount,'metadata',metadata) into doc
    from public.invoices where company_id=p_company and id=op.invoice_id;
  if doc->'metadata'->'snapshot'->'company' is null then
    doc:=coalesce(doc,'{}'::jsonb)||jsonb_build_object('seller',(select jsonb_build_object(
      'name',profile->>'workshopName','brand',profile->>'workshopBrand','address',profile->>'workshopAddress')
      from public.workshop_profiles where company_id=p_company));
  end if;
  return jsonb_build_object('op',to_jsonb(op),'client',to_jsonb(c),'invoice',doc);
end $$;
revoke all on function wp_edge.manage(text,text,jsonb),wp_edge.booking(text,text,jsonb) from public,anon,authenticated;
grant execute on function wp_edge.manage(text,text,jsonb),wp_edge.booking(text,text,jsonb) to authenticated;
commit;
