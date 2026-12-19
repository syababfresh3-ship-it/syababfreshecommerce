-- 191: Affiliate — baki item audit akhir 17 Dis 2026 (selepas pakej stabil 190).
--
-- 1) settled_at pada affiliate_attributions: cap masa sebenar delivered+settled (dulu dianggar credit_after −
--    tempoh tahan SEMASA; tukar tetapan hold mengalihkan tetingkap clawback). Diset oleh affiliate_schedule_credit
--    & sapuan B; anchor clawback (reverse_order & langkah C) kini coalesce(settled_at, anggaran lama).
--    Backfill: credit_after − hold semasa.
-- 2) Kod rujukan tanpa pertembungan: trigger 027 (6 hex pertama uuid, UNIQUE) gagalkan pendaftaran bila berlanggar;
--    kini cuba derivasi uuid dahulu, kemudian rawak 6 hex sehingga unik (maks 20 cubaan, lajur varchar(8)).
-- 3) Refund separa: RPC affiliate_reverse_lines(source, order_id, lines jsonb [{product_id, fraction}], reason):
--    fraction ≥ 1 → baris produk itu dibatalkan (pending) / ditarik balik (credited, dalam tetingkap clawback);
--    < 1 → amaun dikurangkan secara berkadar (refund_adjust terkumpul), baki ditolak jika credited.
-- 4) Agregat SQL untuk admin & dashboard (had 1000/300/5000 baris JS dibuang): affiliate_admin_summary(),
--    affiliate_my_summary(p), affiliate_my_products(p), affiliate_my_sources(p, days). Bulan ikut Asia/Kuala_Lumpur.
-- 5) Retention klik: affiliate_clicks_prune(days=180) dipanggil cron affiliate-credit; indeks created_at.
--
-- Additive, idempotent, service_role sahaja (seperti 165/187/189/190).

-- ── 1) settled_at ───────────────────────────────────────────────────────────────
alter table public.affiliate_attributions add column if not exists settled_at timestamptz;
alter table public.affiliate_attributions add column if not exists refund_adjust numeric(10,2) not null default 0;
comment on column public.affiliate_attributions.settled_at is 'Masa order delivered+settled (jadual kredit) — anchor tetingkap clawback (migration 191).';
comment on column public.affiliate_attributions.refund_adjust is 'Jumlah komisen yang dikurangkan oleh refund separa (migration 191).';
update public.affiliate_attributions
   set settled_at = credit_after - make_interval(days => public.affiliate_hold_days())
 where settled_at is null and credit_after is not null;

-- (Fungsi jadual/sapuan/tarik balik disalin dari 187/189/190 dengan settled_at ditambah.)
create or replace function public.affiliate_schedule_credit(p_source text, p_order_id uuid, p_hold_days integer default 7)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare n integer; v_hold integer;
begin
  v_hold := greatest(0, least(60, coalesce(p_hold_days, public.affiliate_hold_days(), 7)));
  update public.affiliate_attributions
     set status = 'pending',
         credit_after = now() + make_interval(days => v_hold),
         settled_at = coalesce(settled_at, now()),
         reversed_at = null, reversed_reason = null
   where order_source = p_source and order_id = p_order_id
     and credited_at is null
     and (
       (status = 'pending' and credit_after is null)
       or (status = 'reversed' and reversed_reason in ('order_cancelled', 'cancelled'))
     );
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.affiliate_reverse_order(p_source text, p_order_id uuid, p_reason text default 'refunded')
returns integer
language plpgsql security definer
set search_path = public
as $$
declare r record; n integer := 0; v_hold integer; v_cb integer;
begin
  v_hold := public.affiliate_hold_days();
  v_cb   := public.affiliate_clawback_days();

  -- Dikredit: tarik balik hanya dalam tetingkap clawback (lewat → syarikat tanggung, baris kekal credited).
  for r in
    update public.affiliate_attributions a
       set status = 'reversed', reversed_at = now(), reversed_reason = coalesce(p_reason, 'refunded')
     where a.order_source = p_source and a.order_id = p_order_id and a.status = 'credited'
       and (v_cb is null
            or coalesce(a.settled_at, a.credit_after - make_interval(days => v_hold), a.credited_at, a.created_at)
               >= now() - make_interval(days => v_cb))
     returning a.affiliate_id, a.amount
  loop
    update public.profiles set affiliate_balance = affiliate_balance - r.amount where id = r.affiliate_id;
    n := n + 1;
  end loop;

  -- Pending: sentiasa dibatalkan (wang belum masuk baki).
  update public.affiliate_attributions
     set status = 'reversed', reversed_at = now(), reversed_reason = coalesce(p_reason, 'cancelled')
   where order_source = p_source and order_id = p_order_id and status = 'pending';
  return n;
end;
$$;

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
         settled_at = coalesce(a.settled_at, now()),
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
            or coalesce(a.settled_at, a.credit_after - make_interval(days => v_hold), a.credited_at, a.created_at)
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


-- Penanda: refund yang sudah menyentuh komisen affiliate (hook modul Refunds bila 'selesai') — elak tolak dua kali.
alter table public.refunds add column if not exists affiliate_reversed_at timestamptz;

-- ── 2) Kod rujukan tanpa pertembungan (ganti trigger 027) ──────────────────────
create or replace function public.trg_fn_set_referral_code()
returns trigger
language plpgsql
set search_path = public
as $$
declare v text; i integer := 0;
begin
  if new.referral_code is not null then return new; end if;
  v := public.generate_referral_code(new.id);
  while exists (select 1 from public.profiles p where p.referral_code = v) loop
    i := i + 1;
    if i > 20 then raise exception 'referral_code_exhausted'; end if;
    v := upper(substring(md5(random()::text || clock_timestamp()::text), 1, 6));
  end loop;
  new.referral_code := v;
  return new;
end;
$$;
-- Trigger kekal (027): before insert on profiles → trg_fn_set_referral_code().

-- ── 3) Refund separa ────────────────────────────────────────────────────────────
create or replace function public.affiliate_reverse_lines(p_source text, p_order_id uuid, p_lines jsonb, p_reason text default 'refunded')
returns integer
language plpgsql security definer
set search_path = public
as $$
declare l record; a record; n integer := 0; v_hold integer; v_cb integer; v_frac numeric; v_delta numeric; v_in_window boolean;
begin
  v_hold := public.affiliate_hold_days();
  v_cb   := public.affiliate_clawback_days();
  for l in select (e->>'product_id')::uuid as product_id, least(1, greatest(0, coalesce((e->>'fraction')::numeric, 1))) as fraction
             from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
            where (e->>'product_id') is not null
  loop
    v_frac := l.fraction;
    if v_frac <= 0 then continue; end if;
    for a in select * from public.affiliate_attributions x
              where x.order_source = p_source and x.order_id = p_order_id and x.product_id = l.product_id
                and x.status in ('pending','credited') for update
    loop
      v_in_window := (v_cb is null
                      or coalesce(a.settled_at, a.credit_after - make_interval(days => v_hold), a.credited_at, a.created_at)
                         >= now() - make_interval(days => v_cb));
      if v_frac >= 0.999 then
        if a.status = 'pending' then
          update public.affiliate_attributions set status = 'reversed', reversed_at = now(), reversed_reason = coalesce(p_reason, 'refunded') where id = a.id;
          n := n + 1;
        elsif v_in_window then
          update public.affiliate_attributions set status = 'reversed', reversed_at = now(), reversed_reason = coalesce(p_reason, 'refunded') where id = a.id;
          update public.profiles set affiliate_balance = affiliate_balance - a.amount where id = a.affiliate_id;
          n := n + 1;
        end if;
      else
        v_delta := round(a.amount * v_frac, 2);
        if v_delta <= 0 then continue; end if;
        if a.status = 'pending' or v_in_window then
          update public.affiliate_attributions set amount = amount - v_delta, refund_adjust = refund_adjust + v_delta where id = a.id;
          if a.status = 'credited' then
            update public.profiles set affiliate_balance = affiliate_balance - v_delta where id = a.affiliate_id;
          end if;
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return n;
end;
$$;
comment on function public.affiliate_reverse_lines(text, uuid, jsonb, text) is
  'Refund separa: batal/tarik balik komisen ikut produk (fraction ≥1 penuh, <1 berkadar); credited hanya dalam tetingkap clawback (migration 191).';

-- ── 4) Agregat SQL ──────────────────────────────────────────────────────────────
create or replace function public.affiliate_admin_summary()
returns table (affiliate_id uuid, orders_count integer, pending numeric, credited numeric, reversed numeric,
               clicks_30 integer, wd_paid numeric, wd_open integer, last_order_at timestamptz)
language sql stable security definer
set search_path = public
as $$
  select p.id,
         coalesce(s.orders_count, 0), coalesce(s.pending, 0), coalesce(s.credited, 0), coalesce(s.reversed, 0),
         coalesce(c.n, 0), coalesce(w.paid, 0), coalesce(w.open_n, 0), s.last_order_at
    from public.profiles p
    left join lateral (
      select count(distinct (a.order_source, a.order_id)) filter (where a.status <> 'reversed')::integer as orders_count,
             coalesce(sum(a.amount) filter (where a.status = 'pending'), 0) as pending,
             coalesce(sum(a.amount) filter (where a.status = 'credited'), 0) as credited,
             coalesce(sum(a.amount) filter (where a.status = 'reversed'), 0) as reversed,
             max(a.created_at) as last_order_at
        from public.affiliate_attributions a where a.affiliate_id = p.id) s on true
    left join lateral (
      select count(*)::integer as n from public.affiliate_clicks k
       where k.affiliate_id = p.id and k.created_at >= now() - interval '30 days') c on true
    left join lateral (
      select coalesce(sum(w.amount) filter (where w.status = 'paid'), 0) as paid,
             count(*) filter (where w.status in ('pending','approved'))::integer as open_n
        from public.affiliate_withdrawals w where w.affiliate_id = p.id) w on true
   where p.is_affiliate or p.affiliate_blocked_at is not null;
$$;

create or replace function public.affiliate_my_summary(p_affiliate uuid)
returns table (pending numeric, credited numeric, this_month numeric, last_month numeric,
               orders_30 integer, clicks_30 integer, clicks_90 integer, wd_paid numeric)
language sql stable security definer
set search_path = public
as $$
  with m as (
    select (date_trunc('month', now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur') as this_start,
           ((date_trunc('month', now() at time zone 'Asia/Kuala_Lumpur') - interval '1 month') at time zone 'Asia/Kuala_Lumpur') as last_start
  )
  select coalesce(sum(a.amount) filter (where a.status = 'pending'), 0),
         coalesce(sum(a.amount) filter (where a.status = 'credited'), 0),
         coalesce(sum(a.amount) filter (where a.status = 'credited' and a.credited_at >= m.this_start), 0),
         coalesce(sum(a.amount) filter (where a.status = 'credited' and a.credited_at >= m.last_start and a.credited_at < m.this_start), 0),
         (select count(distinct (b.order_source, b.order_id))::integer from public.affiliate_attributions b
           where b.affiliate_id = p_affiliate and b.status <> 'reversed' and b.created_at >= now() - interval '30 days'),
         (select count(*)::integer from public.affiliate_clicks k where k.affiliate_id = p_affiliate and k.created_at >= now() - interval '30 days'),
         (select count(*)::integer from public.affiliate_clicks k where k.affiliate_id = p_affiliate and k.created_at >= now() - interval '90 days'),
         (select coalesce(sum(w.amount), 0) from public.affiliate_withdrawals w where w.affiliate_id = p_affiliate and w.status = 'paid')
    from m left join public.affiliate_attributions a on a.affiliate_id = p_affiliate
   group by m.this_start, m.last_start;
$$;

create or replace function public.affiliate_my_products(p_affiliate uuid)
returns table (product_id uuid, clicks integer, orders integer, credited numeric, pending numeric)
language sql stable security definer
set search_path = public
as $$
  with ids as (
    select a.product_id from public.affiliate_attributions a where a.affiliate_id = p_affiliate and a.product_id is not null
    union
    select k.product_id from public.affiliate_clicks k where k.affiliate_id = p_affiliate and k.product_id is not null
  )
  select i.product_id,
         (select count(*)::integer from public.affiliate_clicks k where k.affiliate_id = p_affiliate and k.product_id = i.product_id),
         (select count(distinct (a.order_source, a.order_id))::integer from public.affiliate_attributions a
           where a.affiliate_id = p_affiliate and a.product_id = i.product_id and a.status <> 'reversed'),
         (select coalesce(sum(a.amount), 0) from public.affiliate_attributions a
           where a.affiliate_id = p_affiliate and a.product_id = i.product_id and a.status = 'credited'),
         (select coalesce(sum(a.amount), 0) from public.affiliate_attributions a
           where a.affiliate_id = p_affiliate and a.product_id = i.product_id and a.status = 'pending')
    from ids i;
$$;

create or replace function public.affiliate_my_sources(p_affiliate uuid, p_days integer default 30)
returns table (source text, n integer)
language sql stable security definer
set search_path = public
as $$
  select coalesce(nullif(k.source, ''), 'direct') as source, count(*)::integer as n
    from public.affiliate_clicks k
   where k.affiliate_id = p_affiliate and k.created_at >= now() - make_interval(days => greatest(1, coalesce(p_days, 30)))
   group by 1 order by 2 desc;
$$;

-- ── 5) Retention klik ───────────────────────────────────────────────────────────
create index if not exists idx_aff_clicks_created on public.affiliate_clicks(created_at);
create or replace function public.affiliate_clicks_prune(p_days integer default 180)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  delete from public.affiliate_clicks where created_at < now() - make_interval(days => greatest(30, coalesce(p_days, 180)));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ── Kebenaran kekal service_role sahaja ───────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'public.affiliate_schedule_credit(text, uuid, integer)',
    'public.affiliate_reverse_order(text, uuid, text)',
    'public.affiliate_credit_due(integer)',
    'public.affiliate_reverse_lines(text, uuid, jsonb, text)',
    'public.affiliate_admin_summary()',
    'public.affiliate_my_summary(uuid)',
    'public.affiliate_my_products(uuid)',
    'public.affiliate_my_sources(uuid, integer)',
    'public.affiliate_clicks_prune(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
