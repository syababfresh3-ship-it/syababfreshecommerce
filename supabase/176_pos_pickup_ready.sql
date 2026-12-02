-- 176: Pickup kaunter — status "Ready" (barang dah dipack, menunggu pelanggan ambil).
-- Pemilik 29 Nov 2026: semua order pickup (kaunter + online) mesti muncul di POS supaya staf yang jaga hari itu
-- sedar dan boleh tukar status. Order online (orders / lp_guest_orders) sudah ada makna pickup dalam enum status
-- (delivering = sedia diambil, delivered = dah diambil) — tiada perubahan skema. Jualan pickup kaunter (migration 170)
-- hanya ada pending → paid, jadi tambah cap masa Ready. Idempoten, additive. Tanpa migration ini butang Ready
-- untuk pickup kaunter mengembalikan 503; senarai & tindakan lain tetap berfungsi.
alter table public.pos_sales
  add column if not exists pickup_ready_at timestamptz;

comment on column public.pos_sales.pickup_ready_at is
  'Pickup kaunter (170): masa staf tanda barang dah dipack & sedia diambil (POS › Pickups). null = belum.';
