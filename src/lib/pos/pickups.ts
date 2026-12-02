import type { SupabaseClient } from '@supabase/supabase-js'
import { canTransition, transitionError } from '@/lib/order-status'
import { handleOrderDelivered, handleLpGuestDelivered, sendLpReviewRequest } from '@/lib/order-delivered'
import { awardLpLoyalty } from '@/lib/lp-loyalty'
import { sendDeliveryStatusEmail } from '@/lib/zeptomail'
import { sendUserPush } from '@/lib/push'
import { loadOpenShift, addCashMovement } from '@/lib/pos/shifts'
import { klDateStr } from '@/lib/pos/dates'
import { PosSaleError } from '@/lib/pos/sale'

// Pickups bersatu untuk POS (pemilik 29 Nov 2026): semua order "ambil sendiri" dari TIGA sumber dalam satu senarai
// supaya staf yang jaga kaunter hari itu nampak dan boleh tukar status —
//   pos  : pos_sales pending + is_pickup (borong "Pay at pickup", migration 170). Ready = pickup_ready_at (176);
//          bayar/ambil = TenderSheet sedia ada → /api/pos/sales/:id/pay.
//   shop : orders delivery_method='pickup' (kedai, ahli). Status enum sedia ada: delivering = sedia diambil,
//          delivered = dah diambil (makna sama seperti admin orders).
//   lp   : lp_guest_orders delivery_method='pickup' (LP, Quick Order, CRM). Status set sama.
// Peralihan status ikut lib/order-status (sama dengan admin); kesan sampingan 'delivered' guna fungsi yang admin pakai
// (loyalty, affiliate, jemput ulasan) — tiada laluan baharu. Notifikasi pelanggan HANYA pada Ready (keputusan pemilik):
// push "Sedia Diambil" (ahli) + e-mel templat pickup; Collected senyap. Tiada WA (polisi: WA pelanggan untuk tracking sahaja).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export type PickupSource = 'pos' | 'shop' | 'lp'
export type PickupStage = 'new' | 'ready' | 'approval'
export interface PickupItem { name: string; variantName: string | null; qty: number; unit: 'pcs' | 'kg'; unitPrice: number; lineTotal: number }
export interface PickupRow {
  source: PickupSource
  id: string
  ref: string
  name: string | null
  phone: string | null
  total: number
  balance_due: number
  paid: boolean
  payment_method: string | null
  pickup_date: string | null
  created_at: string
  stage: PickupStage
  status: string
  items: PickupItem[]
  notes: string | null
  by: string | null
  /** Bucket paparan ikut tarikh ambil (dikira pelayan, waktu KL). Tetingkap 7 hari (pemilik 30 Nov 2026): tertunggak /
   *  tanpa tarikh lebih 7 hari TIDAK dipulangkan langsung (hampir pasti dah diambil tapi tak ditutup — tutup di admin). */
  bucket: 'overdue' | 'today' | 'nodate' | 'upcoming'
}

export const PICKUP_SOURCES: PickupSource[] = ['pos', 'shop', 'lp']
export const PICKUP_SOURCE_LABEL: Record<PickupSource, string> = { pos: 'Counter order', shop: 'Online shop', lp: 'LP / Quick Order' }
/** Kaedah bayar di kaunter untuk order online yang belum bayar (tunai masuk laci shift). */
export const PICKUP_COUNTER_METHODS = ['cash', 'duitnow_qr', 'card_terminal', 'ewallet_terminal'] as const
export type PickupCounterMethod = typeof PICKUP_COUNTER_METHODS[number]
const COUNTER_LABEL: Record<PickupCounterMethod, string> = { cash: 'cash', duitnow_qr: 'DuitNow QR', card_terminal: 'card', ewallet_terminal: 'e-wallet' }

const OPEN_DAYS = 60
const WINDOW_DAYS = 7   // pemilik 30 Nov 2026: hanya 7 hari — tertunggak / tanpa tarikh lebih lama tak muncul di POS
const CLOSED = ['delivered', 'cancelled', 'refunded']
const MISSING_COL = '42703'
const n = (v: unknown) => Number(v ?? 0) || 0

const dayMs = 86_400_000
const ymdMs = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`)
/** Tetingkap 7 hari: tarikh ambil ≤ 7 hari lepas (termasuk hari ini & akan datang), atau tanpa tarikh & dibuat ≤ 7 hari lepas. */
const inWindow = (pickupDate: string | null, createdAt: string, today: string) =>
  pickupDate ? ymdMs(today) - ymdMs(pickupDate) <= WINDOW_DAYS * dayMs : Date.now() - Date.parse(createdAt) <= WINDOW_DAYS * dayMs
function bucketOf(pickupDate: string | null, today: string): PickupRow['bucket'] {
  if (!pickupDate) return 'nodate'
  if (pickupDate < today) return 'overdue'
  if (pickupDate === today) return 'today'
  return 'upcoming'
}
const BUCKET_ORDER: Record<PickupRow['bucket'], number> = { overdue: 0, today: 1, nodate: 2, upcoming: 3 }

/** Order online FPX/e-wallet yang belum bayar = pelanggan buka page bayar tapi tak selesai (peraturan admin). */
const hiddenUnpaidOnline = (method: string | null, payStatus: string | null) =>
  (method === 'fpx' || method === 'ewallet') && payStatus !== 'paid'

// ─── pos_sales ──────────────────────────────────────────────────────────────
interface PosSaleRow {
  id: string; receipt_no: string | null; local_ref: string | null; total: number; paid_total: number | null
  customer_name: string | null; customer_phone: string | null; pickup_date: string | null; ordered_at: string | null; sold_at: string
  note: string | null; pickup_ready_at?: string | null
  pos_cashiers: { name: string } | null
  pos_sale_items: { name: string; variant_name: string | null; qty: number; unit: string; unit_price: number; line_total: number }[] | null
}
async function listPosPickups(sb: SB, today: string): Promise<PickupRow[]> {
  const since = new Date(Date.now() - OPEN_DAYS * 86_400_000).toISOString()
  const base = 'id, receipt_no, local_ref, total, paid_total, customer_name, customer_phone, pickup_date, ordered_at, sold_at, note, pos_cashiers!cashier_id(name), pos_sale_items(name, variant_name, qty, unit, unit_price, line_total)'
  const run = (cols: string) => sb.from('pos_sales').select(cols).eq('status', 'pending').eq('is_pickup', true).gte('sold_at', since).order('sold_at', { ascending: true }).limit(200)
  let { data, error } = await run(`${base}, pickup_ready_at`)
  if (error?.code === MISSING_COL) ({ data, error } = await run(base))   // migration 176 belum jalan → tanpa Ready
  if (error) throw new PosSaleError(error.message, 500)
  return ((data ?? []) as unknown as PosSaleRow[]).filter(s => inWindow(s.pickup_date, s.ordered_at ?? s.sold_at, today)).map(s => {
    const total = n(s.total)
    const paid = n(s.paid_total)
    return {
      source: 'pos', id: s.id, ref: s.receipt_no ?? s.local_ref ?? s.id.slice(0, 8),
      name: s.customer_name, phone: s.customer_phone, total, balance_due: Math.max(0, Math.round((total - paid) * 100) / 100), paid: paid >= total && total > 0,
      payment_method: 'pickup', pickup_date: s.pickup_date, created_at: s.ordered_at ?? s.sold_at,
      stage: s.pickup_ready_at ? 'ready' : 'new', status: 'pending',
      items: (s.pos_sale_items ?? []).map(i => ({ name: i.name, variantName: i.variant_name, qty: n(i.qty), unit: i.unit === 'kg' ? 'kg' : 'pcs', unitPrice: n(i.unit_price), lineTotal: n(i.line_total) })),
      notes: s.note, by: s.pos_cashiers?.name ?? null, bucket: bucketOf(s.pickup_date, today),
    }
  })
}

// ─── orders (kedai) ─────────────────────────────────────────────────────────
interface ShopRow {
  id: string; order_number: string; status: string; total: number; payment_method: string | null; payment_status: string | null
  delivery_address: string | null; pickup_date: string | null; notes: string | null; created_at: string; user_id: string | null; needs_approval: boolean | null
  order_items: { product_name: string; quantity: number; unit_price: number }[] | null
}
/** Checkout pickup simpan "Nama | Telefon\nAmbil Sendiri — …" dalam delivery_address. */
function parseAddrHead(addr: string | null): { name: string | null; phone: string | null } {
  const head = (addr ?? '').split('\n')[0] ?? ''
  const i = head.indexOf(' | ')
  if (i < 0) return { name: head.trim() || null, phone: null }
  return { name: head.slice(0, i).trim() || null, phone: head.slice(i + 3).trim() || null }
}
async function listShopPickups(sb: SB, today: string): Promise<PickupRow[]> {
  const since = new Date(Date.now() - OPEN_DAYS * 86_400_000).toISOString()
  const { data, error } = await sb.from('orders')
    .select('id, order_number, status, total, payment_method, payment_status, delivery_address, pickup_date, notes, created_at, user_id, needs_approval, order_items(product_name, quantity, unit_price)')
    .eq('delivery_method', 'pickup').not('status', 'in', `(${CLOSED.join(',')})`).gte('created_at', since)
    .order('created_at', { ascending: true }).limit(200)
  if (error) throw new PosSaleError(error.message, 500)
  const rows = ((data ?? []) as unknown as ShopRow[]).filter(o => !hiddenUnpaidOnline(o.payment_method, o.payment_status) && inWindow(o.pickup_date, o.created_at, today))
  // orders.user_id → auth.users (bukan profiles) jadi tiada embed; ambil profil berasingan untuk nama/telefon sandaran
  const ids = Array.from(new Set(rows.map(r => r.user_id).filter((v): v is string => !!v)))
  const profiles = new Map<string, { full_name: string | null; phone: string | null }>()
  if (ids.length > 0) {
    const { data: ps } = await sb.from('profiles').select('id, full_name, phone').in('id', ids)
    for (const p of (ps ?? []) as { id: string; full_name: string | null; phone: string | null }[]) profiles.set(p.id, p)
  }
  return rows.map(o => {
    const head = parseAddrHead(o.delivery_address)
    const prof = o.user_id ? profiles.get(o.user_id) : undefined
    const paid = o.payment_status === 'paid'
    const total = n(o.total)
    return {
      source: 'shop', id: o.id, ref: o.order_number, name: head.name ?? prof?.full_name ?? null, phone: head.phone ?? prof?.phone ?? null,
      total, balance_due: paid ? 0 : total, paid, payment_method: o.payment_method, pickup_date: o.pickup_date, created_at: o.created_at,
      stage: o.needs_approval && o.status === 'pending' ? 'approval' : o.status === 'delivering' ? 'ready' : 'new', status: o.status,
      items: (o.order_items ?? []).map(i => ({ name: i.product_name, variantName: null, qty: n(i.quantity), unit: 'pcs' as const, unitPrice: n(i.unit_price), lineTotal: Math.round(n(i.quantity) * n(i.unit_price) * 100) / 100 })),
      notes: o.notes, by: null, bucket: bucketOf(o.pickup_date, today),
    }
  })
}

// ─── lp_guest_orders (LP / Quick Order / CRM) ────────────────────────────────
interface LpRow {
  id: string; order_number: string; name: string | null; phone: string | null; status: string; total: number
  payment_method: string | null; payment_status: string | null; pickup_date: string | null; notes: string | null; created_at: string
  source: string | null; staff_name: string | null; needs_approval: boolean | null
  items: { product_name?: string | null; variant_name?: string | null; quantity?: number | string | null; unit_price?: number | string | null }[] | null
  product_name: string | null; variant_name: string | null; quantity: number | null; unit_price: number | string | null
}
const lpStaff = (r: LpRow) => r.staff_name || (r.source?.startsWith('whatsapp-') ? r.source.slice(9) : r.source === 'reseller' ? 'Wholesale' : r.source)
async function listLpPickups(sb: SB, today: string): Promise<PickupRow[]> {
  const since = new Date(Date.now() - OPEN_DAYS * 86_400_000).toISOString()
  const { data, error } = await sb.from('lp_guest_orders')
    .select('id, order_number, name, phone, status, total, payment_method, payment_status, pickup_date, notes, created_at, source, staff_name, needs_approval, items, product_name, variant_name, quantity, unit_price')
    .eq('delivery_method', 'pickup').not('status', 'in', `(${CLOSED.join(',')})`).gte('created_at', since)
    .order('created_at', { ascending: true }).limit(200)
  if (error) throw new PosSaleError(error.message, 500)
  return ((data ?? []) as unknown as LpRow[]).filter(o => !hiddenUnpaidOnline(o.payment_method, o.payment_status) && inWindow(o.pickup_date, o.created_at, today)).map(o => {
    const raw = Array.isArray(o.items) && o.items.length > 0 ? o.items : [{ product_name: o.product_name, variant_name: o.variant_name, quantity: o.quantity, unit_price: o.unit_price }]
    const paid = o.payment_status === 'paid'
    const total = n(o.total)
    return {
      source: 'lp', id: o.id, ref: o.order_number, name: o.name, phone: o.phone, total, balance_due: paid ? 0 : total, paid,
      payment_method: o.payment_method, pickup_date: o.pickup_date, created_at: o.created_at,
      stage: o.needs_approval && o.status === 'pending' ? 'approval' : o.status === 'delivering' ? 'ready' : 'new', status: o.status,
      items: raw.map(i => ({ name: i.product_name ?? '—', variantName: i.variant_name ?? null, qty: n(i.quantity), unit: 'pcs' as const, unitPrice: n(i.unit_price), lineTotal: Math.round(n(i.quantity) * n(i.unit_price) * 100) / 100 })),
      notes: o.notes, by: lpStaff(o) ?? null, bucket: bucketOf(o.pickup_date, today),
    }
  })
}

/** Pickup terbuka dalam tetingkap 7 hari, tiga sumber, disusun: tertunggak → hari ini → tanpa tarikh → akan datang; dalam bucket ikut masa order. */
export async function listOpenPickups(sb: SB): Promise<{ rows: PickupRow[]; today: string; errors: string[] }> {
  const today = klDateStr()
  const errors: string[] = []
  const settled = await Promise.allSettled([listPosPickups(sb, today), listShopPickups(sb, today), listLpPickups(sb, today)])
  const rows: PickupRow[] = []
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') rows.push(...r.value)
    else { const msg = r.reason instanceof Error ? r.reason.message : String(r.reason); errors.push(`${PICKUP_SOURCES[i]}: ${msg}`); console.error('[pos-pickups]', PICKUP_SOURCES[i], msg) }
  })
  rows.sort((a, b) => BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] || (a.pickup_date ?? '').localeCompare(b.pickup_date ?? '') || a.created_at.localeCompare(b.created_at))
  return { rows, today, errors }
}

// ─── Tindakan ───────────────────────────────────────────────────────────────
export type PickupAction = 'ready' | 'collected'
export interface PickupActor { cashierId: string | null; cashierName: string; registerId: string | null }

/** Tunai bayar di kaunter → cash-in laci shift register ini (corak mod Deliver). Best-effort. */
async function recordCounterCash(sb: SB, actor: PickupActor, amount: number, reason: string): Promise<boolean> {
  if (!actor.registerId || amount <= 0) return false
  const shift = await loadOpenShift(sb, actor.registerId).catch(() => null)
  if (!shift) return false
  try { await addCashMovement(sb, shift.id, { type: 'in', amount, reason, cashierId: actor.cashierId }); return true }
  catch (e) { console.error('[pos-pickups] cash-in gagal', e instanceof Error ? e.message : e); return false }
}

const now = () => new Date().toISOString()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Pickup kaunter: hanya Ready (bayar/ambil melalui /api/pos/sales/:id/pay sedia ada). */
async function actPos(sb: SB, id: string, action: PickupAction) {
  if (action !== 'ready') throw new PosSaleError('Counter pickups are collected by taking payment', 400)
  const { data, error } = await sb.from('pos_sales').update({ pickup_ready_at: now() }).eq('id', id).eq('status', 'pending').eq('is_pickup', true).is('pickup_ready_at', null).select('id')
  if (error) {
    if (error.code === MISSING_COL) throw new PosSaleError('Migration 176 (POS pickup Ready) has not been run', 503)
    throw new PosSaleError(error.message, 500)
  }
  if (!data || data.length === 0) {
    const { data: cur } = await sb.from('pos_sales').select('status, is_pickup, pickup_ready_at').eq('id', id).maybeSingle()
    if (!cur) throw new PosSaleError('Sale not found', 404)
    if (cur.pickup_ready_at) return { ok: true, already: true }
    throw new PosSaleError('This sale is no longer an open pickup', 409)
  }
  return { ok: true }
}

async function notifyReadyShop(sb: SB, o: { id: string; order_number: string; user_id: string | null }) {
  // Push ahli (teks sama seperti admin OrderStatusUpdater untuk pickup) + e-mel templat pickup — kedua-dua best-effort
  if (o.user_id) {
    sendUserPush(o.user_id, { title: 'Sedia Diambil 🎉', body: 'Pesanan anda sedia untuk diambil di kedai SyababFresh, Bangi.', url: `/orders/${o.id}`, tag: 'order-update' }).catch(() => {})
    const { data: prof } = await sb.from('profiles').select('full_name, email').eq('id', o.user_id).maybeSingle()
    if (prof?.email) sendDeliveryStatusEmail({ to: prof.email, customerName: prof.full_name ?? 'Pelanggan', orderNumber: o.order_number, status: 'delivering', orderId: o.id, pickup: true }).catch(err => console.error('[pos-pickups] email ready gagal', err))
  }
}

async function actShop(sb: SB, id: string, action: PickupAction, method: PickupCounterMethod | null, actor: PickupActor) {
  const { data: o } = await sb.from('orders').select('id, order_number, status, payment_status, payment_method, total, user_id, needs_approval, delivery_method').eq('id', id).maybeSingle()
  if (!o) throw new PosSaleError('Order not found', 404)
  if (o.delivery_method !== 'pickup') throw new PosSaleError('Not a pickup order', 409)
  if (o.needs_approval && o.status === 'pending') throw new PosSaleError('Waiting for admin approval (COD) — approve in Admin › Orders first', 409)
  const target = action === 'ready' ? 'delivering' : 'delivered'
  if (!canTransition(o.status, target)) throw new PosSaleError(transitionError(o.status, target), 409)
  const ts = now()
  const patch: Record<string, unknown> = { status: target, updated_at: ts }
  if (target === 'delivering') patch.delivering_at = ts
  if (target === 'delivered') patch.delivered_at = ts
  let cashRecorded = false
  if (action === 'collected' && o.payment_status !== 'paid') {
    if (!method) throw new PosSaleError('Choose how the customer paid', 400)
    patch.payment_status = 'paid'
    patch.payment_ref = `POS pickup · ${COUNTER_LABEL[method]} · ${actor.cashierName} · ${ts.slice(0, 16).replace('T', ' ')}`
    if (method === 'cash') cashRecorded = await recordCounterCash(sb, actor, n(o.total), `Pickup #${o.order_number} paid at counter (cash)`)
  }
  const { error } = await sb.from('orders').update(patch).eq('id', id)
  if (error) throw new PosSaleError(error.message, 500)
  if (target === 'delivered') await handleOrderDelivered(sb, id)   // loyalty + affiliate + jemput ulasan (idempoten, sama dengan admin)
  if (target === 'delivering' && o.status !== 'delivering') await notifyReadyShop(sb, o)
  return { ok: true, cash_recorded: cashRecorded }
}

async function actLp(sb: SB, id: string, action: PickupAction, method: PickupCounterMethod | null, actor: PickupActor) {
  const { data: o } = await sb.from('lp_guest_orders').select('id, order_number, status, payment_status, payment_method, total, user_id, email, name, notes, needs_approval, delivery_method').eq('id', id).maybeSingle()
  if (!o) throw new PosSaleError('Order not found', 404)
  if (o.delivery_method !== 'pickup') throw new PosSaleError('Not a pickup order', 409)
  if (o.needs_approval && o.status === 'pending') throw new PosSaleError('Waiting for admin approval (COD) — approve in Admin › Landing Pages › Orders first', 409)
  const target = action === 'ready' ? 'delivering' : 'delivered'
  if (!canTransition(o.status, target)) throw new PosSaleError(transitionError(o.status, target), 409)
  const ts = now()
  const patch: Record<string, unknown> = { status: target, updated_at: ts }
  if (target === 'delivering') patch.delivering_at = ts
  if (target === 'delivered') patch.delivered_at = ts
  let cashRecorded = false
  if (action === 'collected' && o.payment_status !== 'paid') {
    if (!method) throw new PosSaleError('Choose how the customer paid', 400)
    patch.payment_status = 'paid'
    patch.notes = [o.notes, `Paid at pickup (${COUNTER_LABEL[method]}) · ${actor.cashierName} · ${ts.slice(0, 16).replace('T', ' ')}`].filter(Boolean).join(' · ')
    if (method === 'cash') cashRecorded = await recordCounterCash(sb, actor, n(o.total), `Pickup #${o.order_number} paid at counter (cash)`)
  }
  const { error } = await sb.from('lp_guest_orders').update(patch).eq('id', id)
  if (error) throw new PosSaleError(error.message, 500)
  if (target === 'delivered') {
    // Sama seperti admin LP PATCH 'delivered': mata (ahli / padan telefon) + komisen affiliate + jemput ulasan — semua idempoten
    const { data: lp } = await sb.from('lp_guest_orders').select('id, order_number, phone, total, payment_method, payment_status, user_id, source').eq('id', id).single()
    if (lp) { await awardLpLoyalty(sb, lp).catch(() => {}); await handleLpGuestDelivered(sb, id).catch(() => {}); await sendLpReviewRequest(sb, id).catch(() => {}) }
  }
  if (target === 'delivering' && o.status !== 'delivering') {
    if (o.user_id) sendUserPush(o.user_id, { title: 'Sedia Diambil 🎉', body: 'Pesanan anda sedia untuk diambil di kedai SyababFresh, Bangi.', url: '/orders', tag: 'order-update' }).catch(() => {})
    if (o.email) sendDeliveryStatusEmail({ to: o.email, customerName: o.name ?? 'Pelanggan', orderNumber: o.order_number, status: 'delivering', pickup: true }).catch(err => console.error('[pos-pickups] email ready gagal', err))
  }
  return { ok: true, cash_recorded: cashRecorded }
}

export async function actOnPickup(sb: SB, p: { source: string; id: string; action: string; method?: unknown; actor: PickupActor }) {
  if (!PICKUP_SOURCES.includes(p.source as PickupSource)) throw new PosSaleError('Unknown source', 400)
  if (!UUID_RE.test(p.id)) throw new PosSaleError('Invalid id', 400)
  if (p.action !== 'ready' && p.action !== 'collected') throw new PosSaleError('Unknown action', 400)
  const method = typeof p.method === 'string' && (PICKUP_COUNTER_METHODS as readonly string[]).includes(p.method) ? p.method as PickupCounterMethod : null
  if (p.source === 'pos') return actPos(sb, p.id, p.action)
  if (p.source === 'shop') return actShop(sb, p.id, p.action, method, p.actor)
  return actLp(sb, p.id, p.action, method, p.actor)
}
