import type { SupabaseClient } from '@supabase/supabase-js'
import { sendOrderConfirmationEmail } from '@/lib/zeptomail'
import { getOrderHoldState } from '@/lib/order-confirm'

// ============================================================
// Kelulusan pesanan COD / bank transfer PERTAMA pelanggan kedai (orders.needs_approval,
// ditetapkan oleh POST /api/orders). Checkout TIDAK memanggil /api/orders/[id]/finalize untuk
// pesanan ini, jadi kelulusan admin mesti buat semua yang finalize buat — dulu hanya stok ditolak:
//   - tuntut finalized_at sekali sahaja (atomik) → restoreStorefrontOrderStock boleh pulangkan stok
//     kalau pesanan dibatalkan kemudian (dulu stok hilang terus),
//   - tolak stok, tolak mata ditebus (points_used), kira guna promo (dulu kedua-duanya terlepas),
//   - sahkan status + needs_approval=false, hantar emel pengesahan.
// Dipanggil oleh action 'approve' DAN bila staf tukar status pesanan menunggu kelulusan terus ke
// confirmed/preparing/delivering/delivered melalui dropdown (dulu dropdown pintas kelulusan).
// Ditemui semasa cubaan affiliate hujung-ke-hujung 17 Dis 2026.
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

type Item = { product_id: string; variant_id: string | null; quantity: number; product_name: string | null; unit_price: number; variant_name: string | null }

export type ApproveResult = { ok: true; oversold: string[] } | { ok: false; error: string; status: number }

const STATUS_TS: Record<string, string> = {
  confirmed: 'confirmed_at', preparing: 'preparing_at', delivering: 'delivering_at', delivered: 'delivered_at',
}

export async function approveStorefrontOrder(sb: SB, orderId: string, opts: { status?: string } = {}): Promise<ApproveResult> {
  const { data: order } = await sb
    .from('orders')
    .select('id, user_id, total, needs_approval, payment_method, delivery_address, delivery_slot, notes, order_number, points_used, promo_code_id, order_items(product_id, variant_id, quantity, product_name, unit_price, variant_name)')
    .eq('id', orderId)
    .single()
  if (!order) return { ok: false, error: 'Pesanan tidak dijumpai', status: 404 }
  if (!order.needs_approval) return { ok: false, error: 'Pesanan tidak memerlukan kelulusan', status: 400 }

  const now = new Date().toISOString()

  // Tuntut sekali sahaja: hanya permintaan yang berjaya set finalized_at (dari null) yang tolak
  // stok/mata/promo. 42703 = lajur belum wujud (migration 122) → teruskan seperti dulu.
  let claimed = true
  const claim = await sb.from('orders').update({ finalized_at: now }).eq('id', orderId).is('finalized_at', null).select('id')
  if (claim.error) {
    if (claim.error.code !== '42703') console.error('[approve] claim finalized_at gagal', claim.error.message)
  } else {
    claimed = (claim.data?.length ?? 0) > 0
  }

  const items = ((order.order_items ?? []) as Item[]).filter(i => i?.product_id && i.quantity > 0)
  const oversold: string[] = []
  if (claimed) {
    const results = await Promise.all(items.map(it => it.variant_id
      ? sb.rpc('deduct_variant_stock', { p_variant_id: it.variant_id, p_quantity: it.quantity })
      : sb.rpc('deduct_inventory', { p_product_id: it.product_id, p_quantity: it.quantity })))
    results.forEach((r, i) => { if (r.error) oversold.push(items[i].product_name ?? items[i].product_id) })

    // Mata ditebus & guna promo — sama seperti /finalize (dulu hilang untuk pesanan kelulusan:
    // pelanggan dapat diskaun mata tetapi mata tidak ditolak, had guna promo tidak bertambah).
    // Fasa 2 (migration 194): mata/promo yang sudah ditempah masa order dibuat TIDAK ditolak/dikira semula.
    const holds = await getOrderHoldState(sb, 'order', orderId)
    const pointsUsed = Number(order.points_used ?? 0)
    if (pointsUsed > 0 && order.user_id && !holds.pointsHeld) {
      await sb.from('loyalty_transactions').insert({
        user_id: order.user_id, order_id: orderId, points: -pointsUsed, type: 'redeem',
        description: `Redeem ${pointsUsed} mata untuk pesanan`,
      })
      await sb.rpc('increment_points', { uid: order.user_id, pts: -pointsUsed })
    }
    if (order.promo_code_id && !holds.promoHeld) await sb.rpc('increment_promo_uses', { promo_id: order.promo_code_id })
  }

  const status = opts.status && STATUS_TS[opts.status] ? opts.status : 'confirmed'
  const update: Record<string, unknown> = { status, needs_approval: false, confirmed_at: now }
  if (status !== 'confirmed') update[STATUS_TS[status]] = now
  if (oversold.length > 0) update.admin_notes = `STOK TIDAK MENCUKUPI semasa lulus pesanan: ${oversold.join(', ')}. Hubungi pelanggan.`
  const { error: updErr } = await sb.from('orders').update(update).eq('id', orderId)
  if (updErr) return { ok: false, error: updErr.message, status: 500 }

  // Emel pengesahan — profil dibaca berasingan (tiada FK orders→profiles dalam cache skema PostgREST).
  if (order.user_id) {
    const { data: profile } = await sb.from('profiles').select('full_name, email').eq('id', order.user_id).maybeSingle()
    if (profile?.email) {
      sendOrderConfirmationEmail({
        to: profile.email,
        customerName: profile.full_name ?? 'Pelanggan',
        orderNumber: order.order_number,
        items: items.map(i => ({ name: i.product_name ?? 'Produk', quantity: i.quantity, unit_price: Number(i.unit_price), variant_name: i.variant_name ?? null })),
        total: Number(order.total),
        deliveryAddress: order.delivery_address ?? null,
        deliverySlot: order.delivery_slot ?? null,
        paymentMethod: order.payment_method,
        notes: order.notes ?? null,
      }).catch(err => console.error('[approve] email error:', err))
    }
  }

  return { ok: true, oversold }
}
