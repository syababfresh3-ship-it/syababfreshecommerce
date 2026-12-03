// Keluar stok dari app ops "manage" (manage.syababfresh.my — order TikTok/Shopee/manual; Neon). Fasa 2 docs/plan-stok-buah.md.
// Tarik GET /api/sync/stock-outflow?from&to (header x-sync-secret, env OPS_APP_URL/SYNC_SECRET — sama dengan ops-tracking-sync),
// kategori manage (lib/fruitCategory) → jenis buah shop (alias manage_category → label sama → regex), tulis SATU baris
// out_manage per buah per hari (dedupe `out_manage:<day>:<fruit>`; padam & tulis semula → idempoten). Order web dikecualikan
// di manage (SYB/LP/SF) sebab shop kira sendiri. Kategori tak dikenali / "Lain-lain" → app_settings untuk tab Pemetaan.
import type { SB } from './data'
import { aliasLookup, loadAliases, loadFruitTypes, setSetting } from './data'
import { categorize, compileTypes } from './categorize'
import { isMissing, r3 } from './types'

const OPS_URL = (process.env.OPS_APP_URL ?? 'https://manage.syababfresh.my').replace(/\/$/, '')
const SYNC_SECRET = process.env.SYNC_SECRET ?? ''

interface ManageCategory { category: string; pieces: number; kg: number; packs: number; freePieces: number; freeKg: number }
interface ManageDamaged { category: string; kg: number; buang: number; freezer: number; items?: { id: number; fruit: string; kg: number; disposition: string; pic: string; notes: string | null }[] }
interface ManageDay { day: string; categories: ManageCategory[]; damaged?: ManageDamaged[]; unknownUnits: number; unknownSamples: string[]; orders: Record<string, number> }
export interface ManagePullResult { days: string[]; rows: number; wasteRows: number; unmapped: { category: string; kg: number; pieces: number; packs: number; days: number }[]; unknownUnits: number; unknownSamples: string[] }

export async function pullManageOutflow(sb: SB, days: string[]): Promise<ManagePullResult | { skipped: string } | null> {
  if (!SYNC_SECRET) return { skipped: 'SYNC_SECRET tiada (dev tempatan)' }
  if (!days.length) return { days: [], rows: 0, wasteRows: 0, unmapped: [], unknownUnits: 0, unknownSamples: [] }
  const sorted = [...days].sort()
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30_000)
  let payload: { ok?: boolean; error?: string; days?: ManageDay[] }
  try {
    const res = await fetch(`${OPS_URL}/api/sync/stock-outflow?from=${sorted[0]}&to=${sorted[sorted.length - 1]}`, { headers: { 'x-sync-secret': SYNC_SECRET }, signal: ctl.signal, cache: 'no-store' })
    payload = await res.json().catch(() => ({})) as typeof payload
    if (!res.ok || payload.ok === false) throw new Error(payload.error || `manage HTTP ${res.status}`)
  } finally { clearTimeout(t) }

  const types = await loadFruitTypes(sb)
  if (!types) return null
  const compiled = compileTypes(types)
  const aliases = await loadAliases(sb)
  const byLabel = new Map(types.map(t => [t.label.toLowerCase(), t.id]))
  const resolve = (category: string): string | null | undefined => {
    const a = aliasLookup(aliases, 'manage_category', category)
    if (a !== undefined) return a                                     // alias (termasuk "abaikan" = null)
    if (/^lain-?lain$/i.test(category.trim())) return undefined       // baldi "Lain-lain" manage = tak dikenali, jangan campur
    return byLabel.get(category.trim().toLowerCase()) ?? categorize(category, compiled) ?? undefined
  }

  const unmapped = new Map<string, { category: string; kg: number; pieces: number; packs: number; days: number }>()
  let unknownUnits = 0; const samples = new Set<string>()
  const inserts: Record<string, unknown>[] = []
  for (const d of payload.days ?? []) {
    if (!days.includes(d.day)) continue
    unknownUnits += d.unknownUnits || 0
    for (const s of d.unknownSamples ?? []) if (samples.size < 20) samples.add(s)
    for (const c of d.categories) {
      const fruitId = resolve(c.category)
      if (fruitId === null) continue
      if (fruitId === undefined) {
        const u = unmapped.get(c.category) ?? { category: c.category, kg: 0, pieces: 0, packs: 0, days: 0 }
        u.kg += c.kg; u.pieces += c.pieces; u.packs += c.packs; u.days++; unmapped.set(c.category, u); continue
      }
      if (!(c.kg > 0 || c.pieces > 0 || c.packs > 0)) continue
      inserts.push({
        day: d.day, fruit_type_id: fruitId, kind: 'out_manage', qty_kg: r3(c.kg), qty_pcs: r3(c.pieces), qty_packs: r3(c.packs),
        ref_kind: 'manage', ref_id: d.day, dedupe_key: `out_manage:${d.day}:${fruitId}`,
        meta: { source: 'manage', category: c.category, free_kg: r3(c.freeKg), free_pcs: r3(c.freePieces), orders: d.orders },
      })
    }
  }
  // Buah rosak dari manage (halaman Buah Rosak) → 'waste' kg; rosak manual admin shop (ref_kind 'manual') tidak disentuh.
  const waste: Record<string, unknown>[] = []
  for (const d of payload.days ?? []) {
    if (!days.includes(d.day)) continue
    for (const c of d.damaged ?? []) {
      const fruitId = resolve(c.category)
      if (fruitId === null) continue
      if (fruitId === undefined) { const u = unmapped.get(c.category) ?? { category: c.category, kg: 0, pieces: 0, packs: 0, days: 0 }; u.kg += c.kg; u.days++; unmapped.set(c.category, u); continue }
      if (!(c.kg > 0)) continue
      waste.push({ day: d.day, fruit_type_id: fruitId, kind: 'waste', qty_kg: r3(c.kg), qty_pcs: 0, qty_packs: 0, ref_kind: 'manage', ref_id: d.day, dedupe_key: `waste_manage:${d.day}:${fruitId}`, meta: { source: 'manage', note: `Buah rosak (manage): buang ${r3(c.buang)} kg · freezer ${r3(c.freezer)} kg`, category: c.category, items: c.items ?? [] } })
    }
  }
  const delW = await sb.from('fruit_stock_movements').delete().in('day', days).eq('kind', 'waste').eq('ref_kind', 'manage')
  if (delW.error && !isMissing(delW.error)) throw new Error(`delete waste manage: ${delW.error.message}`)
  if (waste.length) { const { error } = await sb.from('fruit_stock_movements').upsert(waste, { onConflict: 'dedupe_key' }); if (error) throw new Error(`insert waste manage: ${error.message}`) }
  const del = await sb.from('fruit_stock_movements').delete().in('day', days).eq('kind', 'out_manage')
  if (del.error) { if (isMissing(del.error)) return null; throw new Error(`delete out_manage: ${del.error.message}`) }
  for (let i = 0; i < inserts.length; i += 200) {
    const { error } = await sb.from('fruit_stock_movements').upsert(inserts.slice(i, i + 200), { onConflict: 'dedupe_key' })
    if (error) throw new Error(`insert out_manage: ${error.message}`)
  }
  const result: ManagePullResult = { days: sorted, rows: inserts.length, wasteRows: waste.length, unmapped: [...unmapped.values()].sort((a, b) => b.kg + b.pieces - (a.kg + a.pieces)), unknownUnits, unknownSamples: [...samples] }
  await setSetting(sb, 'fruit_stock_unmapped_manage', JSON.stringify({ updated_at: new Date().toISOString(), days: sorted, items: result.unmapped, unknownUnits, unknownSamples: result.unknownSamples }))
  return result
}
