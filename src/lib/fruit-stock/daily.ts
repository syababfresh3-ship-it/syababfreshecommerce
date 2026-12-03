// Tugas pagi Stok Buah (cron fruit-stock-daily 07:00 MYT, atau butang "Kira semula" admin):
//   1. Hermes → in_hermes (semua baris >= tarikh mula; dedupe)   2. keluar shop D-1..D-N dikira semula
//   3. keluar manage (TikTok/Shopee/manual via /api/sync/stock-outflow)  4. snapshot fruit_stock_days
import { fetchHermesCsv, parseHermesRows } from '@/lib/hermes-sheet'
import type { SB } from './data'
import { recordHermesIn } from './hermes-in'
import { rebuildShopOutflow } from './outflow-shop'
import { pullManageOutflow } from './outflow-manage'
import { snapshotDays } from './ledger'
import { addDays, isDay, mytDay } from './types'
import { sendMorningReport } from './report'

export interface DailyResult {
  ok: true; days: string[]
  hermes: { attempted: number; skippedOld: number; ignored: number; unmapped: number } | { error: string }
  shop: { rows: number; unmapped: number } | { error: string }
  manage: { rows: number; unmapped: number; unknownUnits: number } | { skipped: string } | { error: string }
  snapshot: number
  notify?: string
}

export async function runFruitStockDaily(sb: SB, opts: { asOf?: string; lookback?: number; notify?: boolean } = {}): Promise<DailyResult | null> {
  const today = isDay(opts.asOf) ? opts.asOf : mytDay()
  const lookback = Math.min(14, Math.max(1, opts.lookback ?? 3))
  const days = Array.from({ length: lookback }, (_, i) => addDays(today, -(i + 1)))

  let hermes: DailyResult['hermes']
  try {
    const { header, rows } = await fetchHermesCsv()
    const r = await recordHermesIn(sb, parseHermesRows(header, rows))
    if (!r) return null
    hermes = { attempted: r.attempted, skippedOld: r.skippedOld, ignored: r.ignored, unmapped: r.unmapped.length }
  } catch (e) { hermes = { error: String((e as Error)?.message ?? e) } }

  let shop: DailyResult['shop']
  try {
    const r = await rebuildShopOutflow(sb, days)
    if (!r) return null
    shop = { rows: r.rows, unmapped: r.unmapped.length }
  } catch (e) { shop = { error: String((e as Error)?.message ?? e) } }

  let manage: DailyResult['manage']
  try {
    const r = await pullManageOutflow(sb, days)
    if (!r) return null
    manage = 'skipped' in r ? r : { rows: r.rows + r.wasteRows, unmapped: r.unmapped.length, unknownUnits: r.unknownUnits }
  } catch (e) { manage = { error: String((e as Error)?.message ?? e) } }

  const snapshot = (await snapshotDays(sb, days)) ?? 0
  // 5. Ringkasan pagi ke grup staf (sekali sehari; hanya cron / permintaan eksplisit — butang Kira semula tidak)
  let notify: string | undefined
  if (opts.notify) { try { notify = (await sendMorningReport(sb)).result } catch (e) { notify = `error: ${String((e as Error)?.message ?? e)}` } }
  return { ok: true, days, hermes, shop, manage, snapshot, notify }
}
