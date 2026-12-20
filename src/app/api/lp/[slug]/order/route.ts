import { createAdminClient } from '@/lib/supabase/admin'
import { getCodOtpConfig, isCodVerified } from '@/lib/cod-otp'
import { isCodBlocked, COD_BLOCKED_MSG } from '@/lib/cod-block'
import { normalizePhone } from '@/lib/phone'
import { deductLpOrderStock } from '@/lib/stock'
import { createClient } from '@/lib/supabase/server'
import { getAppSettings } from '@/lib/app-settings'
import { sendOrderConfirmationEmail } from '@/lib/zeptomail'
import { upsertCustomer } from '@/lib/customers'
import { rateLimitDb } from '@/lib/rate-limit-db'
import { requiredSlugsFromHtml } from '@/lib/lp-required'
import { safeClientIp, isHoneypotFilled, fakeOrderNumber, checkGuestOrderFlood, FLOOD_ERROR } from '@/lib/order-guard'
import { evaluatePromo } from '@/lib/promo-rules'
import { countGuestPromoUses } from '@/lib/promo-usage'
import { lpPaymentMethods, lpOrderNeedsApproval } from '@/lib/lp-payment'
import { sendCapiPurchase } from '@/lib/meta-capi'
import { flashCookieName, flashDiscountFor, flashRejectMessage, flashWindow, type FlashState } from '@/lib/lp-flash'
import { hasRecentFlashClaim, loadFlashOffer, readCookie, recordFlashClaim, verifyFlashToken } from '@/lib/lp-flash-server'
import { formatPromoNotes, promoDelivery, promoGift, promoPriceFor } from '@/lib/lp-promo-rules'
import { loadPromoRules, quotaRemaining } from '@/lib/lp-promo-rules-server'
import { NextResponse } from 'next/server'
import { stampAffiliateAttributions } from '@/lib/affiliate-stamp'
import { queueOpsAlert, opsCodText } from '@/lib/ops-alerts'
import { reservePoints, claimPromo, releaseOrderHolds } from '@/lib/order-holds'
import { orderLinkToken } from '@/lib/order-link-token'

// Gate murah (bentuk sahaja). Senarai SEBENAR yang dibenarkan datang dari LP —
// disahkan selepas halaman dimuat (lib/lp-payment). Dulu hanya senarai ini yang
// disemak, jadi POST terus boleh pilih COD walaupun ia dimatikan di admin.
const VALID_PAYMENT = ['cod', 'bank_transfer', 'fpx', 'ewallet']
const CHIP_API_URL = 'https://gate.chip-in.asia/api/v1'
// PostgREST bila kolum belum wujud (migration 132 belum dijalankan)
const MISSING_COLUMN = new Set(['42703', 'PGRST204'])

// Tulis bendera tempahan Fasa 2 (migration 194) pada pesanan LP. Gagal (cth. lajur belum wujud 42703/PGRST204) → false;
// pemanggil pulangkan tempahan itu supaya laluan lama (COD di bawah / webhook FPX / kelulusan admin) berjalan seperti dulu.
async function markHold(sb: ReturnType<typeof createAdminClient>, orderId: string, col: 'points_reserved_at' | 'promo_claimed_at'): Promise<boolean> {
  const { error } = await sb.from('lp_guest_orders').update({ [col]: new Date().toISOString() }).eq('id', orderId)
  if (error && !MISSING_COLUMN.has(error.code ?? '')) console.error(`[lp-order] bendera ${col} gagal:`, error.message)
  return !error
}

// SyababFresh tak hantar ke Malaysia Timur: Labuan (87), Sabah (88–91), Sarawak (93–98).
// Disemak SEBELUM cabang free_shipping / had percuma — dulu varian percuma langkau
// semakan zon, jadi poskod Sabah diterima dengan caj RM0.
function isEastMalaysiaPostcode(postcode: string | null | undefined) {
  if (!postcode || !/^\d{5}$/.test(postcode)) return false
  const p = parseInt(postcode.slice(0, 2), 10)
  return p === 87 || (p >= 88 && p <= 91) || (p >= 93 && p <= 98)
}

// Slot & hadiah promo LP direkod di awal nota supaya team packing nampak terus (migration 160).
// Format dikongsi dengan parsePromoNotes (admin & emel pecahkan semula) — jangan ubah di sini sahaja.
function promoNotes(notes: unknown, slot: string | null, gift: string | null): string | null {
  return formatPromoNotes(notes, slot, gift)
}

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
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!slug || !/^[a-z0-9-]+$/.test(slug))
    return NextResponse.json({ error: 'Tidak sah' }, { status: 400 })

  // Anti-bot lapisan 1: burst gate in-memory.
  const ip = safeClientIp(request)
  if (!(await rateLimitDb('lpo:' + (ip ?? 'unknown'), 8, 60_000)))
    return NextResponse.json({ error: FLOOD_ERROR }, { status: 429 })

  // Atribusi Meta (migration 142) — untuk CAPI Purchase COD (ditembak di approval,
  // jadi disimpan di order). Ikut corak orders/[id]/finalize.
  const cookieHeader = request.headers.get('cookie') ?? ''
  const fbc = cookieHeader.match(/(?:^|;\s*)_fbc=([^;]+)/)?.[1] ?? null
  const fbp = cookieHeader.match(/(?:^|;\s*)_fbp=([^;]+)/)?.[1] ?? null
  const userAgent = request.headers.get('user-agent') ?? null

  const body = await request.json().catch(() => ({}))

  // Anti-bot lapisan 3: honeypot — fake-200, tiada row/email/CHIP.
  if (isHoneypotFilled(body)) {
    console.warn(`[order-guard] honeypot hit (lp-order:${slug}) ip=${ip}`)
    return NextResponse.json({ ok: true, order_number: fakeOrderNumber(), total: 0, delivery_fee: 0, payment_method: body?.payment_method ?? 'cod', link_key: orderLinkToken(crypto.randomUUID()) })
  }

  const { name, phone, address, postcode, notes, payment_method = 'cod', source, items, delivery_method, pickup_date, promo_code, use_points, email, delivery_slot } = body

  const isPickup = delivery_method === 'pickup'
  const PICKUP_ADDRESS = 'Ambil Sendiri — SyababFresh, Bangi'
  // Email pilihan — bila sah, hantar email selari WhatsApp
  const customerEmail = (typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
    ? email.trim().toLowerCase() : null

  // Validate required fields
  if (!name || typeof name !== 'string' || name.trim().length < 2)
    return NextResponse.json({ error: 'Nama diperlukan' }, { status: 400 })
  if (!phone || typeof phone !== 'string' || !/^[0-9+\s-]{8,15}$/.test(phone.trim()))
    return NextResponse.json({ error: 'No. telefon tidak sah' }, { status: 400 })
  // Alamat tak wajib untuk pickup (ambil sendiri di kedai)
  if (!isPickup && (!address || typeof address !== 'string' || address.trim().length < 10))
    return NextResponse.json({ error: 'Alamat terlalu pendek' }, { status: 400 })
  // Poskod wajib untuk penghantaran — supaya zon kurier dapat ditentukan (LK/Pos)
  if (!isPickup && !/^\d{5}$/.test(String(postcode ?? '').trim()))
    return NextResponse.json({ error: 'Poskod diperlukan (5 digit)' }, { status: 400 })
  // Email wajib — notifikasi customer (pengesahan/status) kini guna email
  if (!customerEmail)
    return NextResponse.json({ error: 'Email yang sah diperlukan' }, { status: 400 })
  if (!Array.isArray(items) || items.length === 0)
    return NextResponse.json({ error: 'Tiada item dalam pesanan' }, { status: 400 })
  if (items.length > 20)
    return NextResponse.json({ error: 'Terlalu banyak item' }, { status: 400 })
  if (!VALID_PAYMENT.includes(payment_method))
    return NextResponse.json({ error: 'Kaedah bayaran tidak sah' }, { status: 400 })
  // Senarai sekat COD (174): nombor/alamat yang pernah menolak COD → 403 (sebelum OTP)
  if (payment_method === 'cod') {
    const blk = await isCodBlocked(createAdminClient(), { phone: String(phone ?? ''), address: typeof address === 'string' ? address : null, postcode: typeof postcode === 'string' ? postcode : null })
    if (blk.blocked) return NextResponse.json({ error: COD_BLOCKED_MSG, code: 'COD_BLOCKED' }, { status: 403 })
  }

  // OTP COD untuk LP (migration 173, suis cod_otp_lp_enabled): nombor mesti sudah disahkan
  if (payment_method === 'cod') {
    const codAdmin = createAdminClient()
    const codCfg = await getCodOtpConfig(codAdmin)
    if (codCfg.lpEnabled) {
      const codPhone = normalizePhone(String(phone ?? ''))
      if (!codPhone || !(await isCodVerified(codAdmin, codPhone, codCfg)))
        return NextResponse.json({ error: 'Sahkan nombor WhatsApp anda untuk pesanan COD', code: 'COD_OTP_REQUIRED' }, { status: 403 })
    }
  }

  for (const item of items as OrderItem[]) {
    if (!item.product_id || typeof item.product_id !== 'string')
      return NextResponse.json({ error: 'Item tidak sah' }, { status: 400 })
    if (typeof item.quantity !== 'number' || item.quantity < 1 || item.quantity > 99)
      return NextResponse.json({ error: 'Kuantiti tidak sah' }, { status: 400 })
  }

  const supabase = createAdminClient()

  // Anti-bot lapisan 2: had global merentas instance (20/IP, 3/telefon, 3/email sejam).
  const flood = await checkGuestOrderFlood(supabase, ip, phone.trim(), customerEmail)
  if (!flood.ok) return NextResponse.json({ error: flood.error }, { status: 429 })

  // Auth pilihan — pembeli LP yang login boleh tebus mata loyalty (guest kekal dibenarkan)
  const userClient = await createClient()
  const { data: { user: authUser } } = await userClient.auth.getUser()
  const userId = authUser?.id ?? null

  // Get landing page
  const { data: page } = await supabase
    .from('landing_pages')
    .select('id, title, html_content')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()
  if (!page) return NextResponse.json({ error: 'Halaman tidak dijumpai' }, { status: 404 })

  // Promo setempat LP (migration 160): harga khas, kawasan, caj rata, slot, hadiah, kuota. null = tiada.
  const promoRules = await loadPromoRules(supabase, slug)

  // Kaedah bayaran mesti dibenarkan untuk LP INI (senarai khas LP, atau tetapan
  // sejagat bila tiada). Menutup lubang POST terus — borang menyembunyikan pilihan
  // yang dimatikan, tetapi dahulu pelayan tetap menerimanya.
  const allowedMethods = await lpPaymentMethods(supabase, slug)
  if (allowedMethods.length > 0 && !allowedMethods.some(m => m.id === payment_method)) {
    return NextResponse.json({ error: 'Kaedah bayaran tidak tersedia untuk halaman ini' }, { status: 400 })
  }
  // COD dari LP → menunggu kelulusan admin (elak order palsu, migration 132).
  const needsApproval = lpOrderNeedsApproval(payment_method)

  // Validate all products + get server-side prices
  const productIds = [...new Set((items as OrderItem[]).filter(i => !i.variant_id).map(i => i.product_id))]
  const variantIds = [...new Set((items as OrderItem[]).filter(i => i.variant_id).map(i => i.variant_id!))]

  const [productsRes, variantsRes] = await Promise.all([
    productIds.length > 0
      ? supabase.from('products').select('id, name, slug, price, is_active, weight_grams, category_id').in('id', productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length > 0
      ? supabase.from('product_variants').select('id, product_id, name, price, weight_grams, free_shipping, is_active, products(id, name, slug, is_active, category_id)').in('id', variantIds)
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
  const slugById = new Map<string, string>()   // untuk pengecualian max_qty (disimpan ikut slug)

  for (const item of items as OrderItem[]) {
    if (item.variant_id) {
      const variant = variantMap.get(item.variant_id)
      if (!variant || !variant.is_active) return NextResponse.json({ error: `Variant tidak tersedia` }, { status: 400 })
      const prod = (variant.products as any)
      if (!prod || !prod.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = promoPriceFor(promoRules, prod.slug, variant.name) ?? Number(variant.price)
      subtotal += unitPrice * item.quantity
      validatedItems.push({ ...item, product_name: prod.name, variant_name: variant.name, unit_price: unitPrice })
      if (prod.slug) slugById.set(item.product_id, String(prod.slug).toLowerCase())
    } else {
      const product = productMap.get(item.product_id)
      if (!product || !product.is_active) return NextResponse.json({ error: `Produk tidak tersedia` }, { status: 400 })
      const unitPrice = promoPriceFor(promoRules, (product as { slug?: string }).slug) ?? Number(product.price)
      subtotal += unitPrice * item.quantity
      validatedItems.push({ ...item, product_name: product.name, unit_price: unitPrice })
      const sl = (product as { slug?: string }).slug
      if (sl) slugById.set(item.product_id, sl.toLowerCase())
    }
  }

  // ── Had kuantiti per produk (promo LP, cth. 2 pek seorang) ─────────
  if (promoRules?.max_qty != null) {
    const perProduct = new Map<string, { qty: number; name: string }>()
    for (const i of validatedItems) {
      const cur = perProduct.get(i.product_id) ?? { qty: 0, name: i.product_name }
      perProduct.set(i.product_id, { qty: cur.qty + i.quantity, name: cur.name })
    }
    for (const [pid, { qty, name: nm }] of perProduct) {
      if (promoRules.max_qty_exempt.includes(slugById.get(pid) ?? '')) continue   // cth. produk kedai biasa yang ditumpang
      if (qty > promoRules.max_qty)
        return NextResponse.json({ error: `${nm}: maksimum ${promoRules.max_qty} pek seorang untuk promo ini` }, { status: 400 })
    }
  }

  // ── Kuota promo LP ("50 kotak pertama", migration 160) ──────────────
  if (promoRules && Object.keys(promoRules.quotas).length > 0) {
    const remaining = await quotaRemaining(supabase, page.id, promoRules)
    const wanted = new Map<string, number>()
    for (const i of validatedItems) {
      const pid = i.variant_id ? ((variantMap.get(i.variant_id)?.products as unknown as { id?: string } | null)?.id ?? i.product_id) : i.product_id
      wanted.set(pid, (wanted.get(pid) ?? 0) + i.quantity)
    }
    for (const [pid, qty] of wanted) {
      if (!(pid in remaining)) continue
      if (qty > remaining[pid]) {
        const nm = validatedItems.find(i => i.product_id === pid)?.product_name ?? 'Produk'
        return NextResponse.json({ error: remaining[pid] > 0 ? `${nm}: tinggal ${remaining[pid]} unit sahaja untuk promo ini` : `${nm}: kuota promo dah habis` }, { status: 400 })
      }
    }
  }

  // ── Produk wajib untuk LP ini ────────────────────────────────────────
  // LP promosi satu produk menanda produk itu `{{checkout:slug*}}`. Borang
  // mengelabukan add-on sehingga ia dipilih, tetapi POST terus memintas UI
  // sepenuhnya — jadi pintu sebenar ada DI SINI. Corak sama seperti kaedah
  // bayaran per LP (migration 132): apa yang dipapar dan apa yang diterima
  // mesti datang dari sumber yang sama.
  const requiredSlugs = requiredSlugsFromHtml(page.html_content)
  if (requiredSlugs.length > 0) {
    // Kumpul produk dalam pesanan, termasuk produk induk bagi item variant.
    const orderedProductIds = new Set<string>()
    for (const item of items as OrderItem[]) {
      if (item.variant_id) {
        const parent = (variantMap.get(item.variant_id)?.products as any)?.id
        if (parent) orderedProductIds.add(parent)
      } else {
        orderedProductIds.add(item.product_id)
      }
    }

    const { data: reqProducts } = await supabase
      .from('products')
      .select('id, name')
      .in('slug', requiredSlugs)

    // Cukup SALAH SATU produk wajib dalam pesanan (bukan semua) — sama
    // seperti `requiredMet` dalam lp-multi-checkout.tsx.
    const req = reqProducts ?? []
    const hasOne = req.some(rp => orderedProductIds.has(rp.id))
    if (req.length > 0 && !hasOne) {
      const names = req.map(m => m.name)
      return NextResponse.json(
        {
          error: names.length > 1
            ? `Pesanan ini perlu sekurang-kurangnya satu daripada: ${names.join(', ')}`
            : `${names[0]} wajib disertakan dalam pesanan ini`,
        },
        { status: 400 },
      )
    }
  }

  // Delivery fee
  const appSettings = await getAppSettings()
  const FREE_MIN = Number(appSettings.free_delivery_min ?? 80)
  let deliveryFee = Number(appSettings.default_delivery_fee ?? 15)

  const KL_STATES = new Set(['Selangor', 'W.P. Kuala Lumpur', 'W.P. Putrajaya'])

  // Free shipping per-variasi (migration 141): mana-mana baris ada variasi
  // free_shipping → seluruh order percuma (shipping dikira per-order).
  const hasFreeShipVariant = validatedItems.some(i =>
    i.variant_id ? !!(variantMap.get(i.variant_id) as any)?.free_shipping : false)

  if (!isPickup && isEastMalaysiaPostcode(postcode))
    return NextResponse.json({ error: 'Maaf, kami tidak menghantar ke Sabah, Sarawak dan Labuan' }, { status: 400 })

  // Promo setempat: poskod terhad + caj rata + minimum (ambil sendiri: RM0 tanpa minimum)
  const promoQ = promoDelivery(promoRules, { postcode, subtotal, isPickup, defaultFreeMin: FREE_MIN })
  if (promoQ.handled && !promoQ.available)
    return NextResponse.json({ error: promoQ.error }, { status: 400 })
  if (promoQ.handled && promoQ.available && promoQ.belowMin != null)
    return NextResponse.json({ error: `Minimum RM${promoRules!.min_subtotal} untuk penghantaran — tambah RM${promoQ.belowMin.toFixed(2)} lagi atau pilih Ambil Sendiri` }, { status: 400 })
  const slot = typeof delivery_slot === 'string' ? delivery_slot.trim() : ''
  if (!isPickup && promoRules && promoRules.slots.length > 0 && !promoRules.slots.includes(slot))
    return NextResponse.json({ error: 'Sila pilih slot penghantaran' }, { status: 400 })

  if (isPickup) {
    deliveryFee = 0   // ambil sendiri — tiada caj penghantaran
  } else if (hasFreeShipVariant) {
    deliveryFee = 0
  } else if (promoQ.handled && promoQ.available) {
    deliveryFee = promoQ.fee
  } else if (subtotal >= FREE_MIN) {
    deliveryFee = 0
  } else if (postcode && /^\d{5}$/.test(postcode)) {
    const { data: zone } = await supabase.from('delivery_zones').select('delivery_fee, state, is_active').eq('postcode', postcode).maybeSingle()
    if (zone && !zone.is_active)
      return NextResponse.json({ error: 'Penghantaran tidak tersedia ke kawasan ini' }, { status: 400 })
    if (zone) {
      const pc = parseInt(postcode, 10)
      const isKlByPostcode = !isNaN(pc) &&
        ((pc >= 40000 && pc <= 48999) || (pc >= 50000 && pc <= 60000) || (pc >= 62000 && pc <= 64000))
      const isKl = zone.state ? KL_STATES.has(zone.state) : isKlByPostcode
      if (!isKl) {
        // Non-KL: weight-based Ninja Cold pricing
        const totalWeightKg = validatedItems.reduce((sum, i) => {
          const variant = i.variant_id ? variantMap.get(i.variant_id) : null
          const product = !i.variant_id ? productMap.get(i.product_id) : null
          const wg = (variant as any)?.weight_grams ?? (product as any)?.weight_grams ?? 500
          return sum + (wg * i.quantity) / 1000
        }, 0)
        const { data: tier } = await supabase
          .from('shipping_weight_tiers')
          .select('fee')
          .eq('carrier_id', 'ninja_cold')
          .lte('min_kg', totalWeightKg)
          .or(`max_kg.is.null,max_kg.gt.${totalWeightKg}`)
          .order('min_kg', { ascending: false })
          .limit(1)
          .maybeSingle()
        deliveryFee = tier ? Number(tier.fee) : Number(zone.delivery_fee)
      } else {
        deliveryFee = Number(zone.delivery_fee)
      }
    }
  }

  // ── Validate promo code server-side (peraturan dikongsi: lib/promo-rules) ──
  // select('*') sengaja — kolum Sprint 3H mungkin belum wujud (migration 131).
  let promoCodeId: string | null = null
  let discount = 0
  let promoGoodsDiscount = 0   // bahagian diskaun promo pada BARANG sahaja (free_shipping → 0) — asas komisen affiliate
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

    const verdict = evaluatePromo(promo, { subtotal, deliveryFee, items: promoItems, priorUses })
    if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: 400 })

    discount = verdict.discount
    promoGoodsDiscount = verdict.freeShipping ? 0 : verdict.discount
    promoCodeId = promo!.id
  }

  // ── Tawaran masa terhad (flash offer, migration 159) — kuat kuasa PELAYAN ──
  // Mod visitor: masa mula dari cookie HMAC (/api/lp/[slug]/flash) + tiada tuntutan telefon ini dalam
  // cooldown. Mod scheduled: dalam tetingkap starts_at–ends_at. Tak digabung dengan kod promo (kod menang).
  // Klien hantar flash_expected=true bila ia PAPAR diskaun — kalau pelayan tak setuju, tolak dengan
  // sebab yang jujur (409) daripada caj lebih daripada yang pelanggan nampak.
  let flashDiscount = 0
  let flashVisitorMode = false
  if (!promoCodeId) {
    const { offer: flashOffer } = await loadFlashOffer(supabase, slug)
    if (flashOffer?.enabled) {
      const now = Date.now()
      let st: FlashState
      if (flashOffer.mode === 'visitor') {
        flashVisitorMode = true
        const startedAt = verifyFlashToken(readCookie(cookieHeader, flashCookieName(slug)))
        st = flashWindow(flashOffer, { startedAt, now })
        if (st.active && await hasRecentFlashClaim(supabase, page.id, phone, flashOffer.cooldown_hours)) st = { ...st, active: false, reason: 'claimed' }
      } else {
        st = flashWindow(flashOffer, { now })
      }
      if (st.active) flashDiscount = flashDiscountFor(flashOffer, subtotal)
      else if (body.flash_expected === true) {
        return NextResponse.json({ error: flashRejectMessage(st.reason), flash_reason: st.reason }, { status: 409 })
      }
    }
  } else if (body.flash_expected === true) {
    // Klien tak patut jangka kedua-duanya; kod promo menang — beritahu supaya UI betulkan jumlah
    return NextResponse.json({ error: 'Kod promo tidak boleh digabung dengan tawaran masa terhad. Buang kod promo atau teruskan tanpa tawaran.', flash_reason: 'off' }, { status: 409 })
  }
  discount += flashDiscount

  // ── Loyalty redemption (logged-in sahaja; baki mata dibaca server-side) ──
  let pointsUsed = 0
  let pointsDiscount = 0
  if (userId && use_points) {
    const { data: prof } = await supabase.from('profiles').select('total_points').eq('id', userId).single()
    const userPoints = Number(prof?.total_points ?? 0)
    const redeemable = Math.max(0, subtotal + deliveryFee - discount) // jumlah yang mata boleh offset
    pointsUsed = Math.min(userPoints, Math.floor(redeemable * 100)) // 100 mata = RM1
    pointsDiscount = pointsUsed / 100
  }

  const total = Math.max(0, subtotal + deliveryFee - discount - pointsDiscount)

  // Generate order number
  const { data: orderNumber } = await supabase.rpc('generate_lp_order_number')

  // First item for backward compat columns (nullable now)
  const first = validatedItems[0]

  const orderRow: Record<string, unknown> = {
      order_number: orderNumber,
      page_id: page.id,
      client_ip: ip,
      name: name.trim(),
      phone: phone.trim(),
      address: isPickup ? PICKUP_ADDRESS : address.trim(),
      postcode: isPickup ? null : (postcode?.trim() || null),
      notes: promoNotes(notes, !isPickup && slot ? slot : null, promoGift(promoRules, { subtotal, isPickup })),
      delivery_method: isPickup ? 'pickup' : 'delivery',
      pickup_date: isPickup && typeof pickup_date === 'string' && pickup_date ? pickup_date : null,
      promo_code_id: promoCodeId,
      discount,                           // promo + flash (paparan admin sedia ada kekal betul)
      flash_discount: flashDiscount,      // migration 159 — laporan; dibuang bila lajur belum wujud
      user_id: userId,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      email: customerEmail,
      product_id: first.product_id,
      variant_id: first.variant_id || null,
      product_name: first.product_name,
      variant_name: first.variant_name || null,
      quantity: first.quantity,
      unit_price: first.unit_price,
      delivery_fee: deliveryFee,
      total,
      payment_method,
      source: source?.trim().slice(0, 100) || null,
      items: validatedItems,
      // Atribusi Meta (migration 142) — untuk CAPI Purchase COD
      fbc,
      fbp,
      user_agent: userAgent,
      ...(needsApproval ? { needs_approval: true } : {}),
  }

  const insertOrder = () => supabase
    .from('lp_guest_orders')
    .insert(orderRow)
    .select('id, order_number, total, delivery_fee')
    .single()

  let { data: order, error } = await insertOrder()
  // Migration 132 (needs_approval) / 142 (fbc/fbp/user_agent) belum dijalankan →
  // kolum tiada. Buang kolum yang mungkin hilang & ulang (kelakuan lama, tiada
  // pintu kelulusan / tiada atribusi tersimpan).
  let approvalPending = needsApproval
  if (error && MISSING_COLUMN.has(error.code ?? '')) {
    if (needsApproval) { delete orderRow.needs_approval; approvalPending = false }
    delete orderRow.fbc
    delete orderRow.fbp
    delete orderRow.user_agent
    delete orderRow.flash_discount
    ;({ data: order, error } = await insertOrder())
  }

  if (error || !order) return NextResponse.json({ error: error?.message ?? 'Gagal cipta pesanan' }, { status: 500 })

  // ── Tempahan atomik promo & mata (Fasa 2 keselamatan, migration 194 — lib/order-holds) ──
  // Dulu guna promo & mata ditolak lewat (COD/bank di bawah, FPX dalam webhook, COD berkelulusan semasa diluluskan) →
  // kod max_uses=1 boleh dipakai berkali-kali & baki mata sama boleh dibelanja pada beberapa pesanan serentak. Kini
  // dituntut SEKARANG untuk SEMUA kaedah bayaran (promo dulu, kemudian mata); bendera promo_claimed_at /
  // points_reserved_at memberitahu laluan lama supaya tidak tolak dua kali. 'unsupported' (migration 194 belum
  // dijalankan) → kelakuan lama, tiada bendera.
  const orderId: string = order.id
  let promoClaimed = false
  let pointsReserved = false
  if (promoCodeId) {
    const claim = await claimPromo(supabase, promoCodeId)
    if (claim === 'exhausted') {
      await supabase.from('lp_guest_orders').delete().eq('id', orderId)
      return NextResponse.json({ error: 'Kod promo ini sudah habis digunakan.' }, { status: 400 })
    }
    if (claim === 'ok') {
      promoClaimed = await markHold(supabase, orderId, 'promo_claimed_at')
      // Bendera tak tertulis → pulangkan guna itu & ikut aliran lama
      if (!promoClaimed) await supabase.rpc('release_promo_use', { p_promo: promoCodeId })
    }
  }
  if (userId && pointsUsed > 0) {
    const hold = await reservePoints(supabase, userId, pointsUsed)
    if (hold === 'insufficient') {
      await releaseOrderHolds(supabase, 'lp_guest', orderId)   // pulangkan guna promo yang sudah dituntut (idempoten)
      await supabase.from('lp_guest_orders').delete().eq('id', orderId)
      return NextResponse.json({ error: 'Mata tidak mencukupi. Muat semula dan cuba lagi.' }, { status: 400 })
    }
    if (hold === 'ok') {
      // Lejar dalam format yang dicari reverseLpLoyalty ('Redeem % LP <no>%'; order_id null — FK ke public.orders)
      const { data: led, error: ledErr } = await supabase.from('loyalty_transactions').insert({
        user_id: userId, order_id: null, points: -pointsUsed, type: 'redeem',
        description: `Redeem ${pointsUsed} mata untuk LP ${order.order_number}`,
      }).select('id').single()
      pointsReserved = !ledErr && !!led && await markHold(supabase, orderId, 'points_reserved_at')
      if (!pointsReserved) {
        // Lejar / bendera gagal → pulangkan baki & ikut aliran lama (tiada tolak dua kali)
        if (led) await supabase.from('loyalty_transactions').delete().eq('id', led.id)
        await supabase.rpc('increment_points', { uid: userId, pts: pointsUsed })
      }
    }
  }

  // Token pautan page berjaya (?k=) — tanpanya page hanya tunjuk status (lib/order-link-token)
  const linkKey = orderLinkToken(orderId)

  // Cap attribution affiliate (migration 139/165): pautan LP ?aff=KOD → semua baris order ini.
  // Kod + id klik datang di peringkat order (body.aff, dari localStorage skop LP/kedai); pelayan
  // sahkan tetingkap ikut masa klik, kadar ikut produk, asas bersih diskaun (promo/flash/mata).
  // Best-effort — tak patah flow order.
  if (body?.aff && typeof body.aff === 'object' && typeof body.aff.code === 'string') {
    const aff = body.aff as { code: string; at?: unknown; click?: unknown }
    await stampAffiliateAttributions(
      order.id, 'lp_guest',
      validatedItems.map(i => ({
        product_id: i.product_id, subtotal: Number(i.unit_price) * i.quantity,
        aff_code: aff.code, aff_at: typeof aff.at === 'number' ? aff.at : null, aff_click: typeof aff.click === 'string' ? aff.click : null,
      })),
      userId,
      // Asas komisen: diskaun BARANG sahaja (promo hantar-percuma → 0) + flash + mata, dihadkan pada subtotal
      // (mata boleh offset kos penghantaran juga, jadi jumlahnya boleh melebihi nilai barang). Jumlah order tidak berubah.
      { buyerPhone: phone, buyerEmail: customerEmail, promoCodeId, orderNumber: order.order_number ?? null, lpSlug: slug, grossSubtotal: subtotal, discount: Math.min(Number(promoGoodsDiscount || 0) + Number(flashDiscount || 0) + Number(pointsDiscount || 0), subtotal) },
    )
  }

  // Tuntutan flash (mod visitor) direkod SEKARANG — sebelum bayaran/kelulusan — supaya nombor telefon ini
  // tak boleh tuntut semula dalam cooldown walau cookie dipadam. Best-effort, tak block order.
  if (flashDiscount > 0 && flashVisitorMode) {
    recordFlashClaim(supabase, { pageId: page.id, phone: phone.trim(), orderId: order.id, discount: flashDiscount }).catch(() => {})
  }

  // CRM master — daftar/segar kenalan ikut phone (best-effort, tak block order)
  upsertCustomer({
    phone: phone.trim(),
    source: 'lp',
    name: name.trim(),
    email: customerEmail,
    address: isPickup ? null : address.trim(),
    postcode: isPickup ? null : (postcode?.trim() || null),
    userId,
    lastOrderAt: new Date().toISOString(),
  }).catch(() => {})

  // FPX / e-wallet — redirect to Chip payment gateway
  if (payment_method === 'fpx' || payment_method === 'ewallet') {
    if (!process.env.CHIP_SECRET_KEY || !process.env.CHIP_BRAND_ID) {
      await releaseOrderHolds(supabase, 'lp_guest', orderId)   // pesanan tak boleh dibayar → pulangkan promo & mata
      return NextResponse.json({ error: 'Payment gateway tidak dikonfigurasi' }, { status: 503 })
    }
    const appUrl = getAppUrl()
    // Ada diskaun (promo / mata) → hantar satu baris = total supaya Chip caj tepat (elak baris negatif).
    // Tiada diskaun → itemize macam biasa (resit lebih kemas).
    const hasDiscount = discount > 0 || pointsDiscount > 0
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
        client: { email: `lp+${order.order_number}@syababfresh.my`, full_name: name.trim(), phone: phone.trim() },
        purchase: { currency: 'MYR', products, notes: order.order_number },
        brand_id: process.env.CHIP_BRAND_ID,
        reference: order.id,
        success_redirect: `${appUrl}/lp/${slug}/berjaya?pesanan=${order.order_number}&k=${linkKey}`,
        failure_redirect: `${appUrl}/lp/${slug}?bayar=gagal`,
        cancel_redirect: `${appUrl}/lp/${slug}`,
        success_callback: `${appUrl}/api/webhook/chip`,
        send_receipt: false,
      }),
    })
    // Gagal cipta purchase CHIP → pesanan tak boleh dibayar; pulangkan promo & mata supaya pelanggan boleh cuba semula
    if (!chipRes.ok) {
      await releaseOrderHolds(supabase, 'lp_guest', orderId)
      return NextResponse.json({ error: 'Gagal sambung payment gateway' }, { status: 502 })
    }
    const chipData = await chipRes.json()
    if (!chipData.checkout_url) {
      await releaseOrderHolds(supabase, 'lp_guest', orderId)
      return NextResponse.json({ error: 'Tiada checkout URL' }, { status: 502 })
    }

    // Store CHIP purchase id so the success page can verify payment directly (webhook fallback)
    if (chipData.id) {
      await supabase.from('lp_guest_orders').update({ payment_ref: chipData.id }).eq('id', order.id)
    }

    return NextResponse.json({ checkoutUrl: chipData.checkout_url, order_number: order.order_number, link_key: linkKey })
  }

  // Menunggu kelulusan admin (COD dari LP): JANGAN potong stok, jangan naikkan
  // kiraan promo, jangan tebus mata dan jangan hantar e-mel pengesahan. Semuanya
  // dibuat dalam PATCH admin bila order diluluskan. Sama dengan pintu order pertama
  // ahli storefront. Fasa 2 (migration 194): promo & mata kini sudah DITEMPAH di atas
  // (bendera promo_claimed_at / points_reserved_at) — kelulusan langkau tolak semula,
  // penolakan pulangkan melalui releaseOrderHolds. Tanpa migration: kelakuan lama.
  if (approvalPending) {
    // Amaran operasi ke kumpulan staf (lib/ops-alerts) — best-effort, tak patah aliran.
    await queueOpsAlert('cod', opsCodText({
      source: 'lp', title: page.title, orderId: order.id, orderNumber: order.order_number ?? null,
      name, phone, total: Number(order.total), paymentMethod: payment_method,
    }), { orderId: order.id })
    return NextResponse.json({
      ok: true,
      needs_approval: true,
      order_number: order.order_number,
      total: order.total,
      delivery_fee: order.delivery_fee,
      flash_discount: flashDiscount,
      promo_discount: Math.max(0, discount - flashDiscount),
      points_discount: pointsDiscount,
      payment_method,
      link_key: linkKey,
    })
  }

  // COD / bank_transfer — promo uses naik sekarang (FPX dikira dalam webhook selepas bayar).
  // Fasa 2: guna sudah dituntut atomik di atas (promoClaimed) → jangan naik dua kali; blok ini laluan lama sahaja.
  if (promoCodeId && !promoClaimed) {
    await supabase.rpc('increment_promo_uses', { promo_id: promoCodeId })
  }

  // Audit §0.7: COD/bank potong stok masa buat order (FPX/kad: masa bayaran disahkan)
  await deductLpOrderStock(supabase, order.id)

  // COD / bank_transfer — tolak mata ditebus sekarang (FPX ditangguh ke webhook/verify selepas bayar).
  // Fasa 2: mata sudah ditempah atomik di atas untuk SEMUA kaedah (pointsReserved) — blok ini laluan lama sahaja
  // (migration 194 belum dijalankan / lejar tempahan gagal).
  if (!pointsReserved && pointsUsed > 0 && userId) {
    await supabase.from('loyalty_transactions').insert({
      user_id: userId, order_id: null, points: -pointsUsed, type: 'redeem',
      description: `Redeem ${pointsUsed} mata untuk LP ${order.order_number}`,
    })
    await supabase.rpc('increment_points', { uid: userId, pts: -pointsUsed })
  }

  // Meta CAPI Purchase untuk COD (migration 141/142 — LP tanpa pintu kelulusan:
  // order COD confirmed terus di sini). Request masih hidup → guna cookie _fbc/_fbp
  // + user-agent terus. Dedup dgn mana-mana pixel via event_id = purchase_<order_number>.
  // bank_transfer kekal ikut aliran sedia ada (tiada CAPI di sini).
  if (payment_method === 'cod') {
    sendCapiPurchase({
      orderId: order.id,
      orderNumber: order.order_number,
      total: Number(order.total),
      items: validatedItems.map(i => ({ productId: i.product_id ?? '', quantity: i.quantity, price: Number(i.unit_price) })),
      userEmail: customerEmail,
      userPhone: phone.trim(),
      userId,
      customerName: name.trim(),
      clientIp: ip,
      userAgent,
      fbc,
      fbp,
    }).catch(() => {})
  }

  // COD / bank_transfer — hantar WhatsApp terus (FPX handled in webhook after payment)
  // Nota: WhatsApp pengesahan order ke customer DIBUANG — guna email sahaja
  // (kurangkan risiko ban WA tidak rasmi). WA ke customer kini hanya untuk tracking.

  // Email pengesahan order (email kini wajib masa order)
  if (customerEmail) {
    sendOrderConfirmationEmail({
      to: customerEmail,
      customerName: name.trim(),
      orderNumber: order.order_number,
      items: validatedItems.map(i => ({ name: i.product_name, quantity: i.quantity, unit_price: Number(i.unit_price), variant_name: i.variant_name ?? null })),
      total: Number(order.total),
      deliveryAddress: isPickup ? PICKUP_ADDRESS : address.trim(),
      deliverySlot: !isPickup && slot ? slot : null,
      paymentMethod: payment_method,
      notes: notes?.trim() || null,
      // Hadiah promo LP (migration 160) — pelanggan dapat bukti bertulis, sama dengan nota order
      gift: promoGift(promoRules, { subtotal, isPickup }),
    }).catch(() => {})
  }

  return NextResponse.json({
    ok: true,
    order_number: order.order_number,
    total: order.total,
    delivery_fee: order.delivery_fee,
    flash_discount: flashDiscount,
    promo_discount: Math.max(0, discount - flashDiscount),
    points_discount: pointsDiscount,
    payment_method,
    link_key: linkKey,
  })
}

// Delivery fee preview (GET)
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const url = new URL(request.url)
  const postcode = url.searchParams.get('postcode') ?? ''
  const subtotal = parseFloat(url.searchParams.get('subtotal') ?? '0')

  if (isEastMalaysiaPostcode(postcode)) return NextResponse.json({ available: false, fee: null })

  // Promo setempat LP (migration 160) — poskod terhad / caj rata menggantikan zon biasa
  if (slug && /^[a-z0-9-]+$/.test(slug)) {
    const rules = await loadPromoRules(createAdminClient(), slug)
    const freeMinSetting = rules ? Number((await getAppSettings()).free_delivery_min ?? 80) : undefined
    const q = promoDelivery(rules, { postcode, subtotal: Number.isFinite(subtotal) ? subtotal : 0, isPickup: false, defaultFreeMin: freeMinSetting })
    if (q.handled && !q.available) return NextResponse.json({ available: false, fee: null, error: q.error })
    if (q.handled && q.available && /^\d{5}$/.test(postcode)) return NextResponse.json({ available: true, fee: q.fee, below_min: q.belowMin })
  }

  // Free shipping per-variasi (migration 141): kalau troli ada variasi free_shipping
  // → seluruh order percuma, abai poskod & had basket.
  const variantIdsParam = (url.searchParams.get('variant_ids') ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const supabase = createAdminClient()
  let hasFreeShipVariant = false
  if (variantIdsParam.length > 0) {
    const { data: fsRows } = await supabase.from('product_variants').select('id').in('id', variantIdsParam).eq('free_shipping', true).limit(1)
    hasFreeShipVariant = !!(fsRows && fsRows.length > 0)
  }
  if (hasFreeShipVariant) return NextResponse.json({ available: true, fee: 0, free_ship: true })

  if (!/^\d{5}$/.test(postcode)) return NextResponse.json({ available: true, fee: 15 })

  const appSettings = await getAppSettings()
  const FREE_MIN = Number(appSettings.free_delivery_min ?? 80)
  let fee = Number(appSettings.default_delivery_fee ?? 15)

  // Check blacklist — zone exists but is_active = false
  const { data: zone } = await supabase.from('delivery_zones').select('delivery_fee, state, is_active').eq('postcode', postcode).maybeSingle()
  if (zone && !zone.is_active) {
    return NextResponse.json({ available: false, fee: null })
  }

  const KL_STATES_GET = new Set(['Selangor', 'W.P. Kuala Lumpur', 'W.P. Putrajaya'])
  const qty = parseInt(url.searchParams.get('qty') ?? '1', 10)

  if (subtotal >= FREE_MIN) {
    fee = 0
  } else if (zone) {
    const pcn = parseInt(postcode, 10)
    const isKlByPc = !isNaN(pcn) &&
      ((pcn >= 40000 && pcn <= 48999) || (pcn >= 50000 && pcn <= 60000) || (pcn >= 62000 && pcn <= 64000))
    const isKl = zone.state ? KL_STATES_GET.has(zone.state) : isKlByPc
    if (!isKl) {
      const totalWeightKg = Math.max(qty, 1) * 1.0
      const { data: tier } = await supabase
        .from('shipping_weight_tiers')
        .select('fee')
        .eq('carrier_id', 'ninja_cold')
        .lte('min_kg', totalWeightKg)
        .or(`max_kg.is.null,max_kg.gt.${totalWeightKg}`)
        .order('min_kg', { ascending: false })
        .limit(1)
        .maybeSingle()
      fee = tier ? Number(tier.fee) : Number(zone.delivery_fee)
    } else {
      fee = Number(zone.delivery_fee)
    }
  }

  return NextResponse.json({ available: true, fee })
}
