// Pampasan terlebih caj CHIP (audit keselamatan 20 Dis 2026).
// Bug: /api/checkout/chip & /api/pay/[id] caj CHIP ikut harga item + penghantaran, abaikan diskaun promo & mata.
// Keputusan pemilik 20 Dis 2026: beza terlebih bayar dimasukkan sebagai MATA (100 mata = RM1).
// Sumber kebenaran amaun dicaj: webhook_logs (CHIP purchase.total, status paid) dipadankan dengan orders.id.
// Idempotent: setiap pesanan dikreditkan sekali sahaja (loyalty_transactions.order_id + type 'adjustment' + penanda).
//
// Guna:  node scripts/compensate-chip-overcharge.cjs            → cubaan kering (tiada tulisan), cetak ringkasan + CSV
//        node scripts/compensate-chip-overcharge.cjs --apply    → masukkan mata
const { createClient } = require('@supabase/supabase-js'); const fs = require('node:fs'); const path = require('node:path')
const env = Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] }))
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const APPLY = process.argv.includes('--apply')
const MARK = 'Pampasan terlebih caj'
const POINTS_PER_RM = 100

;(async () => {
  const { data: orders, error } = await db.from('orders')
    .select('id, order_number, user_id, total, discount, points_discount, created_at')
    .not('payment_method', 'in', '(cod,bank_transfer)').eq('payment_status', 'paid')
    .or('discount.gt.0,points_discount.gt.0').order('created_at', { ascending: true })
  if (error) throw error
  const ids = orders.map(o => o.id)
  const charged = new Map()
  for (let i = 0; i < ids.length; i += 50) {
    const { data } = await db.from('webhook_logs').select('reference, status, raw').in('reference', ids.slice(i, i + 50)).eq('status', 'paid')
    for (const l of data || []) { const t = l.raw?.purchase?.total ?? l.raw?.payment?.amount; if (t != null && !charged.has(l.reference)) charged.set(l.reference, Number(t) / 100) }
  }
  const { data: done } = await db.from('loyalty_transactions').select('order_id').eq('type', 'adjustment').like('description', `${MARK}%`).in('order_id', ids)
  const already = new Set((done || []).map(d => d.order_id))
  const plan = [], skipped = []
  for (const o of orders) {
    const c = charged.get(o.id)
    if (c == null) { skipped.push({ order: o.order_number, reason: 'tiada rekod amaun CHIP' }); continue }
    const diff = Math.round((c - Number(o.total)) * 100) / 100
    if (diff <= 0.009) continue
    if (already.has(o.id)) { skipped.push({ order: o.order_number, reason: 'sudah dikreditkan' }); continue }
    plan.push({ order_id: o.id, order: o.order_number, user_id: o.user_id, date: o.created_at.slice(0, 10), total: Number(o.total), charged: c, diff, points: Math.round(diff * POINTS_PER_RM) })
  }
  const userIds = [...new Set(plan.map(p => p.user_id))]
  const { data: profs } = await db.from('profiles').select('id, full_name, email, total_points').in('id', userIds)
  const pById = new Map((profs || []).map(p => [p.id, p]))
  const missing = plan.filter(p => !pById.has(p.user_id))
  const csv = ['order,date,customer,email,total,charged,overcharge_rm,points'].concat(plan.map(p => {
    const pr = pById.get(p.user_id) || {}
    return [p.order, p.date, JSON.stringify(pr.full_name || ''), pr.email || '', p.total.toFixed(2), p.charged.toFixed(2), p.diff.toFixed(2), p.points].join(',')
  })).join('\n')
  const out = path.join(require('node:os').homedir(), 'Desktop', 'pampasan-terlebih-caj-chip.csv')   // data peribadi — JANGAN simpan dalam repo
  fs.writeFileSync(out, csv)
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY-RUN', orders_to_credit: plan.length, customers: userIds.length, overcharge_RM: plan.reduce((s, p) => s + p.diff, 0).toFixed(2), points_total: plan.reduce((s, p) => s + p.points, 0), profiles_missing: missing.length, skipped: skipped.length, csv: out }, null, 1))
  if (skipped.length) console.log('skipped:', JSON.stringify(skipped.slice(0, 5)))
  if (!APPLY) return

  let ok = 0
  for (const p of plan) {
    if (!pById.has(p.user_id)) continue
    const { error: e1 } = await db.from('loyalty_transactions').insert({ user_id: p.user_id, order_id: p.order_id, points: p.points, type: 'adjustment', description: `${MARK} ${p.order} (RM${p.diff.toFixed(2)})` })
    if (e1) { console.error('tx gagal', p.order, e1.message); continue }
    const { error: e2 } = await db.rpc('increment_points', { uid: p.user_id, pts: p.points })
    if (e2) { console.error('increment gagal', p.order, e2.message); continue }
    ok++
  }
  console.log('credited orders:', ok, '/', plan.length)
})().catch(e => { console.error('ERR', e.message); process.exit(1) })
