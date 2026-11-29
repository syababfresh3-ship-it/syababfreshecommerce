import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'
import { buildPosCatalog } from '@/lib/pos/catalog'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'
import { readApproval } from '@/lib/pos/pin'
import { cartDiscountAmount, lineTotal, rm, round2 } from '@/lib/pos/money'
import { loadOpenShift, addCashMovement } from '@/lib/pos/shifts'
import { createQuickOrder } from '@/lib/quick-order'
import { normalizePhone, isValidPhone } from '@/lib/phone'
import { assignCustomerOwnerIfNone, enforceDiscountCaps, PosSaleError } from '@/lib/pos/sale'
import type { PosTicketDiscount, PosTicketLine } from '@/lib/pos/types'

// Mod "Deliver" POS (29 Nov 2026): tiket POS → pesanan PENGHANTARAN melalui enjin Quick Order (lp_guest_orders) supaya
// masuk aliran kurier/fulfillment sedia ada. Harga baris disahkan terhadap katalog POS (senarai borong bila tiket Wholesale)
// seperti createSale — bawah katalog perlu manager/admin/token kelulusan. Bayaran: bank_transfer / cod (belum bayar) atau
// "paid now" (tunai/QR/kad/e-wallet di kaunter) → pesanan paid; tunai direkod sebagai cash-in shift supaya laci sepadan.
// GET: senarai pesanan penghantaran terbuka dari POS (untuk tab Sales → tanda bayar bila slip diterima).
export const dynamic = 'force-dynamic'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAID_NOW = ['cash', 'duitnow_qr', 'card_terminal', 'ewallet_terminal'] as const

export async function POST(request: Request) {
  const auth = await requirePos()
  if (auth.forbidden) return auth.forbidden
  if (!auth.cashier && !auth.isAdmin) return NextResponse.json({ error: 'Cashier PIN required', code: 'PIN_REQUIRED' }, { status: 401 })
  const sb = auth.supabase!
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })

  const quote = b.quote === true   // sebut harga fee/jumlah sahaja (poskod + item) — tiada simpanan
  const customer = (b.customer ?? {}) as { name?: unknown; phone?: unknown; email?: unknown }
  const name = typeof customer.name === 'string' ? customer.name.trim() : ''
  const phoneRaw = typeof customer.phone === 'string' ? customer.phone : ''
  const email = typeof customer.email === 'string' ? customer.email.trim() : ''
  const address = typeof b.address === 'string' ? b.address.trim() : ''
  const postcode = typeof b.postcode === 'string' ? b.postcode.trim() : ''
  const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 500) : ''
  if (!/^\d{5}$/.test(postcode)) return NextResponse.json({ error: 'Postcode (5 digits) required' }, { status: 400 })
  if (!quote) {
    if (!name) return NextResponse.json({ error: 'Recipient name required' }, { status: 400 })
    if (!isValidPhone(phoneRaw)) return NextResponse.json({ error: 'Valid Malaysian phone number required' }, { status: 400 })
    if (address.length < 10) return NextResponse.json({ error: 'Address too short' }, { status: 400 })
  }
  const phone = normalizePhone(phoneRaw)

  const rawLines = Array.isArray(b.lines) ? b.lines as Record<string, unknown>[] : []
  if (rawLines.length === 0) return NextResponse.json({ error: 'No items' }, { status: 400 })
  const lines: PosTicketLine[] = rawLines.map((o, i) => ({
    lineId: String(o.lineId ?? i), productId: UUID_RE.test(String(o.productId ?? '')) ? String(o.productId) : null, variantId: UUID_RE.test(String(o.variantId ?? '')) ? String(o.variantId) : null,
    name: String(o.name ?? '').trim().slice(0, 160), variantName: typeof o.variantName === 'string' ? o.variantName : null,
    unit: o.unit === 'kg' ? 'kg' : 'pcs', qty: Number(o.qty) || 0, unitPrice: round2(Number(o.unitPrice) || 0), catalogPrice: null,
    lineDiscount: round2(Math.max(0, Number(o.lineDiscount) || 0)), sellByWeight: o.unit === 'kg', sku: null, barcode: null,
  }))
  if (lines.some(l => !l.name || l.qty <= 0 || l.unitPrice < 0)) return NextResponse.json({ error: 'Invalid line' }, { status: 400 })
  if (lines.some(l => l.unit === 'kg')) return NextResponse.json({ error: 'Weighed (kg) items cannot be placed as delivery orders — use a packed variant' }, { status: 400 })

  // Harga disahkan terhadap katalog POS (borong bila tiket Wholesale)
  const wholesale = b.wholesale === true
  const registerId = UUID_RE.test(String(b.register_id ?? '')) ? String(b.register_id) : null
  const settingsRes = await sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
  const settings = parsePosSettings(settingsRes.data?.value ?? null)
  if (wholesale && !settings.wholesalePriceListId) return NextResponse.json({ error: 'Wholesale price list is not set in POS Settings' }, { status: 400 })
  const catalog = await buildPosCatalog(sb, { registerId, priceListId: wholesale ? settings.wholesalePriceListId : null }).catch(() => null)
  if (!catalog) return NextResponse.json({ error: 'Could not load the catalog to verify prices — try again' }, { status: 503 })
  const privileged = auth.isAdmin || auth.cashier?.role === 'manager' || !!readApproval(typeof b.approval === 'string' ? b.approval : null)
  const byKey = new Map(catalog.items.map(i => [i.key, i]))
  for (const l of lines) {
    if (!l.productId) continue
    const item = byKey.get(`${l.productId}:${l.variantId ?? ''}`)
    if (!item) { if (privileged) continue; return NextResponse.json({ error: `"${l.name}" is no longer in the catalog — remove it and add it again`, code: 'CATALOG_CHANGED' }, { status: 409 }) }
    l.catalogPrice = item.price
    if (!privileged && l.unitPrice < item.price - 0.005) return NextResponse.json({ error: `"${l.name}" is priced below the catalog price (${rm(item.price)}) — manager PIN required`, code: 'MANAGER_REQUIRED' }, { status: 403 })
  }
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0))
  const discount = b.discount && typeof b.discount === 'object'
    ? { type: (b.discount as { type?: string }).type === 'pct' ? 'pct' as const : 'rm' as const, value: round2(Math.max(0, Number((b.discount as { value?: unknown }).value) || 0)) } as PosTicketDiscount
    : null
  const discountAmt = cartDiscountAmount(subtotal, discount)
  // Had diskaun baris & tiket — peraturan sama dengan jualan kaunter (termasuk RM/unit borong)
  try { enforceDiscountCaps(lines, discount, settings.cashierMaxDiscountPct, privileged, wholesale ? settings.wholesaleMaxLineDiscountRm : 0) }
  catch (e) { if (e instanceof PosSaleError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status }); throw e }

  const items = lines.map(l => l.productId
    ? { product_id: l.productId, variant_id: l.variantId, quantity: l.qty, unit_price: round2(l.unitPrice - (l.lineDiscount > 0 ? l.lineDiscount / l.qty : 0)) }
    : { custom: true, product_name: l.name, quantity: l.qty, unit_price: l.unitPrice })
  if (quote) {
    const q = await createQuickOrder(sb, { name: 'quote', phone: '0', address: '-', postcode, items, discount: discountAmt, delivery_method: 'delivery' }, { dryRun: true })
    if (!q.ok) return NextResponse.json({ error: q.error }, { status: q.status })
    return NextResponse.json({ ok: true, quote: true, subtotal: q.subtotal, discount: q.discount, delivery_fee: q.delivery_fee, total: q.total })
  }

  // Bayaran
  const pay = (b.payment ?? {}) as { kind?: unknown; method?: unknown; ref?: unknown }
  const kind = pay.kind === 'cod' ? 'cod' : pay.kind === 'paid_now' ? 'paid_now' : 'bank_transfer'
  const method = kind === 'paid_now' && (PAID_NOW as readonly string[]).includes(String(pay.method)) ? String(pay.method) as typeof PAID_NOW[number] : null
  if (kind === 'paid_now' && !method) return NextResponse.json({ error: 'Choose how the customer paid' }, { status: 400 })
  const payRef = typeof pay.ref === 'string' ? pay.ref.trim().slice(0, 60) : ''

  // "Sold by" (175): staf jualan yang dikreditkan — pilihan tiket, jika tidak kasyer yang keyin
  const cashierName = auth.cashier?.name ?? 'Admin'
  const soldByIn = UUID_RE.test(String(b.sold_by_cashier_id ?? '')) ? String(b.sold_by_cashier_id) : null
  let staffName = cashierName
  if (soldByIn) { const { data: sc } = await sb.from('pos_cashiers').select('name').eq('id', soldByIn).maybeSingle(); if (sc?.name) staffName = sc.name as string }
  const r = await createQuickOrder(sb, {
    name, phone, email: email || null, address, postcode,
    notes: [notes, wholesale ? 'Wholesale prices (POS)' : '', `POS deliver · ${cashierName}`, payRef ? `payment ref ${payRef}` : ''].filter(Boolean).join(' · '),
    payment_method: kind === 'paid_now' ? method : kind, items, source: `whatsapp-${staffName}`, discount: discountAmt,
    delivery_method: 'delivery',
  }, { allowNoEmail: true, paidNow: kind === 'paid_now', wholesale })   // borong → source 'reseller' = tiada mata loyalty (29 Nov)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })

  // Tunai di kaunter untuk pesanan hantar → cash-in shift register ini (laci sepadan; bukan jualan POS → tiada kiraan dua kali)
  let cashRecorded = false
  if (kind === 'paid_now' && method === 'cash' && registerId) {
    const shift = await loadOpenShift(sb, registerId).catch(() => null)
    if (shift) {
      await addCashMovement(sb, shift.id, { type: 'in', amount: r.total, reason: `Delivery order #${r.order_number} paid at counter (cash)`, cashierId: auth.cashier?.id ?? null }).catch(e => console.error('[pos-deliver] cash-in gagal', e instanceof Error ? e.message : e))
      cashRecorded = true
    }
  }
  // Pemilik pelanggan automatik (175)
  await assignCustomerOwnerIfNone(sb, phone, name, soldByIn ?? auth.cashier?.id ?? null).catch(() => {})

  return NextResponse.json({ ok: true, id: r.id, order_number: r.order_number, total: r.total, delivery_fee: r.delivery_fee, payment_method: kind === 'paid_now' ? method : kind, payment_status: r.payment_status, cash_recorded: cashRecorded, phone }, { status: 201 })
}

/** Pesanan penghantaran terbuka yang dibuat dari POS / Quick Order (30 hari) — tab Sales › Deliveries. */
export async function GET() {
  const auth = await requirePos()
  if (auth.forbidden) return auth.forbidden
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await auth.supabase!.from('lp_guest_orders')
    .select('id, order_number, name, phone, email, total, delivery_fee, discount, payment_method, payment_status, status, source, staff_name, created_at, postcode, address, notes, items, product_name, variant_name, quantity, unit_price')
    .is('page_id', null).eq('delivery_method', 'delivery').in('status', ['pending', 'confirmed']).gte('created_at', since)
    .order('created_at', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ orders: [], error: error.message }, { status: 500 })
  return NextResponse.json({ orders: data ?? [] })
}
