// Amaran borong ke grup staf (Kuning → "Wholesale PRICE") — jenis ops 'wholesale' (29 Nov 2026):
//  • harga borong dihantar ke POS (buah dari sheet Hermes / kurma dari Admin › Borong) — baris yang berubah + SENARAI PENUH semasa
//  • buah borong baharu dicipta dari sheet — + senarai penuh
//  • produk borong ditanda Habis / Jual semula (suis di Admin › Borong) — ringkas
//  • "Hantar senarai penuh ke grup" (manual) — senarai penuh sahaja
// Senarai penuh = apa yang tab Wholesale POS tunjuk sekarang (katalog + senarai harga Borong, tanpa yang disorok/tidak aktif),
// dikumpul Buah / Kurma, nama varian & harga setiap baris (permintaan pemilik: "senarai penuh, sebut nama variation dan harga").
// Best-effort melalui queueOpsAlert: tetapan mati / jenis tak ditanda → senyap. Teks Melayu, tanpa emoji, *tebal* = format WhatsApp.
import type { SupabaseClient } from '@supabase/supabase-js'
import { queueOpsAlert, rm, klStamp, type OpsQueueResult } from '@/lib/ops-alerts'
import { buildPosCatalog } from '@/lib/pos/catalog'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>
export interface WholesalePriceChange { name: string; variant?: string | null; from: number | null; to: number }
export interface WholesaleListItem { group: 'Buah' | 'Kurma'; name: string; variant: string | null; price: number }

/** Senarai borong semasa — sama dengan tab Wholesale POS (tiket Wholesale). */
export async function loadWholesaleList(sb: SB): Promise<WholesaleListItem[]> {
  const { data } = await sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
  const listId = parsePosSettings(data?.value ?? null).wholesalePriceListId
  if (!listId) return []
  const catalog = await buildPosCatalog(sb, { registerId: null, priceListId: listId })
  return catalog.items
    .filter(i => i.wholesale && i.unit !== 'kg')
    .map(i => ({ group: /kurma/i.test(i.categoryName ?? '') || /kurma|ajwa|safawi|mariami|medjoul|sukkari|mabroom|rotab/i.test(i.name) ? 'Kurma' as const : 'Buah' as const, name: i.name.replace(/\s*Borong$/i, ''), variant: i.variantName, price: i.price }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name) || (a.variant ?? '').localeCompare(b.variant ?? ''))
}

const itemLine = (i: WholesaleListItem) => `- ${i.name}${i.variant ? ` · ${i.variant}` : ''}: ${rm(i.price)}`

/** Senarai penuh sebagai baris teks (tajuk kumpulan + item). */
export function wholesaleFullListLines(items: WholesaleListItem[]): string[] {
  const lines: string[] = []
  for (const g of ['Buah', 'Kurma'] as const) {
    const rows = items.filter(i => i.group === g)
    if (!rows.length) continue
    lines.push(`*${g === 'Buah' ? 'Buah' : 'Kurma'} (${rows.length})*`, ...rows.map(itemLine))
  }
  return lines
}

export function wholesalePriceText(changes: WholesalePriceChange[], source: 'buah' | 'kurma', full: WholesaleListItem[], note?: string | null): string {
  const changed = changes.slice(0, 40).map(c => `- ${c.name}${c.variant ? ` · ${c.variant}` : ''}: ${c.from != null ? `${rm(c.from)} → ` : ''}*${rm(c.to)}*`)
  if (changes.length > 40) changed.push(`- …dan ${changes.length - 40} lagi`)
  return [
    `*Harga borong ${source === 'buah' ? 'buah' : 'kurma'} dikemas kini*`,
    ...changed,
    '',
    `*Senarai penuh harga borong (sekarton / seunit)*`,
    ...wholesaleFullListLines(full),
    '',
    source === 'buah' ? 'Sumber: sheet Hermes › Harga Borong (tier 3–9 karton).' : `Sumber: Admin › Borong (${note || 'tier 1'}, termasuk promo aktif).`,
    klStamp(),
  ].join('\n')
}

export function wholesaleNewText(items: { name: string; variant: string; price: number }[], full: WholesaleListItem[]): string {
  return [
    `*Buah borong baharu di POS*`,
    ...items.map(i => `- ${i.name.replace(/\s*Borong$/i, '')}${i.variant ? ` · ${i.variant}` : ''}: *${rm(i.price)}*`),
    '',
    `*Senarai penuh harga borong (sekarton / seunit)*`,
    ...wholesaleFullListLines(full),
    '',
    klStamp(),
  ].join('\n')
}

export function wholesaleListText(full: WholesaleListItem[]): string {
  return [`*Senarai penuh harga borong (sekarton / seunit)*`, ...wholesaleFullListLines(full), '', 'Harga tier asas; diskaun sekarton ikut had POS. Lihat di POS › tab Wholesale.', klStamp()].join('\n')
}

export function wholesaleStockText(name: string, variant: string | null, hidden: boolean): string {
  return [
    hidden ? `*Stok borong HABIS*` : `*Stok borong ADA SEMULA*`,
    `- ${name.replace(/\s*Borong$/i, '')}${variant ? ` · ${variant}` : ''}${hidden ? ' — disorok dari POS, jangan terima pesanan' : ' — boleh dijual semula di POS'}`,
    klStamp(),
  ].join('\n')
}

/** Mesej panjang dipecah ikut baris ≤ 2800 aksara (had baris gilir 3000) — bahagian ke-2 dst bertajuk "(sambungan)". */
async function queueLong(text: string, opts?: Parameters<typeof queueOpsAlert>[2]): Promise<OpsQueueResult> {
  const parts: string[] = []; let cur = ''
  for (const line of text.split('\n')) { if ((cur + '\n' + line).length > 2800 && cur) { parts.push(cur); cur = '*(sambungan)*\n' + line } else cur = cur ? `${cur}\n${line}` : line }
  if (cur) parts.push(cur)
  let last: OpsQueueResult = 'skipped'
  for (const p of parts) { last = await queueOpsAlert('wholesale', p, opts); if (last === 'disabled' || last === 'error') return last }
  return last
}

export async function notifyWholesalePrices(sb: SB, changes: WholesalePriceChange[], source: 'buah' | 'kurma', note?: string | null): Promise<OpsQueueResult> {
  if (!changes.length) return 'skipped'
  return queueLong(wholesalePriceText(changes, source, await loadWholesaleList(sb).catch(() => []), note))
}
export async function notifyWholesaleNew(sb: SB, items: { name: string; variant: string; price: number }[]): Promise<OpsQueueResult> {
  if (!items.length) return 'skipped'
  return queueLong(wholesaleNewText(items, await loadWholesaleList(sb).catch(() => [])))
}
export async function notifyWholesaleList(sb: SB): Promise<{ result: OpsQueueResult; count: number; preview: string }> {
  const full = await loadWholesaleList(sb)
  const text = wholesaleListText(full)
  return { result: full.length ? await queueLong(text) : 'skipped', count: full.length, preview: text }
}
export const notifyWholesaleStock = (productId: string, name: string, variant: string | null, hidden: boolean): Promise<OpsQueueResult> =>
  queueOpsAlert('wholesale', wholesaleStockText(name, variant, hidden), { dedupeKey: `stock:${productId}:${hidden ? 'habis' : 'ada'}`, repeatMs: 60_000 })
