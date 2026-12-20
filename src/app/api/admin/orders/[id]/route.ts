import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { reverseOrderLoyalty } from '@/lib/loyalty-reverse'
import { restoreStorefrontOrderStock } from '@/lib/stock'
import { canTransition, transitionError } from '@/lib/order-status'
import { handleOrderDelivered, handleOrderPaid, reverseAffiliateAttributions } from '@/lib/order-delivered'
import { approveStorefrontOrder } from '@/lib/order-approval'
import { releaseOrderHolds } from '@/lib/order-holds'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  // Audit §0.3: dulu tiada auth — sesiapa dengan UUID dapat alamat/telefon/email pelanggan
  const { forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const { id } = await params
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('orders')
    .select(`
      id, user_id, order_number, status, total, payment_status, payment_method, delivery_address, delivery_slot, notes, created_at, updated_at, admin_notes,
      order_items(id, product_name, variant_name, quantity, unit_price, subtotal)
    `)
    .eq('id', id)
    .single()
  if (error || !data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // Profil pelanggan dibaca berasingan — tiada FK orders→profiles dalam cache skema PostgREST, jadi
  // embed profiles(...) gagalkan seluruh query (404 untuk semua pesanan). Bentuk respons dikekalkan.
  const { data: prof } = data.user_id
    ? await supabase.from('profiles').select('full_name, phone, email').eq('id', data.user_id).maybeSingle()
    : { data: null }
  return NextResponse.json({ ...data, profiles: prof ?? null })
}

// Status yang bermaksud "pesanan diterima" — pesanan menunggu kelulusan yang dipindah ke sini melalui
// dropdown dilalukan ke kelulusan penuh (lib/order-approval), bukan pintas.
const APPROVE_VIA_STATUS = new Set(['confirmed', 'preparing', 'delivering', 'delivered'])

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createAdminClient()
  const { data: profile } = await supabase
    .from('profiles')
    .select('is_admin')
    .eq('id', user.id)
    .single()

  if (!profile?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json()
  const { status, payment_status, payment_ref, action } = body

  // ── First-order approval / rejection ─────────────────────────────
  // Kelulusan penuh (stok + mata ditebus + guna promo + finalized_at + emel) dalam lib/order-approval —
  // dikongsi dengan laluan dropdown status di bawah. Dulu: embed profiles(...) gagalkan query → 400
  // untuk semua pesanan, dan hanya stok ditolak (ditemui semasa cubaan affiliate 17 Dis 2026).
  if (action === 'approve' || action === 'reject') {
    if (action === 'reject') {
      const { data: order } = await supabase.from('orders').select('id, needs_approval').eq('id', id).single()
      if (!order || !order.needs_approval) {
        return NextResponse.json({ error: 'Pesanan tidak memerlukan kelulusan' }, { status: 400 })
      }
      await supabase.from('orders').update({
        status: 'cancelled',
        needs_approval: false,
        cancelled_at: new Date().toISOString(),
      }).eq('id', id)
      // Komisen affiliate pending pesanan yang ditolak → reversed (dulu tergantung "Awaiting delivery" selama-lamanya).
      await reverseAffiliateAttributions(supabase, id, 'order', 'cancelled')
      // Fasa 2 (migration 194): pulangkan mata ditempah & guna promo dituntut masa order dibuat. Idempoten.
      await releaseOrderHolds(supabase, 'order', id)
      return NextResponse.json({ ok: true })
    }
    const r = await approveStorefrontOrder(supabase, id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, stock: r.oversold.length > 0 ? 'oversold' : 'ok' })
  }

  // ── Normal status update ──────────────────────────────────────────
  const VALID_STATUSES = ['pending', 'confirmed', 'preparing', 'delivering', 'delivered', 'cancelled', 'refunded']
  const VALID_PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded', 'failed']

  if (status && !VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
  }
  if (payment_status && !VALID_PAYMENT_STATUSES.includes(payment_status)) {
    return NextResponse.json({ error: 'Invalid payment_status' }, { status: 400 })
  }

  // Audit §4: peraturan peralihan (cancelled → delivered, delivered → pending ditolak)
  const { data: current } = await supabase.from('orders').select('status, needs_approval').eq('id', id).single()
  if (status && !canTransition(current?.status, status)) {
    return NextResponse.json({ error: transitionError(current?.status, status) }, { status: 409 })
  }

  const now = new Date().toISOString()
  const update: Record<string, string | boolean | null> = {}

  // Pesanan menunggu kelulusan (COD/bank pertama) ditukar status melalui dropdown Orders/detail:
  // confirmed/preparing/delivering/delivered → kelulusan penuh (stok, mata, promo, emel pengesahan);
  // cancelled/refunded → sama seperti Tolak (pintu kelulusan ditutup). Dulu dropdown pintas semuanya:
  // stok tak ditolak dan needs_approval kekal true. 'pending' tidak mengubah apa-apa.
  if (status && status !== 'pending' && current?.needs_approval) {
    if (APPROVE_VIA_STATUS.has(status)) {
      const r = await approveStorefrontOrder(supabase, id, { status })
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    }
    update.needs_approval = false
  }

  if (status) {
    update.status = status
    if (status === 'confirmed')  update.confirmed_at  = now
    if (status === 'preparing')  update.preparing_at  = now
    if (status === 'delivering') update.delivering_at = now
    if (status === 'delivered')  update.delivered_at  = now
    if (status === 'cancelled')  update.cancelled_at  = now
    if (status === 'refunded')   update.payment_status = 'refunded'
  }
  if (payment_status) update.payment_status = payment_status
  if (payment_ref !== undefined) update.payment_ref = payment_ref

  const { error } = await supabase.from('orders').update(update).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Delivered side-effects (loyalty + referral + affiliate) — shared with the
  // shipping module so every 'delivered' path behaves identically. Idempotent.
  if (status === 'delivered') {
    await handleOrderDelivered(supabase, id)
  }

  // Audit affiliate 17 Dis 2026 #1: bayaran disahkan SELEPAS order sudah delivered (webhook CHIP
  // terlepas → "Mark Sebagai Paid") — jalankan semula kesan delivered (semua idempotent) supaya
  // komisen affiliate dijadualkan dan mata loyalty diberi. Order belum delivered → tiada apa-apa.
  if (payment_status === 'paid' && status !== 'delivered') {
    await handleOrderPaid(supabase, id)
  }

  // Audit §4: cancel oleh admin pulangkan stok (dulu hilang) + kembalikan mata ditebus
  if (status === 'cancelled' && current?.status !== 'cancelled') {
    await restoreStorefrontOrderStock(supabase, id)
    const { data: o } = await supabase.from('orders').select('user_id, total, order_number').eq('id', id).single()
    if (o?.user_id) await reverseOrderLoyalty(supabase, { id, ...o })
    await reverseAffiliateAttributions(supabase, id, 'order', 'cancelled')   // migration 139/165: pending dibatalkan, credited ditolak balik
    await releaseOrderHolds(supabase, 'order', id)   // migration 194: lepaskan guna promo dituntut (mata sudah dipulang di atas). Idempoten.
  }

  // On refund: reverse earned points + spend, give back redeemed points
  if (status === 'refunded') {
    const { data: orderData } = await supabase
      .from('orders')
      .select('user_id, total, order_number')
      .eq('id', id)
      .single()
    if (orderData?.user_id) {
      await reverseOrderLoyalty(supabase, { id, ...orderData })
    }
    await reverseAffiliateAttributions(supabase, id, 'order')   // migration 139
  }

  // Audit affiliate 17 Dis 2026 #3: payment_status → 'refunded' TANPA menukar status order — tarik
  // balik komisen affiliate (credited → tolak baki) dan mata loyalty, sama seperti status 'refunded'.
  // Kedua-duanya idempotent. Laluan status refunded/cancelled di atas sudah buat perkara yang sama.
  if (payment_status === 'refunded' && status !== 'refunded' && status !== 'cancelled') {
    const { data: o } = await supabase.from('orders').select('user_id, total, order_number').eq('id', id).single()
    if (o?.user_id) await reverseOrderLoyalty(supabase, { id, ...o })
    await reverseAffiliateAttributions(supabase, id, 'order')
  }

  return NextResponse.json({ ok: true })
}
