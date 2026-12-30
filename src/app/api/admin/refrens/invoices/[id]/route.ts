export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET → dokumen Refrens penuh dipetakan ke medan borang (pra-isi page Edit). Baca sahaja.
// `quotation_id` diisi bila dokumen ialah sebut harga yang dicerminkan dari website (nombor sama) —
// edit mesti dibuat di editor website supaya kedua-dua salinan selaras. `linked_quotation` = invois yang lahir
// dari sebut harga website (event converted/invoice_synced) — borang guna untuk subtajuk "Ref: Quotation …".
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { RefrensError, docToForm, getDocument, isRefrensConfigured, listPayments, refrensAppUrl } from '@/lib/refrens'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  if (!/^[0-9a-f]{24}$/i.test(id)) return NextResponse.json({ error: 'ID tidak sah' }, { status: 400 })
  if (!isRefrensConfigured()) return NextResponse.json({ error: 'Refrens belum dikonfigurasi di pelayan ini (REFRENS_* env)' }, { status: 503 })
  try {
    const d = await getDocument(id)
    const payments = d.payments ?? ((d.billType ?? 'INVOICE') === 'INVOICE' ? await listPayments(id) : [])
    const doc = docToForm(d, payments)
    let quotation_id: string | null = null
    let linked_quotation: { id: string; quote_number: string | null } | null = null
    if (doc.bill_type === 'QUOTATION' && doc.number) {
      const { data } = await supabase!.from('quotations').select('id').eq('quote_number', doc.number).maybeSingle()
      quotation_id = data?.id ?? null
    } else if (doc.bill_type === 'INVOICE') {
      const { data: ev } = await supabase!.from('quotation_events').select('quotation_id').contains('meta', { invoice: { id } }).limit(1)
      const qid = (ev?.[0] as { quotation_id?: string } | undefined)?.quotation_id
      if (qid) {
        const { data: q } = await supabase!.from('quotations').select('id, quote_number').eq('id', qid).maybeSingle()
        if (q) linked_quotation = { id: q.id, quote_number: q.quote_number ?? null }
      }
    }
    return NextResponse.json({ doc, url: refrensAppUrl({ id, billType: doc.bill_type }), quotation_id, linked_quotation })
  } catch (e) {
    if (e instanceof RefrensError) return NextResponse.json({ error: e.message, refrens: e.body }, { status: e.status >= 500 ? 502 : e.status === 404 ? 404 : 400 })
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
