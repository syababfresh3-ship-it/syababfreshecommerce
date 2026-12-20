import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { getAppSettings } from '@/lib/app-settings'
import { upsertCustomer } from '@/lib/customers'
import { rateLimitDb } from '@/lib/rate-limit-db'
import { safeClientIp, checkMemberOrderIpFlood, FLOOD_ERROR } from '@/lib/order-guard'
import { markCheckoutSessionsRecovered } from '@/lib/checkout-session'
import { evaluatePromo } from '@/lib/promo-rules'
import { stampAffiliateAttributions, type AffLine } from '@/lib/affiliate-stamp'
import { queueOpsAlert, opsCodText } from '@/lib/ops-alerts'
import { getCodOtpConfig, isCodVerified } from '@/lib/cod-otp'
import { isCodBlocked, COD_BLOCKED_MSG } from '@/lib/cod-block'
import { normalizePhone } from '@/lib/phone'
import { quoteDelivery } from '@/lib/delivery-quote'
import { isShippingOption, type ShippingOption } from '@/lib/delivery-quote-core'
import { reservePoints, claimPromo, releaseOrderHolds } from '@/lib/order-holds'

// PostgREST bila kolum belum wujud (migration 185 shipping_option belum dijalankan)
const MISSING_COLUMN = new Set(['42703', 'PGRST204'])

// Tulis bendera tempahan Fasa 2 (migration 194) pada pesanan. Gagal (cth. lajur belum wujud 42703/PGRST204) → false;
// pemanggil pulangkan tempahan itu supaya laluan lama (finalize / pengesahan / kelulusan) berjalan seperti dulu.
async function markHold(sb: ReturnType<typeof createAdminClient>, orderId: string, col: 'points_reserved_at' | 'promo_claimed_at'): Promise<boolean> {
  const { error } = await sb.from('orders').update({ [col]: new Date().toISOString() }).eq('id', orderId)
  if (error && !MISSING_COLUMN.has(error.code ?? '')) console.error(`[orders] bendera ${col} gagal:`, error.message)
  return !error
}

interface CartItem {
  product_id: string
  variant_id: string | null
  quantity: number
  aff_code?: string | null   // attribution affiliate (migration 139)
  aff_at?: number | null
  aff_click?: string | null   // id klik pelayan (migration 165)
}

export async function POST(request: Request) {
  // Anti-bot lapisan 1: burst gate in-memory.
  const ip = safeClientIp(request)
  if (!(await rateLimitDb('mo:' + (ip ?? 'unknown'), 8, 60_000)))
    return NextResponse.json({ error: FLOOD_ERROR }, { status: 429 })

  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const {
    items, postcode, payment_method,
    delivery_address, delivery_slot, notes,
    promo_code, use_points,
    delivery_method, pickup_date,
    shipping_option,   // migration 185: 'cold' | 'poslaju' | 'sameday' (barang kering)
  } = body

  const isPickup = delivery_method === 'pickup'

  // Basic guards
  if (!Array.isArray(items) || items.length === 0) return NextResponse.json({ error: 'Tiada item dalam pesanan' }, { status: 400 })
  if (items.length > 50) return NextResponse.json({ error: 'Terlalu banyak item' }, { status: 400 })
  if (!delivery_address || typeof delivery_address !== 'string') return NextResponse.json({ error: 'Alamat diperlukan' }, { status: 400 })
  if (delivery_address.length > 500) return NextResponse.json({ error: 'Alamat terlalu panjang' }, { status: 400 })
  // Poskod 5-digit WAJIB untuk delivery (bukan pickup) — tanpa poskod, courier tak boleh
  // dipilih & order tak boleh dihantar. Guard server (elak bypass client).
  if (!isPickup && (typeof postcode !== 'string' || !/^\d{5}$/.test(postcode))) {
    return NextResponse.json({ error: 'Poskod 5 digit yang sah diperlukan' }, { status: 400 })
  }
  if (notes && (typeof notes !== 'string' || notes.length > 500)) return NextResponse.json({ error: 'Nota terlalu panjang' }, { status: 400 })
  if (!payment_method || typeof payment_method !== 'string') return NextResponse.json({ error: 'Kaedah bayaran diperlukan' }, { status: 400 })
  const VALID_PAYMENT_METHODS = ['fpx', 'fpx_b2b', 'card', 'duitnow', 'shopee_pay', 'ewallet', 'cod', 'bank_transfer']
  if (!VALID_PAYMENT_METHODS.includes(payment_method)) return NextResponse.json({ error: 'Kaedah bayaran tidak sah' }, { status: 400 })
  // Kaedah mesti AKTIF di admin › Payments (payment_methods). Dulu hanya senarai statik di atas disemak → POST terus
  // boleh pilih kaedah yang dimatikan (cth. bank_transfer). Jadual/baris tiada → benarkan (toleran).
  {
    const { data: pm } = await createAdminClient().from('payment_methods').select('is_active').eq('id', payment_method).maybeSingle()
    if (pm && pm.is_active === false) return NextResponse.json({ error: 'Kaedah bayaran ini tidak tersedia.' }, { status: 400 })
  }
  // Senarai sekat COD (174): nombor/alamat yang pernah menolak COD → 403 (sebelum OTP)
  if (payment_method === 'cod') {
    const blk = await isCodBlocked(createAdminClient(), { phone: (() => { const l0 = String(delivery_address).split('\n')[0]; const si = l0.indexOf(' | '); return si > 0 ? l0.substring(si + 3).trim() : '' })(), address: String(delivery_address), postcode: typeof postcode === 'string' ? postcode : null })
    if (blk.blocked) return NextResponse.json({ error: COD_BLOCKED_MSG, code: 'COD_BLOCKED' }, { status: 403 })
  }

  // OTP COD (migration 173): bila ciri hidup, nombor WhatsApp pesanan COD mesti sudah disahkan (cod_verified_phones)
  if (payment_method === 'cod') {
    const codAdmin = createAdminClient()
    const codCfg = await getCodOtpConfig(codAdmin)
    if (codCfg.enabled) {
      const l0 = String(delivery_address).split('\n')[0]; const si = l0.indexOf(' | ')
      const codPhone = normalizePhone(si > 0 ? l0.substring(si + 3).trim() : '')
      if (!codPhone || !(await isCodVerified(codAdmin, codPhone, codCfg))) {
        return NextResponse.json({ error: 'Sahkan nombor WhatsApp anda untuk pesanan COD', code: 'COD_OTP_REQUIRED' }, { status: 403 })
      }
    }
  }

  // Validate item structure
  for (const item of items as CartItem[]) {
    if (!item.product_id || typeof item.product_id !== 'string') return NextResponse.json({ error: 'Item tidak sah' }, { status: 400 })
    if (typeof item.quantity !== 'number' || item.quantity < 1 || item.quantity > 999) return NextResponse.json({ error: 'Kuantiti tidak sah' }, { status: 400 })
  }

  const supabase = createAdminClient()

  // ── Rate limit: max 5 orders per user per 10 min ──────────────────
  const { count: recentCount } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())

  if ((recentCount ?? 0) >= 5) {
    return NextResponse.json({ error: 'Terlalu banyak pesanan dalam masa singkat. Sila cuba lagi sebentar.' }, { status: 429 })
  }

  // Anti-bot lapisan 2: dimensi IP (had per-user di atas boleh dipintas
  // dengan rotate signup — IP tak boleh).
  if (!(await checkMemberOrderIpFlood(supabase, ip))) {
    return NextResponse.json({ error: FLOOD_ERROR }, { status: 429 })
  }

  // ── Recalculate prices from DB — never trust client ───────────────
  const productIds = [...new Set((items as CartItem[]).filter(i => !i.variant_id).map(i => i.product_id))]
  const variantIds = [...new Set((items as CartItem[]).filter(i => i.variant_id).map(i => i.variant_id!))]

  const [productsRes, variantsRes] = await Promise.all([
    productIds.length > 0
      ? supabase.from('products').select('id, name, price, image_url, is_active, weight_grams, category_id').in('id', productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length > 0
      ? supabase.from('product_variants').select('id, product_id, name, price, weight_grams, free_shipping, is_active, products(id, name, image_url, is_active, category_id)').in('id', variantIds)
      : Promise.resolve({ data: [] }),
  ])

  const productMap = new Map((productsRes.data ?? []).map(p => [p.id, p]))
  const variantMap = new Map((variantsRes.data ?? []).map(v => [v.id, v]))

  // Kategori setiap produk (termasuk produk induk bagi variant) — untuk skop
  // promo (Sprint 3H). Tiada kesan pada harga/insert order_items.
  const categoryByProduct = new Map<string, string | null>()
  for (const p of (productsRes.data ?? []) as unknown as Array<{ id: string; category_id?: string | null }>) {
    categoryByProduct.set(p.id, p.category_id ?? null)
  }
  for (const v of (variantsRes.data ?? []) as unknown as Array<{ products?: { id: string; category_id?: string | null } | null }>) {
    if (v.products?.id) categoryByProduct.set(v.products.id, v.products.category_id ?? null)
  }
  const categoryOf = (productId: string) => categoryByProduct.get(productId) ?? null

  // Build order items with server-fetched prices
  const orderItemsPayload: Array<{
    product_id: string; product_name: string; product_image: string | null
    quantity: number; unit_price: number; subtotal: number
    variant_id: string | null; variant_name: string | null; weight_grams: number | null
  }> = []

  let subtotal = 0
  const affLines: AffLine[] = []   // attribution affiliate per baris (migration 139)

  for (const item of items as CartItem[]) {
    if (item.variant_id) {
      const variant = variantMap.get(item.variant_id)
      if (!variant || !variant.is_active) return NextResponse.json({ error: `Variant tidak tersedia` }, { status: 400 })
      const product = (variant.products as any)
      if (!product || !product.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = Number(variant.price)
      const itemSubtotal = unitPrice * item.quantity
      subtotal += itemSubtotal
      orderItemsPayload.push({
        product_id: product.id,
        product_name: product.name,
        product_image: product.image_url ?? null,
        quantity: item.quantity,
        unit_price: unitPrice,
        subtotal: itemSubtotal,
        variant_id: variant.id,
        variant_name: variant.name,
        weight_grams: variant.weight_grams ?? null,
      })
      affLines.push({ product_id: product.id, subtotal: itemSubtotal, aff_code: item.aff_code, aff_at: item.aff_at, aff_click: item.aff_click })
    } else {
      const product = productMap.get(item.product_id)
      if (!product || !product.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = Number(product.price)
      const itemSubtotal = unitPrice * item.quantity
      subtotal += itemSubtotal
      orderItemsPayload.push({
        product_id: product.id,
        product_name: product.name,
        product_image: product.image_url ?? null,
        quantity: item.quantity,
        unit_price: unitPrice,
        subtotal: itemSubtotal,
        variant_id: null,
        variant_name: null,
        weight_grams: (product as any).weight_grams ?? null,
      })
      affLines.push({ product_id: product.id, subtotal: itemSubtotal, aff_code: item.aff_code, aff_at: item.aff_at, aff_click: item.aff_click })
    }
  }

  // ── Kos penghantaran dari DB — helper dikongsi lib/delivery-quote (migration 185) ──
  // Jalur 'cold' = formula LAMA (zon LK / tier Ninja luar LK / lalai) → numerik sama seperti dulu.
  // 'poslaju' / 'sameday' (barang kering) hanya diterima kalau helper kata TERSEDIA untuk
  // troli + poskod ini — klien tak boleh pilih kos lebih murah daripada yang layak.
  const appSettings = await getAppSettings()
  let deliveryFee = Number(appSettings['default_delivery_fee'] ?? 15)

  // Zon inactive = kawasan memang tiada penghantaran → tolak (selaras dgn guest
  // order). Diletak SEBELUM logik fee supaya berlaku walau order layak free
  // delivery. Poskod tiada dalam jadual = tidak dihalang (dianggap boleh hantar).
  if (!isPickup && postcode && /^\d{5}$/.test(postcode)) {
    const { data: z } = await supabase
      .from('delivery_zones')
      .select('is_active')
      .eq('postcode', postcode)
      .maybeSingle()
    if (z && z.is_active === false) {
      return NextResponse.json({ error: 'Penghantaran tidak tersedia ke kawasan ini' }, { status: 400 })
    }
  }

  let shippingOption: ShippingOption | null = null
  if (isPickup) {
    // Ambil sendiri — tiada caj penghantaran, langkau semua logik zon
    deliveryFee = 0
  } else {
    const quote = await quoteDelivery(supabase, {
      items: (items as CartItem[]).map(i => ({ product_id: i.product_id, variant_id: i.variant_id ?? null, quantity: i.quantity })),
      postcode: typeof postcode === 'string' ? postcode : null,
      subtotal,
    })
    // Tiada kurier langsung (cth buah segar ke Sabah/Sarawak/Labuan, zon tak aktif) → tolak walau klien lama tanpa pilihan
    if (quote.blockedReason) return NextResponse.json({ error: quote.blockedReason, code: 'DELIVERY_UNAVAILABLE' }, { status: 400 })
    const requested = isShippingOption(shipping_option) ? shipping_option : null
    if (requested) {
      const opt = quote.options.find(o => o.id === requested)
      if (!opt?.available) {
        return NextResponse.json(
          { error: 'Kaedah penghantaran tidak tersedia untuk pesanan ini. Sila pilih semula.', code: 'SHIPPING_OPTION_UNAVAILABLE' },
          { status: 400 },
        )
      }
      deliveryFee = opt.fee
      shippingOption = requested
    } else {
      // Klien lama / tiada pilihan dihantar → formula lama (pilihan 'cold')
      deliveryFee = quote.options.find(o => o.id === 'cold')?.fee ?? deliveryFee
    }
  }

  // ── Load profile for points ───────────────────────────────────────
  const { data: profile } = await supabase
    .from('profiles')
    .select('total_points, loyalty_tiers(multiplier)')
    .eq('id', user.id)
    .single()

  const userPoints = profile?.total_points ?? 0
  const multiplier = (profile?.loyalty_tiers as any)?.multiplier ?? 1

  // ── Validate promo code server-side ──────────────────────────────
  // Peraturan dikongsi dengan client & route guest — lihat lib/promo-rules.
  // select('*') sengaja: kolum Sprint 3H (starts_at/scope_*/per_user_limit)
  // mungkin belum wujud sebelum migration 131 dijalankan.
  let appliedPromo: { id: string; code: string; type: string; value: number } | null = null
  let promoDiscount = 0
  let promoGoodsDiscount = 0   // bahagian diskaun promo pada BARANG sahaja (free_shipping → 0) — asas komisen affiliate

  if (promo_code && typeof promo_code === 'string') {
    const code = promo_code.trim().toUpperCase()
    const { data: promo } = await supabase
      .from('promo_codes')
      .select('*')
      .eq('code', code)
      .maybeSingle()

    const { count: usedCount } = promo
      ? await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('promo_code_id', promo.id)
          .neq('status', 'cancelled')
      : { count: 0 }

    const promoItems = orderItemsPayload.map(it => ({
      product_id: it.product_id,
      category_id: categoryOf(it.product_id),
      line_total: it.subtotal,
    }))

    const verdict = evaluatePromo(promo, {
      subtotal, deliveryFee, items: promoItems, priorUses: usedCount ?? 0, userId: user.id,
    })
    if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: 400 })

    // Legacy: tanpa per_user_limit, member hanya boleh guna sekali (macam dulu).
    // Disemak selepas peraturan am supaya susunan mesej kekal seperti sebelum ini.
    if (promo!.per_user_limit == null && (usedCount ?? 0) > 0) {
      return NextResponse.json({ error: 'Anda sudah menggunakan kod ini sebelum ini' }, { status: 400 })
    }

    appliedPromo = { id: promo!.id, code: promo!.code, type: promo!.type, value: Number(promo!.value) }
    promoDiscount = verdict.discount
    promoGoodsDiscount = verdict.freeShipping ? 0 : verdict.discount
  }

  // ── Points ────────────────────────────────────────────────────────
  const POINTS_RATE = 100 // 100 mata = RM1 (1% pulangan asas)
  const pointsDiscount = use_points ? Math.min(userPoints / POINTS_RATE, subtotal + deliveryFee) : 0
  const pointsUsed = use_points ? Math.min(userPoints, Math.floor((subtotal + deliveryFee) * POINTS_RATE)) : 0

  const total = Math.max(0, subtotal + deliveryFee - promoDiscount - pointsDiscount)

  // ── First-order check for COD/bank_transfer ───────────────────────
  // New customers placing offline-payment orders need admin approval
  // before inventory is deducted — prevents fake order abuse
  const isCodLike = payment_method === 'cod' || payment_method === 'bank_transfer'
  let needsApproval = false

  if (isCodLike) {
    const { count: prevOrders } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .neq('status', 'cancelled')

    needsApproval = (prevOrders ?? 0) === 0
  }

  // ── Create order ──────────────────────────────────────────────────
  const orderRow: Record<string, unknown> = {
      user_id: user.id,
      order_number: 'TEMP',
      status: 'pending',
      client_ip: ip,
      subtotal,
      delivery_fee: deliveryFee,
      discount: promoDiscount,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      total,
      payment_method,
      payment_status: 'unpaid',
      delivery_address,
      postcode: (typeof postcode === 'string' && postcode.trim()) ? postcode.trim() : null,
      promo_code_id: appliedPromo?.id ?? null,
      delivery_slot: delivery_slot ?? null,
      delivery_method: isPickup ? 'pickup' : 'delivery',
      pickup_date: isPickup && typeof pickup_date === 'string' && pickup_date ? pickup_date : null,
      notes: notes || null,
      needs_approval: needsApproval,
      shipping_option: shippingOption,   // migration 185
  }
  const insertOrder = () => supabase.from('orders').insert(orderRow).select().single()
  let { data: order, error: orderError } = await insertOrder()
  if (orderError && MISSING_COLUMN.has(orderError.code ?? '')) {
    // Migration 185 belum dijalankan → buang lajur & ulang (kos sudah dikira, hanya label pilihan hilang)
    delete orderRow.shipping_option
    ;({ data: order, error: orderError } = await insertOrder())
  }

  if (orderError || !order) return NextResponse.json({ error: 'Gagal buat pesanan' }, { status: 500 })

  // ── Create order items (server-side, using DB prices) ─────────────
  const { error: itemsError } = await supabase
    .from('order_items')
    .insert(orderItemsPayload.map(item => ({ ...item, order_id: order.id })))

  if (itemsError) {
    // Rollback order if items fail
    await supabase.from('orders').delete().eq('id', order.id)
    return NextResponse.json({ error: 'Gagal simpan item pesanan' }, { status: 500 })
  }

  // ── Tempahan atomik promo & mata (Fasa 2 keselamatan, migration 194 — lib/order-holds) ──
  // Dulu guna promo & mata hanya ditolak kemudian (finalize / pengesahan bayaran / kelulusan) → kod max_uses=1 boleh
  // dipakai berkali-kali & baki mata sama boleh dibelanja pada beberapa pesanan serentak. Kini dituntut SEKARANG secara
  // atomik (promo dulu, kemudian mata); bendera promo_claimed_at / points_reserved_at memberitahu laluan lama supaya
  // tidak tolak dua kali. 'unsupported' (migration 194 belum dijalankan) → kelakuan lama, tiada bendera.
  {
    const orderId: string = order.id
    const rollbackOrder = async () => {
      await releaseOrderHolds(supabase, 'order', orderId)   // pulangkan guna promo yang sudah dituntut (idempoten)
      await supabase.from('order_items').delete().eq('order_id', orderId)
      await supabase.from('orders').delete().eq('id', orderId)
    }
    if (appliedPromo) {
      const claim = await claimPromo(supabase, appliedPromo.id)
      if (claim === 'exhausted') {
        await rollbackOrder()
        return NextResponse.json({ error: 'Kod promo ini sudah habis digunakan.' }, { status: 400 })
      }
      // Bendera tak tertulis → pulangkan guna itu; laluan lama naikkan kiraan seperti dulu
      if (claim === 'ok' && !(await markHold(supabase, orderId, 'promo_claimed_at'))) {
        await supabase.rpc('release_promo_use', { p_promo: appliedPromo.id })
      }
    }
    if (pointsUsed > 0) {
      const hold = await reservePoints(supabase, user.id, pointsUsed)
      if (hold === 'insufficient') {
        await rollbackOrder()
        return NextResponse.json({ error: 'Mata tidak mencukupi. Muat semula dan cuba lagi.' }, { status: 400 })
      }
      if (hold === 'ok') {
        // Lejar dalam format yang dikenali reverseOrderLoyalty (order_id = pesanan ini)
        const { data: led, error: ledErr } = await supabase.from('loyalty_transactions').insert({
          user_id: user.id, order_id: orderId, points: -pointsUsed, type: 'redeem',
          description: `Redeem ${pointsUsed} mata untuk ${order.order_number}`,
        }).select('id').single()
        const reserved = !ledErr && !!led && await markHold(supabase, orderId, 'points_reserved_at')
        if (!reserved) {
          // Lejar / bendera gagal → pulangkan baki; laluan lama tolak seperti dulu (tiada tolak dua kali)
          if (led) await supabase.from('loyalty_transactions').delete().eq('id', led.id)
          await supabase.rpc('increment_points', { uid: user.id, pts: pointsUsed })
        }
      }
    }
  }

  // Cap attribution affiliate (migration 139/165) — tak patah flow jika gagal. Telefon penerima (baris
  // pertama alamat "Nama | Telefon") untuk semakan beli-sendiri; asas komisen bersih diskaun promo+mata.
  {
    const firstAddrLine = String(delivery_address).split('\n')[0] ?? ''
    const sepIdx = firstAddrLine.indexOf(' | ')
    await stampAffiliateAttributions(order.id, 'order', affLines, user.id, {
      buyerPhone: sepIdx > 0 ? firstAddrLine.substring(sepIdx + 3).trim() : null,
      buyerEmail: user.email ?? null,
      promoCodeId: appliedPromo?.id ?? null,   // kupon affiliate (migration 192)
      orderNumber: order.order_number ?? null,
      grossSubtotal: subtotal,
      // Diskaun BARANG sahaja: promo hantar-percuma = diskaun kos penghantaran (bukan barang) → 0; + mata,
      // dihadkan pada subtotal (mata boleh offset penghantaran juga). Jumlah order tidak berubah.
      discount: Math.min(Number(promoGoodsDiscount || 0) + Number(pointsDiscount || 0), subtotal),
    })
  }

  // Amaran operasi (lib/ops-alerts): pesanan pertama ahli menunggu kelulusan → kumpulan staf. Best-effort.
  if (needsApproval) {
    const l0 = String(delivery_address).split('\n')[0] ?? ''
    const si = l0.indexOf(' | ')
    await queueOpsAlert('cod', opsCodText({
      source: 'store', orderId: order.id, orderNumber: order.order_number ?? null,
      name: si > 0 ? l0.substring(0, si).trim() : null, phone: si > 0 ? l0.substring(si + 3).trim() : null,
      total: Number(total), paymentMethod: payment_method,
    }), { orderId: order.id })
  }

  // Parse nama & phone dari delivery_address ("Nama | Phone\nAlamat")
  // Update profiles jika field kosong — supaya WhatsApp & notifikasi boleh sampai
  const firstLine = delivery_address.split('\n')[0] ?? ''
  const separatorIdx = firstLine.indexOf(' | ')
  if (separatorIdx > 0) {
    const parsedName  = firstLine.substring(0, separatorIdx).trim()
    const parsedPhone = firstLine.substring(separatorIdx + 3).trim()
    const updates: Record<string, string> = {}
    if (parsedName  && !(profile as any)?.full_name) updates.full_name = parsedName
    if (parsedPhone && !(profile as any)?.phone)     updates.phone     = parsedPhone
    if (Object.keys(updates).length > 0) {
      await supabase.from('profiles').update(updates).eq('id', user.id)
    }
    // CRM master — daftar/segar kenalan storefront (best-effort)
    if (parsedPhone) upsertCustomer({
      phone: parsedPhone, source: 'store', name: parsedName || null,
      email: user.email ?? null, address: delivery_address, userId: user.id,
      lastOrderAt: new Date().toISOString(),
    }).catch(() => {})
  }

  // Sprint 3F: order masuk → tandakan sesi checkout terbengkalai (email akaun ATAU
  // telefon penerima, ≤ 7 hari) sebagai pulih supaya cron peringatan tak hantar.
  // Best-effort (helper tak pernah throw) — tak pernah gagalkan order. Additive.
  await markCheckoutSessionsRecovered(supabase, {
    email: user.email ?? null,
    phone: separatorIdx > 0 ? firstLine.substring(separatorIdx + 3).trim() : null,
    orderRef: order.order_number && order.order_number !== 'TEMP' ? order.order_number : order.id,
  })

  return NextResponse.json({
    orderId: order.id,
    total,
    subtotal,
    deliveryFee,
    shippingOption,
    promoDiscount,
    pointsDiscount,
    pointsUsed,
    multiplier,
    needsApproval,
  })
}
