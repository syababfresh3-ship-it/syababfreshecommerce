-- 192: Affiliate — tiga item nilai tinggi (jurang berbanding Shopee/TikTok Shop/Amazon; pemilik 19 Dis 2026).
--
-- 1) KOD KUPON AFFILIATE (atribusi ikut kod): promo_codes.affiliate_id — pelanggan taip kod affiliate di checkout →
--    diskaun (kadar app_settings.affiliate_coupon_pct) + order dikreditkan kepada affiliate itu walau tanpa klik pautan.
--    Penyelesaian untuk pelayar dalam-app TikTok/IG & silang peranti. Satu kupon per affiliate (indeks unik separa).
-- 2) ATRIBUSI IKUT AKAUN: profiles.aff_code/aff_at/aff_click/aff_src — klik semasa log masuk disimpan pada profil;
--    order ahli di peranti lain dalam tetingkap dikira (keutamaan: kupon > pautan peranti > akaun).
--    affiliate_attributions.via merekod cara atribusi ('link' | 'code' | 'account').
-- 3) PAYOUT BERJADUAL: butiran bank tetap pada profil (affiliate_bank_*), RPC affiliate_auto_payout_run() cipta
--    permohonan pengeluaran 'Auto payout' untuk setiap affiliate layak (baki ≥ min, bank tersimpan, tiada permohonan
--    terbuka) — dipanggil cron /api/cron/affiliate-payout pada hari payout (tetapan affiliate_auto_payout/_payout_day).
--
-- Lajur aff_* & affiliate_bank_* SENGAJA tidak dilindungi trigger 190 (data sendiri; ubah bank → emel amaran).
-- Additive, idempotent, service_role sahaja untuk RPC.

-- ── 1) Kupon ────────────────────────────────────────────────────────────────────
alter table public.promo_codes add column if not exists affiliate_id uuid references public.profiles(id) on delete set null;
create unique index if not exists idx_promo_codes_affiliate_one on public.promo_codes(affiliate_id) where affiliate_id is not null;
comment on column public.promo_codes.affiliate_id is 'Kod kupon peribadi affiliate — order yang guna kod ini dikreditkan kepada affiliate (migration 192).';

alter table public.affiliate_attributions add column if not exists via text not null default 'link';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'affiliate_attributions_via_check') then
    alter table public.affiliate_attributions add constraint affiliate_attributions_via_check check (via in ('link','code','account'));
  end if;
end $$;
comment on column public.affiliate_attributions.via is 'Cara atribusi: link (pautan peranti) | code (kupon affiliate) | account (profil pelanggan log masuk) — migration 192.';

-- ── 2) Atribusi ikut akaun ──────────────────────────────────────────────────────
alter table public.profiles add column if not exists aff_code  text;
alter table public.profiles add column if not exists aff_at    timestamptz;
alter table public.profiles add column if not exists aff_click uuid;
alter table public.profiles add column if not exists aff_src   text;
comment on column public.profiles.aff_code is 'Klik affiliate terakhir semasa log masuk (atribusi silang peranti, migration 192).';

-- ── 3) Butiran bank tetap + payout berjadual ────────────────────────────────────
alter table public.profiles add column if not exists affiliate_bank_name text;
alter table public.profiles add column if not exists affiliate_bank_account text;
alter table public.profiles add column if not exists affiliate_account_name text;
alter table public.profiles add column if not exists affiliate_bank_updated_at timestamptz;

create or replace function public.affiliate_auto_payout_run()
returns table (withdrawal_id uuid, affiliate_id uuid, amount numeric)
language plpgsql security definer
set search_path = public
as $$
declare v_min numeric; r record; v_id uuid; v_amt numeric;
begin
  select coalesce(nullif(value,'')::numeric, 10) into v_min from public.app_settings where key = 'affiliate_min_withdraw';
  if v_min is null then v_min := 10; end if;

  for r in
    select p.id, p.affiliate_balance, p.affiliate_bank_name, p.affiliate_bank_account, p.affiliate_account_name
      from public.profiles p
     where p.is_affiliate
       and p.affiliate_blocked_at is null
       and p.affiliate_balance >= v_min
       and nullif(trim(coalesce(p.affiliate_bank_name, '')), '') is not null
       and nullif(trim(coalesce(p.affiliate_bank_account, '')), '') is not null
       and nullif(trim(coalesce(p.affiliate_account_name, '')), '') is not null
       and not exists (select 1 from public.affiliate_withdrawals w
                        where w.affiliate_id = p.id and w.status in ('pending','approved'))
     for update of p skip locked
  loop
    v_amt := round(r.affiliate_balance, 2);
    if v_amt < v_min then continue; end if;
    update public.profiles set affiliate_balance = affiliate_balance - v_amt where id = r.id;
    insert into public.affiliate_withdrawals (affiliate_id, amount, bank_name, bank_account, account_name, status, admin_note)
    values (r.id, v_amt, trim(r.affiliate_bank_name), trim(r.affiliate_bank_account), trim(r.affiliate_account_name), 'pending', 'Auto payout')
    returning id into v_id;
    withdrawal_id := v_id; affiliate_id := r.id; amount := v_amt;
    return next;
  end loop;
end;
$$;
comment on function public.affiliate_auto_payout_run() is
  'Payout berjadual: cipta permohonan pengeluaran automatik (Auto payout) untuk affiliate layak; baki ditolak atomik (migration 192).';

do $$
begin
  execute 'revoke all on function public.affiliate_auto_payout_run() from public, anon, authenticated';
  execute 'grant execute on function public.affiliate_auto_payout_run() to service_role';
end $$;
