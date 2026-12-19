import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getAppSettings } from '@/lib/app-settings'

// /api/affiliate/coupon — kod kupon peribadi affiliate (migration 192: promo_codes.affiliate_id).
//
// Pelanggan taip kod ini di checkout → diskaun (kadar app_settings.affiliate_coupon_pct) + order
// dikreditkan kepada affiliate walau tanpa klik pautan (pelayar dalam-app TikTok/IG, silang peranti).
// Satu kupon per affiliate (indeks unik separa). Affiliate pilih kodnya sendiri (A-Z0-9, 4–12 aksara);
// disimpan HURUF BESAR — checkout mencari dengan .eq('code', code.trim().toUpperCase()).
//
//   GET    → { coupon: { code, value_pct, min_order, active, uses_count } | null }
//   POST   { code }           → cipta (200 { ok, coupon }); 400 invalid_code · 403 disabled · 409 exists|taken
//   PATCH  { active: boolean } → hidup/mati kupon sendiri; 404 none
//
// per_user_limit = 100: evaluatePromo (lib/promo-rules) hanya menolak bila priorUses >= limit, jadi pelanggan
// berulang boleh guna kod yang sama; null akan jatuh ke kelakuan lama "ahli sekali seorang" di /api/orders.
// Tetapan: affiliate_coupon_enabled ('on' bila tiada) · affiliate_coupon_pct ('5') · affiliate_coupon_min_order ('0').
// Migration 192 belum jalan → 503 { error: 'Feature not available yet', code: 'not_ready' }.

const CODE_RE = /^[A-Z0-9]{4,12}$/
// Perkataan yang mengelirukan pelanggan / bertembung dengan konvensyen dalaman — ditolak sebagai invalid_code.
const RESERVED = new Set(['ADMIN', 'STAFF', 'TEST', 'FREE', 'PROMO', 'VOUCHER', 'KUPON', 'COUPON', 'SYABAB', 'SYABABFRESH', 'KURMA', 'REFUND', 'NULL', 'NONE'])

type Coupon = { code: string; value_pct: number; min_order: number; active: boolean; uses_count: number }

function isNotReady(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  const c = err?.code ?? ''
  if (c === '42703' || c === 'PGRST204' || c === '42P01') return true
  return /affiliate_id/i.test(err?.message ?? '') && /column|schema cache/i.test(err?.message ?? '')
}
const notReady = () => NextResponse.json({ error: 'Feature not available yet', code: 'not_ready' }, { status: 503 })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toCoupon(row: any): Coupon {
  return {
    code: String(row.code ?? ''),
    value_pct: Number(row.value ?? 0),
    min_order: Number(row.min_order ?? 0),
    active: row.active !== false,
    uses_count: Number(row.uses_count ?? 0),
  }
}

async function requireAffiliate() {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return { user: null, sb: null, deny: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const sb = createAdminClient()
  // affiliate_blocked_at (190) mungkin belum wujud → baca semula tanpa lajur itu.
  const first = await sb.from('profiles').select('is_affiliate, affiliate_blocked_at').eq('id', user.id).maybeSingle()
  const prof: { is_affiliate?: boolean | null; affiliate_blocked_at?: string | null } | null =
    first.error ? (await sb.from('profiles').select('is_affiliate').eq('id', user.id).maybeSingle()).data : first.data
  if (!prof?.is_affiliate || prof?.affiliate_blocked_at) {
    return { user: null, sb: null, deny: NextResponse.json({ error: 'This account is not an affiliate', code: 'not_affiliate' }, { status: 403 }) }
  }
  return { user, sb, deny: null }
}

const COLS = 'id, code, value, min_order, active, uses_count'

export async function GET() {
  try {
    const { user, sb, deny } = await requireAffiliate()
    if (deny) return deny
    const { data, error } = await sb!.from('promo_codes').select(COLS).eq('affiliate_id', user!.id).maybeSingle()
    if (error) return isNotReady(error) ? notReady() : NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ coupon: data ? toCoupon(data) : null })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const { user, sb, deny } = await requireAffiliate()
    if (deny) return deny

    const settings = await getAppSettings()
    if (settings['affiliate_coupon_enabled'] === 'off') {
      return NextResponse.json({ error: 'Affiliate coupons are currently disabled', code: 'disabled' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({} as Record<string, unknown>))
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''
    if (!CODE_RE.test(code)) {
      return NextResponse.json({ error: 'Use 4 to 12 letters or numbers only (A-Z, 0-9)', code: 'invalid_code' }, { status: 400 })
    }
    if (RESERVED.has(code)) {
      return NextResponse.json({ error: 'This code is reserved. Please choose another one', code: 'invalid_code' }, { status: 400 })
    }

    // Satu kupon per affiliate.
    const { data: mine, error: mineErr } = await sb!.from('promo_codes').select(COLS).eq('affiliate_id', user!.id).maybeSingle()
    if (mineErr) return isNotReady(mineErr) ? notReady() : NextResponse.json({ error: mineErr.message }, { status: 500 })
    if (mine) return NextResponse.json({ error: 'You already have a coupon code', code: 'exists', coupon: toCoupon(mine) }, { status: 409 })

    // Kod mesti unik tanpa mengira huruf (kod tiada % / _ jadi ilike = padanan tepat).
    const { data: clash, error: clashErr } = await sb!.from('promo_codes').select('id').ilike('code', code).limit(1).maybeSingle()
    if (clashErr) return NextResponse.json({ error: clashErr.message }, { status: 500 })
    if (clash) return NextResponse.json({ error: 'This code is already taken. Please choose another one', code: 'taken' }, { status: 409 })

    const pctRaw = parseFloat(settings['affiliate_coupon_pct'] ?? '5')
    const pct = Number.isFinite(pctRaw) && pctRaw > 0 && pctRaw <= 100 ? Math.round(pctRaw * 100) / 100 : 5
    const minRaw = parseFloat(settings['affiliate_coupon_min_order'] ?? '0')
    const minOrder = Number.isFinite(minRaw) && minRaw >= 0 ? Math.round(minRaw * 100) / 100 : 0

    const { data: created, error: insErr } = await sb!.from('promo_codes').insert({
      code,
      type: 'percentage',
      value: pct,
      min_order: minOrder,
      max_uses: null,
      uses_count: 0,
      active: true,
      affiliate_id: user!.id,
      per_user_limit: 100,
    }).select(COLS).single()
    if (insErr) {
      if (isNotReady(insErr)) return notReady()
      if (insErr.code === '23505') {
        // Perlumbaan: indeks unik separa affiliate_id → exists; unik code → taken.
        const onAffiliate = /affiliate/i.test(insErr.message ?? '')
        const { data: again } = onAffiliate ? await sb!.from('promo_codes').select(COLS).eq('affiliate_id', user!.id).maybeSingle() : { data: null }
        return onAffiliate
          ? NextResponse.json({ error: 'You already have a coupon code', code: 'exists', coupon: again ? toCoupon(again) : null }, { status: 409 })
          : NextResponse.json({ error: 'This code is already taken. Please choose another one', code: 'taken' }, { status: 409 })
      }
      return NextResponse.json({ error: insErr.message }, { status: 500 })
    }

    return NextResponse.json({ ok: true, coupon: toCoupon(created) })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const { user, sb, deny } = await requireAffiliate()
    if (deny) return deny

    const body = await request.json().catch(() => ({} as Record<string, unknown>))
    if (typeof body.active !== 'boolean') return NextResponse.json({ error: 'active must be boolean' }, { status: 400 })

    const { data, error } = await sb!.from('promo_codes').update({ active: body.active }).eq('affiliate_id', user!.id).select(COLS).maybeSingle()
    if (error) return isNotReady(error) ? notReady() : NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'You do not have a coupon code yet', code: 'none' }, { status: 404 })
    return NextResponse.json({ ok: true, coupon: toCoupon(data) })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
