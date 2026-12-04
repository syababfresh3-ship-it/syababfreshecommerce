import { NextResponse } from 'next/server'
import { requireSuperAdmin as requireAdmin } from '@/lib/supabase/require-admin'  // 179: super admin sahaja
import { createAdminClient } from '@/lib/supabase/admin'
import { COD_OTP_KEYS, getCodOtpConfig, sendCodOtp, type CodOtpConfig } from '@/lib/cod-otp'
import { normalizePhone, isValidPhone } from '@/lib/phone'
import { generateCode } from '@/lib/support/otp'

// Tetapan OTP COD (admin): GET config + bilangan nombor disahkan 30 hari; PATCH simpan; POST test hantar kod ke satu nombor.
export const dynamic = 'force-dynamic'

export async function GET() {
  const { forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const admin = createAdminClient()
  const cfg = await getCodOtpConfig(admin)
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { count } = await admin.from('cod_verified_phones').select('phone_norm', { count: 'exact', head: true }).gte('verified_at', since)
  return NextResponse.json({ config: cfg, verified30d: count ?? 0, official: !!process.env.WHATSAPP_PHONE_NUMBER_ID })
}

export async function PATCH(request: Request) {
  const { forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as Partial<CodOtpConfig>
  const rows: { key: (typeof COD_OTP_KEYS)[number]; value: string }[] = []
  if (typeof b.enabled === 'boolean') rows.push({ key: 'cod_otp_enabled', value: b.enabled ? 'on' : 'off' })
  if (typeof b.lpEnabled === 'boolean') rows.push({ key: 'cod_otp_lp_enabled', value: b.lpEnabled ? 'on' : 'off' })
  if (typeof b.template === 'string') {
    if (!/^[a-z0-9_]{1,512}$/.test(b.template)) return NextResponse.json({ error: 'Nama templat: huruf kecil, nombor, garis bawah' }, { status: 400 })
    rows.push({ key: 'cod_otp_template', value: b.template })
  }
  if (typeof b.lang === 'string') {
    if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(b.lang)) return NextResponse.json({ error: 'Kod bahasa tidak sah (cth ms, en)' }, { status: 400 })
    rows.push({ key: 'cod_otp_lang', value: b.lang })
  }
  if (typeof b.validDays === 'number' && b.validDays >= 1 && b.validDays <= 365) rows.push({ key: 'cod_otp_valid_days', value: String(Math.floor(b.validDays)) })
  if (typeof b.fallbackGateway === 'boolean') rows.push({ key: 'cod_otp_fallback_gateway', value: b.fallbackGateway ? 'on' : 'off' })
  if (rows.length === 0) return NextResponse.json({ error: 'Tiada perubahan' }, { status: 400 })
  const admin = createAdminClient()
  const { error } = await admin.from('app_settings').upsert(rows, { onConflict: 'key' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, config: await getCodOtpConfig(admin) })
}

/** Ujian: hantar kod rawak ke nombor yang diberi (tidak direkod sebagai OTP sah — semata-mata semak templat/penghantaran). */
export async function POST(request: Request) {
  const { forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { phone?: unknown }
  const raw = typeof b.phone === 'string' ? b.phone : ''
  if (!isValidPhone(raw)) return NextResponse.json({ error: 'Nombor tidak sah' }, { status: 400 })
  const admin = createAdminClient()
  const cfg = await getCodOtpConfig(admin)
  const r = await sendCodOtp(normalizePhone(raw)!, generateCode(), cfg)
  if (!r.ok) return NextResponse.json({ error: r.error ?? 'Gagal hantar' }, { status: 502 })
  return NextResponse.json({ ok: true, via: r.via, templateError: r.via === 'gateway' ? r.error ?? null : null })
}
