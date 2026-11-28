export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizePhone, isValidPhone } from '@/lib/phone'
import { verifyOtp } from '@/lib/support/otp'
import { rateLimitDb, clientIp } from '@/lib/rate-limit-db'
import { markCodVerified } from '@/lib/cod-otp'

// Sahkan kod OTP COD → nombor direkod dalam cod_verified_phones (diingati cod_otp_valid_days).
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
  return NextResponse.json({ verified: true })
}
