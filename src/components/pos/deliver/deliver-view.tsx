'use client'

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, Truck, Landmark, HandCoins, Wallet, Banknote, QrCode, CreditCard, Smartphone, Check, Loader2, CheckCircle2, MessageCircle, Plus, ClipboardList, Copy, ExternalLink, Receipt } from 'lucide-react'
import { usePosTicket } from '@/lib/stores/pos-ticket'
import { usePosSession } from '@/lib/stores/pos-session'
import { lineTotal, rm } from '@/lib/pos/money'
import { isValidPhone, normalizePhone } from '@/lib/phone'
import { paymentDetailsLink, invoiceLink, orderConfirmLink, invoiceUrl, payUrl, type WaOrderRef } from '@/lib/pos/bank-wa'

// Mod "Deliver" (29 Nov 2026): tiket POS → pesanan PENGHANTARAN (enjin Quick Order, lp_guest_orders) supaya masuk
// aliran kurier/fulfillment admin sedia ada. Borang penerima + poskod (fee auto dari zon/min percuma) →
// bayaran: Bank transfer (hantar invois + butiran bayar via WhatsApp) / COD / Paid now (tunai, QR, kad, e-wallet di kaunter).
// Senarai barang sentiasa kelihatan (kad Order) — di borang, skrin siap & tab Sales. Promo & mata loyalty TIDAK terpakai.
// Pautan awam untuk pelanggan: /invois/<id> (invois, boleh buka bila-bila) & /api/pay/<id> (bayar online CHIP). UI EN.

export interface DeliverItem { name: string; variantName?: string | null; qty: number; unit: 'pcs' | 'kg'; unitPrice: number; lineTotal: number }
export interface DeliverDone {
  id: string; order_number: string; total: number; subtotal: number; discount: number; delivery_fee: number; payment_method: string; payment_status: 'paid' | 'unpaid'
  phone: string; name: string; email: string | null; address: string; postcode: string; notes: string; items: DeliverItem[]; cash_recorded: boolean
}
type PayKind = 'bank_transfer' | 'cod' | 'paid_now'
type PaidMethod = 'cash' | 'duitnow_qr' | 'card_terminal' | 'ewallet_terminal'
const PAID_TILES: { m: PaidMethod; label: string; icon: React.ElementType }[] = [
  { m: 'cash', label: 'Cash', icon: Banknote }, { m: 'duitnow_qr', label: 'DuitNow QR', icon: QrCode },
  { m: 'card_terminal', label: 'Card (terminal)', icon: CreditCard }, { m: 'ewallet_terminal', label: 'E-wallet (terminal)', icon: Smartphone },
]
export const DELIVER_PAY_LABEL: Record<string, string> = { bank_transfer: 'Bank transfer', cod: 'COD (cash on delivery)', cash: 'Cash', duitnow_qr: 'DuitNow QR', card_terminal: 'Card (terminal)', ewallet_terminal: 'E-wallet (terminal)', fpx: 'FPX / online', ewallet: 'E-wallet (online)', paylink: 'Pay link (online)', bank: 'Bank transfer' }

/** Kad ringkasan pesanan — dikongsi borang Deliver & skrin siap. */
export function OrderItemsCard({ items, subtotal, discount, deliveryFee, total, title = 'Order', compact = false }: { items: DeliverItem[]; subtotal: number; discount: number; deliveryFee: number | null; total: number | null; title?: string; compact?: boolean }) {
  return (
    <div className="rounded-2xl bg-white border border-gray-200 overflow-hidden">
      <p className="px-4 py-2 text-[12px] font-extrabold text-gray-700 border-b border-gray-100 inline-flex items-center gap-1.5 w-full"><ClipboardList className="h-4 w-4" />{title} · {items.length} {items.length === 1 ? 'item' : 'items'}</p>
      <ul className={`divide-y divide-gray-100 ${compact ? 'max-h-44 overflow-y-auto' : ''}`}>
        {items.map((i, k) => (
          <li key={k} className="px-4 py-2 flex items-start gap-2 text-[13px]">
            <span className="w-8 shrink-0 font-black tabular-nums text-gray-900">{i.unit === 'kg' ? `${i.qty}kg` : `${i.qty}×`}</span>
            <span className="min-w-0 flex-1"><span className="font-bold text-gray-900">{i.name}</span>{i.variantName ? <span className="text-gray-500"> · {i.variantName}</span> : null}<span className="block text-[11px] text-gray-400 tabular-nums">{rm(i.unitPrice)}{i.unit === 'kg' ? '/kg' : ' each'}</span></span>
            <span className="font-bold tabular-nums text-gray-900">{rm(i.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="px-4 py-2 border-t border-gray-100 text-[12px] tabular-nums space-y-0.5">
        <div className="flex justify-between text-gray-500"><span>Subtotal</span><span>{rm(subtotal)}</span></div>
        {discount > 0 && <div className="flex justify-between text-gray-500"><span>Discount</span><span>−{rm(discount)}</span></div>}
        <div className="flex justify-between text-gray-500"><span>Delivery</span><span>{deliveryFee === null ? '—' : deliveryFee > 0 ? rm(deliveryFee) : 'Free'}</span></div>
        <div className="flex justify-between text-[15px] font-black text-gray-900 pt-0.5"><span>Total</span><span>{total === null ? '—' : rm(total)}</span></div>
      </div>
    </div>
  )
}

export function DeliverView({ onBack, onDone, onPinRequired }: { onBack: () => void; onDone: (r: DeliverDone) => void; onPinRequired: () => void }) {
  const t = usePosTicket()
  const { registerId, settings } = usePosSession()
  const [name, setName] = useState(t.customer?.name ?? '')
  const [phone, setPhone] = useState(t.customer?.phone ?? '')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [postcode, setPostcode] = useState('')
  const [notes, setNotes] = useState('')
  const [kind, setKind] = useState<PayKind | null>(null)
  const [method, setMethod] = useState<PaidMethod | null>(null)
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [quote, setQuote] = useState<{ subtotal: number; discount: number; delivery_fee: number; total: number } | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [quoting, setQuoting] = useState(false)

  const totals = t.totals(false)
  const items: DeliverItem[] = useMemo(() => t.lines.map(l => ({ name: l.name, variantName: l.variantName, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, lineTotal: lineTotal(l) })), [t.lines])
  const postcodeOk = /^\d{5}$/.test(postcode.trim())
  const phoneOk = isValidPhone(phone)
  const emailOk = !email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const base = useMemo(() => ({ register_id: registerId, lines: t.lines, discount: t.discount, wholesale: t.wholesale, approval: t.approval, sold_by_cashier_id: t.soldBy?.id ?? null }), [registerId, t.lines, t.discount, t.wholesale, t.approval, t.soldBy])
  const linesKey = JSON.stringify(base)

  // Sebut harga fee/jumlah bila poskod sah (dinyahlantun 400ms)
  useEffect(() => {
    if (!postcodeOk) { return }
    let alive = true
    const timer = setTimeout(() => {
      setQuoting(true)
      fetch('/api/pos/deliver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(linesKey), quote: true, postcode: postcode.trim() }) })
        .then(async res => { const j = await res.json().catch(() => ({})); if (!alive) return; if (!res.ok) { setQuote(null); setQuoteErr(j.error ?? 'Could not quote delivery') } else { setQuote(j); setQuoteErr(null) } })
        .catch(() => { if (alive) setQuoteErr('No connection') })
        .finally(() => { if (alive) setQuoting(false) })
    }, 400)
    return () => { alive = false; clearTimeout(timer) }
  }, [postcode, postcodeOk, linesKey])

  const canSubmit = !!name.trim() && phoneOk && address.trim().length >= 10 && postcodeOk && emailOk && !!quote && !quoteErr && !!kind && (kind !== 'paid_now' || !!method) && !busy
  const blocker = !name.trim() ? 'Recipient name is required.' : !phoneOk ? 'A valid Malaysian phone number is required.' : address.trim().length < 10 ? 'Enter the full delivery address.' : !postcodeOk ? 'Postcode is required.' : !emailOk ? 'Email looks invalid — fix it or leave it empty.' : quoteErr ? quoteErr : !quote ? 'Waiting for the delivery fee…' : !kind ? 'Choose how the customer pays.' : kind === 'paid_now' && !method ? 'Choose the payment method used.' : null
  const submit = async () => {
    if (!canSubmit) return
    setBusy(true)
    try {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 25_000)
      const res = await fetch('/api/pos/deliver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ ...base, customer: { name: name.trim(), phone: normalizePhone(phone), email: email.trim() || null }, address: address.trim(), postcode: postcode.trim(), notes: notes.trim(), payment: { kind, method, ref: ref.trim() || null } }) }).finally(() => clearTimeout(timer))
      const j = await res.json().catch(() => ({}))
      if (res.status === 401 && j.code === 'PIN_REQUIRED') { toast.error('Enter the cashier PIN first'); onPinRequired(); return }
      if (!res.ok) { toast.error(j.error ?? 'Failed to save delivery order', { duration: 7000 }); return }
      onDone({
        id: j.id, order_number: j.order_number, total: Number(j.total), subtotal: quote?.subtotal ?? totals.subtotal, discount: quote?.discount ?? totals.discountTotal, delivery_fee: Number(j.delivery_fee ?? 0),
        payment_method: j.payment_method, payment_status: j.payment_status === 'paid' ? 'paid' : 'unpaid', phone: j.phone, name: name.trim(), email: email.trim() || null,
        address: address.trim(), postcode: postcode.trim(), notes: notes.trim(), items, cash_recorded: !!j.cash_recorded,
      })
    } catch {
      toast.error('No connection — the order may or may not have been saved. Check Admin › Orders before saving it again.', { duration: 10_000 })
    } finally { setBusy(false) }
  }

  const field = 'w-full h-12 lg:h-14 px-4 rounded-2xl border border-gray-200 bg-white text-[15px]'
  const label = 'text-[12px] font-extrabold text-gray-500 uppercase tracking-wide'
  return (
    <div className="flex-1 flex flex-col max-w-5xl w-full mx-auto p-3 lg:p-6 gap-4 pb-8">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="h-12 w-12 lg:h-14 lg:w-14 shrink-0 grid place-items-center rounded-xl bg-white border border-gray-200" aria-label="Back"><ArrowLeft className="h-6 w-6" /></button>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] lg:text-[15px] font-bold text-gray-500 inline-flex items-center gap-1.5 truncate"><Truck className="h-4 w-4 shrink-0" /> Delivery order{t.wholesale ? ' · wholesale prices' : ''}{t.soldBy ? ` · sold by ${t.soldBy.name}` : ''}</p>
          <p className="text-[30px] lg:text-[44px] leading-none font-black text-gray-900 tabular-nums">{quote ? rm(quote.total) : rm(totals.subtotal - totals.discountTotal)}</p>
          <p className="text-[12px] lg:text-[14px] font-semibold text-gray-500 mt-0.5">{quote ? `incl. delivery ${quote.delivery_fee > 0 ? rm(quote.delivery_fee) : 'free'}` : 'before delivery fee'}</p>
        </div>
      </div>
      {(t.promo || t.points) && <p className="rounded-2xl bg-amber-50 text-amber-900 px-4 py-3 text-[13px] font-semibold">Promo codes and loyalty points apply to counter sales only — they are not included in a delivery order.</p>}

      {/* Telefon: Order → Recipient → Payment. Desktop: Recipient kiri (2 baris), Order + Payment kanan. */}
      <div className="grid gap-4 items-start lg:grid-cols-2">
        <section className="space-y-3 order-2 lg:order-none lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <p className={label}>Recipient</p>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Recipient name" autoComplete="off" className={field} />
          <input type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone number" autoComplete="off" className={`${field} ${phone && !phoneOk ? 'border-amber-400' : ''}`} />
          <textarea value={address} onChange={e => setAddress(e.target.value)} placeholder="Delivery address (street, area, city, state)" rows={3} className="w-full px-4 py-3 rounded-2xl border border-gray-200 bg-white text-[15px]" />
          <div className="flex gap-3 items-center">
            <input inputMode="numeric" value={postcode} onChange={e => { setPostcode(e.target.value.replace(/\D/g, '').slice(0, 5)); setQuote(null); setQuoteErr(null) }} placeholder="Postcode" className="h-12 lg:h-14 w-32 shrink-0 px-4 rounded-2xl border border-gray-200 bg-white text-[15px] tabular-nums" />
            <p className="text-[13px] font-semibold text-gray-600 flex-1 min-w-0 leading-snug">
              {!postcodeOk ? 'Enter the 5-digit postcode to get the delivery fee.' : quoting ? 'Checking delivery fee…' : quoteErr ? <span className="text-red-700">{quoteErr}</span> : quote ? `Delivery fee ${quote.delivery_fee > 0 ? rm(quote.delivery_fee) : 'free'}` : ''}
            </p>
          </div>
          <input type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email (optional — emails the order confirmation)" autoComplete="off" className={`${field} ${!emailOk ? 'border-amber-400' : ''}`} />
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes for packing / courier (optional)" className={field} />
        </section>

        <section className="order-1 lg:order-none lg:col-start-2 lg:row-start-1">
          <OrderItemsCard items={items} subtotal={totals.subtotal} discount={totals.discountTotal} deliveryFee={quote ? quote.delivery_fee : null} total={quote ? quote.total : null} compact />
        </section>

        <section className="space-y-3 order-3 lg:order-none lg:col-start-2 lg:row-start-2">
          <p className={label}>Payment</p>
          <div className="grid grid-cols-3 gap-2">
            {([['bank_transfer', 'Bank transfer', Landmark], ['cod', 'COD', HandCoins], ['paid_now', 'Paid now', Wallet]] as [PayKind, string, React.ElementType][]).map(([k, lbl, Icon]) => (
              <button key={k} type="button" onClick={() => { setKind(k); if (k !== 'paid_now') setMethod(null) }} className={`min-h-[76px] rounded-2xl border p-3 text-left ${kind === k ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-200'}`}>
                <Icon className="h-5 w-5" /><p className="text-[13px] font-extrabold mt-2 leading-tight">{lbl}</p>
              </button>
            ))}
          </div>
          {kind === 'bank_transfer' && <p className="text-[13px] text-gray-600">Saved <span className="font-black text-gray-900">unpaid</span>. Next screen: send the invoice, bank details, DuitNow QR and an online pay link on WhatsApp. When the slip arrives, mark it paid in Admin › Orders (open the order, Payment status → Paid).</p>}
          {kind === 'cod' && <p className="text-[13px] text-gray-600">Customer pays the rider on delivery. Saved <span className="font-black text-gray-900">unpaid</span>; admin marks it paid after delivery as usual.</p>}
          {kind === 'paid_now' && (
            <>
              <p className="text-[13px] text-gray-600">Customer pays at the counter now; the order is saved <span className="font-black text-gray-900">paid</span>. Cash is recorded in this register&rsquo;s drawer.</p>
              <div className="grid grid-cols-2 gap-2">
                {PAID_TILES.map(tile => (
                  <button key={tile.m} type="button" onClick={() => setMethod(tile.m)} className={`h-14 rounded-2xl border px-3 text-left inline-flex items-center gap-2 ${method === tile.m ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-200'}`}>
                    <tile.icon className="h-5 w-5 shrink-0" /><span className="text-[13px] font-extrabold leading-tight">{tile.label}</span>
                  </button>
                ))}
              </div>
              {method === 'duitnow_qr' && settings?.duitnowQrUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <div className="rounded-2xl bg-white border border-gray-200 p-3 grid place-items-center"><img src={settings.duitnowQrUrl} alt="DuitNow QR" className="max-h-[240px] w-auto" /></div>
              )}
              {method && method !== 'cash' && <input value={ref} onChange={e => setRef(e.target.value)} placeholder="Transaction reference (optional)" className={field} />}
            </>
          )}
          <button type="button" disabled={!canSubmit} onClick={submit} className="w-full h-14 lg:h-[72px] rounded-2xl text-white text-[15px] lg:text-[18px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: kind === 'paid_now' ? '#E11D2A' : '#111827' }}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
            {kind === 'paid_now' ? 'Paid · save delivery order' : kind === 'cod' ? 'Save COD order' : 'Save order · awaiting payment'}{quote ? ` ${rm(quote.total)}` : ''}
          </button>
          {blocker && !busy && <p className="text-[12px] text-gray-500">{blocker}</p>}
        </section>
      </div>
    </div>
  )
}

const copy = async (text: string, what: string) => {
  try { await navigator.clipboard.writeText(text); toast.success(`${what} copied`) } catch { toast.error('Copy failed — long-press the link instead') }
}

/** Butang kongsi pelanggan (WhatsApp wa.me di peranti staf + salin pautan) — skrin siap Deliver. */
export function CustomerLinks({ o }: { o: WaOrderRef }) {
  const waBtn = 'h-12 rounded-xl bg-white border border-gray-200 text-[13px] font-bold inline-flex items-center justify-center gap-1.5 px-3'
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2">
        {!o.paid && !o.cod && <a href={paymentDetailsLink(o)} target="_blank" rel="noopener noreferrer" className="h-14 rounded-2xl bg-gray-900 text-white text-[14px] font-extrabold inline-flex items-center justify-center gap-2 px-3 text-center"><MessageCircle className="h-5 w-5 shrink-0" /> Send invoice + bank details + pay link</a>}
        {(o.paid || o.cod) && <a href={orderConfirmLink(o)} target="_blank" rel="noopener noreferrer" className="h-14 rounded-2xl bg-gray-900 text-white text-[14px] font-extrabold inline-flex items-center justify-center gap-2 px-3"><MessageCircle className="h-5 w-5 shrink-0" /> Send confirmation + invoice</a>}
        <a href={invoiceLink(o)} target="_blank" rel="noopener noreferrer" className={waBtn}><Receipt className="h-4 w-4" /> Send invoice only (WhatsApp)</a>
      </div>
      <div className={`grid gap-2 ${!o.paid && !o.cod ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <button type="button" onClick={() => copy(invoiceUrl(o.id), 'Invoice link')} className={waBtn}><Copy className="h-4 w-4" /> Invoice link</button>
        {!o.paid && !o.cod && <button type="button" onClick={() => copy(payUrl(o.id), 'Pay link')} className={waBtn}><Copy className="h-4 w-4" /> Pay link</button>}
        <a href={invoiceUrl(o.id)} target="_blank" rel="noopener noreferrer" className={waBtn} title="Open the customer invoice"><ExternalLink className="h-4 w-4" /> Open</a>
      </div>
      <p className="text-[11px] text-gray-400">WhatsApp opens on this device with the message pre-filled — check it, then send. Links work for the customer once the site is deployed with this update.</p>
    </div>
  )
}

/** Skrin selepas pesanan penghantaran disimpan: nombor, status, barang, alamat, pautan pelanggan, New sale. */
export function DeliverDoneView({ order, onNew }: { order: DeliverDone; onNew: () => void }) {
  const paid = order.payment_status === 'paid'
  const cod = order.payment_method === 'cod'
  const status = paid ? `Paid · ${DELIVER_PAY_LABEL[order.payment_method] ?? order.payment_method}${order.cash_recorded ? ' · cash recorded in drawer' : ''}` : cod ? 'Unpaid · COD — rider collects on delivery' : 'Unpaid · awaiting bank transfer / online payment'
  const ref: WaOrderRef = { id: order.id, orderNo: order.order_number, total: order.total, name: order.name, phone: order.phone, paid, cod }
  return (
    <div className="flex-1 overflow-y-auto p-3 lg:p-6">
      <div className="w-full max-w-xl mx-auto space-y-3 pb-8">
        <div className="text-center pt-2">
          <CheckCircle2 className="h-14 w-14 mx-auto text-gray-900" />
          <p className="text-[13px] font-bold text-gray-500 mt-2">Delivery order saved</p>
          <p className="text-[34px] font-black tabular-nums leading-tight">{rm(order.total)}</p>
          <p className="text-[15px] font-extrabold">#{order.order_number}</p>
          <p className={`inline-block mt-2 rounded-full px-3 py-1 text-[12px] font-extrabold ${paid ? 'bg-gray-900 text-white' : 'bg-amber-100 text-amber-900'}`}>{status}</p>
        </div>
        <div className="rounded-2xl bg-white border border-gray-200 p-4 text-[13px] space-y-1">
          <p className="font-extrabold text-[15px]">{order.name} <span className="font-semibold text-gray-500">· {order.phone}</span></p>
          <p className="text-gray-700 whitespace-pre-line">{order.address}, {order.postcode}</p>
          {order.email && <p className="text-gray-500">{order.email} · confirmation emailed</p>}
          {order.notes && <p className="text-gray-500">Notes: {order.notes}</p>}
        </div>
        <OrderItemsCard items={order.items} subtotal={order.subtotal} discount={order.discount} deliveryFee={order.delivery_fee} total={order.total} />
        <CustomerLinks o={ref} />
        <p className="rounded-2xl bg-white border border-gray-200 p-3 text-[12px] text-gray-600 inline-flex items-start gap-2 w-full"><ClipboardList className="h-4 w-4 mt-0.5 shrink-0" /><span>The order is now in Admin › Orders for packing and courier booking.{!paid && !cod ? ' Once the customer pays, mark it paid there (open the order, Payment status → Paid; online payments mark themselves).' : ''}</span></p>
        <button type="button" onClick={onNew} className="w-full h-14 rounded-2xl text-white text-[16px] font-extrabold inline-flex items-center justify-center gap-2" style={{ background: '#E11D2A' }}><Plus className="h-5 w-5" /> New sale</button>
      </div>
    </div>
  )
}
