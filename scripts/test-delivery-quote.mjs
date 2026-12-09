// Ujian unit peraturan kos penghantaran (lib/delivery-quote-core, migration 185).
// Guna: node --test scripts/test-delivery-quote.mjs   (Node ≥ 23.6 — import .ts tulen tanpa alat tambahan)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeQuote, pickTier, isEastMalaysiaPostcode, isKlangValley } from '../src/lib/delivery-quote-core.ts'

const NINJA = [[0,2,15],[2,3,17],[3,4,19],[4,5,21],[5,10,30],[10,15,35],[15,20,40],[20,25,45],[25,30,50],[30,null,60]]
  .map(([min_kg,max_kg,fee]) => ({ carrier_id:'ninja_cold', zone:null, min_kg, max_kg, fee }))
const POS_SEM = [[0,1,8],[1,2,10],[2,3,12],[3,5,16],[5,null,22]].map(([min_kg,max_kg,fee]) => ({ carrier_id:'poslaju', zone:'semenanjung', min_kg, max_kg, fee }))
const POS_SS  = [[0,1,14],[1,2,20],[2,3,26],[3,5,36],[5,null,50]].map(([min_kg,max_kg,fee]) => ({ carrier_id:'poslaju', zone:'sabah_sarawak', min_kg, max_kg, fee }))
const TIERS = [...NINJA, ...POS_SEM, ...POS_SS]

const KV   = { state:'Selangor', delivery_fee:15, is_active:true, courier_override:null }
const KVPOS= { state:'Selangor', delivery_fee:15, is_active:true, courier_override:'pos' }
const JB   = { state:'Johor',    delivery_fee:15, is_active:true, courier_override:null }
const OFF  = { state:'Johor',    delivery_fee:15, is_active:false, courier_override:null }

const S = (o={}) => ({ freeMin:99999, defaultFee:15, pickupEnabled:true, dryEnabled:true, poslajuPackingGrams:200, coldPackingGrams:0, ...o })
const item = (o={}) => ({ product_id:'p', variant_id:null, quantity:1, is_cold:false, weight_grams:1000, free_shipping:false, ...o })
const fresh = (o={}) => item({ is_cold:true, ...o })
const q = (items, postcode, zone, settings={}, subtotal=50) => computeQuote({ items, subtotal, postcode, zone, tiers:TIERS, settings:S(settings) })
const opt = (quote, id) => quote.options.find(o => o.id === id)

test('helpers', () => {
  assert.equal(isEastMalaysiaPostcode('88000'), true)
  assert.equal(isEastMalaysiaPostcode('93000'), true)
  assert.equal(isEastMalaysiaPostcode('87000'), true)
  assert.equal(isEastMalaysiaPostcode('80000'), false)
  assert.equal(isKlangValley('43650','Selangor'), true)
  assert.equal(isKlangValley('43650',null), true)
  assert.equal(isKlangValley('80000',null), false)
  assert.equal(pickTier(TIERS,'ninja_cold',undefined,2.0).fee, 17, 'max_kg eksklusif: 2.0 → tier 2–3')
  assert.equal(pickTier(TIERS,'ninja_cold',undefined,1.99).fee, 15)
  assert.equal(pickTier(TIERS,'poslaju','sabah_sarawak',0.5).fee, 14)
  assert.equal(pickTier(TIERS,'poslaju','semenanjung',99).fee, 22)
})

test('troli segar LK → cold 15, mod cold, tiada pilihan kering', () => {
  const r = q([fresh()], '43650', KV)
  assert.equal(r.mode, 'cold'); assert.equal(r.default, 'cold')
  assert.equal(opt(r,'cold').fee, 15); assert.equal(opt(r,'cold').available, true)
  assert.equal(opt(r,'poslaju').available, false); assert.equal(opt(r,'sameday').available, false)
  assert.equal(opt(r,'pickup').available, true)
})

test('troli segar luar LK → tier Ninja ikut berat item (tanpa kotak)', () => {
  assert.equal(opt(q([fresh({ weight_grams:1500 })], '80000', JB),'cold').fee, 15)
  assert.equal(opt(q([fresh({ weight_grams:2000 })], '80000', JB),'cold').fee, 17)
  assert.equal(opt(q([fresh({ weight_grams:5000 })], '80000', JB),'cold').fee, 30, 'kotak 200 g TIDAK sentuh jalur sejuk (5.0 kg → 5–10)')
  assert.equal(opt(q([fresh({ weight_grams:30000 })], '80000', JB),'cold').fee, 60)
  assert.equal(opt(q([fresh({ weight_grams:null, quantity:3 })], '80000', JB),'cold').fee, 15, 'berat tiada → 500 g × 3 = 1.5 kg')
})

test('foam box + ice pack 300 g: segar luar LK 1800 g → 2.1 kg → tier 2–3 (17); LK & kering tak terjejas', () => {
  const r = q([fresh({ weight_grams:1800 })], '80000', JB, { coldPackingGrams:300 })
  assert.equal(r.coldWeightKg, 2.1); assert.equal(opt(r,'cold').fee, 17)
  assert.equal(opt(q([fresh({ weight_grams:1800 })], '80000', JB),'cold').fee, 15, 'tanpa elaun kekal 15')
  assert.equal(opt(q([fresh({ weight_grams:1800 })], '43650', KV, { coldPackingGrams:300 }),'cold').fee, 15, 'LK kos rata')
  assert.equal(opt(q([item({ weight_grams:1000 })], '80000', JB, { coldPackingGrams:300 }),'poslaju').fee, 10, 'kering guna kotak 200 g sahaja → 1.2 kg')
})

test('segar tiada zon Semenanjung (tiada baris zon) → kos lalai, kekal seperti dulu', () => {
  const r = q([fresh()], '80000', null)
  assert.equal(r.mode, 'cold'); assert.equal(opt(r,'cold').available, true); assert.equal(opt(r,'cold').fee, 15); assert.equal(r.isEastMalaysia, false)
})

test('free_shipping varian → semua pilihan 0; sentinel 99999 tak pernah percuma', () => {
  const r = q([item({ free_shipping:true })], '43650', KV)
  assert.equal(opt(r,'poslaju').fee, 0); assert.equal(opt(r,'sameday').fee, 0); assert.equal(opt(r,'cold').fee, 0)
  const r2 = q([item()], '43650', KV, {}, 1_000_000)
  assert.equal(opt(r2,'sameday').fee, 15, 'freeMin 99999 = dimatikan')
  const r3 = q([item()], '43650', KV, { freeMin:80 }, 100)
  assert.equal(opt(r3,'poslaju').fee, 0, 'freeMin 80 & subtotal 100 → percuma')
})

test('troli kering LK → sameday 15 + poslaju + pickup; lalai termurah', () => {
  const r = q([item({ weight_grams:1000 })], '43650', KV)
  assert.equal(r.mode, 'dry')
  assert.equal(opt(r,'sameday').available, true); assert.equal(opt(r,'sameday').fee, 15)
  assert.equal(opt(r,'poslaju').available, true); assert.equal(opt(r,'poslaju').fee, 10, '1000 g + 200 g = 1.2 kg → tier 1–2')
  assert.equal(opt(r,'poslaju').chargeableKg, 1.2)
  assert.equal(opt(r,'cold').available, false)
  assert.equal(r.default, 'poslaju')
})

test('kering LK courier_override=pos → tiada sameday, poslaju kekal', () => {
  const r = q([item()], '48200', KVPOS)
  assert.equal(opt(r,'sameday').available, false); assert.equal(opt(r,'poslaju').available, true); assert.equal(r.default, 'poslaju')
})

test('kering JB → poslaju sahaja (sameday "Hanya untuk Lembah Klang")', () => {
  const r = q([item()], '80000', JB)
  assert.equal(r.mode, 'dry'); assert.equal(opt(r,'sameday').available, false)
  assert.equal(opt(r,'sameday').reason, 'Hanya untuk Lembah Klang'); assert.equal(r.default, 'poslaju')
})

test('kering Sabah 88000 → tier sabah_sarawak', () => {
  const r = q([item({ weight_grams:500 })], '88000', null)
  assert.equal(r.region, 'sabah_sarawak'); assert.equal(opt(r,'poslaju').fee, 14, '0.5 + 0.2 = 0.7 kg → 0–1 Sabah')
  assert.equal(opt(r,'sameday').available, false)
})

test('berat kotak: karton 5000 g + 200 g → 5.2 kg → tier ≥5 (22); kotak 0 → 5.0 kg masih ≥5', () => {
  const r = q([item({ weight_grams:5000 })], '80000', JB)
  assert.equal(r.poslajuWeightKg, 5.2); assert.equal(opt(r,'poslaju').fee, 22)
  const r0 = q([item({ weight_grams:5000 })], '80000', JB, { poslajuPackingGrams:0 })
  assert.equal(r0.poslajuWeightKg, 5); assert.equal(opt(r0,'poslaju').fee, 22, 'min_kg inklusif')
  const r999 = q([item({ weight_grams:999 })], '80000', JB, { poslajuPackingGrams:0 })
  assert.equal(opt(r999,'poslaju').fee, 8)
  const r2 = q([item({ weight_grams:5000, quantity:2 })], '80000', JB)
  assert.equal(r2.poslajuWeightKg, 10.2, 'kotak ditambah SEKALI per bungkusan')
})

test('kering tanpa tier Sabah (suis hidup) → tiada kurier langsung (kurier sejuk tak ke Sabah); JB tanpa tier → jatuh balik cold lama', () => {
  const r = computeQuote({ items:[item()], subtotal:50, postcode:'88000', zone:null, tiers:[...NINJA, ...POS_SEM], settings:S() })
  assert.equal(r.mode, 'cold'); assert.equal(opt(r,'cold').available, false); assert.equal(r.blockedReason, 'Tidak tersedia untuk kawasan ini')
  const jb = computeQuote({ items:[item()], subtotal:50, postcode:'80000', zone:JB, tiers:[...NINJA, ...POS_SS], settings:S() })
  assert.equal(jb.mode, 'cold'); assert.equal(opt(jb,'cold').available, true); assert.equal(opt(jb,'cold').fee, 15); assert.equal(jb.blockedReason, null)
})

test('suis mati → kelakuan lama walau troli kering', () => {
  const r = q([item()], '43650', KV, { dryEnabled:false })
  assert.equal(r.mode, 'cold'); assert.equal(opt(r,'cold').fee, 15); assert.equal(opt(r,'poslaju').available, false)
})

test('pickupEnabled=false → tiada pickup', () => {
  assert.equal(opt(q([item()], '43650', KV, { pickupEnabled:false }),'pickup').available, false)
})

test('troli campur → needsCold + hasDryItems, kos cold, tiada Pos Laju', () => {
  const r = q([item(), fresh()], '43650', KV)
  assert.equal(r.needsCold, true); assert.equal(r.hasDryItems, true); assert.equal(r.mode, 'cold')
  assert.equal(opt(r,'cold').fee, 15); assert.equal(opt(r,'poslaju').available, false)
  assert.match(opt(r,'poslaju').reason, /buah segar/)
})

test('zon tidak aktif → semua penghantaran tak tersedia, pickup kekal', () => {
  const r = q([item()], '80000', OFF)
  for (const id of ['cold','poslaju','sameday']) assert.equal(opt(r,id).available, false)
  assert.equal(opt(r,'pickup').available, true)
})

test('tiada poskod → hanya pickup', () => {
  const r = q([item()], null, null)
  assert.equal(opt(r,'cold').available, false); assert.equal(opt(r,'cold').reason, 'Masukkan poskod')
  assert.equal(opt(r,'pickup').available, true); assert.equal(r.mode, 'cold')
})

test('had Pos Laju 30 kg sebungkusan: 7 × 5 kg = 35.2 kg → tiada Pos Laju; JB jatuh balik mod cold (Ninja ≥30 = 60), LK masih hari sama', () => {
  const big = [item({ weight_grams:5000, quantity:7 })]
  const jb = q(big, '80000', JB)
  assert.equal(opt(jb,'poslaju').available, false)
  assert.match(opt(jb,'poslaju').reason, /30 kg/)
  assert.equal(jb.mode, 'cold'); assert.equal(opt(jb,'cold').fee, 60)
  const kv = q(big, '43650', KV)
  assert.equal(kv.mode, 'dry'); assert.equal(opt(kv,'sameday').available, true); assert.equal(kv.default, 'sameday')
  assert.equal(opt(kv,'poslaju').available, false)
})

test('had Pos Laju: 29.8 kg + 0.2 kg = 30.0 kg masih lulus; had 0 = tiada had; had 10 dari tetapan', () => {
  const r30 = q([item({ weight_grams:29800 })], '80000', JB)
  assert.equal(opt(r30,'poslaju').available, true); assert.equal(opt(r30,'poslaju').chargeableKg.toFixed(1), '30.0')
  const r0 = q([item({ weight_grams:5000, quantity:7 })], '80000', JB, { poslajuMaxKg:0 })
  assert.equal(opt(r0,'poslaju').available, true); assert.equal(opt(r0,'poslaju').fee, 22)
  const r10 = q([item({ weight_grams:5000, quantity:2 })], '80000', JB, { poslajuMaxKg:10 })
  assert.equal(opt(r10,'poslaju').available, false, '10.2 kg > had 10')
})

test('Sabah/Sarawak/Labuan: buah segar DISEKAT (pemilik 9 Dis); kering hanya Pos Laju; melebihi had → tiada kurier; suis mati → lama', () => {
  const sg = q([fresh()], '88000', null)
  assert.equal(opt(sg,'cold').available, false); assert.match(opt(sg,'cold').reason, /Sabah, Sarawak & Labuan/)
  assert.match(sg.blockedReason, /Buah segar/); assert.equal(sg.mode, 'cold'); assert.equal(opt(sg,'pickup').available, true)
  const campur = q([item(), fresh()], '93000', null)
  assert.match(campur.blockedReason, /Buah segar/)
  const kering = q([item()], '88000', null)
  assert.equal(kering.blockedReason, null); assert.equal(opt(kering,'poslaju').available, true); assert.equal(opt(kering,'cold').available, false)
  const berat = q([item({ weight_grams:5000, quantity:7 })], '88000', null)
  assert.match(berat.blockedReason, /30 kg/); assert.equal(berat.mode, 'cold')
  const lama = q([item()], '88000', null, { dryEnabled:false })
  assert.equal(lama.blockedReason, null); assert.equal(opt(lama,'cold').available, true); assert.equal(opt(lama,'cold').fee, 15)
  const sem = q([fresh()], '80000', JB)
  assert.equal(sem.blockedReason, null); assert.equal(opt(sem,'cold').available, true)
  const noPc = q([fresh()], null, null)
  assert.equal(noPc.blockedReason, 'Masukkan poskod')
})
