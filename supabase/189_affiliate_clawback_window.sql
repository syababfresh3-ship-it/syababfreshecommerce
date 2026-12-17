-- 189: Tetingkap clawback komisen affiliate — refund lewat ditanggung syarikat.
--
-- Keputusan pemilik 17 Dis 2026: komisen yang SUDAH dikredit hanya ditarik balik jika
-- refund/batal berlaku dalam N hari selepas order delivered+settled (lalai 30). Lebih
-- daripada itu syarikat tanggung — baris kekal 'credited', baki affiliate tidak disentuh.
-- Komisen 'pending' (belum dikredit) sentiasa dibatalkan tanpa mengira tempoh.
--
-- Tetapan: app_settings.affiliate_clawback_days — kosong/tiada = 30; '0' = tiada had
-- (sentiasa tarik balik, kelakuan 165/187); 1..365.
--
-- Cap masa "delivered+settled" tidak disimpan pada attribution (orders tiada delivered_at);
-- anggaran = credit_after − tempoh tahan semasa (credit_after ditetapkan now()+tahan pada
-- saat delivered+settled), jatuh balik ke credited_at / created_at.
--
-- Dua laluan clawback dikemas kini dengan syarat yang sama:
--   • affiliate_reverse_order (hook app bila admin refund/batal)
--   • affiliate_credit_due langkah C (sapuan cron setiap jam)
-- Tandatangan RPC tidak berubah. Additive, idempotent, service_role sahaja.

-- ── 0) Tetapan ─────────────────────────────────────────────────────────────────
create or replace function public.affiliate_clawback_days()
returns integer
language sql stable
set search_path = public
as $$
  select case
    when v is null then 30                                   -- tiada tetapan → lalai 30
    when v = 0 then null                                     -- 0 → tiada had
    else greatest(1, least(365, v))
  end
  from (
    select (select case when value ~ '^\s*\d{1,3}\s*$' then trim(value)::integer else 30 end
              from public.app_settings where key = 'affiliate_clawback_days' limit 1) as v
  ) s;
$$;
revoke all on function public.affiliate_clawback_days() from public, anon, authenticated;
grant execute on function public.affiliate_clawback_days() to service_role;
comment on function public.affiliate_clawback_days() is
  'Hari selepas delivered+settled yang refund masih tarik balik komisen dikredit; null = tiada had (migration 189).';

-- ── 1) Hook app: refund / batal ─────────────────────────────────────────────────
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
            or coalesce(a.credit_after - make_interval(days => v_hold), a.credited_at, a.created_at)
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

-- ── 2) Sapuan cron — badan sama seperti 187, hanya langkah C ditambah syarat tetingkap ──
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

  -- B) Jadualkan / hidupkan semula bila order kini delivered + settled.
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
             and (o.payment_status::text = 'paid' or o.payment_method::text in ('cod','bank_transfer'))))
       or
       (a.order_source = 'lp_guest' and exists (
          select 1 from public.lp_guest_orders l
           where l.id = a.order_id
             and l.status::text = 'delivered'
             and coalesce(l.payment_status::text, '') <> 'refunded'
             and (l.payment_status::text = 'paid' or l.payment_method::text in ('cod','bank_transfer'))
             and coalesce(l.source, '') not in ('reseller', 'partner')))
     );

  -- C) Tarik balik komisen dikredit bila order refunded / cancelled — HANYA dalam tetingkap
  --    clawback (189). Lewat → syarikat tanggung: baris kekal credited, baki tidak disentuh.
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

  -- D) Kredit yang cukup tempoh tahan.
  return query
  with due as (
    select a.id, a.affiliate_id as aff, a.amount, a.order_source, a.order_id
      from public.affiliate_attributions a
     where a.status = 'pending' and a.credit_after is not null and a.credit_after <= now()
     order by a.credit_after
     limit greatest(1, coalesce(p_limit, 300))
     for update skip locked
  ), judged as (
    select d.id, d.aff, d.amount,
      case when d.order_source = 'order'
           then exists (select 1 from public.orders o
                         where o.id = d.order_id and o.status::text = 'delivered'
                           and coalesce(o.payment_status::text, '') <> 'refunded'
                           and (o.payment_status::text = 'paid' or o.payment_method::text in ('cod','bank_transfer')))
           else exists (select 1 from public.lp_guest_orders l
                         where l.id = d.order_id and l.status::text = 'delivered'
                           and coalesce(l.payment_status::text, '') <> 'refunded'
                           and (l.payment_status::text = 'paid' or l.payment_method::text in ('cod','bank_transfer')))
      end as order_ok,
      exists (select 1 from public.profiles p where p.id = d.aff and p.is_affiliate) as aff_ok
      from due d
  ), voided as (
    update public.affiliate_attributions a
       set status = 'reversed', reversed_at = now(),
           reversed_reason = case when not j.order_ok then 'order_not_delivered' else 'affiliate_inactive' end
      from judged j
     where a.id = j.id and (not j.order_ok or not j.aff_ok)
     returning a.id
  ), credited as (
    update public.affiliate_attributions a
       set status = 'credited', credited_at = now()
      from judged j
     where a.id = j.id and j.order_ok and j.aff_ok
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
  'Cron affiliate-credit: sapu batal/refund, jadual delivered+settled yang terlepas, clawback credited→reversed dalam tetingkap affiliate_clawback_days, kredit cukup tempoh (migration 165/166/187/189).';
comment on function public.affiliate_reverse_order(text, uuid, text) is
  'Hook refund/batal: pending sentiasa dibatalkan; credited ditarik balik hanya dalam tetingkap affiliate_clawback_days (migration 165/189).';

-- Kebenaran kekal service_role sahaja.
do $$
declare f text;
begin
  foreach f in array array[
    'public.affiliate_reverse_order(text, uuid, text)',
    'public.affiliate_credit_due(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
