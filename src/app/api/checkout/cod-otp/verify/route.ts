export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { normalizePhone, isValidPhone } from '@/lib/phone'
import { verifyOtp } from '@/lib/support/otp'
import { rateLimitDb, clientIp } from '@/lib/rate-limit-db'
import { markCodVerified } from '@/lib/cod-otp'

// Sahkan kod OTP COD → nombor direkod dalam cod_verified_phones (diingati cod_otp_valid_days).
// Migration 194: pengguna log masuk yang telefon profilnya SAMA tetapi belum disahkan → phone_verified_at diset di sini
// juga (OTP yang sama membuktikan pemilikan nombor). Best-effort — tidak pernah gagalkan respons OTP.
export async function POST(req: Request) {
  if (!(await rateLimitDb(`codotpv:${clientIp(req)}`, 30, 60 * 60 * 1000))) {
    return NextResponse.json({ error: 'Terlalu banyak cubaan. Cuba lagi kemudian.' }, { status: 429 })
  }
  const body = await req.json().catch(() => ({})) as { phone?: unknown; code?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone : ''
  const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : ''
  if (!isValidPhone(raw) || !/^\d{6}$/.test(code)) return NextResponse.json({ error: 'Kod atau nombor tidak sah' }, { status: 400 })
  const phone = normalizePhone(raw)!
  const admin = createAdminClient()
  const ok = await verifyOtp(admin, phone, code)
  if (!ok) return NextResponse.json({ error: 'Kod salah atau sudah luput. Minta kod baharu.' }, { status: 400 })
  await markCodVerified(admin, phone, 'whatsapp', clientIp(req) || null)
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (user) {
      // Lajur belum wujud (194 belum jalan) → ralat → tiada apa diset (semua nombor dianggap disahkan).
      const { data: prof, error } = await admin.from('profiles').select('phone, phone_verified_at').eq('id', user.id).maybeSingle()
      if (!error && prof && !prof.phone_verified_at && normalizePhone(prof.phone) === phone) {
        await admin.from('profiles').update({ phone_verified_at: new Date().toISOString() })
          .eq('id', user.id).is('phone_verified_at', null)
      }
    }
  } catch (e) {
    console.error('[cod-otp/verify] tanda telefon profil disahkan gagal', e)
  }
  return NextResponse.json({ verified: true })
}
