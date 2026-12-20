import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import type { Metadata } from 'next'
import { LpPaymentVerifier } from './lp-payment-verifier'
import { CodNotice } from '@/components/store/cod-notice'
import { verifyOrderLinkToken } from '@/lib/order-link-token'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Pembayaran Berjaya — SyababFresh' }

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ pesanan?: string; k?: string }> }
// Bentuk item dalam lp_guest_orders.items (jsonb) / lajur legasi — untuk lint & pixel.
type LpOrderItem = { product_id?: string | null; product_name?: string | null; variant_name?: string | null; quantity: number; unit_price: number | string }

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

export default async function ThankYouPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { pesanan, k } = await searchParams

  const supabase = createAdminClient()

  // Fetch LP page for meta pixel + branding
  const { data: page } = await supabase
    .from('landing_pages')
    .select('title, meta_pixel_id')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()

  if (!page) notFound()

  // Fetch order details (+ penanda pixel, migration 167 — jatuh balik bila lajur belum wujud)
  const ORDER_COLS = 'id, status, payment_status, order_number, name, phone, total, delivery_fee, payment_method, items, product_name, variant_name, quantity, unit_price'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let order: any = null
  let pixelFlagSupported = true
  if (pesanan) {
    let r = await supabase.from('lp_guest_orders').select(`${ORDER_COLS}, pixel_purchase_at`).eq('order_number', pesanan).maybeSingle()
    if (r.error && ['42703', 'PGRST204'].includes(r.error.code ?? '')) {
      pixelFlagSupported = false
      r = await supabase.from('lp_guest_orders').select(ORDER_COLS).eq('order_number', pesanan).maybeSingle()
    }
    order = r.data ?? null
  }

  // Fasa 2 keselamatan (20 Dis 2026): nombor pesanan berturutan boleh diteka → nama/telefon/item/
  // UUID (→ /resit) HANYA dipapar bila ?k= sah (pautan terus selepas checkout / redirect CHIP).
  // Tanpa token sah → nombor pesanan + status umum sahaja. Pulang awal di sini supaya claim
  // pixel_purchase_at, Pixel Purchase & LpPaymentVerifier (UUID) tidak dicapai langsung.
  const ok = !!order && verifyOrderLinkToken(order.id, k)
  if (order && !ok) {
    const st = statusUmum(order, ['fpx', 'ewallet'].includes(order.payment_method))
    return (
      <div style={{ minHeight: '100vh', background: '#fafafa', fontFamily: "'DM Sans', sans-serif" }}>
        <header style={{ background: '#fff', borderBottom: '1px solid #e5e7eb', padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 480, margin: '0 auto' }}>
          <Link href="/" style={{ fontWeight: 900, fontSize: 18, color: '#16a34a', textDecoration: 'none' }}>SyababFresh</Link>
          <Link href={`/lp/${slug}`} style={{ fontSize: 13, color: '#6b7280', textDecoration: 'none' }}>← Kembali</Link>
        </header>

        <div style={{ maxWidth: 480, margin: '0 auto', padding: '32px 20px 80px' }}>
          <div style={{ borderRadius: 20, overflow: 'hidden', boxShadow: '0 8px 40px rgba(0,0,0,0.10)', marginBottom: 20 }}>
            <div style={{ background: 'linear-gradient(135deg, #9C0F30 0%, #BE1540 100%)', padding: '36px 24px', textAlign: 'center' }}>
              <p style={{ fontFamily: "'DM Serif Display', serif", fontSize: 26, color: '#fff', marginBottom: 6 }}>{st.title}</p>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.75)' }}>{st.line}</p>
            </div>

            <div style={{ background: '#fff', padding: '24px 20px' }}>
              <div style={{ background: '#fef2f2', borderRadius: 14, padding: 16, marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: '#6b7280' }}>
                  <span>No. Pesanan</span>
                  <span style={{ fontWeight: 900, fontFamily: 'monospace', color: '#9C0F30', fontSize: 14 }}>{order.order_number}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#6b7280' }}>
                  <span>Status</span>
                  <span style={{ fontWeight: 700, color: '#111' }}>{st.title}</span>
                </div>
              </div>
              <p style={{ fontSize: 13, color: '#6b7280', textAlign: 'center', lineHeight: 1.6 }}>Butiran penuh dihantar ke emel / WhatsApp anda.</p>
            </div>
          </div>

          <Link href={`/lp/${slug}`} style={{ display: 'block', textAlign: 'center', fontSize: 14, color: '#9ca3af', textDecoration: 'none', padding: '12px' }}>
            ← Kembali ke halaman produk
          </Link>
        </div>
      </div>
    )
  }

  const items: LpOrderItem[] = Array.isArray(order?.items) && order.items.length > 0
    ? order.items
    : order ? [{ product_name: order.product_name, variant_name: order.variant_name, quantity: order.quantity, unit_price: order.unit_price }]
    : []

  // Meta Pixel Purchase (22 Okt 2026; diperketat 23 Nov 2026, migration 167):
  // - eventID = purchase_<order_number>, SAMA dengan event_id CAPI (lib/order-confirm →
  //   sendCapiPurchase masa bayaran disahkan) → Meta nyahganda pelayar ↔ pelayan.
  // - Meta TIDAK nyahganda salinan pelayar-sahaja, jadi penanda sessionStorage tak cukup
  //   (buka semula dalam sesi/peranti lain = dikira lagi). Kini: tembak HANYA bila order
  //   sudah dibayar DAN claim atomik pixel_purchase_at berjaya (sekali seumur hidup order).
  //   Order masih pending → LpPaymentVerifier sahkan & refresh → render semula → tembak.
  // - Lajur belum wujud (migration 167 belum jalan) → kelakuan lama (penanda sessionStorage).
  // - Nilai dimasukkan ke skrip melalui JSON.stringify (bukan interpolasi mentah).
  const pixelId = String(page.meta_pixel_id ?? '').replace(/[^0-9]/g, '')
  const isPaid = !!order && (order.payment_status === 'paid' || ['confirmed', 'delivering', 'delivered'].includes(String(order.status)))
  let firePixel = false
  if (ok && pixelId) {   // ok ⇒ order wujud & token sah (view tanpa token sudah pulang awal di atas)
    if (!pixelFlagSupported) firePixel = true
    else if (isPaid && !order.pixel_purchase_at) {
      const { data: claimed } = await supabase
        .from('lp_guest_orders')
        .update({ pixel_purchase_at: new Date().toISOString() })
        .eq('id', order.id)
        .is('pixel_purchase_at', null)
        .select('id')
        .maybeSingle()
      firePixel = !!claimed
    }
  }
  const orderNo = order ? String(order.order_number).replace(/[^A-Za-z0-9_-]/g, '') : ''
  const purchaseKey = orderNo ? `sf_lp_purchase_${orderNo}` : `sf_lp_purchase_${slug.replace(/[^A-Za-z0-9_-]/g, '')}_tiada`
  const purchaseData = {
    value: Number(order?.total ?? 0),
    currency: 'MYR',
    content_type: 'product',
    contents: items.map((i) => ({ id: String(i.product_id ?? i.product_name ?? ''), quantity: Number(i.quantity) || 1 })),
    num_items: items.reduce((s, i) => s + (Number(i.quantity) || 1), 0),
  }
  const js = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')
  const purchaseArgs = orderNo
    ? `${js(purchaseData)}, ${js({ eventID: `purchase_${orderNo}` })}`
    : js(purchaseData)

  return (
    <div style={{ minHeight: '100vh', background: '#fafafa', fontFamily: "'DM Sans', sans-serif" }}>
      {/* Confirm FPX payment directly with CHIP if the webhook hasn't landed yet */}
      {ok && order.status === 'pending' && ['fpx', 'ewallet'].includes(order.payment_method) && (
        <LpPaymentVerifier orderId={order.id} />
      )}

      {/* Meta Pixel — Purchase sekali sahaja per order (lihat nota di atas) */}
      {pixelId && firePixel && (
        <script dangerouslySetInnerHTML={{ __html: `
          !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '${pixelId}');
          (function(){
            var k = ${js(purchaseKey)};
            try { if (window.sessionStorage.getItem(k)) return; } catch (e) {}
            fbq('track', 'Purchase', ${purchaseArgs});
            try { window.sessionStorage.setItem(k, '1'); } catch (e) {}
          })();
        ` }} />
      )}

      {/* Header */}
      <header style={{ background: '#fff', borderBottom: '1px solid #e5e7eb', padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 480, margin: '0 auto' }}>
        <Link href="/" style={{ fontWeight: 900, fontSize: 18, color: '#16a34a', textDecoration: 'none' }}>SyababFresh</Link>
        <Link href={`/lp/${slug}`} style={{ fontSize: 13, color: '#6b7280', textDecoration: 'none' }}>← Kembali</Link>
      </header>

      <div style={{ maxWidth: 480, margin: '0 auto', padding: '32px 20px 80px' }}>

        {/* Success card */}
        <div style={{ borderRadius: 20, overflow: 'hidden', boxShadow: '0 8px 40px rgba(0,0,0,0.10)', marginBottom: 20 }}>
          {/* Hero */}
          <div style={{ background: 'linear-gradient(135deg, #9C0F30 0%, #BE1540 100%)', padding: '36px 24px', textAlign: 'center' }}>
            <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'rgba(255,255,255,0.15)', border: '3px solid rgba(255,255,255,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: 32 }}>
              ✅
            </div>
            <p style={{ fontFamily: "'DM Serif Display', serif", fontSize: 26, color: '#fff', marginBottom: 6 }}>Pembayaran Berjaya!</p>
            <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.75)' }}>Bayaran FPX anda telah diterima &amp; disahkan</p>
          </div>

          {/* Order details */}
          <div style={{ background: '#fff', padding: '24px 20px' }}>
            {order ? (
              <>
                <div style={{ background: '#fef2f2', borderRadius: 14, padding: 16, marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: '#6b7280' }}>
                    <span>No. Pesanan</span>
                    <span style={{ fontWeight: 900, fontFamily: 'monospace', color: '#9C0F30', fontSize: 14 }}>{order.order_number}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: '#6b7280' }}>
                    <span>Nama</span>
                    <span style={{ fontWeight: 700, color: '#111' }}>{order.name}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: '#6b7280' }}>
                    <span>No. Telefon</span>
                    <span style={{ fontWeight: 700, color: '#111' }}>{order.phone}</span>
                  </div>
                  <div style={{ borderTop: '1px solid #fecaca', paddingTop: 10, marginTop: 4 }}>
                    {items.map((item, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: i < items.length - 1 ? 6 : 0 }}>
                        <span style={{ color: '#374151' }}>{item.product_name}{item.variant_name ? ` · ${item.variant_name}` : ''} × {item.quantity}</span>
                        <span style={{ fontWeight: 700, color: '#111' }}>RM{(Number(item.unit_price) * item.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  {Number(order.delivery_fee) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 6, color: '#6b7280' }}>
                      <span>Penghantaran</span>
                      <span style={{ fontWeight: 600 }}>RM{Number(order.delivery_fee).toFixed(2)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #fecaca', paddingTop: 10, marginTop: 10, fontWeight: 900, fontSize: 17 }}>
                    <span>Jumlah Dibayar</span>
                    <span style={{ color: '#9C0F30' }}>RM{Number(order.total).toFixed(2)}</span>
                  </div>
                </div>
                {order.payment_method === 'cod' && <div style={{ marginBottom: 16 }}><CodNotice orderNumber={String(order.order_number ?? '')} name={order.name} phone={order.phone} /></div>}

                {/* Next steps */}
                <div style={{ background: '#f0fdf4', borderRadius: 12, padding: '14px 16px', marginBottom: 16, fontSize: 13, color: '#166534' }}>
                  <p style={{ fontWeight: 800, marginBottom: 6 }}>Apa seterusnya?</p>
                  <p style={{ lineHeight: 1.6 }}>✅ Bayaran FPX diterima. Pesanan anda sedang diproses &amp; akan dihantar mengikut jadual. Team kami akan hubungi anda untuk update penghantaran.</p>
                </div>

                {/* Official receipt — LP guests have no /orders page, so this is their access point */}
                <a href={`/resit/${order.id}`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', padding: '13px', background: '#16a34a', color: '#fff', borderRadius: 14, fontWeight: 700, fontSize: 14, textDecoration: 'none', marginBottom: 10, boxSizing: 'border-box' }}>
                  📄 Lihat / Muat Turun Resit Rasmi
                </a>

                {/* Register CTA */}
                <a href={`${process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my'}/daftar`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', padding: '13px', background: '#9C0F30', color: '#fff', borderRadius: 14, fontWeight: 700, fontSize: 14, textDecoration: 'none', marginBottom: 10, boxSizing: 'border-box' }}>
                  🎁 Daftar Akaun — Dapat Loyalty Points &amp; Track Order
                </a>

                {/* WhatsApp button */}
                <WaButton order={order} items={items} />
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '20px 0', color: '#6b7280', fontSize: 14 }}>
                <p style={{ fontSize: 36, marginBottom: 12 }}>🎉</p>
                <p>Pembayaran anda telah diterima. Team kami akan menghubungi anda tidak lama lagi.</p>
              </div>
            )}
          </div>
        </div>

        {/* Back to LP */}
        <Link href={`/lp/${slug}`} style={{ display: 'block', textAlign: 'center', fontSize: 14, color: '#9ca3af', textDecoration: 'none', padding: '12px' }}>
          ← Kembali ke halaman produk
        </Link>
      </div>
    </div>
  )
}

// Client component for WhatsApp (needs window)
function WaButton({ order, items }: { order: { order_number: string; total: number | string }; items: LpOrderItem[] }) {
  const itemLines = items.map((i) =>
    `• ${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''} × ${i.quantity} — RM${(Number(i.unit_price) * i.quantity).toFixed(2)}`
  ).join('\n')

  const msg = encodeURIComponent(
    `Assalamualaikum! Saya ingin sahkan pesanan:\n\n${itemLines}\n\n` +
    `🔢 No. Pesanan: *${order.order_number}*\n` +
    `💰 Jumlah: *RM${Number(order.total).toFixed(2)}*\n` +
    `💳 Bayaran: FPX ✅ Dibayar\n\nTerima kasih!`
  )

  const waNumber = process.env.NEXT_PUBLIC_WHATSAPP_SUPPORT ?? ''
  return (
    <a href={`https://wa.me/${waNumber}?text=${msg}`} target="_blank" rel="noopener noreferrer"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', padding: '14px', background: '#25D366', color: '#fff', borderRadius: 14, fontWeight: 700, fontSize: 15, textDecoration: 'none', boxSizing: 'border-box' }}>
      💬 Hantar Pengesahan via WhatsApp
    </a>
  )
}
