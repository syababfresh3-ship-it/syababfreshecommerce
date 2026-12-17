'use client'

// Admin → Affiliate (English by owner's decision 17 Dec 2026; monochrome, lucide icons). Product-link model:
//   • commission rate is PER PRODUCT (Products → "Komisen Affiliate (%)"), not a global rate
//   • link clicks are recorded server-side (affiliate_clicks) → attribution window & conversion
//   • commission is held N days after delivered+paid, credited by cron (affiliate_credit_due)
//   • withdrawals follow the DB state machine (pending → approved/rejected/paid; approved → paid/rejected)
//   • customers join themselves at /affiliate/join (no approval queue, no "make customer affiliate" list)
// Migration 139 + 165 + 187 + 188.
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Users, Clock, CircleDollarSign, Settings2, ChevronDown, ChevronUp, Link2, Copy, Check, Search,
  Download, MousePointerClick, ShieldCheck, Hourglass,
} from 'lucide-react'

export type AdminAffProfile = {
  id: string; full_name: string | null; email: string | null; phone: string | null
  is_affiliate: boolean; affiliate_balance: number; referral_code: string | null; created_at: string
}
export type AdminAffWithdrawal = {
  id: string; affiliate_id: string; amount: number; bank_name: string; bank_account: string; account_name: string
  status: string; admin_note: string | null; requested_at: string; processed_at: string | null
  affiliate: { full_name: string | null; email: string | null; phone: string | null } | null
}
export type AdminAffAttr = {
  id: string; affiliateId: string; affiliateName: string | null; affiliateEmail: string | null
  source: 'order' | 'lp_guest'; orderId: string; orderNumber: string | null; lpSlug: string | null
  productName: string; gross: number; net: number; rate: number; amount: number
  status: 'pending' | 'credited' | 'reversed'; createdAt: string; clickedAt: string | null
  creditAfter: string | null; creditedAt: string | null; reversedReason: string | null
}
export type AdminAffData = {
  profiles: AdminAffProfile[]
  withdrawals: AdminAffWithdrawal[]
  attributions: AdminAffAttr[]
  clicks30ByAff: Record<string, number>
  settings: { holdDays: number; windowDays: number; minWithdraw: number; notifyWa: boolean; clawbackDays: number }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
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

export function AffiliatesClient({ data }: { data: AdminAffData }) {
  const { profiles, withdrawals, attributions, clicks30ByAff, settings } = data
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
  const [commissionSearch, setCommissionSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'credited' | 'reversed'>('all')
  const [cfg, setCfg] = useState({
    holdDays: String(settings.holdDays), windowDays: String(settings.windowDays),
    minWithdraw: String(settings.minWithdraw), notifyWa: settings.notifyWa,
    clawbackDays: String(settings.clawbackDays),
  })
  const [savingCfg, setSavingCfg] = useState(false)

  const affiliates    = useMemo(() => profiles.filter(p => p.is_affiliate), [profiles])
  const pendingWds    = useMemo(() => withdrawals.filter(w => w.status === 'pending' || w.status === 'approved'), [withdrawals])
  const paidTotal     = useMemo(() => withdrawals.filter(w => w.status === 'paid').reduce((s, w) => s + Number(w.amount), 0), [withdrawals])
  const pendingTotal  = useMemo(() => attributions.filter(a => a.status === 'pending').reduce((s, a) => s + a.amount, 0), [attributions])
  const creditedTotal = useMemo(() => attributions.filter(a => a.status === 'credited').reduce((s, a) => s + a.amount, 0), [attributions])

  // Per-affiliate summary
  const perAff = useMemo(() => {
    const m: Record<string, { orders: Set<string>; credited: number; pending: number }> = {}
    for (const a of attributions) {
      const e = (m[a.affiliateId] ??= { orders: new Set(), credited: 0, pending: 0 })
      if (a.status !== 'reversed') e.orders.add(`${a.source}:${a.orderId}`)
      if (a.status === 'credited') e.credited += a.amount
      if (a.status === 'pending') e.pending += a.amount
    }
    return m
  }, [attributions])

  const filteredAffiliates = useMemo(() => {
    const q = affiliateSearch.trim().toLowerCase()
    if (!q) return affiliates
    return affiliates.filter(p =>
      (p.full_name ?? '').toLowerCase().includes(q) || (p.email ?? '').toLowerCase().includes(q)
      || (p.phone ?? '').includes(q) || (p.referral_code ?? '').toLowerCase().includes(q))
  }, [affiliates, affiliateSearch])

  const filteredCommissions = useMemo(() => {
    const q = commissionSearch.trim().toLowerCase()
    return attributions.filter(a =>
      (statusFilter === 'all' || a.status === statusFilter) &&
      (!q || (a.affiliateName ?? '').toLowerCase().includes(q) || (a.affiliateEmail ?? '').toLowerCase().includes(q)
        || (a.orderNumber ?? '').toLowerCase().includes(q) || a.productName.toLowerCase().includes(q)))
  }, [attributions, commissionSearch, statusFilter])

  function exportCsv() {
    const rows = [
      ['Date', 'Affiliate', 'Email', 'Order', 'Source', 'Product', 'Net sales (RM)', 'Rate (%)', 'Commission (RM)', 'Status', 'Credit after'],
      ...filteredCommissions.map(a => [
        dt(a.createdAt), a.affiliateName ?? '', a.affiliateEmail ?? '', a.orderNumber ?? a.orderId,
        a.lpSlug ? `Promo ${a.lpSlug}` : a.source === 'lp_guest' ? 'Guest' : 'Store',
        a.productName, a.net.toFixed(2), (a.rate * 100).toFixed(1), a.amount.toFixed(2), ATTR_STATUS[a.status], dt(a.creditAfter),
      ]),
    ]
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a'); a.href = url; a.download = `affiliate-commissions-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    URL.revokeObjectURL(url)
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
    setSavingCfg(true)
    const pairs: [string, string][] = [
      ['affiliate_hold_days', String(hold)], ['affiliate_window_days', String(win)],
      ['affiliate_min_withdraw', String(min)], ['affiliate_notify_wa', cfg.notifyWa ? 'on' : 'off'],
      ['affiliate_clawback_days', String(cb)],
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
    { k: 'withdrawals', label: 'Withdrawals', n: pendingWds.length || undefined },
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
        <Stat icon={CircleDollarSign} label="Withdrawals paid"     value={rm(paidTotal)} sub={pendingWds.length ? `${pendingWds.length} awaiting action` : undefined} />
      </div>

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
            <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3">
              <h2 className="text-sm font-semibold text-gray-900">Active affiliates</h2>
              <span className="text-xs text-gray-400 tabular-nums">{affiliates.length}</span>
              <div className="ml-auto relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                <input value={affiliateSearch} onChange={e => setAffiliateSearch(e.target.value)} placeholder="Name, email, phone, code"
                  className="pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300 w-56" />
              </div>
            </div>
            {filteredAffiliates.length === 0 ? (
              <p className="px-5 py-8 text-sm text-gray-500 text-center">{affiliateSearch ? 'No matches' : 'No affiliates yet'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[760px]">
                  <thead>
                    <tr className="border-b border-gray-100 text-[11px] text-gray-500">
                      <th className="px-5 py-2.5 text-left font-medium">Name</th>
                      <th className="px-3 py-2.5 text-left font-medium">Code</th>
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
                      return (
                        <tr key={a.id} className="hover:bg-gray-50/60">
                          <td className="px-5 py-3">
                            <div className="font-semibold text-gray-900">{a.full_name ?? '—'}</div>
                            <div className="text-xs text-gray-500">{a.email}{a.phone ? ` · ${a.phone}` : ''}</div>
                          </td>
                          <td className="px-3 py-3"><span className="font-mono text-xs text-gray-900 bg-gray-100 border border-gray-200 rounded-md px-1.5 py-0.5">{a.referral_code ?? '—'}</span></td>
                          <td className="px-3 py-3 text-gray-500 whitespace-nowrap">{dt(a.created_at)}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-700">{clicks30ByAff[a.id] ?? 0}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-700">{s?.orders.size ?? 0}</td>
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
                        </div>
                        <div className="text-xs text-gray-500 mt-0.5">{w.affiliate?.email}{w.affiliate?.phone ? ` · ${w.affiliate.phone}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-base font-bold tabular-nums text-gray-900">{rm(Number(w.amount))}</div>
                        <div className="text-[11px] text-gray-500">{dt(w.requested_at)}{w.processed_at ? ` → ${dt(w.processed_at)}` : ''}</div>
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
