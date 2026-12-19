export const dynamic = 'force-dynamic'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAppSettings } from '@/lib/app-settings'
import {
  AffiliatesClient, type AdminAffData, type AdminAffAttr, type AdminAffWithdrawal, type AdminAffRemoved,
  type AdminAffSummaryRow, type AdminAffTotals, type AdminAffCoupon,
} from './affiliates-client'

// Admin → Affiliate. Model produk-link (migration 139) + klik/tahan/RPC (migration 165).
// Tahan ralat: jadual/lajur migration 165 belum ada → senarai kosong, page tetap buka.
// 19 Dis 2026: kad statistik & lajur per-affiliate (Orders/Credited/Pending/Clicks 30d) dari RPC
// affiliate_admin_summary() (migration 191) — agregat SEMUA baris di DB, bukan sampel. RPC gagal (migration
// belum jalan) → kiraan JS lama dari sampel 1000 attribution / 300 pengeluaran, seperti sebelum ini.
// Senarai tab Commissions/Withdrawals kekal 1000/300 terkini; client tunjuk kapsyen "Showing latest N" bila penuh.
// 19 Dis 2026 (migration 192): kupon peribadi affiliate (promo_codes.affiliate_id) → lajur "Coupon"; tetapan kupon &
// payout berjadual (affiliate_coupon_* / affiliate_auto_payout / affiliate_payout_day). Pertanyaan promo_codes
// berasingan & toleran — lajur belum ada → peta kosong, page tetap buka.

const DAY = 86_400_000
const ATTR_LIMIT = 1000
const WD_LIMIT = 300
const num = (v: unknown) => Number(v) || 0

type SummaryRpcRow = {
  affiliate_id: string; orders_count: number | null; pending: number | string | null; credited: number | string | null
  reversed: number | string | null; clicks_30: number | null; wd_paid: number | string | null; wd_open: number | null
  last_order_at: string | null
}
type WdRow = {
  id: string; affiliate_id: string; amount: number | string; bank_name: string; bank_account: string; account_name: string
  status: string; admin_note: string | null; requested_at: string; processed_at: string | null
  processed_by?: string | null; paid_at?: string | null   // migration 190 — tiada bila lajur belum wujud
  affiliate: { full_name: string | null; email: string | null; phone: string | null } | null
}
type RemovedRow = {
  id: string; full_name: string | null; email: string | null; phone: string | null
  referral_code: string | null; affiliate_balance: number | string | null; affiliate_blocked_at: string
}
type CouponRow = { code: string; active: boolean | null; uses_count: number | string | null; affiliate_id: string | null }

const WD_COLS = 'id, affiliate_id, amount, bank_name, bank_account, account_name, status, admin_note, requested_at, processed_at'
const WD_EMBED = 'affiliate:profiles!affiliate_withdrawals_affiliate_id_fkey(full_name, email, phone)'

async function getData(): Promise<AdminAffData> {
  const sb = createAdminClient()

  // Affiliate sahaja (17 Dis 2026: pelanggan daftar sendiri di /affiliate/join — seksyen "jadikan
  // pelanggan affiliate" & tab permohonan dibuang; senarai tidak lagi terkena had 1000 baris profil).
  const [profilesRes, wdRes, settings, attrRes, summaryRes, removedRes, couponRes] = await Promise.all([
    sb.from('profiles')
      .select('id, full_name, email, phone, is_affiliate, affiliate_balance, referral_code, created_at')
      .eq('is_affiliate', true)
      .order('created_at', { ascending: false }),
    // processed_by / paid_at (migration 190) dipilih eksplisit; lajur belum ada → ralat → tanya semula tanpanya (pusingan 2)
    sb.from('affiliate_withdrawals')
      .select(`${WD_COLS}, processed_by, paid_at, ${WD_EMBED}`)
      .order('requested_at', { ascending: false })
      .limit(WD_LIMIT),
    getAppSettings(),
    sb.from('affiliate_attributions')
      .select('*, affiliate:profiles!affiliate_attributions_affiliate_id_fkey(full_name, email), product:products(name, slug)')
      .order('created_at', { ascending: false })
      .limit(ATTR_LIMIT),
    // Agregat semua baris (migration 191): satu baris setiap profil is_affiliate ATAU affiliate_blocked_at not null.
    sb.rpc('affiliate_admin_summary'),
    // Affiliate yang dibuang (Remove → affiliate_blocked_at, migration 190); lajur belum ada → ralat → senarai kosong.
    sb.from('profiles')
      .select('id, full_name, email, phone, referral_code, affiliate_balance, affiliate_blocked_at')
      .eq('is_affiliate', false)
      .not('affiliate_blocked_at', 'is', null)
      .order('affiliate_blocked_at', { ascending: false }),
    // Kupon peribadi affiliate (migration 192, satu per affiliate); lajur affiliate_id belum ada → ralat → peta kosong.
    sb.from('promo_codes')
      .select('code, active, uses_count, affiliate_id')
      .not('affiliate_id', 'is', null),
  ])

  const summaryOk = !summaryRes.error && Array.isArray(summaryRes.data)

  // Pusingan 2 — hanya bila perlu: (a) pengeluaran tanpa lajur 190, (b) klik 30 hari untuk fallback JS.
  const [wdRetry, clicksRes] = await Promise.all([
    wdRes.error
      ? sb.from('affiliate_withdrawals').select(`*, ${WD_EMBED}`).order('requested_at', { ascending: false }).limit(WD_LIMIT)
      : null,
    summaryOk
      ? null
      : sb.from('affiliate_clicks').select('affiliate_id, created_at').gte('created_at', new Date(Date.now() - 30 * DAY).toISOString()).limit(20000),
  ])
  const wdRows = ((wdRes.error ? wdRetry?.data : wdRes.data) ?? []) as WdRow[]

  // processed_by → nama admin (profiles.full_name), pertanyaan berasingan tanpa embed.
  const adminIds = [...new Set(wdRows.map(w => w.processed_by).filter((v): v is string => typeof v === 'string' && v.length > 0))]
  const adminName: Record<string, string | null> = {}
  if (adminIds.length) {
    const r = await sb.from('profiles').select('id, full_name').in('id', adminIds)
    for (const p of (r.data ?? []) as { id: string; full_name: string | null }[]) adminName[p.id] = p.full_name
  }
  const withdrawals: AdminAffWithdrawal[] = wdRows.map(w => ({
    id: w.id, affiliate_id: w.affiliate_id, amount: num(w.amount),
    bank_name: w.bank_name, bank_account: w.bank_account, account_name: w.account_name,
    status: w.status, admin_note: w.admin_note ?? null, requested_at: w.requested_at, processed_at: w.processed_at ?? null,
    processed_by: w.processed_by ?? null, paid_at: w.paid_at ?? null,
    processed_by_name: w.processed_by ? (adminName[w.processed_by] ?? null) : null,
    affiliate: w.affiliate ?? null,
  }))

  // Fallback JS (RPC gagal): klik 30 hari dari sampel 20000 — kosong bila RPC berjaya (client guna summary).
  const clicks30ByAff: Record<string, number> = {}
  for (const c of (clicksRes?.data ?? []) as { affiliate_id: string }[]) clicks30ByAff[c.affiliate_id] = (clicks30ByAff[c.affiliate_id] ?? 0) + 1

  let summary: Record<string, AdminAffSummaryRow> | null = null
  let totals: AdminAffTotals | null = null
  if (summaryOk) {
    summary = {}
    totals = { pending: 0, credited: 0, wdPaid: 0, wdOpen: 0 }
    for (const r of summaryRes.data as SummaryRpcRow[]) {
      const row: AdminAffSummaryRow = {
        orders: num(r.orders_count), pending: num(r.pending), credited: num(r.credited), reversed: num(r.reversed),
        clicks30: num(r.clicks_30), wdPaid: num(r.wd_paid), wdOpen: num(r.wd_open), lastOrderAt: r.last_order_at ?? null,
      }
      summary[r.affiliate_id] = row
      totals.pending += row.pending; totals.credited += row.credited; totals.wdPaid += row.wdPaid; totals.wdOpen += row.wdOpen
    }
  }

  const removed: AdminAffRemoved[] = removedRes.error ? [] : ((removedRes.data ?? []) as RemovedRow[]).map(p => ({
    id: p.id, full_name: p.full_name ?? null, email: p.email ?? null, phone: p.phone ?? null,
    referral_code: p.referral_code ?? null, affiliate_balance: num(p.affiliate_balance), affiliate_blocked_at: p.affiliate_blocked_at,
  }))

  // affiliate_id → kupon peribadi (indeks unik separa: paling banyak satu setiap affiliate).
  const coupons: Record<string, AdminAffCoupon> = {}
  if (!couponRes.error) {
    for (const c of (couponRes.data ?? []) as CouponRow[]) {
      if (c.affiliate_id && c.code) coupons[c.affiliate_id] = { code: c.code, active: c.active !== false, uses: num(c.uses_count) }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const attributions: AdminAffAttr[] = ((attrRes.data ?? []) as any[]).map(a => ({
    id: a.id,
    affiliateId: a.affiliate_id,
    affiliateName: a.affiliate?.full_name ?? null,
    affiliateEmail: a.affiliate?.email ?? null,
    source: a.order_source === 'lp_guest' ? 'lp_guest' : 'order',
    orderId: a.order_id,
    orderNumber: a.order_number ?? null,
    lpSlug: a.lp_slug ?? null,
    productName: a.product?.name ?? '—',
    gross: num(a.line_gross ?? a.line_subtotal),
    net: num(a.line_subtotal),
    rate: num(a.rate),
    amount: num(a.amount),
    status: a.status === 'credited' ? 'credited' : a.status === 'reversed' ? 'reversed' : 'pending',
    createdAt: a.created_at,
    clickedAt: a.clicked_at ?? null,
    creditAfter: a.credit_after ?? null,
    creditedAt: a.credited_at ?? null,
    reversedReason: a.reversed_reason ?? null,
  }))

  const int = (key: string, dflt: number) => { const n = parseInt(settings[key] ?? '', 10); return Number.isFinite(n) ? n : dflt }
  const dec = (key: string, dflt: number) => { const n = parseFloat(settings[key] ?? ''); return Number.isFinite(n) ? n : dflt }
  // Hari payout '0' (Ahad) … '6' (Sabtu); nilai luar julat / tiada → Isnin.
  const payoutDayRaw = settings['affiliate_payout_day'] ?? ''
  const payoutDay = /^[0-6]$/.test(payoutDayRaw) ? payoutDayRaw : '1'

  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    profiles: (profilesRes.data ?? []) as any[],
    withdrawals,
    attributions,
    clicks30ByAff,
    removed,
    coupons,
    summary,
    totals,
    attributionsCapped: attributions.length >= ATTR_LIMIT,
    withdrawalsCapped: withdrawals.length >= WD_LIMIT,
    settings: {
      holdDays: int('affiliate_hold_days', 7),
      windowDays: int('affiliate_window_days', 30),
      minWithdraw: num(settings['affiliate_min_withdraw']) || 10,
      clawbackDays: int('affiliate_clawback_days', 30),   // 0 = always deduct (migration 189)
      notifyWa: settings['affiliate_notify_wa'] === 'on',
      // migration 192 — kupon affiliate (tiada kunci = hidup) & payout berjadual (tiada kunci = mati)
      couponEnabled: settings['affiliate_coupon_enabled'] !== 'off',
      couponPct: int('affiliate_coupon_pct', 5),
      couponMinOrder: dec('affiliate_coupon_min_order', 0),
      autoPayout: settings['affiliate_auto_payout'] === 'on',
      payoutDay,
    },
  }
}

export default async function AdminAffiliatesPage() {
  const data = await getData()
  return <AffiliatesClient data={data} />
}
