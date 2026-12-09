// Cadangan tanda produk KERING (products.is_cold = false) untuk pilihan Pos Laju (migration 185).
// Semua produk kini is_cold=true kerana kotak "Item sejuk" admin tak pernah disimpan (dibetulkan 9 Dis 2026).
//
// Guna: node scripts/is-cold-proposal.mjs                 (dry-run: cetak jadual cadangan)
//       node scripts/is-cold-proposal.mjs --ids           (+ id produk/varian untuk ujian curl)
//       node scripts/is-cold-proposal.mjs --apply         (tulis SEMUA cadangan yang berbeza)
//       node scripts/is-cold-proposal.mjs --apply --only slug1,slug2
//
// Peraturan KERING: kategori kurma (induk + anak) / buah-kering-kacang (induk + anak) / serunding,
// KECUALI slug dalam EXCLUDE atau nama/slug padan corak sejuk. Selainnya SEJUK (tak diubah).
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const IDS = args.includes('--ids')
const onlyIdx = args.indexOf('--only')
const ONLY = onlyIdx >= 0 ? new Set(String(args[onlyIdx + 1] ?? '').split(',').map(s => s.trim()).filter(Boolean)) : null

const env = {}
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

const DRY_PARENTS = ['kurma', 'buah-kering-kacang']
const DRY_SLUGS = new Set(['kurma', 'kurma-ajwa', 'kurma-safawi', 'kurma-medjoul', 'kurma-mariami', 'kurma-sukkari',
  'kurma-lain-lain', 'kurma-set-bundle', 'serunding', 'buah-kering', 'kismis', 'kacang', 'buah-kering-kacang'])
const EXCLUDE = new Set(['kurma-sejuk-beku', 'rotab', 'rotab-sukkari', 'kurma-muda-kuning'])
const COLD_RE = /rotab|sejuk|beku|segar|fresh|muda|jus|potong|cubit|frozen/i

const { data: cats, error: ce } = await sb.from('categories').select('id, slug, parent_id')
if (ce) throw ce
const catById = new Map(cats.map(c => [c.id, c]))
const dryCatIds = new Set(cats.filter(c => {
  if (DRY_SLUGS.has(c.slug)) return true
  const parent = c.parent_id ? catById.get(c.parent_id) : null
  return !!parent && DRY_PARENTS.includes(parent.slug)
}).map(c => c.id))

const { data: prods, error: pe } = await sb.from('products').select('id, slug, name, category_id, is_cold, is_active, weight_grams').order('slug')
if (pe) throw pe
const { data: vars } = await sb.from('product_variants').select('id, product_id, name, weight_grams, is_active').in('product_id', prods.map(p => p.id))
const varsBy = new Map()
for (const v of vars ?? []) { if (v.is_active === false) continue; const a = varsBy.get(v.product_id) ?? []; a.push(v); varsBy.set(v.product_id, a) }

const rows = prods.map(p => {
  const cat = catById.get(p.category_id)
  const inDry = !!cat && dryCatIds.has(cat.id)
  let proposed = true, reason = 'bukan kategori kering'
  if (inDry) {
    if (EXCLUDE.has(p.slug)) { proposed = true; reason = 'senarai kecuali (sejuk)' }
    else if (COLD_RE.test(`${p.slug} ${p.name}`)) { proposed = true; reason = 'nama padan corak sejuk' }
    else { proposed = false; reason = `kategori ${cat.slug}` }
  }
  const vs = varsBy.get(p.id) ?? []
  const nullW = vs.filter(v => v.weight_grams == null).length
  return { ...p, cat: cat?.slug ?? '(tiada)', proposed, reason, variants: vs, nullW }
})

const changes = rows.filter(r => r.proposed !== r.is_cold && (!ONLY || ONLY.has(r.slug)))
const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n)
console.log(pad('slug', 34), pad('kategori', 18), pad('semasa', 7), pad('cadang', 7), pad('sebab', 28), 'berat produk / varian NULL')
for (const r of rows.filter(r => dryCatIds.has(r.category_id) || r.proposed !== r.is_cold)) {
  const mark = r.proposed !== r.is_cold ? '*' : ' '
  console.log(mark, pad(r.slug, 32), pad(r.cat, 18), pad(r.is_cold ? 'sejuk' : 'kering', 7), pad(r.proposed ? 'sejuk' : 'kering', 7), pad(r.reason, 28), `${r.weight_grams ?? '-'} g / ${r.nullW} NULL${!r.is_active ? ' (tidak aktif)' : ''}`)
  if (IDS) console.log('     id', r.id, r.variants.map(v => `${v.name}=${v.id}`).join(' | '))
}
console.log(`\n${changes.length} produk akan ditukar${ONLY ? ' (ditapis --only)' : ''}: ${changes.filter(c => !c.proposed).length} → kering, ${changes.filter(c => c.proposed).length} → sejuk`)
const nullDry = rows.filter(r => !r.proposed && r.nullW > 0)
if (nullDry.length) console.log(`Amaran: ${nullDry.length} produk kering ada varian tanpa berat (fallback 500 g): ${nullDry.map(r => r.slug).join(', ')}`)

if (!APPLY) { console.log('\nDry-run sahaja. Tambah --apply untuk tulis.'); process.exit(0) }
for (const target of [false, true]) {
  const ids = changes.filter(c => c.proposed === target).map(c => c.id)
  if (!ids.length) continue
  const { error } = await sb.from('products').update({ is_cold: target }).in('id', ids)
  if (error) throw error
  console.log(`Dikemas kini is_cold=${target}: ${ids.length}`)
}
