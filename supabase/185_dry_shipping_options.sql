-- ============================================================
-- 185_dry_shipping_options.sql
-- Pilihan penghantaran barang kering di checkout kedai (9 Dis 2026):
--   troli ada buah segar (products.is_cold)  → kurier sejuk seperti dulu (RM15 LK / tier Ninja luar LK)
--   troli kering sahaja (kurma, kismis, …)   → Pos Laju ikut berat (+ berat kotak) / Sameday Lalamove LK / pickup
-- ADDITIVE & idempotent. CHECK delivery_method ('delivery','pickup') TIDAK diubah —
-- pickup kekal delivery_method='pickup'; pilihan kurier disimpan dalam lajur baharu.
-- Tiada view → peraturan security_invoker tidak berkenaan.
-- ============================================================

-- 1) Pilihan kurier yang dipilih pelanggan (null = pickup / order lama / jalur lama)
alter table public.orders          add column if not exists shipping_option text;
alter table public.lp_guest_orders add column if not exists shipping_option text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_shipping_option_check') then
    alter table public.orders add constraint orders_shipping_option_check
      check (shipping_option is null or shipping_option in ('cold', 'poslaju', 'sameday'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lp_guest_orders_shipping_option_check') then
    alter table public.lp_guest_orders add constraint lp_guest_orders_shipping_option_check
      check (shipping_option is null or shipping_option in ('cold', 'poslaju', 'sameday'));
  end if;
end $$;

comment on column public.orders.shipping_option is
  'cold = kurier sejuk (formula lama), poslaju = Pos Laju barang kering (ikut berat), sameday = Lalamove hari sama LK. null = pickup / order lama.';
comment on column public.lp_guest_orders.shipping_option is
  'Sama seperti orders.shipping_option — diisi oleh checkout tetamu kedai (source store-guest).';

create index if not exists idx_orders_shipping_option
  on public.orders (shipping_option) where shipping_option is not null;
create index if not exists idx_lp_guest_orders_shipping_option
  on public.lp_guest_orders (shipping_option) where shipping_option is not null;

-- 2) Zon untuk tier berat. null = semua kawasan (baris ninja_cold sedia ada kekal null).
alter table public.shipping_weight_tiers add column if not exists zone text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'shipping_weight_tiers_zone_check') then
    alter table public.shipping_weight_tiers add constraint shipping_weight_tiers_zone_check
      check (zone is null or zone in ('semenanjung', 'sabah_sarawak'));
  end if;
end $$;

create index if not exists shipping_weight_tiers_carrier_zone_min
  on public.shipping_weight_tiers (carrier_id, zone, min_kg);

-- 3) Seed PLACEHOLDER kadar Pos Laju (pemilik ganti dengan kadar sebenar di /admin/shipping).
--    Hanya jika belum ada sebarang baris untuk carrier+zone itu. Pilihan Pos Laju TIDAK muncul
--    kepada pelanggan sehingga suis dry_delivery_enabled dihidupkan (bahagian 4).
insert into public.shipping_weight_tiers (carrier_id, zone, min_kg, max_kg, fee)
select v.carrier_id, v.zone, v.min_kg, v.max_kg, v.fee
from (values
  ('poslaju', 'semenanjung',   0.00, 1.00,  8.00),
  ('poslaju', 'semenanjung',   1.00, 2.00, 10.00),
  ('poslaju', 'semenanjung',   2.00, 3.00, 12.00),
  ('poslaju', 'semenanjung',   3.00, 5.00, 16.00),
  ('poslaju', 'semenanjung',   5.00, null, 22.00),
  ('poslaju', 'sabah_sarawak', 0.00, 1.00, 14.00),
  ('poslaju', 'sabah_sarawak', 1.00, 2.00, 20.00),
  ('poslaju', 'sabah_sarawak', 2.00, 3.00, 26.00),
  ('poslaju', 'sabah_sarawak', 3.00, 5.00, 36.00),
  ('poslaju', 'sabah_sarawak', 5.00, null, 50.00)
) as v(carrier_id, zone, min_kg, max_kg, fee)
where not exists (
  select 1 from public.shipping_weight_tiers t where t.carrier_id = v.carrier_id and t.zone = v.zone
);

-- 4) Tetapan. Kedua-dua PRIVAT (tidak dalam senarai putih awam 184) — pelayar baca melalui /api/settings/delivery.
--    dry_delivery_enabled  : suis induk, lalai MATI. Hidupkan selepas kadar Pos Laju & is_cold disemak.
--    poslaju_packing_grams : berat kotak, ditambah SEKALI per bungkusan pada jumlah berat item sebelum tier Pos Laju
--                            dipilih (cth karton 5000 g → 5200 g). TIDAK dipakai untuk Ninja Cold / Lalamove.
insert into public.app_settings (key, value) values ('dry_delivery_enabled', 'false') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('poslaju_packing_grams', '200') on conflict (key) do nothing;
--    cold_packing_grams    : foam box + ice pack untuk buah segar (pemilik: ~300 g), ditambah SEKALI per bungkusan pada berat
--                            item sebelum tier luar LK dipilih. 0 = kelakuan lama. Zon LK (kos rata) tidak terjejas.
insert into public.app_settings (key, value) values ('cold_packing_grams', '300') on conflict (key) do nothing;
--    poslaju_max_kg        : had berat SATU bungkusan Pos Laju (pemilik: 30 kg). Lebih → Pos Laju tak ditawarkan. Kod lalai 30 bila baris tiada.
insert into public.app_settings (key, value) values ('poslaju_max_kg', '30') on conflict (key) do nothing;

-- Semakan: select carrier_id, zone, min_kg, max_kg, fee from public.shipping_weight_tiers order by carrier_id, zone, min_kg;
