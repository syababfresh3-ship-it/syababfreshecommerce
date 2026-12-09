// ============================================================
// delivery-quote-core.ts — peraturan TULEN kos & pilihan penghantaran checkout kedai (migration 185).
//
// Sifar import, sifar I/O — supaya boleh diuji unit (scripts/test-delivery-quote.mjs) dan dikongsi
// pelayan. Pembalut yang membaca DB: lib/delivery-quote.ts.
//
// Dua mod:
//  • 'cold' — troli ada buah segar (products.is_cold) → formula LAMA, numerik sama seperti sebelum ini:
//      percuma → 0 ; zon Lembah Klang → zone.delivery_fee ; zon luar LK → tier ninja_cold ?? zon ; tiada zon → lalai.
//      Berat tier luar LK = item + cold_packing_grams (foam box + ice pack; 0 = sama seperti dulu).
//  • 'dry'  — troli kering sahaja & suis dry_delivery_enabled hidup → pelanggan pilih:
//      poslaju  : tier berat Pos Laju ikut zon (semenanjung | sabah_sarawak), berat = item + berat kotak sekali
//      sameday  : Lalamove hari sama, Lembah Klang sahaja (kos = zon, RM15), bukan poskod courier_override='pos'
//      pickup   : ambil sendiri (jika pickup_enabled)
//    Kalau kedua-dua poslaju & sameday tak tersedia → jatuh balik ke 'cold' (tingkah laku lama).
// Produk yang tak dijumpai dianggap SEJUK (selamat). Berat item tiada → 500 g (konvensyen sedia ada).
// ============================================================

export type ShippingOptionId = 'cold' | 'poslaju' | 'sameday' | 'pickup'
export type ShippingOption = Exclude<ShippingOptionId, 'pickup'>
export type Region = 'kv' | 'semenanjung' | 'sabah_sarawak'
export type TierZone = 'semenanjung' | 'sabah_sarawak'

export interface QuoteItem {
  product_id: string
  variant_id: string | null
  quantity: number
  is_cold: boolean
  weight_grams: number | null
  free_shipping: boolean
}

export interface WeightTier {
  carrier_id: string
  zone: string | null
  min_kg: number
  max_kg: number | null
  fee: number
}

export interface ZoneRow {
  state: string | null
  delivery_fee: number | null
  is_active: boolean | null
  courier_override: string | null
}

export interface QuoteSettings {
  freeMin: number              // free_delivery_min (99999 = dimatikan)
  defaultFee: number           // default_delivery_fee
  pickupEnabled: boolean
  dryEnabled: boolean          // dry_delivery_enabled
  poslajuPackingGrams: number  // poslaju_packing_grams — sekali per bungkusan (barang kering)
  coldPackingGrams: number     // cold_packing_grams — foam box + ice pack, sekali per bungkusan (buah segar, tier luar LK)
  poslajuMaxKg?: number        // poslaju_max_kg — had berat SATU bungkusan Pos Laju (lalai 30 kg; 0 = tiada had)
}

export interface QuoteInput {
  items: QuoteItem[]
  subtotal: number
  postcode: string | null
  zone: ZoneRow | null
  tiers: WeightTier[]
  settings: QuoteSettings
}

export interface QuoteOption {
  id: ShippingOptionId
  label: string
  eta: string
  fee: number
  available: boolean
  reason?: string
  /** Pos Laju sahaja: berat dicaj (item + kotak), kg */
  chargeableKg?: number
}

export interface Quote {
  needsCold: boolean
  /** Ada item kering dalam troli (untuk nota troli campur) */
  hasDryItems: boolean
  weightKg: number
  poslajuWeightKg: number
  /** Berat dicaj jalur sejuk luar LK: item + foam box/ice pack */
  coldWeightKg: number
  region: Region
  isKV: boolean
  isEastMalaysia: boolean
  zoneActive: boolean
  mode: 'cold' | 'dry'
  options: QuoteOption[]
  default: ShippingOptionId
  /** Tiada kurier langsung untuk troli+poskod ini (poskod kosong / zon tak aktif / buah segar ke Sabah-Sarawak-Labuan /
   *  troli kering ke Sabah-Sarawak melebihi had Pos Laju). Route pesanan → 400; UI papar sebab & kunci butang. */
  blockedReason: string | null
}

export const FREE_DELIVERY_OFF_SENTINEL = 99999
export const KL_STATES = ['Selangor', 'W.P. Kuala Lumpur', 'W.P. Putrajaya']
export const SHIPPING_OPTIONS: readonly ShippingOption[] = ['cold', 'poslaju', 'sameday'] as const

export function isShippingOption(v: unknown): v is ShippingOption {
  return v === 'cold' || v === 'poslaju' || v === 'sameday'
}

/** Baca shipping_option dari baris order tanpa `any` (lajur mungkin belum wujud → undefined). */
function readShippingOption(row: unknown): string | null {
  const v = (row as { shipping_option?: unknown } | null | undefined)?.shipping_option
  return typeof v === 'string' ? v : null
}
/** Akhiran label kos: ' (Pos Laju)' / ' (hari sama)' / ''. Untuk halaman pesanan pelanggan. */
export function shippingOptionSuffix(row: unknown): string {
  const v = readShippingOption(row)
  return v === 'poslaju' ? ' (Pos Laju)' : v === 'sameday' ? ' (hari sama)' : ''
}
/** Lencana admin: 'POS LAJU' / 'HARI SAMA' / null. */
export function shippingOptionBadge(row: unknown): string | null {
  const v = readShippingOption(row)
  return v === 'poslaju' ? 'POS LAJU' : v === 'sameday' ? 'HARI SAMA' : null
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** Labuan (87), Sabah (88–91), Sarawak (93–98). Salinan peraturan LP route (kekal berasingan di sana). */
export function isEastMalaysiaPostcode(postcode: string | null | undefined): boolean {
  if (!postcode || !/^\d{5}$/.test(postcode)) return false
  const p = parseInt(postcode.slice(0, 2), 10)
  return p === 87 || (p >= 88 && p <= 91) || (p >= 93 && p <= 98)
}

/** Peraturan TEPAT api/orders: negeri zon dalam KL_STATES; tiada negeri → julat poskod. */
export function isKlangValley(postcode: string | null, state: string | null): boolean {
  if (state) return KL_STATES.includes(state)
  const pc = postcode ? parseInt(postcode, 10) : NaN
  return !Number.isNaN(pc) && ((pc >= 40000 && pc <= 48999) || (pc >= 50000 && pc <= 60000) || (pc >= 62000 && pc <= 64000))
}

/** Σ (weight_grams ?? 500) × qty, dalam kg. TIDAK dibundarkan — sama seperti query lama (999 g kekal 0.999 kg). */
export function cartWeightKg(items: QuoteItem[]): number {
  return items.reduce((s, i) => s + ((i.weight_grams ?? 500) * i.quantity) / 1000, 0)
}

/**
 * Tier: min_kg <= w DAN (max_kg null ATAU max_kg > w); min_kg tertinggi menang (sama seperti query lama).
 * zone === undefined → abaikan zon (jalur ninja_cold lama). zone string → utamakan baris zon itu;
 * kalau tiada langsung baris untuk zon itu, guna baris zone null (kadar seragam).
 */
export function pickTier(tiers: WeightTier[], carrierId: string, zone: TierZone | undefined, weightKg: number): WeightTier | null {
  let pool = tiers.filter(t => t.carrier_id === carrierId)
  if (zone !== undefined) {
    const exact = pool.filter(t => t.zone === zone)
    pool = exact.length ? exact : pool.filter(t => t.zone == null)
  }
  const hit = pool
    .filter(t => Number(t.min_kg) <= weightKg && (t.max_kg == null || Number(t.max_kg) > weightKg))
    .sort((a, b) => Number(b.min_kg) - Number(a.min_kg))[0]
  return hit ?? null
}

export function computeQuote(input: QuoteInput): Quote {
  const { items, subtotal, postcode, zone, tiers, settings } = input
  const pc = postcode && /^\d{5}$/.test(postcode) ? postcode : null

  const needsCold = items.length === 0 || items.some(i => i.is_cold)
  const hasDryItems = items.some(i => !i.is_cold)
  const hasFreeShip = items.some(i => i.free_shipping)
  const free = hasFreeShip || (settings.freeMin < FREE_DELIVERY_OFF_SENTINEL && subtotal >= settings.freeMin)

  const weightKg = cartWeightKg(items)
  const packing = Number.isFinite(settings.poslajuPackingGrams) && settings.poslajuPackingGrams > 0 ? settings.poslajuPackingGrams : 0
  const poslajuWeightKg = weightKg + packing / 1000   // tak dibundarkan; paparan guna toFixed
  // Had Pos Laju: satu bungkusan maksimum 30 kg (pemilik, 9 Dis 2026). Lebih daripada itu → Pos Laju tak ditawarkan.
  const poslajuMaxKg = settings.poslajuMaxKg == null ? 30 : (Number.isFinite(settings.poslajuMaxKg) && settings.poslajuMaxKg >= 0 ? settings.poslajuMaxKg : 30)
  const coldPacking = Number.isFinite(settings.coldPackingGrams) && settings.coldPackingGrams > 0 ? settings.coldPackingGrams : 0
  const coldWeightKg = weightKg + coldPacking / 1000  // buah segar dipos dalam foam box + ice pack (pemilik, 9 Dis 2026)

  const isEastMalaysia = isEastMalaysiaPostcode(pc)
  const isKV = !!zone && !!pc && isKlangValley(pc, zone.state)
  const region: Region = isEastMalaysia ? 'sabah_sarawak' : isKV ? 'kv' : 'semenanjung'
  const zoneActive = zone ? zone.is_active !== false : true
  const zoneFee = zone ? Number(zone.delivery_fee ?? settings.defaultFee) : settings.defaultFee

  // ── cold: formula lama ───────────────────────────────────────────────────
  let coldFee = settings.defaultFee
  let coldEta = 'Anggaran 24 jam selepas pesanan disahkan'
  if (free) coldFee = 0
  else if (zone) {
    if (isKV) coldFee = zoneFee
    else {
      const t = pickTier(tiers, 'ninja_cold', undefined, coldWeightKg)
      coldFee = t ? Number(t.fee) : zoneFee
      coldEta = '1–3 hari bekerja · dibungkus sejuk dengan ice pack'
    }
  } else if (pc) coldEta = '1–3 hari bekerja · dibungkus sejuk dengan ice pack'

  const noPostcode = !pc
  const inactiveReason = 'Penghantaran tidak tersedia ke kawasan ini'
  const deliveryBlocked = noPostcode ? 'Masukkan poskod' : !zoneActive ? inactiveReason : null

  // Sabah / Sarawak / Labuan (pemilik, 9 Dis 2026): buah segar TIDAK dihantar ke sana langsung; barang kering hanya Pos Laju.
  // Suis mati → troli kering ke sana kekal formula lama (kos lalai), supaya tiada perubahan sebelum pelancaran.
  const EAST_LABEL = 'Sabah, Sarawak & Labuan'
  const eastColdReason = !isEastMalaysia ? null
    : needsCold ? `Buah segar tidak dapat dihantar ke ${EAST_LABEL}`
    : settings.dryEnabled ? `Ke ${EAST_LABEL} hanya Pos Laju` : null
  const coldBlocked = deliveryBlocked ?? eastColdReason
  const cold: QuoteOption = {
    id: 'cold', label: 'Penghantaran', eta: coldEta, fee: r2(coldFee),
    available: !coldBlocked, ...(coldBlocked ? { reason: coldBlocked } : {}),
  }

  // ── sameday: Lalamove, Lembah Klang sahaja ───────────────────────────────
  let samedayReason: string | null = deliveryBlocked
  if (!samedayReason) {
    if (!settings.dryEnabled || needsCold) samedayReason = needsCold ? 'Troli ada buah segar — dibungkus sejuk dengan ice pack' : 'Tidak tersedia'
    else if (!isKV) samedayReason = 'Hanya untuk Lembah Klang'
    else if (zone?.courier_override === 'pos') samedayReason = 'Tidak tersedia untuk poskod ini'
  }
  const sameday: QuoteOption = {
    id: 'sameday', label: 'Penghantaran hari sama (Lembah Klang)', eta: 'Ikut slot yang dipilih',
    fee: r2(free ? 0 : zoneFee), available: !samedayReason, ...(samedayReason ? { reason: samedayReason } : {}),
  }

  // ── poslaju: barang kering, ikut berat + kotak ───────────────────────────
  let poslajuReason: string | null = deliveryBlocked
  let poslajuTier: WeightTier | null = null
  if (!poslajuReason) {
    if (!settings.dryEnabled || needsCold) poslajuReason = needsCold ? 'Troli ada buah segar — dibungkus sejuk dengan ice pack' : 'Tidak tersedia'
    else if (poslajuMaxKg > 0 && poslajuWeightKg > poslajuMaxKg) poslajuReason = `Melebihi had Pos Laju ${poslajuMaxKg} kg sebungkusan`
    else {
      poslajuTier = pickTier(tiers, 'poslaju', isEastMalaysia ? 'sabah_sarawak' : 'semenanjung', poslajuWeightKg)
      if (!poslajuTier) poslajuReason = 'Tidak tersedia untuk kawasan ini'
    }
  }
  const poslaju: QuoteOption = {
    id: 'poslaju', label: 'Pos Laju', eta: '2–5 hari bekerja',
    fee: r2(free || !poslajuTier ? 0 : Number(poslajuTier.fee)), available: !poslajuReason,
    chargeableKg: poslajuWeightKg, ...(poslajuReason ? { reason: poslajuReason } : {}),
  }

  const pickup: QuoteOption = {
    id: 'pickup', label: 'Ambil sendiri', eta: 'Kedai Bangi', fee: 0,
    available: settings.pickupEnabled, ...(settings.pickupEnabled ? {} : { reason: 'Tidak tersedia' }),
  }

  const dryMode = !needsCold && (poslaju.available || sameday.available)
  // Mod dry: 'cold' tak ditawarkan (barang kering tak perlu foam box + ice pack)
  if (dryMode) { cold.available = false; cold.reason = 'Barang kering — pilih Pos Laju atau hari sama' }

  let def: ShippingOptionId = 'cold'
  if (dryMode) {
    const avail = [poslaju, sameday].filter(o => o.available)
    avail.sort((a, b) => a.fee - b.fee || (a.id === 'sameday' ? -1 : 1))
    def = avail[0].id
  }
  // Tiada kurier langsung: poskod/zon, atau Sabah-Sarawak-Labuan tanpa Pos Laju yang layak
  const blockedReason: string | null = deliveryBlocked
    ?? (eastColdReason && !poslaju.available && !sameday.available ? (needsCold ? eastColdReason : (poslaju.reason ?? eastColdReason)) : null)

  return {
    needsCold, hasDryItems, weightKg, poslajuWeightKg, coldWeightKg, region, isKV, isEastMalaysia, zoneActive,
    mode: dryMode ? 'dry' : 'cold',
    options: [cold, sameday, poslaju, pickup],
    default: def,
    blockedReason,
  }
}
