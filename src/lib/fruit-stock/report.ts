// Ringkasan pagi Stok Buah → grup staf (Wholesale PRICE via Kuning), jenis ops 'stock_daily' (Fasa 3 docs/plan-stok-buah.md).
// Teks Melayu tanpa emoji; *tebal* = format WhatsApp. Dedupe sekali sehari (`day:<YYYY-MM-DD>`), jadi butang "Kira semula"
// dan cron tak hantar dua kali. Ambang "akan habis" = app_settings fruit_stock_cover_alert_days (lalai 3). Baki ikut unit asal (178).
import { queueOpsAlert, type OpsQueueResult } from '@/lib/ops-alerts'
import { SHOP_ORIGIN } from '@/lib/kurma-host'
import type { SB } from './data'
import { getSetting } from './data'
import { loadBalances, type BalanceRow, type UnitBalance } from './ledger'
import { mytDay, type FruitUnit } from './types'

const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu']
const BULAN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']
const fmtDayMs = (day: string) => `${HARI[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${Number(day.slice(8, 10))} ${BULAN[Number(day.slice(5, 7)) - 1]}`
const q = (n: number, unit: FruitUnit) => unit === 'kg' ? `${Math.round(n * 10) / 10} kg` : `${Math.round(n)} ${unit}`
/** Jumlah ikut unit merentas semua buah: "190 kg + 702 biji + 12 pek" */
const sumUnits = (rows: BalanceRow[], pick: (u: UnitBalance) => number) => {
  const t: Record<FruitUnit, number> = { kg: 0, biji: 0, pek: 0 }
  for (const r of rows) for (const u of r.units) t[u.unit] += pick(u)
  return (['kg', 'biji', 'pek'] as FruitUnit[]).filter(k => t[k]).map(k => q(t[k], k)).join(' + ') || '0'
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
  type Line = { label: string; u: UnitBalance }
  const lines: Line[] = active.flatMap(r => r.units.filter(u => u.balance != null).map(u => ({ label: r.fruit.label, u })))
  const low = lines.filter(l => l.u.coverDays != null && l.u.coverDays < coverDays).sort((a, b) => a.u.coverDays! - b.u.coverDays!)
  const ranked = lines.filter(l => l.u.coverDays != null).sort((a, b) => a.u.coverDays! - b.u.coverDays!)
  const zero = lines.filter(l => (l.u.balance ?? 0) <= 0)
  const noMove = lines.filter(l => (l.u.balance ?? 0) > 0 && l.u.coverDays == null)
  const needCount = active.filter(r => r.needCount)
  const unmapped = await Promise.all(['fruit_stock_unmapped_sales', 'fruit_stock_unmapped_manage', 'fruit_stock_unmapped_hermes'].map(async k => { try { return (JSON.parse((await getSetting(sb, k)) ?? '{}').items ?? []).length as number } catch { return 0 } }))
  const fmt = (l: Line) => `- ${l.label}: ${q(l.u.balance!, l.u.unit)} · ${l.u.coverDays} hari`

  const L: string[] = [`*Stok buah — ${fmtDayMs(bal.today)} (pagi)*`, '']
  L.push(`*Akan habis (< ${coverDays} hari):*`)
  L.push(...(low.length ? low.slice(0, 12).map(fmt) : [`- Tiada buah di bawah ${coverDays} hari cover.`]))
  if (ranked.length) {
    L.push('', '*Baki & cover (terendah dahulu):*', ...ranked.slice(0, 10).map(fmt))
    if (ranked.length > 10) L.push(`- +${ranked.length - 10} lagi di Admin › Stok Buah`)
  }
  if (zero.length) L.push('', `*Habis / negatif (semak kiraan & invois Hermes):* ${zero.slice(0, 8).map(l => `${l.label} ${q(l.u.balance!, l.u.unit)}`).join(', ')}${zero.length > 8 ? `, +${zero.length - 8} lagi` : ''}`)
  if (noMove.length) L.push('', `*Ada baki, tiada jualan 7 hari:* ${noMove.slice(0, 8).map(l => `${l.label} ${q(l.u.balance!, l.u.unit)}`).join(', ')}${noMove.length > 8 ? `, +${noMove.length - 8} lagi` : ''}`)
  L.push('', `*Semalam (${fmtDayMs(bal.yesterday)}):*`,
    `- Keluar: web ${sumUnits(active, u => u.yesterday.web + u.yesterday.lp)} · POS/DO ${sumUnits(active, u => u.yesterday.pos)} · TikTok/Shopee ${sumUnits(active, u => u.yesterday.manage)}${active.some(r => r.units.some(u => u.yesterday.waste)) ? ` · rosak ${sumUnits(active, u => u.yesterday.waste)}` : ''}`,
    `- Masuk Hermes 7 hari: ${sumUnits(active, u => u.in7)}`)
  if (needCount.length) L.push('', `*Belum ada kiraan pembukaan (${needCount.length}):* ${needCount.slice(0, 6).map(r => `${r.fruit.label} (${r.units.filter(u => u.needCount).map(u => u.unit).join('/')})`).join(', ')}${needCount.length > 6 ? `, +${needCount.length - 6} lagi` : ''} — tekan Kira di Admin › Stok Buah`)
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
