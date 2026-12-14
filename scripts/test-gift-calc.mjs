// Ujian unit enjin Kalkulator Custom Gift (lib/gift-calc-core).
// Guna: node --test scripts/test-gift-calc.mjs   (Node ≥ 23.6 — import .ts tulen tanpa alat tambahan)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeGiftCalc, pickCustomTier, customRows, derivePelarasan, minPriceForMargin, defaultInputs,
  encodeCalcQuery, decodeCalcQuery, summaryText, weightGrams, ceil2, STICKER_DEFAULTS,
} from '../src/lib/gift-calc-core.ts'

// Lekapan: contoh Sheet (Ready-made Libya Premium 100g) + baris Custom Libya / Tunisia 100g sebenar (Sheet 2027)
const RM_LIBYA = [[1, 5.00], [10, 4.90], [50, 4.50], [100, 4.30], [300, 4.00]]
  .map(([qty, price]) => ({ category: 'Ready-made', kurma: 'Libya Premium', weight: '100g', qty, cost: { kurma: 0.90, kotak: 0.30, ziplock: 0.10, upah: 0.50, lain: 0.10 }, total_cost: 1.90, price }))
const KECIL = [[50, 9.90, 2.97, 4.63], [100, 9.30, 1.85, 3.51], [200, 8.30, 1.33, 2.99]]
  .map(([qty, price, kotak, total]) => ({ category: 'Custom kuantiti kecil', kurma: 'Libya / Tunisia', weight: '100g', qty, cost: { kurma: 0.90, kotak, ziplock: 0.06, upah: 0.50, lain: 0.20 }, total_cost: total, price }))
const PUKAL = [[500, 5.70, 2.00, 3.66], [1000, 5.30, 1.87, 3.53], [2000, 4.90, 0.95, 2.61]]
  .map(([qty, price, kotak, total]) => ({ category: 'Custom pukal', kurma: 'Libya / Tunisia', weight: '100g', qty, cost: { kurma: 0.90, kotak, ziplock: 0.06, upah: 0.50, lain: 0.20 }, total_cost: total, price }))
const POUCH = [{ category: 'Pouch M1 · Metalised', kurma: 'Ajwa A', weight: '50g', qty: 100, cost: { kurma: 0.8, kotak: 2.9, ziplock: 0, upah: 0.5, lain: 0 }, total_cost: 4.2, price: 5.9 }]
const ROWS = [...RM_LIBYA, ...KECIL, ...PUKAL, ...POUCH]
const CUSTOM = customRows(ROWS)

// Lalai ujian: komisyen team sale 0 supaya angka contoh Sheet kekal; lalai sebenar (2%) diuji dalam kes 16
// Lekapan ujian 1–20 ditulis pada sasaran 20% (lalai asal); lalai sebenar kini 30% (pemilik 14 Dis 2026) — ujian 21 semak lalai & had.
const inp = (o = {}) => ({ ...defaultInputs(), komisyenSalePct: 0, marginSasaranPct: 20, ...o })
const pick = (qty) => pickCustomTier(CUSTOM, 'Libya / Tunisia', '100g', qty).row

test('1. contoh Sheet: Ready-made Libya 100g × 1000 @ margin sasaran 20%', () => {
  const { row } = pickCustomTier(RM_LIBYA, 'Libya Premium', '100g', 1000)
  assert.equal(row.qty, 300)
  const r = computeGiftCalc(row, inp({ qty: 1000, marginSasaranPct: 20 }))
  assert.equal(r.kos.seunit, 1.90)
  assert.equal(r.harga.cadangan, 4.00)
  assert.equal(r.pesanan.jualan, 4000)
  assert.equal(r.kos.jumlah, 1900)
  assert.equal(r.pesanan.baki, 2100)
  assert.equal(r.pesanan.marginPct, 52.5)
  assert.equal(r.pesanan.marginCukup, true)
  assert.equal(r.harga.minimumMargin, 2.38)
  assert.ok(r.steps.some(s => s.id === 'minimum'))
})

test('2. tier: kecil + pukal digabung, terbesar ≤ qty', () => {
  assert.equal(pick(300).qty, 200); assert.equal(pick(300).category, 'Custom kuantiti kecil')
  assert.equal(pick(700).qty, 500); assert.equal(pick(700).category, 'Custom pukal')
  assert.equal(pick(2000).qty, 2000)
  assert.equal(pick(5000).qty, 2000)
  const ok = pickCustomTier(CUSTOM, 'Libya / Tunisia', '100g', 50); assert.equal(ok.row.qty, 50); assert.equal(ok.warning, null)
  const low = pickCustomTier(CUSTOM, 'Libya / Tunisia', '100g', 49); assert.equal(low.row.qty, 50); assert.match(low.warning, /Minimum 50/)
  assert.equal(pickCustomTier(CUSTOM, 'Kurma Tiada', '100g', 100).row, null)
})

test('3. customRows: buang Ready-made & Pouch', () => {
  assert.equal(CUSTOM.length, 6)
  assert.ok(CUSTOM.every(r => /custom/i.test(r.category)))
  assert.ok(!CUSTOM.some(r => /pouch|ready/i.test(r.category)))
})

test('4. derivePelarasan dari jumlah kos', () => {
  assert.equal(derivePelarasan({ ...KECIL[0], total_cost: 4.70 }), 0.07)
  assert.equal(derivePelarasan(KECIL[0]), 0)
  // pelarasan masuk kos seunit
  const r = computeGiftCalc({ ...KECIL[0], total_cost: 4.70 }, inp({ qty: 50 }))
  assert.equal(r.kos.seunit, 4.70)
})

test('5. sticker: +0.31 kos seunit, +0.50 harga; minimum 100 keping', () => {
  const on = computeGiftCalc(KECIL[0], inp({ qty: 100, sticker: true }))
  assert.equal(on.kos.seunit, 4.94)                       // 4.63 + 0.31
  assert.equal(on.harga.cadangan, 10.40)                  // 9.90 + 0.50
  assert.equal(on.kos.lines.find(l => l.key === 'sticker').diguna, 0.31)
  assert.ok(!on.warnings.some(w => /Sticker minimum/.test(w)))
  const sell = computeGiftCalc(KECIL[0], inp({ qty: 100, sticker: true, stickerSell: 0.80 }))
  assert.equal(sell.harga.cadangan, 10.70)
  const low = computeGiftCalc(KECIL[0], inp({ qty: 60, sticker: true }))
  assert.ok(low.warnings.some(w => /Sticker minimum 100/.test(w)))
  const off = computeGiftCalc(KECIL[0], inp({ qty: 60 }))
  assert.equal(off.kos.lines.find(l => l.key === 'sticker').diguna, 0)
  assert.equal(off.harga.cadangan, 9.90)
  assert.ok(!off.warnings.some(w => /Sticker/.test(w)))
  // konfigurasi sticker dari Sheet menimpa lalai
  const cfg = computeGiftCalc(KECIL[0], inp({ qty: 100, sticker: true }), { ...STICKER_DEFAULTS, cost: 0.15, tampal: 0.25 })
  assert.equal(cfg.kos.lines.find(l => l.key === 'sticker').diguna, 0.40)
})

test('6. diskaun dibundar ke sen seunit sebelum darab kuantiti', () => {
  const r = computeGiftCalc(KECIL[0], inp({ qty: 50, diskaunPct: 7.5 }))
  assert.equal(r.harga.selepasDiskaun, 9.16)              // 9.1575 → 9.16
  assert.equal(r.pesanan.jualan, 458)                     // 9.16 × 50 (bukan 457.875)
})

test('7. komisyen & fi dibundar bagi satu pesanan', () => {
  // Harga manual supaya S = 4567.89: 4567.89 / 100 = 45.6789 → guna qty 1 dengan harga 4567.89 (hampir, sah formula)
  const r = computeGiftCalc(KECIL[0], inp({ qty: 100, hargaManual: 45.6789, komisyenPct: 3, fiPct: 2.5 }))
  assert.equal(r.harga.selepasDiskaun, 45.68)            // bundar sen seunit
  assert.equal(r.pesanan.jualan, 4568)
  assert.equal(r.pesanan.komisyen, 137.04)
  assert.equal(r.pesanan.fi, 114.2)
})

test('8. caj delivery pelanggan: masuk jumlah bayar & margin, tiada komisyen', () => {
  const r = computeGiftCalc(KECIL[1], inp({ qty: 100, komisyenPct: 5, cajDelivery: 200 }))
  assert.equal(r.pesanan.jualan, 930)
  assert.equal(r.pesanan.komisyen, 46.5)                  // 930 × 5%, bukan (930+200) × 5%
  assert.equal(r.pesanan.pelangganBayar, 1130)
  assert.equal(r.kos.jumlah, 351)
  assert.equal(r.pesanan.baki, 732.5)                     // 1130 − 351 − 46.5
  assert.equal(r.pesanan.marginPct, 64.82)                // 732.5 / 1130
  assert.ok(r.steps.find(s => s.id === 'komisyen').formula.includes('delivery tiada komisyen'))
})

test('9. minimum untuk margin: cukup pada harga minimum, tak cukup 1 sen bawahnya', () => {
  const base = inp({ qty: 100, diskaunPct: 5, komisyenPct: 3, fiPct: 2, marginSasaranPct: 20, cajDelivery: 150, kosTetap: { design: 80, penghantaran: 0, operasi: 0 } })
  const r = computeGiftCalc(KECIL[1], base)
  const pmin = r.harga.minimumMargin
  assert.ok(pmin > 0)
  const at = computeGiftCalc(KECIL[1], { ...base, hargaManual: pmin })
  assert.equal(at.pesanan.marginCukup, true)
  const below = computeGiftCalc(KECIL[1], { ...base, hargaManual: Math.round((pmin - 0.01) * 100) / 100 })
  assert.equal(below.pesanan.marginCukup, false)
})

test('10. pengawal penyebut & kos sifar', () => {
  assert.equal(minPriceForMargin({ kosJumlah: 1000, delivery: 0, qty: 100, d: 0, k: 40, f: 40, m: 20 }), null)
  const r = computeGiftCalc(KECIL[0], inp({ qty: 100, komisyenPct: 50, fiPct: 30, marginSasaranPct: 20 }))
  assert.equal(r.harga.minimumMargin, null)
  assert.ok(r.warnings.some(w => /mencapai 100%/.test(w)))
  assert.equal(minPriceForMargin({ kosJumlah: 100, delivery: 500, qty: 100, d: 0, k: 0, f: 0, m: 20 }), 0)   // C − D(1−m) ≤ 0
  assert.equal(ceil2(2.375), 2.38); assert.equal(ceil2(2.38), 2.38); assert.equal(ceil2(1.9 / 0.8 / 1000 * 1000), 2.38)
})

test('11. harga manual menimpa cadangan; bawah kos → amaran', () => {
  const r = computeGiftCalc(KECIL[0], inp({ qty: 50, hargaManual: 7.00 }))
  assert.equal(r.harga.cadangan, 9.90)
  assert.equal(r.harga.jual, 7.00)
  assert.equal(r.pesanan.jualan, 350)
  assert.ok(!r.warnings.some(w => /bawah kos/.test(w)))
  const low = computeGiftCalc(KECIL[0], inp({ qty: 50, hargaManual: 4.00 }))
  assert.ok(low.warnings.some(w => /bawah kos seunit/.test(w)))
  assert.equal(low.pesanan.marginCukup, false)
})

test('12. kos kurma RM/kg ikut gram', () => {
  const r = computeGiftCalc(KECIL[0], inp({ qty: 50, kurmaRmPerKg: 12 }))
  const line = r.kos.lines.find(l => l.key === 'kurma')
  assert.equal(line.master, 0.90); assert.equal(line.baharu, 1.20); assert.equal(line.diguna, 1.20)
  assert.equal(r.kos.seunit, 4.93)                        // 4.63 − 0.90 + 1.20
  const big = computeGiftCalc({ ...KECIL[0], weight: '500g' }, inp({ qty: 50, kurmaRmPerKg: 12 }))
  assert.equal(big.kos.lines.find(l => l.key === 'kurma').diguna, 6.00)
  assert.equal(weightGrams('1,000g'), 1000); assert.equal(weightGrams('1kg'), 1000); assert.equal(weightGrams('abc'), 0)
})

test('13. kos baharu komponen + kos tetap pesanan', () => {
  const r = computeGiftCalc(KECIL[0], inp({ qty: 50, kosBaharu: { kotak: 1.50 }, kosTetap: { design: 300, penghantaran: 0, operasi: 0 } }))
  const kotak = r.kos.lines.find(l => l.key === 'kotak')
  assert.equal(kotak.master, 2.97); assert.equal(kotak.baharu, 1.50); assert.equal(kotak.diguna, 1.50)
  assert.equal(r.kos.lines.find(l => l.key === 'upah').baharu, null)
  assert.equal(r.kos.seunit, 3.16)                        // 4.63 − 2.97 + 1.50
  assert.equal(r.kos.tetap, 300)
  assert.equal(r.kos.jumlah, 458)                         // 3.16 × 50 + 300
})

test('14. encode/decode query: pusingan penuh & sampah → lalai', () => {
  const inputs = inp({ qty: 300, diskaunPct: 5, komisyenPct: 10, fiPct: 1.5, marginSasaranPct: 25, sticker: true, stickerSell: 0.6, cajDelivery: 120, hargaManual: 12.5, kurmaRmPerKg: 14, kosBaharu: { kotak: 1.5, rizab: 0.05 }, kosTetap: { design: 100, penghantaran: 50, operasi: 0 } })
  const qs = encodeCalcQuery({ kurma: 'Libya / Tunisia', weight: '100g', ref: 'Syarikat ABC' }, inputs)
  const back = decodeCalcQuery(new URLSearchParams(qs))
  assert.deepEqual(back.sel, { kurma: 'Libya / Tunisia', weight: '100g', ref: 'Syarikat ABC' })
  assert.deepEqual(back.inputs, inputs)
  // lalai → pautan pendek (hanya q)
  assert.equal(encodeCalcQuery({}, defaultInputs()), 'q=100')
  const junk = decodeCalcQuery({ q: 'abc', m: '-5', st: 'maybe', d: '250', w: 'besar', kb_kotak: 'x' })
  assert.equal(junk.inputs.qty, 100); assert.equal(junk.inputs.marginSasaranPct, 0); assert.equal(junk.inputs.sticker, false); assert.equal(junk.inputs.diskaunPct, 100)
  assert.equal(junk.sel.weight, undefined); assert.equal(junk.inputs.kosBaharu.kotak, undefined)
  assert.deepEqual(decodeCalcQuery(undefined).inputs, defaultInputs())
  // ks lalai 2 → tidak dikodkan; ks lain dikodkan
  assert.equal(new URLSearchParams(encodeCalcQuery({}, defaultInputs())).get('ks'), null)
  assert.equal(decodeCalcQuery(new URLSearchParams(encodeCalcQuery({}, inp({ komisyenSalePct: 3.5 })))).inputs.komisyenSalePct, 3.5)
})

test('16. komisyen team sale lalai 2% atas jualan selepas diskaun; masuk baki, margin & minimum', () => {
  assert.equal(defaultInputs().komisyenSalePct, 2)
  const { row } = pickCustomTier(RM_LIBYA, 'Libya Premium', '100g', 1000)
  const r = computeGiftCalc(row, { ...defaultInputs(), marginSasaranPct: 20, qty: 1000 })
  assert.equal(r.pesanan.komisyenSale, 80)                 // 4000 × 2%
  assert.equal(r.pesanan.komisyen, 0)
  assert.equal(r.pesanan.baki, 2020)                       // 4000 − 1900 − 80
  assert.equal(r.pesanan.marginPct, 50.5)
  assert.equal(r.harga.minimumMargin, 2.44)                // 1900 / (1 − 0.02 − 0.20) / 1000 = 2.4359 → 2.44
  const at = computeGiftCalc(row, { ...defaultInputs(), marginSasaranPct: 20, qty: 1000, hargaManual: 2.44 })
  assert.equal(at.pesanan.marginCukup, true)
  const below = computeGiftCalc(row, { ...defaultInputs(), marginSasaranPct: 20, qty: 1000, hargaManual: 2.43 })
  assert.equal(below.pesanan.marginCukup, false)
  // delivery tiada komisyen team sale; ejen + team sale digabung dalam penyebut minimum
  const dl = computeGiftCalc(row, { ...defaultInputs(), marginSasaranPct: 20, qty: 1000, cajDelivery: 300, komisyenPct: 5 })
  assert.equal(dl.pesanan.komisyenSale, 80); assert.equal(dl.pesanan.komisyen, 200)
  assert.ok(dl.steps.some(s => s.id === 'komisyen_sale'))
  assert.ok(summaryText({ kurma: row.kurma, weight: row.weight, inputs: { ...defaultInputs(), marginSasaranPct: 20, qty: 1000 }, result: r, internal: true }).includes('Team sale 2%'))
})

test('17. kiraan bebas: senarai kos sendiri → harga cadangan dari margin sasaran, bundar naik RM0.10 (contoh WhatsApp Hasbi)', () => {
  // 470 pcs: Box 9 + ajwa vip 150g 5.85 + safawi large 150g 2.70 + bekas 1.60×2 3.20 = 20.75; Hasbi jual 25.90
  const spec = { lines: [{ label: 'Box', amount: 9 }, { label: 'Ajwa VIP 150g', amount: 5.85 }, { label: 'Safawi large 150g', amount: 2.70 }, { label: 'Bekas 1.60 × 2', amount: 3.20 }] }
  const r = computeGiftCalc(spec, inp({ qty: 470, marginSasaranPct: 20 }))
  assert.equal(r.tier.manual, true)
  assert.equal(r.kos.seunit, 20.75)
  assert.equal(r.harga.katalog, null)
  assert.equal(r.harga.minimumMargin, 25.94)              // 20.75 / 0.8 = 25.9375 → 25.94
  assert.equal(r.harga.cadangan, 26.00)                   // bundar naik RM0.10
  assert.equal(Math.round(r.harga.cadangan * 100) % 10, 0)
  assert.equal(r.pesanan.marginCukup, true)
  // harga Hasbi 25.90 → margin 19.9% < 20 → tak cukup (jawapan kepada "ok x harga ni?")
  const h = computeGiftCalc(spec, inp({ qty: 470, marginSasaranPct: 20, hargaManual: 25.90 }))
  assert.equal(h.pesanan.marginPct, 19.88)
  assert.equal(h.pesanan.marginCukup, false)
  // dengan komisyen team sale lalai 2%: cadangan naik, margin selepas komisyen tetap ≥ 20
  const ks = computeGiftCalc(spec, { ...defaultInputs(), qty: 470, marginSasaranPct: 20 })
  assert.ok(ks.harga.cadangan > 26.00)
  assert.equal(ks.pesanan.marginCukup, true)
  assert.equal(computeGiftCalc(spec, { ...defaultInputs(), qty: 470, marginSasaranPct: 20, hargaManual: Math.round((ks.harga.minimumMargin - 0.01) * 100) / 100 }).pesanan.marginCukup, false)
  // sticker dalam kiraan bebas = kos sahaja (harga diterbit dari margin, tiada +0.50)
  const st = computeGiftCalc(spec, inp({ qty: 470, marginSasaranPct: 20, sticker: true }))
  assert.equal(st.kos.seunit, 21.06)
  assert.equal(st.harga.minimumMargin, 26.33)             // 21.06 / 0.8 = 26.325
  assert.equal(st.harga.cadangan, 26.40)
  // baris kosong diabaikan; label kosong → "Item n"; senarai kosong → amaran
  const e = computeGiftCalc({ lines: [{ label: '', amount: 2 }, { label: 'x', amount: 0 }, { label: '', amount: 0 }] }, inp({ qty: 50 }))
  assert.equal(e.kos.lines[0].label, 'Item 1'); assert.equal(e.kos.seunit, 2)
  assert.ok(computeGiftCalc({ lines: [] }, inp({ qty: 50 })).warnings.some(w => /Senarai kos kosong/.test(w)))
  // URL: mod & baris kos pusingan penuh; aksara | ~ dibersihkan
  const qs = encodeCalcQuery({ ref: 'ABC', mode: 'bebas', lines: [{ label: 'Box | besar', amount: 9 }, { label: 'Kacang~mix', amount: 4.8 }] }, inp({ qty: 470 }))
  const back = decodeCalcQuery(new URLSearchParams(qs))
  assert.equal(back.sel.mode, 'bebas')
  assert.deepEqual(back.sel.lines, [{ label: 'Box   besar', amount: 9 }, { label: 'Kacang mix', amount: 4.8 }])
  assert.equal(decodeCalcQuery(new URLSearchParams('q=50')).sel.mode, undefined)
  // summary dalaman senaraikan baris; pelanggan tiada kos
  const txt = summaryText({ kurma: 'Pakej Raya', weight: '', ref: 'ABC', inputs: inp({ qty: 470 }), result: r, internal: true })
  assert.ok(txt.includes('Ajwa VIP 150g') && txt.includes('RM26.00'))
  assert.ok(!/Kos|Ajwa VIP|Bekas|20\.75/.test(summaryText({ kurma: 'Pakej Raya', weight: '', inputs: inp({ qty: 470 }), result: r, internal: false })))
})

test('15. summaryText: dalaman ada kos & margin; pelanggan tiada', () => {
  const inputs = inp({ qty: 300, komisyenPct: 10, marginSasaranPct: 20 })
  const row = pick(300)
  const r = computeGiftCalc(row, inputs)
  const internal = summaryText({ kurma: row.kurma, weight: row.weight, ref: 'ABC Sdn Bhd', inputs, result: r, link: 'https://x/y?q=300', internal: true })
  for (const s of ['Libya / Tunisia', '100g', '300 kotak', 'RM8.30', 'Margin', 'MENCUKUPI', 'Kos:', 'https://x/y?q=300']) assert.ok(internal.includes(s), `dalaman perlu "${s}"`)
  const cust = summaryText({ kurma: row.kurma, weight: row.weight, inputs, result: r, internal: false })
  assert.ok(cust.includes('RM8.30') && cust.includes('300 kotak'))
  assert.ok(!/Kos:|Margin|komisyen/i.test(cust))
})

// ── Senarai item & simpanan (14 Dis 2026) ─────────────────────
import { snapshotOf, combineSnapshots, evalCalcQuery, parseQueryString, sanitizeSaveItems, quotationHandoffFrom, listSummaryText, r2, MAX_SAVE_ITEMS } from '../src/lib/gift-calc-core.ts'

test('18. snapshot item & gabungan: 2 item satu pesanan → jumlah & margin gabungan = Σ baki ÷ Σ bayar', () => {
  const custom = customRows(ROWS); const K = custom[0].kurma, W = custom[0].weight
  const ia = inp({ qty: 100, cajDelivery: 50 })
  const ra = computeGiftCalc(pickCustomTier(custom, K, W, 100).row, ia)
  const sa = snapshotOf({ kurma: K, weight: W, mode: 'sheet' }, ia, ra)
  assert.equal(sa.mode, 'sheet'); assert.equal(sa.kurma, K); assert.equal(sa.qty, 100); assert.equal(sa.selepasDiskaun, 9.30); assert.equal(sa.kosSeunit, 3.51); assert.equal(sa.delivery, 50); assert.equal(sa.marginCukup, true)
  const lines = [{ label: 'Kotak', amount: 9 }, { label: 'Ajwa VIP 150g', amount: 5.85 }, { label: 'Safawi', amount: 2.7 }, { label: 'Bekas', amount: 3.2 }]
  const ib = inp({ qty: 470 }); const rb = computeGiftCalc({ lines }, ib)
  const sb = snapshotOf({ mode: 'bebas', lines }, ib, rb)
  assert.equal(sb.mode, 'bebas'); assert.equal(sb.kurma, ''); assert.equal(sb.cadangan, 26)
  const c = combineSnapshots([sa, sb])
  assert.equal(c.count, 2); assert.equal(c.qty, 570)
  assert.equal(c.jualan, r2(ra.pesanan.jualan + rb.pesanan.jualan)); assert.equal(c.delivery, 50)
  assert.equal(c.pelangganBayar, r2(ra.pesanan.pelangganBayar + rb.pesanan.pelangganBayar))
  assert.equal(c.kos, r2(ra.kos.jumlah + rb.kos.jumlah)); assert.equal(c.baki, r2(ra.pesanan.baki + rb.pesanan.baki))
  assert.equal(c.marginPct, r2(c.baki / c.pelangganBayar * 100))
  assert.deepEqual(combineSnapshots([]), { count: 0, qty: 0, jualan: 0, kos: 0, komisyen: 0, komisyenSale: 0, fi: 0, delivery: 0, pelangganBayar: 0, baki: 0, marginPct: 0 })
})

test('19. evalCalcQuery: nilai semula query tersimpan dengan Sheet semasa; kurma hilang → amaran, bukan ganti senyap', () => {
  const custom = customRows(ROWS); const K = custom[0].kurma, W = custom[0].weight
  const i = inp({ qty: 300, diskaunPct: 5, sticker: true })
  const ev = evalCalcQuery(encodeCalcQuery({ kurma: K, weight: W, mode: 'sheet' }, i), custom)
  assert.deepEqual(ev.result, computeGiftCalc(pickCustomTier(custom, K, W, 300).row, i))
  assert.equal(ev.row.qty, 200); assert.equal(ev.warning, null); assert.equal(ev.sel.kurma, K)
  assert.equal(evalCalcQuery('q=100', custom).sel.kurma, K)                       // pautan lama tanpa kurma → kurma pertama
  const gone = evalCalcQuery(encodeCalcQuery({ kurma: 'Kurma Hilang', weight: W }, i), custom)
  assert.equal(gone.result, null); assert.match(gone.warning, /tiada dalam Sheet/)
  const goneW = evalCalcQuery(encodeCalcQuery({ kurma: K, weight: '9kg' }, i), custom)
  assert.equal(goneW.result, null); assert.match(goneW.warning, /9kg tiada/)
  const lines = [{ label: 'Kotak', amount: 9 }, { label: 'Isi', amount: 11.75 }]
  const evb = evalCalcQuery('?' + encodeCalcQuery({ mode: 'bebas', lines }, inp({ qty: 470 })), custom)
  assert.equal(evb.result.kos.seunit, 20.75); assert.equal(evb.result.harga.cadangan, 26); assert.equal(evb.row, null)
  assert.equal(evalCalcQuery('mode=bebas&q=10', custom).result, null)
  assert.deepEqual(parseQueryString('?a=1&b=2&a=3'), { a: '1', b: '2' })
})

test('20. sanitizeSaveItems & quotationHandoffFrom: muatan sah dibundar, bentuk salah → null; 3 item → 3 baris + satu caj penghantaran', () => {
  const custom = customRows(ROWS); const K = custom[0].kurma, W = custom[0].weight
  const mk = (qty, extra = {}) => {
    const i = inp({ qty, ...extra }); const r = computeGiftCalc(pickCustomTier(custom, K, W, qty).row, i)
    return { id: `it${qty}`, title: `Custom ${W} — ${K}`, description: `${qty} kotak`, query: encodeCalcQuery({ kurma: K, weight: W }, i), snapshot: snapshotOf({ kurma: K, weight: W }, i, r) }
  }
  const items = [mk(100, { cajDelivery: 80 }), mk(200), mk(600)]
  const clean = sanitizeSaveItems(JSON.parse(JSON.stringify(items)))
  assert.equal(clean.length, 3); assert.deepEqual(clean[0].snapshot, items[0].snapshot); assert.equal(clean[2].id, 'it600'); assert.equal(clean[2].query, items[2].query)
  const dirty = sanitizeSaveItems([{ ...items[0], id: 'bad id!', snapshot: { ...items[0].snapshot, kosSeunit: 3.5149999, qty: '100.7' } }])
  assert.equal(dirty[0].snapshot.kosSeunit, 3.51); assert.equal(dirty[0].snapshot.qty, 100); assert.match(dirty[0].id, /^it0_/)
  assert.equal(sanitizeSaveItems('x'), null); assert.equal(sanitizeSaveItems([{ query: 'q=1' }]), null); assert.equal(sanitizeSaveItems([null]), null)
  assert.equal(sanitizeSaveItems([{ ...items[0], snapshot: { ...items[0].snapshot, baki: 'abc' } }]), null)
  assert.equal(sanitizeSaveItems(Array.from({ length: MAX_SAVE_ITEMS + 1 }, () => items[0])), null)
  assert.deepEqual(sanitizeSaveItems([]), [])
  const h = quotationHandoffFrom(items, 'save-1')
  assert.equal(h.items.length, 3); assert.equal(h.items[0].unit, 'box'); assert.equal(h.items[0].rate, items[0].snapshot.selepasDiskaun); assert.equal(h.items[2].qty, 600); assert.equal(h.items[1].description, '200 kotak')
  assert.deepEqual(h.charges, [{ label: 'Caj penghantaran', amount: 80 }]); assert.equal(h.calc_save_id, 'save-1')
  assert.equal('calc_save_id' in quotationHandoffFrom([mk(100)]), false); assert.deepEqual(quotationHandoffFrom([mk(100)]).charges, [])
  const txt = listSummaryText({ label: 'ABC', items, link: 'https://x' })
  assert.ok(txt.includes('3 item') && txt.includes('margin gabungan') && txt.includes('1. Custom') && txt.endsWith('https://x'))
})

import { DEFAULT_MARGIN_PCT, MIN_MARGIN_FLOOR_PCT } from '../src/lib/gift-calc-core.ts'

test('21. lalai margin sasaran 30% (harga buka) + had merah syarikat 20%: amaran, harga minimum had, pautan tanpa m = 30', () => {
  assert.equal(DEFAULT_MARGIN_PCT, 30); assert.equal(MIN_MARGIN_FLOOR_PCT, 20)
  assert.equal(defaultInputs().marginSasaranPct, 30); assert.equal(decodeCalcQuery({}).inputs.marginSasaranPct, 30)
  assert.ok(!/(^|&)m=/.test(encodeCalcQuery({}, defaultInputs()))); assert.match(encodeCalcQuery({}, { ...defaultInputs(), marginSasaranPct: 20 }), /(^|&)m=20(&|$)/)
  const custom = customRows(ROWS); const K = custom[0].kurma, W = custom[0].weight
  const row = pickCustomTier(custom, K, W, 100).row               // harga 9.30, kos 3.51
  const base = { ...defaultInputs(), komisyenSalePct: 0, qty: 100 }  // sasaran 30%
  const ok = computeGiftCalc(row, base)
  assert.equal(ok.pesanan.marginCukup, true); assert.equal(ok.pesanan.bawahHad, false)
  assert.equal(ok.harga.minimumMargin, 5.02)                        // 3.51 ÷ 0.70 → bundar naik
  assert.equal(ok.harga.minimumHad, 4.39)                           // 3.51 ÷ 0.80 → garis merah
  assert.ok(ok.steps.some(s => s.id === 'minimum_had'))
  const amber = computeGiftCalc(row, { ...base, hargaManual: 4.60 })  // 23.7%: bawah sasaran, atas had
  assert.equal(amber.pesanan.marginCukup, false); assert.equal(amber.pesanan.bawahHad, false)
  assert.ok(amber.warnings.some(w => /bawah sasaran 30%/.test(w))); assert.ok(!amber.warnings.some(w => /HAD MINIMUM/.test(w)))
  const red = computeGiftCalc(row, { ...base, hargaManual: 4.20 })    // 16.4%: bawah had
  assert.equal(red.pesanan.bawahHad, true); assert.equal(red.pesanan.marginCukup, false)
  assert.ok(red.warnings.some(w => /HAD MINIMUM SYARIKAT 20%/.test(w))); assert.ok(!red.warnings.some(w => /bawah sasaran/.test(w)))
  // tepat pada had → bukan bawah had
  assert.equal(computeGiftCalc(row, { ...base, hargaManual: 4.39 }).pesanan.bawahHad, false)
  // sasaran = had → minimumHad sama dengan minimumMargin
  const same = computeGiftCalc(row, { ...base, marginSasaranPct: 20 }); assert.equal(same.harga.minimumHad, same.harga.minimumMargin)
  // kiraan bebas contoh Hasbi pada lalai baharu (30%, team sale 2%): 20.75 ÷ 0.68 = 30.52 → cadangan 30.60
  const bebas = computeGiftCalc({ lines: [{ label: 'Kotak', amount: 9 }, { label: 'Isi', amount: 11.75 }] }, { ...defaultInputs(), qty: 470 })
  assert.equal(bebas.harga.minimumMargin, 30.52); assert.equal(bebas.harga.cadangan, 30.6); assert.equal(bebas.pesanan.marginCukup, true)
  // ringkasan dalaman sebut status had
  const txt = summaryText({ kurma: K, weight: W, inputs: { ...base, hargaManual: 4.20 }, result: red, internal: true })
  assert.match(txt, /BAWAH HAD 20%/)
})
