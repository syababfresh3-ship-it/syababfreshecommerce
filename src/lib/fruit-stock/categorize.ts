// Padan nama → jenis buah (regex per jenis, disusun ikut `sort`; spesifik dahulu) + cadangan kuantiti per unit jualan.
import type { FruitType, FruitUnit } from './types'

export interface CompiledType { t: FruitType; re: RegExp }
export function compileTypes(types: FruitType[]): CompiledType[] {
  const out: CompiledType[] = []
  for (const t of [...types].sort((a, b) => a.sort - b.sort)) {
    if (!t.match_regex) continue
    try { out.push({ t, re: new RegExp(t.match_regex, 'i') }) } catch { /* regex rosak — abaikan jenis ini */ }
  }
  return out
}
/** fruit_type_id untuk satu nama, atau null bila tiada padanan. */
export function categorize(name: string | null | undefined, compiled: CompiledType[]): string | null {
  const n = (name ?? '').trim()
  if (!n) return null
  for (const c of compiled) if (c.re.test(n)) return c.t.id
  return null
}

export interface QtySuggestion { qty: number; unit: FruitUnit; how: 'name' | 'product_unit' | 'weight' }
/**
 * Kuantiti buah setiap unit jualan dari nama varian/produk: "2KG" → 2 kg, "500G" → 0.5 kg, "6 Biji" → 6 biji.
 * `weight_grams` hanya sandaran (banyak placeholder 100 g — lihat memori pricing cron). Null = perlu manual.
 */
export function suggestQty(productName: string, variantName: string | null, productUnit: string | null, weightGrams: number | null): QtySuggestion | null {
  const texts = [variantName ?? '', productName]
  for (const s of texts) {
    if (!s) continue
    let m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|kilo)\b\s*(?:[x×]\s*(\d+))?/i)
    if (m) return { qty: parseFloat(m[1].replace(',', '.')) * (m[2] ? parseInt(m[2], 10) : 1), unit: 'kg', how: 'name' }
    m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gram|gm)\b\s*(?:[x×]\s*(\d+))?/i)
    if (m) return { qty: (parseFloat(m[1].replace(',', '.')) / 1000) * (m[2] ? parseInt(m[2], 10) : 1), unit: 'kg', how: 'name' }   // "2 Pek (800g x 2)" → 1.6 kg
    m = s.match(/(\d+)\s*(?:biji|bj|pcs|pc|pieces|pkt\s*\(\s*\d+\s*biji)/i)
    if (m) return { qty: parseInt(m[1], 10), unit: 'biji', how: 'name' }
  }
  for (const s of texts) {   // pek/pack tanpa berat → unit pek (178): "3 pack", "1 Pek", "2 Pack"
    const m = s.match(/(\d+)\s*(?:pack|pek|pkt|packet)s?\b/i)
    if (m) return { qty: parseInt(m[1], 10), unit: 'pek', how: 'name' }
  }
  if (!variantName && (productUnit ?? '').toLowerCase() === 'kg') return { qty: 1, unit: 'kg', how: 'product_unit' }
  if (weightGrams && weightGrams > 0 && weightGrams !== 100) return { qty: weightGrams / 1000, unit: 'kg', how: 'weight' }
  return null
}

/** Nama produk yang bukan stok buah segar (jus, kacang, gula-gula, potongan campuran) → cadangan 'abaikan'. */
export const IGNORE_RE = /\bjus\b|juice|gula-?gula|candy|kacang|cashew|almond|pistachio|walnut|badam|serunding|coklat|chocolate|mixed\s*fruit|fresh-?cut|cubits|kotak\s*buah|fruit\s*box|hamper|gift\s*(box|set)|kotak\s*hadiah|voucher|baucar|delivery|penghantaran|packaging|box\s*only/i
export const isIgnoredName = (name: string) => IGNORE_RE.test(name)
