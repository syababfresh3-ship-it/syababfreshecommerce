// Baki & snapshot Stok Buah — SETIAP UNIT BERASINGAN (178, pemilik 3 Dis 2026): kg ikut kg, biji ikut biji, pek ikut pek, tiada
// penukaran. Baki unit = kiraan terakhir UNIT itu (baki PAGI hari kiraan) + pergerakan unit itu dengan day >= hari kiraan.
// Buah boleh ada beberapa baris unit (cth Oren: mandarin kg + sweet orange biji). `base_unit` = unit utama untuk susunan sahaja.
import type { SB } from './data'
import { loadFruitTypes } from './data'
import { addDays, isMissing, mytDay, OUT_KINDS, qtyOf, r3, FRUIT_UNITS, type FruitType, type FruitUnit, type MovementKind, type Qty3 } from './types'

export interface UnitBalance {
  unit: FruitUnit
  count: { day: string; qty: number; pic: string | null } | null
  balance: number | null                 // null = tiada kiraan untuk unit ini
  inQty: number; outQty: number; adjQty: number; moves: number
  avgOut7: number; coverDays: number | null
  yesterday: Record<'web' | 'lp' | 'pos' | 'manage' | 'waste', number>
  in7: number
  waste7: number                         // rosak 7 hari (manage + manual)
  needCount: boolean                     // ada pergerakan tapi tiada kiraan
}
export interface BalanceRow { fruit: FruitType; units: UnitBalance[]; needCount: boolean; minCover: number | null; active: boolean }

type MoveRow = { fruit_type_id: string; day: string; kind: MovementKind; qty_kg: unknown; qty_pcs: unknown; qty_packs: unknown }
const q3 = (m: MoveRow): Qty3 => ({ kg: Number(m.qty_kg) || 0, pcs: Number(m.qty_pcs) || 0, packs: Number(m.qty_packs) || 0 })

export async function loadBalances(sb: SB): Promise<{ rows: BalanceRow[]; today: string; yesterday: string } | null> {
  const bal = await sb.from('fruit_stock_balance').select('*')
  if (bal.error) { if (isMissing(bal.error)) return null; throw new Error(bal.error.message) }
  const viewRows = (bal.data ?? []) as Record<string, unknown>[]
  if (viewRows.length && !('unit' in viewRows[0])) throw new Error('Migration 178 (stok ikut unit) belum dijalankan — jalankan supabase/178_fruit_stock_multi_unit.sql')
  const today = mytDay(), yesterday = addDays(today, -1), weekAgo = addDays(today, -7)
  const mv = await sb.from('fruit_stock_movements').select('fruit_type_id, day, kind, qty_kg, qty_pcs, qty_packs').gte('day', weekAgo)
  const recent = (mv.data ?? []) as MoveRow[]

  const byFruit = new Map<string, { fruit: FruitType; units: UnitBalance[] }>()
  for (const r of viewRows) {
    const id = String(r.fruit_type_id)
    if (!byFruit.has(id)) byFruit.set(id, { fruit: { id, key: String(r.key), label: String(r.label), base_unit: r.base_unit as FruitUnit, kg_per_piece: r.kg_per_piece == null ? null : Number(r.kg_per_piece), match_regex: null, sort: Number(r.sort), is_active: !!r.is_active }, units: [] })
    const unit = r.unit as FruitUnit
    const inQty = Number(r.in_qty) || 0, outQty = Number(r.out_qty) || 0, adjQty = Number(r.adj_qty) || 0, moves = Number(r.moves) || 0
    const count = r.count_day ? { day: String(r.count_day), qty: Number(r.count_qty) || 0, pic: (r.count_pic as string | null) ?? null } : null
    const balance = count ? r3(count.qty + inQty - outQty + adjQty) : null
    const mine = recent.filter(m => m.fruit_type_id === id)
    const v = (m: MoveRow) => qtyOf(q3(m), unit)
    const out7 = mine.filter(m => OUT_KINDS.includes(m.kind) && m.day >= weekAgo && m.day < today).reduce((s, m) => s + v(m), 0)
    const in7 = mine.filter(m => m.kind === 'in_hermes' && m.day >= weekAgo).reduce((s, m) => s + v(m), 0)
    const waste7 = mine.filter(m => m.kind === 'waste' && m.day >= weekAgo).reduce((s, m) => s + v(m), 0)
    const avgOut7 = r3(out7 / 7)
    const y = { web: 0, lp: 0, pos: 0, manage: 0, waste: 0 }
    for (const m of mine) if (m.day === yesterday) {
      const b = v(m)
      if (m.kind === 'out_web') y.web += b; else if (m.kind === 'out_lp') y.lp += b; else if (m.kind === 'out_pos') y.pos += b
      else if (m.kind === 'out_manage') y.manage += b; else if (m.kind === 'waste') y.waste += b
    }
    byFruit.get(id)!.units.push({
      unit, count, balance, inQty: r3(inQty), outQty: r3(outQty), adjQty: r3(adjQty), moves, avgOut7,
      coverDays: balance != null && balance > 0 && avgOut7 > 0 ? Math.round((balance / avgOut7) * 10) / 10 : null,
      yesterday: { web: r3(y.web), lp: r3(y.lp), pos: r3(y.pos), manage: r3(y.manage), waste: r3(y.waste) }, in7: r3(in7), waste7: r3(waste7),
      needCount: !count && (moves > 0 || inQty > 0 || outQty > 0),
    })
  }
  const rows: BalanceRow[] = [...byFruit.values()].map(({ fruit, units: all }) => {
    // Unit utama tanpa kiraan/pergerakan hanya ditunjuk bila TIADA unit lain yang hidup (elak baris "— kg" kosong pada Kiwi dsb.)
    const live = all.filter(u => u.count || u.moves > 0)
    const units = live.length ? live : all.filter(u => u.unit === fruit.base_unit)
    units.sort((a, b) => FRUIT_UNITS.indexOf(a.unit) - FRUIT_UNITS.indexOf(b.unit))
    const covers = units.map(u => u.coverDays).filter((c): c is number => c != null)
    return { fruit, units, needCount: units.some(u => u.needCount), minCover: covers.length ? Math.min(...covers) : null, active: fruit.is_active && units.some(u => u.count || u.moves > 0) }
  })
  rows.sort((a, b) => Number(b.fruit.is_active) - Number(a.fruit.is_active) || Number(b.active) - Number(a.active) || (a.minCover ?? 1e9) - (b.minCover ?? 1e9) || a.fruit.sort - b.fruit.sort)
  return { rows, today, yesterday }
}

/** Snapshot harian fruit_stock_days — satu baris setiap (hari, buah, unit). */
export async function snapshotDays(sb: SB, days: string[]): Promise<number | null> {
  if (!days.length) return 0
  const types = await loadFruitTypes(sb)
  if (!types) return null
  const sorted = [...days].sort(); const minDay = sorted[0], maxDay = sorted[sorted.length - 1]
  const counts = await sb.from('fruit_stock_counts').select('fruit_type_id, unit, day, qty, created_at').lte('day', maxDay).order('day', { ascending: false }).order('created_at', { ascending: false })
  if (counts.error) { if (isMissing(counts.error)) return null; throw new Error(counts.error.message) }
  const countRows = (counts.data ?? []) as { fruit_type_id: string; unit: FruitUnit; day: string; qty: unknown }[]
  let lower = addDays(minDay, -7)
  for (const c of countRows) if (c.day < lower) lower = c.day
  const mv = await sb.from('fruit_stock_movements').select('fruit_type_id, day, kind, qty_kg, qty_pcs, qty_packs').gte('day', lower).lte('day', maxDay)
  if (mv.error) throw new Error(mv.error.message)
  const moves = (mv.data ?? []) as MoveRow[]

  const upserts: Record<string, unknown>[] = []
  for (const t of types) {
    const mine = moves.filter(m => m.fruit_type_id === t.id)
    for (const unit of FRUIT_UNITS) {
      const v = (m: MoveRow) => qtyOf(q3(m), unit)
      const net = (m: MoveRow) => (m.kind === 'in_hermes' || m.kind === 'adjust' ? v(m) : -v(m))
      const unitMoves = mine.filter(m => v(m) !== 0)
      const hasCount = countRows.some(c => c.fruit_type_id === t.id && c.unit === unit)
      if (!unitMoves.length && !hasCount) continue   // unit tak dipakai untuk buah ini
      for (const day of sorted) {
        const c = countRows.find(c => c.fruit_type_id === t.id && c.unit === unit && c.day <= day)
        const flows = { in_qty: 0, out_web: 0, out_lp: 0, out_pos: 0, out_manage: 0, waste: 0, adjust: 0 }
        let dayNet = 0
        for (const m of unitMoves) if (m.day === day) {
          dayNet += net(m)
          if (m.kind === 'in_hermes') flows.in_qty += v(m); else if (m.kind === 'adjust') flows.adjust += v(m); else flows[m.kind] += v(m)
        }
        let closing: number | null = null, opening: number | null = null
        if (c) { closing = (Number(c.qty) || 0) + unitMoves.filter(m => m.day >= c.day && m.day <= day).reduce((s, m) => s + net(m), 0); opening = closing - dayNet }
        const out7 = unitMoves.filter(m => OUT_KINDS.includes(m.kind) && m.day > addDays(day, -7) && m.day <= day).reduce((s, m) => s + v(m), 0) / 7
        upserts.push({
          day, fruit_type_id: t.id, unit, opening: opening == null ? null : r3(opening), closing: closing == null ? null : r3(closing),
          in_qty: r3(flows.in_qty), out_web: r3(flows.out_web), out_lp: r3(flows.out_lp), out_pos: r3(flows.out_pos), out_manage: r3(flows.out_manage),
          waste: r3(flows.waste), adjust: r3(flows.adjust), unconv_pcs: 0, unconv_packs: 0,
          cover_days: closing != null && closing > 0 && out7 > 0 ? Math.round((closing / out7) * 10) / 10 : null, computed_at: new Date().toISOString(),
        })
      }
    }
  }
  for (let i = 0; i < upserts.length; i += 300) {
    const { error } = await sb.from('fruit_stock_days').upsert(upserts.slice(i, i + 300), { onConflict: 'day,fruit_type_id,unit' })
    if (error) {
      // 42P10 = tiada kekangan unik (day, fruit, unit) → migration 178 belum dijalankan; jangan gagalkan cron (lejar & WA lain tetap jalan)
      if (error.code === '42P10' || isMissing(error)) { console.warn('[fruit-stock] snapshot dilangkau — migration 178 belum dijalankan:', error.message); return 0 }
      throw new Error(`fruit_stock_days: ${error.message}`)
    }
  }
  return upserts.length
}
