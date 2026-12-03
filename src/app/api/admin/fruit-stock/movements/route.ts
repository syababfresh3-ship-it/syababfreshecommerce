import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { isDay, isFruitUnit, isMissing, mytDay } from '@/lib/fruit-stock/types'

// GET ?fruit=<uuid>[&limit=100] → pergerakan terkini satu buah · POST pergerakan manual { fruit_type_id, kind: 'waste'|'adjust', qty, unit, day?, note }
// adjust: qty boleh negatif (tolak) / positif (tambah); waste: magnitud (sentiasa tolak).
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f-]{36}$/i

export async function GET(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const sp = new URL(request.url).searchParams
  const fruit = sp.get('fruit')
  if (!fruit || !UUID.test(fruit)) return NextResponse.json({ error: 'fruit is required' }, { status: 400 })
  const limit = Math.min(500, Math.max(1, Number(sp.get('limit')) || 120))
  const [mv, ct] = await Promise.all([
    supabase!.from('fruit_stock_movements').select('id, day, kind, qty_kg, qty_pcs, qty_packs, ref_kind, ref_id, meta, created_at').eq('fruit_type_id', fruit).order('day', { ascending: false }).order('created_at', { ascending: false }).limit(limit),
    supabase!.from('fruit_stock_counts').select('id, day, qty, unit, pic, note, created_at').eq('fruit_type_id', fruit).order('day', { ascending: false }).limit(20),
  ])
  if (mv.error) return NextResponse.json({ error: isMissing(mv.error) ? 'Migration 177 belum dijalankan' : mv.error.message }, { status: isMissing(mv.error) ? 503 : 500 })
  return NextResponse.json({ movements: mv.data ?? [], counts: ct.data ?? [] })
}

export async function POST(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  const fruit = String(b.fruit_type_id ?? '')
  const kind = b.kind === 'waste' ? 'waste' : b.kind === 'adjust' ? 'adjust' : null
  const unit = isFruitUnit(b.unit) ? b.unit : null
  const qty = Number(b.qty)
  const day = isDay(b.day) ? b.day : mytDay()
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : ''
  if (!UUID.test(fruit) || !kind || !unit || !Number.isFinite(qty) || qty === 0) return NextResponse.json({ error: 'fruit_type_id, kind (waste|adjust), qty (≠0) dan unit (kg|biji|pek) diperlukan' }, { status: 400 })
  if (kind === 'waste' && qty < 0) return NextResponse.json({ error: 'Rosak: masukkan kuantiti positif' }, { status: 400 })
  const id = crypto.randomUUID()
  const row = {
    id, day, fruit_type_id: fruit, kind, qty_kg: unit === 'kg' ? qty : 0, qty_pcs: unit === 'biji' ? qty : 0, qty_packs: unit === 'pek' ? qty : 0,
    ref_kind: 'manual', ref_id: user?.id ?? null, dedupe_key: `${kind}:${id}`, meta: { note, by: user?.email ?? user?.id ?? null }, created_by: user?.id ?? null,
  }
  const { error } = await supabase!.from('fruit_stock_movements').insert(row)
  if (error) return NextResponse.json({ error: isMissing(error) ? 'Migration 177 belum dijalankan' : error.message }, { status: isMissing(error) ? 503 : 500 })
  return NextResponse.json({ ok: true, id }, { status: 201 })
}
