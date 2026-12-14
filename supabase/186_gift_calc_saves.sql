-- ============================================================
-- 186_gift_calc_saves.sql
-- Simpanan Kalkulator Custom Gift (14 Dis 2026): team sale simpan kiraan (senarai item + snapshot
-- kos/harga/margin masa simpan), kemaskini esok (versi lama ke `history`), rujuk semula kos & untung,
-- dan pautkan ke sebut harga (quotation_id diisi editor selepas sebut harga dicipta).
-- ADDITIVE & idempotent. Tiada view → peraturan security_invoker tidak berkenaan.
-- Akses melalui route API admin (service role); polisi RLS admin untuk RLS am (corak 146_quotations).
-- ============================================================

create table if not exists public.gift_calc_saves (
  id               uuid primary key default gen_random_uuid(),
  label            text not null,
  items            jsonb not null default '[]'::jsonb,
  sheet_fetched_at timestamptz,
  quotation_id     uuid references public.quotations(id) on delete set null,
  history          jsonb not null default '[]'::jsonb,
  created_by       uuid references public.profiles(id) on delete set null,
  created_by_name  text,
  updated_by       uuid references public.profiles(id) on delete set null,
  updated_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table  public.gift_calc_saves is 'Simpanan Kalkulator Custom Gift (/admin/kurma/kalkulator): senarai item + snapshot kos/harga/margin masa simpan.';
comment on column public.gift_calc_saves.items is '[{ id, title, description, query (format pautan kalkulator), snapshot {mode,kurma,weight,qty,tier,kosSeunit,cadangan,jual,selepasDiskaun,jualan,kosJumlah,komisyen,komisyenSale,fi,delivery,pelangganBayar,baki,marginPct,marginCukup} }]';
comment on column public.gift_calc_saves.history is 'Versi terdahulu bila items dikemaskini: [{ saved_at, by, sheet_fetched_at, items }] (terbaru dahulu, maks 20).';
comment on column public.gift_calc_saves.sheet_fetched_at is 'fetched_at cache Sheet yang dipakai masa simpan — beza dengan cache semasa = kos mungkin berubah.';

create index if not exists idx_gift_calc_saves_updated_at on public.gift_calc_saves (updated_at desc);
create index if not exists idx_gift_calc_saves_quotation  on public.gift_calc_saves (quotation_id) where quotation_id is not null;

alter table public.gift_calc_saves enable row level security;

drop policy if exists gift_calc_saves_admin on public.gift_calc_saves;
create policy gift_calc_saves_admin on public.gift_calc_saves
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
