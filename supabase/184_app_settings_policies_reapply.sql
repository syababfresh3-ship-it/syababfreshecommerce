-- 184: selepas 183, awam nampak 0 baris app_settings (logo kedai jadi null) → polisi senarai putih dari 182 tiada
-- dalam DB (bahagian 3 mungkin tak ikut dijalankan). Cipta semula kedua-dua polisi baca. Idempotent.

alter table public.app_settings enable row level security;

drop policy if exists "app_settings_read_public" on public.app_settings;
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

drop policy if exists "app_settings_read_admin" on public.app_settings;
create policy "app_settings_read_admin" on public.app_settings
  for select
  using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'app_settings';
