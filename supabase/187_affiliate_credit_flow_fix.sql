-- ============================================================
-- 187_affiliate_credit_flow_fix.sql — Affiliate: tiga lubang aliran kredit (17 Dis 2026)
-- Sambungan migration 139 / 165 / 166. Daripada audit sistem affiliate 17 Dis 2026.
--
-- Lubang yang ditutup:
--  1) Order ditanda delivered SEMASA belum bayar (webhook CHIP terlepas), kemudian
--     payment_status → 'paid'. Hook delivered (order-delivered.ts) tak jalan semula,
--     jadi baris komisen kekal 'pending' tanpa credit_after selama-lamanya.
--     → affiliate_credit_due kini JADUALKAN sendiri baris pending tanpa credit_after
--       yang ordernya kini delivered + settled (jaring keselamatan untuk mana-mana
--       laluan yang terlepas; app juga panggil hook pada laluan "Mark Sebagai Paid").
--  2) Sapuan reverse terlalu awal: order CHIP dibatalkan automatik (expired / luput
--     7 hari) → pending direverse 'order_cancelled'. Pelanggan bayar lewat → cron
--     reconcile hidupkan semula order → baris kekal reversed, affiliate rugi komisen.
--     → affiliate_schedule_credit DAN sapuan di bawah HIDUPKAN SEMULA baris reversed
--       yang TIDAK PERNAH dikredit (credited_at null, sebab order_cancelled/cancelled —
--       tiada wang pernah bergerak) bila order kini delivered + settled.
--  3) payment_status = 'refunded' sahaja (status order tak diubah) tak tarik balik
--     komisen yang sudah 'credited'.
--     → sapuan credited → reversed + tolak baki affiliate bila order refunded / cancelled,
--       sebab 'order_refunded'. Baki boleh jadi negatif kalau sudah dikeluarkan —
--       sama seperti clawback sedia ada (affiliate_reverse_order).
--
-- Takrif "settled" (sama dengan isOrderSettled dalam order-delivered.ts):
--   payment_status = 'paid' ATAU payment_method dalam ('cod','bank_transfer'); dan
--   payment_status <> 'refunded'. Order LP sumber 'reseller'/'partner' dikecualikan
--   (sama seperti handleLpGuestDelivered).
--
-- Perbandingan status melalui ::text — orders.status / payment_status / payment_method
-- ialah ENUM, lp_guest_orders text (pengajaran migration 166).
--
-- Additive. Idempotent — selamat dijalankan semula. Tandatangan RPC tidak berubah.
-- Kebenaran kekal service_role sahaja. Tiada data dipadam. Pada data prod 17 Dis 2026
-- (1 baris attribution: reversed, credited_at terisi, order refunded) — tiada kesan.
-- ============================================================

-- ── Tempoh tahan dari tetapan (lalai 7 hari, had 0..60) — dikongsi dua RPC ──
create or replace function public.affiliate_hold_days()
returns integer
language sql stable
set search_path = public
as $$
  select coalesce(
    (select case when value ~ '^\s*\d{1,3}\s*$' then greatest(0, least(60, trim(value)::integer)) else 7 end
       from public.app_settings where key = 'affiliate_hold_days' limit 1),
    7);
$$;
revoke all on function public.affiliate_hold_days() from public, anon, authenticated;
grant execute on function public.affiliate_hold_days() to service_role;

-- ── 1) Jadualkan kredit — kini juga HIDUPKAN SEMULA baris reversed yang tak pernah dikredit ──
-- Dipanggil bila order delivered + settled (order-delivered.ts → creditAffiliateAttributions),
-- termasuk laluan baharu "bayaran disahkan selepas delivered".
--   pending  tanpa credit_after                         → credit_after = now + tahan
--   reversed (order_cancelled / cancelled, credited_at null) → pending + credit_after = now + tahan
-- Baris pending yang SUDAH dijadualkan tidak disentuh (idempotent — ulangan hook tak tolak tarikh).
-- Baris reversed sebab lain (refunded, order_not_delivered, affiliate_inactive) atau yang pernah
-- dikredit (wang sudah ditolak balik) TIDAK dihidupkan — elak gelung reverse↔hidup setiap jam.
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

-- ── 2) Kredit yang cukup tempoh tahan + sapuan (A → B → C → D) ──
-- A) pending → reversed bila order dibatalkan / refund           (sedia ada, 165/166)
-- B) [BARU] pending tanpa jadual / reversed-tak-pernah-kredit → dijadualkan bila order delivered+settled
-- C) [BARU] credited → reversed + tolak baki bila order refunded / cancelled
-- D) kredit yang cukup tempoh; semak semula order delivered + settled & affiliate aktif
create or replace function public.affiliate_credit_due(p_limit integer default 300)
returns table (affiliate_id uuid, total numeric, n integer)
language plpgsql security definer
set search_path = public
as $$
#variable_conflict use_column
declare v_hold integer;
begin
  v_hold := public.affiliate_hold_days();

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

  -- B) Jadualkan / hidupkan semula bila order kini delivered + settled (lubang 1 & 2).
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

  -- C) Tarik balik komisen yang sudah dikredit bila order refunded / cancelled (lubang 3).
  --    Tolak baki affiliate dalam penyata yang sama (atomik). Boleh negatif jika sudah dikeluarkan.
  with clawed as (
    update public.affiliate_attributions a
       set status = 'reversed', reversed_at = now(), reversed_reason = 'order_refunded'
     where a.status = 'credited'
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

-- Kebenaran kekal seperti 165/166: service_role sahaja.
do $$
declare f text;
begin
  foreach f in array array[
    'public.affiliate_schedule_credit(text, uuid, integer)',
    'public.affiliate_credit_due(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

comment on function public.affiliate_schedule_credit(text, uuid, integer) is
  'Jadual kredit komisen (credit_after = now + tahan) untuk baris pending; hidupkan semula baris reversed yang tak pernah dikredit (migration 165/187).';
comment on function public.affiliate_credit_due(integer) is
  'Cron affiliate-credit: sapu batal/refund, jadual delivered+settled yang terlepas, clawback credited→reversed, kredit cukup tempoh (migration 165/166/187).';
