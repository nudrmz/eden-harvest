-- Delivery by state and weight: each farm's rate card, and the buyer's state.
alter table public.seller_profiles add column if not exists delivery_rates jsonb;
alter table public.orders add column if not exists delivery_state text;
create table if not exists public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  seller_id uuid not null references public.seller_profiles(id) on delete cascade,
  buyer_state text not null,
  buyer_area text,
  buyer_note text,
  items jsonb not null,
  weight_kg numeric(12,3),
  status text not null default 'requested',
  amount numeric(14,2),
  currency text not null default 'NGN',
  seller_note text,
  quoted_at timestamptz,
  expires_at timestamptz,
  checkout_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_delivery_quotes_seller on public.delivery_quotes(seller_id, status);
create index if not exists idx_delivery_quotes_buyer on public.delivery_quotes(buyer_id, seller_id);
alter table public.delivery_quotes enable row level security;
insert into public.app_schema_versions(version) values ('2026-12-13-delivery-v1') on conflict do nothing;
