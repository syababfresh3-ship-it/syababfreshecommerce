'use client'

import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { rm } from '@/lib/pos/money'

// Kad "Sales team" dalam dashboard POS (175; pemilik 29 Nov: "sekali dalam dashboard je") — menggantikan page Sales Commission.
// Data /api/admin/pos/commission ikut julat tarikh dashboard: jualan DIBAYAR per team sale — kaunter (Sold by) + hantar/online
// (owner pelanggan), pecahan borong vs runcit. Kadar komisen di luar sistem; CSV untuk kiraan.
interface Row { cashierId: string | null; name: string; profileId: string | null; active: boolean; posCount: number; posRevenue: number; posWholesaleRevenue: number; onlineCount: number; onlineRevenue: number; onlineWholesaleRevenue: number; total: number }

export function SalesTeamCard({ from, to }: { from: string; to: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const qs = `from=${from}&to=${to}`
  useEffect(() => {
    let alive = true
    fetch(`/api/admin/pos/commission?${qs}`).then(async res => {
      const j = await res.json().catch(() => ({}))
      if (!alive) return
      if (!res.ok) { setErr(j.error ?? 'Failed to load'); setRows([]); return }
      setErr(null); setRows(j.rows ?? [])
    }).catch(() => { if (alive) { setErr('Failed to load'); setRows([]) } })
    return () => { alive = false }
  }, [qs])
  const sum = (rows ?? []).reduce((a, r) => ({ ws: a.ws + r.posWholesaleRevenue + r.onlineWholesaleRevenue, total: a.total + r.total }), { ws: 0, total: 0 })
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div><h2 className="text-sm font-semibold text-gray-900">Sales team</h2><p className="text-xs text-gray-500">Paid sales only. Counter sales go to the salesperson on the ticket (Sold by); delivery and online orders to the customer&rsquo;s owner. Wholesale = Wholesale tickets + wholesale delivery orders. Set who is sales team under Cashiers &amp; Access.</p></div>
        <a href={`/api/admin/pos/commission?${qs}&format=csv`} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 text-sm font-semibold bg-white shrink-0"><Download className="h-4 w-4" /> CSV</a>
      </div>
      {err && <p className="text-sm text-amber-800">{err}</p>}
      {rows === null && !err && <p className="py-6 text-center text-sm text-gray-400">Loading…</p>}
      {rows && rows.length === 0 && !err && <p className="py-6 text-center text-sm text-gray-400">No sales team yet — tick &ldquo;Sales&rdquo; on a cashier under Cashiers &amp; Access.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="text-left text-xs font-semibold text-gray-500"><tr>
              <th className="py-1.5 pr-3">Salesperson</th><th className="py-1.5 pr-3 text-right">Counter</th><th className="py-1.5 pr-3 text-right">Delivery / online</th><th className="py-1.5 pr-3 text-right">Wholesale</th><th className="py-1.5 pr-3 text-right">Retail</th><th className="py-1.5 text-right">Total</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => { const ws = r.posWholesaleRevenue + r.onlineWholesaleRevenue; return (
                <tr key={r.cashierId ?? '-'} className={r.cashierId ? '' : 'text-gray-500'}>
                  <td className="py-2 pr-3 font-semibold">{r.name}{!r.active && <span className="ml-1 text-xs font-normal text-gray-400">(inactive)</span>}{r.cashierId && !r.profileId && <span className="block text-xs font-normal text-amber-700">no account linked — online orders not credited</span>}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rm(r.posRevenue)}<span className="block text-xs text-gray-400">{r.posCount} {r.posCount === 1 ? 'sale' : 'sales'}</span></td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rm(r.onlineRevenue)}<span className="block text-xs text-gray-400">{r.onlineCount} {r.onlineCount === 1 ? 'order' : 'orders'}</span></td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{rm(ws)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{rm(r.total - ws)}</td>
                  <td className="py-2 text-right tabular-nums font-black">{rm(r.total)}</td>
                </tr>
              ) })}
            </tbody>
            <tfoot className="text-xs font-semibold text-gray-700"><tr><td className="pt-2 pr-3">Total</td><td /><td /><td className="pt-2 pr-3 text-right tabular-nums">{rm(sum.ws)}</td><td className="pt-2 pr-3 text-right tabular-nums">{rm(sum.total - sum.ws)}</td><td className="pt-2 text-right tabular-nums">{rm(sum.total)}</td></tr></tfoot>
          </table>
        </div>
      )}
    </section>
  )
}
