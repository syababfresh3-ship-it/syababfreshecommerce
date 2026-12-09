-- 182: tutup bacaan awam yang bocor (laporan keselamatan 9 Dis 2026).
-- Kod aplikasi dah dikemas kini dahulu (orders/[id] guna klien admin; promo user_id dikuatkuasa di server).

-- 1. shipping_carriers.config boleh mengandungi kredensial kurier — admin sahaja.
--    (polisi carriers_admin_write FOR ALL sedia ada meliputi SELECT untuk admin)
drop policy if exists "carriers_read" on public.shipping_carriers;

-- 2. promo_codes: voucher peribadi (user_id) hanya nampak oleh pemiliknya; kod awam kekal boleh disemak.
drop policy if exists "active promo readable by all" on public.promo_codes;
drop policy if exists "promo_codes_read_active" on public.promo_codes;
create policy "active promo readable" on public.promo_codes
  for select
  using (active = true and (user_id is null or user_id = auth.uid()));

-- 3. app_settings: dulu SELECT using(true) — seluruh tetapan dalaman (ID sesi & JID grup WA, templat mesej,
--    persona/pengetahuan chatbot, harga borong, laporan audit keselamatan, kos) boleh dibaca sesiapa dengan anon key.
--    Kini: admin baca semua; awam/ahli hanya kunci dalam senarai putih di bawah (semua dah terpapar di storefront).
--    Semua laluan pelayan lain (getAppSettings, POS, cron, checkout, profil) guna klien service-role → tak terjejas.
--    Kunci baharu secara lalai PRIVAT; tambah ke senarai ini hanya jika klien pelayar benar-benar perlu baca.
drop policy if exists "app_settings_read" on public.app_settings;
create policy "app_settings_read_public" on public.app_settings
  for select
  using (key in (
    'store_logo_url', 'catalog_announcement',
    'default_delivery_fee', 'free_delivery_min', 'delivery_slots',
    'flash_sale_ends_at', 'flash_sale_label', 'flash_sale_promo_code',
    'google_ads_id', 'google_ads_label', 'google_ads_lead_label', 'gtm_id', 'meta_pixel_id',
    'kad_setia_target', 'kad_setia_reward',
    'cod_otp_enabled', 'cod_otp_lp_enabled', 'cod_otp_lang'
  ));
create policy "app_settings_read_admin" on public.app_settings
  for select
  using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

-- Roll back (kalau ada yang rosak): 
--   drop policy "app_settings_read_public" on public.app_settings;
--   drop policy "app_settings_read_admin" on public.app_settings;
--   create policy "app_settings_read" on public.app_settings for select using (true);
