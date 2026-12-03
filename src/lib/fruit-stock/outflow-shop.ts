// Keluar stok dari jualan SHOP sendiri (web `orders`, LP/Quick Order `lp_guest_orders`, POS HQ `pos_sales` + DO keluar HQ
// `pos_transfers`) → fruit_stock_movements out_web | out_lp | out_pos, SATU baris per buah per hari (dedupe `<kind>:<day>:<fruit>`).
// Kira semula = padam baris hari itu & tulis semula → idempoten; cron pagi ulang D-1..D-3 untuk serap pembatalan lewat.
// Jualan web dikira di sini SAHAJA (manage ditapis buang prefix SYB/LP/SF) — keputusan pemilik 2 Dis 2026.
import type { SB } from './data'
import { loadFruitTypes, loadProductMap, resolveMap, setSetting } from './data'
import { categorize, compileTypes, isIgnoredName } from './categorize'
import { addQty, dayRange, isMissing, r3, zeroQty, type MovementKind, type Qty3 } from './types'

interface Line { product_id: string | null; variant_id: string | null; qty: number; unit?: 'pcs' | 'kg' | null; name?: string | null; ref: string }
interface Agg { qty: Qty3; lines: number; refs: Set<string> }
export interface UnmappedSale { product_id: string; variant_id: string | null; name: string; lines: number; qty: number; kinds: string[] }

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v)) || 0

export async function rebuildShopOutflow(sb: SB, days: string[]): Promise<{ days: string[]; rows: number; unmapped: UnmappedSale[] } | null> {
  const map = await loadProductMap(sb)
  const types = await loadFruitTypes(sb)
  if (!types) return null
  const compiled = compileTypes(types)
  const hq = await loadHqOutletIds(sb)
  const unmapped = new Map<string, UnmappedSale>()
  let rows = 0

  for (const day of days) {
    const { from, to } = dayRange(day)
    const perKind: Record<'out_web' | 'out_lp' | 'out_pos', Line[]> = { out_web: [], out_lp: [], out_pos: [] }

    // Web — order tidak batal/refund, ikut hari dibuat (MYT)
    const web = await sb.from('orders').select('id, status, order_items(product_id, variant_id, quantity, product_name)')
      .gte('created_at', from).lt('created_at', to).not('status', 'in', '(cancelled,refunded)')
    if (web.error) throw new Error(`orders: ${web.error.message}`)
    for (const o of (web.data ?? []) as { id: string; order_items: { product_id: string | null; variant_id: string | null; quantity: number; product_name: string | null }[] | null }[])
      for (const it of o.order_items ?? []) perKind.out_web.push({ product_id: it.product_id, variant_id: it.variant_id, qty: num(it.quantity), name: it.product_name, ref: o.id })

    // LP / Quick Order / guest — items JSON (product_id, variant_id, quantity)
    const lp = await sb.from('lp_guest_orders').select('id, status, items').gte('created_at', from).lt('created_at', to).neq('status', 'cancelled')
    if (lp.error) throw new Error(`lp_guest_orders: ${lp.error.message}`)
    for (const o of (lp.data ?? []) as { id: string; items: unknown }[]) {
      const items = Array.isArray(o.items) ? o.items as { product_id?: string; variant_id?: string | null; quantity?: number; product_name?: string; name?: string }[] : []
      for (const it of items) if (it?.product_id) perKind.out_lp.push({ product_id: it.product_id, variant_id: it.variant_id ?? null, qty: num(it.quantity), name: it.product_name ?? it.name ?? null, ref: o.id })
    }

    // POS — jualan HQ sahaja (outlet HQ / tiada outlet); outlet lain dah ditolak semasa DO keluar
    const posLines = await loadPosLines(sb, from, to, hq)
    perKind.out_pos.push(...posLines)

    // Padam & tulis semula hari ini
    const del = await sb.from('fruit_stock_movements').delete().eq('day', day).in('kind', ['out_web', 'out_lp', 'out_pos'])
    if (del.error) { if (isMissing(del.error)) return null; throw new Error(`delete: ${del.error.message}`) }

    const inserts: Record<string, unknown>[] = []
    for (const kind of Object.keys(perKind) as (keyof typeof perKind)[]) {
      const agg = new Map<string, Agg>()
      for (const l of perKind[kind]) {
        if (!l.product_id || !(l.qty > 0)) continue
        const m = resolveMap(map, l.product_id, l.variant_id)
        if (m?.source === 'ignored') continue
        let fruitId = m?.fruit_type_id ?? null
        const q = zeroQty()
        if (l.unit === 'kg') {
          // POS timbang: kg sudah jelas — bila tiada peta, padan jenis buah ikut nama (jus/kacang dsb. diabaikan)
          if (!fruitId) { if (isIgnoredName(l.name ?? '')) continue; fruitId = categorize(l.name, compiled) }
          if (!fruitId) { tallyUnmapped(unmapped, l, kind); continue }
          q.kg = l.qty
        } else {
          if (!m || !fruitId) { if (!m && !isIgnoredName(l.name ?? '')) tallyUnmapped(unmapped, l, kind); continue }
          if (m.unit === 'kg') q.kg = l.qty * m.qty_per_unit; else if (m.unit === 'pek') q.packs = l.qty * m.qty_per_unit; else q.pcs = l.qty * m.qty_per_unit
        }
        const a = agg.get(fruitId) ?? { qty: zeroQty(), lines: 0, refs: new Set<string>() }
        a.qty = addQty(a.qty, q); a.lines++; a.refs.add(l.ref)
        agg.set(fruitId, a)
      }
      for (const [fruitId, a] of agg) inserts.push({
        day, fruit_type_id: fruitId, kind, qty_kg: r3(a.qty.kg), qty_pcs: r3(a.qty.pcs), qty_packs: 0,
        ref_kind: kind === 'out_web' ? 'orders' : kind === 'out_lp' ? 'lp' : 'pos', ref_id: day,
        dedupe_key: `${kind}:${day}:${fruitId}`, meta: { orders: a.refs.size, lines: a.lines },
      })
    }
    if (inserts.length) {
      const ins = await sb.from('fruit_stock_movements').upsert(inserts, { onConflict: 'dedupe_key' })
      if (ins.error) throw new Error(`insert: ${ins.error.message}`)
      rows += inserts.length
    }
  }
  const list = [...unmapped.values()].sort((a, b) => b.qty - a.qty)
  await setSetting(sb, 'fruit_stock_unmapped_sales', JSON.stringify({ updated_at: new Date().toISOString(), days, items: list.slice(0, 200) }))
  return { days, rows, unmapped: list }
}

function tallyUnmapped(m: Map<string, UnmappedSale>, l: Line, kind: MovementKind) {
  const k = `${l.product_id}:${l.variant_id ?? ''}`
  const u = m.get(k) ?? { product_id: l.product_id!, variant_id: l.variant_id, name: l.name ?? '', lines: 0, qty: 0, kinds: [] }
  u.lines++; u.qty += l.qty; if (!u.kinds.includes(kind)) u.kinds.push(kind); if (!u.name && l.name) u.name = l.name
  m.set(k, u)
}

/** Set id outlet jenis HQ; null = migration 157 tiada (semua jualan POS dianggap HQ). */
async function loadHqOutletIds(sb: SB): Promise<Set<string> | null> {
  const { data, error } = await sb.from('pos_outlets').select('id, type')
  if (error) return null
  return new Set(((data ?? []) as { id: string; type: string }[]).filter(o => o.type === 'hq').map(o => o.id))
}

async function loadPosLines(sb: SB, from: string, to: string, hq: Set<string> | null): Promise<Line[]> {
  const out: Line[] = []
  // Jualan kaunter berstatus paid — termasuk KREDIT borong (170: bayaran 'credit' = sale paid, settled_at null) sebab barang
  // dah diambil. Pending (pickup belum diambil / pautan CHIP belum bayar) TIDAK dikira — barang masih di stor; pickup dapat
  // sold_at baharu semasa dibayar (170) jadi ia masuk pada hari ambil. Void dikecualikan.
  const cols = hq ? 'id, outlet_id, pos_sale_items(product_id, variant_id, unit, qty, name)' : 'id, pos_sale_items(product_id, variant_id, unit, qty, name)'
  const sales = await sb.from('pos_sales').select(cols).eq('status', 'paid').gte('sold_at', from).lt('sold_at', to)
  if (sales.error) { if (isMissing(sales.error)) return out; throw new Error(`pos_sales: ${sales.error.message}`) }
  for (const s of (sales.data ?? []) as unknown as { id: string; outlet_id?: string | null; pos_sale_items: { product_id: string | null; variant_id: string | null; unit: 'pcs' | 'kg'; qty: number | string; name: string }[] | null }[]) {
    if (hq && s.outlet_id && !hq.has(s.outlet_id)) continue
    for (const it of s.pos_sale_items ?? []) out.push({ product_id: it.product_id, variant_id: it.variant_id, qty: num(it.qty), unit: it.unit, name: it.name, ref: `sale:${s.id}` })
  }
  // DO keluar dari HQ (issued/confirmed) — stok dah tinggalkan stor; jualan di outlet tak dikira lagi
  if (hq && hq.size) {
    const tr = await sb.from('pos_transfers').select('id, doc_no, from_outlet_id, pos_transfer_items(product_id, variant_id, name, base_unit, base_qty)')
      .in('status', ['issued', 'confirmed']).eq('kind', 'out').gte('issued_at', from).lt('issued_at', to)
    if (!tr.error) for (const t of (tr.data ?? []) as unknown as { id: string; doc_no: string | null; from_outlet_id: string; pos_transfer_items: { product_id: string | null; variant_id: string | null; name: string; base_unit: 'pcs' | 'kg'; base_qty: number | string }[] | null }[]) {
      if (!hq.has(t.from_outlet_id)) continue
      for (const it of t.pos_transfer_items ?? []) out.push({ product_id: it.product_id, variant_id: it.variant_id, qty: num(it.base_qty), unit: it.base_unit, name: it.name, ref: `do:${t.doc_no ?? t.id}` })
    }
  }
  return out
}
