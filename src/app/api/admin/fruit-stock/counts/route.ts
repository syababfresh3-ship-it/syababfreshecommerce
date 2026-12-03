import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { isDay, isFruitUnit, isMissing, mytDay } from '@/lib/fruit-stock/types'

// POST kiraan fizikal { fruit_type_id, qty, unit, day?, pic?, note? } — qty = baki PAGI hari `day` (sebelum jualan hari itu), untuk UNIT itu sahaja (178).
// Menjadi garis dasar baharu: baki = kiraan + pergerakan dengan day >= hari kiraan.
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f-]{36}$/i

export async function POST(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  const fruit = String(b.fruit_type_id ?? '')
  const qty = Number(b.qty)
  const unit = isFruitUnit(b.unit) ? b.unit : null
  const day = isDay(b.day) ? b.day : mytDay()
  if (!UUID.test(fruit) || !unit || !Number.isFinite(qty) || qty < 0) return NextResponse.json({ error: 'fruit_type_id, qty (≥0) dan unit (kg|biji|pek) diperlukan' }, { status: 400 })
  if (day > mytDay()) return NextResponse.json({ error: 'Tarikh kiraan tidak boleh pada masa hadapan' }, { status: 400 })
  const { error } = await supabase!.from('fruit_stock_counts').insert({
    day, fruit_type_id: fruit, qty, unit, pic: typeof b.pic === 'string' ? b.pic.trim().slice(0, 80) || null : null,
    note: typeof b.note === 'string' ? b.note.trim().slice(0, 300) || null : null, created_by: user?.id ?? null,
  })
  if (error) return NextResponse.json({ error: isMissing(error) ? 'Migration 177 belum dijalankan' : error.message }, { status: isMissing(error) ? 503 : 500 })
  return NextResponse.json({ ok: true }, { status: 201 })
}
