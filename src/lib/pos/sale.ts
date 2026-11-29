import type { SupabaseClient } from '@supabase/supabase-js'
import { upsertCustomer } from '@/lib/customers'
import { normalizePhone } from '@/lib/phone'
import { cartDiscountAmount, computeTotals, lineGross, lineTotal, rm, round2, round3 } from '@/lib/pos/money'
import { deductPosSaleStock } from '@/lib/pos/stock'
import { loadOpenShift } from '@/lib/pos/shifts'
import { stampSaleConsign } from '@/lib/pos/consign'
import { buildPosCatalog } from '@/lib/pos/catalog'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'
import { readApproval } from '@/lib/pos/pin'
import { evaluatePromo, type PromoItem, type PromoRow } from '@/lib/promo-rules'
import { countGuestPromoUses } from '@/lib/promo-usage'
import { POS_PAY_METHODS, type PosCatalog, type PosPaymentInput, type PosSaleDetail, type PosSalePayload, type PosTicketDiscount, type PosTicketLine, type PosTicketPoints } from '@/lib/pos/types'
import { awardSaleLoyalty, lookupMember, maxRedeemablePoints, pointsToRm, reverseSaleLoyalty, type SaleLoyaltyResult } from '@/lib/pos/loyalty'

// Cipta & lengkapkan jualan POS (server). Server SAHKAN bentuk data, KIRA SEMULA jumlah dengan peraturan
// yang sama (lib/pos/money.ts) dan tolak kalau bayaran tak padan jumlah. Insert atomik + idempoten via RPC
// pos_create_sale (client_txn_id). Kesan sampingan selepas paid: stok (pek sahaja), CRM, promo.
//
// Sempadan amanah (14 Nov 2026) — badan permintaan boleh dipalsukan, jadi server kuat kuasa sendiri:
//  • catalog_price = harga katalog register (bukan nilai klien); harga unit BAWAH katalog → perlu keistimewaan
//  • diskaun baris / tiket melebihi tetapan cashierMaxDiscountPct → perlu keistimewaan
//  • promo dinilai semula (input sama seperti /api/pos/promo/validate); diskaun klien diabaikan
//  • shift SENTIASA ditentukan server (shift_id klien diabaikan); requireShift & tiada shift terbuka → 409 STORE_CLOSED
//  • mata loyalty (migration 169): tebusan disahkan semula — ahli ikut telefon tiket, baki & had (lib/pos/loyalty) di
//    server, baki ditolak DALAM pos_create_sale (atomik); selepas paid ahli kumpul mata / bukan ahli → mata menunggu
// Keistimewaan = admin, kasyer peranan manager, atau token kelulusan manager (body.approval, lib/pos/pin signApproval).
// Item manual (productId null) kekal harga bebas — macam UI. Kecualian: jualan pendua (client_txn_id dah wujud)
// dipulangkan AWAL tanpa semakan supaya ulangan selepas rangkaian putus tak ditolak oleh perubahan katalog/shift.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export class PosSaleError extends Error { constructor(msg: string, public status = 400, public code: string | null = null) { super(msg) } }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
const optUuid = (v: unknown) => (isUuid(v) ? v : null)
const money = (v: unknown, max = 1_000_000) => { const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > max) throw new PosSaleError('Invalid amount'); return round2(x) }

function cleanLines(raw: unknown): PosTicketLine[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new PosSaleError('No items in this sale')
  if (raw.length > 200) throw new PosSaleError('Too many lines')
  return raw.map((l, i) => {
    const o = (l ?? {}) as Record<string, unknown>
    const unit = o.unit === 'kg' ? 'kg' : 'pcs'
    const qtyN = Number(o.qty)
    if (!Number.isFinite(qtyN) || qtyN <= 0 || qtyN > 100_000) throw new PosSaleError(`Invalid quantity on line ${i + 1}`)
    const qty = unit === 'kg' ? round3(qtyN) : Math.round(qtyN)
    if (qty <= 0) throw new PosSaleError(`Invalid quantity on line ${i + 1}`)
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 160) : ''
    if (!name) throw new PosSaleError(`Empty item name on line ${i + 1}`)
    return {
      lineId: typeof o.lineId === 'string' ? o.lineId : `${i}`,
      productId: optUuid(o.productId), variantId: optUuid(o.variantId),
      name, variantName: typeof o.variantName === 'string' ? o.variantName.slice(0, 80) : null,
      unit, qty,
      unitPrice: money(o.unitPrice),
      catalogPrice: o.catalogPrice == null ? null : money(o.catalogPrice),
      lineDiscount: money(o.lineDiscount ?? 0),
      sellByWeight: unit === 'kg',
      sku: typeof o.sku === 'string' ? o.sku.slice(0, 80) : null,
      barcode: typeof o.barcode === 'string' ? o.barcode.slice(0, 80) : null,
    }
  })
}

function cleanPayments(raw: unknown): PosPaymentInput[] {
  if (!Array.isArray(raw)) return []
  if (raw.length > 4) throw new PosSaleError('Too many payments')
  return raw.map(p => {
    const o = (p ?? {}) as Record<string, unknown>
    if (!POS_PAY_METHODS.includes(o.method as never)) throw new PosSaleError('Invalid payment method')
    const status = o.status === 'pending' ? 'pending' : 'paid'
    return {
      method: o.method as PosPaymentInput['method'],
      amount: money(o.amount),
      tendered: o.tendered == null ? null : money(o.tendered),
      change_given: o.change_given == null ? null : money(o.change_given),
      ref: typeof o.ref === 'string' ? o.ref.trim().slice(0, 80) || null : null,
      status,
    }
  })
}

/** Harga baris vs katalog register: catalog_price ditulis semula dengan harga server; bawah katalog → perlu keistimewaan.
 *  Item tiada dalam katalog (disorok/dipadam/senarai harga bertukar selepas ditambah) → tolak supaya kasyer tambah semula. */
function enforceCatalogPrices(lines: PosTicketLine[], catalog: PosCatalog, privileged: boolean) {
  const byKey = new Map(catalog.items.map(i => [i.key, i]))
  for (const l of lines) {
    if (!l.productId) continue
    const item = byKey.get(l.unit === 'kg' ? `${l.productId}:kg` : `${l.productId}:${l.variantId ?? ''}`)
    if (!item) {
      if (privileged) continue
      throw new PosSaleError(`"${l.name}" is no longer in the catalog — remove it and add it again`, 409, 'CATALOG_CHANGED')
    }
    l.catalogPrice = item.price
    if (!privileged && l.unitPrice < item.price - 0.005) {
      throw new PosSaleError(`"${l.name}" is priced below the catalog price (${rm(item.price)}) — manager PIN required`, 403, 'MANAGER_REQUIRED')
    }
  }
}

/** Had diskaun kasyer (cashierMaxDiscountPct) — peraturan sama seperti DiscountSheet/LineSheet, tetapi dikuatkuasa di sini. */
export function enforceDiscountCaps(lines: PosTicketLine[], discount: PosTicketDiscount | null, capPct: number, privileged: boolean, perUnitCapRm = 0) {
  if (privileged) return
  for (const l of lines) {
    if (!l.productId || !(l.lineDiscount > 0)) continue
    const gross = lineGross(l)
    // Borong (29 Nov): kasyer boleh beri sehingga RM<perUnitCapRm> sekarton/seunit tanpa manager — mana lebih besar antara % dan RM/unit
    const allowance = Math.max(gross * capPct / 100, perUnitCapRm > 0 ? l.qty * perUnitCapRm : 0)
    if (gross > 0 && l.lineDiscount > allowance + 0.005) {
      throw new PosSaleError(`Line discount on "${l.name}" exceeds the cashier limit of ${capPct}%${perUnitCapRm > 0 ? ` (or RM${perUnitCapRm} per unit on wholesale)` : ''} — manager PIN required`, 403, 'MANAGER_REQUIRED')
    }
  }
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0))
  const amt = cartDiscountAmount(subtotal, discount)
  if (subtotal > 0 && amt > 0 && amt / subtotal * 100 > capPct + 1e-9) {
    throw new PosSaleError(`Ticket discount ${(amt / subtotal * 100).toFixed(0)}% exceeds the cashier limit of ${capPct}% — manager PIN required`, 403, 'MANAGER_REQUIRED')
  }
}

/** Promo dinilai semula dengan input yang SAMA seperti /api/pos/promo/validate (subtotal selepas diskaun tiket, baris berproduk
 *  tanpa kategori, kiraan guna ikut telefon). Diskaun klien diabaikan; beza → 409 PROMO_CHANGED (kasyer guna semula kod). */
async function verifyPromo(sb: SB, promo: { id: string; code: string; discount: number } | null, lines: PosTicketLine[], discount: PosTicketDiscount | null, phone: string) {
  if (!promo) return null
  const { data: row, error } = await sb.from('promo_codes').select('*').eq('id', promo.id).maybeSingle()
  if (error) throw new PosSaleError(error.message, 500)
  if (!row) throw new PosSaleError('Promo code not found — remove it from the ticket', 409, 'PROMO_INVALID')
  const pr = row as PromoRow
  if (pr.type === 'free_shipping') throw new PosSaleError('Free-shipping codes do not apply at the counter', 409, 'PROMO_INVALID')
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0))
  const base = round2(subtotal - cartDiscountAmount(subtotal, discount))
  const items: PromoItem[] = lines.filter(l => l.productId).map(l => ({ product_id: l.productId!, line_total: lineTotal(l) }))
  let priorUses = 0
  if (phone) {
    priorUses = await countGuestPromoUses(sb, promo.id, phone)
    const { count } = await sb.from('pos_sales').select('id', { count: 'exact', head: true }).eq('promo_code_id', promo.id).eq('customer_phone', phone).neq('status', 'void')
    priorUses += count ?? 0
  }
  const r = evaluatePromo(pr, { subtotal: base, deliveryFee: 0, items, priorUses })
  if (!r.ok) throw new PosSaleError(`Promo ${pr.code}: ${r.error}`, 409, 'PROMO_INVALID')
  if (Math.abs(r.discount - promo.discount) > 0.011) throw new PosSaleError(`Promo ${pr.code} is now −${rm(r.discount)} — apply the code again`, 409, 'PROMO_CHANGED')
  return { id: promo.id, code: pr.code, discount: round2(r.discount) }
}

export interface CreateSaleCtx {
  userId: string; cashierId: string | null
  /** admin atau kasyer peranan manager — bebas had diskaun & semakan harga bawah katalog (token kelulusan juga memberi ini). */
  privileged?: boolean
}
export interface CreateSaleResult { id: string; receipt_no: string | null; status: 'pending' | 'paid'; duplicate: boolean; loyalty?: SaleLoyaltyResult | null }

export async function createSale(sb: SB, body: unknown, ctx: CreateSaleCtx): Promise<CreateSaleResult> {
  const b = (body ?? {}) as Partial<PosSalePayload> & Record<string, unknown>
  if (!isUuid(b.client_txn_id)) throw new PosSaleError('client_txn_id (uuid) required')

  // Pendua (ulang selepas respons hilang / tekan dua kali) → pulangkan jualan sedia ada tanpa semakan lanjut
  const { data: dup } = await sb.from('pos_sales').select('id, receipt_no, status').eq('client_txn_id', b.client_txn_id).maybeSingle()
  if (dup && dup.status !== 'void') return { id: dup.id, receipt_no: dup.receipt_no, status: dup.status as 'pending' | 'paid', duplicate: true }

  const lines = cleanLines(b.lines)
  let payments = cleanPayments(b.payments)
  const discount: PosTicketDiscount | null = b.discount && typeof b.discount === 'object'
    ? { type: (b.discount as { type?: string }).type === 'pct' ? 'pct' as const : 'rm' as const, value: money((b.discount as { value?: unknown }).value ?? 0), note: typeof (b.discount as { note?: unknown }).note === 'string' ? String((b.discount as { note?: unknown }).note).slice(0, 120) : null }
    : null
  const promoIn = b.promo && typeof b.promo === 'object' && isUuid((b.promo as { id?: unknown }).id)
    ? { id: (b.promo as { id: string }).id, code: String((b.promo as { code?: unknown }).code ?? '').slice(0, 40), discount: money((b.promo as { discount?: unknown }).discount ?? 0) }
    : null
  const customer = b.customer && typeof b.customer === 'object' ? (b.customer as { phone?: unknown; name?: unknown; id?: unknown }) : null
  const phoneNorm = (customer ? normalizePhone(typeof customer.phone === 'string' ? customer.phone : null) : '') ?? ''
  // Pickup (170): simpan belum bayar — bayaran placeholder 'pickup' pending ditetapkan server; shift tak wajib (team sale keyin awal)
  const pickupIn = b.pickup && typeof b.pickup === 'object'
    ? { date: typeof (b.pickup as { date?: unknown }).date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test((b.pickup as { date: string }).date) ? (b.pickup as { date: string }).date : null }
    : null
  const soldByIn = optUuid(b.sold_by_cashier_id)   // 175: kasyer team sale yang dikreditkan (pilihan kasyer di tiket)
  const pointsIn: PosTicketPoints | null = b.points && typeof b.points === 'object' && isUuid((b.points as { userId?: unknown }).userId)
    ? { userId: (b.points as { userId: string }).userId, points: Math.floor(Number((b.points as { points?: unknown }).points) || 0) }
    : null
  if (pointsIn && (pointsIn.points <= 0 || pointsIn.points > 1_000_000)) throw new PosSaleError('Invalid points amount')

  // Sumber kebenaran server: katalog register (harga senarai/override), tetapan POS, shift terbuka.
  // Tiket Borong (171): katalog dibina dengan senarai harga borong dari tetapan → harga baris disahkan terhadapnya.
  const registerId = optUuid(b.register_id)
  const wholesale = b.wholesale === true
  const settingsRes = await sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
  const settings = parsePosSettings(settingsRes.data?.value ?? null)
  if (wholesale && !settings.wholesalePriceListId) throw new PosSaleError('Wholesale price list is not set in POS Settings', 400, 'WHOLESALE_UNSET')
  const [catalog, openShift] = await Promise.all([
    buildPosCatalog(sb, { registerId, priceListId: wholesale ? settings.wholesalePriceListId : null }).catch(() => null),
    loadOpenShift(sb, registerId).catch(() => null),
  ])
  if (!catalog) throw new PosSaleError('Could not load the catalog to verify prices — try again', 503, 'CATALOG_UNAVAILABLE')
  const privileged = !!ctx.privileged || !!readApproval(b.approval)

  if (settings.requireShift && !openShift && !pickupIn) {
    throw new PosSaleError(registerId ? 'Store is closed — open the store before selling' : 'Choose a register before selling', 409, 'STORE_CLOSED')
  }
  const shiftId = openShift?.id ?? null

  enforceCatalogPrices(lines, catalog, privileged)
  enforceDiscountCaps(lines, discount, settings.cashierMaxDiscountPct, privileged, wholesale ? settings.wholesaleMaxLineDiscountRm : 0)
  const promo = await verifyPromo(sb, promoIn, lines, discount, phoneNorm)
  // Borong tiada mata loyalty (keputusan pemilik 29 Nov 2026): tolak tebusan pada tiket Wholesale; kumpul mata dilangkau di afterSalePaid
  if (wholesale && pointsIn) throw new PosSaleError('Loyalty points cannot be redeemed on a wholesale ticket', 400, 'POINTS_WHOLESALE')
  const redeem = await verifyPoints(sb, pointsIn, lines, discount, promo?.discount ?? 0, phoneNorm)

  const hasCash = !pickupIn && payments.some(p => p.method === 'cash')
  const totals = computeTotals(lines, discount, promo?.discount ?? 0, { cashRounding: hasCash }, redeem?.rm ?? 0)
  if (pickupIn) {
    // order pickup: satu placeholder 'pickup' pending bernilai jumlah penuh; dibayar di Sales › Pickups waiting (route /pay)
    payments = [{ method: 'pickup', amount: totals.total, status: 'pending' }]
  } else {
    if (payments.some(p => p.method === 'pickup')) throw new PosSaleError('Use "Pay at pickup" to save an unpaid pickup order')
    if (payments.some(p => p.method === 'credit') && !phoneNorm) throw new PosSaleError('Credit needs a customer with a phone number — add the customer first', 400, 'CUSTOMER_REQUIRED')
  }

  const paidTotal = round2(payments.filter(p => p.status === 'paid').reduce((s, p) => s + p.amount, 0))
  const pendingTotal = round2(payments.filter(p => p.status === 'pending').reduce((s, p) => s + p.amount, 0))
  const covered = round2(paidTotal + pendingTotal)
  if (payments.length === 0) throw new PosSaleError('No payment given')
  if (Math.abs(covered - totals.total) > 0.011) throw new PosSaleError(`Payments total (${covered.toFixed(2)}) does not match sale total (${totals.total.toFixed(2)})`)
  const status: 'pending' | 'paid' = pendingTotal > 0 ? 'pending' : 'paid'
  const changeGiven = round2(payments.reduce((s, p) => s + (p.change_given ?? 0), 0))

  // sold_at: jualan dalam talian = masa server (jam peranti salah / badan dipalsukan tak boleh undurkan jualan ke hari
  // yang dah ditutup); jualan offline (giliran Fasa 2) boleh bawa masa sendiri, dihadkan 7 hari ke belakang / 5 minit ke depan
  let soldAt: string | null = null
  if (b.offline === true && typeof b.sold_at === 'string' && !Number.isNaN(Date.parse(b.sold_at))) {
    const ts = Math.min(Math.max(Date.parse(b.sold_at), Date.now() - 7 * 86_400_000), Date.now() + 5 * 60_000)
    soldAt = new Date(ts).toISOString()
  }
  // customer.id dari tiket yang lama tersimpan mungkin sudah dipadam/digabung di CRM → FK gagal 500. Sahkan dulu;
  // afterSalePaid tetap pautkan pelanggan ikut telefon selepas bayar.
  let customerId = customer ? optUuid(customer.id) : null
  if (customerId) {
    const { data: c } = await sb.from('customers').select('id').eq('id', customerId).maybeSingle()
    if (!c) customerId = null
  }

  const payload = {
    client_txn_id: b.client_txn_id,
    local_ref: typeof b.local_ref === 'string' ? b.local_ref.slice(0, 40) : null,
    register_id: registerId, shift_id: shiftId,
    cashier_id: ctx.cashierId, created_by: ctx.userId,
    customer_id: customerId,
    customer_phone: phoneNorm || null,
    customer_name: customer && typeof customer.name === 'string' ? customer.name.trim().slice(0, 120) || null : null,
    status,
    subtotal: totals.subtotal, discount_total: totals.discountTotal, discount_note: discount?.note ?? null,
    promo_code_id: promo?.id ?? null, promo_code: promo?.code ?? null, promo_discount: totals.promoDiscount,
    rounding_adj: totals.roundingAdj, total: totals.total, paid_total: paidTotal, change_given: changeGiven,
    weight_kg_total: totals.weightKg,
    loyalty_user_id: redeem?.userId ?? null, points_redeemed: redeem?.points ?? 0, points_discount: totals.pointsDiscount,
    sold_at: soldAt, offline: !!b.offline,
    note: typeof b.note === 'string' ? b.note.trim().slice(0, 300) || null : null,
    items: lines.map((l, i) => ({
      sort: i, product_id: l.productId, variant_id: l.variantId, name: l.name, variant_name: l.variantName,
      sku: l.sku, barcode: l.barcode, sell_by_weight: l.unit === 'kg', qty: l.qty, unit: l.unit,
      unit_price: l.unitPrice, catalog_price: l.catalogPrice, line_discount: l.lineDiscount, line_total: lineTotal(l),
    })),
    payments: payments.map(p => ({ method: p.method, amount: p.amount, tendered: p.tendered, change_given: p.change_given, ref: p.ref, status: p.status })),
  }

  const { data, error } = await sb.rpc('pos_create_sale', { p: payload })
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') throw new PosSaleError('Migration 155 (POS) has not been run', 503)
    if (error.code === '23514' && payments.some(p => p.method === 'pickup' || p.method === 'credit')) throw new PosSaleError('Migration 170 (POS pickup/credit) has not been run', 503)
    if (/POINTS_INSUFFICIENT/.test(error.message)) throw new PosSaleError('Not enough points — the balance changed. Re-select the customer and try again', 409, 'POINTS_CHANGED')
    if (/POINTS_NO_MEMBER/.test(error.message)) throw new PosSaleError('Points can only be redeemed by a member', 409, 'POINTS_CHANGED')
    if (redeem && /loyalty_user_id|points_redeemed|points_discount/.test(error.message)) throw new PosSaleError('Migration 169 (POS loyalty) has not been run — remove the points redemption', 503)
    throw new PosSaleError(error.message, 500)
  }
  const r: CreateSaleResult = data as { id: string; receipt_no: string | null; status: 'pending' | 'paid'; duplicate: boolean }
  // Konsainan (migration 158): snapshot pembekal + jumlah perlu dibayar pada baris. Gagal/tiada 158 → jualan tetap sah.
  if (!r.duplicate) await stampSaleConsign(sb, r.id).catch(e => console.error('[pos-sale] cop konsainan gagal', e instanceof Error ? e.message : e))
  if (!r.duplicate && pickupIn) {
    const { error: pe } = await sb.from('pos_sales').update({ is_pickup: true, pickup_date: pickupIn.date, ordered_at: new Date().toISOString() }).eq('id', r.id)
    if (pe) console.error('[pos-sale] tanda pickup gagal', pe.message)
  }
  if (!r.duplicate && wholesale) {
    const { error: we } = await sb.from('pos_sales').update({ channel: 'wholesale', price_list_id: catalog.priceList?.id ?? null }).eq('id', r.id)
    if (we) console.error('[pos-sale] tanda saluran borong gagal (migration 171?)', we.message)
  }
  // 175: "Sold by" + pemilik pelanggan automatik — best-effort, tak halang jualan
  if (!r.duplicate) await stampSoldBy(sb, r.id, { soldByIn, phone: phoneNorm || null, name: payload.customer_name, keyedByCashierId: ctx.cashierId }).catch(e => console.error('[pos-sale] sold_by gagal', e instanceof Error ? e.message : e))
  if (!r.duplicate && r.status === 'paid') r.loyalty = await afterSalePaid(sb, r.id, { phone: phoneNorm || null, name: payload.customer_name, promoId: promo?.id ?? null })
  return r
}

/** Tebusan mata: ahli mesti padan telefon tiket (atau userId sah bila tiada telefon), baki cukup, dalam had tiket. */
async function verifyPoints(sb: SB, pts: PosTicketPoints | null, lines: PosTicketLine[], discount: PosTicketDiscount | null, promoDiscount: number, phone: string) {
  if (!pts) return null
  const { member, available } = await lookupMember(sb, phone || null)
  if (!available) throw new PosSaleError('Migration 169 (POS loyalty) has not been run — remove the points redemption', 503)
  if (!member || member.userId !== pts.userId) throw new PosSaleError('Points can only be redeemed by the member on this ticket — re-select the customer', 409, 'POINTS_CHANGED')
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0))
  const base = Math.max(0, round2(subtotal - cartDiscountAmount(subtotal, discount) - promoDiscount))
  const max = maxRedeemablePoints(member.points, base)
  if (pts.points > max) throw new PosSaleError(`Only ${max.toLocaleString('en-MY')} points can be redeemed on this ticket (balance ${member.points.toLocaleString('en-MY')}, limit 50% of the bill / RM50)`, 409, 'POINTS_CHANGED')
  return { userId: member.userId, points: pts.points, rm: pointsToRm(pts.points) }
}

/** 175: pemilik pelanggan automatik — kasyer sales (dengan akaun team) keyin pelanggan tanpa pemilik → ditetapkan SEKALI. Pulangkan owner_id semasa. */
export async function assignCustomerOwnerIfNone(sb: SB, phone: string | null, name: string | null, cashierId: string | null): Promise<{ customerId: string; ownerId: string | null } | null> {
  if (!phone) return null
  await upsertCustomer({ phone, source: 'pos', name }).catch(() => {})
  const { data: c } = await sb.from('customers').select('id, owner_id').eq('phone_norm', phone).maybeSingle()
  if (!c) return null
  const cust = c as { id: string; owner_id: string | null }
  if (!cust.owner_id && cashierId) {
    const { data: k } = await sb.from('pos_cashiers').select('is_sales, profile_id').eq('id', cashierId).maybeSingle()
    const keyer = k as { is_sales: boolean | null; profile_id: string | null } | null
    if (keyer?.is_sales && keyer.profile_id) {
      const { error } = await sb.from('customers').update({ owner_id: keyer.profile_id, owner_assigned_at: new Date().toISOString() }).eq('id', cust.id).is('owner_id', null)
      if (!error) cust.owner_id = keyer.profile_id
    }
  }
  return { customerId: cust.id, ownerId: cust.owner_id }
}

/** 175: tentukan siapa dikreditkan untuk jualan & tetapkan pemilik pelanggan (sekali) bila kasyer sales keyin pelanggan tanpa pemilik.
 *  Keutamaan sold_by: pilihan kasyer (sah & aktif) → PIN kasyer yang dipautkan ke pemilik pelanggan → kasyer sales yang keyin → null (jualan kaunter). */
async function stampSoldBy(sb: SB, saleId: string, p: { soldByIn: string | null; phone: string | null; name: string | null; keyedByCashierId: string | null }) {
  const { data: cashiers, error: ce } = await sb.from('pos_cashiers').select('id, is_sales, profile_id').eq('is_active', true)
  if (ce) return   // pra-175 (lajur tiada) → langkau
  const rows = (cashiers ?? []) as { id: string; is_sales: boolean | null; profile_id: string | null }[]
  const byId = new Map(rows.map(c => [c.id, c]))
  const keyer = p.keyedByCashierId ? byId.get(p.keyedByCashierId) ?? null : null
  const owned = await assignCustomerOwnerIfNone(sb, p.phone, p.name, p.keyedByCashierId)
  const customer = owned ? { id: owned.customerId, owner_id: owned.ownerId } : null
  let soldBy: string | null = null
  if (p.soldByIn && byId.has(p.soldByIn)) soldBy = p.soldByIn
  else if (customer?.owner_id) soldBy = rows.find(c => c.profile_id === customer!.owner_id)?.id ?? null
  if (!soldBy && keyer?.is_sales) soldBy = keyer.id
  if (soldBy) await sb.from('pos_sales').update({ sold_by_cashier_id: soldBy }).eq('id', saleId)
}

/** Kesan sampingan selepas jualan dibayar penuh — setiap satu idempoten / best-effort. Pulangkan hasil mata loyalty. */
export async function afterSalePaid(sb: SB, saleId: string, ctx: { phone: string | null; name: string | null; promoId: string | null }): Promise<SaleLoyaltyResult | null> {
  await deductPosSaleStock(sb, saleId)
  if (ctx.phone) {
    await upsertCustomer({ phone: ctx.phone, source: 'pos', name: ctx.name, lastOrderAt: new Date().toISOString() })
    const { data: c } = await sb.from('customers').select('id').eq('phone_norm', ctx.phone).maybeSingle()
    if (c?.id) await sb.from('pos_sales').update({ customer_id: c.id }).eq('id', saleId).is('customer_id', null)
  }
  if (ctx.promoId) {
    const { error } = await sb.rpc('increment_promo_uses', { promo_id: ctx.promoId })
    if (error) console.error('[pos-sale] promo uses gagal', error.message)
  }
  // Mata loyalty (169): ahli kumpul / bukan ahli menunggu. Jualan tanpa telefon & tanpa tebusan → tiada apa-apa.
  const { data: s } = await sb.from('pos_sales').select('receipt_no, total, loyalty_user_id, points_redeemed, channel').eq('id', saleId).maybeSingle()
  if (!s || (!ctx.phone && !s.loyalty_user_id)) return null
  if ((s as { channel?: string | null }).channel === 'wholesale') return null   // borong: tiada mata (kumpul / menunggu) — juga pickup borong yang dibayar kemudian
  return awardSaleLoyalty(sb, { id: saleId, receipt_no: s.receipt_no, total: Number(s.total) || 0, phone: ctx.phone, loyaltyUserId: s.loyalty_user_id ?? null, pointsRedeemed: Number(s.points_redeemed) || 0 })
}

/** Void → balikkan mata (diperoleh ditarik, ditebus dipulangkan, menunggu dipadam). Sekali sahaja. */
export async function afterSaleVoid(sb: SB, saleId: string) {
  await reverseSaleLoyalty(sb, saleId).catch(e => console.error('[pos-sale] balik mata gagal', e instanceof Error ? e.message : e))
}

/** Tandakan jualan pending → paid (CHIP / bayar di kaunter semasa pickup / sahkan manual) lalu jalankan kesan sampingan. Sekali sahaja.
 *  Jualan pickup (170): sold_at ditetapkan semula ke masa bayar (jualan direalisasi semasa ambil — laporan hari/shift konsisten)
 *  dan shift_id = shift terbuka kaunter yang menerima bayaran (opts.shiftId). */
export async function markSalePaid(sb: SB, saleId: string, opts: { shiftId?: string | null } = {}): Promise<'paid' | 'already' | 'notfound'> {
  const now = new Date().toISOString()
  const { data: cur } = await sb.from('pos_sales').select('*').eq('id', saleId).maybeSingle()
  const patch: Record<string, unknown> = { status: 'paid', paid_at: now }
  if (cur && (cur as { is_pickup?: boolean }).is_pickup) { patch.sold_at = now; if (opts.shiftId) patch.shift_id = opts.shiftId }
  const { data: rows, error } = await sb
    .from('pos_sales')
    .update(patch)
    .eq('id', saleId)
    .eq('status', 'pending')
    .select('id, customer_phone, customer_name, promo_code_id, paid_total, total')
  if (error) throw new PosSaleError(error.message, 500)
  const s = rows?.[0]
  if (!s) {
    const { data: exists } = await sb.from('pos_sales').select('id').eq('id', saleId).maybeSingle()
    return exists ? 'already' : 'notfound'
  }
  await sb.from('pos_sales').update({ paid_total: s.total }).eq('id', saleId)
  await afterSalePaid(sb, saleId, { phone: s.customer_phone, name: s.customer_name, promoId: s.promo_code_id })
  return 'paid'
}

export async function loadSaleDetail(sb: SB, where: { id?: string; token?: string }): Promise<PosSaleDetail | null> {
  const build = (cols: string) => { let q = sb.from('pos_sales').select(cols); q = where.id ? q.eq('id', where.id) : q.eq('public_token', where.token ?? ''); return q.maybeSingle() }
  // !cashier_id: pos_sales ada beberapa FK ke pos_cashiers (voided_by, sold_by_cashier_id); sold_by (175) dgn fallback pra-migration
  let res = await build('*, pos_cashiers!cashier_id(name), pos_registers(code), sold_by:pos_cashiers!sold_by_cashier_id(name)')
  if (res.error) res = await build('*, pos_cashiers!cashier_id(name), pos_registers(code)')
  if (res.error || !res.data) return null
  const sale = res.data as unknown as Record<string, unknown> & { id: string; pos_cashiers?: { name: string } | null; pos_registers?: { code: string } | null; sold_by?: { name: string } | { name: string }[] | null }
  const [{ data: items }, { data: payments }] = await Promise.all([
    sb.from('pos_sale_items').select('*').eq('sale_id', sale.id).order('sort'),
    sb.from('pos_payments').select('*').eq('sale_id', sale.id).order('created_at'),
  ])
  const { pos_cashiers, pos_registers, sold_by, ...rest } = sale
  const sb1 = Array.isArray(sold_by) ? sold_by[0] : sold_by
  return {
    sale: rest as unknown as PosSaleDetail['sale'],
    items: (items ?? []) as PosSaleDetail['items'],
    payments: (payments ?? []) as PosSaleDetail['payments'],
    cashierName: pos_cashiers?.name ?? null,
    registerCode: pos_registers?.code ?? null,
    soldByName: sb1?.name ?? null,
  }
}
