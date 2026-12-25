// ============================================================
// variant-sizes — pilih saiz "pouch" untuk dipapar sebagai butang harga pada kad produk (25 Dis 2026,
// keputusan pemilik: 100g / 250g / 1kg / 5kg; 500g & lain-lain di bawah "Saiz lain").
// Client-safe (tiada DB). Dikongsi kad kurma (/shop subdomain) dan, langkah seterusnya, kad kedai.
// ============================================================
import type { ProductVariant } from '@/types'

/** Saiz yang dipapar sebagai butang, ikut susunan. Ubah di sini sahaja. */
export const FEATURED_GRAMS: readonly number[] = [100, 250, 1000, 5000]
/** Had butang bila produk tiada saiz berat (buah "1 biji", kotak, set) — ambil N varian pertama ikut susunan sedia ada. */
export const FEATURED_FALLBACK_COUNT = 4

/**
 * Berat (gram) dari NAMA varian — hanya bila nama BERMULA dengan nombor + g/kg/gram/kilogram
 * ("100g", "1kg", "1KG", "500Gram", "1 kg (Kotak)", "4.8kg", "5kg/ctn"). Sengaja tidak padankan
 * "1 Set (5 pouch × 250g)" (set bundle), "6 biji" atau "1 Pek (800Gram)" → null.
 */
export function variantGrams(name: string | null | undefined): number | null {
  const m = String(name ?? '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(kilogram|kg|gram|g)s?\b/i)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  return /^k/i.test(m[2]) ? Math.round(n * 1000) : Math.round(n)
}

/** Label pendek seragam: 100 → "100g", 1000 → "1kg", 4800 → "4.8kg". */
export function gramsLabel(g: number): string {
  if (g >= 1000) { const kg = g / 1000; return `${Number.isInteger(kg) ? kg : kg.toFixed(1).replace(/\.0$/, '')}kg` }
  return `${g}g`
}

/**
 * Label butang untuk satu varian: saiz berat jika ada ("1kg"); jika tidak, nama varian TANPA nota kurungan harga seunit
 * — tier gift box "10 kotak (RM4.90/kotak)" → "10 kotak" (nota itu dipapar berasingan oleh variantUnitNote).
 */
export function variantSizeLabel(v: Pick<ProductVariant, 'name'>): string {
  const g = variantGrams(v.name)
  if (g) return gramsLabel(g)
  const raw = String(v.name ?? '').trim()
  const stripped = raw.replace(/\s*\((?:RM|rm)[^)]*\)\s*$/, '').trim()
  return stripped || raw
}

/** Nota seunit dari kurungan nama varian: "10 kotak (RM4.90/kotak)" → "RM4.90/kotak"; tiada → null. */
export function variantUnitNote(v: Pick<ProductVariant, 'name'>): string | null {
  const m = String(v.name ?? '').match(/\(((?:RM|rm)[^)]*)\)\s*$/)
  return m ? m[1].trim() : null
}

/** Minimum saiz pouch yang padan sebelum penapis FEATURED_GRAMS dipakai — buah "500g/1kg/2kg" (hanya 1kg padan) kekal 3 butang. */
export const FEATURED_MIN_MATCH = 2
/** Isyarat struktur pouch kurma/kering: ada saiz kecil ini. Buah (1kg/2kg/5kg) tiada → semua saiz ikut susunan admin. */
export const POUCH_SIGNAL_GRAMS: readonly number[] = [100, 250]

/**
 * Bahagikan varian aktif kepada `featured` (butang) dan `rest` ("Saiz lain").
 *  • SEMUA varian berasaskan berat, ada saiz pouch kecil (100g/250g) DAN ≥ FEATURED_MIN_MATCH padan FEATURED_GRAMS
 *    (struktur pouch kurma/kering) → featured = yang padan sahaja, ikut susunan FEATURED_GRAMS (500g sengaja masuk
 *    rest walaupun paling laku — keputusan pemilik; produk tanpa 100g dapat 3 butang).
 *  • Selainnya (buah "1 biji"/"1 kotak"/"1kg 2kg 5kg", set, tier gift box) → featured = FEATURED_FALLBACK_COUNT varian
 *    pertama ikut susunan sedia ada (susunan admin kekal bermakna).
 */
export function splitFeaturedVariants<T extends Pick<ProductVariant, 'name' | 'is_active'>>(variants: T[]): { featured: T[]; rest: T[] } {
  const active0 = variants.filter(v => v.is_active !== false)
  const allWeight = active0.length > 0 && active0.every(v => variantGrams(v.name) !== null)
  // Semua berat → susun menaik ikut gram (admin kadang letak 2kg sebelum 1kg; kad jiran jadi tak seragam).
  const active = allWeight ? [...active0].sort((a, b) => (variantGrams(a.name) ?? 0) - (variantGrams(b.name) ?? 0)) : active0
  const byGrams = new Map<number, T>()
  if (allWeight) {
    for (const v of active) {
      const g = variantGrams(v.name)
      if (g && FEATURED_GRAMS.includes(g) && !byGrams.has(g)) byGrams.set(g, v)
    }
  }
  const pouch = POUCH_SIGNAL_GRAMS.some(g => byGrams.has(g))
  const featured = pouch && byGrams.size >= FEATURED_MIN_MATCH
    ? FEATURED_GRAMS.map(g => byGrams.get(g)).filter((v): v is T => !!v)
    : active.slice(0, FEATURED_FALLBACK_COUNT)
  const picked = new Set(featured)
  return { featured, rest: active.filter(v => !picked.has(v)) }
}

/** Harga pada butang saiz: RM39 (bukan RM39.00) supaya muat kad 2 lajur mobile (~165px); bersen kekal RM9.75. */
export function chipPrice(n: number): string {
  const v = Number(n)
  return Number.isInteger(v) ? `RM${v}` : `RM${v.toFixed(2)}`
}

/** Had aksara label butang (kad 165px, 2 butang sebaris). Lebih panjang → kad guna susun atur lama (pautan page produk). */
export const CHIP_LABEL_MAX = 12
/** true jika semua label butang pendek — "500g", "1 biji", "3 PCS", "1 botol" ya; "2 ctn + Free Jus Delima 2 botol" tidak. */
export function chipLabelsFit(featured: Pick<ProductVariant, 'name'>[]): boolean {
  return featured.length > 0 && featured.every(v => variantSizeLabel(v).length <= CHIP_LABEL_MAX)
}
