import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'

// Tanda pesanan penghantaran (lp_guest_orders) sebagai DIBAYAR dari POS — "slip diterima" (bank transfer) / bayar di kaunter.
// Kasyer biasa dibenarkan (keputusan pemilik 29 Nov: slip = cukup; semakan penyata bank di admin kemudian).
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePos({ cashier: true })
  if (auth.forbidden) return auth.forbidden
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const body = await request.json().catch(() => ({})) as { ref?: unknown }
  const sb = auth.supabase!
  const { data: o } = await sb.from('lp_guest_orders').select('id, payment_status, status, notes').eq('id', id).maybeSingle()
  if (!o) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  if (o.payment_status === 'paid') return NextResponse.json({ ok: true, already: true })
  if (o.status === 'cancelled') return NextResponse.json({ error: 'Order is cancelled' }, { status: 409 })
  const stamp = `Paid (slip received) · ${auth.cashier?.name ?? 'Admin'} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}${typeof body.ref === 'string' && body.ref.trim() ? ` · ref ${body.ref.trim().slice(0, 60)}` : ''}`
  const { error } = await sb.from('lp_guest_orders').update({ payment_status: 'paid', notes: [o.notes, stamp].filter(Boolean).join(' · ') }).eq('id', id).neq('payment_status', 'paid')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
