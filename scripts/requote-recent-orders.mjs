// Regresi BACA SAHAJA: kira semula kos 'cold' (formula lama) untuk order terkini dengan helper baharu
// (lib/delivery-quote-core) dan banding dengan delivery_fee tersimpan. Jangkaan: 0 beza untuk order sejuk.
// Beza yang munasabah: promo free_shipping (kos jadi diskaun), tetapan/zon/tier berubah sejak order,
// order ahli dengan varian tanpa berat tetapi produk ada berat (helper kini varian ?? produk ?? 500).
// Guna: node scripts/requote-recent-orders.mjs [--limit 50]
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { computeQuote } from '../src/lib/delivery-quote-core.ts'

const li = process.argv.indexOf('--limit'); const LIMIT = li >= 0 ? Number(process.argv[li + 1]) || 50 : 50
const env = {}
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

const { data: settingsRows } = await sb.from('app_settings').select('key, value').in('key', ['free_delivery_min', 'default_delivery_fee', 'pickup_enabled', 'dry_delivery_enabled', 'poslaju_packing_grams'])
const S = Object.fromEntries((settingsRows ?? []).map(r => [r.key, r.value]))
const settings = {
  freeMin: Number(S.free_delivery_min ?? 80), defaultFee: Number(S.default_delivery_fee ?? 15),
  pickupEnabled: S.pickup_enabled !== 'false', dryEnabled: false /* kos cold sahaja */, poslajuPackingGrams: Number(S.poslaju_packing_grams ?? 200),
  coldPackingGrams: 0 /* banding formula LAMA tanpa elaun foam box; elaun sebenar = app_settings.cold_packing_grams */,
}
const { data: tiersRaw } = await sb.from('shipping_weight_tiers').select('*')
const tiers = (tiersRaw ?? []).map(t => ({ carrier_id: t.carrier_id, zone: t.zone ?? null, min_kg: Number(t.min_kg), max_kg: t.max_kg == null ? null : Number(t.max_kg), fee: Number(t.fee) }))

async function quoteFor(lines, postcode, subtotal) {
  const pids = [...new Set(lines.map(l => l.product_id).filter(Boolean))]
  const vids = [...new Set(lines.map(l => l.variant_id).filter(Boolean))]
  const [{ data: prods }, { data: vars }, { data: zone }] = await Promise.all([
    pids.length ? sb.from('products').select('id, is_cold, weight_grams').in('id', pids) : { data: [] },
    vids.length ? sb.from('product_variants').select('id, weight_grams, free_shipping').in('id', vids) : { data: [] },
    postcode ? sb.from('delivery_zones').select('state, delivery_fee, is_active, courier_override').eq('postcode', postcode).maybeSingle() : { data: null },
  ])
  const P = new Map((prods ?? []).map(p => [p.id, p])), V = new Map((vars ?? []).map(v => [v.id, v]))
  const items = lines.map(l => { const p = P.get(l.product_id), v = l.variant_id ? V.get(l.variant_id) : null
    return { product_id: l.product_id, variant_id: l.variant_id ?? null, quantity: Number(l.quantity) || 1, is_cold: true, weight_grams: v?.weight_grams ?? p?.weight_grams ?? null, free_shipping: !!v?.free_shipping } })
  return computeQuote({ items, subtotal, postcode, zone: zone ? { state: zone.state, delivery_fee: zone.delivery_fee == null ? null : Number(zone.delivery_fee), is_active: zone.is_active ?? true, courier_override: zone.courier_override ?? null } : null, tiers, settings })
}

let checked = 0, diffs = []
const { data: orders } = await sb.from('orders').select('id, order_number, postcode, subtotal, delivery_fee, delivery_method, promo_code_id, created_at').neq('delivery_method', 'pickup').not('postcode', 'is', null).order('created_at', { ascending: false }).limit(LIMIT)
for (const o of orders ?? []) {
  const { data: its } = await sb.from('order_items').select('product_id, variant_id, quantity').eq('order_id', o.id)
  if (!its?.length) continue
  const q = await quoteFor(its, o.postcode, Number(o.subtotal))
  const fee = q.options.find(x => x.id === 'cold').fee; checked++
  if (Math.abs(fee - Number(o.delivery_fee)) > 0.005) diffs.push({ src: 'orders', no: o.order_number, at: o.created_at.slice(0, 10), stored: Number(o.delivery_fee), calc: fee, promo: !!o.promo_code_id })
}
const { data: lps } = await sb.from('lp_guest_orders').select('id, order_number, postcode, items, total, delivery_fee, delivery_method, source, promo_code_id, created_at').eq('source', 'store-guest').neq('delivery_method', 'pickup').not('postcode', 'is', null).order('created_at', { ascending: false }).limit(LIMIT)
for (const o of lps ?? []) {
  const its = Array.isArray(o.items) ? o.items.filter(i => i?.product_id) : []
  if (!its.length) continue
  const subtotal = its.reduce((s, i) => s + Number(i.unit_price ?? 0) * Number(i.quantity ?? 1), 0)
  const q = await quoteFor(its, o.postcode, subtotal)
  const fee = q.options.find(x => x.id === 'cold').fee; checked++
  if (Math.abs(fee - Number(o.delivery_fee)) > 0.005) diffs.push({ src: 'store-guest', no: o.order_number, at: o.created_at.slice(0, 10), stored: Number(o.delivery_fee), calc: fee, promo: !!o.promo_code_id })
}
console.log(`Disemak ${checked} order · beza ${diffs.length}`)
for (const d of diffs) console.log(` ${d.src.padEnd(11)} ${d.no} ${d.at} tersimpan RM${d.stored.toFixed(2)} → helper RM${d.calc.toFixed(2)}${d.promo ? ' (ada promo)' : ''}`)
