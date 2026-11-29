import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/pos/shifts'
import { klDayWindow } from '@/lib/daily-summary'
import { round2 } from '@/lib/pos/money'
import { normalizePhone } from '@/lib/phone'

// Laporan komisen team sale (175). Dikira daripada jualan DIBAYAR sahaja, dalam tempoh:
//  • Kaunter (POS): pos_sales status paid, dikreditkan ikut sold_by_cashier_id (sold_at dalam julat).
//  • Pesanan hantar/online (Quick Order & LP: lp_guest_orders; kedai ahli: orders): dibayar (payment_status paid,
//    atau COD/bank yang delivered), dikreditkan kepada PEMILIK pelanggan (customers.owner_id) → PIN kasyer berkaitan (profile_id).
// Kadar komisen bukan dalam sistem — laporan beri asas jualan sahaja. "Unassigned" = jualan tanpa team sale (kaunter runcit).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export interface CommissionRow {
  cashierId: string | null; name: string; profileId: string | null; active: boolean
  posCount: number; posRevenue: number; posWholesaleRevenue: number
  onlineCount: number; onlineRevenue: number; onlineWholesaleRevenue: number
  total: number
}
export interface CommissionReport { from: string; to: string; rows: CommissionRow[]; generatedAt: string }

const paidOnline = (o: { payment_status: string | null; payment_method: string | null; status: string | null }) =>
  o.payment_status === 'paid' || (['cod', 'bank_transfer'].includes(o.payment_method ?? '') && o.status === 'delivered')

export async function buildCommissionReport(sb: SB, from: string, to: string): Promise<CommissionReport> {
  const { start } = klDayWindow(from); const { end } = klDayWindow(to)
  type Cashier = { id: string; name: string; is_active: boolean; is_sales: boolean | null; profile_id: string | null }
  const { data: cRows, error: cErr } = await sb.from('pos_cashiers').select('id, name, is_active, is_sales, profile_id').eq('is_sales', true).order('name')
  if (cErr) throw new Error(cErr.code === '42703' ? 'Migration 175 (sales owner) has not been run' : cErr.message)
  const cashiers = (cRows ?? []) as Cashier[]
  const rows = new Map<string, CommissionRow>()
  const rowFor = (c: Cashier | null): CommissionRow => {
    const key = c?.id ?? '-'
    let r = rows.get(key)
    if (!r) { r = { cashierId: c?.id ?? null, name: c?.name ?? 'Unassigned (counter / no owner)', profileId: c?.profile_id ?? null, active: c?.is_active ?? true, posCount: 0, posRevenue: 0, posWholesaleRevenue: 0, onlineCount: 0, onlineRevenue: 0, onlineWholesaleRevenue: 0, total: 0 }; rows.set(key, r) }
    return r
  }
  for (const c of cashiers) rowFor(c)
  const byProfile = new Map(cashiers.filter(c => c.profile_id).map(c => [c.profile_id as string, c]))
  const byId = new Map(cashiers.map(c => [c.id, c]))

  // POS
  type SaleRow = { sold_by_cashier_id: string | null; total: number | string; channel?: string | null }
  const sales = await fetchAll<SaleRow>((f, t) => sb.from('pos_sales').select('sold_by_cashier_id, total, channel').eq('status', 'paid').gte('sold_at', start).lt('sold_at', end).order('id').range(f, t))
  for (const s of sales) {
    const r = rowFor(s.sold_by_cashier_id ? byId.get(s.sold_by_cashier_id) ?? null : null)
    r.posCount += 1; r.posRevenue = round2(r.posRevenue + Number(s.total))
    if (s.channel === 'wholesale') r.posWholesaleRevenue = round2(r.posWholesaleRevenue + Number(s.total))
  }

  // Online / hantar: lp_guest_orders (Quick Order + LP) & orders (ahli kedai) → pemilik pelanggan ikut telefon
  type Lp = { phone: string | null; total: number | string; payment_status: string | null; payment_method: string | null; status: string | null; source: string | null }
  type Ord = { user_id: string | null; delivery_address: string | null; total: number | string; payment_status: string | null; payment_method: string | null; status: string | null }
  const [lp, ord] = await Promise.all([
    fetchAll<Lp>((f, t) => sb.from('lp_guest_orders').select('phone, total, payment_status, payment_method, status, source').gte('created_at', start).lt('created_at', end).order('id').range(f, t)),
    fetchAll<Ord>((f, t) => sb.from('orders').select('user_id, delivery_address, total, payment_status, payment_method, status').gte('created_at', start).lt('created_at', end).order('id').range(f, t)),
  ])
  const online: { phone: string; total: number; wholesale: boolean }[] = []
  for (const o of lp) if (paidOnline(o)) { const ph = normalizePhone(o.phone); if (ph) online.push({ phone: ph, total: Number(o.total), wholesale: o.source === 'reseller' }) }   // 'reseller' = borong (Quick Order borong / POS Deliver tiket Wholesale)
  for (const o of ord) if (paidOnline(o)) {
    const l0 = String(o.delivery_address ?? '').split('\n')[0]; const si = l0.indexOf(' | ')
    const ph = normalizePhone(si > 0 ? l0.slice(si + 3).trim() : '')
    if (ph) online.push({ phone: ph, total: Number(o.total), wholesale: false })
  }
  const phones = [...new Set(online.map(o => o.phone))]
  const ownerByPhone = new Map<string, string | null>()
  for (let i = 0; i < phones.length; i += 200) {
    const { data } = await sb.from('customers').select('phone_norm, owner_id').in('phone_norm', phones.slice(i, i + 200))
    for (const c of data ?? []) ownerByPhone.set(c.phone_norm as string, (c.owner_id as string | null) ?? null)
  }
  for (const o of online) {
    const owner = ownerByPhone.get(o.phone) ?? null
    const r = rowFor(owner ? byProfile.get(owner) ?? null : null)
    r.onlineCount += 1; r.onlineRevenue = round2(r.onlineRevenue + o.total)
    if (o.wholesale) r.onlineWholesaleRevenue = round2(r.onlineWholesaleRevenue + o.total)
  }
  for (const r of rows.values()) r.total = round2(r.posRevenue + r.onlineRevenue)
  const list = [...rows.values()].sort((a, b) => (a.cashierId === null ? 1 : b.cashierId === null ? -1 : b.total - a.total))
  return { from, to, rows: list, generatedAt: new Date().toISOString() }
}
