// Setup produk "Gift Box Ready Made (termasuk kurma)" — harga dari MASTER HARGA KURMA 2027 › Harga Giftbox 2027
// (kategori Ready-made, 10 Dis 2026). Harga unit = tier kuantiti 1; varian "N kotak" = tier kuantiti 10 (Royal Dates: 24/12/6).
// Guna:  node scripts/gift-box-ready-made-setup.mjs            # dry-run (senarai sahaja)
//        node scripts/gift-box-ready-made-setup.mjs --apply    # muat naik imej, aktifkan kategori gift-box, cipta produk+varian
//        node scripts/gift-box-ready-made-setup.mjs --rollback # padam semua yang dicipta (ikut slug), kategori gift-box dimatikan semula
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
const APPLY = process.argv.includes('--apply'), ROLLBACK = process.argv.includes('--rollback')
const IMG_DIR = process.env.GIFT_IMG_DIR ?? '/private/tmp/claude-501/-Users-anas--Projects-syababfresh/7c722c08-0958-44c7-94f1-b9fc5aa7f742/scratchpad/gift-webp'
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

// Berat kena caj (g): isi + anggaran kotak (100g kotak lipat ~35 g, 200g ~50 g, 500g rigid ~120 g, 1 kg rigid ~180 g)
const W = { 100: 135, 110: 145, 200: 250, 250: 300, 500: 620, 1000: 1180 }
const BOX_IMG = { 100: 'giftbox-100g', 200: 'giftbox-200g', 500: 'giftbox-500g', 1000: 'giftbox-1kg' }
// sizes: [berat_g, harga unit, harga/kotak tier pukal, kuantiti pukal]
const gift = (slug, name, kurma, sizes, extra = '') => ({
  slug, name, images: [...new Set(sizes.map(s => BOX_IMG[s[0]]))],
  description: `Kotak hadiah kurma ${kurma} siap sedia — reka bentuk Ramadan Kareem standard SyababFresh, kurma dibungkus kemas dalam ziplock di dalam kotak. Sesuai untuk hadiah raya, buah tangan ziarah, cenderahati majlis, door gift dan bingkisan korporat.${extra}\n\nPilih saiz 100g, 200g, 500g atau 1kg. Untuk 10 kotak ke atas, pilih varian "10 kotak" — harga pukal 50, 100 dan 300 kotak lebih rendah lagi, hubungi kami di WhatsApp. Mahu logo atau reka bentuk syarikat anda sendiri? Lihat Gift Box custom di kurma.syababfresh.my.`,
  variants: sizes.flatMap(([g, unit, bulk, qty]) => [
    { name: g >= 1000 ? `${g / 1000}kg` : `${g}g`, price: unit, weight_grams: W[g], stock: 50 },
    { name: `${qty} kotak ${g >= 1000 ? `${g / 1000}kg` : `${g}g`} (RM${bulk.toFixed(2)}/kotak)`, price: Math.round(bulk * qty * 100) / 100, weight_grams: W[g] * qty, stock: 20 },
  ]),
})
const royal = (slug, name, kurma, sizes) => ({
  slug, name, images: sizes.map(s => s[4]),
  description: `${name} — kurma ${kurma} premium dalam kotak jenama The Royale Dates, siap untuk dihadiahkan. Pilihan mudah untuk buah tangan, door gift majlis dan agihan Ramadan.\n\nHarga kotak tunggal dan harga pukal mengikut karton disenaraikan dalam varian. Untuk kuantiti lebih besar atau kotak dengan logo syarikat, hubungi kami di WhatsApp.`,
  variants: sizes.flatMap(([g, unit, bulk, qty]) => [
    { name: g >= 1000 ? `${g / 1000}kg` : `${g}g`, price: unit, weight_grams: W[g], stock: 50 },
    { name: `${qty} kotak ${g >= 1000 ? `${g / 1000}kg` : `${g}g`} (RM${bulk.toFixed(2)}/kotak)`, price: Math.round(bulk * qty * 100) / 100, weight_grams: W[g] * qty, stock: 20 },
  ]),
})
const PRODUCTS = [
  gift('gift-box-kurma-libya-premium', 'Gift Box Kurma Libya Premium', 'Libya Premium (Deglet Noor)', [[100, 5.00, 4.90, 10], [200, 9.80, 9.80, 10], [500, 29.00, 28.00, 10], [1000, 45.00, 44.00, 10]]),
  gift('gift-box-kurma-ajwa-aa', 'Gift Box Kurma Ajwa AA', 'Ajwa AA Madinah', [[100, 9.00, 8.00, 10], [200, 14.00, 13.00, 10], [500, 29.00, 28.00, 10], [1000, 45.00, 44.00, 10]]),
  gift('gift-box-kurma-ajwa-a', 'Gift Box Kurma Ajwa A', 'Ajwa A Madinah', [[100, 8.50, 7.50, 10], [200, 13.00, 12.00, 10], [500, 26.50, 25.50, 10], [1000, 40.00, 39.00, 10]]),
  gift('gift-box-kurma-ajwa-large', 'Gift Box Kurma Ajwa Large', 'Ajwa Large Madinah', [[100, 11.00, 10.00, 10], [200, 16.00, 16.00, 10], [500, 34.00, 33.00, 10], [1000, 60.00, 58.00, 10]]),
  gift('gift-box-kurma-mariami-a', 'Gift Box Kurma Mariami A', 'Mariami A', [[100, 5.50, 5.30, 10], [200, 11.00, 10.70, 10], [500, 30.00, 29.00, 10], [1000, 45.00, 44.00, 10]]),
  gift('gift-box-kurma-mariami-aa', 'Gift Box Kurma Mariami AA', 'Mariami AA', [[100, 8.00, 8.00, 10], [200, 15.00, 15.00, 10], [500, 30.00, 30.00, 10], [1000, 44.00, 44.00, 10]]),
  gift('gift-box-kurma-safawi-a', 'Gift Box Kurma Safawi A', 'Safawi A Madinah', [[100, 6.50, 6.50, 10], [200, 12.00, 12.00, 10], [500, 28.00, 28.00, 10], [1000, 45.00, 44.00, 10]]),
  gift('gift-box-kurma-medjoul', 'Gift Box Kurma Medjoul', 'Medjoul Palestin', [[100, 14.00, 14.00, 10], [200, 28.00, 28.00, 10], [500, 56.00, 56.00, 10], [1000, 100.00, 100.00, 10]]),
  royal('royal-dates-ajwa-premium', 'Royal Dates Ajwa Premium', 'Ajwa Aliyah', [[110, 9.00, 8.50, 24, 'royal-ajwa-110g'], [250, 19.00, 16.00, 24, 'royal-ajwa-250g'], [500, 35.00, 30.00, 12, 'royal-ajwa-500g']]),
  royal('royal-dates-mariami-premium', 'Royal Dates Mariami Premium', 'Mariami', [[100, 9.00, 8.00, 24, 'royal-mariami-100g'], [250, 17.00, 16.00, 24, 'royal-mariami-250g'], [500, 29.00, 27.00, 12, 'royal-mariami-500g']]),
  royal('royal-dates-safawi-premium', 'Royal Dates Safawi Premium', 'Safawi', [[100, 9.00, 8.00, 24, 'royal-safawi-100g'], [250, 17.00, 16.00, 24, 'royal-safawi-250g'], [500, 29.00, 27.00, 12, 'royal-safawi-500g']]),
  royal('royal-dates-mix-4-in-1', 'Royal Dates Mix 4 in 1', 'campuran 4 jenis (Ajwa, Mariami, Safawi, Medjoul)', [[1000, 79.00, 70.00, 6, 'royal-mix-1kg']]),
]

const { data: cat } = await sb.from('categories').select('id,slug,is_active').eq('slug', 'gift-box').single()
if (!cat) { console.error('kategori gift-box tiada'); process.exit(1) }

if (ROLLBACK) {
  const slugs = PRODUCTS.map(p => p.slug)
  const { data: ps } = await sb.from('products').select('id,slug').in('slug', slugs)
  const ids = (ps ?? []).map(p => p.id)
  if (ids.length) {
    const v = await sb.from('product_variants').delete({ count: 'exact' }).in('product_id', ids); console.log('varian dipadam:', v.count, v.error?.message ?? '')
    const p = await sb.from('products').delete({ count: 'exact' }).in('id', ids); console.log('produk dipadam:', p.count, p.error?.message ?? '')
  } else console.log('tiada produk untuk dipadam')
  const c = await sb.from('categories').update({ is_active: false }).eq('id', cat.id); console.log('kategori gift-box dimatikan', c.error?.message ?? '')
  process.exit(0)
}

let n = 0
for (const p of PRODUCTS) { n += p.variants.length; console.log(`${p.slug.padEnd(32)} ${p.name.padEnd(30)} dari RM${Math.min(...p.variants.map(v => v.price)).toFixed(2)}  imej [${p.images.join(', ')}]`); for (const v of p.variants) console.log(`    ${v.name.padEnd(36)} RM${v.price.toFixed(2).padStart(8)}  ${v.weight_grams} g  stok ${v.stock}`) }
console.log(`\n${PRODUCTS.length} produk, ${n} varian. Kategori gift-box: ${cat.is_active ? 'aktif' : 'TIDAK aktif (akan diaktifkan)'}`)
if (!APPLY) { console.log('Dry-run sahaja. Tambah --apply untuk tulis.'); process.exit(0) }

// 1) imej → storage (upsert, nama tetap supaya idempotent)
const urls = {}
for (const name of new Set(PRODUCTS.flatMap(p => p.images))) {
  const file = `giftbox-ready-${name}.webp`
  const { error } = await sb.storage.from('product-images').upload(file, readFileSync(`${IMG_DIR}/${name}.webp`), { contentType: 'image/webp', upsert: true })
  if (error) { console.error('muat naik gagal', file, error.message); process.exit(1) }
  urls[name] = sb.storage.from('product-images').getPublicUrl(file).data.publicUrl
}
console.log(`imej dimuat naik: ${Object.keys(urls).length}`)
// 2) kategori
if (!cat.is_active) { const { error } = await sb.from('categories').update({ is_active: true }).eq('id', cat.id); if (error) { console.error(error.message); process.exit(1) }; console.log('kategori gift-box diaktifkan') }
// 3) produk + varian (langkau slug yang dah wujud)
let sort = 0
for (const p of PRODUCTS) {
  const { data: exist } = await sb.from('products').select('id').eq('slug', p.slug).maybeSingle()
  if (exist) { console.log('langkau (dah wujud):', p.slug); continue }
  const images = p.images.map(i => urls[i])
  const { data: row, error } = await sb.from('products').insert({
    name: p.name, slug: p.slug, description: p.description, price: Math.min(...p.variants.map(v => v.price)), unit: 'kotak',
    image_url: images[0], images, is_active: true, is_featured: false, sort_order: sort++, category_id: cat.id,
    is_shippable: true, weight_grams: p.variants[0].weight_grams, show_in_storefront: true, is_cold: false, affiliate_pct: 0,
  }).select('id').single()
  if (error) { console.error('produk gagal', p.slug, error.message); process.exit(1) }
  const { error: ve } = await sb.from('product_variants').insert(p.variants.map((v, i) => ({ product_id: row.id, name: v.name, price: v.price, weight_grams: v.weight_grams, stock: v.stock, is_active: true, sort_order: i, free_shipping: false })))
  if (ve) { console.error('varian gagal', p.slug, ve.message); process.exit(1) }
  console.log('dicipta:', p.slug, row.id)
}
console.log('SIAP')
