// Pemetaan produk/varian shop → jenis buah + kuantiti setiap unit jualan. Cadangan auto dari nama (regex jenis buah +
// "2KG"/"6 Biji"); admin sahkan sekali. `ignored` = bukan buah (kurma, kacang) — keluar dari senarai "belum dipetakan".
import type { SB } from './data'
import { aliasLookup, loadAliases, loadFruitTypes, loadProductMap, mapKey } from './data'
import { categorize, compileTypes, isIgnoredName, suggestQty } from './categorize'
import { isMissing, type FruitType, type FruitUnit, type MapSource, type ProductMapRow } from './types'

export interface MapCandidate {
  product_id: string; variant_id: string | null; product_name: string; variant_name: string | null
  product_unit: string | null; weight_grams: number | null; show_in_storefront: boolean
  map: ProductMapRow | null
  suggestion: { fruit_type_id: string | null; qty: number | null; unit: FruitUnit | null; how: string | null; ignore: boolean }
}

export async function loadMappingState(sb: SB): Promise<{ items: MapCandidate[]; types: FruitType[] } | null> {
  const types = await loadFruitTypes(sb)
  if (!types) return null
  const [map, aliases] = await Promise.all([loadProductMap(sb), loadAliases(sb)])
  const compiled = compileTypes(types)
  const { data, error } = await sb.from('products')
    .select('id, name, unit, is_active, show_in_storefront, product_variants(id, name, weight_grams, is_active, deleted_at)')
    .eq('is_active', true).order('name')
  if (error) { if (isMissing(error)) return null; throw new Error(error.message) }
  const items: MapCandidate[] = []
  for (const p of (data ?? []) as { id: string; name: string; unit: string | null; show_in_storefront: boolean | null; product_variants: { id: string; name: string; weight_grams: number | null; is_active: boolean; deleted_at: string | null }[] | null }[]) {
    const variants = (p.product_variants ?? []).filter(v => !v.deleted_at && v.is_active)
    const fruitByAlias = aliasLookup(aliases, 'product_name', p.name)
    const fruitId = fruitByAlias !== undefined ? fruitByAlias : categorize(p.name, compiled)
    const push = (v: { id: string; name: string; weight_grams: number | null } | null) => {
      const s = suggestQty(p.name, v?.name ?? null, p.unit, v?.weight_grams ?? null)
      items.push({
        product_id: p.id, variant_id: v?.id ?? null, product_name: p.name, variant_name: v?.name ?? null, product_unit: p.unit,
        weight_grams: v?.weight_grams ?? null, show_in_storefront: p.show_in_storefront !== false,
        map: map.get(mapKey(p.id, v?.id ?? null)) ?? null,
        suggestion: { fruit_type_id: fruitId ?? null, qty: s?.qty ?? null, unit: s?.unit ?? null, how: s?.how ?? null, ignore: fruitByAlias === null || isIgnoredName(`${p.name} ${v?.name ?? ''}`) },
      })
    }
    if (variants.length) variants.forEach(v => push(v)); else push(null)
  }
  return { items, types }
}

export interface MapInput { product_id: string; variant_id: string | null; fruit_type_id: string | null; qty_per_unit: number; unit: FruitUnit; source: MapSource; note?: string | null }

export async function upsertProductMap(sb: SB, input: MapInput, userId: string | null): Promise<void> {
  let q = sb.from('fruit_product_map').select('id').eq('product_id', input.product_id)
  q = input.variant_id ? q.eq('variant_id', input.variant_id) : q.is('variant_id', null)
  const { data: existing, error } = await q.maybeSingle()
  if (error) throw new Error(error.message)
  const row = { product_id: input.product_id, variant_id: input.variant_id, fruit_type_id: input.source === 'ignored' ? null : input.fruit_type_id, qty_per_unit: input.qty_per_unit, unit: input.unit, source: input.source, note: input.note ?? null, updated_by: userId, updated_at: new Date().toISOString() }
  const res = existing ? await sb.from('fruit_product_map').update(row).eq('id', existing.id) : await sb.from('fruit_product_map').insert(row)
  if (res.error) throw new Error(res.error.message)
}

/** Terima semua cadangan lengkap (jenis buah + kuantiti) untuk item yang belum dipetakan. */
export async function acceptSuggestions(sb: SB, userId: string | null): Promise<{ inserted: number; skipped: number } | null> {
  const state = await loadMappingState(sb)
  if (!state) return null
  const rows: Record<string, unknown>[] = []
  let skipped = 0
  for (const it of state.items) {
    if (it.map) continue
    const s = it.suggestion
    if (s.ignore) { rows.push({ product_id: it.product_id, variant_id: it.variant_id, fruit_type_id: null, qty_per_unit: 0, unit: 'kg', source: 'ignored', note: 'cadangan: bukan buah segar', updated_by: userId }); continue }
    if (!s.fruit_type_id || s.qty == null || !s.unit) { skipped++; continue }
    rows.push({ product_id: it.product_id, variant_id: it.variant_id, fruit_type_id: s.fruit_type_id, qty_per_unit: s.qty, unit: s.unit, source: 'auto', note: `cadangan: ${s.how}`, updated_by: userId })
  }
  if (rows.length) { const { error } = await sb.from('fruit_product_map').insert(rows); if (error) throw new Error(error.message) }
  return { inserted: rows.length, skipped }
}
