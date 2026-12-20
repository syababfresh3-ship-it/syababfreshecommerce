export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizePhone, isValidMyMobile } from '@/lib/phone'
import { checkRateLimit, issueOtp, verifyOtp } from '@/lib/support/otp'
import { rateLimitDb, clientIp } from '@/lib/rate-limit-db'
import { getCodOtpConfig, sendCodOtp, markCodVerified } from '@/lib/cod-otp'
import { getProfilePhoneStatus } from '@/lib/lp-loyalty'
import { isMissingColumnError } from '@/lib/promo-rules'

// POST /api/profile/phone — tukar nombor telefon profil dengan OTP WhatsApp (migration 193).
// Audit keselamatan 20 Dis 2026: profiles.phone dulu boleh ditukar bebas oleh pelanggan → tuntut mata POS
// orang lain (trigger loyalty_claim_pending) & lihat pesanan LP mereka. Kini lajur dikunci untuk JWT; satu-satunya
// laluan ialah di sini: { action:'send', phone } hantar kod ke nombor BAHARU, { action:'verify', phone, code }
// sahkan kod lalu simpan (service_role). Kod & had per nombor kongsi lib/support/otp (sama dengan OTP COD).
// Migration 194: verify juga set profiles.phone_verified_at. Nombor SEMASA yang belum disahkan boleh disahkan melalui
// laluan sama (send/verify dengan nombor sendiri); hanya nombor sama + sudah disahkan dipulangkan { unchanged }.
// Lajur belum wujud (194 belum jalan) → semua nombor dianggap disahkan & simpan tanpa lajur itu (kelakuan lama).

export async function POST(req: Request) {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sila log masuk semula.' }, { status: 401 })

  const body = await req.json().catch(() => ({})) as { action?: unknown; phone?: unknown; code?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone : ''
  if (!isValidMyMobile(raw)) return NextResponse.json({ error: 'Masukkan nombor telefon bimbit Malaysia yang sah.' }, { status: 400 })
  const phone = normalizePhone(raw)
  const admin = createAdminClient()

  const prof = await getProfilePhoneStatus(admin, user.id)
  if (normalizePhone(prof?.phone) === phone && prof?.verified) return NextResponse.json({ ok: true, unchanged: true, phone })

  if (body.action === 'send') {
    const ip = clientIp(req) || 'unknown'
    if (!(await rateLimitDb(`pphone:${user.id}`, 5, 60 * 60 * 1000)) || !(await rateLimitDb(`pphone-ip:${ip}`, 10, 60 * 60 * 1000))) {
      return NextResponse.json({ error: 'Terlalu banyak permintaan. Cuba lagi sejam kemudian.' }, { status: 429 })
    }
    const rl = await checkRateLimit(admin, phone)
    if (!rl.ok) return NextResponse.json({ error: rl.error }, { status: 429 })
    const code = await issueOtp(admin, phone)
    const sent = await sendCodOtp(phone, code, await getCodOtpConfig(admin))
    if (!sent.ok) {
      console.error('[profile-phone] hantar gagal', sent.error)
      return NextResponse.json({ error: 'Kod tidak dapat dihantar ke WhatsApp nombor itu. Cuba lagi kemudian.' }, { status: 502 })
    }
    return NextResponse.json({ ok: true, sent: true })
  }

  if (body.action === 'verify') {
    if (!(await rateLimitDb(`pphonev:${user.id}`, 10, 60 * 60 * 1000))) {
      return NextResponse.json({ error: 'Terlalu banyak cubaan. Cuba lagi kemudian.' }, { status: 429 })
    }
    const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : ''
    if (!/^\d{6}$/.test(code)) return NextResponse.json({ error: 'Masukkan kod 6 digit.' }, { status: 400 })
    if (!(await verifyOtp(admin, phone, code))) return NextResponse.json({ error: 'Kod salah atau sudah luput. Minta kod baharu.' }, { status: 400 })
    // Telefon + phone_verified_at dalam SATU update (trigger 194 tarik status disahkan jika nombor berubah tanpanya).
    let { error } = await admin.from('profiles').update({ phone, phone_verified_at: new Date().toISOString() }).eq('id', user.id)
    if (error && isMissingColumnError(error)) ({ error } = await admin.from('profiles').update({ phone }).eq('id', user.id))
    if (error) return NextResponse.json({ error: 'Gagal simpan nombor. Cuba lagi.' }, { status: 500 })
    await markCodVerified(admin, phone, 'whatsapp', clientIp(req) || null).catch(() => {})
    return NextResponse.json({ ok: true, phone, verified: true })
  }

  return NextResponse.json({ error: 'Tindakan tidak sah.' }, { status: 400 })
}
