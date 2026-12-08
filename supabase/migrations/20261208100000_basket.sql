-- Basket checkout: orders paid together share one Paystack reference.
alter table public.orders add column if not exists checkout_reference text;
create index if not exists idx_orders_checkout on public.orders(checkout_reference);
insert into public.app_schema_versions(version) values ('2026-12-08-basket-v1') on conflict do nothing;
