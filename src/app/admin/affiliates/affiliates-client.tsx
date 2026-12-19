'use client'

// Admin → Affiliate (English by owner's decision 17 Dec 2026; monochrome, lucide icons). Product-link model:
//   • commission rate is PER PRODUCT (Products → "Komisen Affiliate (%)"), not a global rate
//   • link clicks are recorded server-side (affiliate_clicks) → attribution window & conversion
//   • commission is held N days after delivered+paid, credited by cron (affiliate_credit_due)
//   • withdrawals follow the DB state machine (pending → approved/rejected/paid; approved → paid/rejected)
//   • customers join themselves at /affiliate/join (no approval queue, no "make customer affiliate" list)
//   • stats & per-affiliate numbers come from RPC affiliate_admin_summary() (migration 191, all rows); when the
//     RPC is unavailable (`summary === null`) the page falls back to the JS computation over the loaded sample
//   • Remove sets profiles.affiliate_blocked_at (migration 190) → "Removed" view here can reactivate
//   • each affiliate may hold ONE personal coupon code (promo_codes.affiliate_id, migration 192) → "Coupon" column;
//     scheduled payouts create withdrawals with admin_note 'Auto payout' → "Auto" chip; settings for both live here
//   • "Monthly statement CSV" opens /api/admin/affiliates/statement?month=YYYY-MM (all affiliates, for accounts / CP58)
// Migration 139 + 165 + 187 + 188 + 190 + 191 + 192.
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Users, Clock, CircleDollarSign, Settings2, ChevronDown, ChevronUp, Link2, Copy, Check, Search,
  Download, MousePointerClick, ShieldCheck, Hourglass, FileText,
} from 'lucide-react'

export type AdminAffProfile = {
  id: string; full_name: string | null; email: string | null; phone: string | null
  is_affiliate: boolean; affiliate_balance: number; referral_code: string | null; created_at: string
}
export type AdminAffWithdrawal = {
  id: string; affiliate_id: string; amount: number; bank_name: string; bank_account: string; account_name: string
  status: string; admin_note: string | null; requested_at: string; processed_at: string | null
  // migration 190 audit trail — null when the columns do not exist yet
  processed_by: string | null; paid_at: string | null; processed_by_name: string | null
  affiliate: { full_name: string | null; email: string | null; phone: string | null } | null
}
export type AdminAffRemoved = {
  id: string; full_name: string | null; email: string | null; phone: string | null
  referral_code: string | null; affiliate_balance: number; affiliate_blocked_at: string
}
// One row per affiliate from affiliate_admin_summary() — aggregates over ALL rows, not the loaded sample.
export type AdminAffSummaryRow = {
  orders: number; pending: number; credited: number; reversed: number
  clicks30: number; wdPaid: number; wdOpen: number; lastOrderAt: string | null
}
export type AdminAffTotals = { pending: number; credited: number; wdPaid: number; wdOpen: number }
// Personal coupon code (promo_codes where affiliate_id = profile id, migration 192). At most one per affiliate.
export type AdminAffCoupon = { code: string; active: boolean; uses: number }
export type AdminAffAttr = {
  id: string; affiliateId: string; affiliateName: string | null; affiliateEmail: string | null
  source: 'order' | 'lp_guest'; orderId: string; orderNumber: string | null; lpSlug: string | null
  productName: string; gross: number; net: number; rate: number; amount: number
  status: 'pending' | 'credited' | 'reversed'; createdAt: string; clickedAt: string | null
  creditAfter: string | null; creditedAt: string | null; reversedReason: string | null
}
export type AdminAffData = {
  profiles: AdminAffProfile[]
  withdrawals: AdminAffWithdrawal[]          // latest 300
  attributions: AdminAffAttr[]               // latest 1000
  clicks30ByAff: Record<string, number>      // JS fallback only (empty when `summary` is present)
  removed: AdminAffRemoved[]                 // is_affiliate=false AND affiliate_blocked_at not null
  coupons: Record<string, AdminAffCoupon>    // affiliate_id → personal coupon; empty when the column does not exist yet
  summary: Record<string, AdminAffSummaryRow> | null   // null = RPC unavailable → fallback to sample computation
  totals: AdminAffTotals | null              // sums over `summary`; null with it
  attributionsCapped: boolean                // attributions.length hit the 1000 cap
  withdrawalsCapped: boolean                 // withdrawals.length hit the 300 cap
  settings: {
    holdDays: number; windowDays: number; minWithdraw: number; notifyWa: boolean; clawbackDays: number
    // migration 192 — coupon codes (absent key = enabled) and scheduled payouts (absent key = off)
    couponEnabled: boolean; couponPct: number; couponMinOrder: number
    autoPayout: boolean; payoutDay: string   // '0' Sunday … '6' Saturday
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']   // index = affiliate_payout_day
const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
// Current month in Malaysia time (UTC+8) as YYYY-MM — default for the monthly statement picker.
const currentMonthMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)
const isAutoPayout = (note: string | null) => (note ?? '').startsWith('Auto payout')
function dt(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—'
  const t = new Date(iso).getTime(); if (!Number.isFinite(t)) return '—'
  const d = new Date(t + 8 * 3600_000)
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  return withTime ? `${base} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` : base
}
const WD_STATUS: Record<string, string> = { pending: 'Pending', approved: 'Approved', paid: 'Paid', rejected: 'Rejected' }
const ATTR_STATUS: Record<string, string> = { pending: 'Pending', credited: 'Credited', reversed: 'Reversed' }
const REASON: Record<string, string> = {
  refunded: 'refunded', cancelled: 'cancelled', order_cancelled: 'order cancelled', order_refunded: 'order refunded',
  order_not_delivered: 'not delivered', affiliate_inactive: 'affiliate inactive',
}

type Tab = 'affiliates' | 'commissions' | 'withdrawals' | 'settings'
type AffView = 'active' | 'removed'
type PerAff = { orders: number; credited: number; pending: number; clicks30: number }

function affMatch(p: { full_name: string | null; email: string | null; phone: string | null; referral_code: string | null }, q: string): boolean {
  return !q || (p.full_name ?? '').toLowerCase().includes(q) || (p.email ?? '').toLowerCase().includes(q)
    || (p.phone ?? '').includes(q) || (p.referral_code ?? '').toLowerCase().includes(q)
}

// Shared CSV writer: RFC-4180 quoting, UTF-8 BOM so Excel opens it correctly.
function downloadCsv(rows: (string | number)[][], filename: string) {
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }))
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

export function AffiliatesClient({ data }: { data: AdminAffData }) {
  const { profiles, withdrawals, attributions, clicks30ByAff, removed, coupons, summary, totals, attributionsCapped, withdrawalsCapped, settings } = data
  // router.refresh() selepas tindakan: data pelayan disegarkan, state tab kekal (dulu location.reload() → balik ke tab Affiliates).
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('affiliates')
  const [loading, setLoading] = useState<string | null>(null)
  const [expandedWd, setExpandedWd] = useState<string | null>(null)
  const [adminNote, setAdminNote] = useState('')
  const [inviteLink, setInviteLink] = useState('')
  const [inviteCopied, setInviteCopied] = useState(false)
  const [generatingInvite, setGeneratingInvite] = useState(false)
  const [affiliateSearch, setAffiliateSearch] = useState('')
  const [affView, setAffView] = useState<AffView>('active')
  const [commissionSearch, setCommissionSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'credited' | 'reversed'>('all')
  const [stmtMonth, setStmtMonth] = useState(currentMonthMY)
  const [cfg, setCfg] = useState({
    holdDays: String(settings.holdDays), windowDays: String(settings.windowDays),
    minWithdraw: String(settings.minWithdraw), notifyWa: settings.notifyWa,
    clawbackDays: String(settings.clawbackDays),
    couponEnabled: settings.couponEnabled, couponPct: String(settings.couponPct), couponMinOrder: String(settings.couponMinOrder),
    autoPayout: settings.autoPayout, payoutDay: settings.payoutDay,
  })
  const [savingCfg, setSavingCfg] = useState(false)

  const affiliates    = useMemo(() => profiles.filter(p => p.is_affiliate), [profiles])
  const pendingWds    = useMemo(() => withdrawals.filter(w => w.status === 'pending' || w.status === 'approved'), [withdrawals])
  // Stat cards: exact totals from the RPC when available, else the sample-based numbers as before.
  const paidTotal     = useMemo(() => totals ? totals.wdPaid : withdrawals.filter(w => w.status === 'paid').reduce((s, w) => s + Number(w.amount), 0), [totals, withdrawals])
  const pendingTotal  = useMemo(() => totals ? totals.pending : attributions.filter(a => a.status === 'pending').reduce((s, a) => s + a.amount, 0), [totals, attributions])
  const creditedTotal = useMemo(() => totals ? totals.credited : attributions.filter(a => a.status === 'credited').reduce((s, a) => s + a.amount, 0), [totals, attributions])
  const openWdCount   = totals ? totals.wdOpen : pendingWds.length
  const sampleOnly    = summary === null && (attributionsCapped || withdrawalsCapped)

  // Per-affiliate numbers (Orders / Credited / Pending / Clicks 30d): RPC rows, else computed from the sample.
  const perAff = useMemo(() => {
    const m: Record<string, PerAff> = {}
    if (summary) {
      for (const [id, s] of Object.entries(summary)) m[id] = { orders: s.orders, credited: s.credited, pending: s.pending, clicks30: s.clicks30 }
      return m
    }
    const orders: Record<string, Set<string>> = {}
    for (const a of attributions) {
      const e = (m[a.affiliateId] ??= { orders: 0, credited: 0, pending: 0, clicks30: 0 })
      if (a.status !== 'reversed') (orders[a.affiliateId] ??= new Set()).add(`${a.source}:${a.orderId}`)
      if (a.status === 'credited') e.credited += a.amount
      if (a.status === 'pending') e.pending += a.amount
    }
    for (const [id, set] of Object.entries(orders)) m[id].orders = set.size
    for (const [id, n] of Object.entries(clicks30ByAff)) (m[id] ??= { orders: 0, credited: 0, pending: 0, clicks30: 0 }).clicks30 = n
    return m
  }, [summary, attributions, clicks30ByAff])

  const filteredAffiliates = useMemo(() => {
    const q = affiliateSearch.trim().toLowerCase()
    return q ? affiliates.filter(p => affMatch(p, q)) : affiliates
  }, [affiliates, affiliateSearch])
  const filteredRemoved = useMemo(() => {
    const q = affiliateSearch.trim().toLowerCase()
    return q ? removed.filter(p => affMatch(p, q)) : removed
  }, [removed, affiliateSearch])

  const filteredCommissions = useMemo(() => {
    const q = commissionSearch.trim().toLowerCase()
    return attributions.filter(a =>
      (statusFilter === 'all' || a.status === statusFilter) &&
      (!q || (a.affiliateName ?? '').toLowerCase().includes(q) || (a.affiliateEmail ?? '').toLowerCase().includes(q)
        || (a.orderNumber ?? '').toLowerCase().includes(q) || a.productName.toLowerCase().includes(q)))
  }, [attributions, commissionSearch, statusFilter])

  function exportCsv() {
    downloadCsv([
      ['Date', 'Affiliate', 'Email', 'Order', 'Source', 'Product', 'Net sales (RM)', 'Rate (%)', 'Commission (RM)', 'Status', 'Credit after'],
      ...filteredCommissions.map(a => [
        dt(a.createdAt), a.affiliateName ?? '', a.affiliateEmail ?? '', a.orderNumber ?? a.orderId,
        a.lpSlug ? `Promo ${a.lpSlug}` : a.source === 'lp_guest' ? 'Guest' : 'Store',
        a.productName, a.net.toFixed(2), (a.rate * 100).toFixed(1), a.amount.toFixed(2), ATTR_STATUS[a.status], dt(a.creditAfter),
      ]),
    ], `affiliate-commissions-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  function exportWithdrawalsCsv() {
    downloadCsv([
      ['requested_at', 'affiliate', 'email', 'phone', 'amount', 'bank_name', 'bank_account', 'account_name', 'status', 'processed_at', 'paid_at', 'processed_by', 'admin_note'],
      ...withdrawals.map(w => [
        dt(w.requested_at, true), w.affiliate?.full_name ?? '', w.affiliate?.email ?? '', w.affiliate?.phone ?? '',
        Number(w.amount).toFixed(2), w.bank_name, w.bank_account, w.account_name, WD_STATUS[w.status] ?? w.status,
        w.processed_at ? dt(w.processed_at, true) : '', w.paid_at ? dt(w.paid_at, true) : '',
        w.processed_by_name ?? w.processed_by ?? '', w.admin_note ?? '',
      ]),
    ], `affiliate-withdrawals-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  // Server-built statement for ALL affiliates in the month (credited, reversed, paid out, balance) — opens in a new tab.
  function openStatement() {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(stmtMonth)) { toast.error('Pick a month'); return }
    window.open(`/api/admin/affiliates/statement?month=${stmtMonth}`, '_blank', 'noopener')
  }

  async function generateInvite() {
    setGeneratingInvite(true)
    const res = await fetch('/api/admin/affiliates/invite', { method: 'POST' })
    const j = await res.json().catch(() => ({}))
    setGeneratingInvite(false)
    if (!res.ok) { toast.error(j.error ?? 'Could not generate link'); return }
    setInviteLink(j.link)
  }
  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteLink); setInviteCopied(true); toast.success('Link copied'); setTimeout(() => setInviteCopied(false), 1500) }
    catch { toast.error('Copy failed') }
  }
  async function removeAffiliate(id: string) {
    const name = profiles.find(p => p.id === id)?.full_name ?? 'this user'
    if (!window.confirm(`Remove ${name} from the affiliate program? Their links stop earning and they cannot rejoin until you reactivate them here. Pending commission is held, not voided.`)) return
    setLoading(id)
    const res = await fetch(`/api/admin/affiliates/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_affiliate: false }) })
    const j = await res.json().catch(() => ({}))
    setLoading(null)
    if (!res.ok) { toast.error(j.error ?? 'Failed'); return }
    toast.success('Removed'); router.refresh()
  }
  // Same endpoint as Remove, with is_affiliate: true → clears affiliate_blocked_at; held pending commission resumes crediting.
  async function reactivateAffiliate(id: string) {
    setLoading(id)
    const res = await fetch(`/api/admin/affiliates/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_affiliate: true }) })
    const j = await res.json().catch(() => ({}))
    setLoading(null)
    if (!res.ok) { toast.error(j.error ?? 'Failed'); return }
    toast.success('Reactivated'); router.refresh()
  }
  async function updateWithdrawal(id: string, status: 'approved' | 'rejected' | 'paid') {
    if (status === 'paid' && !window.confirm('Confirm the transfer has been made to the affiliate\'s bank account?')) return
    setLoading(id)
    const res = await fetch(`/api/admin/affiliates/withdrawals/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, admin_note: adminNote || undefined }) })
    const j = await res.json().catch(() => ({}))
    setLoading(null)
    if (!res.ok) { toast.error(j.error ?? 'Failed'); return }
    toast.success(`Status: ${WD_STATUS[status]}`); setAdminNote(''); router.refresh()
  }
  async function saveSettings() {
    const hold = parseInt(cfg.holdDays, 10), win = parseInt(cfg.windowDays, 10), min = parseFloat(cfg.minWithdraw), cb = parseInt(cfg.clawbackDays, 10)
    if (!Number.isFinite(hold) || hold < 0 || hold > 60) { toast.error('Hold period must be 0–60 days'); return }
    if (!Number.isFinite(win) || win < 1 || win > 365) { toast.error('Click window must be 1–365 days'); return }
    if (!Number.isFinite(min) || min < 1 || min > 10000) { toast.error('Minimum withdrawal must be 1–10000'); return }
    if (!Number.isFinite(cb) || cb < 0 || cb > 365) { toast.error('Clawback window must be 0–365 days'); return }
    const pct = parseInt(cfg.couponPct, 10), minOrder = parseFloat(cfg.couponMinOrder)
    if (!Number.isFinite(pct) || pct < 1 || pct > 50) { toast.error('Coupon discount must be 1–50%'); return }
    if (!Number.isFinite(minOrder) || minOrder < 0 || minOrder > 1000) { toast.error('Coupon minimum order must be 0–1000'); return }
    if (!/^[0-6]$/.test(cfg.payoutDay)) { toast.error('Pick a payout day'); return }
    setSavingCfg(true)
    const pairs: [string, string][] = [
      ['affiliate_hold_days', String(hold)], ['affiliate_window_days', String(win)],
      ['affiliate_min_withdraw', String(min)], ['affiliate_notify_wa', cfg.notifyWa ? 'on' : 'off'],
      ['affiliate_clawback_days', String(cb)],
      // migration 192
      ['affiliate_coupon_enabled', cfg.couponEnabled ? 'on' : 'off'],
      ['affiliate_coupon_pct', String(pct)], ['affiliate_coupon_min_order', String(minOrder)],
      ['affiliate_auto_payout', cfg.autoPayout ? 'on' : 'off'], ['affiliate_payout_day', cfg.payoutDay],
    ]
    let ok = true
    for (const [key, value] of pairs) {
      const r = await fetch('/api/admin/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) })
      if (!r.ok) ok = false
    }
    setSavingCfg(false)
    if (ok) toast.success('Settings saved'); else toast.error('Some settings could not be saved')
  }

  const tabs: { k: Tab; label: string; n?: number }[] = [
    { k: 'affiliates',  label: 'Affiliates',  n: affiliates.length },
    { k: 'commissions', label: 'Commissions', n: attributions.length || undefined },
    { k: 'withdrawals', label: 'Withdrawals', n: openWdCount || undefined },
    { k: 'settings',    label: 'Settings' },
  ]

  return (
    <div className="p-4 md:p-6">
      <div className="mb-5">
        <h1 className="text-xl font-bold text-gray-900">Affiliate Program</h1>
        <p className="text-sm text-gray-500 mt-0.5">Rate per product · commission held {settings.holdDays} days after delivered &amp; paid · {settings.windowDays}-day click window · customers join themselves at /affiliate/join</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat icon={Users}            label="Active affiliates"    value={String(affiliates.length)} />
        <Stat icon={Hourglass}        label="Commission pending"   value={rm(pendingTotal)} />
        <Stat icon={ShieldCheck}      label="Commission credited"  value={rm(creditedTotal)} />
        <Stat icon={CircleDollarSign} label="Withdrawals paid"     value={rm(paidTotal)} sub={openWdCount ? `${openWdCount} awaiting action` : undefined} />
      </div>
      {sampleOnly && (
        <p className="-mt-3 mb-5 text-[11px] text-gray-500">Totals are computed from the latest {attributions.length} commissions and {withdrawals.length} withdrawals only (summary RPC unavailable).</p>
      )}

      <div className="flex gap-1 mb-4 bg-gray-100 p-1 rounded-xl w-fit flex-wrap">
        {tabs.map(t => (
          <button key={t.k} onClick={() => setTab(t.k)}
            className={`px-3.5 py-1.5 text-sm font-semibold rounded-lg ${tab === t.k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            {t.label}{t.n ? <span className="ml-1.5 text-xs text-gray-400 tabular-nums">{t.n}</span> : null}
          </button>
        ))}
      </div>

      {/* ── AFFILIATES ── */}
      {tab === 'affiliates' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-sm font-semibold text-gray-900">Invite link</p>
                <p className="text-xs text-gray-500 mt-0.5">Single use, valid 30 days. Anyone can also join on their own at /affiliate/join.</p>
              </div>
              <button onClick={generateInvite} disabled={generatingInvite}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 disabled:opacity-50">
                <Link2 className="h-4 w-4" /> {generatingInvite ? 'Generating…' : 'Generate link'}
              </button>
            </div>
            {inviteLink && (
              <div className="mt-3 flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
                <span className="text-xs text-gray-700 flex-1 truncate font-mono">{inviteLink}</span>
                <button onClick={copyInvite} className="text-gray-600 hover:text-gray-900 shrink-0">{inviteCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3 flex-wrap">
              <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
                {([['active', 'Active', affiliates.length], ['removed', 'Removed', removed.length]] as const).map(([k, l, n]) => (
                  <button key={k} onClick={() => setAffView(k)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md ${affView === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                    {l} <span className="tabular-nums font-normal text-gray-400">({n})</span>
                  </button>
                ))}
              </div>
              <div className="ml-auto relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                <input value={affiliateSearch} onChange={e => setAffiliateSearch(e.target.value)} placeholder="Name, email, phone, code"
                  className="pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300 w-56" />
              </div>
            </div>
            {affView === 'removed' ? (
              filteredRemoved.length === 0 ? (
                <p className="px-5 py-8 text-sm text-gray-500 text-center">{affiliateSearch ? 'No matches' : 'No removed affiliates'}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[760px]">
                    <thead>
                      <tr className="border-b border-gray-100 text-[11px] text-gray-500">
                        <th className="px-5 py-2.5 text-left font-medium">Name</th>
                        <th className="px-3 py-2.5 text-left font-medium">Code</th>
                        <th className="px-3 py-2.5 text-left font-medium">Removed</th>
                        <th className="px-3 py-2.5 text-right font-medium">Orders</th>
                        <th className="px-3 py-2.5 text-right font-medium">Credited</th>
                        <th className="px-3 py-2.5 text-right font-medium">Pending</th>
                        <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                        <th className="px-5 py-2.5 text-right font-medium"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredRemoved.map(r => {
                        const s = perAff[r.id]
                        return (
                          <tr key={r.id} className="hover:bg-gray-50/60">
                            <td className="px-5 py-3">
                              <div className="font-semibold text-gray-700">{r.full_name ?? '—'}</div>
                              <div className="text-xs text-gray-500">{r.email}{r.phone ? ` · ${r.phone}` : ''}</div>
                            </td>
                            <td className="px-3 py-3"><span className="font-mono text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-md px-1.5 py-0.5">{r.referral_code ?? '—'}</span></td>
                            <td className="px-3 py-3 text-gray-500 whitespace-nowrap">{dt(r.affiliate_blocked_at)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-gray-700">{s?.orders ?? 0}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-gray-900">{rm(s?.credited ?? 0)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-gray-500">{rm(s?.pending ?? 0)}{(s?.pending ?? 0) > 0 && <span className="block text-[10px] text-gray-400">held while removed</span>}</td>
                            <td className={`px-3 py-3 text-right tabular-nums font-semibold ${r.affiliate_balance < 0 ? 'text-red-700' : 'text-gray-900'}`}>{rm(r.affiliate_balance)}</td>
                            <td className="px-5 py-3 text-right">
                              <button onClick={() => reactivateAffiliate(r.id)} disabled={loading === r.id}
                                className="text-xs font-semibold text-white bg-gray-900 rounded-lg px-2.5 py-1 hover:bg-gray-800 disabled:opacity-40">
                                {loading === r.id ? '…' : 'Reactivate'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredAffiliates.length === 0 ? (
              <p className="px-5 py-8 text-sm text-gray-500 text-center">{affiliateSearch ? 'No matches' : 'No affiliates yet'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[880px]">
                  <thead>
                    <tr className="border-b border-gray-100 text-[11px] text-gray-500">
                      <th className="px-5 py-2.5 text-left font-medium">Name</th>
                      <th className="px-3 py-2.5 text-left font-medium">Code</th>
                      <th className="px-3 py-2.5 text-left font-medium">Coupon</th>
                      <th className="px-3 py-2.5 text-left font-medium">Joined</th>
                      <th className="px-3 py-2.5 text-right font-medium">Clicks 30d</th>
                      <th className="px-3 py-2.5 text-right font-medium">Orders</th>
                      <th className="px-3 py-2.5 text-right font-medium">Credited</th>
                      <th className="px-3 py-2.5 text-right font-medium">Pending</th>
                      <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                      <th className="px-5 py-2.5 text-right font-medium"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredAffiliates.map(a => {
                      const s = perAff[a.id]
                      const coupon = coupons[a.id]
                      return (
                        <tr key={a.id} className="hover:bg-gray-50/60">
                          <td className="px-5 py-3">
                            <div className="font-semibold text-gray-900">{a.full_name ?? '—'}</div>
                            <div className="text-xs text-gray-500">{a.email}{a.phone ? ` · ${a.phone}` : ''}</div>
                          </td>
                          <td className="px-3 py-3"><span className="font-mono text-xs text-gray-900 bg-gray-100 border border-gray-200 rounded-md px-1.5 py-0.5">{a.referral_code ?? '—'}</span></td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            {coupon ? (
                              <span className={`font-mono text-xs border rounded-md px-1.5 py-0.5 ${coupon.active ? 'text-gray-900 bg-gray-50 border-gray-200' : 'text-gray-400 bg-white border-gray-200'}`}>
                                {coupon.code}{!coupon.active && ' · paused'}{coupon.uses > 0 && ` · ${coupon.uses} ${coupon.uses === 1 ? 'use' : 'uses'}`}
                              </span>
                            ) : <span className="text-gray-400">—</span>}
                          </td>
                          <td className="px-3 py-3 text-gray-500 whitespace-nowrap">{dt(a.created_at)}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-700">{s?.clicks30 ?? 0}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-700">{s?.orders ?? 0}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-900">{rm(s?.credited ?? 0)}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-500">{rm(s?.pending ?? 0)}</td>
                          <td className={`px-3 py-3 text-right tabular-nums font-semibold ${Number(a.affiliate_balance) < 0 ? 'text-red-700' : 'text-gray-900'}`}>{rm(Number(a.affiliate_balance))}{Number(a.affiliate_balance) < 0 && <span className="block text-[10px] font-normal text-red-700">owed · refund after payout</span>}</td>
                          <td className="px-5 py-3 text-right">
                            <button onClick={() => removeAffiliate(a.id)} disabled={loading === a.id}
                              className="text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg px-2 py-1 hover:bg-gray-50 disabled:opacity-40">
                              {loading === a.id ? '…' : 'Remove'}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── COMMISSIONS ── */}
      {tab === 'commissions' && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3 flex-wrap">
            <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
              {([['all', 'All'], ['pending', 'Pending'], ['credited', 'Credited'], ['reversed', 'Reversed']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setStatusFilter(k)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md ${statusFilter === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>{l}</button>
              ))}
            </div>
            {attributionsCapped && <span className="text-xs text-gray-400">Showing latest {attributions.length}</span>}
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                <input value={commissionSearch} onChange={e => setCommissionSearch(e.target.value)} placeholder="Affiliate, order, product"
                  className="pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300 w-52" />
              </div>
              <button onClick={exportCsv} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 border border-gray-200 px-2.5 py-1.5 rounded-lg hover:bg-gray-50">
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>
          <div className="px-5 py-2.5 border-b border-gray-100 bg-gray-50/60 flex items-center gap-3 flex-wrap">
            <span className="text-xs font-semibold text-gray-700">Monthly statement CSV</span>
            <input type="month" value={stmtMonth} onChange={e => setStmtMonth(e.target.value)} aria-label="Statement month"
              className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-gray-300" />
            <button onClick={openStatement} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-2.5 py-1.5 rounded-lg hover:bg-gray-50">
              <FileText className="h-3.5 w-3.5" /> Open statement
            </button>
            <span className="text-[11px] text-gray-500">All affiliates: credited, reversed, paid out, balance (for accounts / CP58)</span>
          </div>
          {filteredCommissions.length === 0 ? (
            <p className="px-5 py-10 text-sm text-gray-500 text-center">{attributions.length === 0 ? 'No commission yet. Set a rate on products (Products → Komisen Affiliate) and share links.' : 'No matches'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[920px]">
                <thead>
                  <tr className="border-b border-gray-100 text-[11px] text-gray-500">
                    <th className="px-5 py-2.5 text-left font-medium">Date</th>
                    <th className="px-3 py-2.5 text-left font-medium">Affiliate</th>
                    <th className="px-3 py-2.5 text-left font-medium">Order</th>
                    <th className="px-3 py-2.5 text-left font-medium">Product</th>
                    <th className="px-3 py-2.5 text-right font-medium">Net sales</th>
                    <th className="px-3 py-2.5 text-right font-medium">Rate</th>
                    <th className="px-3 py-2.5 text-right font-medium">Commission</th>
                    <th className="px-5 py-2.5 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredCommissions.slice(0, 300).map(a => (
                    <tr key={a.id} className="hover:bg-gray-50/60">
                      <td className="px-5 py-2.5 text-gray-600 whitespace-nowrap">{dt(a.createdAt)}</td>
                      <td className="px-3 py-2.5">
                        <div className="text-gray-900">{a.affiliateName ?? '—'}</div>
                        <div className="text-[11px] text-gray-500">{a.affiliateEmail}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-xs text-gray-900">{a.orderNumber ?? a.orderId.slice(0, 8)}</div>
                        <div className="text-[11px] text-gray-500">{a.lpSlug ? `Promo ${a.lpSlug}` : a.source === 'lp_guest' ? 'Guest' : 'Store'}{a.clickedAt ? ` · clicked ${dt(a.clickedAt)}` : ''}</div>
                      </td>
                      <td className="px-3 py-2.5 text-gray-700">{a.productName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{rm(a.net)}{a.gross > a.net ? <span className="block text-[11px] text-gray-400 line-through">{rm(a.gross)}</span> : null}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-500">{(a.rate * 100).toFixed(1)}%</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${a.status === 'reversed' ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{rm(a.amount)}</td>
                      <td className="px-5 py-2.5">
                        <div className={`text-xs font-semibold ${a.status === 'credited' ? 'text-gray-900' : a.status === 'reversed' ? 'text-gray-400' : 'text-gray-600'}`}>{ATTR_STATUS[a.status]}</div>
                        <div className="text-[11px] text-gray-500">
                          {a.status === 'credited' ? dt(a.creditedAt)
                            : a.status === 'reversed' ? (REASON[a.reversedReason ?? ''] ?? a.reversedReason ?? '')
                            : a.creditAfter ? `credit ${dt(a.creditAfter)}` : 'not delivered yet'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredCommissions.length > 300 && <p className="px-5 py-2.5 text-xs text-gray-500 border-t border-gray-100">Showing 300 of {filteredCommissions.length}. Export CSV for the full list.</p>}
            </div>
          )}
        </div>
      )}

      {/* ── WITHDRAWALS ── */}
      {tab === 'withdrawals' && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3 flex-wrap">
            <h2 className="text-sm font-semibold text-gray-900">Withdrawal requests</h2>
            <span className="text-xs text-gray-400 tabular-nums">{withdrawals.length}</span>
            {withdrawalsCapped && <span className="text-xs text-gray-400">Showing latest {withdrawals.length}</span>}
            <button onClick={exportWithdrawalsCsv} disabled={withdrawals.length === 0}
              className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-gray-600 border border-gray-200 px-2.5 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-40">
              <Download className="h-3.5 w-3.5" /> Download CSV
            </button>
          </div>
          {withdrawals.length === 0 ? (
            <p className="px-5 py-12 text-sm text-gray-500 text-center">No withdrawal requests</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {withdrawals.map(w => {
                const open = expandedWd === w.id
                const actionable = w.status === 'pending' || w.status === 'approved'
                return (
                  <div key={w.id} className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-gray-900">{w.affiliate?.full_name ?? '—'}</span>
                          <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md border ${w.status === 'paid' ? 'border-gray-900 text-gray-900' : w.status === 'rejected' ? 'border-gray-200 text-gray-400' : 'border-gray-300 text-gray-700'}`}>{WD_STATUS[w.status] ?? w.status}</span>
                          {isAutoPayout(w.admin_note) && (
                            <span title="Created automatically on payout day" className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600">Auto</span>
                          )}
                        </div>
                        <div className="text-xs text-gray-500 mt-0.5">{w.affiliate?.email}{w.affiliate?.phone ? ` · ${w.affiliate.phone}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-base font-bold tabular-nums text-gray-900">{rm(Number(w.amount))}</div>
                        <div className="text-[11px] text-gray-500">{dt(w.requested_at)}{w.processed_at ? ` → ${dt(w.processed_at)}` : ''}</div>
                        {w.processed_by_name && <div className="text-[11px] text-gray-500">Processed by {w.processed_by_name}{w.processed_at ? ` · ${dt(w.processed_at, true)}` : ''}</div>}
                        {w.paid_at && <div className="text-[11px] text-gray-900">Paid {dt(w.paid_at, true)}</div>}
                      </div>
                      <button onClick={() => { setExpandedWd(open ? null : w.id); setAdminNote('') }} className="text-gray-400 hover:text-gray-700">
                        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                    </div>
                    {open && (
                      <div className="mt-3 space-y-3 max-w-xl">
                        <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 text-sm space-y-1">
                          <div className="flex justify-between gap-3"><span className="text-gray-500">Bank</span><span className="font-medium text-gray-900">{w.bank_name}</span></div>
                          <div className="flex justify-between gap-3"><span className="text-gray-500">Account number</span><span className="font-mono font-medium text-gray-900 select-all">{w.bank_account}</span></div>
                          <div className="flex justify-between gap-3"><span className="text-gray-500">Account name</span><span className="font-medium text-gray-900">{w.account_name}</span></div>
                        </div>
                        {w.admin_note && <p className="text-xs text-gray-700 border border-gray-200 rounded-lg px-3 py-2">{w.admin_note}</p>}
                        {actionable && (
                          <div className="space-y-2">
                            <textarea value={adminNote} onChange={e => setAdminNote(e.target.value)} rows={2} placeholder="Admin note (optional: transfer reference, reason for rejection)"
                              className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none" />
                            <div className="flex gap-2 flex-wrap">
                              {w.status === 'pending' && (
                                <button onClick={() => updateWithdrawal(w.id, 'approved')} disabled={loading === w.id}
                                  className="px-3.5 py-2 border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50 disabled:opacity-50">Approve</button>
                              )}
                              <button onClick={() => updateWithdrawal(w.id, 'paid')} disabled={loading === w.id}
                                className="px-3.5 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 disabled:opacity-50">{loading === w.id ? '…' : 'Mark as paid'}</button>
                              <button onClick={() => updateWithdrawal(w.id, 'rejected')} disabled={loading === w.id}
                                className="px-3.5 py-2 border border-gray-200 text-gray-600 text-sm font-semibold rounded-xl hover:bg-gray-50 disabled:opacity-50">Reject (return balance)</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── SETTINGS ── */}
      {tab === 'settings' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 max-w-xl space-y-5">
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-gray-500" />
            <h2 className="text-sm font-semibold text-gray-900">Program settings</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Cfg label="Hold period (days)" hint="After delivered & paid">
              <input type="number" min={0} max={60} value={cfg.holdDays} onChange={e => setCfg(c => ({ ...c, holdDays: e.target.value }))} className={inputCls} />
            </Cfg>
            <Cfg label="Click window (days)" hint="Purchases within this period count">
              <input type="number" min={1} max={365} value={cfg.windowDays} onChange={e => setCfg(c => ({ ...c, windowDays: e.target.value }))} className={inputCls} />
            </Cfg>
            <Cfg label="Minimum withdrawal (RM)" hint="Minimum balance to request">
              <input type="number" min={1} step="1" value={cfg.minWithdraw} onChange={e => setCfg(c => ({ ...c, minWithdraw: e.target.value }))} className={inputCls} />
            </Cfg>
            <Cfg label="Clawback window (days)" hint="Refund within this many days of delivery deducts a credited commission; later refunds are absorbed by the company. 0 = always deduct">
              <input type="number" min={0} max={365} step="1" value={cfg.clawbackDays} onChange={e => setCfg(c => ({ ...c, clawbackDays: e.target.value }))} className={inputCls} />
            </Cfg>
          </div>
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={cfg.notifyWa} onChange={e => setCfg(c => ({ ...c, notifyWa: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-gray-900" />
            <span>
              <span className="block text-sm font-medium text-gray-900">WhatsApp to affiliates</span>
              <span className="block text-xs text-gray-500">When commission is credited and when a withdrawal is paid or rejected. Off by default (WhatsApp policy: send the minimum).</span>
            </span>
          </label>

          {/* Coupon codes (migration 192) */}
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={cfg.couponEnabled} onChange={e => setCfg(c => ({ ...c, couponEnabled: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-gray-900" />
              <span>
                <span className="block text-sm font-medium text-gray-900">Affiliate coupon codes</span>
                <span className="block text-xs text-gray-500">Each affiliate can create one personal code; customers who use it get the discount and the order is credited to that affiliate.</span>
              </span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Cfg label="Coupon discount (%)" hint="Applies to codes created from now on">
                <input type="number" min={1} max={50} step="1" value={cfg.couponPct} onChange={e => setCfg(c => ({ ...c, couponPct: e.target.value }))} className={inputCls} />
              </Cfg>
              <Cfg label="Coupon minimum order (RM)" hint="Applies to codes created from now on">
                <input type="number" min={0} max={1000} step="1" value={cfg.couponMinOrder} onChange={e => setCfg(c => ({ ...c, couponMinOrder: e.target.value }))} className={inputCls} />
              </Cfg>
            </div>
          </div>

          {/* Scheduled payouts (migration 192) */}
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={cfg.autoPayout} onChange={e => setCfg(c => ({ ...c, autoPayout: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-gray-900" />
              <span>
                <span className="block text-sm font-medium text-gray-900">Automatic payouts</span>
                <span className="block text-xs text-gray-500">On that day (Malaysia time) a withdrawal request is created automatically for every affiliate whose balance reached the minimum and who saved bank details. You still transfer and mark each as paid.</span>
              </span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Cfg label="Payout day" hint="Weekly, Malaysia time">
                <select value={cfg.payoutDay} onChange={e => setCfg(c => ({ ...c, payoutDay: e.target.value }))} className={inputCls}>
                  {WEEKDAYS.map((d, i) => <option key={d} value={String(i)}>{d}</option>)}
                </select>
              </Cfg>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button onClick={saveSettings} disabled={savingCfg} className="px-3.5 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 disabled:opacity-50">
              {savingCfg ? 'Saving…' : 'Save'}
            </button>
            <p className="text-xs text-gray-500">Commission rates are set per product: Products → Komisen Affiliate (%).</p>
          </div>
          <div className="border-t border-gray-100 pt-4 text-xs text-gray-500 space-y-1">
            <p className="flex items-center gap-1.5"><MousePointerClick className="h-3.5 w-3.5" /> Clicks are recorded server-side when a customer opens a ?aff=CODE link (product, promo page or store).</p>
            <p className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> An hourly cron credits commission past its hold period, after re-checking the order is not refunded or cancelled.</p>
          </div>
        </div>
      )}
    </div>
  )
}

const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-gray-300'

function Cfg({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-700 mb-1">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-gray-500 mt-1">{hint}</p>}
    </div>
  )
}

function Stat({ icon: Icon, label, value, sub }: { icon: React.ElementType; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 px-4 py-3">
      <div className="flex items-center gap-1.5 text-gray-500 mb-1">
        <Icon className="h-3.5 w-3.5" />
        <span className="text-xs">{label}</span>
      </div>
      <span className="text-xl font-bold tabular-nums text-gray-900">{value}</span>
      {sub && <span className="block text-[11px] text-gray-500">{sub}</span>}
    </div>
  )
}
