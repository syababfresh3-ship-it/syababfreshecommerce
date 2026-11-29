export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizePhone, isValidPhone } from '@/lib/phone'
import { checkRateLimit, issueOtp } from '@/lib/support/otp'
import { rateLimitDb, clientIp } from '@/lib/rate-limit-db'
import { getCodOtpConfig, isCodVerified, sendCodOtp, codOtpOn, type CodOtpScope } from '@/lib/cod-otp'
import { isCodBlocked, COD_BLOCKED_MSG } from '@/lib/cod-block'
const scopeOf = (v: string | null): CodOtpScope => (v === 'lp' ? 'lp' : 'store')

// OTP COD (migration 173). GET ?phone= → { enabled, verified } (UI tahu perlu sahkan atau tidak).
// POST { phone } → hantar kod (had: 10/IP/jam + had per nombor lib/support/otp). Nombor yang sudah sah → { verified: true } tanpa hantar.

export async function GET(req: Request) {
  const admin = createAdminClient()
  const cfg = await getCodOtpConfig(admin)
  const sp = new URL(req.url).searchParams
  const on = codOtpOn(cfg, scopeOf(sp.get('scope')))
  const phone = normalizePhone(sp.get('phone'))
  const [verified, blk] = await Promise.all([on && phone ? isCodVerified(admin, phone, cfg) : Promise.resolve(false), phone ? isCodBlocked(admin, { phone }) : Promise.resolve({ blocked: false })])
  return NextResponse.json({ enabled: on, verified, blocked: blk.blocked })
}

export async function POST(req: Request) {
  if (!(await rateLimitDb(`codotp:${clientIp(req)}`, 10, 60 * 60 * 1000))) {
    return NextResponse.json({ error: 'Terlalu banyak permintaan. Cuba lagi kemudian.' }, { status: 429 })
  }
  const body = await req.json().catch(() => ({})) as { phone?: unknown; scope?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone : ''
  if (!isValidPhone(raw)) return NextResponse.json({ error: 'Nombor telefon Malaysia tidak sah' }, { status: 400 })
  const phone = normalizePhone(raw)!
  const admin = createAdminClient()
  if ((await isCodBlocked(admin, { phone })).blocked) return NextResponse.json({ error: COD_BLOCKED_MSG, code: 'COD_BLOCKED', blocked: true }, { status: 403 })
  const cfg = await getCodOtpConfig(admin)
  if (!codOtpOn(cfg, scopeOf(typeof body.scope === 'string' ? body.scope : null))) return NextResponse.json({ enabled: false, verified: true })
  if (await isCodVerified(admin, phone, cfg)) return NextResponse.json({ enabled: true, verified: true })
  const rl = await checkRateLimit(admin, phone)
  if (!rl.ok) return NextResponse.json({ error: rl.error }, { status: 429 })
  const code = await issueOtp(admin, phone)
  const sent = await sendCodOtp(phone, code, cfg)
  if (!sent.ok) {
    console.error('[cod-otp] hantar gagal', sent.error)
    return NextResponse.json({ error: 'Kod tidak dapat dihantar ke WhatsApp. Cuba lagi atau pilih kaedah bayaran lain.' }, { status: 502 })
  }
  return NextResponse.json({ enabled: true, verified: false, sent: true, via: sent.via })
}
