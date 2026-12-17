-- ============================================================
-- 188_affiliate_click_source.sql — Affiliate: sumber klik (17 Dis 2026)
--
-- Pemilik mahu affiliate nampak "pautan mana / dari mana orang masuk". Klik sudah
-- direkod ikut skop (produk / halaman promo / kedai) sejak migration 165. Kini tambah:
--   source   : saluran yang affiliate pilih masa kongsi (?src=wa|fb|ig|tiktok|tg|x|lain)
--              — butang "Kongsi ke WhatsApp" di dashboard tanda src=wa secara automatik
--   referrer : hos laman perujuk (document.referrer), cth l.facebook.com, l.instagram.com;
--              null bila dibuka terus (WhatsApp/Telegram biasanya tiada perujuk)
--   device   : 'mobile' | 'desktop' daripada user-agent
-- Dashboard /affiliate: kad "Dari mana klik datang" (30 hari) + "Klik terkini".
--
-- Additive, idempotent. Kod tahan tanpa lajur ini (insert jatuh balik tanpa lajur baharu;
-- dashboard baca semula tanpa lajur bila ralat). Tiada data dipadam.
-- ============================================================

alter table public.affiliate_clicks
  add column if not exists source   text,
  add column if not exists referrer text,
  add column if not exists device   text;

create index if not exists idx_aff_clicks_affiliate_source
  on public.affiliate_clicks(affiliate_id, source, created_at desc);

comment on column public.affiliate_clicks.source   is 'Saluran kongsian dari ?src= (wa/fb/ig/tiktok/tg/x/lain) — migration 188.';
comment on column public.affiliate_clicks.referrer is 'Hos perujuk (document.referrer) tanpa www; null = dibuka terus — migration 188.';
comment on column public.affiliate_clicks.device   is 'mobile | desktop daripada user-agent — migration 188.';
