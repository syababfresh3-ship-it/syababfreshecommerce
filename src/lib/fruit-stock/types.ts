// Stok Buah (migration 177, docs/plan-stok-buah.md) — jenis & pemalar dikongsi.
export type FruitUnit = 'kg' | 'biji' | 'pek'   // 178: tiga unit dijejak berasingan, tiada penukaran
export const FRUIT_UNITS: FruitUnit[] = ['kg', 'biji', 'pek']
export const isFruitUnit = (v: unknown): v is FruitUnit => v === 'kg' || v === 'biji' || v === 'pek'
export type MovementKind = 'in_hermes' | 'out_web' | 'out_lp' | 'out_pos' | 'out_manage' | 'waste' | 'adjust'
export type MapSource = 'auto' | 'manual' | 'ignored'
export type AliasKind = 'hermes_item' | 'hermes_category' | 'manage_category' | 'product_name'

export interface FruitType {
  id: string; key: string; label: string; base_unit: FruitUnit; kg_per_piece: number | null
  match_regex: string | null; sort: number; is_active: boolean
}
export interface FruitAlias { kind: AliasKind; name_lc: string; fruit_type_id: string | null }
export interface ProductMapRow {
  id: string; product_id: string; variant_id: string | null; fruit_type_id: string | null
  qty_per_unit: number; unit: FruitUnit; source: MapSource; note: string | null
}
/** Kuantiti dalam tiga lajur — disimpan asal, ditukar ke unit asas semasa baca. */
export interface Qty3 { kg: number; pcs: number; packs: number }
export const zeroQty = (): Qty3 => ({ kg: 0, pcs: 0, packs: 0 })
export const addQty = (a: Qty3, b: Qty3): Qty3 => ({ kg: a.kg + b.kg, pcs: a.pcs + b.pcs, packs: a.packs + b.packs })
export const qtyOf = (q: Qty3, unit: FruitUnit): number => unit === 'kg' ? q.kg : unit === 'biji' ? q.pcs : q.packs
export const UNIT_LABEL: Record<FruitUnit, string> = { kg: 'kg', biji: 'biji', pek: 'pek' }

export const OUT_KINDS: MovementKind[] = ['out_web', 'out_lp', 'out_pos', 'out_manage', 'waste']
export const KIND_LABEL: Record<MovementKind, string> = {
  in_hermes: 'Masuk (Hermes)', out_web: 'Keluar web', out_lp: 'Keluar LP / Quick Order', out_pos: 'Keluar POS / DO',
  out_manage: 'Keluar manage (TikTok/Shopee)', waste: 'Rosak / buang', adjust: 'Pelarasan',
}

/** Kod ralat PostgREST/Postgres bila jadual/lajur belum wujud (migration 177 belum dijalankan). */
export const FRUIT_MISSING = new Set(['42703', '42883', '42P01', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'])
export const isMissing = (e: { code?: string | null } | null | undefined): boolean => !!e && FRUIT_MISSING.has(e.code ?? '')

// ── Tarikh MYT (UTC+8 tetap, Malaysia tiada DST) ──────────────────────────────
const MYT_MS = 8 * 3600_000
export function mytDay(d: Date | string | number = Date.now()): string {
  const t = typeof d === 'string' ? Date.parse(d) : typeof d === 'number' ? d : d.getTime()
  return new Date(t + MYT_MS).toISOString().slice(0, 10)
}
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}
/** Julat UTC ISO untuk satu hari MYT: [00:00 +08:00, 00:00 +08:00 esok). */
export function dayRange(day: string): { from: string; to: string } {
  return { from: new Date(Date.parse(`${day}T00:00:00+08:00`)).toISOString(), to: new Date(Date.parse(`${addDays(day, 1)}T00:00:00+08:00`)).toISOString() }
}
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
/** Tarikh dari teks sheet: '2026-12-01', '2026-12-01 09:10', '1/12/2026', '01-12-2026' → 'YYYY-MM-DD' | null. */
export function parseSheetDay(s: string | null | undefined): string | null {
  const t = (s ?? '').trim()
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = t.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000
