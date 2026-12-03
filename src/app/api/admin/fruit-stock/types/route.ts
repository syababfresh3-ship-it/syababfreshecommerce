import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { isMissing } from '@/lib/fruit-stock/types'

// Jenis buah. PATCH { id, label?, base_unit?, kg_per_piece?, is_active?, match_regex? } · POST { label, key?, base_unit?, match_regex? }
// base_unit hanya boleh ditukar bila belum ada pergerakan/kiraan (elak campur unit).
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f-]{36}$/i
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)

export async function PATCH(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b || !UUID.test(String(b.id ?? ''))) return NextResponse.json({ error: 'id diperlukan' }, { status: 400 })
  const id = String(b.id)
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof b.label === 'string' && b.label.trim()) patch.label = b.label.trim().slice(0, 60)
  if (typeof b.is_active === 'boolean') patch.is_active = b.is_active
  if ('kg_per_piece' in b) { const v = b.kg_per_piece; patch.kg_per_piece = v == null || v === '' ? null : Number(v); if (patch.kg_per_piece != null && !(Number(patch.kg_per_piece) > 0)) return NextResponse.json({ error: 'kg setiap biji mesti > 0' }, { status: 400 }) }
  if (typeof b.match_regex === 'string') { try { new RegExp(b.match_regex, 'i') } catch { return NextResponse.json({ error: 'Regex tidak sah' }, { status: 400 }) }; patch.match_regex = b.match_regex.trim() || null }
  if (b.base_unit === 'kg' || b.base_unit === 'biji') {
    const [{ count: m }, { count: c }] = await Promise.all([
      supabase!.from('fruit_stock_movements').select('id', { count: 'exact', head: true }).eq('fruit_type_id', id),
      supabase!.from('fruit_stock_counts').select('id', { count: 'exact', head: true }).eq('fruit_type_id', id),
    ])
    if ((m ?? 0) + (c ?? 0) > 0) return NextResponse.json({ error: 'Unit asas tak boleh ditukar — buah ini sudah ada pergerakan/kiraan' }, { status: 409 })
    patch.base_unit = b.base_unit
  }
  const { error } = await supabase!.from('fruit_types').update(patch).eq('id', id)
  if (error) return NextResponse.json({ error: isMissing(error) ? 'Migration 177 belum dijalankan' : error.message }, { status: isMissing(error) ? 503 : 500 })
  return NextResponse.json({ ok: true })
}

export async function POST(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  const label = typeof b?.label === 'string' ? b.label.trim().slice(0, 60) : ''
  if (!label) return NextResponse.json({ error: 'label diperlukan' }, { status: 400 })
  const key = slug(typeof b?.key === 'string' && b.key.trim() ? b.key : label)
  if (key.length < 2) return NextResponse.json({ error: 'key tidak sah' }, { status: 400 })
  const regex = typeof b?.match_regex === 'string' && b.match_regex.trim() ? b.match_regex.trim() : null
  if (regex) { try { new RegExp(regex, 'i') } catch { return NextResponse.json({ error: 'Regex tidak sah' }, { status: 400 }) } }
  const { data, error } = await supabase!.from('fruit_types').insert({ key, label, base_unit: b?.base_unit === 'biji' ? 'biji' : 'kg', match_regex: regex, sort: 500 }).select('id').single()
  if (error) return NextResponse.json({ error: error.code === '23505' ? `Jenis buah "${key}" sudah wujud` : isMissing(error) ? 'Migration 177 belum dijalankan' : error.message }, { status: error.code === '23505' ? 409 : isMissing(error) ? 503 : 500 })
  return NextResponse.json({ ok: true, id: data.id }, { status: 201 })
}
