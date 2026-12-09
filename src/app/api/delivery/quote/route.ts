import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { rateLimitDb } from '@/lib/rate-limit-db'
import { safeClientIp, FLOOD_ERROR } from '@/lib/order-guard'
import { quoteDelivery } from '@/lib/delivery-quote'

// POST /api/delivery/quote — sebut harga penghantaran untuk troli + poskod (migration 185).
// Dipanggil troli / checkout / anggaran halaman produk supaya kos yang DIPAPAR = kos yang DICAJ
// (route pesanan guna helper yang sama). Baca sahaja; tiada data ditulis.
// Body: { items: [{ product_id, variant_id?, quantity }], postcode?: string|null }
export async function POST(request: Request) {
  const ip = safeClientIp(request)
  if (!(await rateLimitDb('dq:' + (ip ?? 'unknown'), 60, 60_000)))
    return NextResponse.json({ error: FLOOD_ERROR }, { status: 429 })

  const body = await request.json().catch(() => null)
  const items = Array.isArray(body?.items) ? body.items : null
  if (!items || items.length === 0) return NextResponse.json({ error: 'Tiada item' }, { status: 400 })
  if (items.length > 50) return NextResponse.json({ error: 'Terlalu banyak item' }, { status: 400 })
  for (const it of items) {
    if (!it || typeof it.product_id !== 'string') return NextResponse.json({ error: 'Item tidak sah' }, { status: 400 })
    if (typeof it.quantity !== 'number' || it.quantity < 1 || it.quantity > 999) return NextResponse.json({ error: 'Kuantiti tidak sah' }, { status: 400 })
    if (it.variant_id != null && typeof it.variant_id !== 'string') return NextResponse.json({ error: 'Item tidak sah' }, { status: 400 })
  }
  const postcode = typeof body?.postcode === 'string' ? body.postcode.trim() : null

  try {
    const quote = await quoteDelivery(createAdminClient(), { items, postcode })
    return NextResponse.json(quote, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[delivery/quote]', (err as Error)?.message)
    return NextResponse.json({ error: 'Gagal kira kos penghantaran' }, { status: 500 })
  }
}
