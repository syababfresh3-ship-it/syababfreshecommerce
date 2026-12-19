import type { SupabaseClient } from '@supabase/supabase-js'

// Refund separa → komisen affiliate (migration 191; audit 17 Dis 2026 M1).
//
// Modul Refunds (refunds + refund_items) dulu langsung tidak menyentuh komisen: refund satu item
// daripada dua → affiliate kekal dapat komisen penuh. Kini bila refund 'selesai', setiap item refund
// dipetakan ke produk order dan pecahan nilai yang direfund dihantar ke RPC affiliate_reverse_lines:
//   fraction ≥ 1 → baris komisen produk itu dibatalkan (pending) / ditarik balik (credited, dalam tetingkap clawback)
//   fraction < 1 → amaun dikurangkan berkadar (refund_adjust), baki ditolak jika sudah dikredit
// Pemetaan: kedai → refund_items.order_item_id → order_items.product_id (jatuh balik: nama produk dalam
// order yang sama); LP → nama produk dalam lp_guest_orders.items. Best-effort; sekali sahaja per refund
// (refunds.affiliate_reversed_at; lajur belum wujud → bergantung pada semakan status sebelumnya di laluan).

type RefundItemRow = { order_item_id: string | null; product_name: string; unit_price: number | string; quantity: number; item_refund: number | string }
type OrderItemRow = { id: string; product_id: string | null; product_name: string | null; unit_price: number | string; quantity: number }
type LpItem = { product_id?: string | null; product_name?: string | null; unit_price?: number | string; quantity?: number | string }

const norm = (s?: string | null) => (s ?? '').trim().toLowerCase()

export async function reverseAffiliateCommissionForRefund(sb: SupabaseClient, refundId: string): Promise<number> {
  const { data: refund } = await sb.from('refunds').select('id, order_id, lp_order_id, jumlah_refund, harga_total').eq('id', refundId).maybeSingle()
  if (!refund) return 0
  const { data: marker } = await sb.from('refunds').select('affiliate_reversed_at').eq('id', refundId).maybeSingle()
  if (marker && marker.affiliate_reversed_at) return 0   // sudah dibuat (lajur wujud & diset)

  const { data: items } = await sb.from('refund_items').select('order_item_id, product_name, unit_price, quantity, item_refund').eq('refund_id', refundId)
  const refundItems = (items ?? []) as RefundItemRow[]
  if (refundItems.length === 0) return 0

  const source: 'order' | 'lp_guest' = refund.lp_order_id ? 'lp_guest' : 'order'
  const orderId: string | null = (refund.lp_order_id ?? refund.order_id) as string | null
  if (!orderId) return 0

  // Baris order sebenar → (product_id, nilai baris) untuk kira pecahan.
  type Line = { product_id: string; lineValue: number; name: string; orderItemId?: string }
  const lines: Line[] = []
  if (source === 'order') {
    const { data: oi } = await sb.from('order_items').select('id, product_id, product_name, unit_price, quantity').eq('order_id', orderId)
    for (const r of (oi ?? []) as OrderItemRow[]) {
      if (!r.product_id) continue
      lines.push({ product_id: r.product_id, lineValue: Number(r.unit_price) * Number(r.quantity), name: norm(r.product_name), orderItemId: r.id })
    }
  } else {
    const { data: lp } = await sb.from('lp_guest_orders').select('items').eq('id', orderId).maybeSingle()
    for (const r of ((lp?.items as LpItem[] | null) ?? [])) {
      if (!r.product_id) continue
      lines.push({ product_id: String(r.product_id), lineValue: Number(r.unit_price ?? 0) * Number(r.quantity ?? 1), name: norm(r.product_name) })
    }
  }
  if (lines.length === 0) return 0

  // Pecahan per produk = Σ item_refund / nilai baris produk (dihadkan 0..1).
  const fracByProduct = new Map<string, number>()
  for (const it of refundItems) {
    const line = (it.order_item_id && lines.find(l => l.orderItemId === it.order_item_id))
      || lines.find(l => l.name && l.name === norm(it.product_name))
    if (!line) continue
    const refundVal = Number(it.item_refund) || 0
    const frac = line.lineValue > 0 ? Math.min(1, Math.max(0, refundVal / line.lineValue)) : 1
    fracByProduct.set(line.product_id, Math.min(1, (fracByProduct.get(line.product_id) ?? 0) + frac))
  }
  const pLines = [...fracByProduct.entries()].filter(([, f]) => f > 0).map(([product_id, fraction]) => ({ product_id, fraction: Math.round(fraction * 10000) / 10000 }))
  if (pLines.length === 0) return 0

  const { data: n, error } = await sb.rpc('affiliate_reverse_lines', { p_source: source, p_order_id: orderId, p_lines: pLines, p_reason: 'refunded' })
  if (error) { console.error('[affiliate-refund] gagal:', error.message); return 0 }
  await sb.from('refunds').update({ affiliate_reversed_at: new Date().toISOString() }).eq('id', refundId).then(() => {}, () => {})
  return Number(n ?? 0)
}
