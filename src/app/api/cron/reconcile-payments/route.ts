export const dynamic = 'force-dynamic'

import { createAdminClient } from '@/lib/supabase/admin'
import { CHIP_METHODS } from '@/lib/chip-methods'
import { confirmLpGuestOrder, confirmStorefrontOrder, chipPaymentMatchesOrder, type ChipPurchaseLike } from '@/lib/order-confirm'
import { releaseOrderHolds } from '@/lib/order-holds'
import { stampHeartbeat } from '@/lib/cron-heartbeat'
import { expireUnpaidOnlineOrders, type ExpireSummary } from '@/lib/expire-unpaid-orders'

// Audit §0.6: dulu hanya ['fpx','ewallet'] — kad/DuitNow/FPX B2B (migration 116/117) terlepas
const CHIP_METHOD_LIST = Array.from(CHIP_METHODS)

export const runtime = 'nodejs'

const CHIP_API_URL = 'https://gate.chip-in.asia/api/v1'
// 'error' adalah per-cubaan & transient (customer boleh cuba lagi) → JANGAN cancel.
const FAILED_STATUSES = ['cancelled', 'expired']

// Safety net for CHIP payments the webhook + browser fallback both missed.
// Two passes:
//   1) Poll CHIP for every still-pending online order that has a stored
//      purchase id (payment_ref) → paid: confirm, failed/expired: cancel.
//   2) Replay logged purchase.paid webhooks — covers orders whose payment_ref
//      was never stored, and historical webhooks dropped before this fix. The
//      reference + chip purchase id are read straight from the raw payload and
//      re-verified against CHIP before confirming (so it's safe even though the
//      original webhook failed signature verification).
//   3) Auto-batal order online yang masih tak dibayar selepas 7 hari (lib/expire-unpaid-orders) —
//      dijalankan SELEPAS pass 1–2 supaya apa-apa yang sebenarnya dah bayar disahkan dahulu.
//      `?only=expire` = Pass 3 sahaja · `?dry=1` = Pass 3 lapor tanpa menulis (semakan manual).
// Fasa 2 keselamatan (20 Dis 2026): purchase 'paid' disahkan HANYA jika rujukannya = id pesanan dan amaun ≥ total
// pesanan (chipPaymentMatchesOrder) — tidak sepadan → dilangkau & console.error. Pesanan yang dibatalkan di sini
// melepaskan mata/promo yang ditempah masa order dibuat (releaseOrderHolds, migration 194).
// Authorize via `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron sends this).
export async function GET(req: Request) {
  const auth = req.headers.get('authorization')
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  const secret = process.env.CHIP_SECRET_KEY
  if (!secret) return Response.json({ ok: false, error: 'CHIP_SECRET_KEY missing' }, { status: 503 })

  const supabase = createAdminClient()
  const qs = new URL(req.url).searchParams
  const dryExpire = qs.get('dry') === '1'
  if (qs.get('only') === 'expire') {
    return Response.json({ ok: true, expired: await expireUnpaidOnlineOrders(supabase, secret, { dryRun: dryExpire }) })
  }
  // Reconcile orders created in the last 14 days, but skip the most recent 2 min
  // so we don't race a payment that is still mid-flight at the gateway.
  const windowStart = new Date(Date.now() - 14 * 864e5).toISOString()
  const minAge = new Date(Date.now() - 2 * 60 * 1000).toISOString()

  // Purchase penuh (bukan status sahaja) — rujukan & amaun diperlukan untuk semakan sebelum sahkan.
  async function chipPurchase(purchaseId: string): Promise<ChipPurchaseLike | null> {
    try {
      const r = await fetch(`${CHIP_API_URL}/purchases/${purchaseId}/`, {
        headers: { Authorization: `Bearer ${secret}` },
      })
      if (!r.ok) return null
      return (await r.json()) as ChipPurchaseLike | null
    } catch {
      return null
    }
  }
  const statusOf = (p: ChipPurchaseLike | null): string | null => (typeof p?.status === 'string' ? p.status : null)

  const summary = {
    lp: { checked: 0, confirmed: 0, cancelled: 0, recovered: 0 },
    storefront: { checked: 0, confirmed: 0, cancelled: 0, recovered: 0 },
    replay: { scanned: 0, confirmed: 0 },
  }

  // ── Pass 1a: LP guest orders with a stored purchase id ──────────────
  const { data: lpRows } = await supabase
    .from('lp_guest_orders')
    .select('id, payment_ref, order_number, total')
    .eq('status', 'pending')
    .in('payment_method', CHIP_METHOD_LIST)
    .not('payment_ref', 'is', null)
    .gte('created_at', windowStart)
    .lte('created_at', minAge)
    .limit(200)

  for (const row of lpRows ?? []) {
    summary.lp.checked++
    const p = await chipPurchase(row.payment_ref as string)
    const status = statusOf(p)
    if (status === 'paid') {
      if (!chipPaymentMatchesOrder(p, row, 'reconcile')) continue
      const r = await confirmLpGuestOrder(supabase, row.id)
      if (r === 'confirmed') summary.lp.confirmed++
    } else if (status && FAILED_STATUSES.includes(status)) {
      const { data: done } = await supabase.from('lp_guest_orders').update({ status: 'cancelled' }).eq('id', row.id).eq('status', 'pending').select('id')
      if (done?.[0]) await releaseOrderHolds(supabase, 'lp_guest', row.id)
      summary.lp.cancelled++
    }
  }

  // ── Pass 1b: storefront orders with a stored purchase id ────────────
  const { data: ordRows } = await supabase
    .from('orders')
    .select('id, payment_ref, order_number, total')
    .eq('payment_status', 'unpaid')
    .in('payment_method', CHIP_METHOD_LIST)
    .not('payment_ref', 'is', null)
    .gte('created_at', windowStart)
    .lte('created_at', minAge)
    .limit(200)

  for (const row of ordRows ?? []) {
    summary.storefront.checked++
    const p = await chipPurchase(row.payment_ref as string)
    const status = statusOf(p)
    if (status === 'paid') {
      if (!chipPaymentMatchesOrder(p, row, 'reconcile')) continue
      const r = await confirmStorefrontOrder(supabase, row.id)
      if (r === 'confirmed') summary.storefront.confirmed++
    } else if (status && FAILED_STATUSES.includes(status)) {
      const { data: done } = await supabase.from('orders')
        .update({ status: 'cancelled', payment_status: 'failed' })
        .eq('id', row.id).eq('payment_status', 'unpaid')
        .select('id')
      if (done?.[0]) await releaseOrderHolds(supabase, 'order', row.id)
      summary.storefront.cancelled++
    }
  }

  // ── Pass 1c: pulihkan order CANCELLED-tapi-PAID ─────────────────────
  // Pass 1a/1b cuma semak order belum-selesai. Order yang ter-cancelled (cth
  // webhook 'expired' silap, atau cancel sebelum customer bayar) tak pernah
  // dicheck balik — walaupun CHIP kemudian tunjuk paid → sale hilang. Di sini
  // re-semak order cancelled (ada pay link, 14 hari) vs CHIP; kalau paid →
  // re-open + confirm penuh (loyalty/email via confirm*Order).
  const { data: lpCancelled } = await supabase
    .from('lp_guest_orders')
    .select('id, payment_ref, order_number, total')
    .eq('status', 'cancelled')
    .neq('payment_status', 'paid')
    .in('payment_method', CHIP_METHOD_LIST)
    .not('payment_ref', 'is', null)
    .gte('created_at', windowStart)
    .lte('created_at', minAge)
    .limit(200)

  for (const row of lpCancelled ?? []) {
    const p = await chipPurchase(row.payment_ref as string)
    if (statusOf(p) === 'paid') {
      if (!chipPaymentMatchesOrder(p, row, 'reconcile')) continue
      // Re-open pending supaya confirmLpGuestOrder (guard status='pending') boleh confirm penuh.
      await supabase.from('lp_guest_orders').update({ status: 'pending' }).eq('id', row.id).eq('status', 'cancelled')
      const r = await confirmLpGuestOrder(supabase, row.id)
      if (r === 'confirmed') summary.lp.recovered++
    }
  }

  const { data: ordCancelled } = await supabase
    .from('orders')
    .select('id, payment_ref, order_number, total')
    .eq('status', 'cancelled')
    .neq('payment_status', 'paid')
    .in('payment_method', CHIP_METHOD_LIST)
    .not('payment_ref', 'is', null)
    .gte('created_at', windowStart)
    .lte('created_at', minAge)
    .limit(200)

  for (const row of ordCancelled ?? []) {
    const p = await chipPurchase(row.payment_ref as string)
    if (statusOf(p) === 'paid') {
      if (!chipPaymentMatchesOrder(p, row, 'reconcile')) continue
      // Set semula unpaid supaya confirmStorefrontOrder (guard payment_status='unpaid') boleh confirm.
      await supabase.from('orders').update({ payment_status: 'unpaid' }).eq('id', row.id).eq('status', 'cancelled')
      const r = await confirmStorefrontOrder(supabase, row.id)
      if (r === 'confirmed') summary.storefront.recovered++
    }
  }

  // ── Pass 2: replay logged purchase.paid webhooks ────────────────────
  // Catches orders Pass 1 can't (payment_ref null) and webhooks dropped before
  // the reference/signature fix. We re-verify each against CHIP before trusting.
  // Match both delivery shapes: the dashboard webhook (event_type='purchase.paid')
  // and the per-purchase success_callback (bare Purchase: status='paid', no event_type).
  const { data: paidLogs } = await supabase
    .from('webhook_logs')
    .select('raw')
    .eq('source', 'chip')
    .or('event_type.eq.purchase.paid,status.eq.paid')
    .gte('created_at', windowStart)
    .order('created_at', { ascending: false })
    .limit(1000)

  const seen = new Set<string>()
  for (const log of paidLogs ?? []) {
    const raw = (log.raw ?? {}) as any
    const ref: string | undefined = raw.reference ?? raw.purchase?.reference
    const chipId: string | undefined = raw.id
    if (!ref || !chipId || seen.has(ref)) continue
    seen.add(ref)

    // Only do work if the order is still unconfirmed — cheap DB check first.
    const { data: ord } = await supabase
      .from('orders')
      .select('id, order_number, total, payment_ref, payment_status, status')
      .eq('id', ref)
      .maybeSingle()

    if (ord) {
      if (ord.payment_status === 'paid') continue
      summary.replay.scanned++
      const p = await chipPurchase(chipId)
      if (statusOf(p) !== 'paid') continue
      if (!chipPaymentMatchesOrder(p, ord, 'reconcile-replay')) continue
      if (!ord.payment_ref) await supabase.from('orders').update({ payment_ref: chipId }).eq('id', ref)
      // Dibatal sebagai tak-berbayar (auto-luput 7 hari / expired → 'failed') tapi pelanggan bayar juga:
      // set semula 'unpaid' supaya confirmStorefrontOrder (guard payment_status='unpaid') boleh sahkan.
      // Pass 1c hanya liputi order dicipta ≤14 hari; di sini ikut tarikh BAYARAN (log webhook).
      if (ord.status === 'cancelled' && ord.payment_status === 'failed') {
        await supabase.from('orders').update({ payment_status: 'unpaid' }).eq('id', ref).eq('status', 'cancelled').eq('payment_status', 'failed')
      }
      const r = await confirmStorefrontOrder(supabase, ref)
      if (r === 'confirmed') summary.replay.confirmed++
      continue
    }

    const { data: lp } = await supabase
      .from('lp_guest_orders')
      .select('id, order_number, total, payment_ref, status, payment_status')
      .eq('id', ref)
      .maybeSingle()
    if (lp) {
      // Dibatal sebagai tak-berbayar (auto-luput 7 hari / expired) tapi ada webhook 'paid' → boleh dibuka semula.
      // Order yang dah 'paid'/'refunded' lalu dibatalkan staf TIDAK disentuh.
      const revivable = lp.status === 'cancelled' && lp.payment_status !== 'paid' && lp.payment_status !== 'refunded'
      if (lp.status !== 'pending' && !revivable) continue
      summary.replay.scanned++
      const p = await chipPurchase(chipId)
      if (statusOf(p) !== 'paid') continue
      if (!chipPaymentMatchesOrder(p, lp, 'reconcile-replay')) continue
      if (!lp.payment_ref) await supabase.from('lp_guest_orders').update({ payment_ref: chipId }).eq('id', ref)
      // Buka semula ke pending supaya confirmLpGuestOrder (guard status='pending') sahkan penuh — sama dgn Pass 1c.
      if (revivable) await supabase.from('lp_guest_orders').update({ status: 'pending' }).eq('id', ref).eq('status', 'cancelled')
      const r = await confirmLpGuestOrder(supabase, ref)
      if (r === 'confirmed') summary.replay.confirmed++
    }
  }

  // ── Pass 3: auto-batal order online tak dibayar > 7 hari ────────────
  // Gagal di sini tak boleh jejaskan pass 1–2 yang dah siap (heartbeat tetap dicap).
  let expired: ExpireSummary | { error: string }
  try {
    expired = await expireUnpaidOnlineOrders(supabase, secret, { dryRun: dryExpire })
  } catch (e) {
    console.error('[reconcile-payments] pass 3 (auto-batal) gagal', e)
    expired = { error: e instanceof Error ? e.message : 'unknown' }
  }

  await stampHeartbeat(supabase, 'reconcile-payments')
  return Response.json({ ok: true, ...summary, expired })
}
