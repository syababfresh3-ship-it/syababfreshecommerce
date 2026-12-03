// Ringkasan pagi Stok Buah → grup staf (Wholesale PRICE via Kuning), jenis ops 'stock_daily' (Fasa 3 docs/plan-stok-buah.md).
// Teks Melayu tanpa emoji; *tebal* = format WhatsApp. Dedupe sekali sehari (`day:<YYYY-MM-DD>`), jadi butang "Kira semula"
// dan cron tak hantar dua kali. Ambang "akan habis" = app_settings fruit_stock_cover_alert_days (lalai 3).
import { queueOpsAlert, type OpsQueueResult } from '@/lib/ops-alerts'
import { SHOP_ORIGIN } from '@/lib/kurma-host'
import type { SB } from './data'
import { getSetting } from './data'
import { loadBalances, type BalanceRow } from './ledger'
import { mytDay, type FruitUnit } from './types'

const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu']
const BULAN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']
const fmtDayMs = (day: string) => `${HARI[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${Number(day.slice(8, 10))} ${BULAN[Number(day.slice(5, 7)) - 1]}`   // hari minggu bagi tarikh kalendar
const q = (n: number, unit: FruitUnit) => unit === 'kg' ? `${Math.round(n * 10) / 10} kg` : `${Math.round(n)} biji`
const sumByUnit = (rows: BalanceRow[], pick: (r: BalanceRow) => number) => {
  const t: Record<FruitUnit, number> = { kg: 0, biji: 0 }
  for (const r of rows) t[r.fruit.base_unit] += pick(r)
  return [t.kg ? `${Math.round(t.kg * 10) / 10} kg` : '', t.biji ? `${Math.round(t.biji)} biji` : ''].filter(Boolean).join(' + ') || '0'
}

export interface MorningReport { text: string; today: string; coverDays: number; low: number; needCount: number }

export async function getCoverAlertDays(sb: SB): Promise<number> {
  const v = parseFloat((await getSetting(sb, 'fruit_stock_cover_alert_days')) ?? '')
  return Number.isFinite(v) && v > 0 && v <= 30 ? v : 3
}

export async function buildMorningReport(sb: SB): Promise<MorningReport | null> {
  const bal = await loadBalances(sb)
  if (!bal) return null
  const coverDays = await getCoverAlertDays(sb)
  const active = bal.rows.filter(r => r.fruit.is_active)
  const counted = active.filter(r => r.balance != null)
  const low = counted.filter(r => r.coverDays != null && r.coverDays < coverDays).sort((a, b) => (a.coverDays ?? 0) - (b.coverDays ?? 0))
  const ranked = counted.filter(r => r.coverDays != null).sort((a, b) => (a.coverDays ?? 0) - (b.coverDays ?? 0))
  const zero = counted.filter(r => (r.balance ?? 0) <= 0)                       // habis / negatif → kiraan atau masuk tertinggal
  const noMove = counted.filter(r => (r.balance ?? 0) > 0 && r.coverDays == null)   // ada baki, tiada jualan 7 hari
  const needCount = active.filter(r => r.balance == null)
  const unmapped = await Promise.all(['fruit_stock_unmapped_sales', 'fruit_stock_unmapped_manage', 'fruit_stock_unmapped_hermes'].map(async k => { try { return (JSON.parse((await getSetting(sb, k)) ?? '{}').items ?? []).length as number } catch { return 0 } }))

  const L: string[] = [`*Stok buah — ${fmtDayMs(bal.today)} (pagi)*`, '']
  L.push(`*Akan habis (< ${coverDays} hari):*`)
  L.push(...(low.length ? low.slice(0, 12).map(r => `- ${r.fruit.label}: ${q(r.balance!, r.fruit.base_unit)} · ${r.coverDays} hari`) : [`- Tiada buah di bawah ${coverDays} hari cover.`]))
  if (ranked.length) {
    L.push('', '*Baki & cover (terendah dahulu):*')
    L.push(...ranked.slice(0, 10).map(r => `- ${r.fruit.label}: ${q(r.balance!, r.fruit.base_unit)} · ${r.coverDays} hari`))
    if (ranked.length > 10) L.push(`- +${ranked.length - 10} buah lagi di Admin › Stok Buah`)
  }
  if (zero.length) L.push('', `*Habis / negatif (semak kiraan & invois Hermes):* ${zero.slice(0, 8).map(r => `${r.fruit.label} ${q(r.balance!, r.fruit.base_unit)}`).join(', ')}${zero.length > 8 ? `, +${zero.length - 8} lagi` : ''}`)
  if (noMove.length) L.push('', `*Ada baki, tiada jualan 7 hari:* ${noMove.slice(0, 8).map(r => `${r.fruit.label} ${q(r.balance!, r.fruit.base_unit)}`).join(', ')}${noMove.length > 8 ? `, +${noMove.length - 8} lagi` : ''}`)
  const y = (pick: (r: BalanceRow) => number) => sumByUnit(active, pick)
  L.push('', `*Semalam (${fmtDayMs(bal.yesterday)}):*`,
    `- Keluar: web ${y(r => r.yesterday.web + r.yesterday.lp)} · POS/DO ${y(r => r.yesterday.pos)} · TikTok/Shopee ${y(r => r.yesterday.manage)}${active.some(r => r.yesterday.waste) ? ` · rosak ${y(r => r.yesterday.waste)}` : ''}`,
    `- Masuk Hermes 7 hari: ${y(r => r.in7)}`)
  if (needCount.length) L.push('', `*Belum ada kiraan pembukaan (${needCount.length}):* ${needCount.slice(0, 6).map(r => r.fruit.label).join(', ')}${needCount.length > 6 ? `, +${needCount.length - 6} lagi` : ''} — tekan Kira di Admin › Stok Buah`)
  if (unmapped.some(n => n > 0)) L.push('', `*Belum dipetakan:* ${unmapped[0]} produk · ${unmapped[1]} kategori manage · ${unmapped[2]} item Hermes`)
  L.push('', `${SHOP_ORIGIN}/admin/stok-buah`)
  return { text: L.join('\n'), today: bal.today, coverDays, low: low.length, needCount: needCount.length }
}

/** Hantar ringkasan pagi (sekali sehari; `force` = kunci dedupe unik, untuk ujian). */
export async function sendMorningReport(sb: SB, opts: { force?: boolean } = {}): Promise<{ result: OpsQueueResult | 'missing'; report: MorningReport | null }> {
  const report = await buildMorningReport(sb)
  if (!report) return { result: 'missing', report: null }
  const result = await queueOpsAlert('stock_daily', report.text, { dedupeKey: opts.force ? `manual:${Date.now()}` : `day:${mytDay()}`, repeatMs: 20 * 3600_000 })
  return { result, report }
}
