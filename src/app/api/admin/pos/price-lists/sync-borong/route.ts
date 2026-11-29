import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { syncBorongPriceList } from '@/lib/pos/borong-sync'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'
import { notifyWholesalePrices } from '@/lib/wholesale-alerts'

// POST { price_list_id } → isi/kemas kini senarai harga POS daripada harga borong (tier 1) — lib/pos/borong-sync.ts
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { price_list_id?: unknown }
  let id = typeof b.price_list_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.price_list_id) ? b.price_list_id : ''
  if (!id) {   // tiada id → senarai Borong dalam tetapan POS (butang "Hantar ke POS" di Admin › Borong)
    const { data } = await supabase!.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
    id = parsePosSettings(data?.value ?? null).wholesalePriceListId ?? ''
    if (!id) return NextResponse.json({ error: 'Wholesale price list is not set in POS Settings' }, { status: 400 })
  }
  const { data: list } = await supabase!.from('pos_price_lists').select('id, name').eq('id', id).maybeSingle()
  if (!list) return NextResponse.json({ error: 'Price list not found' }, { status: 404 })
  try {
    const r = await syncBorongPriceList(supabase!, id)
    // Grup staf (jenis ops 'wholesale'): hanya kurma yang harganya berubah
    const changes = r.updated.filter(u => u.from == null || Math.abs(u.from - u.price) >= 0.005).map(u => ({ name: u.product, variant: u.variant, from: u.from, to: u.price }))
    const alert = await notifyWholesalePrices(supabase!, changes, 'kurma', r.tierNote)
    return NextResponse.json({ ok: true, list: list.name, ...r, alert, changed: changes.length })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Sync failed' }, { status: 500 })
  }
}
