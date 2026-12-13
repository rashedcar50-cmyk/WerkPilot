-- WerkPilot | Legacy base columns, company-id-type-fix, cloud-sync-fix and current client row shapes
begin;

create table public.companies (
  id text primary key,
  name text,
  country text default 'DE',
  currency text default 'EUR'
);
create table public.company_memberships (
  company_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.companies enable row level security;
alter table public.company_memberships enable row level security;
revoke all on public.companies, public.company_memberships from anon, authenticated;
grant select on public.companies, public.company_memberships to authenticated;
create policy own_memberships on public.company_memberships for select to authenticated
  using (user_id = auth.uid());

create table public.customers (
  id bigint generated always as identity primary key,
  company_id text not null,
  customer_number text,
  first_name text,
  last_name text,
  company_name text,
  phone text,
  mobile text,
  email text,
  street text,
  postal_code text,
  city text,
  country text,
  tax_id text,
  notes text,
  metadata jsonb default '{}'::jsonb,
  name text,
  address text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
create index customers_workshop_idx on public.customers (company_id);

create table public.vehicles (
  id bigint generated always as identity primary key,
  company_id text not null,
  plate text,
  vin text,
  make text,
  model text,
  year text,
  engine text,
  paint text,
  customer_id text,
  km numeric,
  next_service_km numeric,
  photo text,
  hsn text,
  tsn text,
  kba text,
  first_registration text,
  engine_displacement_cm3 text,
  engine_power_kw text,
  rated_rpm text,
  fuel_type text,
  max_weight text,
  seats text,
  vehicle_class text,
  ocr_source text,
  next_hu text,
  tsn_full text,
  vin_check_digit text,
  typ1 text,
  typ2 text,
  typ3 text,
  typ4 text,
  emission_class text,
  emission_code text,
  special_notes text,
  gearbox_code text,
  brake_code_front text,
  brake_code_rear text,
  max_weight_national text,
  unladen_weight text,
  tire_axle1 text,
  tire_axle2 text,
  date_k text,
  ocr_raw text,
  vsn text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.vehicles enable row level security;
revoke all on public.vehicles from anon, authenticated;
create index vehicles_workshop_idx on public.vehicles (company_id);

create table public.inventory (
  id bigint generated always as identity primary key,
  company_id text not null,
  sku text,
  name text,
  qty numeric default 0,
  buy numeric default 0,
  sell numeric default 0,
  min_qty numeric default 3,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.inventory enable row level security;
revoke all on public.inventory from anon, authenticated;
create index inventory_workshop_idx on public.inventory (company_id);

create table public.purchases (
  id bigint generated always as identity primary key,
  company_id text not null,
  supplier text,
  item text,
  qty numeric default 1,
  price numeric default 0,
  receipt_url text,
  invoice_number text,
  subtotal numeric default 0,
  tax_amount numeric default 0,
  total_amount numeric default 0,
  purchase_date date,
  payment_status text default 'pending',
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.purchases enable row level security;
revoke all on public.purchases from anon, authenticated;
create index purchases_workshop_idx on public.purchases (company_id);

create table public.repairs (
  id bigint generated always as identity primary key,
  company_id text not null,
  vehicle_id text,
  description text,
  complaint text,
  tech text,
  hours numeric default 0,
  status text,
  km numeric,
  fuel text,
  jobs text,
  parts text,
  repair_date date,
  photos text,
  created_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.repairs enable row level security;
revoke all on public.repairs from anon, authenticated;
create index repairs_workshop_idx on public.repairs (company_id);

create table public.appointments (
  id bigint generated always as identity primary key,
  company_id text not null,
  customer_id bigint,
  vehicle_id bigint,
  title text,
  status text,
  start_at timestamptz,
  notes text,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.appointments enable row level security;
revoke all on public.appointments from anon, authenticated;
create index appointments_workshop_idx on public.appointments (company_id);

create table public.expenses (
  id bigint generated always as identity primary key,
  company_id text not null,
  category text,
  description text,
  expense_date date,
  net_amount numeric,
  tax_amount numeric,
  total_amount numeric,
  payment_method text,
  receipt_number text,
  metadata jsonb default '{}'::jsonb,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.expenses enable row level security;
revoke all on public.expenses from anon, authenticated;
create index expenses_workshop_idx on public.expenses (company_id);

create table public.invoices (
  id bigint generated always as identity primary key,
  company_id text not null,
  customer_id bigint,
  vehicle_id bigint,
  work_order_id bigint,
  invoice_number text,
  status text default 'open',
  issue_date date,
  due_date date,
  subtotal numeric,
  tax_amount numeric,
  total_amount numeric,
  paid_amount numeric default 0,
  notes text,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_by uuid,
  updated_by uuid
);
alter table public.invoices enable row level security;
revoke all on public.invoices from anon, authenticated;
create index invoices_workshop_idx on public.invoices (company_id);

commit;
