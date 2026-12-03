export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Harga borong BUAH (sheet Hermes › Harga Borong):
// GET  → { sheet, products, categories, source }
// POST { action: 'fetch' }                      → tarik CSV → parse → cadang pemetaan baris baharu → simpan
//      { action: 'map', name, productId, variantId, skip } → simpan pemetaan satu baris
//      { action: 'push' }                       → hantar harga tier 3–9 ke POS (varian / produk + senarai Borong)
//      { action: 'create', name, categoryId }   → cipta produk "<nama> Borong" + varian karton, padankan
//      { action: 'toggle', productId, hidden }   → suis Jual/Habis: sorok/tunjuk produk di POS (pos_product_settings.is_hidden)
//      { action: 'broadcast' } / { action: 'preview' } → senarai penuh harga borong ke grup staf / teks sahaja
// Automatik: cron /api/cron/borong-fruit-sync (setiap 2 jam) buat fetch → cipta baris baharu → push → WA bila ada perubahan (3 Dis 2026).
import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { fruitRowKey, type FruitSheet } from '@/lib/borong-fruit'
import { notifyWholesaleList, notifyWholesaleNew, notifyWholesalePrices, notifyWholesaleStock } from '@/lib/wholesale-alerts'
import { BORONG_FRUIT_EDIT_URL, createFruitProduct, fetchFruitSheet, listFruitProducts, loadFruitSheet, pushFruitPrices, saveFruitSheet, setFruitPosHidden, suggestCategoryId, suggestFruitMap } from '@/lib/borong-fruit-server'

const UUID = /^[0-9a-f-]{36}$/i
async function loadWholesaleListPreview(sb: Parameters<typeof notifyWholesaleList>[0]) { const { loadWholesaleList, wholesaleListText } = await import('@/lib/wholesale-alerts'); const full = await loadWholesaleList(sb); return { count: full.length, preview: wholesaleListText(full) } }

export async function GET() {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const [sheet, products, { data: cats }] = await Promise.all([loadFruitSheet(supabase!), listFruitProducts(supabase!), supabase!.from('categories').select('id, name, slug').eq('is_active', true).order('sort_order')])
  return NextResponse.json({ sheet, products, categories: cats ?? [], source: BORONG_FRUIT_EDIT_URL })
}

export async function POST(request: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const sb = supabase!
  const b = await request.json().catch(() => ({})) as { action?: string; name?: string; productId?: string | null; variantId?: string | null; skip?: boolean; categoryId?: string | null; hidden?: boolean }
  try {
    if (b.action === 'fetch') {
      const prev = await loadFruitSheet(sb)
      const got = await fetchFruitSheet()
      const products = await listFruitProducts(sb)
      const next: FruitSheet = { ...got, map: suggestFruitMap(got.rows, products, prev?.map ?? {}), pushed_at: prev?.pushed_at ?? null }
      await saveFruitSheet(sb, next)
      console.info('[borong-fruit] ditarik', { rows: next.rows.length, by: user?.email ?? null })
      return NextResponse.json({ ok: true, sheet: next, products, added: prev ? next.rows.filter(r => !prev.rows.some(p => fruitRowKey(p) === fruitRowKey(r))).length : next.rows.length })
    }
    if (b.action === 'broadcast') {   // "Hantar senarai penuh ke grup" — senarai borong semasa (Buah + Kurma) ke grup staf
      const r = await notifyWholesaleList(sb)
      if (r.result === 'disabled') return NextResponse.json({ error: 'Amaran WhatsApp staf dimatikan atau jenis "Harga & stok borong" belum ditanda (Settings › WhatsApp)' }, { status: 400 })
      return NextResponse.json({ ok: true, ...r })
    }
    if (b.action === 'preview') {     // teks senarai penuh untuk dilihat tanpa hantar
      const r = await loadWholesaleListPreview(sb)
      return NextResponse.json({ ok: true, ...r })
    }
    if (b.action === 'toggle') {
      if (!b.productId || !UUID.test(b.productId)) return NextResponse.json({ error: 'productId tidak sah' }, { status: 400 })
      await setFruitPosHidden(sb, b.productId, b.hidden === true)
      const products = await listFruitProducts(sb)
      const p = products.find(x => x.id === b.productId)
      // Grup staf: stok habis / ada semula (jenis ops 'wholesale'; senyap bila tetapan mati)
      const alert = p ? await notifyWholesaleStock(p.id, p.name, p.variants.length === 1 ? p.variants[0].name : null, b.hidden === true) : 'skipped'
      return NextResponse.json({ ok: true, products, alert })
    }
    const sheet = await loadFruitSheet(sb)
    if (!sheet) return NextResponse.json({ error: 'Tarik sheet dahulu' }, { status: 400 })
    if (b.action === 'map') {
      const key = String(b.name ?? '').trim().toLowerCase()
      if (!sheet.rows.some(r => fruitRowKey(r) === key)) return NextResponse.json({ error: 'Baris tidak dijumpai' }, { status: 400 })
      if (b.skip) sheet.map[key] = { productId: null, variantId: null, skip: true }
      else if (!b.productId) delete sheet.map[key]
      else sheet.map[key] = { productId: UUID.test(b.productId) ? b.productId : null, variantId: b.variantId && UUID.test(b.variantId) ? b.variantId : null }
      await saveFruitSheet(sb, sheet)
      return NextResponse.json({ ok: true, map: sheet.map })
    }
    if (b.action === 'push') {
      const products = await listFruitProducts(sb)
      const r = await pushFruitPrices(sb, sheet, products)
      sheet.pushed_at = new Date().toISOString(); await saveFruitSheet(sb, sheet)
      revalidateTag('app-settings', 'default')
      console.info('[borong-fruit] hantar ke POS', { changed: r.changed.length, by: user?.email ?? null })
      // Grup staf: hanya baris yang HARGANYA berubah (nama karton sahaja tak diumumkan)
      const priceChanges = r.changed.filter(c => c.from == null || Math.abs(c.from - c.to) >= 0.005).map(c => ({ name: c.product, variant: c.renamedTo ?? c.variant, from: c.from, to: c.to }))
      const alert = await notifyWholesalePrices(sb, priceChanges, 'buah')
      return NextResponse.json({ ok: true, ...r, products: await listFruitProducts(sb), pushed_at: sheet.pushed_at, alert })
    }
    if (b.action === 'create') {
      const key = String(b.name ?? '').trim().toLowerCase()
      const row = sheet.rows.find(r => fruitRowKey(r) === key)
      if (!row) return NextResponse.json({ error: 'Baris tidak dijumpai' }, { status: 400 })
      const categoryId = b.categoryId && UUID.test(b.categoryId) ? b.categoryId : await suggestCategoryId(sb, row.name)
      const made = await createFruitProduct(sb, row, categoryId)
      sheet.map[key] = { productId: made.productId, variantId: made.variantId }
      await saveFruitSheet(sb, sheet)
      const products = await listFruitProducts(sb)
      const p = products.find(x => x.id === made.productId)
      const alert = p ? await notifyWholesaleNew(sb, [{ name: p.name, variant: p.variants[0]?.name ?? '', price: p.variants[0]?.price ?? p.price }]) : 'skipped'
      return NextResponse.json({ ok: true, created: made, map: sheet.map, products, alert })
    }
    return NextResponse.json({ error: 'action tidak sah' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
