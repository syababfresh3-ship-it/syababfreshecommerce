'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { PosNumpad } from '@/components/pos/numpad'
import { PinPad } from '@/components/pos/pin-pad'
import { WeightKeypad } from '@/components/pos/sell/weight-keypad'
import { usePosTicket } from '@/lib/stores/pos-ticket'
import { usePosSession } from '@/lib/stores/pos-session'
import { lineTotal, rm } from '@/lib/pos/money'
import type { PosTicketLine } from '@/lib/pos/types'

// Edit satu baris tiket: kuantiti/berat, diskaun baris (RM), harga unit (manager/admin/item manual), buang.
// Diskaun baris melebihi had kasyer (cashierMaxDiscountPct, peraturan sama dengan DiscountSheet & server)
// → PIN manager (verify_only) → token `approval` disimpan pada tiket.

type Tab = 'qty' | 'disc' | 'price'

function TabBtn({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} className={`h-10 px-3 rounded-xl text-[13px] font-bold ${active ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'}`}>{label}</button>
}

export function LineSheet({ line, onClose }: { line: PosTicketLine; onClose: () => void }) {
  const { setQty, setLineDiscount, setUnitPrice, setApproval, removeLine, wholesale } = usePosTicket()
  const { cashier, isAdmin, settings } = usePosSession()
  const privileged = isAdmin || cashier?.role === 'manager'
  const canEditPrice = privileged || line.productId === null
  const cap = settings?.cashierMaxDiscountPct ?? 10
  const gross = line.qty * line.unitPrice
  // Borong (29 Nov): sehingga RM<perUnitCap> sekarton tanpa manager — mana lebih besar antara % dan RM/unit (sama dengan pelayan)
  const perUnitCap = wholesale && line.productId !== null ? (settings?.wholesaleMaxLineDiscountRm ?? 5) : 0
  const allowance = Math.max(gross * cap / 100, perUnitCap > 0 ? line.qty * perUnitCap : 0)
  const [tab, setTab] = useState<Tab>('qty')
  const [qtyV, setQtyV] = useState(String(line.qty))
  const [discV, setDiscV] = useState(line.lineDiscount ? String(line.lineDiscount) : '')
  const [priceV, setPriceV] = useState(String(line.unitPrice))
  const [needManager, setNeedManager] = useState<number | null>(null)   // diskaun baris menunggu PIN manager

  const applyDiscount = () => {
    const n = Math.min(Number(discV) || 0, gross)
    if (!privileged && line.productId !== null && gross > 0 && n > allowance + 0.005) { setNeedManager(n); return }
    setLineDiscount(line.lineId, n); onClose()
  }
  const verifyManager = async (r: { cashier: { id: string }; pin: string }) => {
    const res = await fetch('/api/pos/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cashier_id: r.cashier.id, pin: r.pin, verify_only: true }) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error(j.error ?? 'Wrong manager PIN'); return }
    setLineDiscount(line.lineId, needManager ?? 0); setApproval(j.approval ?? null); onClose()
  }

  if (needManager != null) return <PinPad mode="verify" onlyManager title={`Line discount ${rm(needManager)} exceeds the cashier limit of ${cap}%${perUnitCap > 0 ? ` / RM${perUnitCap} per unit` : ''}. Confirm with a manager PIN.`} onDone={verifyManager} />

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gray-50 p-4">
        <p className="text-[14px] font-extrabold text-gray-900">{line.name}{line.variantName ? ` · ${line.variantName}` : ''}</p>
        <p className="text-[12px] text-gray-500 mt-0.5">{line.unit === 'kg' ? `${line.qty} kg × ${rm(line.unitPrice)}/kg` : `${line.qty} × ${rm(line.unitPrice)}`}{line.lineDiscount > 0 ? ` − ${rm(line.lineDiscount)}` : ''} = <span className="font-bold text-gray-900">{rm(lineTotal(line))}</span></p>
      </div>
      {perUnitCap > 0 && !privileged && <p className="text-[12px] font-semibold text-gray-600">Wholesale: up to {rm(perUnitCap)} off per unit ({rm(line.qty * perUnitCap)} on this line) without a manager PIN.</p>}
      <div className="flex gap-2">
        <TabBtn active={tab === 'qty'} onClick={() => setTab('qty')} label={line.unit === 'kg' ? 'Weight' : 'Quantity'} />
        <TabBtn active={tab === 'disc'} onClick={() => setTab('disc')} label="Line discount" />
        {canEditPrice && <TabBtn active={tab === 'price'} onClick={() => setTab('price')} label="Unit price" />}
        <button type="button" onClick={() => { removeLine(line.lineId); onClose() }} className="ml-auto h-10 w-10 grid place-items-center rounded-xl bg-red-50 text-red-700" aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
      </div>
      {tab === 'qty' && (line.unit === 'kg'
        ? <WeightKeypad name={line.name} pricePerKg={line.unitPrice} initialKg={line.qty} onConfirm={kg => { setQty(line.lineId, kg); onClose() }} />
        : <PosNumpad value={qtyV} onChange={setQtyV} maxLen={4} onEnter={() => { const n = Math.round(Number(qtyV)); if (n > 0) { setQty(line.lineId, n); onClose() } }} enterLabel="Save quantity" />)}
      {tab === 'disc' && (
        <div className="space-y-2">
          <p className="text-[12px] text-gray-500">Discount in RM for this line only (max {rm(gross)}).{!privileged && line.productId !== null ? ` Over ${cap}% needs a manager PIN.` : ''}</p>
          <PosNumpad value={discV} onChange={setDiscV} decimal maxLen={8} onEnter={applyDiscount} enterLabel={discV ? `Discount ${rm(Number(discV) || 0)}` : 'No discount'} />
        </div>
      )}
      {tab === 'price' && canEditPrice && (
        <PosNumpad value={priceV} onChange={setPriceV} decimal maxLen={8} onEnter={() => { const n = Number(priceV); if (Number.isFinite(n) && n >= 0) { setUnitPrice(line.lineId, n); onClose() } }} enterLabel={`Price ${rm(Number(priceV) || 0)}${line.unit === 'kg' ? '/kg' : ''}`} />
      )}
    </div>
  )
}
