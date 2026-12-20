import { requireAdmin, isSuperAdminUser } from '@/lib/supabase/require-admin'
import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'

const KEYS = ['meta_pixel_id', 'google_ads_id', 'google_ads_label', 'google_ads_lead_label', 'gtm_id', 'flash_sale_label', 'flash_sale_ends_at', 'flash_sale_promo_code', 'catalog_announcement'] as const

export async function GET() {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden

  const { data } = await supabase!
    .from('app_settings')
    .select('key, value')
    .in('key', [...KEYS])

  const settings: Record<string, string> = {}
  for (const k of KEYS) settings[k] = ''
  for (const row of data ?? []) settings[row.key] = row.value

  return NextResponse.json(settings)
}

// Fasa 2 keselamatan (20 Dis 2026): ID penjejakan disuntik ke skrip pada SETIAP page — admin biasa boleh halakan
// pixel/GTM ke akaun sendiri (GTM = muat sebarang skrip). Kunci penjejakan kini super admin sahaja + format ketat.
// Teks flash sale / pengumuman katalog kekal untuk semua admin.
const TRACKING_FORMAT: Record<string, RegExp> = {
  meta_pixel_id: /^(\d{6,20})?$/,
  gtm_id: /^(GTM-[A-Z0-9]{4,12})?$/,
  google_ads_id: /^(AW-\d{6,15})?$/,
  google_ads_label: /^[A-Za-z0-9_-]{0,64}$/,
  google_ads_lead_label: /^[A-Za-z0-9_-]{0,64}$/,
}

export async function PATCH(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden

  const body = await request.json()

  const touchesTracking = Object.keys(TRACKING_FORMAT).some((k) => k in body)
  if (touchesTracking && !(await isSuperAdminUser(supabase!, user!.id))) {
    return NextResponse.json({ error: 'Akses super admin diperlukan untuk ID penjejakan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 })
  }
  for (const [k, re] of Object.entries(TRACKING_FORMAT)) {
    if (k in body && !re.test(String(body[k] ?? '').trim())) {
      return NextResponse.json({ error: `Format ${k} tidak sah`, code: 'INVALID_VALUE' }, { status: 400 })
    }
  }

  for (const key of KEYS) {
    if (key in body) {
      await supabase!
        .from('app_settings')
        .upsert({ key, value: key in TRACKING_FORMAT ? String(body[key] ?? '').trim() : String(body[key] ?? ''), updated_at: new Date().toISOString() })
    }
  }

  revalidateTag('app-settings', 'default')
  return NextResponse.json({ ok: true })
}
