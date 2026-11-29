'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Truck, Check, Loader2 } from 'lucide-react'
import { PosSheet } from '@/components/pos/sheet'
import { rm } from '@/lib/pos/money'
import { fmtKl } from '@/lib/pos/receipt'
import { normalizePhone } from '@/lib/phone'
import type { WaOrderRef } from '@/lib/pos/bank-wa'
import { DELIVER_PAY_LABEL, OrderItemsCard, CustomerLinks, type DeliverItem } from '@/components/pos/deliver/deliver-view'

// Tab Sales › Deliveries (29 Nov 2026): pesanan penghantaran terbuka (POS Deliver / Quick Order / CRM pay link, 30 hari) —
// rujuk semula barang & alamat, tanda DIBAYAR bila slip diterima, hantar invois / butiran bayar / pengesahan WhatsApp. UI EN.
interface RawItem { product_name?: string | null; variant_name?: string | null; quantity?: number | string | null; unit_price?: number | string | null }
interface DeliveryRow { id: string; order_number: string; name: string | null; phone: string | null; email: string | null; total: number | string; delivery_fee: number | string | null; discount: number | string | null; payment_method: string | null; payment_status: string | null; status: string; source: string | null; staff_name?: string | null; created_at: string; postcode: string | null; address: string | null; notes: string | null; items: RawItem[] | null; product_name: string | null; variant_name: string | null; quantity: number | null; unit_price: number | string | null }
const staffOf = (r: { source: string | null; staff_name?: string | null }) => r.staff_name || (r.source?.startsWith('whatsapp-') ? r.source.slice(9) : r.source === 'reseller' ? 'Wholesale' : (r.source ?? '—'))
const itemsOf = (r: DeliveryRow): DeliverItem[] => {
  const raw: RawItem[] = Array.isArray(r.items) && r.items.length > 0 ? r.items : [{ product_name: r.product_name, variant_name: r.variant_name, quantity: r.quantity, unit_price: r.unit_price }]
  return raw.map(i => { const qty = Number(i.quantity ?? 0); const up = Number(i.unit_price ?? 0); return { name: i.product_name ?? '—', variantName: i.variant_name ?? null, qty, unit: 'pcs' as const, unitPrice: up, lineTotal: qty * up } })
}

export function DeliveriesList({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<DeliveryRow[]>([])
  const [sel, setSel] = useState<DeliveryRow | null>(null)
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const [showAll, setShowAll] = useState(false)   // lalai: belum bayar sahaja (yang perlu tindakan kaunter)

  useEffect(() => {
    let alive = true
    fetch('/api/pos/deliver').then(r => r.json().catch(() => ({}))).then(j => { if (alive) setRows(Array.isArray(j.orders) ? j.orders : []) }).catch(() => {})
    return () => { alive = false }
  }, [refreshKey, tick])

  const markPaid = async () => {
    if (!sel) return
    setBusy(true)
    try {
      const res = await fetch(`/api/pos/deliver/${sel.id}/paid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: ref.trim() || null }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Failed'); return }
      toast.success(`#${sel.order_number} marked paid`)
      setSel(null); setRef(''); setTick(t => t + 1)
    } finally { setBusy(false) }
  }

  if (rows.length === 0) return null
  const unpaidRows = rows.filter(r => r.payment_status !== 'paid')
  const unpaid = unpaidRows.length
  const shown = showAll ? rows : unpaidRows
  const items = sel ? itemsOf(sel) : []
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0)
  const selRef: WaOrderRef | null = sel && sel.phone ? { id: sel.id, orderNo: sel.order_number, total: Number(sel.total), name: sel.name, phone: normalizePhone(sel.phone), paid: sel.payment_status === 'paid', cod: sel.payment_method === 'cod' } : null
  return (
    <>
      <div className="rounded-2xl bg-white border border-gray-200 overflow-hidden">
        <div className="px-4 py-2 flex items-center justify-between gap-2 border-b border-gray-100">
          <p className="text-[12px] font-extrabold text-gray-700 inline-flex items-center gap-1.5"><Truck className="h-4 w-4" />Deliveries · {unpaid} unpaid</p>
          <button type="button" onClick={() => setShowAll(v => !v)} className="text-[12px] font-bold text-gray-500 underline">{showAll ? 'Unpaid only' : `Show all (${rows.length})`}</button>
        </div>
        <ul className="divide-y divide-gray-100">
          {shown.length === 0 && <li className="px-4 py-4 text-[12px] text-gray-400">No unpaid delivery orders.</li>}
          {shown.map(r => (
            <li key={r.id}>
              <button type="button" onClick={() => { setSel(r); setRef('') }} className="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-gray-50">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-extrabold truncate">{r.name ?? r.phone ?? '—'} <span className="text-gray-400 font-semibold">· #{r.order_number}</span></p>
                  <p className="text-[12px] text-gray-500 truncate">{fmtKl(r.created_at)} · {staffOf(r)} · {DELIVER_PAY_LABEL[r.payment_method ?? ''] ?? r.payment_method ?? '—'}</p>
                </div>
                <div className="text-right">
                  <p className="text-[14px] font-black tabular-nums">{rm(Number(r.total))}</p>
                  <p className={`text-[10px] font-bold uppercase ${r.payment_status === 'paid' ? 'text-gray-500' : 'text-amber-700'}`}>{r.payment_status === 'paid' ? 'paid' : 'unpaid'}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <PosSheet open={!!sel} onClose={() => setSel(null)} title={sel ? `Delivery #${sel.order_number}` : ''} side="right">
        {sel && (
          <div className="space-y-3 text-[13px] pb-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-gray-500">{fmtKl(sel.created_at)} · keyed by {staffOf(sel)}</p>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${sel.payment_status === 'paid' ? 'bg-gray-900 text-white' : 'bg-amber-100 text-amber-900'}`}>{sel.payment_status === 'paid' ? 'Paid' : 'Unpaid'} · {DELIVER_PAY_LABEL[sel.payment_method ?? ''] ?? sel.payment_method ?? '—'}</span>
            </div>
            <div className="rounded-2xl bg-white border border-gray-200 p-4 space-y-1">
              <p className="font-extrabold text-[15px]">{sel.name ?? '—'} <span className="font-semibold text-gray-500">· {sel.phone ?? '—'}</span></p>
              <p className="text-gray-700 whitespace-pre-line">{[sel.address, sel.postcode].filter(Boolean).join(', ') || 'No address'}</p>
              {sel.email && <p className="text-gray-500">{sel.email}</p>}
              {sel.notes && <p className="text-gray-500">Notes: {sel.notes}</p>}
              <p className="text-gray-400 text-[12px]">Status: {sel.status}</p>
            </div>
            <OrderItemsCard items={items} subtotal={subtotal} discount={Number(sel.discount ?? 0)} deliveryFee={Number(sel.delivery_fee ?? 0)} total={Number(sel.total)} />
            {sel.payment_status !== 'paid' && (
              <div className="space-y-2 rounded-2xl border border-gray-200 p-3">
                <input value={ref} onChange={e => setRef(e.target.value)} placeholder="Slip / transaction reference (optional)" className="w-full h-12 px-4 rounded-xl border border-gray-300 text-[14px]" />
                <button type="button" disabled={busy} onClick={markPaid} className="w-full h-14 rounded-2xl text-white text-[15px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: '#111827' }}>
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} Mark paid — slip received
                </button>
                <p className="text-[12px] text-gray-500">Only after you have seen the transfer slip or bank notification. Online payments via the pay link mark themselves.</p>
              </div>
            )}
            {selRef && <CustomerLinks o={selRef} />}
            <p className="text-[12px] text-gray-400">Packing, courier booking and tracking stay in Admin › Orders.</p>
          </div>
        )}
      </PosSheet>
    </>
  )
}
