import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { acceptSuggestions, loadMappingState, upsertProductMap } from '@/lib/fruit-stock/mapping'

// Pemetaan produk/varian → jenis buah. GET keadaan + cadangan · PATCH set satu { product_id, variant_id, fruit_type_id, qty_per_unit, unit, source }
// · POST { action: 'accept_all' } terima semua cadangan lengkap.
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f-]{36}$/i
const MISSING = { error: 'Migration 177 (fruit stock) belum dijalankan' }

export async function GET() {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  try {
    const state = await loadMappingState(supabase!)
    if (!state) return NextResponse.json({ ...MISSING, items: [], types: [] }, { status: 503 })
    return NextResponse.json(state)
  } catch (e) { return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 }) }
}

export async function PATCH(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b || !UUID.test(String(b.product_id ?? ''))) return NextResponse.json({ error: 'product_id diperlukan' }, { status: 400 })
  const variant = b.variant_id == null || b.variant_id === '' ? null : String(b.variant_id)
  if (variant && !UUID.test(variant)) return NextResponse.json({ error: 'variant_id tidak sah' }, { status: 400 })
  const source = b.source === 'ignored' ? 'ignored' : 'manual'
  const fruit = b.fruit_type_id == null || b.fruit_type_id === '' ? null : String(b.fruit_type_id)
  const unit = b.unit === 'biji' ? 'biji' : b.unit === 'pek' ? 'pek' : 'kg'
  const qty = Number(b.qty_per_unit)
  if (source === 'manual') {
    if (!fruit || !UUID.test(fruit)) return NextResponse.json({ error: 'Pilih jenis buah' }, { status: 400 })
    if (!Number.isFinite(qty) || qty <= 0) return NextResponse.json({ error: 'Kuantiti setiap unit mesti > 0' }, { status: 400 })
  }
  try {
    await upsertProductMap(supabase!, { product_id: String(b.product_id), variant_id: variant, fruit_type_id: fruit, qty_per_unit: source === 'ignored' ? 0 : qty, unit, source, note: typeof b.note === 'string' ? b.note.slice(0, 200) : null }, user?.id ?? null)
    return NextResponse.json({ ok: true })
  } catch (e) { return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 }) }
}

export async function POST(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { action?: string }
  if (b.action !== 'accept_all') return NextResponse.json({ error: 'action tidak dikenali' }, { status: 400 })
  try {
    const r = await acceptSuggestions(supabase!, user?.id ?? null)
    if (!r) return NextResponse.json(MISSING, { status: 503 })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) { return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 }) }
}
