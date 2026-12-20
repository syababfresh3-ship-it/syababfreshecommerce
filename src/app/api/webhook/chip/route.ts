import { NextRequest, NextResponse } from 'next/server'
import { ensureDealForGiftOrderPayment } from '@/lib/gift-deals-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createVerify } from 'crypto'
import {
  confirmLpGuestOrder, confirmStorefrontOrder, normalizeChipPem,
  chipPaidCents, chipPaymentMatchesOrder, loadOrderForChipCheck, type ChipPurchaseLike,
} from '@/lib/order-confirm'
import { queueOpsAlert, opsPaymentText } from '@/lib/ops-alerts'
import { releaseOrderHolds } from '@/lib/order-holds'

export const runtime = 'nodejs'

const CHIP_API_URL = 'https://gate.chip-in.asia/api/v1'

// CHIP signs callbacks with RSA (PKCS#1 v1.5, SHA256, base64) — verified with a
// public key, NOT an HMAC secret. There are two delivery mechanisms, each signed
// with a DIFFERENT key, so we accept the signature if EITHER key verifies:
//   1. per-purchase success_callback  → signed with the ACCOUNT key (GET /public_key/)
//   2. registered dashboard webhook   → signed with that WEBHOOK's own key (CHIP_PUBLIC_KEY)
let cachedAccountKey: string | null = null

async function fetchAccountPublicKey(): Promise<string | null> {
  if (cachedAccountKey) return cachedAccountKey
  const secret = process.env.CHIP_SECRET_KEY
  if (!secret) return null
  try {
    const res = await fetch(`${CHIP_API_URL}/public_key/`, {
      headers: { Authorization: `Bearer ${secret}` },
    })
    if (!res.ok) {
      console.error('[chip-webhook] public_key fetch failed:', res.status)
      return null
    }
    // CHIP returns the PEM either as a bare JSON string or { public_key: "..." }
    const data = await res.json()
    const pem = normalizeChipPem(typeof data === 'string' ? data : data?.public_key ?? '')
    if (pem) cachedAccountKey = pem
    return pem || null
  } catch (err) {
    console.error('[chip-webhook] public_key fetch error:', err)
    return null
  }
}

// All candidate keys to verify an incoming signature against.
async function getChipPublicKeys(): Promise<string[]> {
  const keys: string[] = []
  // Registered-webhook key (set CHIP_PUBLIC_KEY to the key shown when you create
  // the webhook in the CHIP dashboard). normalizeChipPem rebuilds a wrapped PEM
  // even when the env var is stored as a single line without newlines.
  const fromEnv = normalizeChipPem(process.env.CHIP_PUBLIC_KEY)
  if (fromEnv) keys.push(fromEnv)
  // Account key for per-purchase success_callback
  const accountKey = await fetchAccountPublicKey()
  if (accountKey) keys.push(accountKey)
  return keys
}

// Purchase penuh dari CHIP — hanya bila payload webhook tiada amaun (semakan amaun Fasa 2 keselamatan).
async function fetchChipPurchase(purchaseId: string): Promise<ChipPurchaseLike | null> {
  const secret = process.env.CHIP_SECRET_KEY
  if (!secret) return null
  try {
    const res = await fetch(`${CHIP_API_URL}/purchases/${encodeURIComponent(purchaseId)}/`, {
      headers: { Authorization: `Bearer ${secret}` },
    })
    return res.ok ? ((await res.json()) as ChipPurchaseLike) : null
  } catch {
    return null
  }
}

function verifySignature(rawBody: string, signature: string, publicKeyPem: string): boolean {
  try {
    return createVerify('RSA-SHA256').update(rawBody).verify(publicKeyPem, signature, 'base64')
  } catch (err) {
    console.error('[chip-webhook] signature verify error:', err)
    return false
  }
}

export async function POST(req: NextRequest) {
  let rawBody: string
  let body: any
  try {
    rawBody = await req.text()
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  const supabase = createAdminClient()
  const signature = req.headers.get('x-signature')

  // CHIP puts reference/status at the TOP LEVEL for both the registered dashboard
  // webhook (rich payload) and the per-purchase success_callback (bare Purchase).
  // The nested `purchase` sub-object is configuration only — it has no reference/status.
  const eventType: string | null = body.event_type ?? null
  const purchaseStatus: string | null = body.status ?? body.purchase?.status ?? null
  const orderId: string | null = body.reference ?? body.purchase?.reference ?? null

  // Verify CHIP signature (RSA public-key — mandatory). Accept if any candidate key verifies.
  const publicKeys = await getChipPublicKeys()
  const verified = !!(signature && publicKeys.some(k => verifySignature(rawBody, signature, k)))

  if (publicKeys.length === 0) {
    console.error('[chip-webhook] No CHIP public key available (set CHIP_PUBLIC_KEY or CHIP_SECRET_KEY)')
    return NextResponse.json({ error: 'Payment gateway misconfigured' }, { status: 503 })
  }
  // Audit §0.10: dulu setiap POST (termasuk tanpa tandatangan) ditulis penuh ke webhook_logs —
  // sesiapa boleh isi jadual tanpa had. Kini: tolak dulu, log ke konsol sahaja.
  if (!signature) {
    console.warn('[chip-webhook] ditolak: tiada tandatangan', { eventType, orderId })
    return NextResponse.json({ error: 'Missing signature' }, { status: 401 })
  }
  if (!verified) {
    console.warn('[chip-webhook] ditolak: tandatangan tidak sah', { eventType, orderId })
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  // Audit log callback yang SAH sahaja (untuk debug / replay oleh cron reconcile Pass 2)
  await supabase.from('webhook_logs').insert({
    source: 'chip',
    event_type: eventType,
    reference: orderId,
    status: purchaseStatus,
    verified,
    raw: body,
  }).then(({ error }) => { if (error) console.error('[chip-webhook] log insert error:', error.message) })

  console.log('[chip-webhook] event:', eventType, 'reference:', orderId, 'status:', purchaseStatus)

  if (!orderId) return NextResponse.json({ ok: true })

  // ── Tempahan Gift Studio: reference = `gift:<id>:<kind>` (migration 137) ────────
  // Cawangan terasing dari order kedai/LP. Deposit lunas → deposit_paid + confirmed;
  // baki lunas → paid. Idempotent. Kegagalan bayar TIDAK batal (customer boleh cuba lagi).
  // Bayaran gift ialah separa (deposit/baki) — semakan amaun vs total pesanan TIDAK digunakan di sini.
  if (orderId.startsWith('gift:')) {
    const [, giftId, kind] = orderId.split(':')
    const paidNow = eventType ? eventType === 'purchase.paid' : purchaseStatus === 'paid'
    if (paidNow && giftId) {
      const now = new Date().toISOString()
      if (kind === 'balance') {
        // Fasa 2 keselamatan: baki hanya melunaskan tempahan yang deposit SUDAH dibayar. Dulu pay-link ?kind=balance
        // boleh dijana tanpa deposit, dan bayaran baki sahaja terus menanda tempahan 'paid' (lunas penuh).
        const { data: done } = await supabase.from('gift_orders')
          .update({ payment_status: 'paid', updated_at: now })
          .eq('id', giftId).eq('payment_status', 'deposit_paid')
          .select('id')
        if (!done?.length) {
          const { data: cur } = await supabase.from('gift_orders').select('order_number, payment_status').eq('id', giftId).maybeSingle()
          if (cur?.payment_status !== 'paid') {
            console.error('[chip-webhook] bayaran BAKI gift tanpa deposit dibayar — status tidak diubah, semak manual', {
              giftId, order: cur?.order_number ?? null, payment_status: cur?.payment_status ?? null, purchase: body.id ?? null,
            })
            return NextResponse.json({ ok: true })
          }
        }
      } else {
        await supabase.from('gift_orders').update({ payment_status: 'deposit_paid', updated_at: now }).eq('id', giftId).neq('payment_status', 'paid')
        await supabase.from('gift_orders').update({ status: 'confirmed' }).eq('id', giftId).in('status', ['enquiry', 'quoted'])
      }
      // Pipeline Gift (migration 147/148): deal lahir/dikemas kini automatik — best-effort, tak jejas webhook.
      await ensureDealForGiftOrderPayment(supabase, giftId, kind === 'balance' ? 'balance' : 'deposit')
    }
    return NextResponse.json({ ok: true })
  }

  // Resolve outcome — prefer event_type when present, else fall back to purchase status.
  // NOTA: 'payment_failure' & 'error' adalah per-CUBAAN bayar (customer boleh cuba
  // lagi pada link sama). JANGAN cancel order atasnya — jika tidak, customer yang
  // berjaya pada cubaan kedua akan tersangkut "cancelled". Cancel HANYA bila
  // purchase betul-betul mati (cancelled/expired). Pass 1c cron jadi jaring jika terlepas.
  const FAILURE_EVENTS = ['purchase.cancelled', 'purchase.expired']
  const FAILURE_STATUSES = ['cancelled', 'expired']
  const outcome = eventType
    ? (eventType === 'purchase.paid' ? 'paid' : FAILURE_EVENTS.includes(eventType) ? 'failed' : 'other')
    : (purchaseStatus === 'paid' ? 'paid' : FAILURE_STATUSES.includes(purchaseStatus ?? '') ? 'failed' : 'other')

  // Auto-cancel order if payment failed, cancelled, or expired
  if (outcome === 'failed') {
    const [sf, lp] = await Promise.all([
      supabase.from('orders').update({ status: 'cancelled', payment_status: 'failed' }).eq('id', orderId).eq('payment_status', 'unpaid')
        .select('id, order_number, total, payment_method'),
      supabase.from('lp_guest_orders').update({ status: 'cancelled' }).eq('id', orderId).eq('status', 'pending')
        .select('id, order_number, total, payment_method, name, phone'),
    ])
    // Amaran operasi (lib/ops-alerts) — hanya bila order memang baru dibatalkan di sini; best-effort.
    const sfRow = sf.data?.[0] as { id: string; order_number: string | null; total: number; payment_method: string | null } | undefined
    const lpRow = lp.data?.[0] as { id: string; order_number: string | null; total: number; payment_method: string | null; name: string | null; phone: string | null } | undefined
    const hit = sfRow ? { source: 'store' as const, ...sfRow } : lpRow ? { source: 'lp' as const, ...lpRow } : null
    if (hit) {
      await queueOpsAlert('payment', opsPaymentText({
        source: hit.source, orderId: hit.id, orderNumber: hit.order_number, total: Number(hit.total), paymentMethod: hit.payment_method,
        name: 'name' in hit ? hit.name : null, phone: 'phone' in hit ? hit.phone : null,
        reason: eventType ?? purchaseStatus ?? null,
      }), { orderId: hit.id })
    }
    // Fasa 2 (migration 194): pulangkan mata ditempah & guna promo dituntut masa order dibuat. Idempoten.
    if (sfRow) await releaseOrderHolds(supabase, 'order', sfRow.id)
    if (lpRow) await releaseOrderHolds(supabase, 'lp_guest', lpRow.id)
    return NextResponse.json({ ok: true })
  }

  if (outcome !== 'paid') {
    return NextResponse.json({ ok: true })
  }

  // Fasa 2 keselamatan: purchase mesti untuk pesanan ini & amaun cukup (≥ total − 1 sen) sebelum disahkan.
  // Payload sudah disahkan tandatangan; jika amaun tiada dalam payload, ambil purchase terus dari CHIP.
  // Tidak sepadan → tidak disahkan (sama seperti purchase belum dibayar); console.error untuk semakan staf.
  let purchase = body as ChipPurchaseLike
  if (chipPaidCents(purchase) === null && typeof body.id === 'string') {
    purchase = (await fetchChipPurchase(body.id)) ?? purchase
  }
  const target = await loadOrderForChipCheck(supabase, orderId)
  if (!target || !chipPaymentMatchesOrder(purchase, target, 'chip-webhook')) {
    return NextResponse.json({ ok: true })
  }

  // Idempotent confirm — shared logic (also used by verify-payment fallback + cron).
  // Try storefront first; if it's not a storefront order (or already confirmed), try LP.
  const storefront = await confirmStorefrontOrder(supabase, orderId)
  if (storefront !== 'confirmed') {
    await confirmLpGuestOrder(supabase, orderId)
  }

  return NextResponse.json({ ok: true })
}
