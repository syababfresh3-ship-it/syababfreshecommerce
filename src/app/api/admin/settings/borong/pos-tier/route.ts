export const dynamic = 'force-dynamic'

// Tier harga borong yang dipakai POS (kurma): GET → { default, overrides } · PATCH { default?, overrides? } (overrides: slug → 1|2|3; null = buang)
import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { BORONG_POS_TIER_KEY, getBorongPosTier, type BorongPosTier } from '@/lib/pos/borong-sync'

export async function GET() {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  return NextResponse.json(await getBorongPosTier(supabase!))
}

export async function PATCH(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { default?: unknown; overrides?: Record<string, unknown> }
  const cur = await getBorongPosTier(supabase!)
  const next: BorongPosTier = { default: cur.default, overrides: { ...cur.overrides } }
  if (b.default !== undefined) { const d = Number(b.default); if (![1, 2, 3].includes(d)) return NextResponse.json({ error: 'default mesti 1, 2 atau 3' }, { status: 400 }); next.default = d as 1 | 2 | 3 }
  for (const [slug, v] of Object.entries(b.overrides ?? {})) {
    if (!/^[a-z0-9-]+$/.test(slug)) continue
    if (v === null || v === '' || v === undefined) delete next.overrides[slug]
    else { const t = Number(v); if ([1, 2, 3].includes(t)) next.overrides[slug] = t as 1 | 2 | 3 }
  }
  const { error } = await supabase!.from('app_settings').upsert({ key: BORONG_POS_TIER_KEY, value: JSON.stringify(next) }, { onConflict: 'key' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  revalidateTag('app-settings', 'default')
  return NextResponse.json(next)
}
