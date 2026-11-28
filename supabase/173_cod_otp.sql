-- 173: Pengesahan nombor WhatsApp (OTP) untuk pesanan COD di checkout kedai — pemilik 29 Nov 2026.
-- Kadar batal COD 10% vs 3.6%; kod 6 digit via templat Authentication WhatsApp Official membuktikan nombor hidup.
-- Nombor yang disahkan diingati (lalai 30 hari, tetapan cod_otp_valid_days). OTP sendiri guna jadual support_otps (105).
-- Tetapan app_settings: cod_otp_enabled ('on'|'off', lalai off), cod_otp_template (lalai 'syabab_otp'), cod_otp_lang ('ms').
create table if not exists public.cod_verified_phones (
  phone_norm   text primary key,                 -- 60xxxxxxxxx
  verified_at  timestamptz not null default now(),
  via          text not null default 'whatsapp', -- whatsapp (Official) | gateway (fallback ujian)
  ip           text
);
alter table public.cod_verified_phones enable row level security;   -- tiada polisi = service_role sahaja
