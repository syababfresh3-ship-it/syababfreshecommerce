export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stampHeartbeat, stampHeartbeatError } from '@/lib/cron-heartbeat'
import { runFruitStockDaily } from '@/lib/fruit-stock/daily'

// Stok Buah — tugas pagi (vercel.json 23:00 UTC = 07:00 MYT, selepas segerak TikTok manage ~06:35):
// Hermes → in_hermes, keluar shop D-1..D-3 dikira semula, snapshot harian. Dilindungi CRON_SECRET (Bearer). Idempoten.
// ?lookback=N (1–14) · ?asOf=YYYY-MM-DD (kira semula hari lepas) · ?notify=0 (tanpa ringkasan WA). 503 bila migration 177 belum dijalankan.
// Langkah 5: ringkasan pagi ke grup staf (jenis ops 'stock_daily', sekali sehari).
const JOB = 'fruit-stock-daily'

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return new Response('Unauthorized', { status: 401 })
  const admin = createAdminClient()
  await admin.from('cron_heartbeats').upsert({ job: JOB, expected_minutes: 1440 }, { onConflict: 'job', ignoreDuplicates: true })
  const sp = new URL(req.url).searchParams
  try {
    const r = await runFruitStockDaily(admin, { lookback: Number(sp.get('lookback')) || undefined, asOf: sp.get('asOf') ?? undefined, notify: sp.get('notify') !== '0' })
    if (!r) return NextResponse.json({ ok: false, error: 'Migration 177 (fruit stock) belum dijalankan' }, { status: 503 })
    await stampHeartbeat(admin, JOB)
    return NextResponse.json(r)
  } catch (e) {
    await stampHeartbeatError(admin, JOB, e)
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 })
  }
}
