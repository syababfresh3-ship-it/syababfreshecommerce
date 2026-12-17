-- 190: Pakej stabil affiliate — audit akhir 17 Dis 2026 sebelum jemput affiliate sebenar.
--
-- 1) KESELAMATAN (insider): polisi "profiles: admin full access" (003) tiada WITH CHECK dan trigger 165
--    mengecualikan admin → mana-mana admin biasa (team sale) boleh PATCH affiliate_balance / is_super_admin
--    sendiri melalui PostgREST dengan sesi pelayar, lalu withdraw & "Mark as paid". Kini trigger lindungi
--    lajur sensitif untuk SEMUA JWT (admin termasuk); hanya service_role / SQL (auth.uid() null) boleh ubah.
--    Semua laluan app yang sah memang guna service_role (API routes). BEFORE INSERT juga (dulu UPDATE sahaja).
-- 2) bank_transfer TIDAK lagi dikira "settled" tanpa payment_status='paid' (RPC langkah B & D) — hanya cod.
--    (TS isOrderSettled diubah serentak.) Dulu order pindahan bank yang tak pernah dibayar tetapi ditanda
--    delivered dapat komisen.
-- 3) RPC D: affiliate tidak aktif (Remove) → baris pending DITANGGUH (tidak dipilih), bukan di-void.
--    Aktifkan semula → kredit berjalan semula. Dulu void kekal 'affiliate_inactive'.
-- 4) profiles.affiliate_blocked_at (Remove = sekat daftar semula di /affiliate/join sehingga diaktifkan admin),
--    affiliate_terms_accepted_at / affiliate_terms_version (rekod persetujuan terma).
-- 5) affiliate_withdrawals.processed_by / paid_at (jejak audit payout); RPC affiliate_withdrawal_set_status
--    tandatangan baharu (p_by) — versi 3-hujah DIPADAM supaya PostgREST tidak keliru (overload).
--
-- Additive, idempotent. Kebenaran kekal service_role sahaja.

-- ── 4) Lajur baharu ───────────────────────────────────────────────────────────────
alter table public.profiles add column if not exists affiliate_blocked_at timestamptz;
alter table public.profiles add column if not exists affiliate_terms_accepted_at timestamptz;
alter table public.profiles add column if not exists affiliate_terms_version text;
comment on column public.profiles.affiliate_blocked_at is 'Diset bila admin Remove affiliate; /api/affiliate/signup tolak selagi tidak null (migration 190).';

alter table public.affiliate_withdrawals add column if not exists processed_by uuid references public.profiles(id) on delete set null;
alter table public.affiliate_withdrawals add column if not exists paid_at timestamptz;

-- ── 1) Trigger pelindung lajur profil — SEMUA JWT ─────────────────────────────────
-- Susunan trigger BEFORE INSERT ikut nama: trg_protect_profile_cols < trg_set_referral_code (027), jadi
-- referral_code yang di-null di sini dijana semula oleh 027 daripada uuid.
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
  else
    new.is_admin                    := old.is_admin;
    new.is_super_admin              := old.is_super_admin;
    new.is_affiliate                := old.is_affiliate;
    new.affiliate_balance           := old.affiliate_balance;
    new.referral_code               := old.referral_code;
    new.affiliate_blocked_at        := old.affiliate_blocked_at;
    new.affiliate_terms_accepted_at := old.affiliate_terms_accepted_at;
    new.affiliate_terms_version     := old.affiliate_terms_version;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_profile_cols on public.profiles;
create trigger trg_protect_profile_cols
  before insert or update on public.profiles
  for each row execute function public.trg_fn_protect_profile_cols();
comment on function public.trg_fn_protect_profile_cols() is
  'Lajur sensitif profil (is_admin, is_super_admin, is_affiliate, affiliate_balance, referral_code, affiliate_blocked_at, terma) hanya boleh diubah service_role — SEMUA JWT termasuk admin dikekalkan senyap (migration 165/190).';

-- ── 5) RPC status pengeluaran + processed_by / paid_at ───────────────────────────
drop function if exists public.affiliate_withdrawal_set_status(uuid, text, text);
create or replace function public.affiliate_withdrawal_set_status(p_id uuid, p_status text, p_note text default null, p_by uuid default null)
returns text
language plpgsql security definer
set search_path = public
as $$
declare v record;
begin
  if p_status not in ('approved','rejected','paid') then raise exception 'bad_status'; end if;
  select * into v from public.affiliate_withdrawals where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if v.status in ('paid','rejected') then raise exception 'final'; end if;
  if v.status = 'approved' and p_status = 'approved' then raise exception 'bad_transition'; end if;

  update public.affiliate_withdrawals
     set status = p_status,
         admin_note = coalesce(nullif(trim(p_note), ''), admin_note),
         processed_at = now(),
         processed_by = coalesce(p_by, processed_by),
         paid_at = case when p_status = 'paid' then now() else paid_at end
   where id = p_id;

  if p_status = 'rejected' then
    update public.profiles set affiliate_balance = affiliate_balance + v.amount where id = v.affiliate_id;
  end if;
  return p_status;
end;
$$;

-- ── 2) + 3) Sapuan kredit: bank_transfer perlu paid; affiliate tidak aktif ditangguh ──
create or replace function public.affiliate_credit_due(p_limit integer default 300)
returns table (affiliate_id uuid, total numeric, n integer)
language plpgsql security definer
set search_path = public
as $$
#variable_conflict use_column
declare v_hold integer; v_cb integer;
begin
  v_hold := public.affiliate_hold_days();
  v_cb   := public.affiliate_clawback_days();

  -- A) Sapu pending yang ordernya dibatalkan/refund melalui laluan lain.
  update public.affiliate_attributions a
     set status = 'reversed', reversed_at = now(), reversed_reason = 'order_cancelled'
   where a.status = 'pending'
     and (
       (a.order_source = 'order' and exists (
          select 1 from public.orders o
           where o.id = a.order_id
             and (o.status::text in ('cancelled','refunded') or o.payment_status::text = 'refunded')))
       or
       (a.order_source = 'lp_guest' and exists (
          select 1 from public.lp_guest_orders l
           where l.id = a.order_id
             and (l.status::text in ('cancelled','refunded') or coalesce(l.payment_status::text, '') = 'refunded')))
     );

  -- B) Jadualkan / hidupkan semula bila order kini delivered + settled (settled = paid, atau cod).
  update public.affiliate_attributions a
     set status = 'pending',
         credit_after = now() + make_interval(days => v_hold),
         reversed_at = null, reversed_reason = null
   where a.credited_at is null
     and (
       (a.status = 'pending' and a.credit_after is null)
       or (a.status = 'reversed' and a.reversed_reason in ('order_cancelled', 'cancelled'))
     )
     and (
       (a.order_source = 'order' and exists (
          select 1 from public.orders o
           where o.id = a.order_id
             and o.status::text = 'delivered'
             and coalesce(o.payment_status::text, '') <> 'refunded'
             and (o.payment_status::text = 'paid' or o.payment_method::text = 'cod')))
       or
       (a.order_source = 'lp_guest' and exists (
          select 1 from public.lp_guest_orders l
           where l.id = a.order_id
             and l.status::text = 'delivered'
             and coalesce(l.payment_status::text, '') <> 'refunded'
             and (l.payment_status::text = 'paid' or l.payment_method::text = 'cod')
             and coalesce(l.source, '') not in ('reseller', 'partner')))
     );

  -- C) Tarik balik komisen dikredit bila order refunded / cancelled — dalam tetingkap clawback (189).
  with clawed as (
    update public.affiliate_attributions a
       set status = 'reversed', reversed_at = now(), reversed_reason = 'order_refunded'
     where a.status = 'credited'
       and (v_cb is null
            or coalesce(a.credit_after - make_interval(days => v_hold), a.credited_at, a.created_at)
               >= now() - make_interval(days => v_cb))
       and (
         (a.order_source = 'order' and exists (
            select 1 from public.orders o
             where o.id = a.order_id
               and (o.status::text in ('cancelled','refunded') or o.payment_status::text = 'refunded')))
         or
         (a.order_source = 'lp_guest' and exists (
            select 1 from public.lp_guest_orders l
             where l.id = a.order_id
               and (l.status::text in ('cancelled','refunded') or coalesce(l.payment_status::text, '') = 'refunded')))
       )
     returning a.affiliate_id as aff, a.amount
  ), sums as (
    select c.aff, sum(c.amount) as tot from clawed c group by c.aff
  )
  update public.profiles p
     set affiliate_balance = p.affiliate_balance - s.tot
    from sums s
   where p.id = s.aff;

  -- D) Kredit yang cukup tempoh tahan. Affiliate tidak aktif → baris TIDAK dipilih (ditangguh, bukan void).
  return query
  with due as (
    select a.id, a.affiliate_id as aff, a.amount, a.order_source, a.order_id
      from public.affiliate_attributions a
     where a.status = 'pending' and a.credit_after is not null and a.credit_after <= now()
       and exists (select 1 from public.profiles p where p.id = a.affiliate_id and p.is_affiliate)
     order by a.credit_after
     limit greatest(1, coalesce(p_limit, 300))
     for update skip locked
  ), judged as (
    select d.id, d.aff, d.amount,
      case when d.order_source = 'order'
           then exists (select 1 from public.orders o
                         where o.id = d.order_id and o.status::text = 'delivered'
                           and coalesce(o.payment_status::text, '') <> 'refunded'
                           and (o.payment_status::text = 'paid' or o.payment_method::text = 'cod'))
           else exists (select 1 from public.lp_guest_orders l
                         where l.id = d.order_id and l.status::text = 'delivered'
                           and coalesce(l.payment_status::text, '') <> 'refunded'
                           and (l.payment_status::text = 'paid' or l.payment_method::text = 'cod'))
      end as order_ok
      from due d
  ), voided as (
    update public.affiliate_attributions a
       set status = 'reversed', reversed_at = now(), reversed_reason = 'order_not_delivered'
      from judged j
     where a.id = j.id and not j.order_ok
     returning a.id
  ), credited as (
    update public.affiliate_attributions a
       set status = 'credited', credited_at = now()
      from judged j
     where a.id = j.id and j.order_ok
     returning a.affiliate_id as aff, a.amount
  ), sums as (
    select c.aff, sum(c.amount) as tot, count(*)::integer as cnt from credited c group by c.aff
  ), bumped as (
    update public.profiles p
       set affiliate_balance = p.affiliate_balance + s.tot
      from sums s
     where p.id = s.aff
     returning p.id as aff, s.tot, s.cnt
  )
  select b.aff, b.tot, b.cnt from bumped b;
end;
$$;
comment on function public.affiliate_credit_due(integer) is
  'Cron affiliate-credit: sapu batal/refund, jadual delivered+settled (paid atau cod), clawback dalam tetingkap, kredit cukup tempoh; affiliate tidak aktif ditangguh (migration 165/166/187/189/190).';

-- ── Kebenaran kekal service_role sahaja ───────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'public.affiliate_withdrawal_set_status(uuid, text, text, uuid)',
    'public.affiliate_credit_due(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
