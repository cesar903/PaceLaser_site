begin;

create table if not exists public.pacelaser_orders (
  id uuid primary key default gen_random_uuid(),
  name text,
  bib text not null unique check (bib ~ '^[0-9]{1,8}$'),
  time text not null check (time ~ '^[0-9]{2}:[0-5][0-9]:[0-5][0-9]$'),
  status text not null default 'waiting' check (status in ('waiting', 'ready', 'done')),
  created_at timestamptz not null default now()
);

create unique index if not exists pacelaser_one_ready
  on public.pacelaser_orders (status) where status = 'ready'; 

create index if not exists pacelaser_queue_order
  on public.pacelaser_orders (created_at, id);

alter table public.pacelaser_orders enable row level security;
revoke all on table public.pacelaser_orders from public, anon, authenticated;
grant select, insert, update, delete on table public.pacelaser_orders to service_role;

-- Migrate existing orders while preserving the records.
alter table public.pacelaser_orders
  add column if not exists distance numeric;

alter table public.pacelaser_orders
  drop constraint if exists pacelaser_orders_distance_check;

alter table public.pacelaser_orders
  alter column distance type numeric using distance::numeric;

alter table public.pacelaser_orders
  drop constraint if exists pacelaser_orders_name_check;

alter table public.pacelaser_orders
  alter column name drop not null;

alter table public.pacelaser_orders
  add constraint pacelaser_orders_distance_check
  check (distance > 0 and distance < 'Infinity'::numeric);

commit;
