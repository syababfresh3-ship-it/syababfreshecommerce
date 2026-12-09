import { NextResponse } from 'next/server'
import { getAppSettings } from '@/lib/app-settings'

export async function GET() {
  const map = await getAppSettings()

  let slots = []
  try { slots = JSON.parse(map.delivery_slots ?? '[]') } catch {}

  return NextResponse.json(
    {
      free_delivery_min: Number(map.free_delivery_min ?? 80),
      default_delivery_fee: Number(map.default_delivery_fee ?? 15),
      slots,
      pickup_enabled: map.pickup_enabled !== 'false',   // default: dibenarkan
      // Migration 185 — pilihan barang kering (Pos Laju / hari sama). Dibaca admin & storefront.
      dry_delivery_enabled: map.dry_delivery_enabled === 'true',
      poslaju_packing_grams: Number.isFinite(Number(map.poslaju_packing_grams)) ? Number(map.poslaju_packing_grams) : 200,
      cold_packing_grams: Number.isFinite(Number(map.cold_packing_grams)) ? Number(map.cold_packing_grams) : 0,
      poslaju_max_kg: Number.isFinite(Number(map.poslaju_max_kg)) ? Number(map.poslaju_max_kg) : 30,
    },
    { headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=30' } }
  )
}
