// ============================================================
// quick-order — enjin pesanan manual (Quick Order admin & mod "Deliver" POS, 29 Nov 2026).
// Logik DIPINDAHKAN seutuhnya dari /api/admin/quick-order (route kini pembalut nipis) supaya POS boleh
// mencipta pesanan penghantaran yang masuk aliran fulfillment/kurier sedia ada (lp_guest_orders).
// Pemanggil bertanggungjawab atas kebenaran (admin / kasyer POS) — harga override dipercayai seperti dulu.
// ============================================================
import type { SupabaseClient } from '@supabase/supabase-js'
import { hasLpStaffColumn } from '@/lib/lp-staff-col'
import { getAppSettings } from '@/lib/app-settings'
import { sendOrderConfirmationEmail } from '@/lib/zeptomail'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = Record<string, any>

export interface QuickOrderResult { ok: true; id: string; order_number: string; total: number; subtotal: number; discount: number; delivery_fee: number; payment_status: 'paid' | 'unpaid' }
export interface QuickOrderFail { ok: false; error: string; status: number }
export interface QuickOrderOpts {
  /** POS: e-mel pilihan (tiada e-mel → tiada e-mel pengesahan) */
  allowNoEmail?: boolean
  /** POS "paid now": tanda payment_status 'paid' walau kaedah bukan fpx/ewallet (tunai/QR/kad di kaunter) */
  paidNow?: boolean
  /** Sebut harga sahaja: sahkan item + kira fee/jumlah, TANPA simpan/e-mel; nama/telefon/alamat tidak diwajibkan */
  dryRun?: boolean
  /** POS tiket Wholesale: simpan source 'reseller' (konvensyen borong sedia ada → lp-loyalty TIADA mata, export/detail kenal borong); nama staf kekal di staff_name */
  wholesale?: boolean
}
const r2 = (n: number) => Math.round(n * 100) / 100

export async function createQuickOrder(supabase: SB, body: AnyRec, opts: QuickOrderOpts = {}): Promise<QuickOrderResult | QuickOrderFail> {
  const fail = (error: string, status = 400): QuickOrderFail => ({ ok: false, error, status })
  const { name, phone, email, address, postcode, notes, payment_method, items, source = 'whatsapp', discount, reseller_id, delivery_fee, delivery_method, pickup_date } = body
  const discountNum = Math.max(0, Number(discount) || 0)
  const isReseller = typeof reseller_id === 'string' && reseller_id.length > 0
  // Nama staf dari Quick Order ('whatsapp-<nama>') disimpan berasingan — order reseller/borong
  // kekal source 'reseller' (dipakai export/loyalty/detail) tapi staf tidak hilang lagi.
  const staffName = typeof source === 'string' && source.startsWith('whatsapp-') ? (source.slice('whatsapp-'.length).trim() || null) : null
  const isPickup = delivery_method === 'pickup' // additive: pickup → alamat/poskod optional, fee 0

  if (!opts.dryRun) {
    if (!name?.trim()) return fail('Name required')
    if (!phone?.trim()) return fail('Phone required')
    if (!isPickup && !address?.trim()) return fail('Address required')
  }
  if (!isPickup && !/^\d{5}$/.test(String(postcode ?? '').trim())) return fail('Poskod diperlukan (5 digit)')
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email ?? '').trim())
  if (!opts.dryRun && !emailOk && !(opts.allowNoEmail && !String(email ?? '').trim())) return fail('Email yang sah diperlukan')
  if (!Array.isArray(items) || items.length === 0) return fail('At least 1 item required')

  // Validate items + get server-side prices
  const variantIds = items.filter((i: AnyRec) => i.variant_id).map((i: AnyRec) => i.variant_id)
  const productIds = items.filter((i: AnyRec) => !i.variant_id && !i.custom).map((i: AnyRec) => i.product_id)

  const [variantsRes, productsRes] = await Promise.all([
    variantIds.length > 0
      ? supabase.from('product_variants').select('id, product_id, name, price, free_shipping, is_active, products(id, name, is_active)').in('id', variantIds)
      : Promise.resolve({ data: [] as AnyRec[] }),
    productIds.length > 0
      ? supabase.from('products').select('id, name, price, is_active').in('id', productIds)
      : Promise.resolve({ data: [] as AnyRec[] }),
  ])

  const variantMap = new Map<string, AnyRec>(((variantsRes.data ?? []) as AnyRec[]).map(v => [v.id, v]))
  const productMap = new Map<string, AnyRec>(((productsRes.data ?? []) as AnyRec[]).map(p => [p.id, p]))

  // Order reseller → guna harga dipersetujui (reseller_prices). Fallback retail kalau belum diset.
  const resellerPrice = new Map<string, number>()
  if (isReseller) {
    const { data: rp } = await supabase.from('reseller_prices').select('product_id, variant_id, price').eq('reseller_id', reseller_id)
    for (const r of (rp ?? []) as AnyRec[]) resellerPrice.set(`${r.product_id}:${r.variant_id ?? ''}`, Number(r.price))
  }
  // Harga borong LALAI semua pelanggan (wholesale_prices, migration 154) — toleran jadual belum ada.
  const wholesalePrice = new Map<string, number>()
  if (isReseller) {
    const { data: wp } = await supabase.from('wholesale_prices').select('product_id, variant_id, price')
    for (const r of (wp ?? []) as AnyRec[]) wholesalePrice.set(`${r.product_id}:${r.variant_id ?? ''}`, Number(r.price))
  }
  const agreedPrice = (pid: string, vid: string | null, retail: number) =>
    isReseller ? (resellerPrice.get(`${pid}:${vid ?? ''}`) ?? wholesalePrice.get(`${pid}:${vid ?? ''}`) ?? retail) : retail

  let subtotal = 0
  const validatedItems: AnyRec[] = []
  const priceOverride = (item: AnyRec): number | null => { const v = Number(item.unit_price); return Number.isFinite(v) && v >= 0 ? v : null }

  for (const item of items as AnyRec[]) {
    const override = priceOverride(item)
    if (item.custom) {
      const nm = String(item.product_name ?? '').trim()
      if (!nm) return fail('Nama item manual diperlukan')
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1))
      const unitPrice = override ?? 0
      subtotal += unitPrice * qty
      validatedItems.push({ product_id: null, variant_id: null, product_name: nm, variant_name: null, quantity: qty, unit_price: unitPrice })
      continue
    }
    if (item.variant_id) {
      const variant = variantMap.get(item.variant_id)
      if (!variant || !variant.is_active) return fail('Variant not available')
      const unitPrice = override ?? agreedPrice(variant.product_id, variant.id, Number(variant.price))
      subtotal += unitPrice * item.quantity
      validatedItems.push({ product_id: variant.product_id, variant_id: variant.id, product_name: (variant.products as AnyRec | null)?.name, variant_name: variant.name, quantity: item.quantity, unit_price: unitPrice })
    } else {
      const product = productMap.get(item.product_id)
      if (!product || !product.is_active) return fail('Product not available')
      const unitPrice = override ?? agreedPrice(product.id, null, Number(product.price))
      subtotal += unitPrice * item.quantity
      validatedItems.push({ product_id: product.id, variant_id: null, product_name: product.name, variant_name: null, quantity: item.quantity, unit_price: unitPrice })
    }
  }

  // Delivery fee: override (pemanggil dipercayai) → percuma (varian free_shipping / ≥ min) → zon poskod → lalai
  const appSettings = await getAppSettings()
  const FREE_MIN = Number(appSettings.free_delivery_min ?? 80)
  let deliveryFee = Number(appSettings.default_delivery_fee ?? 15)
  const hasFreeShipVariant = validatedItems.some(i => i.variant_id ? !!(variantMap.get(i.variant_id))?.free_shipping : false)
  const deliveryOverride = Number(delivery_fee)
  if (isPickup) deliveryFee = 0
  else if (Number.isFinite(deliveryOverride) && deliveryOverride >= 0) deliveryFee = deliveryOverride
  else if (hasFreeShipVariant || subtotal >= FREE_MIN) deliveryFee = 0
  else if (postcode && /^\d{5}$/.test(postcode)) {
    const { data: zone } = await supabase.from('delivery_zones').select('delivery_fee, state, is_active').eq('postcode', postcode).maybeSingle()
    if (zone?.is_active === false) return fail('Delivery not available to this area')
    if (zone) deliveryFee = Number(zone.delivery_fee)
  }

  const appliedDiscount = Math.min(discountNum, subtotal + deliveryFee)
  const total = subtotal + deliveryFee - appliedDiscount

  // "FPX / E-Wallet (already paid)" = staf sahkan duit dah masuk; POS "paid now" (tunai/QR/kad kaunter) juga paid.
  const paidUpfront = payment_method === 'fpx' || payment_method === 'ewallet' || opts.paidNow === true
  if (opts.dryRun) return { ok: true, id: '', order_number: '', total: r2(total), subtotal: r2(subtotal), discount: r2(appliedDiscount), delivery_fee: deliveryFee, payment_status: paidUpfront ? 'paid' : 'unpaid' }

  const { data: orderNumber } = await supabase.rpc('generate_lp_order_number')
  const first = validatedItems[0]

  const { data: order, error } = await supabase.from('lp_guest_orders').insert({
    order_number: orderNumber,
    page_id: null,
    name: name.trim(),
    phone: phone.trim(),
    email: email?.trim() || null,
    address: isPickup ? (address?.trim() || 'Ambil sendiri di kedai (Pickup)') : address.trim(),
    postcode: isPickup ? null : (postcode?.trim() || null),
    delivery_method: isPickup ? 'pickup' : 'delivery',
    pickup_date: isPickup ? (pickup_date || null) : null,
    notes: notes?.trim() || null,
    product_id: first.product_id,
    variant_id: first.variant_id,
    product_name: first.product_name,
    variant_name: first.variant_name,
    quantity: first.quantity,
    unit_price: first.unit_price,
    delivery_fee: deliveryFee,
    discount: appliedDiscount,
    total,
    payment_method: payment_method ?? 'bank_transfer',
    ...(paidUpfront ? { payment_status: 'paid' } : {}),
    source: isReseller || opts.wholesale ? 'reseller' : source,
    reseller_id: isReseller ? reseller_id : null,
    ...(staffName && (await hasLpStaffColumn(supabase)) ? { staff_name: staffName } : {}),
    items: validatedItems,
    status: 'confirmed',
  }).select('id, order_number, total').single()

  if (error) return fail(error.message, 500)

  // E-mel pengesahan (WA ke pelanggan dibuang — dasar ban WA)
  if (email?.trim() && emailOk) {
    sendOrderConfirmationEmail({
      to: email.trim(),
      customerName: name.trim(),
      orderNumber: order.order_number,
      items: validatedItems.map(i => ({ name: i.product_name, quantity: i.quantity, unit_price: Number(i.unit_price), variant_name: i.variant_name ?? null })),
      total: Number(order.total),
      deliveryAddress: isPickup ? 'Ambil sendiri di kedai (Pickup)' : address.trim(),
      deliverySlot: null,
      paymentMethod: payment_method ?? 'bank_transfer',
      notes: notes?.trim() || null,
    }).catch(() => {})
  }

  return { ok: true, id: order.id as string, order_number: order.order_number as string, total: Number(order.total), subtotal: r2(subtotal), discount: r2(appliedDiscount), delivery_fee: deliveryFee, payment_status: paidUpfront ? 'paid' : 'unpaid' }
}
