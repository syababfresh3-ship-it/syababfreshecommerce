-- 194: Keselamatan Fasa 2 — audit 20 Dis 2026 (docs/audit-keselamatan-2026-12.md).
--
-- 1) Telefon disahkan: profiles.phone_verified_at. Diset HANYA oleh pelayan selepas OTP WhatsApp
--    (/api/profile/phone, OTP COD bila nombor sama dengan profil). Dilindungi trigger 193 untuk JWT.
--    Tuntutan mata kaunter (POS pending) & pautan pesanan LP hanya untuk nombor disahkan — dulu daftar / pesanan
--    pertama dengan nombor orang lain terus menuntut mata mereka. Profil SEDIA ADA yang ada telefon diterima sebagai
--    disahkan (grandfather) supaya pelanggan lama tidak terjejas; nombor baharu selepas ini mesti OTP.
-- 2) Tempahan atomik mata & guna promo semasa pesanan dibuat (dulu ditolak lewat — finalize/bayaran/kelulusan —
--    jadi baki sama boleh dibelanja pada beberapa pesanan serentak, dan kod max_uses=1 boleh diguna N kali).
--    reserve_points / claim_promo_use / release_promo_use (service_role). Bendera pada pesanan supaya laluan lama
--    tidak menolak dua kali: points_reserved_at, promo_claimed_at, promo_released_at.
--
-- Additive & idempotent.

-- ── 1) Telefon disahkan ─────────────────────────────────────────────────────────
alter table public.profiles add column if not exists phone_verified_at timestamptz;
comment on column public.profiles.phone_verified_at is 'Masa nombor telefon profil disahkan melalui OTP WhatsApp (migration 194). Null = belum disahkan.';
update public.profiles set phone_verified_at = coalesce(phone_verified_at, now())
 where phone is not null and length(regexp_replace(phone, '\D', '', 'g')) >= 9 and phone_verified_at is null;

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
    new.phone_verified_at           := null;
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
    new.phone_verified_at           := old.phone_verified_at;
  end if;
  return new;
end;
$$;

-- Nombor berubah melalui pelayan tanpa OTP (cth. isi automatik dari pesanan pertama) → status disahkan ditarik.
create or replace function public.trg_fn_phone_unverify_on_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.phone_tail9(new.phone) is distinct from public.phone_tail9(old.phone)
     and new.phone_verified_at is not distinct from old.phone_verified_at then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_phone_unverify_on_change on public.profiles;
create trigger trg_phone_unverify_on_change
  before update of phone on public.profiles
  for each row execute function public.trg_fn_phone_unverify_on_change();

-- Tuntutan mata kaunter hanya untuk nombor disahkan; dicetus juga bila status disahkan baru diset.
create or replace function public.loyalty_claim_pending_fn()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tail text; v_sum integer; v_n integer;
begin
  if new.phone_verified_at is null then return new; end if;
  v_tail := public.phone_tail9(new.phone);
  if length(v_tail) < 9 then return new; end if;
  if tg_op = 'UPDATE' and public.phone_tail9(old.phone) = v_tail and old.phone_verified_at is not null then return new; end if;
  with c as (
    update public.loyalty_pending set claimed_at = now(), claimed_user_id = new.id
     where claimed_at is null and public.phone_tail9(phone_norm) = v_tail
     returning points
  ) select coalesce(sum(points), 0), count(*) into v_sum, v_n from c;
  if v_sum > 0 then
    insert into public.loyalty_transactions (user_id, points, type, description)
    values (new.id, v_sum, 'earn', 'Mata belian kaunter dituntut (' || v_n || ' resit)');
    update public.profiles set total_points = total_points + v_sum where id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_loyalty_claim_pending on public.profiles;
create trigger trg_loyalty_claim_pending
  after insert or update of phone, phone_verified_at on public.profiles
  for each row execute function public.loyalty_claim_pending_fn();

-- ── 2) Tempahan atomik mata & promo ─────────────────────────────────────────────
alter table public.orders add column if not exists points_reserved_at timestamptz;
alter table public.orders add column if not exists promo_claimed_at timestamptz;
alter table public.orders add column if not exists promo_released_at timestamptz;
alter table public.lp_guest_orders add column if not exists points_reserved_at timestamptz;
alter table public.lp_guest_orders add column if not exists promo_claimed_at timestamptz;
alter table public.lp_guest_orders add column if not exists promo_released_at timestamptz;

-- Tolak mata hanya jika baki cukup (satu penyata, atomik). true = berjaya.
create or replace function public.reserve_points(p_user uuid, p_points integer)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  if p_points is null or p_points <= 0 then return true; end if;
  update public.profiles set total_points = total_points - p_points
   where id = p_user and total_points >= p_points;
  get diagnostics n = row_count;
  return n = 1;
end;
$$;

-- Tuntut satu guna kod promo hanya jika masih aktif & belum capai max_uses (atomik). true = berjaya.
create or replace function public.claim_promo_use(p_promo uuid)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  update public.promo_codes set uses_count = uses_count + 1
   where id = p_promo and active and (max_uses is null or uses_count < max_uses);
  get diagnostics n = row_count;
  return n = 1;
end;
$$;

-- Pulangkan satu guna (pesanan batal/luput sebelum selesai).
create or replace function public.release_promo_use(p_promo uuid)
returns void
language sql security definer
set search_path = public
as $$
  update public.promo_codes set uses_count = greatest(0, uses_count - 1) where id = p_promo;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.reserve_points(uuid, integer)', 'public.claim_promo_use(uuid)', 'public.release_promo_use(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
