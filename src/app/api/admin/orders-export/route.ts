export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { extractPostcode } from '@/app/admin/lalamove-grouping/zone-config'
import * as XLSX from 'xlsx'

// GET /api/admin/orders-export
// Export RAW semua order belum-dispatch (storefront SYB + LP) → Excel format TikTok Shop
// supaya boleh di-IMPORT terus ke syababfresh-app. syababfresh-app yang PILIH courier
// (Lalamove / Poslaju / Ninja) ikut poskod — storefront TIDAK klasifikasi. Pure read,
// tiada tulis/ubah data.
//
// Beza dgn lalamove-export: TIADA tapisan zon KV & TIADA pos-override — SEMUA kawasan
// keluar (LK + luar-LK). Order reseller (B2B, hantar sendiri) & pickup dikecualikan.

const CATEGORY = 'Syabab Storefront'   // kategori (untuk pilihan masa import)
const DELIVERY_OPTION = 'Shipped by Seller'   // mesti ada "seller" (parser Fresh skip baris tanpa ini)

interface Row {
  'Order ID': string
  'Recipient': string
  'Phone #': string
  'Zipcode': string
  'Post Town': string
  'State': string
  'Detail Address': string
  'Additional address information': string
  'Product Category': string
  'Product Name': string
  'Variation': string
  'Quantity': number
  'Weight(kg)': number
  'Delivery Option': string
  'Order Amount': number
  'COD Amount': number
  'Buyer Message': string
  'Kaedah'?: string   // ?kaedah=1 sahaja (migration 185): Pos Laju | Hari sama | Sejuk
}

// Migration 185: pilihan kurier pelanggan. Lalai eksport TIDAK diubah (staf tahu kurma = pos biasa);
// ?kaedah=1 menambah lajur hujung "Kaedah" untuk semakan manual.
const OPTION_LABEL: Record<string, string> = { poslaju: 'Pos Laju', sameday: 'Hari sama', cold: 'Sejuk' }
const MISSING_COLUMN = new Set(['42703', 'PGRST204'])

export async function GET(req: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const admin = supabase!
  const withKaedah = new URL(req.url).searchParams.get('kaedah') === '1'

  const since = new Date(); since.setDate(since.getDate() - 30)
  const sinceISO = since.toISOString()
  const rows: Row[] = []

  // ── Storefront orders (SYB) ─────────────────────────────────────────────────
  // shipping_option (migration 185) dipilih secara toleran — lajur belum ada → ulang tanpanya.
  const sfQuery = (cols: string) => admin
    .from('orders')
    .select(cols)
    .in('status', ['confirmed', 'preparing'])
    .neq('delivery_method', 'pickup')
    .or('payment_status.eq.paid,payment_method.in.(cod,bank_transfer)')
    // Pintu kelulusan (migration 132, dikuatkuasakan 24 Sep 2026): order yang masih
    // menunggu kelulusan TIDAK diexport — staf Approve di Orders dahulu. NULL = lama/tiada pintu.
    .not('needs_approval', 'is', true)
    .gte('created_at', sinceISO)
  const SF_COLS = 'id, order_number, total, delivery_address, notes, user_id, address_id, payment_method'
  let sfRes = await sfQuery(SF_COLS + ', shipping_option')
  if (sfRes.error && MISSING_COLUMN.has(sfRes.error.code ?? '')) sfRes = await sfQuery(SF_COLS)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sf = (sfRes.data ?? []) as any[]

  if (sf && sf.length) {
    const ids = sf.map((o) => o.id)
    // Buang yang dah ada primary shipment (dah dibook/dispatch)
    const { data: shipped } = await admin.from('order_shipments').select('order_id').is('refund_id', null).in('order_id', ids)
    const shippedSet = new Set((shipped ?? []).map((s) => s.order_id))
    const pending = sf.filter((o) => !shippedSet.has(o.id))

    const userIds = [...new Set(pending.map((o) => o.user_id).filter(Boolean))]
    const addrIds = [...new Set(pending.map((o) => o.address_id).filter(Boolean))]
    const [{ data: profiles }, { data: addresses }, { data: items }] = await Promise.all([
      admin.from('profiles').select('id, full_name, phone').in('id', userIds.length ? userIds : ['—']),
      admin.from('addresses').select('id, postcode, city, state, recipient_name, recipient_phone').in('id', addrIds.length ? addrIds : ['—']),
      admin.from('order_items').select('order_id, product_name, quantity, variant_name').in('order_id', pending.map((o) => o.id)),
    ])
    const pMap = new Map((profiles ?? []).map((p) => [p.id, p]))
    const aMap = new Map((addresses ?? []).map((a) => [a.id, a]))
    const iMap = new Map<string, { product_name: string; quantity: number; variant_name: string | null }[]>()
    for (const it of items ?? []) { const a = iMap.get(it.order_id) ?? []; a.push(it); iMap.set(it.order_id, a) }

    for (const o of pending) {
      const prof = o.user_id ? pMap.get(o.user_id) : null
      const addr = o.address_id ? aMap.get(o.address_id) : null
      const postcode = addr?.postcode ?? extractPostcode(o.delivery_address) ?? ''
      // RAW — tiada tapis zon. Semua kawasan keluar; syababfresh-app klasifikasi courier.
      const its = iMap.get(o.id) ?? [{ product_name: '(item)', quantity: 1, variant_name: null }]
      for (const it of its) {
        rows.push(mkRow({
          orderId: o.order_number,
          recipient: addr?.recipient_name ?? prof?.full_name ?? '',
          phone: addr?.recipient_phone ?? prof?.phone ?? '',
          zipcode: postcode, postTown: addr?.city ?? '', state: addr?.state ?? '',
          address: o.delivery_address ?? '', total: Number(o.total) || 0, notes: o.notes ?? '',
          product: it.product_name, variation: it.variant_name ?? '', qty: it.quantity,
          codAmount: o.payment_method === 'cod' ? Number(o.total) || 0 : 0,
          kaedah: withKaedah ? (OPTION_LABEL[o.shipping_option ?? ''] ?? '') : undefined,
        }))
      }
    }
  }

  // ── LP guest orders (LP) — kecuali reseller (B2B uruskan delivery sendiri) ────
  const lpQuery = (cols: string) => admin
    .from('lp_guest_orders')
    .select(cols)
    .in('status', ['confirmed', 'preparing'])
    .is('tracking_number', null)
    .or('payment_status.eq.paid,payment_method.in.(cod,bank_transfer)')
    // Pintu kelulusan (migration 132, dikuatkuasakan 24 Sep 2026): order yang masih
    // menunggu kelulusan TIDAK diexport — staf Approve di Orders dahulu. NULL = lama/tiada pintu.
    .not('needs_approval', 'is', true)
    .gte('created_at', sinceISO)
  const LP_COLS = 'order_number, name, phone, address, postcode, notes, total, items, product_name, variant_name, quantity, source, delivery_method, payment_method'
  let lpRes = await lpQuery(LP_COLS + ', shipping_option')
  if (lpRes.error && MISSING_COLUMN.has(lpRes.error.code ?? '')) lpRes = await lpQuery(LP_COLS)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lp = (lpRes.data ?? []) as any[]

  for (const o of lp ?? []) {
    if (o.source === 'reseller') continue          // B2B — hantar sendiri, jangan masuk courier
    if (o.delivery_method === 'pickup') continue    // ambil sendiri
    const postcode = (o.postcode ?? extractPostcode(o.address) ?? '').toString().trim()
    const its = (Array.isArray(o.items) && o.items.length
      ? o.items
      : [{ product_name: o.product_name, variant_name: o.variant_name, quantity: o.quantity }]
    ) as { product_name: string; variant_name: string | null; quantity: number }[]
    for (const it of its) {
      rows.push(mkRow({
        orderId: o.order_number, recipient: o.name ?? '', phone: o.phone ?? '',
        zipcode: postcode, postTown: '', state: '', address: o.address ?? '',
        total: Number(o.total) || 0, notes: o.notes ?? '',
        product: it.product_name, variation: it.variant_name ?? '', qty: it.quantity ?? 1,
        codAmount: o.payment_method === 'cod' ? Number(o.total) || 0 : 0,
        kaedah: withKaedah ? (OPTION_LABEL[o.shipping_option ?? ''] ?? '') : undefined,
      }))
    }
  }

  // ── Jana Excel ──────────────────────────────────────────────────────────────
  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Orders')
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  const fname = `orders-export-${new Date().toISOString().slice(0, 10)}.xlsx`

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fname}"`,
    },
  })
}

function mkRow(o: {
  orderId: string; recipient: string; phone: string; zipcode: string; postTown: string; state: string
  address: string; total: number; notes: string; product: string; variation: string; qty: number
  codAmount: number
  kaedah?: string
}): Row {
  return {
    'Order ID': o.orderId,
    'Recipient': o.recipient,
    'Phone #': o.phone,
    'Zipcode': o.zipcode,
    'Post Town': o.postTown,
    'State': o.state,
    'Detail Address': o.address,
    'Additional address information': '',
    'Product Category': CATEGORY,
    'Product Name': o.product,
    'Variation': o.variation,
    'Quantity': o.qty,
    'Weight(kg)': 1,
    'Delivery Option': DELIVERY_OPTION,
    'Order Amount': o.total,
    // COD = jumlah perlu kutip masa hantar; prepaid (fpx/ewallet/bank dah bayar) = 0
    'COD Amount': o.codAmount,
    'Buyer Message': o.notes,
    ...(o.kaedah !== undefined ? { 'Kaedah': o.kaedah } : {}),
  }
}
