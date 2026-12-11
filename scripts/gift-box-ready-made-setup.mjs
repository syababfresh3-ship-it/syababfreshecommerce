// Setup produk "Gift Box Ready Made (termasuk kurma)" — harga dari MASTER HARGA KURMA 2027 › Harga Giftbox 2027
// (kategori Ready-made). Model (11 Dis 2026, keputusan pemilik): SATU PRODUK = satu jenis kurma × satu saiz kotak;
// varian = kuantiti (1 / 10 / 50 / 100 / 300 kotak; Royal Dates: 1 kotak / 1 karton) pada harga tier sheet.
// Guna:  node scripts/gift-box-ready-made-setup.mjs            # dry-run
//        node scripts/gift-box-ready-made-setup.mjs --apply    # muat naik imej, aktifkan kategori gift-box, cipta produk+varian
//        node scripts/gift-box-ready-made-setup.mjs --rollback # padam SEMUA produk dalam kategori gift-box, kategori dimatikan
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
const APPLY = process.argv.includes('--apply'), ROLLBACK = process.argv.includes('--rollback')
const IMG_DIR = process.env.GIFT_IMG_DIR ?? '/private/tmp/claude-501/-Users-anas--Projects-syababfresh/7c722c08-0958-44c7-94f1-b9fc5aa7f742/scratchpad/gift-webp'
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

// Berat kena caj seunit (g): isi + anggaran kotak (100g lipat ~35 g, 200g ~50 g, 500g rigid ~120 g, 1 kg rigid ~180 g)
const W = { 100: 135, 110: 145, 200: 250, 250: 300, 500: 620, 1000: 1180 }
const SIZE_LABEL = g => (g >= 1000 ? `${g / 1000}kg` : `${g}g`)
const BOX_IMG = { 100: 'giftbox-100g', 200: 'giftbox-200g', 500: 'giftbox-500g', 1000: 'giftbox-1kg' }
const BOX_DESC = { 100: 'kotak lipat krim bermotif emas', 200: 'kotak lipat jingga bermotif geometri', 500: 'kotak rigid merah-krim bermotif mandala', 1000: 'kotak rigid biru tua beremas' }
const TIERS = [1, 10, 50, 100, 300]
// GIFT[jenis] = { kurma, sizes: { g: [harga tier 1, 10, 50, 100, 300] } }  — nilai sheet 2027
const GIFT = [
  ['libya-premium', 'Libya Premium', 'Libya Premium (Deglet Noor)', { 100: [5.00, 4.90, 4.50, 4.30, 4.00], 200: [9.80, 9.80, 9.50, 9.00, 8.50], 500: [29.00, 28.00, 27.00, 26.00, 25.00], 1000: [45.00, 44.00, 43.00, 42.00, 41.00] }],
  ['ajwa-aa', 'Ajwa AA', 'Ajwa AA Madinah', { 100: [9.00, 8.00, 7.00, 6.70, 6.50], 200: [14.00, 13.00, 12.00, 11.00, 10.50], 500: [29.00, 28.00, 27.00, 26.00, 25.00], 1000: [45.00, 44.00, 43.00, 42.00, 41.00] }],
  ['ajwa-a', 'Ajwa A', 'Ajwa A Madinah', { 100: [8.50, 7.50, 6.50, 6.20, 6.00], 200: [13.00, 12.00, 11.00, 10.00, 9.50], 500: [26.50, 25.50, 24.50, 23.50, 22.50], 1000: [40.00, 39.00, 38.00, 37.00, 36.00] }],
  ['ajwa-large', 'Ajwa Large', 'Ajwa Large Madinah', { 100: [11.00, 10.00, 9.00, 8.50, 7.50], 200: [16.00, 16.00, 15.00, 14.00, 13.00], 500: [34.00, 33.00, 32.00, 31.00, 30.00], 1000: [60.00, 58.00, 56.00, 54.00, 52.00] }],
  ['mariami-a', 'Mariami A', 'Mariami A', { 100: [5.50, 5.30, 5.00, 4.70, 4.30], 200: [11.00, 10.70, 10.00, 9.00, 8.00], 500: [30.00, 29.00, 28.00, 27.00, 26.00], 1000: [45.00, 44.00, 43.00, 42.00, 41.00] }],
  ['mariami-aa', 'Mariami AA', 'Mariami AA', { 100: [8.00, 8.00, 7.00, 6.00, 5.50], 200: [15.00, 15.00, 14.00, 13.00, 12.00], 500: [30.00, 30.00, 29.00, 28.00, 27.00], 1000: [44.00, 44.00, 43.50, 43.00, 42.00] }],
  ['safawi-a', 'Safawi A', 'Safawi A Madinah', { 100: [6.50, 6.50, 6.00, 5.50, 5.50], 200: [12.00, 12.00, 11.70, 11.50, 11.00], 500: [28.00, 28.00, 27.00, 26.00, 25.00], 1000: [45.00, 44.00, 43.00, 42.00, 40.00] }],
  ['medjoul', 'Medjoul', 'Medjoul Palestin', { 100: [14.00, 14.00, 13.00, 12.00, 11.00], 200: [28.00, 28.00, 27.00, 26.00, 25.00], 500: [56.00, 56.00, 55.00, 54.50, 54.00], 1000: [100.00, 100.00, 99.00, 98.00, 96.00] }],
]
// ROYAL: [slug, nama, kurma, saiz g, harga 1 kotak, harga/kotak karton, kuantiti karton, imej]
const ROYAL = [
  ['royal-dates-ajwa-premium-110g', 'Royal Dates Ajwa Premium 110g', 'Ajwa Aliyah', 110, 9.00, 8.50, 24, 'royal-ajwa-110g'],
  ['royal-dates-ajwa-premium-250g', 'Royal Dates Ajwa Premium 250g', 'Ajwa Aliyah', 250, 19.00, 16.00, 24, 'royal-ajwa-250g'],
  ['royal-dates-ajwa-premium-500g', 'Royal Dates Ajwa Premium 500g', 'Ajwa Aliyah', 500, 35.00, 30.00, 12, 'royal-ajwa-500g'],
  ['royal-dates-mariami-premium-100g', 'Royal Dates Mariami Premium 100g', 'Mariami', 100, 9.00, 8.00, 24, 'royal-mariami-100g'],
  ['royal-dates-mariami-premium-250g', 'Royal Dates Mariami Premium 250g', 'Mariami', 250, 17.00, 16.00, 24, 'royal-mariami-250g'],
  ['royal-dates-mariami-premium-500g', 'Royal Dates Mariami Premium 500g', 'Mariami', 500, 29.00, 27.00, 12, 'royal-mariami-500g'],
  ['royal-dates-safawi-premium-100g', 'Royal Dates Safawi Premium 100g', 'Safawi', 100, 9.00, 8.00, 24, 'royal-safawi-100g'],
  ['royal-dates-safawi-premium-250g', 'Royal Dates Safawi Premium 250g', 'Safawi', 250, 17.00, 16.00, 24, 'royal-safawi-250g'],
  ['royal-dates-safawi-premium-500g', 'Royal Dates Safawi Premium 500g', 'Safawi', 500, 29.00, 27.00, 12, 'royal-safawi-500g'],
  ['royal-dates-mix-4-in-1-1kg', 'Royal Dates Mix 4 in 1 (1kg)', 'campuran 4 jenis (Ajwa, Mariami, Safawi, Medjoul)', 1000, 79.00, 70.00, 6, 'royal-mix-1kg'],
]
const STOCK = { 1: 50, 10: 20, 50: 5, 100: 3, 300: 1, 24: 10, 12: 10, 6: 10 }
const SIZE_SORT = { 100: 0, 110: 0, 200: 10, 250: 10, 500: 20, 1000: 30 }
const money = n => `RM${n.toFixed(2)}`
const bulkNote = g => (g >= 500 ? '\n\nTier 100 dan 300 kotak melebihi had 30 kg Pos Laju: Lembah Klang boleh pilih hari sama, kawasan lain kos penghantaran dikira ikut berat semasa checkout dan penghantaran diatur selepas pesanan disahkan.' : '')

const PRODUCTS = []
GIFT.forEach(([key, label, kurma, sizes], ti) => {
  for (const [gs, prices] of Object.entries(sizes)) {
    const g = Number(gs)
    PRODUCTS.push({
      slug: `gift-box-kurma-${key}-${SIZE_LABEL(g)}`, name: `Gift Box Kurma ${label} ${SIZE_LABEL(g)}`, images: [BOX_IMG[g]], sort: SIZE_SORT[g] + ti,
      description: `Kotak hadiah kurma ${kurma} ${SIZE_LABEL(g)} siap sedia — ${BOX_DESC[g]} reka bentuk Ramadan Kareem standard SyababFresh, kurma dibungkus kemas dalam ziplock di dalam kotak. Sesuai untuk hadiah raya, buah tangan ziarah, cenderahati majlis, door gift dan bingkisan korporat.\n\nHarga ikut kuantiti: 1 kotak ${money(prices[0])} · 10 kotak ${money(prices[1])}/kotak · 50 kotak ${money(prices[2])}/kotak · 100 kotak ${money(prices[3])}/kotak · 300 kotak ${money(prices[4])}/kotak. Pilih tier dalam varian. Mahu logo atau reka bentuk syarikat anda sendiri? Lihat Gift Box custom di kurma.syababfresh.my.${bulkNote(g)}`,
      variants: TIERS.map((q, t) => ({ name: q === 1 ? '1 kotak' : `${q} kotak (${money(prices[t])}/kotak)`, price: Math.round(prices[t] * q * 100) / 100, weight_grams: W[g] * q, stock: STOCK[q] })),
    })
  }
})
ROYAL.forEach(([slug, name, kurma, g, unit, bulk, qty, img], i) => PRODUCTS.push({
  slug, name, images: [img], sort: 40 + i,
  description: `${name} — kurma ${kurma} premium dalam kotak jenama The Royale Dates, siap untuk dihadiahkan. Pilihan mudah untuk buah tangan, door gift majlis dan agihan Ramadan.\n\nHarga: 1 kotak ${money(unit)} · 1 karton (${qty} kotak) ${money(bulk)}/kotak. Untuk kuantiti lebih besar atau kotak dengan logo syarikat, hubungi kami di WhatsApp.`,
  variants: [{ name: '1 kotak', price: unit, weight_grams: W[g], stock: STOCK[1] }, { name: `1 karton · ${qty} kotak (${money(bulk)}/kotak)`, price: Math.round(bulk * qty * 100) / 100, weight_grams: W[g] * qty, stock: STOCK[qty] }],
}))

const { data: cat } = await sb.from('categories').select('id,slug,is_active').eq('slug', 'gift-box').single()
if (!cat) { console.error('kategori gift-box tiada'); process.exit(1) }

if (ROLLBACK) {
  const { data: ps } = await sb.from('products').select('id,slug').eq('category_id', cat.id)
  const ids = (ps ?? []).map(p => p.id)
  if (ids.length) {
    const v = await sb.from('product_variants').delete({ count: 'exact' }).in('product_id', ids); console.log('varian dipadam:', v.count, v.error?.message ?? '')
    const p = await sb.from('products').delete({ count: 'exact' }).in('id', ids); console.log('produk dipadam:', p.count, p.error?.message ?? '', ps.map(x => x.slug).join(', '))
  } else console.log('tiada produk dalam kategori gift-box')
  const c = await sb.from('categories').update({ is_active: false }).eq('id', cat.id); console.log('kategori gift-box dimatikan', c.error?.message ?? '')
  process.exit(0)
}

let n = 0
for (const p of PRODUCTS) { n += p.variants.length; console.log(`${String(p.sort).padStart(2)} ${p.slug.padEnd(38)} dari ${money(p.variants[0].price).padStart(9)}  [${p.images[0]}]  ${p.variants.map(v => v.name.split(' (')[0] + '=' + money(v.price)).join(' · ')}`) }
console.log(`\n${PRODUCTS.length} produk, ${n} varian. Kategori gift-box: ${cat.is_active ? 'aktif' : 'TIDAK aktif (akan diaktifkan)'}`)
if (!APPLY) { console.log('Dry-run sahaja. Tambah --apply untuk tulis.'); process.exit(0) }

const urls = {}
for (const name of new Set(PRODUCTS.flatMap(p => p.images))) {
  const file = `giftbox-ready-${name}.webp`
  const { error } = await sb.storage.from('product-images').upload(file, readFileSync(`${IMG_DIR}/${name}.webp`), { contentType: 'image/webp', upsert: true })
  if (error) { console.error('muat naik gagal', file, error.message); process.exit(1) }
  urls[name] = sb.storage.from('product-images').getPublicUrl(file).data.publicUrl
}
console.log(`imej dimuat naik: ${Object.keys(urls).length}`)
if (!cat.is_active) { const { error } = await sb.from('categories').update({ is_active: true }).eq('id', cat.id); if (error) { console.error(error.message); process.exit(1) }; console.log('kategori gift-box diaktifkan') }
let created = 0
for (const p of PRODUCTS) {
  const { data: exist } = await sb.from('products').select('id').eq('slug', p.slug).maybeSingle()
  if (exist) { console.log('langkau (dah wujud):', p.slug); continue }
  const images = p.images.map(i => urls[i])
  const { data: row, error } = await sb.from('products').insert({
    name: p.name, slug: p.slug, description: p.description, price: p.variants[0].price, unit: 'kotak',
    image_url: images[0], images, is_active: true, is_featured: false, sort_order: p.sort, category_id: cat.id,
    is_shippable: true, weight_grams: p.variants[0].weight_grams, show_in_storefront: true, is_cold: false, affiliate_pct: 0,
  }).select('id').single()
  if (error) { console.error('produk gagal', p.slug, error.message); process.exit(1) }
  const { error: ve } = await sb.from('product_variants').insert(p.variants.map((v, i) => ({ product_id: row.id, name: v.name, price: v.price, weight_grams: v.weight_grams, stock: v.stock, is_active: true, sort_order: i, free_shipping: false })))
  if (ve) { console.error('varian gagal', p.slug, ve.message); process.exit(1) }
  created++
}
console.log(`SIAP — ${created} produk dicipta`)
