import type { SupabaseClient } from '@supabase/supabase-js'
import { BORONG_SETTINGS_KEY, parseBorongSettings, pricesOf, tiersOf } from '@/lib/borong-settings'

// Segerak senarai harga POS "Borong" daripada harga borong pemilik (app_settings.borong_pricing — Admin › Borong,
// sumber sheet "Harga Wholesale 2027"). Keputusan pemilik 29 Nov 2026: harga TETAP tier 1 (1–2 karton, paling mahal);
// tier 3–9 / 10+ tidak dipakai di POS buat masa ini (kasyer boleh diskaun RM1–5 sekarton). Satu baris setiap slug →
// varian karton produk itu (nama mengandungi ctn/karton/carton; jika tiada, varian kg terbesar ≥3kg). Idempoten.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>
export interface BorongSyncResult { updated: { slug: string; product: string; variant: string; price: number; from: number | null; tier: number }[]; skipped: { slug: string; reason: string }[]; tierNote: string }

// Tier yang dipakai POS (keputusan pemilik 29 Nov 2026: "follow tier 2, melainkan Ajwa A pakai tier 10 karton ke atas").
// app_settings.borong_pos_tier = { "default": 2, "overrides": { "ajwa-medium": 3 } } — 1 = 1–2 ktn, 2 = 3–9 ktn, 3 = 10+ ktn.
export const BORONG_POS_TIER_KEY = 'borong_pos_tier'
export interface BorongPosTier { default: 1 | 2 | 3; overrides: Record<string, 1 | 2 | 3> }
export const TIER_LABEL: Record<number, string> = { 1: '1–2 karton', 2: '3–9 karton', 3: '10+ karton' }
const asTier = (v: unknown): 1 | 2 | 3 | null => (v === 1 || v === 2 || v === 3 || v === '1' || v === '2' || v === '3') ? Number(v) as 1 | 2 | 3 : null
export function parseBorongPosTier(raw: string | null | undefined): BorongPosTier {
  try {
    const o = JSON.parse(raw ?? '') as { default?: unknown; overrides?: Record<string, unknown> }
    const overrides: Record<string, 1 | 2 | 3> = {}
    for (const [k, v] of Object.entries(o.overrides ?? {})) { const t = asTier(v); if (t && /^[a-z0-9-]+$/.test(k)) overrides[k] = t }
    return { default: asTier(o.default) ?? 1, overrides }
  } catch { return { default: 1, overrides: {} } }
}
export async function getBorongPosTier(sb: SB): Promise<BorongPosTier> {
  const { data } = await sb.from('app_settings').select('value').eq('key', BORONG_POS_TIER_KEY).maybeSingle()
  return parseBorongPosTier(data?.value ?? null)
}
export function tierNoteFor(cfg: BorongPosTier, names: (slug: string) => string): string {
  const ex = Object.entries(cfg.overrides).filter(([, t]) => t !== cfg.default).map(([slug, t]) => `${names(slug)}: ${TIER_LABEL[t]}`)
  return `tier ${TIER_LABEL[cfg.default]}${ex.length ? ` (kecuali ${ex.join(', ')})` : ''}`
}

const CARTON_RE = /\b(ctn|karton|carton)\b/i
const KG_RE = /^(\d+(?:\.\d+)?)\s*kg$/i

export async function syncBorongPriceList(sb: SB, priceListId: string): Promise<BorongSyncResult> {
  const [{ data: row }, tierCfg] = await Promise.all([sb.from('app_settings').select('value').eq('key', BORONG_SETTINGS_KEY).maybeSingle(), getBorongPosTier(sb)])
  const settings = parseBorongSettings(row?.value ?? null)
  const tiers = tiersOf(settings); const prices = pricesOf(settings)
  const slugs = [...new Set([...Object.keys(tiers), ...Object.keys(prices)])]
  const out: BorongSyncResult = { updated: [], skipped: [], tierNote: '' }
  if (slugs.length === 0) return out

  const { data: prods, error } = await sb.from('products').select('id, slug, name, is_active, product_variants(id, name, is_active, deleted_at)').in('slug', slugs)
  if (error) throw new Error(error.message)
  type P = { id: string; slug: string; name: string; is_active: boolean; product_variants: { id: string; name: string; is_active: boolean | null; deleted_at: string | null }[] | null }
  const bySlug = new Map(((prods ?? []) as P[]).map(p => [p.slug, p]))
  const now = new Date().toISOString()

  out.tierNote = tierNoteFor(tierCfg, slug => bySlug.get(slug)?.name ?? slug)
  for (const slug of slugs) {
    const want = tierCfg.overrides[slug] ?? tierCfg.default
    const sorted = [...(tiers[slug] ?? [])].sort((a, b) => a.minCtn - b.minCtn)
    const pick = sorted[want - 1] ?? sorted[sorted.length - 1] ?? null   // tier diminta; tiada → tier tertinggi yang ada
    const price = Number(pick?.price ?? prices[slug])
    if (!Number.isFinite(price) || price <= 0) { out.skipped.push({ slug, reason: `no tier ${want} price` }); continue }
    const p = bySlug.get(slug)
    if (!p) { out.skipped.push({ slug, reason: 'product not found' }); continue }
    if (!p.is_active) { out.skipped.push({ slug, reason: 'product inactive' }); continue }
    const variants = (p.product_variants ?? []).filter(v => v.is_active !== false && !v.deleted_at)
    let v = variants.find(x => CARTON_RE.test(x.name))
    if (!v) {
      const kgs = variants.map(x => ({ v: x, kg: Number((KG_RE.exec(x.name.trim()) ?? [])[1] ?? 0) })).filter(x => x.kg >= 3).sort((a, b) => b.kg - a.kg)
      v = kgs[0]?.v
    }
    if (!v) { out.skipped.push({ slug, reason: 'no carton variant (ctn / ≥3kg)' }); continue }

    const { data: existing } = await sb.from('pos_price_list_items').select('id, price').eq('price_list_id', priceListId).eq('product_id', p.id).eq('variant_id', v.id).maybeSingle()
    const res = existing
      ? await sb.from('pos_price_list_items').update({ price, updated_at: now }).eq('id', existing.id)
      : await sb.from('pos_price_list_items').insert({ price_list_id: priceListId, product_id: p.id, variant_id: v.id, price })
    if (res.error) { out.skipped.push({ slug, reason: res.error.message }); continue }
    out.updated.push({ slug, product: p.name, variant: v.name, price, from: existing?.price != null ? Number(existing.price) : null, tier: pick ? (sorted.indexOf(pick) + 1) : want })
  }
  if (out.updated.length) await sb.from('pos_price_lists').update({ updated_at: now }).eq('id', priceListId)
  return out
}
