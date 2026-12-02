import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'
import { listOpenPickups } from '@/lib/pos/pickups'

// POS › Pickups (29 Nov 2026): semua order ambil sendiri yang terbuka — pos_sales pickup (170), orders & lp_guest_orders
// delivery_method='pickup' — satu senarai untuk staf kaunter. Dipoll ringan oleh rangka POS (lencana header) & strip Sell.
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePos()
  if (auth.forbidden) return auth.forbidden
  try {
    const r = await listOpenPickups(auth.supabase!)
    return NextResponse.json(r)
  } catch (e) {
    return NextResponse.json({ rows: [], today: null, errors: [e instanceof Error ? e.message : 'Failed to load pickups'] }, { status: 500 })
  }
}
