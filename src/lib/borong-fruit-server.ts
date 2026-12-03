// Server: tarik tab "Harga Borong" (sheet Hermes - Invois Syababfresh; CSV export awam, corak sama wholesale-sheet-server.ts)
// → simpan app_settings.borong_fruit; padankan baris → produk/varian POS; hantar harga ke POS. Env BORONG_FRUIT_SHEET_CSV_URL ganti sumber.
import { BORONG_FRUIT_KEY, cartonLabel, fruitRowKey, isBorongProduct, nameTokens, parseFruitCsv, suggestCategorySlug, type FruitMap, type FruitRow, type FruitSheet } from '@/lib/borong-fruit'
import { POS_SETTINGS_KEY, parsePosSettings } from '@/lib/pos/settings'

const SHEET_ID = '1bA2WdOQQZFXlQoJdDhbL9b_iZSt8JfBAYBd_lIuLw2w'
const GID = '5005'   // tab "Harga Borong"
export const BORONG_FRUIT_CSV_URL = process.env.BORONG_FRUIT_SHEET_CSV_URL || `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${GID}`
export const BORONG_FRUIT_EDIT_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit?gid=${GID}#gid=${GID}`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = any
export interface FruitVariant { id: string; name: string; price: number }
export interface FruitProduct { id: string; slug: string; name: string; price: number; active: boolean; posHidden: boolean; borong: boolean; categoryId: string | null; variants: FruitVariant[]; listPrice: number | null }

export async function fetchFruitSheet(): Promise<Pick<FruitSheet, 'rows' | 'fetched_at' | 'source_gid'>> {
  const res = await fetch(BORONG_FRUIT_CSV_URL, { redirect: 'follow', cache: 'no-store' })
  if (!res.ok) throw new Error(`Google Sheet balas HTTP ${res.status}`)
  const text = await res.text()
  if (!/csv|text\/plain/.test(res.headers.get('content-type') ?? '') || /<html/i.test(text.slice(0, 200))) throw new Error('Sheet memulangkan halaman log masuk, bukan CSV — kongsi sheet sebagai "sesiapa dengan pautan"')
  return { rows: parseFruitCsv(text), fetched_at: new Date().toISOString(), source_gid: GID }
}

export async function loadFruitSheet(sb: SB): Promise<FruitSheet | null> {
  const { data } = await sb.from('app_settings').select('value').eq('key', BORONG_FRUIT_KEY).maybeSingle()
  if (!data?.value) return null
  try { const s = JSON.parse(data.value) as FruitSheet; return { ...s, map: s.map ?? {}, pushed_at: s.pushed_at ?? null } } catch { return null }
}
export async function saveFruitSheet(sb: SB, sheet: FruitSheet): Promise<void> {
  const { error } = await sb.from('app_settings').upsert({ key: BORONG_FRUIT_KEY, value: JSON.stringify(sheet) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

/** Produk calon: aktif & tersembunyi dari kedai, DAN (slug *-borong / nama "Borong" / sudah dalam senarai harga Borong POS).
 *  Produk tersembunyi lain (cth produk LP Bangi, "Ubi Jepun · 1kg") TIDAK ditawarkan — elak harga karton menimpa varian runcit. */
export async function listFruitProducts(sb: SB): Promise<FruitProduct[]> {
  const [{ data: prods, error }, posRes] = await Promise.all([
    sb.from('products').select('id, slug, name, price, is_active, category_id, product_variants(id, name, price, is_active, deleted_at, sort_order)').eq('show_in_storefront', false).order('name'),   // termasuk tidak aktif (dipapar berlabel; harga tetap boleh dikemas kini)
    sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle(),
  ])
  if (error) throw new Error(error.message)
  const listId = parsePosSettings(posRes.data?.value ?? null).wholesalePriceListId
  // Suis Jual/Habis (29 Nov): pos_product_settings.is_hidden peringkat produk → hilang dari POS (termasuk tab Wholesale)
  const hidden = new Set<string>()
  { const { data: hs } = await sb.from('pos_product_settings').select('product_id').is('variant_id', null).eq('is_hidden', true); for (const h of hs ?? []) hidden.add(h.product_id) }
  const listPrices = new Map<string, number>()
  if (listId) { const { data: li } = await sb.from('pos_price_list_items').select('product_id, variant_id, price').eq('price_list_id', listId).is('variant_id', null); for (const i of li ?? []) if (i.price != null) listPrices.set(i.product_id, Number(i.price)) }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((prods ?? []) as any[]).filter(p => /-borong$/i.test(p.slug ?? '') || /\bborong\b/i.test(p.name ?? '') || listPrices.has(p.id)).map(p => ({
    id: p.id, slug: p.slug, name: p.name, price: Number(p.price), active: p.is_active !== false, posHidden: hidden.has(p.id), borong: isBorongProduct(p), categoryId: p.category_id ?? null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    variants: ((p.product_variants ?? []) as any[]).filter(v => v.is_active !== false && !v.deleted_at).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map(v => ({ id: v.id, name: v.name, price: Number(v.price) })),
    listPrice: listPrices.get(p.id) ?? null,
  }))
}

/** Padanan automatik: skor pertindihan token nama (+ token saiz karton lawan nama varian). Seri → biar kosong (pemilik pilih). */
export function suggestFruitMap(rows: FruitRow[], products: FruitProduct[], existing: Record<string, FruitMap>): Record<string, FruitMap> {
  const map: Record<string, FruitMap> = { ...existing }
  const cands = products.flatMap(p => (p.variants.length ? p.variants.map(v => ({ p, v })) : [{ p, v: null as FruitVariant | null }]))
  const head = (s: string) => nameTokens(s).values().next().value ?? ''   // token pertama = buah utama ("strawberry", "apple")
  for (const r of rows) {
    const k = fruitRowKey(r)
    if (map[k]) continue
    const want = nameTokens(r.name); const ctn = nameTokens(r.carton); const rowHead = head(r.name)
    let best: { score: number; p: FruitProduct; v: FruitVariant | null }[] = []
    for (const c of cands) {
      // Buah utama mesti sama: "Strawberry Egypt" ≠ "Apple Strawberry Borong" walau kongsi token (3 Dis 2026)
      if (rowHead && head(c.p.name) !== rowHead) continue
      const have = nameTokens(c.p.name); let score = 0
      for (const t of want) if (have.has(t)) score++
      if (c.v) { const vt = nameTokens(c.v.name); for (const t of ctn) if (vt.has(t)) score += 0.5; for (const t of want) if (vt.has(t)) score += 0.25 }
      if (score >= Math.min(2, want.size)) best.push({ score, p: c.p, v: c.v })   // nama satu token (Pear, Plum) → cukup 1 padanan unik
    }
    best = best.sort((a, b) => b.score - a.score)
    if (best.length && (best.length === 1 || best[0].score > best[1].score)) map[k] = { productId: best[0].p.id, variantId: best[0].v?.id ?? null }
  }
  return map
}

export interface PushChange { name: string; product: string; variant: string | null; from: number | null; to: number; renamedTo?: string | null }
/** Hantar harga tier 3–9 ke POS: varian → harga varian (+ harga produk); produk tanpa varian → harga produk + senarai harga Borong POS. */
export async function pushFruitPrices(sb: SB, sheet: FruitSheet, products: FruitProduct[]): Promise<{ changed: PushChange[]; skipped: { name: string; reason: string }[] }> {
  const byId = new Map(products.map(p => [p.id, p]))
  const posRes = await sb.from('app_settings').select('value').eq('key', POS_SETTINGS_KEY).maybeSingle()
  const listId = parsePosSettings(posRes.data?.value ?? null).wholesalePriceListId
  const now = new Date().toISOString()
  const changed: PushChange[] = []; const skipped: { name: string; reason: string }[] = []
  for (const r of sheet.rows) {
    const m = sheet.map[fruitRowKey(r)]
    if (!m || m.skip) { if (m?.skip) skipped.push({ name: r.name, reason: 'dilangkau' }); else skipped.push({ name: r.name, reason: 'tiada produk dipadankan' }); continue }
    if (r.tier1 == null || r.tier1 <= 0) { skipped.push({ name: r.name, reason: 'tiada harga tier 3–9' }); continue }
    const p = byId.get(m.productId ?? ''); if (!p) { skipped.push({ name: r.name, reason: 'produk tidak wujud lagi' }); continue }
    const price = Math.round(r.tier1 * 100) / 100
    if (m.variantId) {
      const v = p.variants.find(x => x.id === m.variantId); if (!v) { skipped.push({ name: r.name, reason: 'varian tidak wujud lagi' }); continue }
      // Nama varian ikut sheet penuh (hanya produk borong — jangan ubah nama varian produk lain)
      const label = isBorongProduct(p) ? cartonLabel(r.carton) : v.name
      const priceDiff = Math.abs(v.price - price) >= 0.005; const nameDiff = label !== v.name
      if (!priceDiff && !nameDiff) continue
      const { error } = await sb.from('product_variants').update({ price, ...(nameDiff ? { name: label } : {}) }).eq('id', v.id)
      if (error) { skipped.push({ name: r.name, reason: error.message }); continue }
      if (p.variants.length === 1) await sb.from('products').update({ price, updated_at: now }).eq('id', p.id); else await sb.from('products').update({ updated_at: now }).eq('id', p.id)
      changed.push({ name: r.name, product: p.name, variant: v.name, from: v.price, to: price, renamedTo: nameDiff ? label : null })
    } else {
      const cur = p.listPrice ?? p.price
      if (Math.abs(cur - price) < 0.005) continue
      const { error } = await sb.from('products').update({ price, updated_at: now }).eq('id', p.id)
      if (error) { skipped.push({ name: r.name, reason: error.message }); continue }
      if (listId) {
        const { data: ex } = await sb.from('pos_price_list_items').select('id').eq('price_list_id', listId).eq('product_id', p.id).is('variant_id', null).maybeSingle()
        if (ex) await sb.from('pos_price_list_items').update({ price, updated_at: now }).eq('id', ex.id); else await sb.from('pos_price_list_items').insert({ price_list_id: listId, product_id: p.id, variant_id: null, price })
        await sb.from('pos_price_lists').update({ updated_at: now }).eq('id', listId)
      }
      changed.push({ name: r.name, product: p.name, variant: null, from: cur, to: price })
    }
  }
  return { changed, skipped }
}

/** Cipta produk borong baharu dari satu baris sheet: "<nama> Borong", tersembunyi dari kedai, satu varian karton pada harga tier 3–9. */
export async function createFruitProduct(sb: SB, r: FruitRow, categoryId: string | null): Promise<{ productId: string; variantId: string; slug: string }> {
  if (r.tier1 == null || r.tier1 <= 0) throw new Error('Baris ini tiada harga tier 3–9')
  const base = r.name.replace(/\([^)]*\)/g, ' ').replace(/\b\d+(\.\d+)?\s*(biji|kg)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  const slugBase = base.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  let slug = `${slugBase}-borong`
  for (let i = 2; i < 20; i++) { const { data } = await sb.from('products').select('id').eq('slug', slug).maybeSingle(); if (!data) break; slug = `${slugBase}-${i}-borong` }
  const name = `${base} Borong`
  const unit = /biji/i.test(r.carton) ? 'pcs' : 'kg'
  const variantName = cartonLabel(r.carton)
  const price = Math.round(r.tier1 * 100) / 100
  const ins = await sb.from('products').insert({ name, slug, price, unit, category_id: categoryId, description: null, image_url: null, images: [], is_active: true, is_featured: false, sort_order: 0, is_shippable: false, weight_grams: null, show_in_storefront: false, is_cold: true, affiliate_pct: 0 }).select('id').single()
  if (ins.error) throw new Error(ins.error.message)
  const vi = await sb.from('product_variants').insert({ product_id: ins.data.id, name: variantName, price, stock: 0, is_active: true, sort_order: 1, free_shipping: false }).select('id').single()
  if (vi.error) throw new Error(vi.error.message)
  return { productId: ins.data.id, variantId: vi.data.id, slug }
}

export async function suggestCategoryId(sb: SB, name: string): Promise<string | null> {
  const { data } = await sb.from('categories').select('id').eq('slug', suggestCategorySlug(name)).maybeSingle()
  return data?.id ?? null
}

/** Suis Jual/Habis: sorok/tunjuk produk di POS (pos_product_settings.is_hidden peringkat produk). Indeks unik guna coalesce → pilih dulu, bukan onConflict. */
export async function setFruitPosHidden(sb: SB, productId: string, hidden: boolean): Promise<void> {
  const now = new Date().toISOString()
  const { data: ex } = await sb.from('pos_product_settings').select('id').eq('product_id', productId).is('variant_id', null).maybeSingle()
  const r = ex
    ? await sb.from('pos_product_settings').update({ is_hidden: hidden, updated_at: now }).eq('id', ex.id)
    : await sb.from('pos_product_settings').insert({ product_id: productId, variant_id: null, is_hidden: hidden })
  if (r.error) throw new Error(r.error.message)
}
