-- 175: Pemilik pelanggan & "Sold by" untuk komisen team sale (pemilik 29 Nov 2026).
-- Pemilik pelanggan = customers.owner_id (profil akaun team, sedia ada dari 149 — satu konsep untuk gift CRM, Quick Order & POS).
-- PIN POS (pos_cashiers) dipautkan ke akaun team melalui profile_id; is_sales = ahli team sale (layak komisen / jadi pemilik automatik).
-- pos_sales.sold_by_cashier_id = snapshot siapa dikreditkan (pemilik pelanggan → PIN kasyer berkaitan, atau kasyer sales yang keyin).
-- Komisen dikira daripada jualan DIBAYAR sahaja (laporan /admin/pos/commission). Idempoten, additive.
alter table public.pos_cashiers
  add column if not exists is_sales   boolean not null default false,
  add column if not exists profile_id uuid references public.profiles(id) on delete set null;
create unique index if not exists pos_cashiers_profile_unq on public.pos_cashiers(profile_id) where profile_id is not null;

alter table public.pos_sales
  add column if not exists sold_by_cashier_id uuid references public.pos_cashiers(id) on delete set null;
create index if not exists pos_sales_sold_by_idx on public.pos_sales(sold_by_cashier_id) where sold_by_cashier_id is not null;

alter table public.customers
  add column if not exists owner_assigned_at timestamptz;
