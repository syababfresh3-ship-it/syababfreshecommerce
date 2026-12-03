import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { aliasKey } from '@/lib/fruit-stock/data'
import { isMissing } from '@/lib/fruit-stock/types'

// Alias nama → jenis buah (bila regex tak kena). POST { kind, name, fruit_type_id | null (abaikan) } · DELETE ?kind=&name=
export const dynamic = 'force-dynamic'
const KINDS = new Set(['hermes_item', 'hermes_category', 'manage_category', 'product_name'])
const UUID = /^[0-9a-f-]{36}$/i

export async function POST(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  const kind = String(b?.kind ?? ''), name = typeof b?.name === 'string' ? aliasKey(b.name) : ''
  const fruit = b?.fruit_type_id == null || b?.fruit_type_id === '' ? null : String(b?.fruit_type_id)
  if (!KINDS.has(kind) || !name) return NextResponse.json({ error: 'kind dan name diperlukan' }, { status: 400 })
  if (fruit && !UUID.test(fruit)) return NextResponse.json({ error: 'fruit_type_id tidak sah' }, { status: 400 })
  const { error } = await supabase!.from('fruit_aliases').upsert({ kind, name_lc: name, fruit_type_id: fruit }, { onConflict: 'kind,name_lc' })
  if (error) return NextResponse.json({ error: isMissing(error) ? 'Migration 177 belum dijalankan' : error.message }, { status: isMissing(error) ? 503 : 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const sp = new URL(request.url).searchParams
  const kind = sp.get('kind') ?? '', name = aliasKey(sp.get('name') ?? '')
  if (!KINDS.has(kind) || !name) return NextResponse.json({ error: 'kind dan name diperlukan' }, { status: 400 })
  const { error } = await supabase!.from('fruit_aliases').delete().eq('kind', kind).eq('name_lc', name)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
