create table if not exists public.pacelaser_orders (
  id uuid primary key default gen_random_uuid(),
  name text check (char_length(name) between 2 and 60),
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
grant select, insert, update on table public.pacelaser_orders to service_role;


-- Adds distance to new installations and to tables created by older versions.
alter table public.pacelaser_orders
  add column if not exists distance smallint;

alter table public.pacelaser_orders
  drop constraint if exists pacelaser_orders_distance_check,
  add constraint pacelaser_orders_distance_check
  check (distance in (5, 6, 7, 10, 15, 21, 42));

alter table public.pacelaser_orders alter column name drop not null;
