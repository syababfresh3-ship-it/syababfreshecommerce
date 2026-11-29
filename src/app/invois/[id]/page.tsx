export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CheckCircle2, Clock, HandCoins, Landmark, QrCode, CreditCard } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { SELLER, BANKS } from '@/lib/seller'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'
import { PrintButton } from '@/app/resit/[id]/print-button'

// Invois awam (29 Nov 2026) — pautan yang staf hantar kepada pelanggan untuk pesanan penghantaran POS / Quick Order
// (lp_guest_orders; juga pesanan kedai `orders`). Berbeza dgn /resit/[id] yang hanya tersedia SELEPAS bayar:
// invois boleh dibuka bila-bila — belum bayar → cara bayar (bayar online /api/pay, pindahan bank, DuitNow QR);
// dah bayar → lencana DIBAYAR + pautan resit rasmi. UUID pesanan = token (sama corak /resit & /api/pay). noindex.

export const metadata: Metadata = { title: 'Invois', robots: { index: false, follow: false } }

const PAY_LABEL: Record<string, string> = {
  fpx: 'FPX / Online', ewallet: 'E-Wallet', cod: 'Tunai semasa penghantaran (COD)', bank_transfer: 'Pindahan Bank',
  cash: 'Tunai (kaunter)', duitnow_qr: 'DuitNow QR', card_terminal: 'Kad', ewallet_terminal: 'E-Wallet', online: 'Online',
}
type Line = { name: string; qty: number; unitPrice: number; lineTotal: number }
interface Inv { id: string; orderNumber: string; date: string; customerName: string; phone: string | null; address: string | null; paymentMethod: string | null; isPaid: boolean; isCod: boolean; cancelled: boolean; items: Line[]; deliveryFee: number; discount: number; total: number; pickup: boolean }

const settled = (ps: string | null, pm: string | null, st: string | null) => ps === 'paid' || (['cod', 'bank_transfer'].includes(pm ?? '') && st === 'delivered')
const rm = (n: number) => `RM${n.toFixed(2)}`

async function load(id: string): Promise<Inv | null> {
  const sb = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type R = Record<string, any>
  const { data: lp } = await sb.from('lp_guest_orders')
    .select('id, order_number, name, phone, address, postcode, status, payment_status, payment_method, total, delivery_fee, discount, created_at, items, product_name, variant_name, quantity, unit_price, delivery_method')
    .eq('id', id).maybeSingle()
  if (lp) {
    const o = lp as R
    const raw: R[] = Array.isArray(o.items) && o.items.length > 0 ? o.items : [{ product_name: o.product_name, variant_name: o.variant_name, quantity: o.quantity, unit_price: o.unit_price }]
    return {
      id: o.id, orderNumber: o.order_number, date: o.created_at, customerName: o.name ?? 'Pelanggan', phone: o.phone ?? null,
      address: o.delivery_method === 'pickup' ? null : [o.address, o.postcode].filter(Boolean).join(', ') || null,
      paymentMethod: o.payment_method ?? null, isPaid: settled(o.payment_status, o.payment_method, o.status), isCod: o.payment_method === 'cod', cancelled: o.status === 'cancelled',
      items: raw.map(i => ({ name: `${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''}`, qty: Number(i.quantity), unitPrice: Number(i.unit_price), lineTotal: Number(i.unit_price) * Number(i.quantity) })),
      deliveryFee: Number(o.delivery_fee ?? 0), discount: Number(o.discount ?? 0), total: Number(o.total), pickup: o.delivery_method === 'pickup',
    }
  }
  const { data: ord } = await sb.from('orders')
    .select('id, order_number, status, payment_status, payment_method, total, delivery_fee, discount, delivery_address, created_at, user_id, order_items(product_name, variant_name, quantity, unit_price, subtotal)')
    .eq('id', id).maybeSingle()
  if (ord) {
    const o = ord as R
    const { data: prof } = o.user_id ? await sb.from('profiles').select('full_name, phone').eq('id', o.user_id).maybeSingle() : { data: null }
    return {
      id: o.id, orderNumber: o.order_number, date: o.created_at, customerName: (prof as R | null)?.full_name ?? 'Pelanggan', phone: (prof as R | null)?.phone ?? null, address: o.delivery_address ?? null,
      paymentMethod: o.payment_method ?? null, isPaid: settled(o.payment_status, o.payment_method, o.status), isCod: o.payment_method === 'cod', cancelled: ['cancelled', 'refunded'].includes(o.status),
      items: ((o.order_items ?? []) as R[]).map(i => ({ name: `${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''}`, qty: Number(i.quantity), unitPrice: Number(i.unit_price), lineTotal: i.subtotal != null ? Number(i.subtotal) : Number(i.unit_price) * Number(i.quantity) })),
      deliveryFee: Number(o.delivery_fee ?? 0), discount: Number(o.discount ?? 0), total: Number(o.total), pickup: false,
    }
  }
  return null
}

async function qrUrl(): Promise<string> {
  const { data } = await createAdminClient().from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
  return parsePosSettings(data?.value ?? null).duitnowQrUrl || '/duitnow-qr-syabab.jpg'
}

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ bayar?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams])
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const inv = await load(id)
  if (!inv) notFound()
  const qr = !inv.isPaid && !inv.isCod && !inv.cancelled ? await qrUrl() : null
  const subtotal = inv.items.reduce((s, i) => s + i.lineTotal, 0)
  const dateStr = new Date(inv.date).toLocaleString('ms-MY', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const bank = BANKS.maybank
  const payNow = `/api/pay/${inv.id}`

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-6 print:bg-white print:p-0">
      <div className="max-w-md mx-auto space-y-3">
        {sp.bayar === 'berjaya' && !inv.isPaid && <p className="rounded-2xl bg-green-50 border border-green-200 text-green-800 text-[13px] font-semibold px-4 py-3 print:hidden">Terima kasih, pembayaran anda sedang disahkan. Halaman ini akan menunjukkan DIBAYAR sebaik pengesahan diterima.</p>}
        {sp.bayar === 'gagal' && <p className="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-[13px] font-semibold px-4 py-3 print:hidden">Pembayaran tidak berjaya. Anda boleh cuba semula di bawah atau buat pindahan bank.</p>}

        <div className="bg-white rounded-2xl shadow-[0_2px_14px_rgba(0,0,0,0.06)] overflow-hidden print:shadow-none print:rounded-none">
          <div className="px-6 pt-6 pb-5 border-b border-gray-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-black text-gray-900 tracking-tight">{SELLER.brand}</p>
                <p className="text-[13px] font-semibold text-gray-700 mt-1">{SELLER.name}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">No. Pendaftaran {SELLER.regNew} ({SELLER.regOld})</p>
                <p className="text-[11px] text-gray-400">No. TIN {SELLER.tin}</p>
              </div>
              {inv.cancelled
                ? <span className="shrink-0 inline-flex items-center gap-1 bg-gray-100 text-gray-600 text-[11px] font-bold px-2.5 py-1 rounded-full border border-gray-200">DIBATALKAN</span>
                : inv.isPaid
                  ? <span className="shrink-0 inline-flex items-center gap-1 bg-green-50 text-green-700 text-[11px] font-bold px-2.5 py-1 rounded-full border border-green-200"><CheckCircle2 className="h-3.5 w-3.5" /> DIBAYAR</span>
                  : <span className="shrink-0 inline-flex items-center gap-1 bg-amber-50 text-amber-800 text-[11px] font-bold px-2.5 py-1 rounded-full border border-amber-200"><Clock className="h-3.5 w-3.5" /> {inv.isCod ? 'BAYAR SEMASA TERIMA' : 'BELUM DIBAYAR'}</span>}
            </div>
            <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">{SELLER.addr1} {SELLER.addr2}</p>
            <p className="text-[11px] text-gray-400 mt-1">{SELLER.phone} · {SELLER.email}</p>
          </div>

          <div className="px-6 py-4 bg-gray-50/60 border-b border-gray-100 text-[13px] space-y-1.5">
            <p className="text-center text-xs font-bold text-gray-400 uppercase tracking-[0.2em] mb-3">Invois</p>
            <div className="flex justify-between"><span className="text-gray-400">No. Pesanan</span><span className="font-bold text-gray-900 font-mono">{inv.orderNumber}</span></div>
            <div className="flex justify-between"><span className="text-gray-400">Tarikh</span><span className="font-medium text-gray-700">{dateStr}</span></div>
            <div className="flex justify-between"><span className="text-gray-400">Kaedah Bayaran</span><span className="font-medium text-gray-700">{PAY_LABEL[inv.paymentMethod ?? ''] ?? inv.paymentMethod ?? '—'}</span></div>
          </div>

          <div className="px-6 py-4 border-b border-gray-100 text-[13px]">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1">Pelanggan</p>
            <p className="font-semibold text-gray-900">{inv.customerName}</p>
            {inv.phone && <p className="text-gray-600">{inv.phone}</p>}
            {inv.pickup ? <p className="text-gray-600 mt-1">Ambil sendiri di kedai</p> : inv.address && <p className="text-gray-600 mt-1 whitespace-pre-line">{inv.address}</p>}
          </div>

          <div className="px-6 py-4">
            <table className="w-full text-[13px]">
              <thead><tr className="text-[11px] text-gray-400 uppercase tracking-wide"><th className="text-left font-bold pb-2">Item</th><th className="text-right font-bold pb-2">Kuantiti</th><th className="text-right font-bold pb-2">Jumlah</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {inv.items.map((i, k) => (
                  <tr key={k}><td className="py-2 pr-2 text-gray-900">{i.name}<span className="block text-[11px] text-gray-400">{rm(i.unitPrice)} seunit</span></td><td className="py-2 text-right text-gray-700 tabular-nums align-top">{i.qty}</td><td className="py-2 text-right font-semibold text-gray-900 tabular-nums align-top">{rm(i.lineTotal)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 pt-3 border-t border-gray-100 text-[13px] space-y-1 tabular-nums">
              <div className="flex justify-between text-gray-500"><span>Subjumlah</span><span>{rm(subtotal)}</span></div>
              <div className="flex justify-between text-gray-500"><span>Penghantaran</span><span>{inv.deliveryFee > 0 ? rm(inv.deliveryFee) : 'Percuma'}</span></div>
              {inv.discount > 0 && <div className="flex justify-between text-gray-500"><span>Diskaun</span><span>−{rm(inv.discount)}</span></div>}
              <div className="flex justify-between text-[17px] font-black text-gray-900 pt-1"><span>Jumlah</span><span>{rm(inv.total)}</span></div>
            </div>
          </div>
        </div>

        {!inv.cancelled && !inv.isPaid && !inv.isCod && (
          <div className="bg-white rounded-2xl shadow-[0_2px_14px_rgba(0,0,0,0.06)] p-6 space-y-4 print:hidden">
            <p className="text-[15px] font-black text-gray-900">Cara bayar {rm(inv.total)}</p>
            <a href={payNow} className="flex items-center justify-center gap-2 w-full h-12 rounded-2xl bg-gray-900 text-white text-[14px] font-bold"><CreditCard className="h-4 w-4" /> Bayar online (FPX / kad / e-wallet)</a>
            <div className="rounded-xl border border-gray-200 p-4 text-[13px]">
              <p className="font-bold text-gray-900 inline-flex items-center gap-1.5"><Landmark className="h-4 w-4" /> Pindahan bank</p>
              <p className="text-gray-700 mt-1">{bank.name} · {bank.accName}</p>
              <p className="text-[18px] font-black tracking-wide tabular-nums text-gray-900">{bank.accNo}</p>
              <p className="text-gray-500 mt-1">Rujukan: <span className="font-mono font-bold text-gray-800">{inv.orderNumber}</span></p>
            </div>
            {qr && (
              <div className="rounded-xl border border-gray-200 p-4 text-center">
                <p className="font-bold text-gray-900 inline-flex items-center gap-1.5 text-[13px]"><QrCode className="h-4 w-4" /> DuitNow QR</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="DuitNow QR Syabab Trading Sdn Bhd" className="mx-auto mt-2 max-h-[320px] w-auto rounded-lg" />
              </div>
            )}
            <p className="text-[12px] text-gray-500 leading-relaxed">Selepas membayar, sila hantar slip kepada wakil jualan anda melalui WhatsApp. Pesanan dihantar selepas bayaran disahkan.</p>
          </div>
        )}
        {!inv.cancelled && !inv.isPaid && inv.isCod && (
          <div className="bg-white rounded-2xl shadow-[0_2px_14px_rgba(0,0,0,0.06)] p-6 text-[13px] text-gray-700 inline-flex items-start gap-2 w-full print:hidden"><HandCoins className="h-5 w-5 shrink-0 text-gray-900" /><span>Sila sediakan <span className="font-black text-gray-900">{rm(inv.total)}</span> tunai untuk rider semasa penghantaran. Terima kasih.</span></div>
        )}
        {inv.isPaid && <a href={`/resit/${inv.id}`} className="block text-center text-[13px] font-bold text-gray-900 underline print:hidden">Lihat resit rasmi</a>}
        <PrintButton />
        <p className="text-center text-[11px] text-gray-400 print:hidden">Soalan? WhatsApp {SELLER.phone}</p>
      </div>
    </div>
  )
}
