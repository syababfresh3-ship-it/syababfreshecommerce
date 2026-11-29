import { requireAdmin } from '@/lib/supabase/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { createQuickOrder } from '@/lib/quick-order'

// Quick Order (admin) — logik di lib/quick-order.ts (dikongsi dengan mod "Deliver" POS, 29 Nov 2026).
export async function POST(request: Request) {
  const { forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  const r = await createQuickOrder(createAdminClient(), body)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, order_number: r.order_number, total: r.total })
}
