import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'
import { actOnPickup } from '@/lib/pos/pickups'
import { PosSaleError } from '@/lib/pos/sale'

// Tukar status satu pickup dari POS: { action: 'ready' | 'collected', method?, register_id? }.
// Kasyer biasa dibenarkan (keputusan pemilik 29 Nov — sama seperti Deliver "slip diterima"); admin tanpa PIN juga.
// pos  → ready sahaja (bayar/ambil melalui /api/pos/sales/:id/pay). shop/lp → ready = delivering (+ noti pelanggan),
// collected = delivered (+ tandakan bayar bila belum; tunai masuk laci shift register ini).
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ source: string; id: string }> }) {
  const auth = await requirePos()
  if (auth.forbidden) return auth.forbidden
  if (!auth.cashier && !auth.isAdmin) return NextResponse.json({ error: 'Cashier PIN required', code: 'PIN_REQUIRED' }, { status: 401 })
  const { source, id } = await params
  const body = await request.json().catch(() => ({})) as { action?: unknown; method?: unknown; register_id?: unknown }
  try {
    const r = await actOnPickup(auth.supabase!, {
      source, id, action: String(body.action ?? ''), method: body.method,
      actor: { cashierId: auth.cashier?.id ?? null, cashierName: auth.cashier?.name ?? 'Admin', registerId: typeof body.register_id === 'string' && body.register_id ? body.register_id : null },
    })
    return NextResponse.json(r)
  } catch (e) {
    if (e instanceof PosSaleError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[pos-pickups] action gagal', e)
    return NextResponse.json({ error: 'Failed to update pickup' }, { status: 500 })
  }
}
