import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { buildMorningReport, sendMorningReport } from '@/lib/fruit-stock/report'

// Ringkasan pagi Stok Buah. POST { action: 'preview' } → teks sahaja · { action: 'send', force? } → baris gilir ke grup staf
// (jenis ops 'stock_daily'; 'skipped' = dah dihantar hari ini, 'disabled' = tetapan amaran mati / jenis tak ditanda).
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { action?: string; force?: boolean }
  try {
    if (b.action === 'preview') {
      const r = await buildMorningReport(supabase!)
      if (!r) return NextResponse.json({ error: 'Migration 177 belum dijalankan' }, { status: 503 })
      return NextResponse.json({ ok: true, ...r })
    }
    if (b.action === 'send') {
      const r = await sendMorningReport(supabase!, { force: b.force === true })
      if (r.result === 'missing') return NextResponse.json({ error: 'Migration 177 belum dijalankan' }, { status: 503 })
      return NextResponse.json({ ok: true, result: r.result, text: r.report?.text ?? '' })
    }
    return NextResponse.json({ error: 'action tidak sah' }, { status: 400 })
  } catch (e) { return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 }) }
}
