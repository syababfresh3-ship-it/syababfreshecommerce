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
 * Berat (gram) dari NAMA varian — hanya bila nama BERMULA dengan nombor + g/kg ("100g", "1kg", "1 kg (Kotak)", "4.8kg").
 * Sengaja tidak padankan "1 Set (5 pouch × 250g)" (set bundle) atau "6 biji" → null.
 */
export function variantGrams(name: string | null | undefined): number | null {
  const m = String(name ?? '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  return m[2].toLowerCase() === 'kg' ? Math.round(n * 1000) : Math.round(n)
}

/** Label pendek seragam: 100 → "100g", 1000 → "1kg", 4800 → "4.8kg". */
export function gramsLabel(g: number): string {
  if (g >= 1000) { const kg = g / 1000; return `${Number.isInteger(kg) ? kg : kg.toFixed(1).replace(/\.0$/, '')}kg` }
  return `${g}g`
}

/** Label butang untuk satu varian: saiz berat jika ada, jika tidak nama varian asal. */
export function variantSizeLabel(v: Pick<ProductVariant, 'name'>): string {
  const g = variantGrams(v.name)
  return g ? gramsLabel(g) : String(v.name ?? '').trim()
}

/**
 * Bahagikan varian aktif kepada `featured` (butang) dan `rest` ("Saiz lain").
 *  • SEMUA varian berasaskan berat (kurma/kering: 100g…5kg) → featured = yang padan FEATURED_GRAMS sahaja, ikut susunan
 *    FEATURED_GRAMS (500g sengaja masuk rest walaupun paling laku — keputusan pemilik; produk tanpa 100g dapat 3 butang).
 *  • Ada varian bukan berat (buah "1 biji"/"1 kotak", set, tier gift box) atau tiada yang padan → featured =
 *    FEATURED_FALLBACK_COUNT varian pertama ikut susunan sedia ada (susunan admin kekal bermakna).
 */
export function splitFeaturedVariants<T extends Pick<ProductVariant, 'name' | 'is_active'>>(variants: T[]): { featured: T[]; rest: T[] } {
  const active = variants.filter(v => v.is_active !== false)
  const allWeight = active.length > 0 && active.every(v => variantGrams(v.name) !== null)
  const byGrams = new Map<number, T>()
  if (allWeight) {
    for (const v of active) {
      const g = variantGrams(v.name)
      if (g && FEATURED_GRAMS.includes(g) && !byGrams.has(g)) byGrams.set(g, v)
    }
  }
  const featured = byGrams.size
    ? FEATURED_GRAMS.map(g => byGrams.get(g)).filter((v): v is T => !!v)
    : active.slice(0, FEATURED_FALLBACK_COUNT)
  const picked = new Set(featured)
  return { featured, rest: active.filter(v => !picked.has(v)) }
}
