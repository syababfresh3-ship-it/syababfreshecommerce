import type { SupabaseClient } from '@supabase/supabase-js'
import { deductLpOrderStock } from '@/lib/stock'
import { sendWhatsApp } from '@/lib/murpati'
import { sendAdminPush } from '@/lib/push'
import { sendPaymentConfirmedEmail } from '@/lib/zeptomail'
import { sendCapiPurchase, sendCapiPurchaseWhatsApp } from '@/lib/meta-capi'
import { parsePromoNotes } from '@/lib/lp-promo-rules'
import { handleOrderPaid, handleLpGuestPaid } from '@/lib/order-delivered'

// CHIP's RSA public key may be stored as a single line (no newlines) in the
// environment — Node's crypto.verify needs a properly wrapped PEM. Rebuild it.
export function normalizeChipPem(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = raw.replace(/\\n/g, '\n').trim()
  if (s.includes('\n')) return s // already multi-line
  const m = s.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*)-----END \1-----/)
  if (!m) return s
  const label = m[1].trim()
  const body = m[2].replace(/\s+/g, '')
  const lines = body.match(/.{1,64}/g)?.join('\n') ?? body
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`
}

type ConfirmResult = 'confirmed' | 'already' | 'notfound'

// ── Fasa 2 keselamatan (20 Dis 2026, migration 194) ─────────────────────────────────────────────────────
// (a) Tempahan mata & guna promo. Kini ditempah secara atomik masa pesanan DIBUAT (lib/order-holds) dan pesanan
//     ditanda points_reserved_at / promo_claimed_at. Semua laluan lama yang tolak mata / tambah guna promo (sahkan
//     bayaran di sini, /finalize, lib/order-approval, kelulusan LP admin) MESTI langkau bila tempahan masih
//     dipegang — jika tidak, baki ditolak dua kali. Tempahan yang SUDAH dilepaskan (pesanan dibatal →
//     releaseOrderHolds) tetapi pesanan dibuka semula & disahkan (reconcile Pass 1c / 2: bayar selepas batal) →
//     kira seperti dulu. Lajur belum wujud (194 belum dijalankan) → tiada tempahan = kelakuan lama.
export type OrderHoldState = { pointsHeld: boolean; promoHeld: boolean }

type DbErr = { code?: string; message?: string } | null | undefined
const isMissingColumn = (e: DbErr) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /does not exist|Could not find/i.test(e.message ?? ''))

export async function getOrderHoldState(
  supabase: SupabaseClient,
  source: 'order' | 'lp_guest',
  orderId: string,
): Promise<OrderHoldState> {
  const none: OrderHoldState = { pointsHeld: false, promoHeld: false }
  const { data, error } = await supabase
    .from(source === 'order' ? 'orders' : 'lp_guest_orders')
    .select('order_number, points_reserved_at, promo_claimed_at, promo_released_at')
    .eq('id', orderId)
    .maybeSingle()
  if (error) {
    if (!isMissingColumn(error)) console.error('[order-confirm] baca bendera tempahan gagal:', error.message)
    return none
  }
  const row = data as { order_number: string | null; points_reserved_at: string | null; promo_claimed_at: string | null; promo_released_at: string | null } | null
  if (!row) return none
  const promoHeld = !!row.promo_claimed_at && !row.promo_released_at
  let pointsHeld = false
  if (row.points_reserved_at) {
    // Sudah dipulangkan? Penanda pembalikan sama seperti reverseOrderLoyalty / reverseLpLoyalty (lib/loyalty-reverse).
    const { data: rev } = source === 'order'
      ? await supabase.from('loyalty_transactions').select('id').eq('order_id', orderId).eq('type', 'adjustment').like('description', 'Refund %').limit(1)
      : await supabase.from('loyalty_transactions').select('id').ilike('description', `Refund LP ${row.order_number}%`).limit(1)
    pointsHeld = !(rev && rev.length)
  }
  return { pointsHeld, promoHeld }
}

// (b) Semakan purchase CHIP sebelum pesanan disahkan. Dulu status 'paid' sahaja dipercayai — purchase dengan
//     rujukan pesanan lain, atau amaun kurang daripada jumlah pesanan (cth. purchase lama sebelum total diubah),
//     tetap mengesahkan pesanan. Terlebih bayar DIBENARKAN: purchase lama dicipta dari harga item (sebelum
//     pembetulan 20 Dis 2026) → lebih tinggi daripada total. Bayaran gift (deposit/baki) TIDAK melalui semakan ini.
export type ChipPurchaseLike = {
  id?: unknown
  reference?: unknown
  status?: unknown
  purchase?: { total?: unknown } | null
  payment?: { amount?: unknown } | null
}

const toCents = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Amaun purchase CHIP dalam sen: purchase.total (amaun yang dicaj), jika tiada payment.amount. null = tidak diketahui. */
export function chipPaidCents(p: ChipPurchaseLike | null | undefined): number | null {
  return toCents(p?.purchase?.total) ?? toCents(p?.payment?.amount)
}

/** true jika purchase CHIP (status paid) memang untuk pesanan ini & amaunnya cukup. Tidak sepadan → console.error + false. */
export function chipPaymentMatchesOrder(
  p: ChipPurchaseLike | null | undefined,
  order: { id: string; order_number?: string | null; total: number | string | null },
  ctx: string,
): boolean {
  const ref = typeof p?.reference === 'string' && p.reference ? p.reference : null
  const paidCents = chipPaidCents(p)
  const dueCents = Math.round(Number(order.total) * 100)
  const info = { order: order.order_number ?? order.id, purchase: typeof p?.id === 'string' ? p.id : null, reference: ref, paidCents, dueCents }
  if (ref && ref !== order.id) {
    console.error(`[${ctx}] purchase CHIP untuk rujukan lain — pesanan TIDAK disahkan`, info)
    return false
  }
  if (paidCents === null || !Number.isFinite(dueCents) || paidCents < dueCents - 1) {
    console.error(`[${ctx}] amaun CHIP tidak diketahui / kurang daripada jumlah pesanan — pesanan TIDAK disahkan`, info)
    return false
  }
  return true
}

/** Pesanan (kedai dahulu, kemudian LP) untuk semakan purchase CHIP — webhook hanya ada rujukan. */
export async function loadOrderForChipCheck(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ id: string; order_number: string | null; total: number | string | null } | null> {
  type Row = { id: string; order_number: string | null; total: number | string | null }
  const { data: sf } = await supabase.from('orders').select('id, order_number, total').eq('id', orderId).maybeSingle()
  if (sf) return sf as Row
  const { data: lp } = await supabase.from('lp_guest_orders').select('id, order_number, total').eq('id', orderId).maybeSingle()
  return (lp as Row | null) ?? null
}

// Flip an LP guest order pending → confirmed/paid (idempotent: only the caller
// that wins the pending→confirmed transition runs promo/points/notifications).
// Single source of truth shared by the CHIP webhook, the browser verify-payment
// fallback, and the reconciliation cron.
export async function confirmLpGuestOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<ConfirmResult> {
  const { data: lp } = await supabase
    .from('lp_guest_orders')
    .update({ status: 'confirmed', payment_status: 'paid' })
    .eq('id', orderId)
    .eq('status', 'pending')
    .select('id, order_number, name, phone, total, items, payment_method, promo_code_id, user_id, points_used, email, address, notes, ctwa_clid, fbc, fbp, user_agent, client_ip, landing_pages(title, slug)')
    .maybeSingle()

  if (!lp) {
    // Bukan 'pending' lagi (confirmed/preparing/delivering/delivered secara manual) tetapi masih unpaid → bayaran
    // lewat: flip payment_status SAHAJA (tiada promo/stok/notifikasi semula) dan, jika sudah delivered, jalankan
    // kesan delivered+paid (mata + komisen affiliate). Dulu kekal unpaid selamanya. Audit affiliate 17 Dis 2026.
    const { data: late } = await supabase
      .from('lp_guest_orders')
      .update({ payment_status: 'paid' })
      .eq('id', orderId)
      .eq('payment_status', 'unpaid')
      .in('status', ['confirmed', 'preparing', 'delivering', 'delivered'])
      .select('id, status')
      .maybeSingle()
    if (late?.status === 'delivered') await handleLpGuestPaid(supabase, orderId)
    return 'already' // already processed, or id not an LP order
  }

  const order = lp as any

  // Fasa 2 (migration 194): mata/promo mungkin sudah ditempah masa order dibuat → jangan tolak/kira dua kali.
  const holds = await getOrderHoldState(supabase, 'lp_guest', orderId)

  // Promo uses naik bila bayaran FPX disahkan (COD dikira masa buat order)
  if (order.promo_code_id && !holds.promoHeld) {
    await supabase.rpc('increment_promo_uses', { promo_id: order.promo_code_id })
  }
  // Tolak mata ditebus (FPX) — guard flip pending→confirmed pastikan sekali sahaja
  if (order.points_used > 0 && order.user_id && !holds.pointsHeld) {
    await supabase.from('loyalty_transactions').insert({
      user_id: order.user_id, order_id: null, points: -order.points_used, type: 'redeem',
      description: `Redeem ${order.points_used} mata untuk LP ${order.order_number}`,
    })
    await supabase.rpc('increment_points', { uid: order.user_id, pts: -order.points_used })
  }

  // Audit §0.7: potong stok bila bayaran LP disahkan (dulu tak pernah). Sekali sahaja
  // (stock_deducted_at). Oversold → nota + WA/push admin, order tetap teruskan.
  await deductLpOrderStock(supabase, orderId)

  // Loyalty points are earned on delivery (see landing-pages orders PATCH → 'delivered')
  const lpTitle = order.landing_pages?.title ?? 'SyababFresh'
  const itemLines = ((order.items as any[]) ?? [])
    .map((i: any) => `• ${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''} × ${i.quantity} — RM${(Number(i.unit_price) * i.quantity).toFixed(2)}`)
    .join('\n')
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my'

  // Nota: WhatsApp ke customer untuk pengesahan bayaran DIBUANG — guna email sahaja
  // (kurangkan risiko ban WA tidak rasmi). WA ke customer kini hanya untuk tracking.

  // Email pengesahan bayaran (email kini wajib masa order)
  if (order.email) {
    sendPaymentConfirmedEmail({
      to: order.email,
      customerName: order.name,
      orderNumber: order.order_number,
      items: ((order.items as any[]) ?? []).map((i: any) => ({ name: i.product_name, quantity: i.quantity, unit_price: Number(i.unit_price), variant_name: i.variant_name ?? null })),
      total: Number(order.total),
      deliveryAddress: order.address ?? null,
      // Slot & hadiah promo LP disimpan di awal nota order (lib/lp-promo-rules formatPromoNotes)
      deliverySlot: parsePromoNotes(order.notes).slot,
      notes: null,
      gift: parsePromoNotes(order.notes).gift,
      receiptUrl: `${appUrl}/resit/${order.id}`,
    }).catch(() => {})
  }

  // WhatsApp + push to admin
  const adminPhone = process.env.ADMIN_WHATSAPP
  if (adminPhone) {
    sendWhatsApp(adminPhone, [
      `🛒 *Pesanan LP Baru — ${order.order_number}*`,
      ``,
      `👤 *Pelanggan:* ${order.name}`,
      `📱 *Telefon:* ${order.phone}`,
      `🛍️ ${lpTitle}`,
      ``,
      itemLines,
      ``,
      `💰 *Jumlah:* RM${Number(order.total).toFixed(2)}`,
      `💳 *Bayaran:* FPX ✅ Dibayar`,
    ].join('\n')).catch(() => {})
    sendAdminPush({
      title: `💳 LP FPX Dibayar — ${order.order_number}`,
      body: `${order.name} · RM${Number(order.total).toFixed(2)}`,
      url: '/admin/fulfillment',
      tag: 'payment-confirmed',
    }).catch(() => {})
  }

  // CTWA conversion — order FPX dari iklan Click-to-WhatsApp baru sahaja dibayar.
  // Hantar Purchase ke Meta. Race-safe (flip guard) + dedup event_id. Fire-and-forget.
  if (order.ctwa_clid) {
    void sendCapiPurchaseWhatsApp({
      orderId: order.id,
      orderNumber: order.order_number,
      total: Number(order.total),
      phone: order.phone,
      ctwa_clid: order.ctwa_clid,
    }).catch(() => {})
  } else {
    // Purchase CAPI (website) untuk bayaran dalam talian LP (migration 167, 23 Nov 2026):
    // event_id = purchase_<order_number> SAMA dengan pixel page berjaya → Meta nyahganda pelayar↔pelayan,
    // dan isyarat tetap sampai walau pelayar sekat pixel. Atribusi tersimpan masa order (fbc/fbp/ua/ip).
    // Guard flip pending→confirmed pastikan ini jalan sekali sahaja. Fire-and-forget.
    type LpItem = { product_id?: string | null; quantity?: number | string; unit_price?: number | string }
    const capiItems = ((order.items as LpItem[] | null) ?? []).map(i => ({ productId: String(i.product_id ?? ''), quantity: Number(i.quantity) || 1, price: Number(i.unit_price) || 0 }))
    const lpSlug = order.landing_pages?.slug as string | undefined
    void sendCapiPurchase({
      orderId: order.id,
      orderNumber: order.order_number,
      total: Number(order.total),
      items: capiItems,
      userEmail: order.email ?? null,
      userPhone: order.phone ?? null,
      userId: order.user_id ?? null,
      customerName: order.name ?? null,
      clientIp: order.client_ip ?? null,
      userAgent: order.user_agent ?? null,
      fbc: order.fbc ?? null,
      fbp: order.fbp ?? null,
      eventSourceUrl: lpSlug ? `${appUrl}/lp/${lpSlug}` : null,
    }).catch(() => {})
  }

  return 'confirmed'
}

// Flip a storefront order pending/unpaid → confirmed/paid (idempotent). Mirrors
// the LP helper. Loyalty earn/spend is awarded on delivery, not here.
export async function confirmStorefrontOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<ConfirmResult> {
  // Flip BAYARAN sahaja (guard unpaid). Status naik ke 'confirmed' hanya jika masih pending/cancelled (langkah
  // kedua) — order yang SUDAH confirmed/preparing/delivering/delivered (webhook CHIP lewat / reconcile) tidak
  // lagi diundurkan ke 'confirmed'; delivered → kesan delivered+paid dijalankan. Audit affiliate 17 Dis 2026.
  const { data: updated } = await supabase
    .from('orders')
    .update({ payment_status: 'paid', confirmed_at: new Date().toISOString() })
    .eq('id', orderId)
    .eq('payment_status', 'unpaid')
    .select(`
      id, status, user_id, total, order_number, payment_method,
      delivery_address, delivery_slot, notes, points_used, promo_code_id,
      order_items(product_id, variant_id, product_name, quantity, unit_price, variant_name)
    `)
    .maybeSingle()

  if (!updated) return 'already'

  const prevStatus = String((updated as { status?: string | null }).status ?? '')
  if (prevStatus === 'pending' || prevStatus === 'cancelled') {
    await supabase.from('orders').update({ status: 'confirmed' }).eq('id', orderId).eq('status', prevStatus)
  } else if (prevStatus === 'delivered') {
    await handleOrderPaid(supabase, orderId)
  }

  const {
    user_id, total, order_number, payment_method, delivery_address, delivery_slot, notes,
    points_used, promo_code_id, order_items,
  } = updated as any

  // `profiles` has no direct FK to `orders`, so PostgREST can't embed it in the
  // UPDATE … RETURNING above — including it errors the whole statement (PGRST200)
  // and the paid/confirmed flip never persists. Fetch the profile separately.
  const { data: profiles } = user_id
    ? await supabase
        .from('profiles')
        .select('full_name, phone, email, loyalty_tiers(multiplier)')
        .eq('id', user_id)
        .maybeSingle()
    : { data: null }

  // Deduct inventory per item — variant items use deduct_variant_stock, others FIFO batches
  const deductResults = await Promise.all(
    (order_items ?? []).map((item: any) =>
      item.variant_id
        ? supabase.rpc('deduct_variant_stock', { p_variant_id: item.variant_id, p_quantity: item.quantity })
        : supabase.rpc('deduct_inventory', { p_product_id: item.product_id, p_quantity: item.quantity })
    )
  )

  const oversoldItems = (order_items ?? []).filter((_: any, i: number) => deductResults[i].error)
  if (oversoldItems.length > 0) {
    const names = oversoldItems.map((i: any) => i.product_name).join(', ')
    await supabase
      .from('orders')
      .update({ admin_notes: `⚠️ STOK TIDAK MENCUKUPI: ${names}. Hubungi pelanggan.` })
      .eq('id', orderId)
    const adminPhone = process.env.ADMIN_WHATSAPP
    if (adminPhone) {
      sendWhatsApp(adminPhone, [
        `🚨 *STOK TIDAK MENCUKUPI — Tindakan Diperlukan*`,
        ``,
        `Pesanan *${order_number}* telah dibayar (RM${Number(total).toFixed(2)}) tetapi stok tidak mencukupi:`,
        ...oversoldItems.map((i: any) => `• ${i.product_name}`),
        ``,
        `Sila hubungi pelanggan: *${profiles?.full_name ?? '—'}* (${profiles?.phone ?? '—'})`,
        `untuk maklumkan kelewatan / tawaran penggantian.`,
      ].join('\n')).catch(() => {})
    }
  }

  // Fasa 2 (migration 194): mata/promo mungkin sudah ditempah masa order dibuat → jangan tolak/kira dua kali.
  const holds = await getOrderHoldState(supabase, 'order', orderId)

  // Deduct loyalty points used (safe now that payment confirmed)
  if (points_used > 0 && !holds.pointsHeld) {
    await supabase.from('loyalty_transactions').insert({
      user_id, order_id: orderId, points: -points_used, type: 'redeem',
      description: `Redeem ${points_used} mata untuk ${order_number}`,
    })
    await supabase.rpc('increment_points', { uid: user_id, pts: -points_used })
  }

  if (promo_code_id && !holds.promoHeld) {
    await supabase.rpc('increment_promo_uses', { promo_id: promo_code_id })
  }

  const customerEmail = profiles?.email
  if (customerEmail) {
    sendPaymentConfirmedEmail({
      to: customerEmail,
      customerName: profiles?.full_name ?? 'Pelanggan',
      orderNumber: order_number,
      items: (order_items ?? []).map((i: any) => ({ name: i.product_name, quantity: i.quantity, unit_price: i.unit_price, variant_name: i.variant_name ?? null })),
      total: Number(total),
      deliveryAddress: delivery_address ?? null,
      deliverySlot: delivery_slot ?? null,
      notes: notes ?? null,
      receiptUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my'}/resit/${orderId}`,
    }).catch(err => console.error('[confirm-order] email error:', err))
  }

  const adminPhone = process.env.ADMIN_WHATSAPP
  if (adminPhone) {
    const paymentLabel: Record<string, string> = {
      fpx: 'FPX', ewallet: 'E-Wallet', cod: 'COD', bank_transfer: 'Pindahan Bank',
    }
    const itemLines = (order_items ?? [])
      .map((i: any) => `• ${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''} x${i.quantity} — RM${(Number(i.unit_price) * i.quantity).toFixed(2)}`)
      .join('\n')
    const stockWarning = oversoldItems.length > 0
      ? `\n\n⚠️ *STOK TIDAK MENCUKUPI:* ${oversoldItems.map((i: any) => i.product_name).join(', ')}`
      : ''
    sendWhatsApp(adminPhone, [
      `🛒 *Pesanan Baru — ${order_number}*`,
      ``,
      `👤 *Pelanggan:* ${profiles?.full_name ?? '—'}`,
      `📱 *Telefon:* ${profiles?.phone ?? '—'}`,
      ``,
      `🧺 *Item:*`,
      itemLines,
      ``,
      `💰 *Jumlah:* RM${Number(total).toFixed(2)}`,
      `💳 *Bayaran:* ${paymentLabel[payment_method] ?? payment_method} ✅ Dibayar`,
      ``,
      `📍 *Alamat:*`,
      delivery_address ?? '—',
      notes ? `\n📝 *Nota:* ${notes}` : '',
      stockWarning,
    ].filter(Boolean).join('\n')).catch(() => {})
  }

  sendAdminPush({
    title: `💳 FPX Dibayar — ${order_number}`,
    body: `${profiles?.full_name ?? 'Pelanggan'} · RM${Number(total).toFixed(2)}`,
    url: '/admin/fulfillment',
    tag: 'payment-confirmed',
  }).catch(() => {})

  return 'confirmed'
}
