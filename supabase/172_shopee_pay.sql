-- 172: ShopeePay (CHIP payment_method_whitelist 'shopee_pay' — disahkan diterima API 29 Nov 2026).
-- orders.payment_method ialah enum → tambah nilai. Baris kaedah ditambah TIDAK AKTIF: pelanggan tak nampak sehingga
-- pemilik hidupkan di Admin → Payments selepas ujian bayaran RM1. Idempoten.
alter type public.payment_method add value if not exists 'shopee_pay';
insert into public.payment_methods (id, label, sublabel, is_active, sort_order)
values ('shopee_pay', 'ShopeePay', 'Bayar dengan app Shopee', false, 4)
on conflict (id) do nothing;
