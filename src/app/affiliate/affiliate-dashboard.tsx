'use client'

// Affiliate dashboard (customer-facing) — ENGLISH by owner's decision 17 Dec 2026 ("lebih mudah faham").
// Monochrome, lucide icons, no emoji. Answers one question in 5 seconds: "how much do I earn and when".
// All numbers are computed in page.tsx (service role); this component only renders + the withdrawal form.
// Migration 139 (product links) + 165 (clicks, 7-day hold, RPCs) + 188 (click source)
// + 192 (personal coupon code, saved payout details, scheduled payout, monthly CSV statement).
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  Wallet, Copy, Check, Share2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, MousePointerClick, ShoppingBag,
  Percent, CalendarDays, Link2, ClipboardList, BookOpen, Landmark, Megaphone, Search, PackageX, Ticket, Pencil, FileDown,
} from 'lucide-react'
import { AFF_SOURCES } from '@/lib/affiliate-attribution'

export type AffAttrRow = {
  id: string
  source: 'order' | 'lp_guest'
  orderNumber: string | null
  lpSlug: string | null
  productId: string | null
  productName: string
  productSlug: string | null
  gross: number
  net: number
  rate: number
  amount: number
  status: 'pending' | 'credited' | 'reversed'
  createdAt: string
  creditAfter: string | null
  creditedAt: string | null
  reversedAt: string | null
  reversedReason: string | null
}
export type AffWithdrawal = {
  id: string; amount: number; bank_name: string; bank_account: string; account_name: string
  status: string; requested_at: string; processed_at: string | null; admin_note: string | null
}
// inStock follows the storefront's own "Habis stok" rule (lib/search isSoldOut); lowStock = in stock but 5 or fewer left.
// Internal stock quantities never reach the browser — booleans only.
// price = lowest active variant price when the product has variants; priceFrom = variants differ in price ("from RMx").
export type AffLinkProduct = { slug: string; name: string; pct: number; imageUrl: string | null; price: number; priceFrom: boolean; clicks: number; orders: number; amount: number; inStock: boolean; lowStock: boolean }
export type AffLinkLp = { slug: string; title: string; url: string; clicks: number; orders: number; amount: number }
// Click source (migration 188): ?src= channel / referrer host → label; recent clicks with target & device.
export type AffClickSource = { key: string; label: string; count: number }
export type AffRecentClick = { id: string; at: string; target: string; source: string; device: string | null }
// Migration 192. Coupon = the affiliate's single personal promo code (promo_codes.affiliate_id); valuePct is a percent number.
// Same shape is produced from the API response ({ code, value_pct, min_order, active, uses_count }) by couponFromApi().
export type AffCoupon = { code: string; valuePct: number; minOrder: number; active: boolean; usesCount: number }
// Saved bank details on the profile (profiles.affiliate_bank_*). Field names match /api/affiliate/payout-details.
export type AffPayoutDetails = { bank_name: string; bank_account: string; account_name: string; updated_at: string | null }
export type AffDashboardData = {
  name: string | null
  code: string
  balance: number
  holdDays: number
  windowDays: number
  minWithdraw: number
  clawbackDays: number   // refund within N days of delivery deducts a credited commission; 0 = no limit
  pendingTotal: number
  creditedTotal: number
  withdrawnPaid: number
  thisMonth: number
  lastMonth: number
  clicks30: number
  orders30: number
  hasPendingWithdrawal: boolean
  attributions: AffAttrRow[]
  withdrawals: AffWithdrawal[]
  products: AffLinkProduct[]
  lps: AffLinkLp[]
  sources30: AffClickSource[]
  recentClicks: AffRecentClick[]
  shopOrigin: string
  nowMs: number
  // Migration 192 — all tolerant: null / defaults when the columns do not exist yet.
  coupon: AffCoupon | null
  couponEnabled: boolean          // app_settings.affiliate_coupon_enabled ('on' unless 'off')
  couponPct: number               // discount % a new coupon gives customers (affiliate_coupon_pct, default 5)
  couponMinOrder: number          // minimum order for the coupon (affiliate_coupon_min_order, default 0)
  payout: AffPayoutDetails | null
  autoPayout: { enabled: boolean; dayLabel: string }   // affiliate_auto_payout + affiliate_payout_day → "Monday"
  statementMonths: string[]       // last 6 months as 'YYYY-MM' (Malaysia time), most recent first
}

const BANKS = ['Maybank', 'CIMB', 'Public Bank', 'RHB', 'Hong Leong Bank', 'AmBank', 'Bank Islam', 'Bank Rakyat', 'BSN', 'Affin Bank', 'Alliance Bank', 'OCBC', 'Standard Chartered', 'HSBC', 'Agrobank', 'Bank Muamalat']
const WD_STATUS: Record<string, string> = { pending: 'Under review', approved: 'Approved · transfer in progress', paid: 'Paid', rejected: 'Rejected' }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
// Malaysia date (UTC+8) without relying on server/browser ICU — avoids hydration mismatch.
function dt(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = new Date(iso).getTime(); if (!Number.isFinite(t)) return '—'
  const d = new Date(t + 8 * 3600_000)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
// Date + time (Malaysia) for the recent-clicks list.
function dtm(iso: string): string {
  const t = new Date(iso).getTime(); if (!Number.isFinite(t)) return '—'
  const d = new Date(t + 8 * 3600_000)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

function statusOf(a: AffAttrRow, now: number): { label: string; cls: string } {
  if (a.status === 'credited') return { label: 'Credited', cls: 'text-gray-900' }
  if (a.status === 'reversed') return { label: a.reversedReason === 'refunded' || a.reversedReason === 'order_refunded' ? 'Refunded' : 'Cancelled', cls: 'text-gray-400' }
  if (a.creditAfter) {
    return new Date(a.creditAfter).getTime() > now
      ? { label: `On hold until ${dt(a.creditAfter)}`, cls: 'text-gray-600' }
      : { label: 'Crediting soon', cls: 'text-gray-600' }
  }
  return { label: 'Awaiting delivery', cls: 'text-gray-500' }
}

async function copyText(s: string) {
  try { await navigator.clipboard.writeText(s); return true } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok
  } catch { return false }
}

// ── Migration 192 helpers ──
const fmtPct = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
// 'YYYY-MM' → "Dec 2026" for the statement buttons.
function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return MONTHS[(m || 1) - 1] ? `${MONTHS[(m || 1) - 1]} ${y}` : ym
}
const maskAccount = (acct: string) => `••••${acct.slice(-4)}`
// Coupon as returned by /api/affiliate/coupon → the dashboard's AffCoupon shape.
function couponFromApi(c: unknown): AffCoupon | null {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  const code = String(o.code ?? '')
  if (!code) return null
  return { code, valuePct: Number(o.value_pct) || 0, minOrder: Number(o.min_order) || 0, active: o.active !== false, usesCount: Number(o.uses_count) || 0 }
}
// Bank fields for the withdrawal form, prefilled from saved payout details so the affiliate only types the amount.
const prefillOf = (p: AffPayoutDetails | null) => ({ bank_name: p?.bank_name ?? '', bank_account: p?.bank_account ?? '', account_name: p?.account_name ?? '' })
const COUPON_RE = /^[A-Z0-9]{4,12}$/
type ApiJson = { ok?: boolean; error?: string; code?: string; coupon?: unknown; bank_name?: string; bank_account?: string; account_name?: string; updated_at?: string | null }

type Tab = 'orders' | 'links' | 'withdrawals' | 'guide'

const PERF_SIZES = [10, 20, 50] as const
type PerfSize = typeof PERF_SIZES[number]

export function AffiliateDashboard({ data }: { data: AffDashboardData }) {
  // Link picker: in-stock first, then highest rate, so the default choice is something customers can actually buy.
  const linkProducts = [...data.products].sort((a, b) => Number(b.inStock) - Number(a.inStock) || b.pct - a.pct || a.name.localeCompare(b.name))
  const [tab, setTab] = useState<Tab>(data.attributions.length === 0 ? 'links' : 'orders')
  const [kind, setKind] = useState<'product' | 'lp' | 'store'>(data.products.length ? 'product' : data.lps.length ? 'lp' : 'store')
  const [prodSlug, setProdSlug] = useState(linkProducts[0]?.slug ?? '')
  // Performance table: search + page size (10/20/50) + page — every product now carries a rate, so the list is long.
  const [perfQuery, setPerfQuery] = useState('')
  const [perfSize, setPerfSize] = useState<PerfSize>(10)
  const [perfPage, setPerfPage] = useState(0)
  const [lpSlug, setLpSlug] = useState(data.lps[0]?.slug ?? '')
  const [src, setSrc] = useState(AFF_SOURCES[0].key)   // share channel → ?src= (migration 188)
  const [copied, setCopied] = useState(false)
  const [showWithdraw, setShowWithdraw] = useState(false)
  // Withdrawal form: bank fields prefilled from saved payout details (migration 192) — the affiliate only types the amount.
  const [form, setForm] = useState({ amount: '', ...prefillOf(data.payout) })
  const [loading, setLoading] = useState(false)
  const [expandedWd, setExpandedWd] = useState<string | null>(null)
  const [showAllOrders, setShowAllOrders] = useState(false)
  // Coupon code (migration 192): local copy seeded from the server, replaced by the API response after create/toggle.
  const [coupon, setCoupon] = useState<AffCoupon | null>(data.coupon)
  const [couponInput, setCouponInput] = useState('')
  const [couponLoading, setCouponLoading] = useState(false)
  const [couponNotReady, setCouponNotReady] = useState(false)   // API answered code 'not_ready' (migration not run yet)
  const [copiedKey, setCopiedKey] = useState<'code' | 'snippet' | null>(null)
  // Saved payout details (migration 192): seeded from the server, replaced by the PUT response.
  const [savedPayout, setSavedPayout] = useState<AffPayoutDetails | null>(data.payout)
  const [editPayout, setEditPayout] = useState(false)
  const [payoutForm, setPayoutForm] = useState(prefillOf(data.payout))
  const [payoutLoading, setPayoutLoading] = useState(false)
  const now = data.nowMs   // server time (no Date.now() in render → hydration & purity)
  const router = useRouter()
  // Header "Withdraw" opens the form in the Withdrawals tab; on phones it renders below the fold, so scroll to it.
  const wdRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (showWithdraw && tab === 'withdrawals') wdRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showWithdraw, tab])

  const canWithdraw = data.balance >= data.minWithdraw && !data.hasPendingWithdrawal
  // Dihadkan 100%: pesanan melalui kod kupon / akaun tidak semestinya ada klik, jadi orders ÷ clicks boleh melebihi 100%.
  const conversion = data.clicks30 > 0 ? Math.min(100, (data.orders30 / data.clicks30) * 100) : 0
  const monthDiff = data.thisMonth - data.lastMonth

  // ── Links ──
  const prod = data.products.find(p => p.slug === prodSlug) ?? null
  const lp = data.lps.find(l => l.slug === lpSlug) ?? null
  const baseLink = kind === 'product'
    ? (prod ? `${data.shopOrigin}/products/${prod.slug}?aff=${data.code}` : '')
    : kind === 'lp'
      ? (lp ? `${lp.url}${lp.url.includes('?') ? '&' : '?'}aff=${data.code}` : '')
      : `${data.shopOrigin}/?aff=${data.code}`
  // Tag the channel (?src=) so the dashboard can show where clicks come from (migration 188).
  const withSrc = (s: string) => (baseLink ? `${baseLink}&src=${s}` : '')
  const link = withSrc(src)
  const shareText = (l: string) => kind === 'product' && prod
    ? `${prod.name} from SyababFresh\n${l}`
    : kind === 'lp' && lp
      ? `${lp.title}\n${l}`
      : `Fresh fruit and dates from SyababFresh\n${l}`

  async function onCopy() {
    if (!link) return
    const ok = await copyText(link)
    if (ok) { setCopied(true); toast.success('Link copied'); setTimeout(() => setCopied(false), 1500) }
    else toast.error('Copy failed — long-press the link to copy')
  }
  function onShareWa() {
    if (!baseLink) return
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText(withSrc('wa')))}`, '_blank', 'noopener')
  }

  async function onWithdraw(e: React.FormEvent) {
    e.preventDefault()
    const amt = parseFloat(form.amount)
    if (!Number.isFinite(amt) || amt < data.minWithdraw) { toast.error(`Minimum withdrawal ${rm(data.minWithdraw)}`); return }
    if (amt > data.balance) { toast.error('Exceeds your available balance'); return }
    setLoading(true)
    const res = await fetch('/api/affiliate/withdraw', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, amount: Math.round(amt * 100) / 100 }),
    })
    const j = await res.json().catch(() => ({}))
    setLoading(false)
    if (!res.ok) { toast.error(j.error ?? 'Request failed'); return }
    toast.success('Withdrawal request sent')
    setShowWithdraw(false)
    setForm({ amount: '', ...prefillOf(savedPayout) })   // keep the saved bank details prefilled for next time
    router.refresh()   // server numbers re-fetched; tab stays on Withdrawals (location.reload() sent people back to Orders)
  }

  // ── Coupon code (migration 192) ──
  const couponValid = COUPON_RE.test(couponInput)
  const shopHost = data.shopOrigin.replace(/^https?:\/\//, '')
  const couponSnippet = coupon ? `Use code ${coupon.code} for ${fmtPct(coupon.valuePct)}% off at ${shopHost}` : ''
  async function copyKeyed(key: 'code' | 'snippet', text: string, msg: string) {
    const ok = await copyText(text)
    if (ok) { setCopiedKey(key); toast.success(msg); setTimeout(() => setCopiedKey(null), 1500) }
    else toast.error('Copy failed — long-press the text to copy')
  }
  // Shared handling for POST (create) and PATCH (toggle): same response shape, same error codes.
  async function couponRequest(method: 'POST' | 'PATCH', body: Record<string, unknown>): Promise<boolean> {
    setCouponLoading(true)
    const res = await fetch('/api/affiliate/coupon', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j: ApiJson = await res.json().catch(() => ({}))
    setCouponLoading(false)
    if (!res.ok || !j.ok) {
      if (j.code === 'not_ready') { setCouponNotReady(true); return false }
      const msg: Record<string, string> = {
        invalid_code: 'Use 4 to 12 letters or digits',
        taken: 'That code is already taken — try another',
        exists: 'You already have a coupon code',
        disabled: 'Coupon codes are currently disabled by the store',
      }
      toast.error((j.code && msg[j.code]) || j.error || 'Request failed')
      if (j.code === 'exists') router.refresh()   // load the code that already exists
      return false
    }
    const c = couponFromApi(j.coupon)
    if (c) setCoupon(c)
    router.refresh()   // keep server data in step with the local copy
    return true
  }
  async function onCreateCoupon(e: React.FormEvent) {
    e.preventDefault()
    if (!couponValid) { toast.error('Use 4 to 12 letters or digits'); return }
    if (await couponRequest('POST', { code: couponInput })) { toast.success('Coupon code created'); setCouponInput('') }
  }
  async function onToggleCoupon() {
    if (!coupon) return
    const next = !coupon.active
    if (await couponRequest('PATCH', { active: next })) toast.success(next ? 'Coupon active' : 'Coupon paused')
  }

  // ── Payout details (migration 192) ──
  function openPayoutEdit() {
    setPayoutForm(prefillOf(savedPayout))
    setEditPayout(true)
  }
  async function onSavePayout(e: React.FormEvent) {
    e.preventDefault()
    const bank_name = payoutForm.bank_name.trim(), bank_account = payoutForm.bank_account.trim(), account_name = payoutForm.account_name.trim()
    if (!bank_name || !bank_account || !account_name) { toast.error('Fill in bank, account number and holder name'); return }
    setPayoutLoading(true)
    const res = await fetch('/api/affiliate/payout-details', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bank_name, bank_account, account_name }),
    })
    const j: ApiJson = await res.json().catch(() => ({}))
    setPayoutLoading(false)
    if (!res.ok) { toast.error(j.code === 'not_ready' ? 'Saved payout details are not available yet' : (j.error ?? 'Could not save payout details')); return }
    const saved: AffPayoutDetails = {
      bank_name: j.bank_name ?? bank_name, bank_account: j.bank_account ?? bank_account, account_name: j.account_name ?? account_name,
      updated_at: j.updated_at ?? null,
    }
    setSavedPayout(saved)
    setForm(p => ({ ...p, ...prefillOf(saved) }))   // withdrawal form follows the saved details
    setEditPayout(false)
    toast.success('Payout details saved')
    router.refresh()
  }

  const orders = showAllOrders ? data.attributions : data.attributions.slice(0, 30)

  // Performance rows: products with results first, then by rate, then name.
  const perfQ = perfQuery.trim().toLowerCase()
  const perfRows = data.products
    .filter(p => !perfQ || p.name.toLowerCase().includes(perfQ))
    .sort((a, b) => b.amount - a.amount || b.orders - a.orders || b.clicks - a.clicks || b.pct - a.pct || a.name.localeCompare(b.name))
  const perfPages = Math.max(1, Math.ceil(perfRows.length / perfSize))
  const perfCur = Math.min(perfPage, perfPages - 1)
  const perfSlice = perfRows.slice(perfCur * perfSize, perfCur * perfSize + perfSize)

  return (
    <div className="bg-gray-50 min-h-screen pb-24">

      {/* Header: name, code, balances */}
      <div className="bg-white border-b border-gray-200 px-4 pt-5 pb-5">
        <p className="text-xs text-gray-500">Affiliate</p>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold text-gray-900 truncate">{data.name ?? 'Affiliate'}</h1>
          <span className="shrink-0 font-mono text-xs text-gray-900 bg-gray-100 border border-gray-200 rounded-md px-2 py-1 tracking-wider">{data.code}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs text-gray-500">Available to withdraw</p>
            <p className="text-[28px] leading-tight font-bold tabular-nums text-gray-900">{rm(data.balance)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Pending / on hold</p>
            <p className="text-[28px] leading-tight font-bold tabular-nums text-gray-500">{rm(data.pendingTotal)}</p>
          </div>
        </div>
        <p className="text-[11px] text-gray-500 mt-2">
          Commission reaches your balance {data.holdDays} days after the order is delivered and paid. Refunded or cancelled orders do not count.
        </p>
        {data.balance < 0 && (
          <div className="mt-3 rounded-xl border border-gray-300 bg-gray-50 px-3 py-2.5 text-xs text-gray-700">
            <p className="font-semibold text-gray-900">Balance owed: {rm(-data.balance)}</p>
            <p className="mt-0.5">An order whose commission was already paid out to you was refunded{data.clawbackDays > 0 ? ` within ${data.clawbackDays} days of delivery` : ''}, so that commission was reversed. New commissions offset this amount first. Nothing is collected from you.</p>
          </div>
        )}

        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { setTab('withdrawals'); setShowWithdraw(true) }}
            disabled={!canWithdraw}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Wallet className="h-4 w-4" /> Withdraw
          </button>
          {data.hasPendingWithdrawal ? (
            <span className="text-xs text-gray-500">One request is being processed</span>
          ) : data.balance < data.minWithdraw ? (
            <span className="text-xs text-gray-500">Minimum {rm(data.minWithdraw)} · {rm(Math.max(0, data.minWithdraw - data.balance))} to go</span>
          ) : null}
        </div>
      </div>

      <div className="px-4 mt-4 space-y-4">

        {/* 30-day stats */}
        <div className="grid grid-cols-2 gap-3">
          <Stat icon={MousePointerClick} label="Clicks, 30 days" value={String(data.clicks30)} />
          <Stat icon={ShoppingBag} label="Orders, 30 days" value={String(data.orders30)} />
          <Stat icon={Percent} label="Conversion rate" value={`${conversion.toFixed(1)}%`} sub="orders ÷ clicks" />
          <Stat
            icon={CalendarDays} label="Credited this month" value={rm(data.thisMonth)}
            sub={`${monthDiff >= 0 ? '+' : '−'}${rm(Math.abs(monthDiff)).slice(2)} vs last month`}
          />
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
          {([
            ['orders', 'Orders', ClipboardList],
            ['links', 'Links', Link2],
            ['withdrawals', 'Withdrawals', Landmark],
            ['guide', 'Guide', BookOpen],
          ] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-semibold rounded-lg ${tab === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* ── ORDERS ── */}
        {tab === 'orders' && (
          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
            {data.attributions.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <ShoppingBag className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-gray-600">No orders through your links yet</p>
                <p className="text-xs text-gray-500 mt-1">Share a product or promo page link to get started</p>
                <button onClick={() => setTab('links')} className="mt-3 text-xs font-semibold text-gray-900 underline underline-offset-2">Create a link</button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-gray-100">
                  {orders.map(a => {
                    const s = statusOf(a, now)
                    return (
                      <div key={a.id} className="px-4 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">{a.productName}</p>
                            <p className="text-[11px] text-gray-500 mt-0.5">
                              {dt(a.createdAt)}{a.orderNumber ? ` · ${a.orderNumber}` : ''}{a.lpSlug ? ` · promo page` : a.source === 'lp_guest' ? ' · guest' : ''}
                            </p>
                            <p className={`text-[11px] mt-0.5 ${s.cls}`}>{s.label}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className={`text-sm font-bold tabular-nums ${a.status === 'reversed' ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{rm(a.amount)}</p>
                            <p className="text-[11px] text-gray-500 tabular-nums">{rm(a.net)} × {(a.rate * 100).toFixed(1)}%</p>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {data.attributions.length > 30 && !showAllOrders && (
                  <button onClick={() => setShowAllOrders(true)} className="w-full py-2.5 text-xs font-semibold text-gray-600 border-t border-gray-100 hover:bg-gray-50">
                    Show all ({data.attributions.length})
                  </button>
                )}
                {data.attributions.length >= 300 && (
                  <p className="px-4 py-2.5 text-[11px] text-gray-500 border-t border-gray-100">Showing your latest 300 order lines; totals above include everything.</p>
                )}
              </>
            )}
          </div>
        )}

        {/* ── LINKS ── */}
        {tab === 'links' && (
          <div className="space-y-4">
            {/* Personal coupon code (migration 192): attribution by code, for TikTok / Instagram where links do not carry over */}
            <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
              <div className="flex items-center gap-1.5">
                <Ticket className="h-3.5 w-3.5 text-gray-500" />
                <p className="text-sm font-semibold text-gray-900">Your coupon code</p>
                {coupon && data.couponEnabled && !couponNotReady && (
                  <span className={`ml-auto text-[11px] font-medium px-1.5 py-0.5 rounded-md border ${coupon.active ? 'border-gray-900 text-gray-900' : 'border-gray-200 text-gray-500'}`}>
                    {coupon.active ? 'Active' : 'Paused'}
                  </span>
                )}
              </div>
              {!data.couponEnabled ? (
                <p className="text-xs text-gray-500">Coupon codes are currently disabled by the store.</p>
              ) : couponNotReady ? (
                <p className="text-xs text-gray-500">Coupon codes are not available yet. Please check back soon.</p>
              ) : coupon ? (
                <>
                  <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-3">
                    <span className={`flex-1 font-mono text-2xl font-bold tracking-widest select-all ${coupon.active ? 'text-gray-900' : 'text-gray-400'}`}>{coupon.code}</span>
                    <button type="button" onClick={() => copyKeyed('code', coupon.code, 'Code copied')} className="text-gray-700 hover:text-gray-900 shrink-0" aria-label="Copy coupon code">
                      {copiedKey === 'code' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="text-xs text-gray-600 tabular-nums">
                    {fmtPct(coupon.valuePct)}% off for customers · {coupon.usesCount} {coupon.usesCount === 1 ? 'use' : 'uses'}{coupon.minOrder > 0 ? ` · minimum order ${rm(coupon.minOrder)}` : ''}
                  </p>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-gray-500">{coupon.active ? 'Customers can use this code at checkout.' : 'Paused — the code is rejected at checkout until you resume it.'}</p>
                    <button type="button" role="switch" aria-checked={coupon.active} onClick={onToggleCoupon} disabled={couponLoading}
                      className="inline-flex items-center gap-2 shrink-0 text-xs font-semibold text-gray-700 disabled:opacity-50" aria-label={coupon.active ? 'Pause coupon' : 'Activate coupon'}>
                      <span className={`relative inline-block h-5 w-9 rounded-full transition-colors ${coupon.active ? 'bg-gray-800' : 'bg-gray-300'}`}>
                        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${coupon.active ? 'translate-x-4' : 'translate-x-0.5'}`} />
                      </span>
                      {coupon.active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
                    <span className="text-xs text-gray-600 flex-1 truncate select-all">{couponSnippet}</span>
                    <button type="button" onClick={() => copyKeyed('snippet', couponSnippet, 'Text copied')} className="text-gray-700 hover:text-gray-900 shrink-0" aria-label="Copy share text">
                      {copiedKey === 'snippet' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500">Orders that use your code are credited to you even without a link click, so it works in TikTok and Instagram bios and captions.</p>
                </>
              ) : (
                <>
                  <p className="text-xs text-gray-600">
                    Customers who type your code at checkout get {fmtPct(data.couponPct)}% off{data.couponMinOrder > 0 ? ` on orders of ${rm(data.couponMinOrder)} or more` : ''} and the order is credited to you, even without clicking your link. Useful for TikTok and Instagram, where links do not carry over.
                  </p>
                  <form onSubmit={onCreateCoupon} className="flex gap-2">
                    <input value={couponInput} onChange={e => setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))}
                      placeholder="e.g. AINA10" maxLength={12} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                      className={`${inputCls} font-mono tracking-widest uppercase flex-1`} aria-label="Coupon code" />
                    <button type="submit" disabled={!couponValid || couponLoading}
                      className="shrink-0 bg-gray-900 text-white text-sm font-semibold px-4 py-2.5 rounded-xl hover:bg-gray-800 disabled:opacity-40">
                      {couponLoading ? 'Creating…' : 'Create code'}
                    </button>
                  </form>
                  <p className="text-[11px] text-gray-500">4 to 12 letters or digits. Pick something customers can remember, like your name. One code per affiliate.</p>
                </>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
              <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
                {([['product', 'Product'], ['lp', 'Promo page'], ['store', 'Store']] as const).map(([k, label]) => (
                  <button key={k} onClick={() => setKind(k)}
                    disabled={(k === 'product' && data.products.length === 0) || (k === 'lp' && data.lps.length === 0)}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md disabled:opacity-40 ${kind === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                    {label}
                  </button>
                ))}
              </div>

              {kind === 'product' && (
                <select value={prodSlug} onChange={e => setProdSlug(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gray-300">
                  {linkProducts.map(p => <option key={p.slug} value={p.slug}>{p.name} · {(p.pct * 100).toFixed(1)}%{p.inStock ? '' : ' · out of stock'}</option>)}
                </select>
              )}
              {kind === 'lp' && (
                <select value={lpSlug} onChange={e => setLpSlug(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gray-300">
                  {data.lps.map(l => <option key={l.slug} value={l.slug}>{l.title}</option>)}
                </select>
              )}
              {kind === 'store' && (
                <p className="text-xs text-gray-500">Link to the store homepage. Every product bought within {data.windowDays} days of the click counts at its own rate.</p>
              )}

              <div>
                <p className="text-[11px] text-gray-500 mb-1.5">Share on</p>
                <div className="flex flex-wrap gap-1.5">
                  {AFF_SOURCES.map(s => (
                    <button key={s.key} type="button" onClick={() => setSrc(s.key)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-lg border ${src === s.key ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">The link is tagged by channel so you can see where your clicks come from.</p>
              </div>

              <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
                <span className="text-xs text-gray-600 flex-1 truncate font-mono select-all">{link || '—'}</span>
                <button onClick={onCopy} className="text-gray-700 hover:text-gray-900 shrink-0" aria-label="Copy link">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex gap-2">
                <button onClick={onShareWa} disabled={!link}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 bg-gray-900 text-white text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-800 disabled:opacity-40">
                  <Share2 className="h-4 w-4" /> Share on WhatsApp
                </button>
                <button onClick={onCopy} disabled={!link}
                  className="inline-flex items-center justify-center gap-1.5 border border-gray-200 text-gray-700 text-sm font-semibold px-4 py-2.5 rounded-xl hover:bg-gray-50 disabled:opacity-40">
                  <Copy className="h-4 w-4" /> Copy
                </button>
              </div>
              {kind === 'product' && prod && (
                <p className="text-[11px] text-gray-500">
                  {prod.name}: {(prod.pct * 100).toFixed(1)}% commission on the price after discounts.{' '}
                  {prod.priceFrom
                    ? <>Prices start at {rm(prod.price)} depending on the size chosen, so commission starts at about {rm(prod.price * prod.pct)} per unit.</>
                    : <>Current price {rm(prod.price)}, about {rm(prod.price * prod.pct)} per unit.</>}
                </p>
              )}
              {kind === 'product' && prod && !prod.inStock && (
                <p className="flex items-start gap-1.5 text-xs font-semibold text-gray-900 bg-gray-100 border border-gray-200 rounded-lg px-3 py-2">
                  <PackageX className="h-3.5 w-3.5 mt-0.5 shrink-0" /> Out of stock right now. Customers can only join the waitlist, so pick another product to share.
                </p>
              )}
              {kind === 'product' && prod && prod.lowStock && (
                <p className="text-[11px] text-gray-700">Low stock.</p>
              )}
            </div>

            {data.products.length > 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex items-start gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">Performance by product</p>
                    <p className="text-[11px] text-gray-500">Clicks over 90 days · all-time orders and commission (cancelled excluded)</p>
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                      <input value={perfQuery} onChange={e => { setPerfQuery(e.target.value); setPerfPage(0) }} placeholder="Search product"
                        className="pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300 w-40" />
                    </div>
                    <div className="flex gap-0.5 bg-gray-100 p-0.5 rounded-lg">
                      {PERF_SIZES.map(n => (
                        <button key={n} type="button" onClick={() => { setPerfSize(n); setPerfPage(0) }}
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md tabular-nums ${perfSize === n ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>{n}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[420px]">
                    <thead>
                      <tr className="text-[11px] text-gray-500 border-b border-gray-100">
                        <th className="text-left font-medium px-4 py-2">Product</th>
                        <th className="text-right font-medium px-3 py-2">Rate</th>
                        <th className="text-right font-medium px-3 py-2">Clicks</th>
                        <th className="text-right font-medium px-3 py-2">Orders</th>
                        <th className="text-right font-medium px-4 py-2">Commission</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {perfSlice.length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-gray-500">No product matches &ldquo;{perfQuery}&rdquo;</td></tr>
                      ) : perfSlice.map(p => (
                        <tr key={p.slug}>
                          <td className="px-4 py-2 text-gray-900">
                            {p.name}
                            {!p.inStock ? <span className="block text-[11px] text-gray-500">Out of stock</span>
                              : p.lowStock ? <span className="block text-[11px] text-gray-500">Low stock</span> : null}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-gray-500">{(p.pct * 100).toFixed(1)}%</td>
                          <td className="px-3 py-2 text-right tabular-nums text-gray-700">{p.clicks}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-gray-700">{p.orders}</td>
                          <td className="px-4 py-2 text-right tabular-nums font-semibold text-gray-900">{rm(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {perfRows.length > perfSize && (
                  <div className="px-4 py-2.5 border-t border-gray-100 flex items-center gap-4 text-[11px] text-gray-500" data-note="pager on the left so the floating help button never covers it">
                    <span className="tabular-nums">Showing {perfCur * perfSize + 1}–{Math.min(perfRows.length, (perfCur + 1) * perfSize)} of {perfRows.length}</span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setPerfPage(p => Math.max(0, p - 1))} disabled={perfCur === 0} aria-label="Previous page"
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button>
                      <span className="px-1.5 tabular-nums text-gray-700">{perfCur + 1} / {perfPages}</span>
                      <button type="button" onClick={() => setPerfPage(p => Math.min(perfPages - 1, p + 1))} disabled={perfCur >= perfPages - 1} aria-label="Next page"
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {data.lps.some(l => l.clicks > 0 || l.orders > 0) && (
              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                  <p className="text-sm font-semibold text-gray-900">Performance by promo page</p>
                </div>
                <div className="divide-y divide-gray-100">
                  {data.lps.filter(l => l.clicks > 0 || l.orders > 0).map(l => (
                    <div key={l.slug} className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
                      <p className="text-gray-900 truncate">{l.title}</p>
                      <p className="text-[11px] text-gray-500 tabular-nums shrink-0">{l.clicks} clicks · {l.orders} orders · <span className="font-semibold text-gray-900">{rm(l.amount)}</span></p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Click source (migration 188): where clicks come from + recent clicks */}
            {data.sources30.length > 0 || data.recentClicks.length > 0 ? (
              <>
                {data.sources30.length > 0 && (
                  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-1.5">
                      <Megaphone className="h-3.5 w-3.5 text-gray-500" />
                      <p className="text-sm font-semibold text-gray-900">Where clicks come from</p>
                      <p className="text-[11px] text-gray-500 ml-auto">30 days</p>
                    </div>
                    <div className="px-4 py-3 space-y-2">
                      {data.sources30.map(s => (
                        <div key={s.key} className="flex items-center gap-3 text-sm">
                          <p className="w-32 shrink-0 text-gray-700 truncate">{s.label}</p>
                          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gray-900 rounded-full" style={{ width: `${Math.max(4, (s.count / (data.sources30[0]?.count || 1)) * 100)}%` }} />
                          </div>
                          <p className="w-8 text-right tabular-nums font-semibold text-gray-900">{s.count}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {data.recentClicks.length > 0 && (
                  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-1.5">
                      <MousePointerClick className="h-3.5 w-3.5 text-gray-500" />
                      <p className="text-sm font-semibold text-gray-900">Recent clicks</p>
                    </div>
                    <div className="divide-y divide-gray-100">
                      {data.recentClicks.map(c => (
                        <div key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
                          <div className="min-w-0">
                            <p className="text-gray-900 truncate">{c.target}</p>
                            <p className="text-[11px] text-gray-500">{c.source}{c.device ? ` · ${c.device === 'mobile' ? 'phone' : 'computer'}` : ''}</p>
                          </div>
                          <p className="text-[11px] text-gray-500 tabular-nums shrink-0">{dtm(c.at)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white rounded-2xl border border-gray-200 px-4 py-4 text-xs text-gray-500">
                No clicks yet. Pick a channel above and share your link. Every click will show up here with its channel, device and time.
              </div>
            )}
          </div>
        )}

        {/* ── WITHDRAWALS ── */}
        {tab === 'withdrawals' && (
          <div className="space-y-4">
            {/* Saved payout details (migration 192): prefill the request form; required for automatic payouts */}
            <div className="bg-white rounded-2xl border border-gray-200 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-gray-500" />
                  <h2 className="text-sm font-semibold text-gray-900">Payout details</h2>
                </div>
                {!editPayout && (
                  <button type="button" onClick={openPayoutEdit}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700 border border-gray-200 rounded-lg px-2.5 py-1.5 hover:bg-gray-50">
                    <Pencil className="h-3.5 w-3.5" /> {savedPayout ? 'Edit' : 'Add'}
                  </button>
                )}
              </div>
              {editPayout ? (
                <form onSubmit={onSavePayout} className="mt-3 space-y-3">
                  <Field label="Bank">
                    <select required value={payoutForm.bank_name} onChange={e => setPayoutForm(p => ({ ...p, bank_name: e.target.value }))} className={`${inputCls} bg-white`}>
                      <option value="">Select a bank</option>
                      {/* keep a previously saved bank that is not in the list so it is not silently dropped */}
                      {payoutForm.bank_name && !BANKS.includes(payoutForm.bank_name) && <option value={payoutForm.bank_name}>{payoutForm.bank_name}</option>}
                      {BANKS.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </Field>
                  <Field label="Account number">
                    <input required inputMode="numeric" value={payoutForm.bank_account} onChange={e => setPayoutForm(p => ({ ...p, bank_account: e.target.value.replace(/\D/g, '') }))}
                      placeholder="Digits only" className={`${inputCls} font-mono`} />
                  </Field>
                  <Field label="Account holder name">
                    <input required value={payoutForm.account_name} onChange={e => setPayoutForm(p => ({ ...p, account_name: e.target.value }))}
                      placeholder="As shown in your bank records" className={inputCls} />
                  </Field>
                  <div className="flex gap-2 pt-1">
                    <button type="submit" disabled={payoutLoading} className="flex-1 bg-gray-900 text-white text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-800 disabled:opacity-50">
                      {payoutLoading ? 'Saving…' : 'Save details'}
                    </button>
                    <button type="button" onClick={() => setEditPayout(false)} className="px-4 border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
                  </div>
                </form>
              ) : savedPayout ? (
                <div className="mt-3 text-sm text-gray-700 space-y-0.5">
                  <p className="font-semibold text-gray-900">{savedPayout.bank_name}</p>
                  <p className="font-mono tabular-nums">{maskAccount(savedPayout.bank_account)}</p>
                  <p>{savedPayout.account_name}</p>
                  {savedPayout.updated_at && <p className="text-[11px] text-gray-500 pt-1">Updated {dt(savedPayout.updated_at)}</p>}
                </div>
              ) : (
                <p className="mt-2 text-xs text-gray-500">No payout details saved yet. Save them once and every withdrawal request is prefilled.</p>
              )}
              {data.autoPayout.enabled && (
                <p className="mt-3 text-[11px] text-gray-500 border-t border-gray-100 pt-3">
                  Automatic payouts: every {data.autoPayout.dayLabel}, your full balance is paid out when it reaches the minimum. You can still request manually.
                </p>
              )}
            </div>

            {showWithdraw && (
              <div ref={wdRef} className="bg-white rounded-2xl border border-gray-200 p-4 scroll-mt-4">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-gray-900">Withdrawal request</h2>
                  <p className="text-xs text-gray-500">Balance <span className="font-semibold text-gray-900 tabular-nums">{rm(data.balance)}</span></p>
                </div>
                <form onSubmit={onWithdraw} className="space-y-3">
                  <Field label="Amount (RM)">
                    <input type="number" min={data.minWithdraw} step="0.01" max={data.balance} required value={form.amount}
                      onChange={e => setForm(p => ({ ...p, amount: e.target.value }))}
                      placeholder={`Min ${rm(data.minWithdraw)} · max ${rm(data.balance)}`} className={inputCls} />
                  </Field>
                  {savedPayout && form.bank_account === savedPayout.bank_account && (
                    <p className="text-[11px] text-gray-500">Bank details prefilled from your saved payout details.</p>
                  )}
                  <Field label="Bank">
                    <select required value={form.bank_name} onChange={e => setForm(p => ({ ...p, bank_name: e.target.value }))} className={`${inputCls} bg-white`}>
                      <option value="">Select a bank</option>
                      {BANKS.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </Field>
                  <Field label="Account number">
                    <input required inputMode="numeric" value={form.bank_account} onChange={e => setForm(p => ({ ...p, bank_account: e.target.value.replace(/\D/g, '') }))}
                      placeholder="Digits only" className={`${inputCls} font-mono`} />
                  </Field>
                  <Field label="Account holder name">
                    <input required value={form.account_name} onChange={e => setForm(p => ({ ...p, account_name: e.target.value }))}
                      placeholder="As shown in your bank records" className={inputCls} />
                  </Field>
                  <div className="flex gap-2 pt-1">
                    <button type="submit" disabled={loading} className="flex-1 bg-gray-900 text-white text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-800 disabled:opacity-50">
                      {loading ? 'Sending…' : 'Send request'}
                    </button>
                    <button type="button" onClick={() => setShowWithdraw(false)} className="px-4 border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
                  </div>
                </form>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <p className="text-sm font-semibold text-gray-900">Withdrawal history</p>
                <p className="text-[11px] text-gray-500">Paid out <span className="font-semibold text-gray-900 tabular-nums">{rm(data.withdrawnPaid)}</span></p>
              </div>
              {data.withdrawals.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Landmark className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-600">No withdrawals yet</p>
                  {!showWithdraw && canWithdraw && (
                    <button onClick={() => setShowWithdraw(true)} className="mt-2 text-xs font-semibold text-gray-900 underline underline-offset-2">Withdraw now</button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {data.withdrawals.map(w => {
                    const open = expandedWd === w.id
                    return (
                      <div key={w.id}>
                        <button onClick={() => setExpandedWd(open ? null : w.id)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-gray-900 tabular-nums">{rm(w.amount)}</span>
                              <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md border ${w.status === 'paid' ? 'border-gray-900 text-gray-900' : w.status === 'rejected' ? 'border-gray-200 text-gray-400' : 'border-gray-200 text-gray-600'}`}>
                                {WD_STATUS[w.status] ?? w.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-500 mt-0.5">Requested {dt(w.requested_at)}{w.processed_at ? ` · processed ${dt(w.processed_at)}` : ''}</p>
                          </div>
                          {open ? <ChevronUp className="h-4 w-4 text-gray-400" /> : <ChevronDown className="h-4 w-4 text-gray-400" />}
                        </button>
                        {open && (
                          <div className="px-4 pb-3 text-xs text-gray-600 space-y-1 bg-gray-50">
                            <p>{w.bank_name} · <span className="font-mono">{w.bank_account}</span></p>
                            <p>{w.account_name}</p>
                            {w.admin_note && <p className="text-gray-700 border border-gray-200 bg-white rounded-lg px-2 py-1.5 mt-1">{w.admin_note}</p>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Monthly statements (migration 192): GET /api/affiliate/statement?month=YYYY-MM → CSV download */}
            {data.statementMonths.length > 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 p-4">
                <div className="flex items-center gap-1.5">
                  <FileDown className="h-3.5 w-3.5 text-gray-500" />
                  <p className="text-sm font-semibold text-gray-900">Statements</p>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">CSV with your commission lines and payouts for the month.</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.statementMonths.map(ym => (
                    <a key={ym} href={`/api/affiliate/statement?month=${ym}`} download
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-gray-700 border border-gray-200 rounded-lg bg-white hover:bg-gray-50">
                      <FileDown className="h-3.5 w-3.5" /> {monthLabel(ym)}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── GUIDE ── */}
        {tab === 'guide' && (
          <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-4 text-sm text-gray-700">
            <div>
              <p className="font-semibold text-gray-900 mb-1.5">How you earn commission</p>
              <ol className="list-decimal list-inside space-y-1 text-gray-700">
                <li>Pick a product or promo page in the Links tab and copy your link.</li>
                <li>A customer clicks your link and buys within {data.windowDays} days. The last click counts.</li>
                <li>Commission = product price after discounts × that product&apos;s rate. Delivery fees do not count.</li>
                <li>Once the order is delivered and paid, the commission is held for {data.holdDays} days, then added to your balance.</li>
                <li>Withdraw to your bank once your balance reaches {rm(data.minWithdraw)}. One request at a time.</li>
                <li>Withdrawals are paid by bank transfer within 1 to 3 working days after approval.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold text-gray-900 mb-1.5">Also counts for you</p>
              <ul className="list-disc list-inside space-y-1 text-gray-700">
                {data.couponEnabled && (
                  <li>Your coupon code also credits you: when a customer uses it at checkout, the order counts for you even without a link click.</li>
                )}
                <li>Customers who are logged in when they click your link are tracked across their devices for {data.windowDays} days.</li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-gray-900 mb-1.5">What does not count</p>
              <ul className="list-disc list-inside space-y-1 text-gray-700">
                <li>Your own purchases (same account or same phone number).</li>
                <li>Cancelled or refunded orders. Commission already credited is deducted again{data.clawbackDays > 0 ? ` if the refund happens within ${data.clawbackDays} days of delivery` : ''}, even after a payout, so your balance can go below zero until new commissions cover it.{data.clawbackDays > 0 ? ' Refunds after that are absorbed by SyababFresh.' : ''}</li>
                <li>Products with a 0% rate (not listed in the Links tab).</li>
              </ul>
            </div>
            <p className="text-[11px] text-gray-500">
              Reward points for inviting friends to sign up are handled separately on the Invite Friends page.
            </p>
            <p className="text-[11px] text-gray-500">
              Full rules: <Link href="/affiliate/terms" className="font-semibold text-gray-900 underline underline-offset-2">Affiliate Program Terms</Link>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-gray-300'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      {children}
    </div>
  )
}

function Stat({ icon: Icon, label, value, sub }: { icon: React.ElementType; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-3.5">
      <div className="flex items-center gap-1.5 text-gray-500">
        <Icon className="h-3.5 w-3.5" />
        <p className="text-[11px]">{label}</p>
      </div>
      <p className="text-xl font-bold tabular-nums text-gray-900 mt-1">{value}</p>
      {sub && <p className="text-[11px] text-gray-500 mt-0.5">{sub}</p>}
    </div>
  )
}
