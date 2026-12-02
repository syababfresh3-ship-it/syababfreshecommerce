'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Clock, ChevronRight, ChevronLeft, PackageCheck, Phone, MessageCircle, Loader2, Banknote, QrCode, CreditCard, Smartphone, Wallet, TriangleAlert, Store, Globe, FileText, RefreshCw, Check } from 'lucide-react'
import { TenderSheet } from '@/components/pos/sales/tender-sheet'
import { OrderItemsCard } from '@/components/pos/deliver/deliver-view'
import { rm, round2 } from '@/lib/pos/money'
import { fmtKl } from '@/lib/pos/receipt'
import { normalizePhone } from '@/lib/phone'
import { usePosSession } from '@/lib/stores/pos-session'
import { usePickups, isActionable } from '@/components/pos/use-pickups'
import type { PickupRow, PickupSource, PickupCounterMethod } from '@/lib/pos/pickups'

// POS › Pickups (29 Nov 2026): semua order ambil sendiri — kaunter (pos_sales pickup), kedai online (orders) dan
// LP / Quick Order (lp_guest_orders) — dalam satu sheet supaya staf yang jaga hari itu nampak & boleh tukar status.
//   Ready      → barang dah dipack (kaunter: pickup_ready_at 176; online: status delivering + noti pelanggan)
//   Collected  → online: status delivered (+ tanda bayar bila belum: tunai/QR/kad/e-wallet, tunai masuk laci shift)
//   Take payment → kaunter: TenderSheet sedia ada (/api/pos/sales/:id/pay) — jualan direalisasi & hilang dari senarai
// Kasyer biasa dibenarkan (PIN); COD menunggu kelulusan admin tidak boleh ditukar di sini. UI EN, monokrom.

const SOURCE_LABEL: Record<PickupSource, string> = { pos: 'Counter', shop: 'Online shop', lp: 'LP / Quick Order' }
const SOURCE_ICON: Record<PickupSource, React.ElementType> = { pos: Store, shop: Globe, lp: FileText }
const PAY_LABEL: Record<string, string> = { pickup: 'Pay at pickup', cod: 'COD (pay at pickup)', bank_transfer: 'Bank transfer', fpx: 'FPX / online', ewallet: 'E-wallet (online)', paylink: 'Pay link', duitnow: 'DuitNow (online)', card: 'Card (online)', cash: 'Cash', duitnow_qr: 'DuitNow QR', card_terminal: 'Card', ewallet_terminal: 'E-wallet' }
const BUCKET_TITLE: Record<PickupRow['bucket'], string> = { overdue: 'Overdue', today: 'Today', nodate: 'No pickup date', upcoming: 'Upcoming' }
const BUCKETS: PickupRow['bucket'][] = ['overdue', 'today', 'nodate', 'upcoming']
const METHODS: { m: PickupCounterMethod; label: string; icon: React.ElementType }[] = [
  { m: 'cash', label: 'Cash', icon: Banknote },
  { m: 'duitnow_qr', label: 'DuitNow QR', icon: QrCode },
  { m: 'card_terminal', label: 'Card (terminal)', icon: CreditCard },
  { m: 'ewallet_terminal', label: 'E-wallet (terminal)', icon: Smartphone },
]

const fmtDate = (ymd: string | null) => ymd ? new Date(`${ymd}T00:00:00`).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' }) : null
const chip = 'inline-flex items-center gap-1 h-5 px-1.5 rounded-full text-[10px] font-bold'

/** Strip ringkas di Sell (dan kad "Store is closed"): bilangan pickup yang perlu tindakan hari ini. Tiada → null. */
export function PickupsStrip({ onOpen }: { onOpen: () => void }) {
  const rows = usePickups(s => s.rows)
  const act = rows.filter(isActionable)
  if (act.length === 0) return null
  const overdue = act.filter(r => r.bucket === 'overdue').length
  const ready = act.filter(r => r.stage === 'ready').length
  const names = act.slice(0, 3).map(r => r.name || `#${r.ref}`).join(', ') + (act.length > 3 ? ` +${act.length - 3} more` : '')
  return (
    <button type="button" onClick={onOpen} className="w-full h-12 rounded-2xl bg-gray-900 text-white px-3 inline-flex items-center gap-2 text-left shrink-0">
      <Clock className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-extrabold leading-tight tabular-nums">{act.length} pickup{act.length === 1 ? '' : 's'} waiting{overdue > 0 ? ` · ${overdue} overdue` : ''}{ready > 0 ? ` · ${ready} ready` : ''}</span>
        <span className="block text-[11px] text-white/70 truncate">{names}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" />
    </button>
  )
}

/** Kandungan sheet Pickups: senarai ikut bucket → butiran → tindakan. Dibalut PosSheet oleh pemanggil. */
export function PickupsSheet() {
  const { rows, loading, error, load } = usePickups()
  const registerId = usePosSession(s => s.registerId)
  const [sel, setSel] = useState<PickupRow | null>(null)
  const [mode, setMode] = useState<'detail' | 'tender' | 'collect'>('detail')
  const [busy, setBusy] = useState(false)

  useEffect(() => { load(true) }, [load])
  // Baris terpilih mungkin hilang / berubah selepas segar semula (dibayar di register lain) — ikut data terkini:
  // tiada padanan → senarai dipaparkan (nilai terbitan, tiada effect); pilihan baharu menetapkan semula sel & mode.
  const current = sel ? rows.find(r => r.source === sel.source && r.id === sel.id) ?? null : null

  const back = () => { setSel(null); setMode('detail') }
  const act = async (row: PickupRow, action: 'ready' | 'collected', method?: PickupCounterMethod) => {
    setBusy(true)
    try {
      const res = await fetch(`/api/pos/pickups/${row.source}/${row.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, method: method ?? null, register_id: registerId }) })
      const j = await res.json().catch(() => ({})) as { error?: string; code?: string; cash_recorded?: boolean; already?: boolean }
      if (!res.ok) { toast.error(j.code === 'PIN_REQUIRED' ? 'Enter the cashier PIN first (top right)' : (j.error ?? 'Failed to update pickup'), { duration: 6000 }); return }
      if (action === 'ready') toast.success(row.source === 'pos' ? 'Marked ready' : 'Marked ready — customer notified')
      else toast.success(method ? `Paid (${PAY_LABEL[method] ?? method}) & collected${j.cash_recorded ? ' · cash added to drawer' : ''}` : 'Marked collected')
      await load(true)
      if (action === 'collected') back(); else setMode('detail')
    } finally { setBusy(false) }
  }

  if (!current) {
    const groups = BUCKETS.map(b => ({ b, list: rows.filter(r => r.bucket === b) })).filter(g => g.list.length > 0)
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-[12px] text-gray-500">{rows.length === 0 && !loading ? 'No open pickups' : `${rows.length} open · last 7 days · counter, online shop, LP / Quick Order`}</p>
          <button type="button" onClick={() => load(true)} aria-label="Refresh" className="h-9 w-9 grid place-items-center rounded-xl border border-gray-200 text-gray-600"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
        {error && <div className="rounded-xl bg-amber-50 text-amber-900 text-[12px] font-semibold p-3 inline-flex items-start gap-2 w-full"><TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" />{error}</div>}
        {groups.map(g => (
          <div key={g.b} className="rounded-2xl bg-white border border-gray-200 overflow-hidden">
            <p className="px-4 py-2 text-[12px] font-extrabold text-gray-700 border-b border-gray-100 inline-flex items-center gap-1.5 w-full"><Clock className="h-4 w-4" />{BUCKET_TITLE[g.b]} ({g.list.length})</p>
            <ul className="divide-y divide-gray-100">
              {g.list.map(r => {
                const Icon = SOURCE_ICON[r.source]
                return (
                  <li key={`${r.source}:${r.id}`}>
                    <button type="button" onClick={() => { setSel(r); setMode('detail') }} className="w-full px-4 py-3 flex items-center gap-3 text-left">
                      <span className="h-10 w-10 shrink-0 grid place-items-center rounded-xl bg-gray-100 text-gray-700"><Icon className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[14px] font-bold text-gray-900 truncate">{r.name || '(no name)'}</span>
                          {r.stage === 'ready' && <span className={`${chip} bg-gray-900 text-white`}><PackageCheck className="h-3 w-3" />Ready</span>}
                          {r.stage === 'approval' && <span className={`${chip} bg-amber-50 text-amber-800 border border-amber-300`}>Approval</span>}
                        </span>
                        <span className="block text-[12px] text-gray-500 truncate">#{r.ref} · {SOURCE_LABEL[r.source]} · {r.items.length} item{r.items.length === 1 ? '' : 's'}{r.pickup_date ? ` · ${fmtDate(r.pickup_date)}` : ''}{r.by ? ` · by ${r.by}` : ''}</span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block text-[14px] font-black tabular-nums text-gray-900">{rm(r.total)}</span>
                        <span className={`block text-[11px] font-bold ${r.paid ? 'text-gray-500' : 'text-gray-900'}`}>{r.paid ? 'Paid' : `To pay ${rm(r.balance_due)}`}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-gray-400 shrink-0" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    )
  }

  const r = current
  const Icon = SOURCE_ICON[r.source]
  const subtotal = round2(r.items.reduce((s, i) => s + i.lineTotal, 0))
  const discount = Math.max(0, round2(subtotal - r.total))
  const phone = r.phone ? normalizePhone(r.phone) : ''

  if (mode === 'tender' && r.source === 'pos') {
    return <TenderSheet saleId={r.id} kind="pay" amount={r.balance_due} allowCredit={!!r.phone} registerId={registerId} onCancel={() => setMode('detail')} onDone={() => { toast.success('Payment taken — pickup collected'); load(true); back() }} />
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={back} className="inline-flex items-center gap-1 text-[13px] font-bold text-gray-600"><ChevronLeft className="h-4 w-4" /> All pickups</button>

      <div className="rounded-2xl bg-white border border-gray-200 p-4 space-y-2">
        <div className="flex items-start gap-3">
          <span className="h-10 w-10 shrink-0 grid place-items-center rounded-xl bg-gray-100 text-gray-700"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-black text-gray-900 truncate">{r.name || '(no name)'}</p>
            <p className="text-[12px] text-gray-500">#{r.ref} · {SOURCE_LABEL[r.source]}{r.by ? ` · by ${r.by}` : ''}</p>
          </div>
          {r.stage === 'ready' && <span className={`${chip} bg-gray-900 text-white`}><PackageCheck className="h-3 w-3" />Ready</span>}
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-gray-500">Pickup date</dt><dd className={`font-bold text-right ${r.bucket === 'overdue' ? 'text-gray-900' : 'text-gray-800'}`}>{fmtDate(r.pickup_date) ?? 'Not set'}{r.bucket === 'overdue' ? ' · overdue' : r.bucket === 'today' ? ' · today' : ''}</dd>
          <dt className="text-gray-500">Ordered</dt><dd className="font-bold text-right text-gray-800">{fmtKl(r.created_at)}</dd>
          <dt className="text-gray-500">Payment</dt><dd className="font-bold text-right text-gray-800">{PAY_LABEL[r.payment_method ?? ''] ?? r.payment_method ?? '—'} · {r.paid ? 'paid' : `to pay ${rm(r.balance_due)}`}</dd>
        </dl>
        {phone && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" className="h-11 rounded-xl bg-white border border-gray-200 text-[13px] font-bold inline-flex items-center justify-center gap-1.5"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
            <a href={`tel:+${phone}`} className="h-11 rounded-xl bg-white border border-gray-200 text-[13px] font-bold inline-flex items-center justify-center gap-1.5"><Phone className="h-4 w-4" /> Call</a>
          </div>
        )}
      </div>

      <OrderItemsCard items={r.items} subtotal={subtotal} discount={discount} deliveryFee={null} total={r.total} compact />
      {r.notes && <div className="rounded-2xl bg-white border border-gray-200 p-3 text-[12px] text-gray-700"><span className="font-extrabold text-gray-900">Notes · </span>{r.notes}</div>}

      {r.stage === 'approval' ? (
        <div className="rounded-xl bg-amber-50 text-amber-900 p-3 text-[12px] font-semibold inline-flex items-start gap-2 w-full"><TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" /><span>COD order waiting for admin approval — approve it in Admin first, then it can be marked ready or collected here.</span></div>
      ) : mode === 'collect' ? (
        <div className="rounded-2xl bg-white border border-gray-200 p-3 space-y-2">
          <p className="text-[12px] font-extrabold text-gray-700">How did the customer pay {rm(r.balance_due)}?</p>
          <div className="grid grid-cols-2 gap-2">
            {METHODS.map(t => (
              <button key={t.m} type="button" disabled={busy} onClick={() => act(r, 'collected', t.m)} className="h-14 rounded-2xl bg-white border border-gray-200 text-[13px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40 hover:border-gray-400"><t.icon className="h-5 w-5" />{t.label}</button>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => setMode('detail')} className="w-full h-11 rounded-xl text-[13px] font-bold text-gray-600">Cancel</button>
        </div>
      ) : (
        <div className="space-y-2">
          {r.stage === 'new' && (
            <button type="button" disabled={busy} onClick={() => act(r, 'ready')} className="w-full h-14 rounded-2xl bg-white border-2 border-gray-900 text-gray-900 text-[15px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <PackageCheck className="h-5 w-5" />} Mark ready{r.source !== 'pos' ? ' · notify customer' : ''}
            </button>
          )}
          {r.source === 'pos' ? (
            <button type="button" disabled={busy} onClick={() => setMode('tender')} className="w-full h-14 rounded-2xl text-white text-[15px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: '#E11D2A' }}><Wallet className="h-5 w-5" /> Take payment {rm(r.balance_due)} · collected</button>
          ) : (
            <button type="button" disabled={busy} onClick={() => r.paid ? act(r, 'collected') : setMode('collect')} className="w-full h-14 rounded-2xl text-white text-[15px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: '#E11D2A' }}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} {r.paid ? 'Collected' : `Paid ${rm(r.balance_due)} & collected`}
            </button>
          )}
          <p className="text-[11px] text-gray-400 text-center">{r.source === 'pos' ? 'Counter pickups are closed by taking payment (cash, QR, card, e-wallet or credit).' : 'Collected marks the online order as delivered. Customer is notified only when marked ready.'}</p>
        </div>
      )}
    </div>
  )
}
