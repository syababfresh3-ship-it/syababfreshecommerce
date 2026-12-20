import { createAdminClient } from '@/lib/supabase/admin'
import { shippingOptionSuffix } from '@/lib/delivery-quote-core'
import Link from 'next/link'
import type { Metadata } from 'next'
import { CheckCircle2, FileText, Gift } from 'lucide-react'
import { LpPaymentVerifier } from '../../lp/[slug]/berjaya/lp-payment-verifier'
import { PurchaseTracker } from '@/components/analytics/purchase-tracker'
import { PendingCartClear } from '@/components/store/pending-cart-clear'
import { CodNotice } from '@/components/store/cod-notice'
import { verifyOrderLinkToken } from '@/lib/order-link-token'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Pesanan Berjaya — SyababFresh' }

type Props = { searchParams: Promise<{ pesanan?: string; k?: string }> }

// Status umum untuk view tanpa token — tiada nama/telefon/item/jumlah/UUID.
function statusUmum(o: { status?: unknown; payment_status?: unknown }, online: boolean): { title: string; line: string } {
  const s = String(o.status ?? '')
  if (s === 'cancelled') return { title: 'Pesanan Dibatalkan', line: 'Pesanan ini telah dibatalkan.' }
  if (s === 'refunded') return { title: 'Pesanan Dibayar Balik', line: 'Bayaran pesanan ini telah dikembalikan.' }
  if (s === 'delivered') return { title: 'Pesanan Selesai', line: 'Pesanan telah dihantar.' }
  if (s === 'delivering') return { title: 'Dalam Penghantaran', line: 'Pesanan sedang dalam penghantaran.' }
  if (o.payment_status === 'paid' || (online && ['confirmed', 'preparing'].includes(s))) {
    return { title: 'Pembayaran Diterima', line: 'Bayaran diterima. Pesanan sedang diproses.' }
  }
  if (online && s === 'pending') return { title: 'Menunggu Pengesahan', line: 'Bayaran sedang disahkan.' }
  return { title: 'Pesanan Diterima', line: 'Pesanan anda sedang diproses.' }
}

export default async function CheckoutBerjayaPage({ searchParams }: Props) {
  const { pesanan, k } = await searchParams
  const supabase = createAdminClient()

  const order = pesanan ? await supabase
    .from('lp_guest_orders')
    .select('*')   // termasuk shipping_option (migration 185) tanpa pecah bila lajur belum ada
    .eq('order_number', pesanan)
    .single()
    .then(r => r.data) : null

  type LineItem = { product_name?: string | null; variant_name?: string | null; quantity: number; unit_price: number | string }
  const items: LineItem[] = Array.isArray(order?.items) && order.items.length > 0
    ? order.items
    : order ? [{ product_name: order.product_name, variant_name: order.variant_name, quantity: order.quantity, unit_price: order.unit_price }]
    : []

  const isOnline = order ? ['fpx', 'ewallet', 'shopee_pay'].includes(order.payment_method) : false

  // Fasa 2 keselamatan (20 Dis 2026): nombor pesanan berturutan boleh diteka → nama/telefon/item/
  // UUID (→ /resit) HANYA dipapar bila ?k= sah (pautan terus selepas checkout / redirect CHIP).
  // Tanpa token sah → nombor pesanan + status umum sahaja; tiada pixel, tiada pengesah bayaran.
  const ok = !!order && verifyOrderLinkToken(order.id, k)
  if (order && !ok) {
    const st = statusUmum(order, isOnline)
    return (
      <div className="min-h-screen bg-gray-50">
        {/* Penanda troli dikunci pada nombor pesanan sahaja (bukan UUID) — selamat dikekalkan. */}
        <PendingCartClear orderKey={String(order.order_number)} />

        <header className="bg-white border-b border-gray-100 px-5 py-3.5 flex items-center justify-between max-w-md mx-auto">
          <Link href="/" className="font-black text-lg text-brand-red-600">SyababFresh</Link>
          <Link href="/products" className="text-[13px] text-gray-500">← Beli-belah</Link>
        </header>

        <div className="max-w-md mx-auto px-5 pt-8 pb-20">
          <div className="rounded-3xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.10)] mb-5">
            <div className="bg-gradient-to-br from-brand-red-600 to-brand-red-600 px-6 py-9 text-center">
              <div className="w-[72px] h-[72px] rounded-full bg-white/15 border-[3px] border-white/40 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="h-9 w-9 text-white" />
              </div>
              <p className="text-2xl font-black text-white mb-1.5">{st.title}</p>
              <p className="text-sm text-white/75">{st.line}</p>
            </div>

            <div className="bg-white px-5 py-6">
              <div className="bg-brand-red-50 rounded-2xl p-4 mb-4">
                <div className="flex justify-between text-[13px] mb-2 text-gray-500">
                  <span>No. Pesanan</span>
                  <span className="font-black font-mono text-brand-red-700">{order.order_number}</span>
                </div>
                <div className="flex justify-between text-[13px] text-gray-500">
                  <span>Status</span><span className="font-bold text-gray-900">{st.title}</span>
                </div>
              </div>
              <p className="text-[13px] text-gray-500 text-center mb-4">Butiran penuh dihantar ke emel / WhatsApp anda.</p>

              <Link href="/daftar"
                className="flex items-center justify-center gap-2 w-full py-3 bg-brand-yellow-500 text-white rounded-2xl font-bold text-sm">
                <Gift className="h-4 w-4" /> Daftar / Log Masuk — Kumpul Points & Track Order
              </Link>
            </div>
          </div>

          <Link href="/products" className="block text-center text-sm text-gray-400 py-3">
            ← Kembali beli-belah
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Sahkan bayaran FPX terus dengan CHIP jika webhook belum sampai */}
      {ok && order.status === 'pending' && isOnline && <LpPaymentVerifier orderId={order.id} />}

      {/* Fix 2: kosongkan troli HANYA bila penanda (ditulis checkout sebelum redirect
          gateway) sepadan dengan order ini — bayaran gagal = troli kekal. */}
      {order && <PendingCartClear orderKey={String(order.order_number)} />}

      {/* Fix 4: pixel Purchase untuk order tetamu — props sama seperti /orders/[id]
          (isNew && !bank_transfer); dedupe ikut order id dalam PurchaseTracker. */}
      {ok && order.payment_method !== 'bank_transfer' && (
        <PurchaseTracker
          orderId={order.id}
          orderNumber={String(order.order_number ?? '')}
          total={Number(order.total)}
          items={items.map((i) => ({
            product_name: String(i.product_name ?? ''),
            unit_price: Number(i.unit_price),
            quantity: Number(i.quantity),
          }))}
        />
      )}

      <header className="bg-white border-b border-gray-100 px-5 py-3.5 flex items-center justify-between max-w-md mx-auto">
        <Link href="/" className="font-black text-lg text-brand-red-600">SyababFresh</Link>
        <Link href="/products" className="text-[13px] text-gray-500">← Beli-belah</Link>
      </header>

      <div className="max-w-md mx-auto px-5 pt-8 pb-20">
        <div className="rounded-3xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.10)] mb-5">
          {/* Hero */}
          <div className="bg-gradient-to-br from-brand-red-600 to-brand-red-600 px-6 py-9 text-center">
            <div className="w-[72px] h-[72px] rounded-full bg-white/15 border-[3px] border-white/40 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="h-9 w-9 text-white" />
            </div>
            <p className="text-2xl font-black text-white mb-1.5">
              {isOnline ? 'Pembayaran Berjaya!' : 'Pesanan Diterima!'}
            </p>
            <p className="text-sm text-white/75">
              {isOnline ? 'Bayaran anda telah diterima & disahkan' : 'Pesanan anda sedang diproses'}
            </p>
          </div>

          <div className="bg-white px-5 py-6">
            {order ? (
              <>
                <div className="bg-brand-red-50 rounded-2xl p-4 mb-4">
                  <div className="flex justify-between text-[13px] mb-2 text-gray-500">
                    <span>No. Pesanan</span>
                    <span className="font-black font-mono text-brand-red-700">{order.order_number}</span>
                  </div>
                  <div className="flex justify-between text-[13px] mb-2 text-gray-500">
                    <span>Nama</span><span className="font-bold text-gray-900">{order.name}</span>
                  </div>
                  <div className="flex justify-between text-[13px] mb-2 text-gray-500">
                    <span>No. Telefon</span><span className="font-bold text-gray-900">{order.phone}</span>
                  </div>
                  <div className="border-t border-brand-red-200 pt-2.5 mt-1">
                    {items.map((item, i) => (
                      <div key={i} className={`flex justify-between text-[13px] ${i < items.length - 1 ? 'mb-1.5' : ''}`}>
                        <span className="text-gray-700">{item.product_name}{item.variant_name ? ` · ${item.variant_name}` : ''} × {item.quantity}</span>
                        <span className="font-bold text-gray-900">RM{(Number(item.unit_price) * item.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  {Number(order.delivery_fee) > 0 && (
                    <div className="flex justify-between text-[13px] mt-1.5 text-gray-500">
                      <span>Penghantaran{shippingOptionSuffix(order)}</span><span className="font-semibold">RM{Number(order.delivery_fee).toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t-2 border-brand-red-200 pt-2.5 mt-2.5 font-black text-[17px]">
                    <span>Jumlah</span><span className="text-brand-red-700">RM{Number(order.total).toFixed(2)}</span>
                  </div>
                </div>
                {order.payment_method === 'cod' && <div className="mb-4"><CodNotice orderNumber={String(order.order_number ?? '')} name={order.name} phone={order.phone} /></div>}

                <div className="bg-green-50 rounded-xl px-4 py-3.5 mb-4 text-[13px] text-green-800">
                  <p className="font-extrabold mb-1.5">Apa seterusnya?</p>
                  <p className="leading-relaxed">Pesanan anda sedang diproses & akan dihantar mengikut jadual. Kami akan hubungi anda untuk update penghantaran.</p>
                </div>

                <a href={`/resit/${order.id}`}
                  className="flex items-center justify-center gap-2 w-full py-3 bg-brand-red-600 text-white rounded-2xl font-bold text-sm mb-2.5">
                  <FileText className="h-4 w-4" /> Lihat / Muat Turun Resit
                </a>

                {/* Daftar/login → kumpul points + track order (link ikut phone/email) */}
                <Link href="/daftar"
                  className="flex items-center justify-center gap-2 w-full py-3 bg-brand-yellow-500 text-white rounded-2xl font-bold text-sm">
                  <Gift className="h-4 w-4" /> Daftar / Log Masuk — Kumpul Points & Track Order
                </Link>
              </>
            ) : (
              <div className="text-center py-5 text-gray-500 text-sm">
                <p className="text-4xl mb-3">🎉</p>
                <p>Pesanan anda telah diterima. Team kami akan menghubungi anda tidak lama lagi.</p>
              </div>
            )}
          </div>
        </div>

        <Link href="/products" className="block text-center text-sm text-gray-400 py-3">
          ← Kembali beli-belah
        </Link>
      </div>
    </div>
  )
}
