// Pemuat data Stok Buah (jenis, alias, peta produk, tetapan). Semua pulang null bila migration 177 belum ada.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AliasKind, FruitType, FruitAlias, ProductMapRow } from './types'
import { isMissing } from './types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SB = SupabaseClient<any, any, any>

export async function loadFruitTypes(sb: SB, opts: { activeOnly?: boolean } = {}): Promise<FruitType[] | null> {
  let q = sb.from('fruit_types').select('id, key, label, base_unit, kg_per_piece, match_regex, sort, is_active').order('sort')
  if (opts.activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q
  if (error) { if (isMissing(error)) return null; throw new Error(error.message) }
  return (data ?? []).map(r => ({ ...r, kg_per_piece: r.kg_per_piece == null ? null : Number(r.kg_per_piece), sort: Number(r.sort) })) as FruitType[]
}

export type AliasMap = Map<AliasKind, Map<string, string | null>>
export async function loadAliases(sb: SB): Promise<AliasMap> {
  const out: AliasMap = new Map()
  const { data, error } = await sb.from('fruit_aliases').select('kind, name_lc, fruit_type_id')
  if (error) return out
  for (const a of (data ?? []) as FruitAlias[]) {
    if (!out.has(a.kind)) out.set(a.kind, new Map())
    out.get(a.kind)!.set(a.name_lc, a.fruit_type_id)
  }
  return out
}
export const aliasKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
/** undefined = tiada alias; null = alias "abaikan"; string = fruit_type_id */
export function aliasLookup(aliases: AliasMap, kind: AliasKind, name: string): string | null | undefined {
  return aliases.get(kind)?.get(aliasKey(name))
}

export const mapKey = (productId: string, variantId: string | null | undefined) => `${productId}:${variantId ?? ''}`
export async function loadProductMap(sb: SB): Promise<Map<string, ProductMapRow>> {
  const out = new Map<string, ProductMapRow>()
  const { data, error } = await sb.from('fruit_product_map').select('id, product_id, variant_id, fruit_type_id, qty_per_unit, unit, source, note')
  if (error) return out
  for (const r of (data ?? []) as ProductMapRow[]) out.set(mapKey(r.product_id, r.variant_id), { ...r, qty_per_unit: Number(r.qty_per_unit) })
  return out
}
/** Peta untuk satu baris jualan: varian dahulu, jatuh ke peta peringkat produk. */
export function resolveMap(map: Map<string, ProductMapRow>, productId: string | null, variantId: string | null): ProductMapRow | null {
  if (!productId) return null
  return map.get(mapKey(productId, variantId)) ?? (variantId ? map.get(mapKey(productId, null)) ?? null : null)
}

export async function getSetting(sb: SB, key: string): Promise<string | null> {
  const { data } = await sb.from('app_settings').select('value').eq('key', key).maybeSingle()
  return data?.value == null ? null : String(data.value)
}
export async function setSetting(sb: SB, key: string, value: string): Promise<void> {
  await sb.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
}
export async function getStartDay(sb: SB): Promise<string> {
  const v = await getSetting(sb, 'fruit_stock_start_day')
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toISOString().slice(0, 10)
}
