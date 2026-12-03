import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { runFruitStockDaily } from '@/lib/fruit-stock/daily'

// POST { lookback?: 1–14, asOf?: 'YYYY-MM-DD', notify?: boolean } — jalankan tugas pagi sekarang (Hermes masuk + keluar shop/manage + snapshot);
// ringkasan WA hanya bila notify=true (lalai tidak — elak hantar dua kali dengan cron).
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { lookback?: number; asOf?: string; notify?: boolean }
  try {
    const r = await runFruitStockDaily(supabase!, { lookback: Number(b.lookback) || 3, asOf: b.asOf, notify: b.notify === true })
    if (!r) return NextResponse.json({ error: 'Migration 177 (fruit stock) belum dijalankan' }, { status: 503 })
    return NextResponse.json(r)
  } catch (e) { return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 }) }
}
