// Masuk stok dari sheet Hermes (log invois pembekal) → fruit_stock_movements kind in_hermes.
// Idempoten: dedupe_key `hermes:<row.key>` (kunci baris sama dengan cron amaran). Hanya baris >= fruit_stock_start_day.
import type { HermesRow } from '@/lib/hermes-sheet'
import type { SB } from './data'
import { aliasLookup, getStartDay, loadAliases, loadFruitTypes, setSetting, type AliasMap } from './data'
import { categorize, compileTypes, type CompiledType } from './categorize'
import { parseSheetDay, r3, zeroQty, type Qty3 } from './types'

export interface HermesResolved { row: HermesRow; day: string | null; fruitTypeId: string | null | undefined; qty: Qty3 }

/** fruit_type_id: string = jumpa; null = alias "abaikan"; undefined = tak terpeta. */
export function resolveHermesRow(row: HermesRow, compiled: CompiledType[], aliases: AliasMap): HermesResolved {
  let fruit: string | null | undefined = aliasLookup(aliases, 'hermes_item', row.item)
  if (fruit === undefined) fruit = aliasLookup(aliases, 'hermes_category', row.category)
  if (fruit === undefined) fruit = categorize(row.item, compiled) ?? categorize(row.category, compiled) ?? undefined
  const qty = zeroQty()
  if (row.perUnitKind === 'kg') {
    if (row.perUnit > 0) qty.kg = row.qty * row.perUnit            // qty ctn × kg/ctn
    else if (/kg/i.test(row.unit)) qty.kg = row.qty                 // qty sudah dalam kg
    else qty.packs = row.qty                                        // ctn tanpa berat
  } else if (row.perUnitKind === 'biji') {
    qty.pcs = row.perUnit > 0 ? row.qty * row.perUnit : row.qty     // qty ctn × biji/ctn, atau qty biji
  } else {
    qty.packs = row.perUnit > 0 ? row.qty * row.perUnit : row.qty   // qty ctn × pek/ctn, atau qty pek — berat tidak diketahui
  }
  return { row, day: parseSheetDay(row.invoiceDate) ?? parseSheetDay(row.logAt), fruitTypeId: fruit, qty: { kg: r3(qty.kg), pcs: r3(qty.pcs), packs: r3(qty.packs) } }
}

export interface HermesInResult { attempted: number; skippedOld: number; ignored: number; unmapped: { item: string; category: string; count: number; last: string }[] }

/** Tulis baris Hermes ke lejar (upsert abaikan pendua). Senarai item tak terpeta disimpan di app_settings untuk tab Pemetaan. */
export async function recordHermesIn(sb: SB, rows: HermesRow[], opts: { startDay?: string; persistUnmapped?: boolean } = {}): Promise<HermesInResult | null> {
  const types = await loadFruitTypes(sb)
  if (!types) return null
  const compiled = compileTypes(types)
  const aliases = await loadAliases(sb)
  const startDay = opts.startDay ?? await getStartDay(sb)
  const out: HermesInResult = { attempted: 0, skippedOld: 0, ignored: 0, unmapped: [] }
  const unmapped = new Map<string, { item: string; category: string; count: number; last: string }>()
  const batch: Record<string, unknown>[] = []
  for (const row of rows) {
    const r = resolveHermesRow(row, compiled, aliases)
    if (!r.day || r.day < startDay) { out.skippedOld++; continue }
    if (r.fruitTypeId === null) { out.ignored++; continue }
    if (r.fruitTypeId === undefined) {
      const k = `${row.item.toLowerCase()}|${row.category.toLowerCase()}`
      const u = unmapped.get(k) ?? { item: row.item, category: row.category, count: 0, last: r.day }
      u.count++; if (r.day > u.last) u.last = r.day
      unmapped.set(k, u); continue
    }
    batch.push({
      day: r.day, fruit_type_id: r.fruitTypeId, kind: 'in_hermes', qty_kg: r.qty.kg, qty_pcs: r.qty.pcs, qty_packs: r.qty.packs,
      ref_kind: 'hermes', ref_id: row.invoiceNo || row.key, dedupe_key: `hermes:${row.key}`,
      meta: { company: row.company, invoice_no: row.invoiceNo, item: row.item, category: row.category, qty: row.qty, unit: row.unit, per_unit: row.perUnit, per_unit_kind: row.perUnitKind, cost_per: row.costPer, total: row.total },
    })
  }
  for (let i = 0; i < batch.length; i += 200) {
    const { error } = await sb.from('fruit_stock_movements').upsert(batch.slice(i, i + 200), { onConflict: 'dedupe_key', ignoreDuplicates: true })
    if (error) throw new Error(`fruit_stock_movements upsert: ${error.message}`)
    out.attempted += Math.min(200, batch.length - i)
  }
  out.unmapped = [...unmapped.values()].sort((a, b) => b.count - a.count)
  if (opts.persistUnmapped !== false) await setSetting(sb, 'fruit_stock_unmapped_hermes', JSON.stringify({ updated_at: new Date().toISOString(), items: out.unmapped.slice(0, 200) }))
  return out
}
