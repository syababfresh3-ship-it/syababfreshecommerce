export const dynamic = 'force-dynamic'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAppSettings } from '@/lib/app-settings'
import { StoreLayout } from '@/components/layout/store-layout'
import { redirect } from 'next/navigation'
import { lpPublicUrl } from '@/lib/lp-host'
import { SHOP_ORIGIN } from '@/lib/kurma-host'
import { affSourceLabel, inferClickSource } from '@/lib/affiliate-attribution'
import { isSoldOut } from '@/lib/search'
import { AffiliateDashboard, type AffDashboardData, type AffAttrRow, type AffWithdrawal, type AffCoupon, type AffPayoutDetails } from './affiliate-dashboard'

// Dashboard affiliate — model produk-link (migration 139) + klik/tahan/RPC (migration 165).
// Semua kiraan di sini (service role, RLS dipintas dengan sengaja — data ditapis ikut user.id).
// Tahan ralat: jadual/lajur migration 165 belum ada → senarai kosong, page tetap buka.
// Jumlah (baki, statistik 30 hari, bulan, per produk, sumber klik) dari RPC agregat SQL (migration 191) —
// bukan sampel 300 baris / 5000 klik. RPC gagal (migration belum jalan) → kiraan JS lama atas sampel penuh.

const DAY = 86_400_000
const num = (v: unknown) => Number(v) || 0
const round2 = (n: number) => Math.round(n * 100) / 100
const sum = (rows: { amount: number }[]) => round2(rows.reduce((s, r) => s + r.amount, 0))

// Awal bulan Malaysia (UTC+8) dalam ms epoch — konsisten di pelayan (UTC) & pelayar.
function klMonthStart(offsetMonths = 0): number {
  const kl = new Date(Date.now() + 8 * 3600_000)
  return Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth() + offsetMonths, 1) - 8 * 3600_000
}
function intSetting(s: Record<string, string>, key: string, dflt: number, min: number, max: number): number {
  const n = parseInt(s[key] ?? '', 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}
// Perpuluhan dibenarkan (cth. kupon 7.5%) — berbeza dengan intSetting.
function numSetting(s: Record<string, string>, key: string, dflt: number, min: number, max: number): number {
  const n = Number(s[key])
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
// n bulan terakhir sebagai 'YYYY-MM' ikut waktu Malaysia, terkini dahulu — pautan muat turun penyata CSV.
function klMonths(nowMs: number, n: number): string[] {
  const kl = new Date(nowMs + 8 * 3600_000)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth() - i, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

type Loaded = { ok: true; data: AffDashboardData } | { ok: false; reason: 'login' | 'not_affiliate' }

async function getAffiliateData(): Promise<Loaded> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, reason: 'login' }

  const db = createAdminClient()
  const now = Date.now()
  const since90 = new Date(now - 90 * DAY).toISOString()

  // Klik: 20 terkini sahaja untuk senarai "Recent clicks" bila RPC 191 berjaya; sampel 5000 hanya untuk kiraan JS lama.
  const CLICK_COLS = 'id, scope, product_id, lp_slug, created_at, source, referrer, device'
  const CLICK_COLS_LEGACY = 'id, scope, product_id, lp_slug, created_at'   // sebelum migration 188
  const clicksQ = (cols: string, limit: number) =>
    db.from('affiliate_clicks').select(cols).eq('affiliate_id', user.id).gte('created_at', since90).order('created_at', { ascending: false }).limit(limit)

  const [profileRes, settings, attrRes, wdRes, prodRes, lpRes, clickRes, lpClickRes, sumRes, prodAggRes, srcRes, couponRes, payoutRes] = await Promise.all([
    db.from('profiles').select('full_name, is_affiliate, affiliate_balance, referral_code').eq('id', user.id).single(),
    getAppSettings(),
    db.from('affiliate_attributions').select('*, product:products(name, slug)').eq('affiliate_id', user.id).order('created_at', { ascending: false }).limit(300),
    db.from('affiliate_withdrawals').select('id, amount, bank_name, bank_account, account_name, status, requested_at, processed_at, admin_note').eq('affiliate_id', user.id).order('requested_at', { ascending: false }),
    // + stok (varian aktif / view product_stock) supaya affiliate tahu produk mana habis — peraturan sama dengan kad kedai (isSoldOut).
    db.from('products').select('id, slug, name, affiliate_pct, image_url, price, product_variants(price, is_active, stock), product_stock(available_stock)').gt('affiliate_pct', 0).eq('is_active', true).eq('show_in_storefront', true).order('name'),
    db.from('landing_pages').select('slug, title, host').eq('is_active', true).order('updated_at', { ascending: false }).limit(40),
    clicksQ(CLICK_COLS, 20),
    // Klik LP 90 hari (lajur slug sahaja) — tiada RPC per-LP; sampel kecil ini ganti sampel 5000 penuh untuk jadual promo page.
    db.from('affiliate_clicks').select('lp_slug').eq('affiliate_id', user.id).gte('created_at', since90).not('lp_slug', 'is', null).limit(5000),
    // Agregat SQL (migration 191) — setiap satu tahan ralat; gagal → kiraan JS di bawah.
    db.rpc('affiliate_my_summary', { p_affiliate: user.id }),
    db.rpc('affiliate_my_products', { p_affiliate: user.id }),
    db.rpc('affiliate_my_sources', { p_affiliate: user.id, p_days: 30 }),
    // Migration 192 — dua query BERASINGAN & tahan ralat (lajur belum ada → error → null, page tetap buka).
    // Sengaja tidak digabung ke query profil utama di atas: kalau lajur affiliate_bank_* belum wujud, query itu gagal → "not_affiliate".
    db.from('promo_codes').select('code, value, min_order, active, uses_count').eq('affiliate_id', user.id).maybeSingle(),
    db.from('profiles').select('affiliate_bank_name, affiliate_bank_account, affiliate_account_name, affiliate_bank_updated_at').eq('id', user.id).maybeSingle(),
  ])

  type SummaryRow = { pending: unknown; credited: unknown; this_month: unknown; last_month: unknown; orders_30: unknown; clicks_30: unknown; clicks_90: unknown; wd_paid: unknown }
  type ProdAggRow = { product_id: string; clicks: unknown; orders: unknown; credited: unknown; pending: unknown }
  type SourceRow = { source: string; n: unknown }
  const summary: SummaryRow | null = sumRes.error ? null : ((Array.isArray(sumRes.data) ? sumRes.data[0] : sumRes.data) as SummaryRow | undefined) ?? null
  const prodAgg: ProdAggRow[] | null = prodAggRes.error ? null : ((prodAggRes.data ?? []) as ProdAggRow[])
  const srcAgg: SourceRow[] | null = srcRes.error ? null : ((srcRes.data ?? []) as SourceRow[])
  // Mana-mana RPC gagal → kiraan JS perlukan sampel 5000 klik (laluan lama, kekal sehingga migration 191 dijalankan).
  const rpcOk = summary !== null && prodAgg !== null && srcAgg !== null
  // Lajur sumber klik (migration 188) belum ada → baca semula tanpa lajur itu supaya statistik klik tak hilang.
  const clickRows = (clickRes.error || !rpcOk)
    ? (await clicksQ(clickRes.error ? CLICK_COLS_LEGACY : CLICK_COLS, rpcOk ? 20 : 5000)).data
    : clickRes.data

  const profile = profileRes.data
  if (!profile?.is_affiliate) return { ok: false, reason: 'not_affiliate' }

  // Kupon peribadi (promo_codes.affiliate_id, migration 192) — satu per affiliate; value = peratus.
  type CouponRow = { code: unknown; value: unknown; min_order: unknown; active: boolean | null; uses_count: unknown }
  const couponRow = couponRes.error ? null : (couponRes.data as CouponRow | null)
  const coupon: AffCoupon | null = couponRow
    ? { code: String(couponRow.code ?? ''), valuePct: num(couponRow.value), minOrder: num(couponRow.min_order), active: couponRow.active !== false, usesCount: num(couponRow.uses_count) }
    : null
  // Butiran bank tetap (profiles.affiliate_bank_*, migration 192) — lengkap tiga medan baru dikira "tersimpan".
  type PayoutRow = { affiliate_bank_name: string | null; affiliate_bank_account: string | null; affiliate_account_name: string | null; affiliate_bank_updated_at: string | null }
  const payoutRow = payoutRes.error ? null : (payoutRes.data as PayoutRow | null)
  const payout: AffPayoutDetails | null = payoutRow?.affiliate_bank_name && payoutRow.affiliate_bank_account && payoutRow.affiliate_account_name
    ? { bank_name: payoutRow.affiliate_bank_name, bank_account: payoutRow.affiliate_bank_account, account_name: payoutRow.affiliate_account_name, updated_at: payoutRow.affiliate_bank_updated_at ?? null }
    : null

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = (attrRes.data ?? []) as any[]
  const attributions: AffAttrRow[] = raw.map(a => ({
    id: a.id,
    source: a.order_source === 'lp_guest' ? 'lp_guest' : 'order',
    orderNumber: a.order_number ?? null,
    lpSlug: a.lp_slug ?? null,
    productId: a.product_id ?? null,
    productName: a.product?.name ?? 'Produk',
    productSlug: a.product?.slug ?? null,
    gross: num(a.line_gross ?? a.line_subtotal),
    net: num(a.line_subtotal),
    rate: num(a.rate),
    amount: num(a.amount),
    status: a.status === 'credited' ? 'credited' : a.status === 'reversed' ? 'reversed' : 'pending',
    createdAt: a.created_at,
    creditAfter: a.credit_after ?? null,
    creditedAt: a.credited_at ?? null,
    reversedAt: a.reversed_at ?? null,
    reversedReason: a.reversed_reason ?? null,
  }))
  const orderKey = new Map(raw.map(a => [a.id as string, `${a.order_source}:${a.order_id}`]))

  const live = attributions.filter(a => a.status !== 'reversed')
  const credited = attributions.filter(a => a.status === 'credited')
  const thisStart = klMonthStart(0)
  const lastStart = klMonthStart(-1)
  const tOf = (iso: string | null) => (iso ? new Date(iso).getTime() : 0)

  type ClickRow = { id: string; scope: string | null; product_id: string | null; lp_slug: string | null; created_at: string; source?: string | null; referrer?: string | null; device?: string | null }
  const clicks = (clickRows ?? []) as unknown as ClickRow[]
  const since30ms = now - 30 * DAY
  const distinctOrders = (rows: AffAttrRow[]) => new Set(rows.map(a => orderKey.get(a.id) ?? a.id)).size

  const withdrawals = (wdRes.data ?? []) as AffWithdrawal[]

  const aggById = new Map((prodAgg ?? []).map(r => [r.product_id, r]))
  type ProdRow = { id: string; slug: string; name: string; affiliate_pct: unknown; image_url: string | null; price: unknown
    product_variants?: { price: number; is_active?: boolean; stock?: number | null }[] | null; product_stock?: { available_stock: number | null }[] | null }
  const products = ((prodRes.data ?? []) as unknown as ProdRow[]).map(p => {
    const mine = live.filter(a => a.productId === p.id)
    const agg = aggById.get(p.id)
    const variants = (p.product_variants ?? []).filter(v => v.is_active !== false)
    const stockQty = variants.length
      ? variants.reduce((s, v) => s + Number(v.stock ?? 0), 0)
      : (p.product_stock?.length ? Number(p.product_stock[0].available_stock ?? 0) : null)   // null = stok tak dijejak
    // Harga: produk bervarian → harga varian aktif terendah + penanda "from" (dulu harga asas, cth RM15
    // walhal varian 24 botol RM259 — nota komisen di tab Links mengelirukan; cubaan 17 Dis 2026).
    const vPrices = variants.map(v => Number(v.price)).filter(n => n > 0)
    const inStock = !isSoldOut({ price: num(p.price), product_variants: p.product_variants ?? undefined, product_stock: p.product_stock ?? undefined })
    return {
      slug: p.slug, name: p.name, pct: num(p.affiliate_pct), imageUrl: p.image_url ?? null,
      price: vPrices.length ? Math.min(...vPrices) : num(p.price),
      priceFrom: vPrices.length > 1 && Math.min(...vPrices) !== Math.max(...vPrices),
      // RPC 191: klik/pesanan/komisen (credited + pending) per produk dari SQL; produk tanpa aktiviti → 0 seperti dulu.
      clicks: prodAgg ? num(agg?.clicks) : clicks.filter(c => c.product_id === p.id || c.scope === p.slug).length,
      orders: prodAgg ? num(agg?.orders) : distinctOrders(mine),
      amount: prodAgg ? round2(num(agg?.credited) + num(agg?.pending)) : sum(mine),
      inStock,
      // Kuantiti stok dalaman TIDAK dihantar ke pelayar — hanya boolean (≤5 = rendah).
      lowStock: inStock && stockQty != null && stockQty <= 5,
    }
  })
  // Klik LP: sampel slug-sahaja (RPC berjaya) atau sampel penuh (laluan lama).
  const lpClickRows = (rpcOk && !lpClickRes.error ? (lpClickRes.data ?? []) : clicks) as { lp_slug: string | null }[]
  const lps = (lpRes.data ?? []).map(l => {
    const mine = live.filter(a => a.lpSlug === l.slug)
    return {
      slug: l.slug as string, title: (l.title as string) || l.slug, url: lpPublicUrl(l.slug, l.host),
      clicks: lpClickRows.filter(c => c.lp_slug === l.slug).length,
      orders: distinctOrders(mine),
      amount: sum(mine),
    }
  })

  // Sumber klik (migration 188): saluran ?src= / hos perujuk / peranti → "dari mana klik datang".
  const prodNameById = new Map((prodRes.data ?? []).map(p => [p.id as string, p.name as string]))
  const lpTitleBySlug = new Map((lpRes.data ?? []).map(l => [l.slug as string, ((l.title as string) || l.slug) as string]))
  const targetOf = (c: ClickRow) =>
    c.lp_slug ? `Promo page: ${lpTitleBySlug.get(c.lp_slug) ?? c.lp_slug}`
    : c.product_id ? (prodNameById.get(c.product_id) ?? c.scope ?? 'Product')
    : c.scope && c.scope !== '*' ? c.scope : 'Store'
  const srcCounts = new Map<string, number>()
  if (srcAgg) {
    // RPC 191: coalesce(source, 'direct') ikut SQL — tiada tekaan dari hos perujuk.
    for (const r of srcAgg) srcCounts.set(r.source, num(r.n))
  } else {
    for (const c of clicks) {
      if (tOf(c.created_at) < since30ms) continue
      const k = inferClickSource(c.source, c.referrer)
      srcCounts.set(k, (srcCounts.get(k) ?? 0) + 1)
    }
  }
  const sources30 = [...srcCounts].map(([key, count]) => ({ key, label: affSourceLabel(key), count })).sort((a, b) => b.count - a.count)
  const recentClicks = clicks.slice(0, 20).map(c => ({
    id: c.id, at: c.created_at, target: targetOf(c),
    source: affSourceLabel(inferClickSource(c.source, c.referrer)), device: c.device ?? null,
  }))

  return {
    ok: true,
    data: {
      name: profile.full_name ?? null,
      code: String(profile.referral_code ?? ''),
      balance: num(profile.affiliate_balance),
      holdDays: intSetting(settings, 'affiliate_hold_days', 7, 0, 60),
      windowDays: intSetting(settings, 'affiliate_window_days', 30, 1, 365),
      minWithdraw: Math.max(1, Number(settings['affiliate_min_withdraw'] ?? 10) || 10),
      clawbackDays: intSetting(settings, 'affiliate_clawback_days', 30, 0, 365),   // 0 = no limit (migration 189)
      // Jumlah dari RPC 191 (semua baris) — fallback JS atas sampel 300/5000 bila RPC gagal.
      pendingTotal: summary ? round2(num(summary.pending)) : sum(attributions.filter(a => a.status === 'pending')),
      creditedTotal: summary ? round2(num(summary.credited)) : sum(credited),
      withdrawnPaid: summary ? round2(num(summary.wd_paid)) : round2(withdrawals.filter(w => w.status === 'paid').reduce((s, w) => s + num(w.amount), 0)),
      thisMonth: summary ? round2(num(summary.this_month)) : sum(credited.filter(a => tOf(a.creditedAt) >= thisStart)),
      lastMonth: summary ? round2(num(summary.last_month)) : sum(credited.filter(a => tOf(a.creditedAt) >= lastStart && tOf(a.creditedAt) < thisStart)),
      clicks30: summary ? num(summary.clicks_30) : clicks.filter(c => tOf(c.created_at) >= since30ms).length,
      orders30: summary ? num(summary.orders_30) : distinctOrders(live.filter(a => tOf(a.createdAt) >= since30ms)),
      hasPendingWithdrawal: withdrawals.some(w => w.status === 'pending' || w.status === 'approved'),
      attributions,
      withdrawals,
      products,
      lps,
      sources30,
      recentClicks,
      shopOrigin: SHOP_ORIGIN,
      nowMs: now,
      // Migration 192: kupon affiliate, butiran bank tetap, payout berjadual, penyata bulanan.
      coupon,
      couponEnabled: settings['affiliate_coupon_enabled'] !== 'off',
      couponPct: numSetting(settings, 'affiliate_coupon_pct', 5, 0.01, 100),
      couponMinOrder: numSetting(settings, 'affiliate_coupon_min_order', 0, 0, 1_000_000),
      payout,
      autoPayout: { enabled: settings['affiliate_auto_payout'] === 'on', dayLabel: DAY_NAMES[intSetting(settings, 'affiliate_payout_day', 1, 0, 6)] },
      statementMonths: klMonths(now, 6),
    },
  }
}

export default async function AffiliatePage() {
  const res = await getAffiliateData()
  // Bukan affiliate → page sertai /affiliate/join (dulu /loyalty — pelanggan tak jumpa program ini).
  if (!res.ok) redirect(res.reason === 'login' ? '/login?redirect=/affiliate' : '/affiliate/join')
  return (
    <StoreLayout>
      <AffiliateDashboard data={res.data} />
    </StoreLayout>
  )
}
