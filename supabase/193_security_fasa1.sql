-- 193: Keselamatan Fasa 1 — audit 20 Dis 2026 (docs/audit-keselamatan-2026-12.md), dapatan KRITIKAL disahkan LIVE.
--
-- 1) Lajur profil sensitif dikunci untuk SEMUA JWT (pelanggan & admin): mata/belanja/tier (C1 — pelanggan boleh
--    PATCH total_points lalu checkout RM0), telefon (tuntut mata POS/LP orang lain dengan menukar nombor — kini
--    hanya melalui /api/profile/phone dengan OTP WhatsApp), aff_* (atribusi affiliate palsu) dan butiran bank
--    affiliate (pintas emel amaran). Semua laluan sah menulis lajur ini dengan service_role (auth.uid() null).
-- 2) Pelanggan tidak lagi boleh INSERT terus ke orders / order_items melalui PostgREST (C2 — pesanan "paid" palsu,
--    item harga 0 dalam pesanan sebenar). Checkout sudah guna service_role (/api/orders, guest-order, LP).
-- 3) Bucket brand-assets: senarai fail (SELECT storage.objects) hanya admin. URL awam (/object/public/...) tetap
--    berfungsi untuk logo, gambar LP dan media. Dulu kunci anon boleh senaraikan wa-media/ (media WhatsApp
--    pelanggan), support/, refunds/, gift-uploads/.
-- 4) queue_wa_report: panggilan berJWT bukan admin ditolak (dulu mana-mana pelanggan boleh hantar mesej ke grup
--    staf). Tugasan berjadual memanggil melalui SQL (tiada JWT) — tidak terjejas; grant dikekalkan.
--
-- Additive & idempotent. Selepas dijalankan: ulang probe (tulis nilai sama / insert yang gagal kekangan).

-- ── 1) Trigger pelindung lajur profil ───────────────────────────────────────────
create or replace function public.trg_fn_protect_profile_cols()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;          -- service_role / SQL Editor / GoTrue
  if tg_op = 'INSERT' then
    new.is_admin                    := false;
    new.is_super_admin              := false;
    new.is_affiliate                := false;
    new.affiliate_balance           := 0;
    new.referral_code               := null;
    new.affiliate_blocked_at        := null;
    new.affiliate_terms_accepted_at := null;
    new.affiliate_terms_version     := null;
    new.total_points                := 0;
    new.total_spend                 := 0;
    new.tier_id                     := null;
    new.aff_code                    := null;
    new.aff_at                      := null;
    new.aff_click                   := null;
    new.aff_src                     := null;
    new.affiliate_bank_name         := null;
    new.affiliate_bank_account      := null;
    new.affiliate_account_name      := null;
    new.affiliate_bank_updated_at   := null;
  else
    new.is_admin                    := old.is_admin;
    new.is_super_admin              := old.is_super_admin;
    new.is_affiliate                := old.is_affiliate;
    new.affiliate_balance           := old.affiliate_balance;
    new.referral_code               := old.referral_code;
    new.affiliate_blocked_at        := old.affiliate_blocked_at;
    new.affiliate_terms_accepted_at := old.affiliate_terms_accepted_at;
    new.affiliate_terms_version     := old.affiliate_terms_version;
    new.total_points                := old.total_points;
    new.total_spend                 := old.total_spend;
    new.tier_id                     := old.tier_id;
    new.phone                       := old.phone;
    new.aff_code                    := old.aff_code;
    new.aff_at                      := old.aff_at;
    new.aff_click                   := old.aff_click;
    new.aff_src                     := old.aff_src;
    new.affiliate_bank_name         := old.affiliate_bank_name;
    new.affiliate_bank_account      := old.affiliate_bank_account;
    new.affiliate_account_name      := old.affiliate_account_name;
    new.affiliate_bank_updated_at   := old.affiliate_bank_updated_at;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_profile_cols on public.profiles;
create trigger trg_protect_profile_cols
  before insert or update on public.profiles
  for each row execute function public.trg_fn_protect_profile_cols();
comment on function public.trg_fn_protect_profile_cols() is
  'Lajur sensitif profil (peranan, baki affiliate, mata/belanja/tier, telefon, aff_*, bank affiliate, kod rujukan, terma) hanya boleh diubah service_role — SEMUA JWT dikekalkan senyap (migration 165/190/193).';

-- ── 2) Tiada INSERT pelanggan terus ke orders / order_items ─────────────────────
drop policy if exists "orders: user can insert own" on public.orders;
drop policy if exists "order_items: insert on own order" on public.order_items;

-- ── 3) brand-assets: senarai fail hanya admin (URL awam tidak terjejas) ─────────
drop policy if exists "Public read brand assets" on storage.objects;
drop policy if exists "Admin read brand assets" on storage.objects;
create policy "Admin read brand assets"
  on storage.objects for select
  using (bucket_id = 'brand-assets' and public.is_admin());

-- ── 4) queue_wa_report: tolak JWT bukan admin ───────────────────────────────────
create or replace function public.queue_wa_report(p_message text, p_source text default 'report')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_jid text;
  v_id  uuid;
begin
  -- 193: panggilan dengan JWT (PostgREST) mesti admin; SQL tanpa JWT (tugasan berjadual) dibenarkan.
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'queue_wa_report: tidak dibenarkan';
  end if;
  if p_message is null or length(btrim(p_message)) < 10 then
    raise exception 'queue_wa_report: mesej kosong / terlalu pendek';
  end if;
  if length(p_message) > 20000 then
    raise exception 'queue_wa_report: mesej melebihi 20000 aksara';
  end if;

  select value into v_jid from public.app_settings where key = 'wa_report_group_jid';
  if v_jid is null or v_jid !~ '^[0-9-]+@g\.us$' then
    raise exception 'queue_wa_report: app_settings.wa_report_group_jid belum diset (format 1234567890@g.us)';
  end if;

  select id into v_id from public.wa_outbox
   where source = coalesce(p_source, 'report') and phone = v_jid and message = p_message
     and created_at > now() - interval '20 minutes'
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.wa_outbox (phone, message, source, scheduled_at)
  values (v_jid, p_message, coalesce(p_source, 'report'), now())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.queue_wa_report(text, text) from public, anon;
grant execute on function public.queue_wa_report(text, text) to authenticated, service_role;
