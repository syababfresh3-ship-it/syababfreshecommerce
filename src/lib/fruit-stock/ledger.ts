// Baki & snapshot Stok Buah. Baki = kiraan terakhir (baki PAGI hari kiraan) + pergerakan dengan day >= hari kiraan.
// Penukaran ke unit asas buah dibuat di sini: unit lain ditukar bila kg_per_piece diketahui, jika tidak dipapar
// berasingan sebagai "tak ditukar" — bukan dianggap 0 (konvensyen sama dengan lejar manage).
import type { SB } from './data'
import { loadFruitTypes } from './data'
import { addDays, isMissing, mytDay, OUT_KINDS, r3, type FruitType, type FruitUnit, type MovementKind, type Qty3 } from './types'

export interface Conv { base: number; unconvKg: number; unconvPcs: number; unconvPacks: number }
export function toBase(q: Qty3, unit: FruitUnit, kgPerPiece: number | null): Conv {
  const ratio = kgPerPiece && kgPerPiece > 0 ? kgPerPiece : null
  if (unit === 'kg') return { base: q.kg + (ratio ? q.pcs * ratio : 0), unconvKg: 0, unconvPcs: ratio ? 0 : q.pcs, unconvPacks: q.packs }
  return { base: q.pcs + (ratio ? q.kg / ratio : 0), unconvKg: ratio ? 0 : q.kg, unconvPcs: 0, unconvPacks: q.packs }
}
const q3 = (kg: unknown, pcs: unknown, packs: unknown): Qty3 => ({ kg: Number(kg) || 0, pcs: Number(pcs) || 0, packs: Number(packs) || 0 })

export interface BalanceRow {
  fruit: FruitType
  count: { day: string; qty: number; unit: FruitUnit; pic: string | null; qtyBase: number | null } | null
  balance: number | null                 // null = tiada kiraan garis dasar
  inQty: number; outQty: number; adjQty: number
  unconv: { kg: number; pcs: number; packs: number }
  avgOut7: number; coverDays: number | null
  yesterday: Record<'web' | 'lp' | 'pos' | 'manage' | 'waste', number>
  in7: number
}

export async function loadBalances(sb: SB): Promise<{ rows: BalanceRow[]; today: string; yesterday: string } | null> {
  const bal = await sb.from('fruit_stock_balance').select('*')
  if (bal.error) { if (isMissing(bal.error)) return null; throw new Error(bal.error.message) }
  const today = mytDay(), yesterday = addDays(today, -1), weekAgo = addDays(today, -7)
  const mv = await sb.from('fruit_stock_movements').select('fruit_type_id, day, kind, qty_kg, qty_pcs, qty_packs').gte('day', weekAgo)
  const recent = (mv.data ?? []) as { fruit_type_id: string; day: string; kind: MovementKind; qty_kg: unknown; qty_pcs: unknown; qty_packs: unknown }[]

  const rows: BalanceRow[] = []
  for (const r of bal.data as Record<string, unknown>[]) {
    const fruit: FruitType = { id: String(r.fruit_type_id), key: String(r.key), label: String(r.label), base_unit: r.base_unit as FruitUnit, kg_per_piece: r.kg_per_piece == null ? null : Number(r.kg_per_piece), match_regex: null, sort: Number(r.sort), is_active: !!r.is_active }
    const unit = fruit.base_unit, ratio = fruit.kg_per_piece
    const inC = toBase(q3(r.in_kg, r.in_pcs, r.in_packs), unit, ratio)
    const outC = toBase(q3(r.out_kg, r.out_pcs, r.out_packs), unit, ratio)
    const adjC = toBase(q3(r.adj_kg, r.adj_pcs, 0), unit, ratio)
    let count: BalanceRow['count'] = null
    if (r.count_day) {
      const cq = Number(r.count_qty) || 0, cu = r.count_unit as FruitUnit
      const qtyBase = cu === unit ? cq : ratio ? (unit === 'kg' ? cq * ratio : cq / ratio) : null
      count = { day: String(r.count_day), qty: cq, unit: cu, pic: (r.count_pic as string | null) ?? null, qtyBase }
    }
    const balance = count && count.qtyBase != null ? r3(count.qtyBase + inC.base - outC.base + adjC.base) : null
    const mine = recent.filter(m => m.fruit_type_id === fruit.id)
    const baseOf = (m: typeof mine[number]) => toBase(q3(m.qty_kg, m.qty_pcs, m.qty_packs), unit, ratio).base
    const out7 = mine.filter(m => OUT_KINDS.includes(m.kind) && m.day >= weekAgo && m.day < today).reduce((s, m) => s + baseOf(m), 0)
    const in7 = mine.filter(m => m.kind === 'in_hermes' && m.day >= weekAgo).reduce((s, m) => s + baseOf(m), 0)
    const avgOut7 = r3(out7 / 7)
    const y = { web: 0, lp: 0, pos: 0, manage: 0, waste: 0 }
    for (const m of mine) if (m.day === yesterday) {
      const b = baseOf(m)
      if (m.kind === 'out_web') y.web += b; else if (m.kind === 'out_lp') y.lp += b; else if (m.kind === 'out_pos') y.pos += b
      else if (m.kind === 'out_manage') y.manage += b; else if (m.kind === 'waste') y.waste += b
    }
    rows.push({
      fruit, count, balance, inQty: r3(inC.base), outQty: r3(outC.base), adjQty: r3(adjC.base),
      unconv: { kg: r3(inC.unconvKg - outC.unconvKg), pcs: r3(inC.unconvPcs - outC.unconvPcs), packs: r3(inC.unconvPacks - outC.unconvPacks) },
      avgOut7, coverDays: balance != null && balance > 0 && avgOut7 > 0 ? Math.round((balance / avgOut7) * 10) / 10 : null,
      yesterday: { web: r3(y.web), lp: r3(y.lp), pos: r3(y.pos), manage: r3(y.manage), waste: r3(y.waste) }, in7: r3(in7),
    })
  }
  rows.sort((a, b) => Number(b.fruit.is_active) - Number(a.fruit.is_active) || (a.coverDays ?? 1e9) - (b.coverDays ?? 1e9) || a.fruit.sort - b.fruit.sort)
  return { rows, today, yesterday }
}

/** Snapshot harian fruit_stock_days untuk `days` (sejarah & laporan pantas). Dikira dari kiraan + pergerakan. */
export async function snapshotDays(sb: SB, days: string[]): Promise<number | null> {
  if (!days.length) return 0
  const types = await loadFruitTypes(sb)
  if (!types) return null
  const sorted = [...days].sort(); const minDay = sorted[0], maxDay = sorted[sorted.length - 1]
  const counts = await sb.from('fruit_stock_counts').select('fruit_type_id, day, qty, unit, created_at').lte('day', maxDay).order('day', { ascending: false }).order('created_at', { ascending: false })
  if (counts.error) { if (isMissing(counts.error)) return null; throw new Error(counts.error.message) }
  const countRows = (counts.data ?? []) as { fruit_type_id: string; day: string; qty: unknown; unit: FruitUnit }[]
  // Had bawah pergerakan: hari kiraan terawal yang masih relevan, atau 7 hari sebelum minDay
  let lower = addDays(minDay, -7)
  for (const t of types) { const c = countRows.find(c => c.fruit_type_id === t.id && c.day <= maxDay); if (c && c.day < lower) lower = c.day }
  const mv = await sb.from('fruit_stock_movements').select('fruit_type_id, day, kind, qty_kg, qty_pcs, qty_packs').gte('day', lower).lte('day', maxDay)
  if (mv.error) throw new Error(mv.error.message)
  const moves = (mv.data ?? []) as { fruit_type_id: string; day: string; kind: MovementKind; qty_kg: unknown; qty_pcs: unknown; qty_packs: unknown }[]

  const upserts: Record<string, unknown>[] = []
  for (const t of types) {
    const unit = t.base_unit, ratio = t.kg_per_piece
    const mine = moves.filter(m => m.fruit_type_id === t.id)
    const conv = (m: typeof mine[number]) => toBase(q3(m.qty_kg, m.qty_pcs, m.qty_packs), unit, ratio)
    const net = (m: typeof mine[number]) => { const c = conv(m); return m.kind === 'in_hermes' || m.kind === 'adjust' ? c.base : -c.base }
    for (const day of sorted) {
      const c = countRows.find(c => c.fruit_type_id === t.id && c.day <= day)
      const countBase = c ? (c.unit === unit ? Number(c.qty) || 0 : ratio ? (unit === 'kg' ? (Number(c.qty) || 0) * ratio : (Number(c.qty) || 0) / ratio) : null) : null
      const flows = { in_qty: 0, out_web: 0, out_lp: 0, out_pos: 0, out_manage: 0, waste: 0, adjust: 0, unconv_pcs: 0, unconv_packs: 0 }
      let dayNet = 0
      for (const m of mine) if (m.day === day) {
        const cv = conv(m); dayNet += net(m)
        if (m.kind === 'in_hermes') flows.in_qty += cv.base; else if (m.kind === 'adjust') flows.adjust += cv.base
        else flows[m.kind] += cv.base
        flows.unconv_pcs += (m.kind === 'in_hermes' ? 1 : -1) * cv.unconvPcs; flows.unconv_packs += (m.kind === 'in_hermes' ? 1 : -1) * cv.unconvPacks
      }
      let closing: number | null = null, opening: number | null = null
      if (c && countBase != null) {
        closing = countBase + mine.filter(m => m.day >= c.day && m.day <= day).reduce((s, m) => s + net(m), 0)
        opening = closing - dayNet
      }
      const out7 = mine.filter(m => OUT_KINDS.includes(m.kind) && m.day > addDays(day, -7) && m.day <= day).reduce((s, m) => s + conv(m).base, 0) / 7
      upserts.push({
        day, fruit_type_id: t.id, unit, opening: opening == null ? null : r3(opening), closing: closing == null ? null : r3(closing),
        in_qty: r3(flows.in_qty), out_web: r3(flows.out_web), out_lp: r3(flows.out_lp), out_pos: r3(flows.out_pos), out_manage: r3(flows.out_manage),
        waste: r3(flows.waste), adjust: r3(flows.adjust), unconv_pcs: r3(flows.unconv_pcs), unconv_packs: r3(flows.unconv_packs),
        cover_days: closing != null && closing > 0 && out7 > 0 ? Math.round((closing / out7) * 10) / 10 : null, computed_at: new Date().toISOString(),
      })
    }
  }
  for (let i = 0; i < upserts.length; i += 300) {
    const { error } = await sb.from('fruit_stock_days').upsert(upserts.slice(i, i + 300), { onConflict: 'day,fruit_type_id' })
    if (error) throw new Error(`fruit_stock_days: ${error.message}`)
  }
  return upserts.length
}
