import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { rateLimitDb } from '@/lib/rate-limit-db'
import { safeClientIp } from '@/lib/order-guard'
import { normalizeAffCode, normalizeAffSource } from '@/lib/affiliate-attribution'

// POST /api/affiliate/click — rekod klik pautan affiliate (?aff=KOD) di pelayan.
// Pulangkan { id } yang klien simpan & hantar bersama order → pelayan sahkan tetingkap
// 30 hari ikut masa klik DI SINI (bukan localStorage). Juga asas kiraan klik & kadar
// tukaran di dashboard affiliate. Best-effort: ralat → { ok:false } senyap, tak sekat page.
// Migration 165; + sumber klik (src / hos perujuk / peranti) migration 188.

const SCOPE_RE = /^(\*|lp:[a-z0-9-]{1,100}|[a-z0-9-]{1,100})$/
const HOST_RE = /^[a-z0-9.-]{1,100}$/

export async function POST(request: Request) {
  const ip = safeClientIp(request)
  if (!(await rateLimitDb('affc:' + (ip ?? 'unknown'), 30, 60_000)))
    return NextResponse.json({ ok: false }, { status: 429 })

  const body = await request.json().catch(() => ({}))
  const code = normalizeAffCode(body?.code)
  if (!code) return NextResponse.json({ ok: false, error: 'Kod tidak sah' }, { status: 400 })
  const scope: string = typeof body?.scope === 'string' && SCOPE_RE.test(body.scope) ? body.scope : '*'
  const path: string | null = typeof body?.path === 'string' ? body.path.slice(0, 200) : null

  // Sumber klik (migration 188): saluran ?src= + hos perujuk (bukan hos kita sendiri) + peranti.
  const source = normalizeAffSource(body?.src)
  let referrer: string | null = null
  if (typeof body?.ref === 'string') {
    const h = body.ref.trim().toLowerCase().replace(/^www\./, '').slice(0, 100)
    const own = (() => { try { return new URL(request.url).hostname.toLowerCase() } catch { return '' } })()
    if (HOST_RE.test(h) && h !== own && !h.endsWith('.syababfresh.my') && h !== 'syababfresh.my') referrer = h
  }
  const user_agent = (request.headers.get('user-agent') ?? '').slice(0, 200) || null
  const device = user_agent ? (/iphone|ipad|ipod|android|mobile/i.test(user_agent) ? 'mobile' : 'desktop') : null

  const sb = createAdminClient()
  const { data: aff } = await sb
    .from('profiles')
    .select('id')
    .eq('referral_code', code)
    .eq('is_affiliate', true)
    .maybeSingle()
  if (!aff) return NextResponse.json({ ok: false, error: 'Kod tidak aktif' }, { status: 404 })

  let product_id: string | null = null
  let lp_slug: string | null = null
  if (scope.startsWith('lp:')) {
    lp_slug = scope.slice(3)
  } else if (scope !== '*') {
    const { data: p } = await sb.from('products').select('id').eq('slug', scope).maybeSingle()
    product_id = p?.id ?? null
  }

  // Hash IP (bukan IP mentah) — cukup untuk nyahgandakan refresh, tak simpan data peribadi.
  const ip_hash = ip
    ? createHash('sha256').update(`${ip}|${process.env.CRON_SECRET ?? 'sf-aff'}`).digest('hex').slice(0, 32)
    : null

  if (ip_hash) {
    const since = new Date(Date.now() - 10 * 60_000).toISOString()
    const { data: dup } = await sb
      .from('affiliate_clicks')
      .select('id')
      .eq('affiliate_id', aff.id)
      .eq('ip_hash', ip_hash)
      .eq('scope', scope)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (dup?.id) return NextResponse.json({ ok: true, id: dup.id, dedupe: true })
  }

  const base = { affiliate_id: aff.id, code, scope, path, product_id, lp_slug, ip_hash, user_agent }
  let ins = await sb.from('affiliate_clicks').insert({ ...base, source, referrer, device }).select('id').single()
  // Migration 188 belum dijalankan (lajur sumber tiada) → simpan tanpa lajur itu supaya klik tak hilang.
  if (ins.error && (ins.error.code === '42703' || ins.error.code === 'PGRST204')) {
    ins = await sb.from('affiliate_clicks').insert(base).select('id').single()
  }
  if (ins.error || !ins.data) return NextResponse.json({ ok: false }, { status: 200 })
  return NextResponse.json({ ok: true, id: ins.data.id })
}
