import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { rateLimitDb } from '@/lib/rate-limit-db'
import { safeClientIp } from '@/lib/order-guard'
import { normalizeAffCode, normalizeAffSource } from '@/lib/affiliate-attribution'

// POST /api/affiliate/click — rekod klik pautan affiliate (?aff=KOD) di pelayan.
// Pulangkan { id } yang klien simpan & hantar bersama order → pelayan sahkan tetingkap
// 30 hari ikut masa klik DI SINI (bukan localStorage). Juga asas kiraan klik & kadar
// tukaran di dashboard affiliate. Best-effort: ralat → { ok:false } senyap, tak sekat page.
// Migration 165; + sumber klik (src / hos perujuk / peranti) migration 188.
//
// Pengerasan (19 Dis 2026):
//  • Skop disahkan terhadap DB — 'lp:<slug>' mesti wujud di landing_pages, <slug> produk mesti
//    wujud di products; selain itu disimpan sebagai '*' (jangan simpan rentetan sewenang-wenang).
//  • Had banjir per (affiliate, ip_hash): > 20 baris dalam 60 min → tiada insert, pulangkan id
//    terkini + capped:true (klien tetap dapat id klik). Nyahganda skop-sama 10 min dikekalkan.
//  • Kod tak dikenali / tak aktif → 200 { ok:true, id:null } (bukan 404) supaya respons tak
//    membezakan kod sah vs tak sah (enumerasi); klien simpan entri tanpa id klik.

const SCOPE_RE = /^(\*|lp:[a-z0-9-]{1,100}|[a-z0-9-]{1,100})$/
const HOST_RE = /^[a-z0-9.-]{1,100}$/
const DEDUPE_MS = 10 * 60_000        // skop sama + IP sama → id klik sedia ada
const FLOOD_WINDOW_MS = 60 * 60_000  // tetingkap had banjir per (affiliate, IP)
const FLOOD_CAP = 20                 // > 20 baris dalam tetingkap → jangan insert lagi

export async function POST(request: Request) {
  const ip = safeClientIp(request)
  if (!(await rateLimitDb('affc:' + (ip ?? 'unknown'), 30, 60_000)))
    return NextResponse.json({ ok: false }, { status: 429 })

  const body = await request.json().catch(() => ({}))
  const code = normalizeAffCode(body?.code)
  if (!code) return NextResponse.json({ ok: false, error: 'Kod tidak sah' }, { status: 400 })
  let scope: string = typeof body?.scope === 'string' && SCOPE_RE.test(body.scope) ? body.scope : '*'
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
  // Sama bentuk dengan kejayaan (200, ok:true) — hanya id null. Tiada klik direkod.
  if (!aff) return NextResponse.json({ ok: true, id: null })

  // Sahkan skop terhadap DB. Toleran: ralat pertanyaan dianggap "tak jumpa" → '*' (klik tak hilang).
  let product_id: string | null = null
  let lp_slug: string | null = null
  if (scope.startsWith('lp:')) {
    const slug = scope.slice(3)
    const { data: lp, error } = await sb.from('landing_pages').select('id').eq('slug', slug).maybeSingle()
    if (!error && lp?.id) lp_slug = slug
    else scope = '*'
  } else if (scope !== '*') {
    const { data: p, error } = await sb.from('products').select('id').eq('slug', scope).maybeSingle()
    if (!error && p?.id) product_id = p.id
    else scope = '*'
  }

  // Hash IP (bukan IP mentah) — cukup untuk nyahgandakan refresh, tak simpan data peribadi.
  const ip_hash = ip
    ? createHash('sha256').update(`${ip}|${process.env.CRON_SECRET ?? 'sf-aff'}`).digest('hex').slice(0, 32)
    : null

  if (ip_hash) {
    // Satu bacaan untuk dua pengawal (jimat IO DB): baris (affiliate, IP) 60 min terkini, had CAP+1.
    //  (a) nyahganda: baris skop sama dalam 10 min → pulangkan id itu (refresh tak digandakan)
    //  (b) had banjir: > CAP baris dalam 60 min → jangan insert, pulangkan id terkini + capped
    // Bila ≤ CAP baris dipulangkan, itu SEMUA baris tetingkap → semakan (a) lengkap.
    const now = Date.now()
    const { data: recent } = await sb
      .from('affiliate_clicks')
      .select('id, scope, created_at')
      .eq('affiliate_id', aff.id)
      .eq('ip_hash', ip_hash)
      .gte('created_at', new Date(now - FLOOD_WINDOW_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(FLOOD_CAP + 1)
    const rows = recent ?? []
    const dup = rows.find(r => r.scope === scope && new Date(r.created_at).getTime() >= now - DEDUPE_MS)
    if (dup?.id) return NextResponse.json({ ok: true, id: dup.id, dedupe: true })
    if (rows.length > FLOOD_CAP && rows[0]?.id) return NextResponse.json({ ok: true, id: rows[0].id, capped: true })
  }

  const base = { affiliate_id: aff.id, code, scope, path, product_id, lp_slug, ip_hash, user_agent }
  let ins = await sb.from('affiliate_clicks').insert({ ...base, source, referrer, device }).select('id').single()
  // Migration 188 belum dijalankan (lajur sumber tiada) → simpan tanpa lajur itu supaya klik tak hilang.
  if (ins.error && (ins.error.code === '42703' || ins.error.code === 'PGRST204')) {
    ins = await sb.from('affiliate_clicks').insert(base).select('id').single()
  }
  if (ins.error || !ins.data) return NextResponse.json({ ok: false }, { status: 200 })

  // Atribusi ikut AKAUN (migration 192): pelanggan log masuk → simpan klik terakhir pada profil, supaya order di
  // peranti lain dalam tetingkap tetap dikira (stamp: kupon > pautan > akaun). Bukan diri sendiri. Best-effort.
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (user && user.id !== aff.id) {
      await sb.from('profiles').update({ aff_code: code, aff_at: new Date().toISOString(), aff_click: ins.data.id, aff_src: source ?? null }).eq('id', user.id)
    }
  } catch { /* lajur belum wujud / tiada sesi */ }
  return NextResponse.json({ ok: true, id: ins.data.id })
}
