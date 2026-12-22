// Kedai kurma satu page di subdomain (kurma.syababfresh.my/shop → route /kurma/shop).
// Keputusan pemilik 23 Okt 2026: subdomain jual terus produk KERING sahaja — kurma, serunding,
// buah kering, kismis, kacang — tanpa buah segar. Page utama subdomain kekal gift box (iklan
// Ramadan message-match); /shop ditambah sebagai tab. Beli guna troli & checkout kedai sedia ada
// (useCartStore → /cart → /checkout) yang dilalukan terus pada hos kurma oleh proxy.
// Fail ini client-safe (tiada DB) — konfigurasi + copy + jenis. Data: lib/kurma-shop-data.ts.
// 14 Dis 2026: Gift Box Ready Made diasingkan ke page sendiri /ready-made (READY_MADE_*) — /shop = runcit kering sahaja.
import type { Product, ProductVariant } from '@/types'

export type ShopProduct = Product & { product_variants: ProductVariant[] }
export interface ShopSection { id: string; title: string; slug: string; products: ShopProduct[] }

/** Seksyen ikut susunan papar. `slugs` = slug kategori DB (produk dalam kategori itu masuk seksyen ini). */
export const SHOP_SECTIONS: { id: string; title: string; slugs: string[] }[] = [
  { id: 'ajwa', title: 'Kurma Ajwa', slugs: ['kurma-ajwa'] },
  { id: 'safawi', title: 'Kurma Safawi', slugs: ['kurma-safawi'] },
  { id: 'medjoul', title: 'Kurma Medjoul', slugs: ['kurma-medjoul'] },
  { id: 'mariami', title: 'Kurma Mariami', slugs: ['kurma-mariami'] },
  { id: 'sukkari', title: 'Kurma Sukkari', slugs: ['kurma-sukkari'] },
  // 22 Dis 2026: set/bundle (Kurma 3/4/5 Sahabat) — kategori ini wujud sejak seed 035 tapi tak pernah disenaraikan di sini,
  // jadi produknya aktif + show_in_storefront tapi tak keluar di /shop.
  { id: 'set-bundle', title: 'Kurma Set & Bundle', slugs: ['kurma-set-bundle'] },
  // 'kurma' (induk) — produk yang diletak terus di induk, bukan sub-kategori
  { id: 'kurma-lain', title: 'Kurma Lain-lain', slugs: ['kurma-lain-lain', 'kurma'] },
  { id: 'serunding', title: 'Serunding', slugs: ['serunding'] },
  { id: 'buah-kering', title: 'Buah Kering', slugs: ['buah-kering'] },
  { id: 'kismis', title: 'Kismis', slugs: ['kismis'] },
  { id: 'kacang', title: 'Kacang', slugs: ['kacang'] },
]
// Sengaja TIADA: 'kurma-muda-segar' (Libya Fresh Gred 2/3 dll = kurma muda rantai sejuk, bukan barang kering).
// Nak paparkan: tambah { id: 'kurma-muda', title: 'Kurma Muda & Segar', slugs: ['kurma-muda-segar'] } di atas.

/** Gift box ready made (kategori `gift-box`, 10 Dis 2026) — page sendiri /ready-made sejak 14 Dis 2026 (dulu seksyen #gift-box dalam /shop). */
export const READY_MADE_SECTION: { id: string; title: string; slugs: string[] } = { id: 'gift-box', title: 'Gift Box Ready Made', slugs: ['gift-box'] }

/** Produk dikecualikan walau kategorinya masuk (slug produk). Ubah di sini.
 *  22 Dis 2026: 'kurma-sejuk-beku' dikeluarkan dari senarai — pemilik mahu ia dijual di /shop. Selamat kerana kos
 *  penghantaran dikira di server ikut products.is_cold (delivery-quote), bukan ikut page asal item. */
export const SHOP_EXCLUDE_PRODUCT_SLUGS: string[] = []

export const SHOP_META = {
  title: 'Beli Kurma Online — Ajwa, Safawi, Medjoul & Lagi | SyababFresh',
  description:
    'Kedai kurma online SyababFresh: Ajwa, Safawi, Medjoul, Mariami, Sukkari, set kurma, serunding, buah kering, kismis & kacang. Pilih saiz, bayar online, pos ke pintu rumah.',
}

export const SHOP_WA_TEXT =
  'Salam Syabab Dates 👋\n\nSaya nak beli kurma dari kedai online (Shop). Boleh bantu?\n\nProduk: ___\nSaiz / kuantiti: ___\nHantar ke (negeri): ___'

export const rm2 = (n: number) => `RM${Number(n).toFixed(2)}`

// FAQ pembeli kurma — dipapar dalam UI /kurma/shop DAN dihantar sebagai FAQPage JSON-LD
// (faqPageSchema guna q/a sahaja; `link` hanya untuk UI). Fakta: artikel jenis-kurma-malaysia,
// GIFT_FAQ (lead time ~2 minggu, min 50 kotak), RAMADAN.deadline, borong-pricing (karton 5kg/3kg).
export interface ShopFaq { q: string; a: string; link?: { host: 'kurma' | 'shop'; path: string; label: string } }
export const SHOP_FAQ: ShopFaq[] = [
  {
    q: 'Apa beza kurma Ajwa, Safawi, Medjoul, Mariami & Sukkari?',
    a: 'Ajwa (Madinah) hitam, lembut dan manis halus — paling dicari menjelang Ramadan. Safawi (Madinah) hitam memanjang dengan sedikit nota karamel, lebih berpatutan. Medjoul paling besar dan berisi, rasa paling berkaramel. Mariami kurma harian yang lembut berkulit nipis, mesra kanak-kanak dan warga emas. Sukkari (Arab Saudi) keemasan dan paling manis, ada versi kering dan Rotab.',
    link: { host: 'shop', path: '/panduan/jenis-kurma-malaysia', label: 'Baca panduan penuh jenis kurma' },
  },
  {
    q: 'Berapa lama penghantaran kurma ke seluruh Malaysia?',
    a: 'Lembah Klang biasanya sampai dalam 24 jam selepas pesanan disahkan. Negeri lain, termasuk Sabah & Sarawak, 1–3 hari bekerja melalui kurier. Kos penghantaran dikira di checkout ikut poskod dan berat, dan anda terima nombor tracking bila bungkusan dihantar.',
  },
  {
    q: 'Macam mana nak simpan kurma supaya tahan lama?',
    a: 'Simpan dalam bekas tertutup di tempat sejuk dan gelap. Dalam cuaca Malaysia, peti sejuk lebih selamat terutama untuk kurma lembap seperti Medjoul dan Ajwa gred besar. Rotab dan kurma muda disimpan sejuk beku dan dikeluarkan sedikit demi sedikit. Kurma yang mengeras masih boleh dimakan — kukus sebentar atau simpan semalaman bersama sekeping roti dalam bekas tertutup.',
    link: { host: 'shop', path: '/panduan/kurma-medjool-vs-ajwa', label: 'Kurma Medjool vs Ajwa: beza, pilihan & cara simpan' },
  },
  {
    q: 'Boleh beli kurma sebagai gift atau hadiah?',
    a: 'Boleh. Untuk hadiah individu, pilih kurma di page ini dan masukkan alamat penerima di checkout. Untuk gift kurma berjenama dengan logo syarikat (minimum 50 kotak, harga termasuk kurma, design percuma), lihat page Gift Box Kurma.',
    link: { host: 'kurma', path: '/', label: 'Lihat gift box kurma custom' },
  },
  {
    q: 'Bila patut order kurma untuk Ramadan?',
    a: 'Ramadan 1448H dijangka bermula sekitar 8 Februari 2027. Untuk stok runcit, order dari pertengahan Januari supaya pilihan gred dan saiz masih lengkap dan bungkusan sampai sebelum hari pertama puasa. Untuk gift box custom, tempah sebelum 1 Februari 2027 kerana proses design, cetak dan bungkus mengambil lebih kurang 2 minggu bekerja.',
    link: { host: 'shop', path: '/panduan/bila-order-kurma-ramadan-2027', label: 'Lihat timeline lengkap order kurma Ramadan 2027' },
  },
  {
    q: 'Ada harga borong untuk kuantiti banyak?',
    a: 'Ada. Kurma borong dijual ikut karton (5kg sekarton, Sukkari 3kg) untuk kedai, bazar, masjid dan agen. Harga borong muktamad ikut kuantiti dan stok semasa — mohon senarai harga di page Kurma Borong atau terus WhatsApp kami.',
    link: { host: 'kurma', path: '/borong', label: 'Lihat kurma borong & program agen' },
  },
]


// ── Gift Box Ready Made — /ready-made (14 Dis 2026) ───────────────────────────
// Keputusan pemilik: asingkan dari /shop — pembeli hadiah ≠ pembeli runcit, menu "Ready Made" jadi tab sebenar
// (dulu anchor /shop#gift-box, tab "Shop" yang aktif), dan URL sendiri untuk carian "gift box kurma siap".
export const READY_MADE_META = {
  title: 'Gift Box Kurma Ready Made — Siap Hantar, Beli dari 1 Kotak | SyababFresh',
  description:
    'Gift box kurma siap bungkus: Libya, Ajwa, Safawi, Mariami, Medjoul & Royal Dates dalam kotak 100g hingga 1kg. Harga ikut kuantiti, bayar online, pos ke seluruh Malaysia.',
}
export const READY_MADE_WA_TEXT =
  'Salam Syabab Dates 👋\n\nSaya nak order gift box kurma ready made. Boleh bantu?\n\nSaiz kotak / jenis kurma: ___\nKuantiti: ___\nHantar ke (negeri): ___'

/** Kumpulan ikut saiz kotak (token saiz dalam nama; Royal Dates berasingan) — pelanggan banding jenis kurma pada saiz sama. */
export function readyMadeGroups<T extends { name: string }>(products: T[]): { label: string; slug: string; products: T[] }[] {
  const order = ['Kotak 100g', 'Kotak 200g', 'Kotak 500g', 'Kotak 1kg', 'Royal Dates']
  const of = (p: T) => /royal dates/i.test(p.name) ? 'Royal Dates'
    : /\b1kg\b/i.test(p.name) ? 'Kotak 1kg' : /\b500g\b/i.test(p.name) ? 'Kotak 500g' : /\b200g\b/i.test(p.name) ? 'Kotak 200g' : /\b100g\b/i.test(p.name) ? 'Kotak 100g' : 'Lain-lain'
  const map = new Map<string, T[]>()
  for (const p of products) { const k = of(p); if (!map.has(k)) map.set(k, []); map.get(k)!.push(p) }
  return [...order, 'Lain-lain'].filter(k => map.has(k)).map(k => ({ label: k, slug: k.toLowerCase().replace(/\s+/g, '-'), products: map.get(k)! }))
}

// FAQ pembeli gift box ready made — UI + FAQPage JSON-LD. Fakta: tier kuantiti bermula 1 kotak (Sheet Giftbox 2027
// Ready-made @1/10/50/100/300), custom = min 50 kotak & ~2 minggu (GIFT_FAQ), penghantaran sama seperti SHOP_FAQ.
export const READY_MADE_FAQ: ShopFaq[] = [
  {
    q: 'Apa beza gift box ready made dengan custom gift box?',
    a: 'Ready made guna design kotak sedia ada — boleh beli terus dari 1 kotak, bayar online dan dihantar seperti pesanan biasa. Custom gift box pula dicetak dengan logo dan design anda sendiri, minimum 50 kotak, dan ambil lebih kurang 2 minggu bekerja untuk design, cetak dan bungkus.',
    link: { host: 'kurma', path: '/', label: 'Lihat custom gift box berjenama' },
  },
  {
    q: 'Harga ikut kuantiti ke?',
    a: 'Ya. Setiap produk ada beberapa tier kuantiti — pilih pada butang "Pilih saiz" dan harga sekotak turun bila kuantiti naik. Untuk kuantiti melebihi tier tertinggi, WhatsApp kami untuk sebut harga.',
  },
  {
    q: 'Saiz kotak dan jenis kurma apa yang ada?',
    a: 'Kotak 100g, 200g, 500g dan 1kg untuk kurma Libya, Ajwa, Mariami, Safawi dan Medjoul, serta set Royal Dates. Jenis dan berat kurma tertera pada nama setiap produk; kotak dikumpul ikut saiz supaya senang banding.',
  },
  {
    q: 'Berapa lama penghantaran gift box?',
    a: 'Lembah Klang biasanya sampai dalam 24 jam selepas pesanan disahkan; negeri lain termasuk Sabah & Sarawak 1–3 hari bekerja melalui kurier. Kos penghantaran dikira di checkout ikut poskod dan berat, dan anda terima nombor tracking bila dihantar.',
  },
]
