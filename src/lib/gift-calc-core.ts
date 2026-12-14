// ============================================================
// gift-calc-core.ts — enjin TULEN "Kalkulator Custom Gift" (versi web tab Sheet "Kalkulator Harga Giftbox",
// MASTER HARGA KURMA 2027). Skop: custom gift box sahaja (Custom kuantiti kecil 50/100/200 + Custom pukal
// 500/1000/2000). Sifar import, sifar I/O — diuji unit di scripts/test-gift-calc.mjs, dipakai page
// /admin/kurma/kalkulator. Data baris = cache Sheet (lib/gift-cost-sheet.ts GiftSheetRow; serasi struktur).
//
// Semantik ikut Sheet pemilik:
//  • Tier dipilih automatik: tier terbesar ≤ kuantiti (kecil + pukal digabung); bawah 50 → tier 50 + amaran.
//  • Harga cadangan = harga katalog tier (+ caj sticker/unit jika sticker). Harga manual menimpa cadangan.
//  • Harga selepas diskaun dibundarkan ke sen SEUNIT; komisyen & fi dibundarkan bagi SATU pesanan.
//  • Caj delivery pelanggan masuk jumlah jualan (sasaran margin) tetapi TIDAK dikenakan komisyen/fi.
//  • Kos seunit = Σ komponen "Diguna" (kos baharu ?? kos master); kos tetap/pesanan ditambah sekali.
// ============================================================

export type CostKey = 'kurma' | 'kotak' | 'ziplock' | 'upah' | 'lain' | 'pelarasan' | 'isi_tambahan' | 'rizab' | 'sticker'
export type KosBaharuKey = Exclude<CostKey, 'kurma'>

/** Baris cache Sheet — subset GiftSheetRow (medan tambahan diabaikan). */
export interface GiftCalcRow {
  category?: string
  kurma: string
  weight: string            // "100g" | "200g" | "500g" | "1000g"
  qty: number               // tier kuantiti kotak
  cost: { kurma: number; kotak: number; ziplock: number; upah: number; lain: number }
  total_cost: number        // Jumlah kos/unit Sheet (termasuk lajur "Pelarasan kos asal" yang parser abaikan)
  price: number             // Harga jual/unit Sheet
}

/** Kiraan bebas (pakej pelik-pelik: kotak lain, kacang, dried fruit, bekas…): kos seunit disenaraikan sendiri, tiada baris Sheet. */
export interface ManualLine { label: string; amount: number }
export interface ManualSpec { lines: ManualLine[] }
export type CalcSource = GiftCalcRow | ManualSpec
export const isManualSpec = (s: CalcSource): s is ManualSpec => 'lines' in s && Array.isArray((s as ManualSpec).lines)
export interface StickerConfig { sell: number; cost: number; tampal: number; min_pcs: number }
/** Baris pembukaan tab Harga Giftbox 2027 (13 Dis 2026): jual 0.50, kos sticker 0.11, kos tampal 0.20, minimum 100 keping. */
export const STICKER_DEFAULTS: StickerConfig = { sell: 0.5, cost: 0.11, tampal: 0.2, min_pcs: 100 }
export const DEFAULT_MARGIN_PCT = 30        // sasaran lalai = harga buka (pemilik 14 Dis 2026: ruang bila pelanggan minta kurang)
export const MIN_MARGIN_FLOOR_PCT = 20      // had merah syarikat: amaran merah bila margin bawah ini walau apa pun sasaran yang ditaip
export const DEFAULT_SALE_COMMISSION_PCT = 2   // komisyen team sale (pemilik 13 Dis 2026: "boleh letak 2%")
export const MIN_CUSTOM_QTY = 50

export const COST_LABELS: Record<CostKey, string> = {
  kurma: 'Kurma', kotak: 'Kotak', ziplock: 'Ziplock', upah: 'Upah', lain: 'Kos lain seunit',
  pelarasan: 'Pelarasan kos sumber', isi_tambahan: 'Isi tambahan seunit', rizab: 'Rizab / rosak seunit', sticker: 'Sticker + tampal seunit',
}
export const COST_KEYS: CostKey[] = ['kurma', 'kotak', 'ziplock', 'upah', 'lain', 'pelarasan', 'isi_tambahan', 'rizab', 'sticker']

export interface GiftCalcInputs {
  qty: number
  diskaunPct: number        // diskaun pelanggan atas harga jual seunit
  komisyenPct: number       // komisyen ejen (luar) atas jualan produk selepas diskaun
  komisyenSalePct: number   // komisyen team sale (dalaman, lalai 2%) atas jualan produk selepas diskaun
  fiPct: number             // fi jualan produk (platform dsb.) atas jualan produk selepas diskaun
  marginSasaranPct: number  // margin minimum sasaran (lalai 30 = harga buka; had merah tetap MIN_MARGIN_FLOOR_PCT)
  sticker: boolean          // tambah sticker logo?
  stickerSell: number       // caj jual sticker/unit (lalai 0.50)
  cajDelivery: number       // RM caj penghantaran kepada pelanggan (satu pesanan)
  hargaManual: number | null      // null = guna cadangan
  kurmaRmPerKg: number | null     // null = kos kurma master; selainnya kos kurma = RM/kg × gram/1000
  kosBaharu: Partial<Record<KosBaharuKey, number | null>>   // override kos seunit; null/undefined = master
  kosTetap: { design: number; penghantaran: number; operasi: number }   // kos tetap satu pesanan
}

export type CostLineKey = CostKey | `item_${number}`
export interface CostLine { key: CostLineKey; label: string; master: number; baharu: number | null; diguna: number }
export interface CalcStep { id: string; label: string; formula: string; value: number; unit?: 'rm' | 'pct' | 'n' }
export interface GiftCalcResult {
  tier: { qty: number; category: string; label: string; manual: boolean }
  kos: { lines: CostLine[]; seunit: number; tetap: number; produk: number; jumlah: number }
  harga: { katalog: number | null; katalogSticker: number | null; cadangan: number; jual: number; selepasDiskaun: number; minimumMargin: number | null; minimumHad: number | null }   // katalog null = kiraan bebas; minimumHad = harga/kotak untuk had merah 20%
  pesanan: { jualan: number; komisyen: number; komisyenSale: number; fi: number; delivery: number; pelangganBayar: number; baki: number; marginPct: number; marginCukup: boolean; bawahHad: boolean }   // bawahHad = margin < had merah syarikat
  steps: CalcStep[]
  warnings: string[]
  notes: string[]
}

// ── Nombor ────────────────────────────────────────────────────
export const r2 = (n: number) => Math.round(n * 100) / 100
/** Bundar NAIK ke sen; elak ralat titik terapung (2.375 × 100 = 237.49999…). */
export const ceil2 = (n: number) => Math.ceil(Math.round(n * 1e4) / 100) / 100
/** Bundar NAIK ke RM0.10 (cadangan harga kiraan bebas — Sheet "Kalkulator Pembungkusan"). */
export const ceil10 = (n: number) => Math.ceil(Math.round(n * 1e4) / 1000) / 10
const num = (v: unknown, fallback = 0) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : fallback }
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const pct = (p: number) => clamp(num(p), 0, 100) / 100
export const fmtRm = (n: number) => `RM${(Number.isFinite(n) ? n : 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtN = (n: number) => n.toLocaleString('en-MY')

/** "100g" → 100, "1,000g" → 1000, "1kg" → 1000; teks lain → 0. */
export function weightGrams(weight: string): number {
  const s = String(weight ?? '').replace(/[\s,]+/g, '').toLowerCase()
  const m = s.match(/^(\d+(?:\.\d+)?)(kg|g)?$/)
  if (!m) return 0
  const n = Number(m[1])
  return m[2] === 'kg' ? Math.round(n * 1000) : Math.round(n)
}

// ── Baris & tier ──────────────────────────────────────────────
/** Kategori custom gift box: ada "custom", bukan pouch / ready-made. */
export const isCustomCategory = (category?: string | null) => {
  const c = (category ?? '').toLowerCase()
  return /custom/.test(c) && !/pouch|ready/.test(c)
}
export function customRows<T extends { category?: string }>(rows: T[]): T[] {
  return rows.filter(r => isCustomCategory(r.category))
}
/** Semua tier (kecil + pukal digabung) untuk kurma × berat, susunan kuantiti menaik. */
export function tiersFor<T extends GiftCalcRow>(rows: T[], kurma: string, weight: string): T[] {
  return rows.filter(r => r.kurma === kurma && r.weight === weight).sort((a, b) => a.qty - b.qty)
}
/** Tier untuk kuantiti: terbesar ≤ qty; bawah tier terkecil → tier terkecil (dengan amaran minimum). */
export function pickCustomTier<T extends GiftCalcRow>(rows: T[], kurma: string, weight: string, qty: number): { row: T | null; warning: string | null } {
  const tiers = tiersFor(rows, kurma, weight)
  if (!tiers.length) return { row: null, warning: null }
  const q = Math.floor(num(qty))
  let best = tiers[0]
  for (const t of tiers) if (t.qty <= q) best = t
  const warning = q < Math.max(MIN_CUSTOM_QTY, tiers[0].qty) ? `Minimum ${fmtN(Math.max(MIN_CUSTOM_QTY, tiers[0].qty))} kotak untuk custom gift box — harga tier ${fmtN(best.qty)} digunakan` : null
  return { row: best, warning }
}
/** Lajur "Pelarasan kos asal" Sheet tidak dibaca parser → terbitkan dari jumlah kos. */
export const derivePelarasan = (row: GiftCalcRow) =>
  r2(num(row.total_cost) - (num(row.cost.kurma) + num(row.cost.kotak) + num(row.cost.ziplock) + num(row.cost.upah) + num(row.cost.lain)))

// ── Harga minimum untuk margin sasaran ────────────────────────
/** S_min = (C − D(1−m)) / (1−k−ks−f−m); P_min = ceil2(S_min / ((1−d)·qty)). null jika penyebut ≤ 0. 0 jika S_min ≤ 0.
 *  k = komisyen ejen, ks = komisyen team sale (pilihan, lalai 0 di sini), f = fi, m = margin sasaran — semua dalam %. */
export function minPriceForMargin(a: { kosJumlah: number; delivery: number; qty: number; d: number; k: number; ks?: number; f: number; m: number }): number | null {
  const d = pct(a.d), k = pct(a.k) + pct(a.ks ?? 0), f = pct(a.f), m = pct(a.m)
  const denom = 1 - k - f - m
  const q = Math.floor(num(a.qty))
  if (denom <= 1e-9 || 1 - d <= 1e-9 || q <= 0) return null
  const sMin = (num(a.kosJumlah) - num(a.delivery) * (1 - m)) / denom
  if (sMin <= 0) return 0
  return ceil2(sMin / ((1 - d) * q))
}

export function defaultInputs(): GiftCalcInputs {
  return {
    qty: 100, diskaunPct: 0, komisyenPct: 0, komisyenSalePct: DEFAULT_SALE_COMMISSION_PCT, fiPct: 0, marginSasaranPct: DEFAULT_MARGIN_PCT,
    sticker: false, stickerSell: STICKER_DEFAULTS.sell, cajDelivery: 0, hargaManual: null, kurmaRmPerKg: null,
    kosBaharu: {}, kosTetap: { design: 0, penghantaran: 0, operasi: 0 },
  }
}

// ── Kiraan utama ──────────────────────────────────────────────
/** `source` = baris Sheet (mod Sheet) ATAU senarai kos sendiri (kiraan bebas). */
export function computeGiftCalc(source: CalcSource, raw: GiftCalcInputs, stickerCfg: StickerConfig = STICKER_DEFAULTS): GiftCalcResult {
  const inputs = { ...defaultInputs(), ...raw, kosBaharu: raw?.kosBaharu ?? {}, kosTetap: { ...defaultInputs().kosTetap, ...(raw?.kosTetap ?? {}) } }
  const manual = isManualSpec(source)
  const row = manual ? null : source
  const qty = Math.max(1, Math.floor(num(inputs.qty, 1)))
  const d = pct(inputs.diskaunPct), k = pct(inputs.komisyenPct), ks = pct(inputs.komisyenSalePct), f = pct(inputs.fiPct), mTarget = clamp(num(inputs.marginSasaranPct), 0, 100)
  const gram = row ? weightGrams(row.weight) : 0
  const warnings: string[] = []
  const notes: string[] = []
  const steps: CalcStep[] = []

  // 1) Pecahan kos seunit — master vs baharu → diguna (mod Sheet) / senarai sendiri (kiraan bebas)
  const ov = (key: KosBaharuKey): number | null => { const v = inputs.kosBaharu[key]; return v == null ? null : Math.max(0, num(v)) }
  const stickerOn = !!inputs.sticker
  const line = (key: CostLineKey, label: string, master: number, baharu: number | null): CostLine => ({ key, label, master: r2(master), baharu: baharu == null ? null : r2(baharu), diguna: r2(baharu ?? master) })
  const stickerLine = stickerOn ? line('sticker', COST_LABELS.sticker, stickerCfg.cost + stickerCfg.tampal, ov('sticker')) : line('sticker', COST_LABELS.sticker, 0, null)
  let lines: CostLine[]
  if (manual) {
    lines = source.lines
      .filter(l => (l.label ?? '').trim() || num(l.amount))
      .map((l, i) => line(`item_${i}`, (l.label ?? '').trim() || `Item ${i + 1}`, Math.max(0, num(l.amount)), null))
    lines.push(stickerLine)
  } else {
    const r = row!
    const kurmaBaharu = inputs.kurmaRmPerKg == null ? null : r2(Math.max(0, num(inputs.kurmaRmPerKg)) * gram / 1000)
    lines = [
      line('kurma', COST_LABELS.kurma, num(r.cost.kurma), kurmaBaharu),
      line('kotak', COST_LABELS.kotak, num(r.cost.kotak), ov('kotak')),
      line('ziplock', COST_LABELS.ziplock, num(r.cost.ziplock), ov('ziplock')),
      line('upah', COST_LABELS.upah, num(r.cost.upah), ov('upah')),
      line('lain', COST_LABELS.lain, num(r.cost.lain), ov('lain')),
      line('pelarasan', COST_LABELS.pelarasan, derivePelarasan(r), ov('pelarasan')),
      line('isi_tambahan', COST_LABELS.isi_tambahan, 0, ov('isi_tambahan')),
      line('rizab', COST_LABELS.rizab, 0, ov('rizab')),
      stickerLine,
    ]
  }
  const kosSeunit = r2(lines.reduce((t, l) => t + l.diguna, 0))
  const kosProduk = r2(kosSeunit * qty)
  const kt = inputs.kosTetap
  const kosTetap = r2(Math.max(0, num(kt.design)) + Math.max(0, num(kt.penghantaran)) + Math.max(0, num(kt.operasi)))
  const kosJumlah = r2(kosProduk + kosTetap)
  steps.push({ id: 'kos_seunit', label: 'Jumlah kos seunit', formula: lines.filter(l => l.diguna !== 0).map(l => `${l.label} ${l.diguna.toFixed(2)}`).join(' + ') || '0', value: kosSeunit, unit: 'rm' })
  steps.push({ id: 'kos_produk', label: 'Kos produk pesanan', formula: `${kosSeunit.toFixed(2)} × ${fmtN(qty)} kotak`, value: kosProduk, unit: 'rm' })
  steps.push({ id: 'kos_jumlah', label: 'Jumlah kos produk + operasi', formula: `${kosProduk.toFixed(2)} + kos tetap ${kosTetap.toFixed(2)}`, value: kosJumlah, unit: 'rm' })

  // 2) Minimum harga/kotak untuk margin sasaran — bentuk tertutup, kemudian sah semula & naik sen jika pembundaran kurang.
  //    Dikira sebelum harga kerana kiraan bebas terbitkan harga cadangan daripadanya.
  const delivery = r2(Math.max(0, num(inputs.cajDelivery)))
  //    Disahkan semula & naik 0.01 jika pembundaran sen/pesanan masih kurang (maks 3×).
  const minVerified = (m: number): number | null => {
    let p = minPriceForMargin({ kosJumlah, delivery, qty, d: d * 100, k: k * 100, ks: ks * 100, f: f * 100, m })
    if (p == null) return null
    for (let i = 0; i < 3; i++) { if (marginAtPrice(p, { kosJumlah, qty, d, k: k + ks, f, delivery }) + 1e-9 >= m) break; p = r2(p + 0.01) }
    return p
  }
  const minimumMargin = minVerified(mTarget)
  if (minimumMargin == null) warnings.push(`Komisyen ejen ${(k * 100).toFixed(1)}% + team sale ${(ks * 100).toFixed(1)}% + fi ${(f * 100).toFixed(1)}% + margin sasaran ${mTarget.toFixed(1)}% mencapai 100% — harga minimum tidak boleh dikira`)
  // Had merah syarikat (20%): harga paling rendah dibenarkan, tidak bergantung pada sasaran yang ditaip
  const minimumHad = mTarget === MIN_MARGIN_FLOOR_PCT ? minimumMargin : minVerified(MIN_MARGIN_FLOOR_PCT)

  // 3) Harga seunit — mod Sheet: katalog tier (+ caj sticker); kiraan bebas: minimum untuk margin sasaran, bundar naik RM0.10
  const katalog = row ? r2(num(row.price)) : null
  const stickerSell = Math.max(0, num(inputs.stickerSell, stickerCfg.sell))
  const katalogSticker = katalog == null ? null : r2(katalog + stickerSell)
  let cadangan: number
  if (katalog != null) {
    cadangan = stickerOn ? katalogSticker! : katalog
    steps.push({ id: 'harga_cadangan', label: 'Harga cadangan / kotak', formula: stickerOn ? `katalog tier ${fmtN(row!.qty)} ${katalog.toFixed(2)} + sticker ${stickerSell.toFixed(2)}` : `katalog tier ${fmtN(row!.qty)}`, value: cadangan, unit: 'rm' })
  } else if (minimumMargin != null) {
    cadangan = ceil10(minimumMargin)
    steps.push({ id: 'harga_cadangan', label: 'Harga cadangan / kotak', formula: `minimum untuk margin ${mTarget.toFixed(0)}% ${minimumMargin.toFixed(2)} → bundar naik RM0.10`, value: cadangan, unit: 'rm' })
  } else {
    cadangan = kosSeunit
    warnings.push('Harga cadangan tidak dapat dikira — isi harga manual')
  }
  const manualPrice = inputs.hargaManual == null ? null : Math.max(0, num(inputs.hargaManual))
  const jual = manualPrice ?? cadangan
  const selepasDiskaun = r2(jual * (1 - d))
  if (manualPrice != null) steps.push({ id: 'harga_manual', label: 'Harga manual / kotak', formula: 'menimpa cadangan', value: manualPrice, unit: 'rm' })
  steps.push({ id: 'selepas_diskaun', label: 'Selepas diskaun / kotak', formula: `${jual.toFixed(2)} × (1 − ${(d * 100).toFixed(1)}%) → bundar sen`, value: selepasDiskaun, unit: 'rm' })

  // 4) Pesanan
  const jualan = r2(selepasDiskaun * qty)
  const komisyen = r2(jualan * k)
  const komisyenSale = r2(jualan * ks)
  const fi = r2(jualan * f)
  const pelangganBayar = r2(jualan + delivery)
  const baki = r2(pelangganBayar - kosJumlah - komisyen - komisyenSale - fi)
  const marginPct = pelangganBayar > 0 ? r2((baki / pelangganBayar) * 100) : 0
  const marginCukup = marginPct + 1e-9 >= mTarget
  const bawahHad = marginPct + 1e-9 < MIN_MARGIN_FLOOR_PCT
  steps.push({ id: 'jualan', label: 'Jualan produk selepas diskaun', formula: `${selepasDiskaun.toFixed(2)} × ${fmtN(qty)}`, value: jualan, unit: 'rm' })
  steps.push({ id: 'komisyen', label: 'Komisyen ejen', formula: `${jualan.toFixed(2)} × ${(k * 100).toFixed(1)}% (delivery tiada komisyen)`, value: komisyen, unit: 'rm' })
  steps.push({ id: 'komisyen_sale', label: 'Komisyen team sale', formula: `${jualan.toFixed(2)} × ${(ks * 100).toFixed(1)}%`, value: komisyenSale, unit: 'rm' })
  steps.push({ id: 'fi', label: 'Fi jualan produk', formula: `${jualan.toFixed(2)} × ${(f * 100).toFixed(1)}%`, value: fi, unit: 'rm' })
  steps.push({ id: 'pelanggan_bayar', label: 'Jumlah pelanggan bayar', formula: `${jualan.toFixed(2)} + delivery ${delivery.toFixed(2)}`, value: pelangganBayar, unit: 'rm' })
  steps.push({ id: 'baki', label: 'Baki untung pesanan', formula: `${pelangganBayar.toFixed(2)} − kos ${kosJumlah.toFixed(2)} − komisyen ejen ${komisyen.toFixed(2)} − komisyen sale ${komisyenSale.toFixed(2)} − fi ${fi.toFixed(2)}`, value: baki, unit: 'rm' })
  steps.push({ id: 'margin', label: 'Margin selepas semua input', formula: `${baki.toFixed(2)} ÷ ${pelangganBayar.toFixed(2)} × 100`, value: marginPct, unit: 'pct' })
  if (minimumMargin != null) steps.push({ id: 'minimum', label: `Minimum / kotak untuk margin ${mTarget.toFixed(0)}%`, formula: `(kos ${kosJumlah.toFixed(2)} − delivery ${delivery.toFixed(2)} × (1 − m)) ÷ (1 − k − ks − f − m) ÷ (1 − d) ÷ ${fmtN(qty)} → bundar naik`, value: minimumMargin, unit: 'rm' })
  if (minimumHad != null && mTarget !== MIN_MARGIN_FLOOR_PCT) steps.push({ id: 'minimum_had', label: `Had merah syarikat ${MIN_MARGIN_FLOOR_PCT}% — harga paling rendah / kotak`, formula: `formula sama dengan m = ${MIN_MARGIN_FLOOR_PCT}%`, value: minimumHad, unit: 'rm' })

  // 5) Amaran & nota
  if (row) {
    if (qty < MIN_CUSTOM_QTY) warnings.push(`Minimum ${fmtN(MIN_CUSTOM_QTY)} kotak untuk custom gift box — harga tier ${fmtN(row.qty)} digunakan`)
    else if (qty !== row.qty) notes.push(`Tier dipilih automatik: ${fmtN(row.qty)} untuk ${fmtN(qty)} kotak`)
  } else if (!lines.some(l => l.key !== 'sticker' && l.diguna > 0)) warnings.push('Senarai kos kosong — isi sekurang-kurangnya satu baris kos seunit')
  if (stickerOn && qty < stickerCfg.min_pcs) warnings.push(`Sticker minimum ${fmtN(stickerCfg.min_pcs)} keping — kos sebenar untuk ${fmtN(qty)} kotak lebih tinggi daripada ${(stickerCfg.cost + stickerCfg.tampal).toFixed(2)}/unit`)
  if (manualPrice != null && manualPrice < kosSeunit) warnings.push(`Harga manual ${fmtRm(manualPrice)} bawah kos seunit ${fmtRm(kosSeunit)}`)
  if (bawahHad) warnings.push(`Margin ${marginPct.toFixed(1)}% BAWAH HAD MINIMUM SYARIKAT ${MIN_MARGIN_FLOOR_PCT}% — jangan hantar${minimumHad != null ? `; paling rendah ${fmtRm(minimumHad)}/kotak` : ''}`)
  else if (!marginCukup) warnings.push(`Margin ${marginPct.toFixed(1)}% bawah sasaran ${mTarget.toFixed(0)}%${minimumMargin != null ? ` — naikkan harga ke ${fmtRm(minimumMargin)}/kotak atau kurangkan kos/komisyen` : ''}`)

  return {
    tier: row
      ? { qty: row.qty, category: row.category ?? '', label: `${fmtN(row.qty)}${row.category ? ` (${row.category})` : ''}`, manual: false }
      : { qty, category: 'Kiraan bebas', label: `Kiraan bebas · ${fmtN(qty)} kotak`, manual: true },
    kos: { lines, seunit: kosSeunit, tetap: kosTetap, produk: kosProduk, jumlah: kosJumlah },
    harga: { katalog, katalogSticker, cadangan, jual, selepasDiskaun, minimumMargin, minimumHad },
    pesanan: { jualan, komisyen, komisyenSale, fi, delivery, pelangganBayar, baki, marginPct, marginCukup, bawahHad },
    steps, warnings, notes,
  }
}

/** Margin (%) jika harga jual seunit = p — pembundaran sama seperti computeGiftCalc (k = ejen + team sale digabung). */
function marginAtPrice(p: number, a: { kosJumlah: number; qty: number; d: number; k: number; f: number; delivery: number }): number {
  const sel = r2(p * (1 - a.d))
  const S = r2(sel * a.qty)
  const T = r2(S + a.delivery)
  const baki = r2(T - a.kosJumlah - r2(S * a.k) - r2(S * a.f))
  return T > 0 ? r2((baki / T) * 100) : 0
}

// ── State dalam URL (kongsi pautan) ───────────────────────────
export type CalcMode = 'sheet' | 'bebas'
export interface CalcSelection { kurma: string; weight: string; ref: string; mode: CalcMode; lines: ManualLine[] }
const LINE_SEP = '|', LINE_KV = '~'
const cleanLabel = (s: string) => String(s ?? '').replace(/[|~]/g, ' ').trim().slice(0, 60)
const QS_KOS: KosBaharuKey[] = ['kotak', 'ziplock', 'upah', 'lain', 'pelarasan', 'isi_tambahan', 'rizab', 'sticker']
const numStr = (n: number) => String(r2(n))

/** Hanya nilai bukan lalai dimasukkan supaya pautan pendek. */
export function encodeCalcQuery(sel: Partial<CalcSelection>, inputs: GiftCalcInputs): string {
  const def = defaultInputs()
  const p = new URLSearchParams()
  if (sel.kurma) p.set('kurma', sel.kurma)
  if (sel.weight) p.set('w', sel.weight)
  if (sel.ref) p.set('ref', sel.ref)
  if (sel.mode === 'bebas') p.set('mode', 'bebas')
  if (sel.lines?.length) p.set('li', sel.lines.filter(l => cleanLabel(l.label) || num(l.amount)).map(l => `${cleanLabel(l.label)}${LINE_KV}${r2(Math.max(0, num(l.amount)))}`).join(LINE_SEP))
  p.set('q', String(Math.max(1, Math.floor(num(inputs.qty, def.qty)))))
  if (inputs.diskaunPct !== def.diskaunPct) p.set('d', numStr(inputs.diskaunPct))
  if (inputs.komisyenPct !== def.komisyenPct) p.set('k', numStr(inputs.komisyenPct))
  if (inputs.komisyenSalePct !== def.komisyenSalePct) p.set('ks', numStr(inputs.komisyenSalePct))
  if (inputs.fiPct !== def.fiPct) p.set('f', numStr(inputs.fiPct))
  if (inputs.marginSasaranPct !== def.marginSasaranPct) p.set('m', numStr(inputs.marginSasaranPct))
  if (inputs.sticker) p.set('st', '1')
  if (inputs.stickerSell !== def.stickerSell) p.set('ss', numStr(inputs.stickerSell))
  if (inputs.cajDelivery !== def.cajDelivery) p.set('dl', numStr(inputs.cajDelivery))
  if (inputs.hargaManual != null) p.set('hm', numStr(inputs.hargaManual))
  if (inputs.kurmaRmPerKg != null) p.set('kg', numStr(inputs.kurmaRmPerKg))
  for (const key of QS_KOS) { const v = inputs.kosBaharu[key]; if (v != null) p.set(`kb_${key}`, numStr(v)) }
  for (const key of ['design', 'penghantaran', 'operasi'] as const) { const v = inputs.kosTetap[key]; if (v) p.set(`kt_${key}`, numStr(v)) }
  return p.toString()
}

export function decodeCalcQuery(q: Record<string, string | string[] | undefined> | URLSearchParams | null | undefined): { sel: Partial<CalcSelection>; inputs: GiftCalcInputs } {
  const get = (k: string): string | undefined => {
    if (!q) return undefined
    if (q instanceof URLSearchParams) return q.get(k) ?? undefined
    const v = q[k]; return Array.isArray(v) ? v[0] : v
  }
  const n = (k: string, lo: number, hi: number, fallback: number) => { const v = get(k); if (v == null || v === '') return fallback; const x = Number(v); return Number.isFinite(x) ? clamp(x, lo, hi) : fallback }
  const nOpt = (k: string, lo: number, hi: number) => { const v = get(k); if (v == null || v === '') return null; const x = Number(v); return Number.isFinite(x) ? clamp(x, lo, hi) : null }
  const def = defaultInputs()
  const kosBaharu: GiftCalcInputs['kosBaharu'] = {}
  for (const key of QS_KOS) { const v = nOpt(`kb_${key}`, 0, 1e6); if (v != null) kosBaharu[key] = v }
  const inputs: GiftCalcInputs = {
    qty: Math.max(1, Math.floor(n('q', 1, 1e6, def.qty))),
    diskaunPct: n('d', 0, 100, def.diskaunPct), komisyenPct: n('k', 0, 100, def.komisyenPct), komisyenSalePct: n('ks', 0, 100, def.komisyenSalePct), fiPct: n('f', 0, 100, def.fiPct), marginSasaranPct: n('m', 0, 100, def.marginSasaranPct),
    sticker: get('st') === '1', stickerSell: n('ss', 0, 1e4, def.stickerSell), cajDelivery: n('dl', 0, 1e7, def.cajDelivery),
    hargaManual: nOpt('hm', 0, 1e6), kurmaRmPerKg: nOpt('kg', 0, 1e6),
    kosBaharu, kosTetap: { design: n('kt_design', 0, 1e7, 0), penghantaran: n('kt_penghantaran', 0, 1e7, 0), operasi: n('kt_operasi', 0, 1e7, 0) },
  }
  const sel: Partial<CalcSelection> = {}
  const kurma = get('kurma'); if (kurma) sel.kurma = kurma.slice(0, 80)
  const w = get('w'); if (w && /^\d+(kg|g)$/i.test(w.trim())) sel.weight = w.trim().toLowerCase()
  const ref = get('ref'); if (ref) sel.ref = ref.slice(0, 120)
  if (get('mode') === 'bebas') sel.mode = 'bebas'
  const li = get('li')
  if (li) sel.lines = li.split(LINE_SEP).slice(0, 30).map(part => { const i = part.lastIndexOf(LINE_KV); const label = cleanLabel(i >= 0 ? part.slice(0, i) : part); const amount = i >= 0 ? num(part.slice(i + 1)) : 0; return { label, amount: r2(clamp(amount, 0, 1e6)) } }).filter(l => l.label || l.amount)
  return { sel, inputs }
}

// ── Ringkasan teks ────────────────────────────────────────────
/** Teks Melayu untuk WhatsApp/nota. `internal` = termasuk kos & margin (team sahaja); false = selamat untuk pelanggan. */
export function summaryText(a: { kurma: string; weight: string; ref?: string; inputs: GiftCalcInputs; result: GiftCalcResult; link?: string; internal?: boolean }): string {
  const { inputs: i, result: r } = a
  const qty = Math.max(1, Math.floor(num(i.qty, 1)))
  const L: string[] = []
  if (a.internal) {
    L.push('*Kalkulator Custom Gift — dalaman*')
    if (a.ref) L.push(`Rujukan: ${a.ref}`)
    if (r.tier.manual) {
      L.push(`Pakej: ${a.kurma || 'kiraan bebas'} · ${fmtN(qty)} kotak`)
      for (const l of r.kos.lines) if (l.diguna > 0) L.push(`  • ${l.label}: ${fmtRm(l.diguna)}`)
      L.push(`Harga cadangan (margin ${r2(i.marginSasaranPct)}%, bundar RM0.10): ${fmtRm(r.harga.cadangan)}/kotak`)
    } else {
      L.push(`Giftbox: ${a.kurma} · ${a.weight} · ${fmtN(qty)} kotak (tier ${r.tier.label})`)
      L.push(`Harga katalog: ${fmtRm(r.harga.katalog ?? 0)}/kotak${i.sticker && r.harga.katalogSticker != null && r.harga.katalog != null ? ` + sticker ${fmtRm(r.harga.katalogSticker - r.harga.katalog)}` : ''}`)
    }
    L.push(`Harga jual: ${fmtRm(r.harga.jual)}/kotak${i.diskaunPct ? ` → selepas diskaun ${r2(i.diskaunPct)}%: ${fmtRm(r.harga.selepasDiskaun)}` : ''}`)
    L.push(`Jualan: ${fmtRm(r.pesanan.jualan)}${r.pesanan.delivery ? ` + delivery ${fmtRm(r.pesanan.delivery)} = ${fmtRm(r.pesanan.pelangganBayar)}` : ''}`)
    if (i.komisyenPct || i.komisyenSalePct || i.fiPct) L.push(`Komisyen ejen ${r2(i.komisyenPct)}%: ${fmtRm(r.pesanan.komisyen)} · Team sale ${r2(i.komisyenSalePct)}%: ${fmtRm(r.pesanan.komisyenSale)} · Fi ${r2(i.fiPct)}%: ${fmtRm(r.pesanan.fi)}`)
    L.push(`Kos: ${fmtRm(r.kos.seunit)}/kotak × ${fmtN(qty)}${r.kos.tetap ? ` + kos tetap ${fmtRm(r.kos.tetap)}` : ''} = ${fmtRm(r.kos.jumlah)}`)
    L.push(`Baki untung: ${fmtRm(r.pesanan.baki)} · Margin ${r.pesanan.marginPct.toFixed(1)}% (sasaran ${r2(i.marginSasaranPct)}%) — ${r.pesanan.marginCukup ? 'MENCUKUPI' : r.pesanan.bawahHad ? `BAWAH HAD ${MIN_MARGIN_FLOOR_PCT}%` : 'BAWAH SASARAN'}`)
    if (r.harga.minimumMargin != null) L.push(`Minimum untuk margin ${r2(i.marginSasaranPct)}%: ${fmtRm(r.harga.minimumMargin)}/kotak`)
    if (r.harga.minimumHad != null && r2(i.marginSasaranPct) !== MIN_MARGIN_FLOOR_PCT) L.push(`Had merah syarikat ${MIN_MARGIN_FLOOR_PCT}%: ${fmtRm(r.harga.minimumHad)}/kotak`)
    for (const w of r.warnings) L.push(`⚠ ${w}`)
  } else {
    L.push('*Sebut harga Custom Gift Box Kurma — SyababFresh*')
    if (a.ref) L.push(`Untuk: ${a.ref}`)
    L.push(r.tier.manual ? `${a.kurma || 'Pakej custom'} · ${fmtN(qty)} kotak${i.sticker ? ' · sticker logo' : ''}` : `${a.kurma} · ${a.weight} · ${fmtN(qty)} kotak${i.sticker ? ' · sticker logo' : ''}`)
    L.push(`Harga: ${fmtRm(r.harga.selepasDiskaun)}/kotak${i.diskaunPct ? ` (selepas diskaun ${r2(i.diskaunPct)}%)` : ''}`)
    L.push(`Jumlah: ${fmtRm(r.pesanan.jualan)}${r.pesanan.delivery ? ` + penghantaran ${fmtRm(r.pesanan.delivery)} = ${fmtRm(r.pesanan.pelangganBayar)}` : ' (penghantaran dikira berasingan)'}`)
    L.push('Deposit 50% untuk mula produksi · tempoh siap ~2 minggu selepas artwork disahkan')
  }
  if (a.link) L.push(a.link)
  return L.join('\n')
}

// ── Senarai item & simpanan (14 Dis 2026) ─────────────────────
// Team sale kumpul beberapa konfigurasi (3 jenis berbeza → 3 baris sebut harga), simpan ke DB bersama snapshot
// kos/harga/margin MASA SIMPAN (rujukan untung walaupun Sheet berubah kemudian), kemaskini esok, pautkan ke sebut harga.
// Setiap item simpan `query` (format pautan kalkulator) → boleh dinilai semula dengan Sheet semasa (`evalCalcQuery`).
export const MAX_SAVE_ITEMS = 30
export interface CalcItemSnapshot {
  mode: CalcMode; kurma: string; weight: string; qty: number; tier: string
  kosSeunit: number; cadangan: number; jual: number; selepasDiskaun: number
  jualan: number; kosJumlah: number; komisyen: number; komisyenSale: number; fi: number; delivery: number
  pelangganBayar: number; baki: number; marginPct: number; marginCukup: boolean
}
export interface CalcSaveItem { id: string; title: string; description: string; query: string; snapshot: CalcItemSnapshot }
export interface CalcSaveHistoryEntry { saved_at: string; by: string | null; sheet_fetched_at: string | null; items: CalcSaveItem[] }
export interface CalcSave {
  id: string; label: string; items: CalcSaveItem[]; sheet_fetched_at: string | null
  quotation_id: string | null; quotation: { quote_number: string | null; status: string | null } | null
  history?: CalcSaveHistoryEntry[]
  created_by_name: string | null; updated_by_name: string | null; created_at: string; updated_at: string
}

export function snapshotOf(sel: Partial<CalcSelection>, inputs: GiftCalcInputs, r: GiftCalcResult): CalcItemSnapshot {
  const bebas = sel.mode === 'bebas'
  return {
    mode: bebas ? 'bebas' : 'sheet', kurma: bebas ? '' : (sel.kurma ?? ''), weight: bebas ? '' : (sel.weight ?? ''), qty: inputs.qty, tier: r.tier.label,
    kosSeunit: r.kos.seunit, cadangan: r.harga.cadangan, jual: r.harga.jual, selepasDiskaun: r.harga.selepasDiskaun,
    jualan: r.pesanan.jualan, kosJumlah: r.kos.jumlah, komisyen: r.pesanan.komisyen, komisyenSale: r.pesanan.komisyenSale, fi: r.pesanan.fi, delivery: r.pesanan.delivery,
    pelangganBayar: r.pesanan.pelangganBayar, baki: r.pesanan.baki, marginPct: r.pesanan.marginPct, marginCukup: r.pesanan.marginCukup,
  }
}

/** "?a=1&b=2" / "a=1&b=2" → { a: '1', b: '2' } (kunci pertama menang). */
export function parseQueryString(qs: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of new URLSearchParams(String(qs ?? '').replace(/^\?/, ''))) if (!(k in out)) out[k] = v
  return out
}

/**
 * Nilai semula satu item senarai dari query tersimpan dengan baris Sheet SEMASA.
 * Kurma/berat yang dinyatakan tetapi tiada lagi dalam Sheet → result null + amaran (TIDAK diganti senyap — elak salah harga).
 */
export function evalCalcQuery<T extends GiftCalcRow>(query: string, rows: T[], stickerCfg: StickerConfig = STICKER_DEFAULTS): { sel: Partial<CalcSelection>; inputs: GiftCalcInputs; row: T | null; result: GiftCalcResult | null; warning: string | null } {
  const { sel, inputs } = decodeCalcQuery(parseQueryString(query))
  if (sel.mode === 'bebas') {
    const lines = sel.lines ?? []
    return { sel, inputs, row: null, result: lines.length ? computeGiftCalc({ lines }, inputs, stickerCfg) : null, warning: lines.length ? null : 'Kiraan bebas tanpa baris kos' }
  }
  const kurmas = [...new Set(rows.map(r => r.kurma))]
  const kurma = sel.kurma ?? kurmas[0] ?? ''
  if (!kurmas.includes(kurma)) return { sel, inputs, row: null, result: null, warning: `${kurma || 'Kurma'} tiada dalam Sheet semasa` }
  const weights = [...new Set(rows.filter(r => r.kurma === kurma).map(r => r.weight))].sort((a, b) => weightGrams(a) - weightGrams(b))
  const weight = sel.weight ?? weights[0] ?? ''
  if (!weights.includes(weight)) return { sel, inputs, row: null, result: null, warning: `${kurma} ${weight} tiada dalam Sheet semasa` }
  const picked = pickCustomTier(rows, kurma, weight, inputs.qty)
  return { sel: { ...sel, kurma, weight }, inputs, row: picked.row, result: picked.row ? computeGiftCalc(picked.row, inputs, stickerCfg) : null, warning: picked.warning }
}

export interface CalcCombined { count: number; qty: number; jualan: number; kos: number; komisyen: number; komisyenSale: number; fi: number; delivery: number; pelangganBayar: number; baki: number; marginPct: number }
/** Jumlah satu pesanan berbilang item — margin gabungan = Σ baki ÷ Σ pelanggan bayar. Delivery/kos tetap dijumlah ikut item (letak pada satu item sahaja). */
export function combineSnapshots(items: CalcItemSnapshot[]): CalcCombined {
  const sum = (f: (s: CalcItemSnapshot) => number) => r2(items.reduce((a, s) => a + num(f(s)), 0))
  const c: CalcCombined = {
    count: items.length, qty: items.reduce((a, s) => a + Math.max(0, Math.floor(num(s.qty))), 0),
    jualan: sum(s => s.jualan), kos: sum(s => s.kosJumlah), komisyen: sum(s => s.komisyen), komisyenSale: sum(s => s.komisyenSale), fi: sum(s => s.fi),
    delivery: sum(s => s.delivery), pelangganBayar: sum(s => s.pelangganBayar), baki: sum(s => s.baki), marginPct: 0,
  }
  c.marginPct = c.pelangganBayar > 0 ? r2(c.baki / c.pelangganBayar * 100) : 0
  return c
}

const SNAP_NUM = ['qty', 'kosSeunit', 'cadangan', 'jual', 'selepasDiskaun', 'jualan', 'kosJumlah', 'komisyen', 'komisyenSale', 'fi', 'delivery', 'pelangganBayar', 'baki', 'marginPct'] as const
/** Sahkan muatan item dari pelayar/DB: bentuk salah → null; nombor dibundar sen; teks dipotong. */
export function sanitizeSaveItems(raw: unknown): CalcSaveItem[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_SAVE_ITEMS) return null
  const out: CalcSaveItem[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') return null
    const o = x as Record<string, unknown>
    const sn = o.snapshot as Record<string, unknown> | undefined
    if (typeof o.query !== 'string' || o.query.length > 4000 || !sn || typeof sn !== 'object') return null
    const nums = {} as Record<(typeof SNAP_NUM)[number], number>
    for (const k of SNAP_NUM) { const v = Number(sn[k]); if (!Number.isFinite(v)) return null; nums[k] = k === 'qty' ? Math.max(1, Math.floor(v)) : r2(v) }
    const id = typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id) ? o.id : `it${out.length}_${Math.random().toString(36).slice(2, 8)}`
    out.push({
      id, title: String(o.title ?? '').slice(0, 200), description: String(o.description ?? '').slice(0, 1000), query: o.query,
      snapshot: { ...nums, mode: sn.mode === 'bebas' ? 'bebas' : 'sheet', kurma: String(sn.kurma ?? '').slice(0, 80), weight: String(sn.weight ?? '').slice(0, 20), tier: String(sn.tier ?? '').slice(0, 80), marginCukup: !!sn.marginCukup },
    })
  }
  return out
}

export interface QuotationHandoff {
  items: { name: string; description: string | null; qty: number; unit: string; rate: number }[]
  charges: { label: string; amount: number }[]
  calc_save_id?: string
}
/** Muatan pra-isi editor sebut harga: satu baris setiap item (harga selepas diskaun), caj penghantaran dijumlah jadi satu caj. */
export function quotationHandoffFrom(items: CalcSaveItem[], calcSaveId?: string | null): QuotationHandoff {
  const delivery = r2(items.reduce((a, it) => a + num(it.snapshot.delivery), 0))
  return {
    items: items.map(it => ({ name: it.title, description: it.description || null, qty: it.snapshot.qty, unit: 'box', rate: it.snapshot.selepasDiskaun })),
    charges: delivery > 0 ? [{ label: 'Caj penghantaran', amount: delivery }] : [],
    ...(calcSaveId ? { calc_save_id: calcSaveId } : {}),
  }
}

/** Ringkasan dalaman senarai item (WhatsApp kepada pemilik / nota CRM) — ada kos & margin, BUKAN untuk pelanggan. */
export function listSummaryText(a: { label: string; items: CalcSaveItem[]; link?: string }): string {
  const c = combineSnapshots(a.items.map(i => i.snapshot))
  const L = [`Senarai item custom gift — ${a.label || 'tanpa nama'} (${c.count} item, ${fmtN(c.qty)} kotak)`]
  a.items.forEach((it, i) => {
    const s = it.snapshot
    L.push(`${i + 1}. ${it.title}: ${fmtN(s.qty)} × ${fmtRm(s.selepasDiskaun)} = ${fmtRm(s.jualan)} · kos ${fmtRm(s.kosSeunit)}/unit · margin ${s.marginPct.toFixed(1)}%${s.marginCukup ? '' : s.marginPct < MIN_MARGIN_FLOOR_PCT ? ` (BAWAH HAD ${MIN_MARGIN_FLOOR_PCT}%)` : ' (bawah sasaran)'}`)
  })
  L.push(`Jumlah jualan ${fmtRm(c.jualan)}${c.delivery ? ` + delivery ${fmtRm(c.delivery)}` : ''} = ${fmtRm(c.pelangganBayar)} · kos ${fmtRm(c.kos)} · komisyen ${fmtRm(r2(c.komisyen + c.komisyenSale))} · fi ${fmtRm(c.fi)}`)
  L.push(`Baki untung ${fmtRm(c.baki)} · margin gabungan ${c.marginPct.toFixed(1)}%`)
  if (a.link) L.push(a.link)
  return L.join('\n')
}
