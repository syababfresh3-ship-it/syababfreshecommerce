import { createHmac, timingSafeEqual } from 'node:crypto'

// Token pautan pesanan (Fasa 2 keselamatan, 20 Dis 2026). Page "pesanan berjaya" dulu dicari ikut nombor pesanan
// berturutan (LP-YYYYMMDD-NNNN) sahaja → sesiapa boleh teka & kumpul nama/telefon/item, dan UUID bocor ke /invois.
// Kini pautan selepas checkout membawa ?k=<token> = HMAC(orderId). Tanpa token sah → page tunjuk status sahaja.
// Kunci: ORDER_LINK_SECRET; jika tiada, diterbitkan daripada SUPABASE_SERVICE_ROLE_KEY (tidak pernah ke klien).
// Pelayan sahaja — JANGAN import dalam fail 'use client'.

function key(): string {
  const k = process.env.ORDER_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!k) throw new Error('ORDER_LINK_SECRET / SUPABASE_SERVICE_ROLE_KEY tidak diset')
  return createHmac('sha256', k).update('order-link-v1').digest('hex')
}

/** Token 22 aksara base64url untuk satu id pesanan (orders.id / lp_guest_orders.id / gift order id). */
export function orderLinkToken(orderId: string): string {
  return createHmac('sha256', key()).update(String(orderId)).digest('base64url').slice(0, 22)
}

/** Sah jika token sepadan dengan id pesanan (perbandingan masa-tetap). */
export function verifyOrderLinkToken(orderId: string | null | undefined, token: string | null | undefined): boolean {
  if (!orderId || !token || typeof token !== 'string' || token.length !== 22) return false
  const a = Buffer.from(orderLinkToken(orderId))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}
