// ============================================================
// borong-fruit — harga borong BUAH dari sheet "Hermes - Invois Syababfresh › Harga Borong" (gid 5005).
// Pure (klien & server). Disimpan di app_settings.borong_fruit (borong-fruit-server.ts).
// Kolum sheet: Buah · Corak carian · Saiz karton · Unit runcit sekarton · Harga runcit seunit · Tambahan kos ·
//              Harga dapat (RM/ktn) · Tarikh invois · Pembekal · Kos sekarton · Borong 3–9 · Borong 10–29 · Borong 30+ · … · Semakan
// POS guna tier 3–9 (paling mahal) sebagai harga tetap (keputusan pemilik 29 Nov 2026).
// ============================================================
export const BORONG_FRUIT_KEY = 'borong_fruit'

export interface FruitRow {
  name: string; carton: string; unitsPerCtn: number | null; retailUnit: number | null; costCtn: number | null
  tier1: number | null; tier2: number | null; tier3: number | null; supplier: string | null; invoiceDate: string | null; check: string | null
}
/** Pemetaan satu baris sheet → produk/varian POS. skip = sengaja tidak dihantar (cth saiz yang tak dijual). */
export interface FruitMap { productId: string | null; variantId: string | null; skip?: boolean }
export interface FruitSheet { source_gid: string; fetched_at: string; rows: FruitRow[]; map: Record<string, FruitMap>; pushed_at: string | null }

export const fruitRowKey = (r: { name: string }) => r.name.trim().toLowerCase()

/** CSV ringkas dengan sokongan petikan ("a,b" / "" sebagai petikan literal). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c; continue }
    if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row) }
  return rows
}

const num = (v: string | undefined): number | null => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return v && Number.isFinite(n) ? n : null }

export function parseFruitCsv(csv: string): FruitRow[] {
  const grid = parseCsv(csv)
  const hi = grid.findIndex(r => r.some(c => /^buah$/i.test(c.trim())) && r.some(c => /borong\s*3/i.test(c)))
  if (hi < 0) throw new Error('Baris tajuk "Buah … Borong 3–9 ktn" tidak dijumpai dalam sheet')
  const head = grid[hi].map(c => c.trim().toLowerCase())
  const col = (re: RegExp) => head.findIndex(h => re.test(h))
  const cName = col(/^buah$/), cCarton = col(/saiz karton/), cUnits = col(/unit runcit/), cRetail = col(/harga runcit/), cCost = col(/kos sekarton/)
  const cT1 = col(/borong\s*3/), cT2 = col(/borong\s*10/), cT3 = col(/borong\s*30/), cSup = col(/pembekal/), cDate = col(/tarikh invois/), cCheck = col(/semakan/)
  const rows: FruitRow[] = []
  for (const r of grid.slice(hi + 1)) {
    const name = (r[cName] ?? '').trim()
    if (!name) continue
    rows.push({
      name, carton: (r[cCarton] ?? '').trim(), unitsPerCtn: num(r[cUnits]), retailUnit: num(r[cRetail]), costCtn: num(r[cCost]),
      tier1: num(r[cT1]), tier2: num(r[cT2]), tier3: num(r[cT3]), supplier: (r[cSup] ?? '').trim() || null, invoiceDate: (r[cDate] ?? '').trim() || null, check: cCheck >= 0 ? ((r[cCheck] ?? '').trim() || null) : null,
    })
  }
  return rows
}

/** Token nama untuk padanan automatik (sinonim BM/EN dinormalkan). */
export function nameTokens(s: string): Set<string> {
  const syn: Record<string, string> = { epal: 'apple', oren: 'orange', ceri: 'cherry', kesemak: 'persimmon', 'pisang': 'pisang', kaki: 'kaki', hijau: 'green', merah: 'red' }
  return new Set(s.toLowerCase().replace(/[()\[\]·,/]/g, ' ').replace(/\bborong\b/g, '').split(/\s+/).map(t => t.replace(/[^a-z0-9.]/g, ''))
    .filter(t => t.length > 1 && !STOP_TOKENS.has(t) && !/^\d+(\.\d+)?(kg|g|x\d+|biji|pcs|pack|pek)?$/.test(t)).map(t => syn[t] ?? t))
}
// Kata henti: negara/asal, kata sifat & unit — bukan identiti buah. Tanpa ini "Aprikot South Africa" dipadankan ke
// "Ceri South Africa Borong" (2 token sepunya) dan harga salah dihantar ke POS (ditemui 3 Dis 2026, cron borong-fruit-sync).
const STOP_TOKENS = new Set(['biji', 'ctn', 'kg', 'bakul', 'kotak', 'box', 'pack', 'pek', 'loose', 'sahkan', 'south', 'africa', 'usa', 'us', 'america', 'amerika',
  'australia', 'aust', 'china', 'cn', 'egypt', 'mesir', 'peru', 'nz', 'zealand', 'new', 'chile', 'korea', 'japan', 'jepun', 'thailand', 'thai', 'malaysia', 'rompin',
  'perlis', 'turki', 'turkey', 'uzbek', 'import', 'imported', 'premium', 'fresh', 'segar', 'gred', 'grade', 'size', 'saiz', 'jumbo', 'besar', 'kecil', 'small', 'large', 'medium', 'xl', 'xxl', 'the', 'dan', 'and'])

/** Cadangan kategori untuk produk buah borong baharu, ikut kata kunci nama. */
export function suggestCategorySlug(name: string): string {
  const n = name.toLowerCase()
  if (/anggur|grape|muscat|finger/.test(n)) return 'anggur'
  if (/limau|oren|orange|lemon|navel|valencia|sunkist/.test(n)) return 'sitrus'
  if (/apple|epal|pear/.test(n)) return 'epal-pear'
  if (/ceri|cherry/.test(n)) return 'ceri'
  if (/delima|pomegranate/.test(n)) return 'delima'
  if (/mata kucing|longan|durian|rambutan|pisang kaki|kesemak|ubi/.test(n)) return 'buah-tempatan'
  return 'buah-import'
}

/** Nama varian POS dari kolum "Saiz karton (pack/loose)" — penuh seperti sheet supaya team sale tak keliru
 *  (pemilik 29 Nov: "Donut Peach 5kg (10 pack x 500g) kena lengkap"). "Bakul 20kg (loose)" → "1 bakul · 20kg (loose)"; lain → "1 ctn · <teks>". */
export function cartonLabel(carton: string): string {
  const c = (carton ?? '').trim().replace(/\s+/g, ' ')
  if (!c) return '1 ctn'
  const m = /^bakul\s*(.*)$/i.exec(c)
  if (m) { const rest = m[1].trim(); return !rest ? '1 bakul' : rest.startsWith('(') ? `1 bakul ${rest}` : `1 bakul · ${rest}` }   // "Bakul (loose)" → "1 bakul (loose)"
  return c.startsWith('(') ? `1 ctn ${c}` : `1 ctn · ${c}`
}
export const isBorongProduct = (p: { slug: string; name: string }) => /-borong$/i.test(p.slug) || /\bborong\b/i.test(p.name)
