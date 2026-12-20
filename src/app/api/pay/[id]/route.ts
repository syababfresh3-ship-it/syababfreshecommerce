import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { rateLimitDb, clientIp } from '@/lib/rate-limit-db'
import { confirmLpGuestOrder, confirmStorefrontOrder, chipPaymentMatchesOrder, type ChipPurchaseLike } from '@/lib/order-confirm'
import { orderLinkToken } from '@/lib/order-link-token'

// Resume-payment link untuk order online (FPX/e-wallet) yang belum dibayar.
// Diletak dalam email reminder. orderId (UUID) bertindak sebagai token —
// jana SEMULA checkout Chip setiap kali supaya link tak pernah basi/luput,
// kemudian redirect terus ke gateway. Sah untuk storefront & LP guest order.

const CHIP_API_URL = 'https://gate.chip-in.asia/api/v1'

function getAppUrl() {
  const explicit = process.env.NEXT_PUBLIC_APP_URL
  if (explicit && !explicit.includes('localhost')) return explicit
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return explicit ?? 'http://localhost:3006'
}

type ChipProduct = { name: string; price: number; quantity: number }

// Cipta purchase Chip, simpan payment_ref baharu, pulang checkout_url.
async function createCheckout(opts: {
  client: { email: string; full_name?: string; phone?: string }
  products: ChipProduct[]
  reference: string
  notes: string
  successUrl: string
  failureUrl: string
  cancelUrl: string
  appUrl: string
}): Promise<{ id: string; url: string } | null> {
  const res = await fetch(`${CHIP_API_URL}/purchases/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CHIP_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client: opts.client,
      purchase: { currency: 'MYR', products: opts.products, notes: opts.notes },
      brand_id: process.env.CHIP_BRAND_ID,
      reference: opts.reference,
      success_redirect: opts.successUrl,
      failure_redirect: opts.failureUrl,
      cancel_redirect: opts.cancelUrl,
      success_callback: `${opts.appUrl}/api/webhook/chip`,
      send_receipt: false,
    }),
  })
  if (!res.ok) {
    console.error('[pay] Chip API error', res.status, await res.text().catch(() => ''))
    return null
  }
  const data = await res.json()
  return typeof data?.id === 'string' && typeof data?.checkout_url === 'string'
    ? { id: data.id, url: data.checkout_url }
    : null
}

// Order yang tak sepatutnya boleh dibayar lagi.
const DEAD_STATUS = new Set(['cancelled', 'refunded'])

type PurchaseState =
  | { state: 'paid'; purchase: ChipPurchaseLike }   // CHIP kata dah dibayar — JANGAN cipta yang baru
  | { state: 'reusable'; url: string }   // masih 'created' & belum luput — guna semula
  | { state: 'stale' }                   // luput/batal/ralat — selamat cipta yang baru

// Periksa purchase yang kita dah simpan sebelum mencipta yang baharu.
//
// Dua sebab ini penting:
//  1. Kalau purchase lama sebenarnya SUDAH DIBAYAR (webhook tak sampai), mencipta
//     purchase baharu bermakna pelanggan boleh bayar KALI KEDUA.
//  2. Setiap kali kita cipta purchase baharu, `payment_ref` ditimpa — rujukan
//     lama hilang, jadi verify-payment & reconcile tak dapat lagi menjumpai
//     pembayaran yang sebenarnya berjaya.
async function inspectPurchase(purchaseId: string | null): Promise<PurchaseState> {
  if (!purchaseId) return { state: 'stale' }
  try {
    const res = await fetch(`${CHIP_API_URL}/purchases/${purchaseId}/`, {
      headers: { Authorization: `Bearer ${process.env.CHIP_SECRET_KEY}` },
    })
    if (!res.ok) return { state: 'stale' }
    const p = await res.json()
    if (p?.status === 'paid') return { state: 'paid', purchase: p as ChipPurchaseLike }
    const expired = typeof p?.due === 'number' && p.due * 1000 < Date.now()
    if (p?.status === 'created' && !expired && typeof p?.checkout_url === 'string') {
      return { state: 'reusable', url: p.checkout_url }
    }
    return { state: 'stale' }
  } catch {
    return { state: 'stale' }
  }
}

const tooMany = () =>
  new NextResponse(
    '<meta charset="utf-8"><p style="font:16px system-ui;padding:2rem">Terlalu banyak cubaan. Sila tunggu seminit, kemudian cuba semula.</p>',
    { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const appUrl = getAppUrl()
  const fail = NextResponse.redirect(`${appUrl}/?bayar=ralat`, 302)

  // Tanpa had, sesiapa yang ada satu UUID order boleh mencipta purchase CHIP
  // tanpa henti. Had dua lapis: per-IP dan per-order.
  if (!(await rateLimitDb(`pay:ip:${clientIp(req)}`, 10, 60_000))) return tooMany()
  if (!(await rateLimitDb(`pay:order:${id}`, 5, 60_000))) return tooMany()

  if (!process.env.CHIP_SECRET_KEY || !process.env.CHIP_BRAND_ID) return fail
  const supabase = createAdminClient()

  // ── 1) Storefront order ──────────────────────────────────────────────
  const { data: sf } = await supabase
    .from('orders')
    .select('id, order_number, total, delivery_fee, payment_status, payment_method, status, payment_ref, user_id, order_items(product_name, unit_price, quantity)')
    .eq('id', id)
    .maybeSingle()

  if (sf) {
    if (sf.payment_status === 'paid') return NextResponse.redirect(`${appUrl}/orders/${sf.id}`, 302)
    if (DEAD_STATUS.has(sf.status)) return fail

    const existing = await inspectPurchase(sf.payment_ref)
    // Sudah dibayar di CHIP tetapi DB belum tahu — sahkan, jangan cipta yang baharu.
    // Fasa 2 keselamatan: rujukan/amaun tak sepadan → JANGAN sahkan, dan jangan cipta purchase baharu juga
    // (elak pelanggan bayar dua kali & payment_ref purchase yang dibayar ditimpa) — staf semak (console.error).
    if (existing.state === 'paid') {
      if (!chipPaymentMatchesOrder(existing.purchase, sf, 'pay')) return fail
      await confirmStorefrontOrder(supabase, sf.id)
      return NextResponse.redirect(`${appUrl}/orders/${sf.id}`, 302)
    }
    // Masih sah — hantar ke checkout yang sama, `payment_ref` kekal.
    if (existing.state === 'reusable') return NextResponse.redirect(existing.url, 302)

    const { data: profile } = await supabase.from('profiles').select('full_name, email').eq('id', sf.user_id).single()
    if (!profile?.email) return fail

    // Amaun = orders.total (tolak promo + mata). Dulu dari order_items + penghantaran → terlebih caj (audit 20 Dis 2026).
    const totalCents = Math.round(Number(sf.total) * 100)
    if (!(totalCents > 0)) {
      await confirmStorefrontOrder(supabase, sf.id)
      return NextResponse.redirect(`${appUrl}/orders/${sf.id}`, 302)
    }
    const products: ChipProduct[] = [{ name: `Pesanan ${sf.order_number}`, price: totalCents, quantity: 1 }]

    const out = await createCheckout({
      client: { email: profile.email, ...(profile.full_name ? { full_name: profile.full_name } : {}) },
      products, reference: sf.id, notes: sf.order_number,
      successUrl: `${appUrl}/orders/${sf.id}?new=1`,
      failureUrl: `${appUrl}/orders/${sf.id}?failed=1`,
      cancelUrl: `${appUrl}/orders/${sf.id}`,
      appUrl,
    })
    if (!out) return fail
    await supabase.from('orders').update({ payment_ref: out.id }).eq('id', sf.id)
    return NextResponse.redirect(out.url, 302)
  }

  // ── 2) LP guest order ────────────────────────────────────────────────
  const { data: lp } = await supabase
    .from('lp_guest_orders')
    .select('id, order_number, name, phone, total, delivery_fee, discount, points_discount, payment_status, status, payment_ref, items, product_name, variant_name, quantity, unit_price, landing_pages(slug)')
    .eq('id', id)
    .maybeSingle()

  if (lp) {
    const slug = Array.isArray(lp.landing_pages) ? (lp.landing_pages[0] as any)?.slug : (lp.landing_pages as any)?.slug
    // Pesanan tanpa LP (page_id null: POS Deliver / Quick Order / CRM) → halaman invois awam, bukan /lp/undefined (29 Nov 2026)
    // ?k= token pautan pesanan (lib/order-link-token) — tanpa token sah page berjaya tunjuk status sahaja.
    const berjaya = slug ? `${appUrl}/lp/${slug}/berjaya?pesanan=${lp.order_number}&k=${orderLinkToken(lp.id)}` : ''
    const back = slug
      ? { ok: berjaya, failed: `${appUrl}/lp/${slug}?bayar=gagal`, cancel: `${appUrl}/lp/${slug}`, paid: berjaya }
      : { ok: `${appUrl}/invois/${lp.id}?bayar=berjaya`, failed: `${appUrl}/invois/${lp.id}?bayar=gagal`, cancel: `${appUrl}/invois/${lp.id}`, paid: `${appUrl}/invois/${lp.id}` }
    if (lp.payment_status === 'paid') return NextResponse.redirect(back.paid, 302)
    if (DEAD_STATUS.has(lp.status)) return fail

    const existing = await inspectPurchase(lp.payment_ref)
    if (existing.state === 'paid') {
      if (!chipPaymentMatchesOrder(existing.purchase, lp, 'pay')) return fail   // sama seperti kedai di atas
      await confirmLpGuestOrder(supabase, lp.id)
      return NextResponse.redirect(back.paid, 302)
    }
    if (existing.state === 'reusable') return NextResponse.redirect(existing.url, 302)

    const itemsArr: any[] = Array.isArray(lp.items) && lp.items.length > 0
      ? lp.items
      : [{ product_name: lp.product_name, variant_name: lp.variant_name, quantity: lp.quantity, unit_price: lp.unit_price }]

    // Ada diskaun → satu baris = total (elak baris negatif di Chip). Tiada → itemize.
    const hasDiscount = Number(lp.discount ?? 0) > 0 || Number(lp.points_discount ?? 0) > 0
    const products: ChipProduct[] = hasDiscount
      ? [{ name: `Pesanan ${lp.order_number}`, price: Math.round(Number(lp.total) * 100), quantity: 1 }]
      : itemsArr.map((i) => ({
          name: `${i.product_name}${i.variant_name ? ` (${i.variant_name})` : ''}`,
          price: Math.round(Number(i.unit_price) * 100), quantity: i.quantity,
        }))
    const deliveryFee = Number(lp.delivery_fee ?? 0)
    if (!hasDiscount && deliveryFee > 0) products.push({ name: 'Kos Penghantaran', price: Math.round(deliveryFee * 100), quantity: 1 })

    const out = await createCheckout({
      client: { email: `lp+${lp.order_number}@syababfresh.my`, full_name: lp.name, phone: lp.phone },
      products, reference: lp.id, notes: lp.order_number,
      successUrl: back.ok,
      failureUrl: back.failed,
      cancelUrl: back.cancel,
      appUrl,
    })
    if (!out) return fail
    await supabase.from('lp_guest_orders').update({ payment_ref: out.id }).eq('id', lp.id)
    return NextResponse.redirect(out.url, 302)
  }

  return fail
}
