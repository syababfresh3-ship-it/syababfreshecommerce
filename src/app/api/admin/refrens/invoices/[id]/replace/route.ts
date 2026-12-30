export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// POST { ...medan borang invois } → EDIT dokumen Refrens = ganti: cipta baharu (nombor automatik — Refrens tolak nombor
// sama), pindah bayaran, batalkan lama (lihat replaceDocument). ?dry=1 = payload sahaja, tiada tulisan.
// Sebut harga yang dicerminkan dari website ditolak (409) — edit di /admin/quotations/<id> supaya selaras.
// Invois yang lahir dari sebut harga website: rujukan invois pada sebut harga dikemas kini (event invoice_synced).
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { RefrensError, buildInvoicePayload, ensureClient, getDocument, isRefrensConfigured, refrensAppUrl, replaceDocument, type ReplaceResult } from '@/lib/refrens'
import { calcTotals, sanitizeCharges, sanitizeClient, sanitizeItems, sanitizeTerms } from '@/lib/quotation'
import { logQuotationEvent } from '@/lib/quotation-server'
import type { SupabaseClient } from '@supabase/supabase-js'

async function relinkQuotationInvoice(sb: SupabaseClient, oldId: string, r: ReplaceResult, actor: string | null) {
  try {
    const { data } = await sb.from('quotation_events').select('quotation_id').contains('meta', { invoice: { id: oldId } }).limit(1)
    const qid = (data?.[0] as { quotation_id?: string } | undefined)?.quotation_id
    if (qid) await logQuotationEvent(sb, qid, 'invoice_synced', { invoice: r.invoice, replaced_from: { id: oldId, number: r.old.number } }, actor)
  } catch { /* best-effort */ }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  if (!/^[0-9a-f]{24}$/i.test(id)) return NextResponse.json({ error: 'ID tidak sah' }, { status: 400 })
  if (!isRefrensConfigured()) return NextResponse.json({ error: 'Refrens belum dikonfigurasi di pelayan ini (REFRENS_* env)' }, { status: 503 })
  const b = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: 'Data tidak sah' }, { status: 400 })
  const client = sanitizeClient(b.client)
  if (!client.company && !client.name) return NextResponse.json({ error: 'Nama klien atau syarikat diperlukan' }, { status: 400 })
  const items = sanitizeItems(b.items)
  if (!items.length) return NextResponse.json({ error: 'Sekurang-kurangnya satu baris item' }, { status: 400 })
  const charges = sanitizeCharges(b.charges)
  const totals = calcTotals(items, Number(b.discount) || 0, charges)
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null
  const parts = {
    client, items, discount: totals.discount, charges, terms: sanitizeTerms(b.terms), sendEmail: b.send_email === true && !!client.email,
    invoiceNumber: str(b.invoice_number, 50), invoiceDate: str(b.invoice_date, 10), dueDate: str(b.due_date, 10),
    title: str(b.title, 100) ?? undefined, subtitle: str(b.subtitle, 200), notes: str(b.notes, 2000),
  }
  try {
    const old = await getDocument(id)
    if (old.billType === 'QUOTATION' && old.invoiceNumber) {
      const { data } = await supabase!.from('quotations').select('id').eq('quote_number', old.invoiceNumber).maybeSingle()
      if (data?.id) return NextResponse.json({ error: `Sebut harga ${old.invoiceNumber} dicipta dari website — edit di editor sebut harga supaya salinan Refrens dikemas kini automatik.`, quotation_id: data.id }, { status: 409 })
    }
    if (new URL(request.url).searchParams.get('dry') === '1') {
      return NextResponse.json({ dry: true, old: { id, number: old.invoiceNumber, status: old.status, bill_type: old.billType ?? 'INVOICE' }, payload: buildInvoicePayload({ ...parts, billType: old.billType === 'QUOTATION' ? 'QUOTATION' : 'INVOICE', invoiceNumber: null, tags: [`replaces-${old.invoiceNumber}`] }, true), total: totals.total })
    }
    const clientRef = typeof b.customer_id === 'string' && b.customer_id ? `web-${b.customer_id}` : `web-manual-${Date.now()}`
    await ensureClient(client, clientRef)
    const result = await replaceDocument(id, parts)
    console.info('[refrens] dokumen diganti dari admin', { old: result.old.number, new: result.invoice.number, payments: `${result.payments_moved}/${result.payments_total}`, warnings: result.warnings.length, by: user?.email ?? null })
    if (result.old.bill_type === 'INVOICE') await relinkQuotationInvoice(supabase!, id, result, user?.email ?? null)
    return NextResponse.json({ ok: true, result, url: refrensAppUrl({ id: result.invoice.id, billType: result.old.bill_type }) })
  } catch (e) {
    if (e instanceof RefrensError) return NextResponse.json({ error: e.message, refrens: e.body }, { status: e.status >= 500 ? 502 : e.status === 409 ? 409 : e.status === 404 ? 404 : 400 })
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
