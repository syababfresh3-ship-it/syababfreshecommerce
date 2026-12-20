import { createAdminClient } from '@/lib/supabase/admin'
import { deductLpOrderStock } from '@/lib/stock'
import { createClient } from '@/lib/supabase/server'
import { getAppSettings } from '@/lib/app-settings'
import { sendOrderConfirmationEmail } from '@/lib/zeptomail'
import { upsertCustomer } from '@/lib/customers'
import { rateLimit } from '@/lib/rate-limit'
import { safeClientIp, isHoneypotFilled, fakeOrderNumber, checkGuestOrderFlood, FLOOD_ERROR } from '@/lib/order-guard'
import { CHIP_WHITELIST, isChipMethod } from '@/lib/chip-methods'
import { markCheckoutSessionsRecovered } from '@/lib/checkout-session'
import { evaluatePromo } from '@/lib/promo-rules'
import { countGuestPromoUses } from '@/lib/promo-usage'
import { stampAffiliateAttributions, type AffLine } from '@/lib/affiliate-stamp'
import { NextResponse } from 'next/server'
import { getCodOtpConfig, isCodVerified } from '@/lib/cod-otp'
import { isCodBlocked, COD_BLOCKED_MSG } from '@/lib/cod-block'
import { normalizePhone } from '@/lib/phone'
import { quoteDelivery } from '@/lib/delivery-quote'
import { isShippingOption, type ShippingOption } from '@/lib/delivery-quote-core'
import { claimPromo, releaseOrderHolds } from '@/lib/order-holds'
import { orderLinkToken } from '@/lib/order-link-token'

// PostgREST bila kolum belum wujud (migration 185 shipping_option belum dijalankan)
const MISSING_COLUMN = new Set(['42703', 'PGRST204'])

// Tulis bendera tempahan Fasa 2 (migration 194) pada pesanan. Gagal (cth. lajur belum wujud 42703/PGRST204) → false;
// pemanggil pulangkan tempahan itu supaya laluan lama (COD di bawah / webhook FPX) berjalan seperti dulu.
async function markHold(sb: ReturnType<typeof createAdminClient>, orderId: string, col: 'promo_claimed_at'): Promise<boolean> {
  const { error } = await sb.from('lp_guest_orders').update({ [col]: new Date().toISOString() }).eq('id', orderId)
  if (error && !MISSING_COLUMN.has(error.code ?? '')) console.error(`[guest-order] bendera ${col} gagal:`, error.message)
  return !error
}

// Guest checkout STOREFRONT — tanpa login. Disimpan dalam lp_guest_orders
// (page_id null, source 'store-guest') supaya guna semula infra guest sedia ada:
// CHIP, verify-payment, loyalty-match ikut telefon/email, refund terperinci, admin.
// Member yang login guna jalur lain (/api/orders) — jalur ini TIDAK menyentuhnya.

const VALID_PAYMENT = ['cod', 'bank_transfer', 'fpx', 'fpx_b2b', 'card', 'duitnow', 'shopee_pay', 'ewallet']
const CHIP_API_URL = 'https://gate.chip-in.asia/api/v1'

function getAppUrl() {
  const explicit = process.env.NEXT_PUBLIC_APP_URL
  if (explicit && !explicit.includes('localhost')) return explicit
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return explicit ?? 'http://localhost:3006'
}

interface OrderItem {
  product_id: string
  variant_id?: string | null
  product_name: string
  variant_name?: string | null
  quantity: number
  unit_price: number
  aff_code?: string | null   // attribution affiliate (migration 139)
  aff_at?: number | null
  aff_click?: string | null   // id klik pelayan (migration 165)
}

export async function POST(request: Request) {
  // Anti-bot lapisan 1: burst gate in-memory (halang script burst murah-murah).
  const ip = safeClientIp(request)
  if (!rateLimit('go:' + (ip ?? 'unknown'), 8, 60_000))
    return NextResponse.json({ error: FLOOD_ERROR }, { status: 429 })

  const body = await request.json().catch(() => ({}))

  // Anti-bot lapisan 3: honeypot — balas fake-200 (bot tak belajar), tiada row/email.
  if (isHoneypotFilled(body)) {
    console.warn(`[order-guard] honeypot hit (guest-order) ip=${ip}`)
    const fakeId = crypto.randomUUID()
    return NextResponse.json({ ok: true, orderId: fakeId, order_number: fakeOrderNumber(), total: 0, delivery_fee: 0, payment_method: body?.payment_method ?? 'cod', link_key: orderLinkToken(fakeId) })
  }

  const { name, phone, address, postcode, notes, payment_method = 'cod', items, delivery_method, pickup_date, promo_code, email, shipping_option } = body

  const isPickup = delivery_method === 'pickup'
  const PICKUP_ADDRESS = 'Ambil Sendiri — SyababFresh, Bangi'
  const customerEmail = (typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
    ? email.trim().toLowerCase() : null

  // ── Validate required fields ──────────────────────────────────────
  if (!name || typeof name !== 'string' || name.trim().length < 2)
    return NextResponse.json({ error: 'Nama diperlukan' }, { status: 400 })
  if (!phone || typeof phone !== 'string' || !/^[0-9+\s-]{8,15}$/.test(phone.trim()))
    return NextResponse.json({ error: 'No. telefon tidak sah' }, { status: 400 })
  if (!isPickup && (!address || typeof address !== 'string' || address.trim().length < 10))
    return NextResponse.json({ error: 'Alamat terlalu pendek' }, { status: 400 })
  if (!isPickup && !/^\d{5}$/.test(String(postcode ?? '').trim()))
    return NextResponse.json({ error: 'Poskod diperlukan (5 digit)' }, { status: 400 })
  // Email wajib — resit + linking akaun bila customer login (Google bagi email, bukan telefon)
  if (!customerEmail)
    return NextResponse.json({ error: 'Email yang sah diperlukan' }, { status: 400 })
  if (!Array.isArray(items) || items.length === 0)
    return NextResponse.json({ error: 'Tiada item dalam pesanan' }, { status: 400 })
  if (items.length > 50)
    return NextResponse.json({ error: 'Terlalu banyak item' }, { status: 400 })
  if (!VALID_PAYMENT.includes(payment_method))
    return NextResponse.json({ error: 'Kaedah bayaran tidak sah' }, { status: 400 })
  // Kaedah mesti AKTIF di admin › Payments (payment_methods). Dulu hanya senarai statik di atas disemak → POST terus
  // boleh pilih kaedah yang dimatikan (cth. bank_transfer). Jadual/baris tiada → benarkan (toleran).
  {
    const { data: pm } = await createAdminClient().from('payment_methods').select('is_active').eq('id', payment_method).maybeSingle()
    if (pm && pm.is_active === false) return NextResponse.json({ error: 'Kaedah bayaran ini tidak tersedia.' }, { status: 400 })
  }
  // Senarai sekat COD (174): nombor/alamat yang pernah menolak COD → 403 (sebelum OTP)
  if (payment_method === 'cod') {
    const blk = await isCodBlocked(createAdminClient(), { phone: String(phone ?? ''), address: typeof address === 'string' ? address : null, postcode: typeof postcode === 'string' ? postcode : null })
    if (blk.blocked) return NextResponse.json({ error: COD_BLOCKED_MSG, code: 'COD_BLOCKED' }, { status: 403 })
  }

  // OTP COD (migration 173): nombor mesti sudah disahkan bila ciri hidup
  if (payment_method === 'cod') {
    const codAdmin = createAdminClient()
    const codCfg = await getCodOtpConfig(codAdmin)
    if (codCfg.enabled) {
      const codPhone = normalizePhone(String(phone ?? ''))
      if (!codPhone || !(await isCodVerified(codAdmin, codPhone, codCfg)))
        return NextResponse.json({ error: 'Sahkan nombor WhatsApp anda untuk pesanan COD', code: 'COD_OTP_REQUIRED' }, { status: 403 })
    }
  }

  for (const item of items as OrderItem[]) {
    if (!item.product_id || typeof item.product_id !== 'string')
      return NextResponse.json({ error: 'Item tidak sah' }, { status: 400 })
    if (typeof item.quantity !== 'number' || item.quantity < 1 || item.quantity > 999)
      return NextResponse.json({ error: 'Kuantiti tidak sah' }, { status: 400 })
  }

  const supabase = createAdminClient()

  // Anti-bot lapisan 2: had global merentas instance (20/IP, 3/telefon, 3/email sejam).
  // Sebelum semua IO produk — cubaan disekat hanya kos satu query.
  const flood = await checkGuestOrderFlood(supabase, ip, phone.trim(), customerEmail)
  if (!flood.ok) return NextResponse.json({ error: flood.error }, { status: 429 })

  // Auth pilihan — kalau ada sesi, link user_id (jarang; member biasa guna /api/orders)
  const userClient = await createClient()
  const { data: { user: authUser } } = await userClient.auth.getUser()
  const userId = authUser?.id ?? null

  // ── Validate products + harga server-side (jangan percaya client) ──
  const productIds = [...new Set((items as OrderItem[]).filter(i => !i.variant_id).map(i => i.product_id))]
  const variantIds = [...new Set((items as OrderItem[]).filter(i => i.variant_id).map(i => i.variant_id!))]

  const [productsRes, variantsRes] = await Promise.all([
    productIds.length > 0
      ? supabase.from('products').select('id, name, price, is_active, weight_grams, category_id').in('id', productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length > 0
      ? supabase.from('product_variants').select('id, product_id, name, price, weight_grams, free_shipping, is_active, products(id, name, is_active, category_id)').in('id', variantIds)
      : Promise.resolve({ data: [] }),
  ])

  const productMap = new Map((productsRes.data ?? []).map(p => [p.id, p]))
  const variantMap = new Map((variantsRes.data ?? []).map(v => [v.id, v]))

  // Kategori produk (termasuk induk variant) — untuk skop promo (Sprint 3H).
  const categoryByProduct = new Map<string, string | null>()
  for (const p of (productsRes.data ?? []) as unknown as Array<{ id: string; category_id?: string | null }>) {
    categoryByProduct.set(p.id, p.category_id ?? null)
  }
  for (const v of (variantsRes.data ?? []) as unknown as Array<{ products?: { id: string; category_id?: string | null } | null }>) {
    if (v.products?.id) categoryByProduct.set(v.products.id, v.products.category_id ?? null)
  }

  let subtotal = 0
  const validatedItems: OrderItem[] = []
  const affLines: AffLine[] = []   // attribution affiliate per baris (migration 139)

  for (const item of items as OrderItem[]) {
    if (item.variant_id) {
      const variant = variantMap.get(item.variant_id)
      if (!variant || !variant.is_active) return NextResponse.json({ error: `Variant tidak tersedia` }, { status: 400 })
      const prod = (variant.products as any)
      if (!prod || !prod.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = Number(variant.price)
      subtotal += unitPrice * item.quantity
      validatedItems.push({ ...item, product_name: prod.name, variant_name: variant.name, unit_price: unitPrice })
      affLines.push({ product_id: prod.id, subtotal: unitPrice * item.quantity, aff_code: item.aff_code, aff_at: item.aff_at, aff_click: item.aff_click })
    } else {
      const product = productMap.get(item.product_id)
      if (!product || !product.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = Number(product.price)
      subtotal += unitPrice * item.quantity
      validatedItems.push({ ...item, product_name: product.name, unit_price: unitPrice })
      affLines.push({ product_id: product.id, subtotal: unitPrice * item.quantity, aff_code: item.aff_code, aff_at: item.aff_at, aff_click: item.aff_click })
    }
  }

  // ── Kos penghantaran dari DB — helper dikongsi lib/delivery-quote (migration 185) ──
  // Jalur 'cold' = formula LAMA (zon LK / tier Ninja luar LK / lalai) → numerik sama seperti dulu.
  // 'poslaju' / 'sameday' (barang kering) hanya diterima kalau helper kata TERSEDIA.
  const appSettings = await getAppSettings()
  let deliveryFee = Number(appSettings.default_delivery_fee ?? 15)

  // Zon inactive = kawasan memang tiada penghantaran → tolak. SEBELUM logik fee
  // supaya berlaku walau order layak free delivery. (Poskod tiada dlm jadual =
  // tidak dihalang.)
  if (!isPickup && postcode && /^\d{5}$/.test(postcode)) {
    const { data: z } = await supabase.from('delivery_zones').select('is_active').eq('postcode', postcode).maybeSingle()
    if (z && z.is_active === false)
      return NextResponse.json({ error: 'Penghantaran tidak tersedia ke kawasan ini' }, { status: 400 })
  }

  let shippingOption: ShippingOption | null = null
  if (isPickup) {
    deliveryFee = 0
  } else {
    const quote = await quoteDelivery(supabase, {
      items: (items as OrderItem[]).map(i => ({ product_id: i.product_id, variant_id: i.variant_id ?? null, quantity: i.quantity })),
      postcode: typeof postcode === 'string' ? postcode : null,
      subtotal,
    })
    // Tiada kurier langsung (cth buah segar ke Sabah/Sarawak/Labuan, zon tak aktif) → tolak walau klien lama tanpa pilihan
    if (quote.blockedReason) return NextResponse.json({ error: quote.blockedReason, code: 'DELIVERY_UNAVAILABLE' }, { status: 400 })
    const requested = isShippingOption(shipping_option) ? shipping_option : null
    if (requested) {
      const opt = quote.options.find(o => o.id === requested)
      if (!opt?.available)
        return NextResponse.json(
          { error: 'Kaedah penghantaran tidak tersedia untuk pesanan ini. Sila pilih semula.', code: 'SHIPPING_OPTION_UNAVAILABLE' },
          { status: 400 },
        )
      deliveryFee = opt.fee
      shippingOption = requested
    } else {
      deliveryFee = quote.options.find(o => o.id === 'cold')?.fee ?? deliveryFee
    }
  }

  // ── Validate promo server-side (peraturan dikongsi: lib/promo-rules) ──
  // select('*') sengaja — kolum Sprint 3H mungkin belum wujud (migration 131).
  let promoCodeId: string | null = null
  let discount = 0
  let affGoodsDiscount = 0   // diskaun BARANG sahaja untuk asas komisen affiliate (free_shipping → 0)
  if (promo_code && typeof promo_code === 'string') {
    const code = promo_code.trim().toUpperCase()
    const { data: promo } = await supabase
      .from('promo_codes')
      .select('*')
      .eq('code', code)
      .maybeSingle()

    // Had per pelanggan hanya dikira bila admin set — jalur lama tiada query tambahan.
    const priorUses = promo && promo.per_user_limit != null
      ? await countGuestPromoUses(supabase, promo.id, phone, userId)
      : 0

    const promoItems = validatedItems.map(i => ({
      product_id: i.product_id,
      category_id: categoryByProduct.get(i.product_id) ?? null,
      line_total: Number(i.unit_price) * i.quantity,
    }))

    const verdict = evaluatePromo(promo, { subtotal, deliveryFee, items: promoItems, priorUses, userId })
    if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: 400 })

    discount = verdict.discount
    affGoodsDiscount = verdict.freeShipping ? 0 : verdict.discount
    promoCodeId = promo!.id
  }

  const total = Math.max(0, subtotal + deliveryFee - discount)

  // Generate order number (LP-YYYYMMDD-XXXX — kongsi penjana guest)
  const { data: orderNumber } = await supabase.rpc('generate_lp_order_number')

  const first = validatedItems[0]

  const orderRow: Record<string, unknown> = {
      order_number: orderNumber,
      page_id: null,                 // bukan dari landing page
      source: 'store-guest',         // guest checkout storefront
      client_ip: ip,
      name: name.trim(),
      phone: phone.trim(),
      email: customerEmail,
      address: isPickup ? PICKUP_ADDRESS : address.trim(),
      postcode: isPickup ? null : (postcode?.trim() || null),
      notes: notes?.trim() || null,
      delivery_method: isPickup ? 'pickup' : 'delivery',
      pickup_date: isPickup && typeof pickup_date === 'string' && pickup_date ? pickup_date : null,
      promo_code_id: promoCodeId,
      discount,
      user_id: userId,
      product_id: first.product_id,
      variant_id: first.variant_id || null,
      product_name: first.product_name,
      variant_name: first.variant_name || null,
      quantity: first.quantity,
      unit_price: first.unit_price,
      delivery_fee: deliveryFee,
      total,
      payment_method,
      items: validatedItems,
      shipping_option: shippingOption,   // migration 185
  }
  const insertOrder = () => supabase.from('lp_guest_orders').insert(orderRow).select('id, order_number, total, delivery_fee').single()
  let { data: order, error } = await insertOrder()
  if (error && MISSING_COLUMN.has(error.code ?? '')) {
    // Migration 185 belum dijalankan → buang lajur & ulang
    delete orderRow.shipping_option
    ;({ data: order, error } = await insertOrder())
  }

  if (error || !order) return NextResponse.json({ error: error?.message ?? 'Gagal buat pesanan' }, { status: 500 })

  // ── Tuntut guna promo secara atomik (Fasa 2 keselamatan, migration 194 — lib/order-holds) ──
  // Dulu kiraan naik hanya selepas COD dibuat / bayaran FPX disahkan → kod max_uses=1 boleh dipakai berkali-kali
  // sebelum mana-mana disahkan. Kini dituntut SEKARANG; promo_claimed_at memberitahu webhook/pengesahan supaya tidak
  // naik dua kali. 'unsupported' (migration 194 belum dijalankan) → kelakuan lama (COD naik di bawah, FPX di webhook).
  let promoClaimed = false
  if (promoCodeId) {
    const claim = await claimPromo(supabase, promoCodeId)
    if (claim === 'exhausted') {
      await supabase.from('lp_guest_orders').delete().eq('id', order.id)
      return NextResponse.json({ error: 'Kod promo ini sudah habis digunakan.' }, { status: 400 })
    }
    if (claim === 'ok') {
      promoClaimed = await markHold(supabase, order.id, 'promo_claimed_at')
      // Bendera tak tertulis → pulangkan guna itu & ikut aliran lama
      if (!promoClaimed) await supabase.rpc('release_promo_use', { p_promo: promoCodeId })
    }
  }

  // Token pautan page berjaya (?k=) — tanpanya page hanya tunjuk status (lib/order-link-token)
  const linkKey = orderLinkToken(order.id)

  // Cap attribution affiliate (migration 139/165) — order guest/store (order_source lp_guest).
  // Telefon pembeli untuk semakan beli-sendiri; asas komisen bersih diskaun BARANG sahaja (promo hantar-percuma
  // = diskaun kos penghantaran → 0), dihadkan pada subtotal. Jumlah order tidak berubah.
  await stampAffiliateAttributions(order.id, 'lp_guest', affLines, userId, {
    buyerPhone: phone, buyerEmail: customerEmail, orderNumber: order.order_number ?? null, grossSubtotal: subtotal, discount: Math.min(affGoodsDiscount, subtotal),
    promoCodeId,   // kupon affiliate (migration 192)
  })

  // Sprint 3F: order masuk → tandakan sesi checkout terbengkalai (email/telefon ini,
  // ≤ 7 hari) sebagai pulih supaya cron peringatan tak hantar. Best-effort (helper
  // tak pernah throw) — tak pernah gagalkan order. Additive.
  await markCheckoutSessionsRecovered(supabase, { email: customerEmail, phone: phone.trim(), orderRef: order.order_number })

  // CRM master — daftar/segar kenalan (best-effort)
  upsertCustomer({
    phone: phone.trim(),
    source: 'store',
    name: name.trim(),
    email: customerEmail,
    address: isPickup ? null : address.trim(),
    postcode: isPickup ? null : (postcode?.trim() || null),
    userId,
    lastOrderAt: new Date().toISOString(),
  }).catch(() => {})

  // ── Online (FPX / kad / DuitNow / e-wallet) → CHIP payment gateway ──
  if (isChipMethod(payment_method)) {
    if (!process.env.CHIP_SECRET_KEY || !process.env.CHIP_BRAND_ID) {
      await releaseOrderHolds(supabase, 'lp_guest', order.id)   // pesanan tak boleh dibayar → pulangkan guna promo
      return NextResponse.json({ error: 'Payment gateway tidak dikonfigurasi' }, { status: 503 })
    }
    const appUrl = getAppUrl()
    const hasDiscount = discount > 0
    const products = hasDiscount
      ? [{ name: `Pesanan ${order.order_number}`, price: Math.round(Number(total) * 100), quantity: 1 }]
      : validatedItems.map(i => ({
          name: `${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''}`,
          price: Math.round(Number(i.unit_price) * 100),
          quantity: i.quantity,
        }))
    if (!hasDiscount && deliveryFee > 0) products.push({ name: 'Kos Penghantaran', price: Math.round(deliveryFee * 100), quantity: 1 })

    const chipRes = await fetch(`${CHIP_API_URL}/purchases/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CHIP_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client: { email: customerEmail, full_name: name.trim(), phone: phone.trim() },
        purchase: { currency: 'MYR', products, notes: order.order_number },
        ...(CHIP_WHITELIST[payment_method] ? { payment_method_whitelist: CHIP_WHITELIST[payment_method] } : {}),
        brand_id: process.env.CHIP_BRAND_ID,
        reference: order.id,
        success_redirect: `${appUrl}/checkout/berjaya?pesanan=${order.order_number}&k=${linkKey}`,
        failure_redirect: `${appUrl}/checkout?bayar=gagal`,
        cancel_redirect: `${appUrl}/checkout`,
        success_callback: `${appUrl}/api/webhook/chip`,
        send_receipt: false,
      }),
    })
    // Gagal cipta purchase CHIP → pesanan tak boleh dibayar; pulangkan guna promo supaya pelanggan boleh cuba semula
    if (!chipRes.ok) {
      await releaseOrderHolds(supabase, 'lp_guest', order.id)
      return NextResponse.json({ error: 'Gagal sambung payment gateway' }, { status: 502 })
    }
    const chipData = await chipRes.json()
    if (!chipData.checkout_url) {
      await releaseOrderHolds(supabase, 'lp_guest', order.id)
      return NextResponse.json({ error: 'Tiada checkout URL' }, { status: 502 })
    }

    if (chipData.id) {
      await supabase.from('lp_guest_orders').update({ payment_ref: chipData.id }).eq('id', order.id)
    }

    return NextResponse.json({ checkoutUrl: chipData.checkout_url, order_number: order.order_number, link_key: linkKey })
  }

  // ── COD / bank_transfer ───────────────────────────────────────────
  // Guna promo sudah dituntut atomik di atas (promoClaimed) → jangan naik dua kali. Laluan lama kekal bila
  // migration 194 belum dijalankan.
  if (promoCodeId && !promoClaimed) {
    await supabase.rpc('increment_promo_uses', { promo_id: promoCodeId })
  }

  // Audit §0.7: potong stok masa buat order (FPX/kad: masa bayaran disahkan)
  await deductLpOrderStock(supabase, order.id)

  // Email pengesahan order (email wajib)
  sendOrderConfirmationEmail({
    to: customerEmail,
    customerName: name.trim(),
    orderNumber: order.order_number,
    items: validatedItems.map(i => ({ name: i.product_name, quantity: i.quantity, unit_price: Number(i.unit_price), variant_name: i.variant_name ?? null })),
    total: Number(order.total),
    deliveryAddress: isPickup ? PICKUP_ADDRESS : address.trim(),
    deliverySlot: shippingOption === 'poslaju' ? 'Pos Laju · 2–5 hari bekerja' : null,
    paymentMethod: payment_method,
    notes: notes?.trim() || null,
  }).catch(() => {})

  return NextResponse.json({
    ok: true,
    orderId: order.id,
    order_number: order.order_number,
    total: order.total,
    delivery_fee: order.delivery_fee,
    payment_method,
    link_key: linkKey,
  })
}
