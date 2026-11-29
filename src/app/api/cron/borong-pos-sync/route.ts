export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stampHeartbeat, stampHeartbeatError } from '@/lib/cron-heartbeat'
import { syncBorongPriceList } from '@/lib/pos/borong-sync'
import { notifyWholesalePrices } from '@/lib/wholesale-alerts'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'

// Segerak harian senarai harga Borong POS (kurma) dengan harga berkuat kuasa di Admin › Borong (29 Nov 2026).
// Sebab: promo kurma ada tarikh tamat (cth "sehingga 10 Dis 2026") — Admin › Borong / Quick Order / LP kembali ke harga asas
// sendiri selepas tarikh itu, tetapi senarai POS statik. Cron ini (00:30 MYT) tolak semula harga tier 1 yang berkuat kuasa;
// hanya bila ada perubahan → grup staf diberitahu (jenis ops 'wholesale', dengan senarai penuh). Idempoten. CRON_SECRET (Bearer).
export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return new Response('Unauthorized', { status: 401 })
  const sb = createAdminClient()
  try {
    const { data } = await sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
    const listId = parsePosSettings(data?.value ?? null).wholesalePriceListId
    if (!listId) { await stampHeartbeat(sb, 'borong-pos-sync'); return NextResponse.json({ ok: true, skipped: 'wholesale price list not set' }) }
    const r = await syncBorongPriceList(sb, listId)
    const changes = r.updated.filter(u => u.from == null || Math.abs(u.from - u.price) >= 0.005).map(u => ({ name: u.product, variant: u.variant, from: u.from, to: u.price }))
    const alert = changes.length ? await notifyWholesalePrices(sb, changes, 'kurma', r.tierNote) : 'skipped'
    await stampHeartbeat(sb, 'borong-pos-sync')
    if (changes.length) console.info('[borong-pos-sync] harga POS dikemas kini', { changed: changes.length, alert })
    return NextResponse.json({ ok: true, updated: r.updated.length, changed: changes.length, skipped: r.skipped.length, alert })
  } catch (err) {
    await stampHeartbeatError(sb, 'borong-pos-sync', err).catch(() => {})
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
