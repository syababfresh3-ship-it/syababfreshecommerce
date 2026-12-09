import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

async function assertAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
  return profile?.is_admin ? user : null
}

export async function GET(req: Request) {
  if (!await assertAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = new URL(req.url).searchParams
  const carrier_id = sp.get('carrier_id')
  const zone = sp.get('zone')   // migration 185: 'semenanjung' | 'sabah_sarawak' | 'null' (baris tanpa zon)
  const admin = createAdminClient()
  let query = admin.from('shipping_weight_tiers').select('*').order('carrier_id').order('min_kg')
  if (carrier_id) query = query.eq('carrier_id', carrier_id)
  if (zone === 'null') query = query.is('zone', null)
  else if (zone) query = query.eq('zone', zone)
  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ tiers: data ?? [] })
}

export async function POST(req: Request) {
  if (!await assertAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { carrier_id, min_kg, max_kg, fee, zone } = await req.json()
  if (!carrier_id || min_kg == null || fee == null)
    return NextResponse.json({ error: 'carrier_id, min_kg dan fee diperlukan' }, { status: 400 })
  // Zon (migration 185): null = semua kawasan; Pos Laju guna 'semenanjung' | 'sabah_sarawak'.
  if (zone != null && zone !== 'semenanjung' && zone !== 'sabah_sarawak')
    return NextResponse.json({ error: 'zone tidak sah' }, { status: 400 })
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('shipping_weight_tiers')
    .insert({ carrier_id, min_kg: Number(min_kg), max_kg: max_kg != null ? Number(max_kg) : null, fee: Number(fee), ...(zone != null ? { zone } : {}) })
    .select('*')
    .single()
  if (error) {
    if (zone != null && (error.code === '42703' || error.code === 'PGRST204'))
      return NextResponse.json({ error: 'Jalankan migration 185 dahulu (lajur zone belum wujud)' }, { status: 400 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ tier: data })
}
