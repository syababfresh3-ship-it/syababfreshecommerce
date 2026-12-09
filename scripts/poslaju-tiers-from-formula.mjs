// Jana tier berat Pos Laju (shipping_weight_tiers, carrier_id='poslaju') dari formula pemilik (9 Dis 2026):
//   Semenanjung    : 3 kg pertama RM5, setiap 1 kg seterusnya RM1, + 6% SST, + RM2 setiap tier (markup kedai)
//   Sabah/Sarawak  : 1 kg pertama RM12, setiap 1 kg seterusnya RM10, + 6% SST, + RM2 setiap tier
// Berat dikira "setiap kg atau sebahagiannya" (Pos Laju bundarkan ke atas) → tier langkah 1 kg sehingga had 30 kg.
// Konvensyen enjin: min_kg inklusif, max_kg eksklusif (sama seperti tier Ninja sedia ada).
//
// Guna:
//   node scripts/poslaju-tiers-from-formula.mjs                       # dry-run kedua-dua zon
//   node scripts/poslaju-tiers-from-formula.mjs --zone semenanjung    # satu zon sahaja
//   node scripts/poslaju-tiers-from-formula.mjs --apply               # GANTI tier poslaju zon berkenaan di DB
//   pilihan: --first-kg --first-fee --per-kg --sst 6 --markup 2 --max-kg 30 (nilai lalai ikut zon)
import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })

const args = process.argv.slice(2)
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const APPLY = args.includes('--apply')
const only = flag('--zone', null)

const DEFAULTS = {
  semenanjung:   { firstKg: 3, firstFee: 5,  perKg: 1,  sst: 6, markup: 2, maxKg: 30 },
  sabah_sarawak: { firstKg: 1, firstFee: 12, perKg: 10, sst: 6, markup: 2, maxKg: 30 },
}

function buildTiers(zone, p) {
  const rows = []
  const push = (min, max, base) => rows.push({ carrier_id: 'poslaju', zone, min_kg: min, max_kg: max, base, fee: Math.round((base * (1 + p.sst / 100) + p.markup) * 100) / 100 })
  push(0, p.firstKg, p.firstFee)
  // Tier terakhir terbuka (max null) supaya tepat 30.0 kg masih dapat kadar 30 kg; lebih daripada had disekat oleh poslaju_max_kg.
  for (let kg = p.firstKg; kg < p.maxKg; kg++) push(kg, kg + 1 === p.maxKg ? null : kg + 1, p.firstFee + (kg + 1 - p.firstKg) * p.perKg)
  return rows
}

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
const zones = only ? [only] : Object.keys(DEFAULTS)
for (const zone of zones) {
  const d = DEFAULTS[zone]
  if (!d) { console.error('zon tidak sah:', zone); process.exit(1) }
  const p = {
    firstKg: Number(flag('--first-kg', d.firstKg)), firstFee: Number(flag('--first-fee', d.firstFee)),
    perKg: Number(flag('--per-kg', d.perKg)), sst: Number(flag('--sst', d.sst)),
    markup: Number(flag('--markup', d.markup)), maxKg: Number(flag('--max-kg', d.maxKg)),
  }
  const tiers = buildTiers(zone, p)
  console.log(`\n== ${zone}: ${p.firstKg} kg pertama RM${p.firstFee}, +RM${p.perKg}/kg, SST ${p.sst}%, +RM${p.markup} setiap tier, had ${p.maxKg} kg → ${tiers.length} tier`)
  for (const t of tiers) console.log(`  ${String(t.min_kg).padStart(2)}–${String(t.max_kg ?? '∞').padStart(2)} kg   asas RM${t.base.toFixed(2).padStart(7)}   caj RM${t.fee.toFixed(2).padStart(7)}`)
  if (!APPLY) continue
  const { data: old, error: e1 } = await sb.from('shipping_weight_tiers').select('id').eq('carrier_id', 'poslaju').eq('zone', zone)
  if (e1) { console.error(e1); process.exit(1) }
  const { error: e2 } = await sb.from('shipping_weight_tiers').delete().eq('carrier_id', 'poslaju').eq('zone', zone)
  if (e2) { console.error(e2); process.exit(1) }
  const { error: e3 } = await sb.from('shipping_weight_tiers').insert(tiers.map(({ base: _b, ...t }) => t))
  if (e3) { console.error(e3); process.exit(1) }
  console.log(`  → dipadam ${old?.length ?? 0} baris lama, dimasukkan ${tiers.length} baris baharu`)
}
if (!APPLY) console.log('\nDry-run sahaja. Tambah --apply untuk ganti tier poslaju di DB.')
