export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// "Betulkan invois" — sebut harga `converted` yang invois Refrens-nya masih UNPAID.
//   GET  → segarkan status & bayaran dari Refrens, kesan e-Invois, pulang kelayakan (+ expected_updated_at untuk kunci).
//   POST ?dry=1 { …borang } → payload invois baharu yang AKAN dihantar + jumlah lama/baru (tiada tulisan).
//   POST { expected_updated_at, confirm_no_einvoice?, …borang } → kunci atomik → cipta invois BARU di Refrens →
//        simpan kandungan + event 'invoice_replaced' → amaun deal Pipeline → batal invois LAMA (best-effort, amaran jika gagal).
//   POST { retry_cancel_old: true } → cuba batal semula invois lama yang gagal dibatalkan.
// Teras & urutan: src/lib/invoice-fix-core.ts (diuji dengan mock — Refrens tiada sandbox, semua tulisan ke akaun sebenar).
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { loadEvents, loadQuotation, logQuotationEvent, parseQuotationInput, syncCustomer, totalsFor, type SB } from '@/lib/quotation-server'
import { invoiceRefFromEvents, pendingOldInvoiceCancel, type Quotation, type QuotationEvent, type QuotationInvoiceRef } from '@/lib/quotation'
import { RefrensError, cancelInvoice, createInvoice, ensureClientForQuotation, getInvoice, invoicePayloadFromQuotation, isRefrensConfigured, listPayments, paidTotal, toInvoiceRef } from '@/lib/refrens'
import { detectEInvoice, evaluateInvoiceFix, replacementSubtitle, runInvoiceFix, type FixEligibility } from '@/lib/invoice-fix-core'
import { markDealInvoiceReplaced } from '@/lib/gift-deals-server'

type Ctx = { params: Promise<{ id: string }> }
const errJson = (e: unknown) => {
  if (e instanceof RefrensError) return NextResponse.json({ error: e.message, refrens: e.body }, { status: e.status >= 500 ? 502 : e.status === 503 ? 503 : 400 })
  return NextResponse.json({ error: (e as Error).message ?? 'Ralat' }, { status: 500 })
}

interface Checked { ref: QuotationInvoiceRef; fresh: QuotationInvoiceRef; paid: number; einvoice: ReturnType<typeof detectEInvoice>; eligibility: FixEligibility }
/** Tarik status + bayaran invois semasa dari Refrens (event 'invoice_synced' jika berubah) dan nilai kelayakan. */
async function checkEligibility(sb: SB, q: Quotation, events: QuotationEvent[], actor: string | null, confirmNoEInvoice: boolean): Promise<Checked | { error: string; status: number }> {
  const ref = invoiceRefFromEvents(events)
  if (!ref) return { error: 'Tiada invois Refrens untuk sebut harga ini', status: 404 }
  const raw = await getInvoice(ref.id)
  const fresh = toInvoiceRef(raw, ref.created_at)
  const paid = paidTotal(await listPayments(ref.id))
  if (fresh.status !== ref.status || fresh.total !== ref.total) await logQuotationEvent(sb, q.id, 'invoice_synced', { invoice: fresh }, actor)
  const einvoice = detectEInvoice(raw)
  const eligibility = evaluateInvoiceFix({ quotationStatus: q.status, invoiceStatus: fresh.status, paid, einvoice, confirmNoEInvoice })
  return { ref, fresh, paid, einvoice, eligibility }
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  if (!isRefrensConfigured()) return NextResponse.json({ error: 'Refrens belum dikonfigurasi di pelayan ini (REFRENS_* env)' }, { status: 503 })
  const q = await loadQuotation(supabase!, id)
  if (!q) return NextResponse.json({ error: 'Tidak dijumpai' }, { status: 404 })
  const events = await loadEvents(supabase!, id)
  try {
    // confirmNoEInvoice=true di sini: `eligible` = boleh teruskan SETELAH admin sahkan (needsEInvoiceConfirm) — UI tunjuk kotak semak.
    const c = await checkEligibility(supabase!, q, events, user?.email ?? null, true)
    if ('error' in c) return NextResponse.json({ error: c.error }, { status: c.status })
    return NextResponse.json({ ...c.eligibility, invoice: c.fresh, paid: c.paid, einvoice: c.einvoice, expected_updated_at: q.updated_at, pending_old_cancel: pendingOldInvoiceCancel(events) })
  } catch (e) { return errJson(e) }
}

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  if (!isRefrensConfigured()) return NextResponse.json({ error: 'Refrens belum dikonfigurasi di pelayan ini (REFRENS_* env)' }, { status: 503 })
  const sb = supabase!, actor = user?.email ?? null
  const q = await loadQuotation(sb, id)
  if (!q) return NextResponse.json({ error: 'Tidak dijumpai' }, { status: 404 })
  if (q.status !== 'converted') return NextResponse.json({ error: 'Hanya sebut harga yang sudah jadi invois boleh dibetulkan di sini' }, { status: 409 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Data tidak sah' }, { status: 400 })
  const events = await loadEvents(sb, id)

  // ── Cuba batal semula invois lama yang gagal dibatalkan ──
  if (body.retry_cancel_old === true) {
    const pending = pendingOldInvoiceCancel(events)
    if (!pending) return NextResponse.json({ error: 'Tiada invois lama yang menunggu dibatalkan' }, { status: 404 })
    try {
      const cur = await getInvoice(pending.id)
      if ((cur.status ?? '').toUpperCase() !== 'CANCELED') {
        const paid = paidTotal(await listPayments(pending.id))
        if (paid > 0) return NextResponse.json({ error: `Invois lama ${pending.number} sudah ada bayaran RM ${paid.toFixed(2)} di Refrens — tidak dibatalkan automatik. Selesaikan di Refrens.` }, { status: 409 })
        await cancelInvoice(pending.id, false)
      }
      await logQuotationEvent(sb, id, 'invoice_old_cancelled', { number: pending.number, id: pending.id, retry: true }, actor)
      return NextResponse.json({ ok: true, cancelled: pending.number })
    } catch (e) {
      await logQuotationEvent(sb, id, 'invoice_old_cancel_failed', { number: pending.number, id: pending.id, error: (e as Error).message, retry: true }, actor)
      return errJson(e)
    }
  }

  // ── Kandungan baharu (borang penuh, pengesahan sama seperti PATCH) ──
  const parsed = parseQuotationInput(body, false)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const d = parsed.data
  const items = d.items ?? q.items, discount = d.discount ?? q.discount, charges = d.charges ?? q.charges
  const totals = totalsFor(items, discount, charges)
  const nq: Quotation = { ...q, ...d, client: d.client ?? q.client, items, charges, subtotal: totals.subtotal, discount: totals.discount, total: totals.total, terms: d.terms ?? q.terms, notes: d.notes !== undefined ? d.notes : q.notes }
  const dry = new URL(request.url).searchParams.get('dry') === '1'

  try {
    const c = await checkEligibility(sb, q, events, actor, body.confirm_no_einvoice === true)
    if ('error' in c) return NextResponse.json({ error: c.error }, { status: c.status })
    const { ref, fresh, eligibility } = c
    const oldTotal = fresh.total ?? q.total
    const payload = invoicePayloadFromQuotation(nq, { subtitle: replacementSubtitle(q.quote_number, fresh.number) })
    if (dry) return NextResponse.json({ dry: true, payload, old: { number: fresh.number, total: oldTotal, status: fresh.status }, new: { total: nq.total }, eligibility, einvoice: c.einvoice, paid: c.paid })
    if (!eligibility.eligible) return NextResponse.json({ error: eligibility.reasons.join(' · '), reasons: eligibility.reasons, warnings: eligibility.warnings }, { status: 409 })

    const expected = typeof body.expected_updated_at === 'string' ? body.expected_updated_at : null
    if (!expected) return NextResponse.json({ error: 'expected_updated_at diperlukan (muat semula sebut harga)' }, { status: 400 })
    const fields = Object.keys(d)

    const result = await runInvoiceFix({
      // Kunci atomik: UPDATE … WHERE updated_at = <nilai yang klien lihat>. Dua klik serentak → hanya satu lulus.
      lock: async () => {
        const { data, error } = await sb.from('quotations').update({ updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'converted').eq('updated_at', expected).select('id')
        return !error && Array.isArray(data) && data.length === 1
      },
      createInvoice: async () => {
        await ensureClientForQuotation(nq)
        return toInvoiceRef(await createInvoice(payload, `qfix-${id}-${ref.id}-${expected}`))
      },
      saveQuotation: async (inv) => {
        // Event DULU (ikat invois baharu pada sebut harga), kemudian kandungan. Ralat dilontar → route beritahu nombor baharu.
        const { error: evErr } = await sb.from('quotation_events').insert({
          quotation_id: id, type: 'invoice_replaced', actor,
          meta: { invoice: inv, old_invoice: { id: ref.id, number: fresh.number, status: fresh.status, total: fresh.total }, old_total: oldTotal, new_total: nq.total, fields },
        })
        if (evErr) throw new Error(`event invoice_replaced: ${evErr.message}`)
        const customerId = d.customer_id !== undefined ? d.customer_id : q.customer_id
        const syncedId = await syncCustomer(sb, nq.client, customerId, user?.id ?? null).catch(() => null)
        const { error } = await sb.from('quotations').update({
          ...d, client: nq.client, customer_id: syncedId ?? customerId, items, charges,
          subtotal: totals.subtotal, discount: totals.discount, total: totals.total, updated_at: new Date().toISOString(),
        }).eq('id', id)
        if (error) throw new Error(`simpan kandungan: ${error.message}`)
      },
      updateDeal: (inv) => markDealInvoiceReplaced(sb, id, { oldNumber: fresh.number, newNumber: inv.number, newTotal: nq.total }, actor),
      cancelOldInvoice: async () => { await cancelInvoice(ref.id, false) },
      logOldCancel: (res, error) => logQuotationEvent(sb, id, res === 'cancelled' ? 'invoice_old_cancelled' : 'invoice_old_cancel_failed', { number: fresh.number, id: ref.id, ...(error ? { error } : {}) }, actor),
    }, { oldInvoice: fresh, oldTotal, newTotal: nq.total })

    if (!result.ok) return NextResponse.json({ error: result.error, stage: result.stage, invoice: result.newInvoice ?? null }, { status: result.status })
    return NextResponse.json({ ok: true, invoice: result.newInvoice, old_invoice: result.oldInvoice, old_total: result.oldTotal, new_total: result.newTotal, old_cancel: result.oldCancel, warning: result.warning })
  } catch (e) { return errJson(e) }
}
