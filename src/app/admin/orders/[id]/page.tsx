export const dynamic = 'force-dynamic'
import Link from 'next/link'
import { createAdminClient as createClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import { OrderStatusUpdater } from './order-status-updater'
import { PaymentToggle } from './payment-toggle'
import { CodBlockButton } from '@/components/admin/cod-block-button'
import { RefundButton } from './refund-button'
import { ShipmentPanel } from './shipment-panel'
import { ReceiptActions } from '../receipt-actions'
import { InvoiceActions } from './invoice-actions'
import { DeliveryAddressEdit } from './delivery-address-edit'
import { ApprovalBanner } from './approval-banner'
import { shippingOptionSuffix } from '@/lib/delivery-quote-core'

// Komisen affiliate pesanan ini (migration 139/165) + profil affiliate — dipaparkan dalam kad "Affiliate".
type AffRow = {
  id: string; affiliate_id: string; product_id: string | null; line_subtotal: number; rate: number; amount: number
  status: string; credit_after: string | null; reversed_reason: string | null
  affiliate: { id: string; full_name: string | null; referral_code: string | null } | null
  productName: string | null
}

async function getOrder(id: string) {
  const supabase = createClient()
  const { data: order } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('id', id)
    .single()
  if (!order) return null

  const [{ data: profile }, { data: shipment }, { data: carriers }, attrRes] = await Promise.all([
    supabase.from('profiles').select('full_name, phone, email').eq('id', order.user_id).single(),
    supabase.from('order_shipments').select('*, shipping_carriers(*)').eq('order_id', id).is('refund_id', null).maybeSingle(),
    supabase.from('shipping_carriers').select('*').eq('is_active', true).order('sort_order'),
    // Affiliate: siapa rujuk pesanan ini + komisen (dulu tiada di detail pesanan; cubaan 17 Dis 2026). Tahan ralat → kosong.
    supabase.from('affiliate_attributions')
      .select('id, affiliate_id, product_id, line_subtotal, rate, amount, status, credit_after, reversed_reason')
      .eq('order_source', 'order').eq('order_id', id),
  ])

  // Profil affiliate dibaca berasingan — tiada FK dalam cache skema PostgREST untuk embed dari orders.
  const attrs = (attrRes.data ?? []) as Omit<AffRow, 'affiliate' | 'productName'>[]
  const affIds = [...new Set(attrs.map(a => a.affiliate_id))]
  const { data: affProfiles } = affIds.length
    ? await supabase.from('profiles').select('id, full_name, referral_code').in('id', affIds)
    : { data: [] as AffRow['affiliate'][] }
  const items = (order.order_items ?? []) as { product_id: string | null; product_name: string | null }[]
  const affiliate: AffRow[] = attrs.map(a => ({
    ...a,
    affiliate: (affProfiles ?? []).find(p => p?.id === a.affiliate_id) ?? null,
    productName: items.find(i => i.product_id === a.product_id)?.product_name ?? null,
  }))

  return { ...order, profiles: profile ?? null, shipment: shipment ?? null, carriers: carriers ?? [], affiliate }
}

// Label status komisen — selari dengan dashboard affiliate (statusOf).
function affStatusLabel(a: AffRow): string {
  if (a.status === 'credited') return 'Credited'
  if (a.status === 'reversed') return `Reversed · ${(a.reversed_reason ?? 'cancelled').replace(/^order_/, '').replace(/_/g, ' ')}`
  if (a.credit_after) {
    const t = new Date(a.credit_after)
    return t.getTime() > Date.now() ? `On hold until ${t.toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}` : 'Crediting soon'
  }
  return 'Awaiting delivery'
}

// Badge status — warna + label untuk pil status di header.
const statusStyle: Record<string, { label: string; cls: string }> = {
  pending:    { label: 'Pending',    cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  confirmed:  { label: 'Confirmed',  cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  preparing:  { label: 'Preparing',  cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  delivering: { label: 'Dihantar',   cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  delivered:  { label: 'Delivered',  cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cancelled:  { label: 'Cancelled',  cls: 'bg-gray-100 text-gray-500 border-gray-200' },
  refunded:   { label: 'Refunded',   cls: 'bg-red-50 text-red-700 border-red-200' },
}

const paymentMethodLabel: Record<string, string> = {
  fpx: 'FPX Online Banking',
  fpx_b2b: 'FPX Perniagaan',
  card: 'Kad Kredit/Debit',
  duitnow: 'DuitNow QR',
  ewallet: 'E-Wallet',
  shopee_pay: 'ShopeePay',
  cod: 'Cash On Delivery',
  bank_transfer: 'Pindahan Bank',
}

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const order = await getOrder(id)

  if (!order) notFound()

  return (
    <div className="p-4 md:p-6 max-w-4xl">
      {/* ── Header ── */}
      <div className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-bold text-gray-900">{order.order_number}</h1>
              <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${(statusStyle[order.status] ?? statusStyle.pending).cls}`}>
                {(statusStyle[order.status] ?? { label: order.status }).label}
              </span>
            </div>
            <p className="text-sm text-gray-500 mt-1">
              {new Date(order.created_at).toLocaleString('en-MY')}
            </p>
          </div>
          <OrderStatusUpdater orderId={order.id} userId={order.user_id} currentStatus={order.status} deliveryMethod={order.delivery_method} />
        </div>

        {/* Baris aksi — gaya seragam, wrap kemas */}
        <div className="flex flex-wrap items-center gap-2 mt-4">
          {(order.payment_status === 'paid' || (['cod', 'bank_transfer'].includes(order.payment_method) && order.status === 'delivered')) && (
            <ReceiptActions orderId={order.id} canSend={!!order.profiles?.phone} />
          )}
          <InvoiceActions orderId={order.id} canEmail={!!order.profiles?.email} />
          {order.payment_status === 'paid' && order.status !== 'refunded' && (
            <RefundButton orderId={order.id} amount={order.total} />
          )}
          <Link href={`/admin/refunds/new?orderId=${order.id}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white text-red-700 border border-red-200 rounded-lg hover:bg-red-50 transition-colors">
            Refund Terperinci
          </Link>
        </div>
      </div>

      {/* Pesanan COD/bank PERTAMA pelanggan — Lulus/Tolak di sini (dulu hanya /admin/fulfillment yang disorok dari sidebar) */}
      {order.needs_approval && (
        <ApprovalBanner orderId={order.id} paymentMethod={order.payment_method} total={Number(order.total)} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        {/* Customer Info */}
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
          <h2 className="font-semibold text-gray-900 mb-3">Customer Details</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-500">Name</dt>
              <dd className="text-gray-900 font-medium">{order.profiles?.full_name ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Phone</dt>
              <dd className="text-gray-900">{order.profiles?.phone ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Email</dt>
              <dd className="text-gray-900">{order.profiles?.email ?? '—'}</dd>
            </div>
          </dl>
        </div>

        {/* Payment Info */}
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
          <h2 className="font-semibold text-gray-900 mb-3">Payment Details</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-500">Kaedah</dt>
              <dd className="text-gray-900">{paymentMethodLabel[order.payment_method] ?? order.payment_method}</dd>
            </div>
            <div className="flex justify-between items-center">
              <dt className="text-gray-500">Status Payment</dt>
              <dd>
                <PaymentToggle
                  orderId={order.id}
                  currentStatus={order.payment_status}
                  paymentMethod={order.payment_method}
                  currentRef={order.payment_ref}
                />
              </dd>
            </div>
            {order.payment_ref && (
              <div className="flex justify-between">
                <dt className="text-gray-500">Ref</dt>
                <dd className="text-gray-900 font-mono text-xs">{order.payment_ref}</dd>
              </div>
            )}
          </dl>
          {/* Senarai sekat COD (174): pesanan COD yang ditolak semasa hantar → sekat nombor + alamat */}
          {order.payment_method === 'cod' && (() => {
            const l0 = String(order.delivery_address ?? '').split('\n')[0]; const si = l0.indexOf(' | ')
            return <div className="mt-3"><CodBlockButton phone={order.profiles?.phone ?? (si > 0 ? l0.slice(si + 3).trim() : null)} address={order.delivery_address ?? null} postcode={order.postcode ?? null} orderRef={order.order_number ?? null} /></div>
          })()}
        </div>
      </div>

      {/* Affiliate (migration 139/165): siapa yang rujuk pesanan ini dan komisennya — dulu tiada di detail pesanan */}
      {(order.affiliate as AffRow[]).length > 0 && (() => {
        const rows = order.affiliate as AffRow[]
        const people = [...new Map(rows.map(a => [a.affiliate_id, a.affiliate] as const)).values()]
        const live = rows.filter(a => a.status !== 'reversed').reduce((s, a) => s + Number(a.amount), 0)
        // Pesanan refund/batal tetapi komisen masih credited = refund di luar tetingkap clawback (migration 189) — syarikat tanggung.
        const refundedOrder = ['cancelled', 'refunded'].includes(String(order.status)) || String(order.payment_status) === 'refunded'
        return (
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 mb-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="font-semibold text-gray-900">Affiliate</h2>
              <Link href="/admin/affiliates" className="text-xs font-medium text-gray-600 hover:text-gray-900 underline underline-offset-2">Open Affiliate</Link>
            </div>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-gray-500">Referred by</dt>
                <dd className="text-gray-900 font-medium text-right">
                  {people.map((p, i) => (
                    <span key={p?.id ?? i}>
                      {i > 0 && ', '}{p?.full_name ?? 'Affiliate'}
                      {p?.referral_code && <span className="font-mono text-xs text-gray-500 ml-1.5">{p.referral_code}</span>}
                    </span>
                  ))}
                </dd>
              </div>
              {rows.map(a => (
                <div key={a.id} className="flex justify-between gap-3">
                  <dt className="text-gray-500 truncate">{a.productName ?? 'Product'} · {(Number(a.rate) * 100).toFixed(1)}% of RM{Number(a.line_subtotal).toFixed(2)}</dt>
                  <dd className="text-gray-900 tabular-nums shrink-0">RM{Number(a.amount).toFixed(2)} <span className="text-xs text-gray-500">· {affStatusLabel(a)}{refundedOrder && a.status === 'credited' ? ' · kept, refund outside clawback window' : ''}</span></dd>
                </div>
              ))}
              <div className="flex justify-between pt-1.5 border-t border-gray-100 font-semibold text-gray-900">
                <dt>Total commission</dt>
                <dd className="tabular-nums">RM{live.toFixed(2)}</dd>
              </div>
            </dl>
          </div>
        )
      })()}

      {/* Delivery Address + Slot / Pickup — edit inline (alamat + poskod).
          Sentiasa dipapar (dulu disorok bila tiada alamat) supaya alamat yang
          hilang boleh ditambah admin. */}
      <DeliveryAddressEdit
        orderId={order.id}
        deliveryAddress={order.delivery_address ?? null}
        postcode={order.postcode ?? null}
        deliveryMethod={order.delivery_method ?? null}
        deliverySlot={order.delivery_slot ?? null}
        pickupDate={order.pickup_date ?? null}
      />

      {/* Shipment panel */}
      <ShipmentPanel
        orderId={order.id}
        initialShipment={(order as any).shipment}
        carriers={(order as any).carriers}
      />

      {/* Order Items */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm mb-4">
        <div className="px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">Item Orders</h2>
        </div>

        {/* Mobile list */}
        <div className="sm:hidden divide-y divide-gray-50">
          {order.order_items?.map((item: any) => (
            <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900 font-medium">{item.product_name}</p>
                {item.variant_name && (
                  <p className="text-xs font-semibold text-emerald-700">{item.variant_name}</p>
                )}
                <p className="text-xs text-gray-400 mt-0.5">
                  RM{Number(item.unit_price).toFixed(2)} × {item.quantity}
                </p>
              </div>
              <span className="font-semibold text-gray-900 shrink-0">RM{Number(item.subtotal).toFixed(2)}</span>
            </div>
          ))}
        </div>

        {/* Desktop table */}
        <table className="hidden sm:table w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50">
              <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-500">Product</th>
              <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500">Price</th>
              <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500">Kuantiti</th>
              <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {order.order_items?.map((item: any) => (
              <tr key={item.id}>
                <td className="px-5 py-3 text-gray-900">
                  {item.product_name}
                  {item.variant_name && (
                    <span className="block text-xs font-semibold text-emerald-700">{item.variant_name}</span>
                  )}
                </td>
                <td className="px-5 py-3 text-right text-gray-600">RM{Number(item.unit_price).toFixed(2)}</td>
                <td className="px-5 py-3 text-right text-gray-600">{item.quantity}</td>
                <td className="px-5 py-3 text-right font-medium text-gray-900">RM{Number(item.subtotal).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Summary */}
        <div className="px-5 py-4 border-t border-gray-100 space-y-1.5">
          <div className="flex justify-between text-sm text-gray-600">
            <span>Subtotal</span>
            <span>RM{Number(order.subtotal).toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-sm text-gray-600">
            <span>Penghantaran{shippingOptionSuffix(order)}</span>
            <span>{Number(order.delivery_fee) === 0 ? 'Percuma' : `RM${Number(order.delivery_fee).toFixed(2)}`}</span>
          </div>
          {Number(order.discount) > 0 && (
            <div className="flex justify-between text-sm text-green-600">
              <span>Diskaun</span>
              <span>-RM{Number(order.discount).toFixed(2)}</span>
            </div>
          )}
          {Number(order.points_discount) > 0 && (
            <div className="flex justify-between text-sm text-green-600">
              <span>Redeem Points ({order.points_used} pts)</span>
              <span>-RM{Number(order.points_discount).toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold text-gray-900 pt-2 border-t border-gray-100">
            <span>Total</span>
            <span>RM{Number(order.total).toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Notes */}
      {order.notes && (
        <div className="bg-yellow-50 border border-yellow-100 rounded-xl p-4 text-sm text-gray-700">
          <span className="font-medium">Customer note: </span>{order.notes}
        </div>
      )}
    </div>
  )
}
