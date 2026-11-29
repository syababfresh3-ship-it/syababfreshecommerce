import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'
import { normalizePhone } from '@/lib/phone'
import { lookupMember } from '@/lib/pos/loyalty'
import type { SupabaseClient } from '@supabase/supabase-js'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

// Cari pelanggan (customers master) ikut nama/telefon untuk tiket POS — corak sama dengan
// /api/admin/customers/search tetapi gate requirePos (akaun peranti bukan admin).
// Mata loyalty (migration 169): setiap hit disertakan member/points/pending_points ikut telefon; nombor penuh
// yang ahli tetapi belum ada dalam CRM (daftar online, belum beli) dipulangkan juga supaya kasyer nampak mata.
export const dynamic = 'force-dynamic'

interface OpenOrder { kind: 'pickup' | 'order'; ref: string; total: number; at: string; by: string | null }
interface Hit { id: string; name: string | null; phone_norm: string; order_count: number | null; total_spend: number | null; is_reseller?: boolean | null; member: boolean; member_user_id: string | null; points: number; pending_points: number; multiplier: number; owner_profile_id?: string | null; owner_name?: string | null; open_orders?: OpenOrder[] }
const phoneVariants = (n: string) => [n, `0${n.slice(2)}`, `+${n}`, `+6 ${n.slice(1)}`]
// 175: pesanan terbuka untuk amaran duplikasi — order pickup POS pending + pesanan Quick Order/LP belum dihantar (14 hari)
async function openOrdersFor(sb: SB, phoneNorm: string): Promise<OpenOrder[]> {
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString()
  const [pos, lp] = await Promise.all([
    sb.from('pos_sales').select('receipt_no, total, sold_at, pos_cashiers!cashier_id(name)').eq('customer_phone', phoneNorm).eq('status', 'pending').gte('sold_at', since).limit(5),
    sb.from('lp_guest_orders').select('order_number, total, created_at, source, status').in('phone', phoneVariants(phoneNorm)).in('status', ['pending', 'confirmed']).gte('created_at', since).limit(5),
  ])
  const out: OpenOrder[] = []
  for (const r of (pos.data ?? []) as { receipt_no: string | null; total: number | string; sold_at: string; pos_cashiers: { name: string } | { name: string }[] | null }[]) {
    const c = Array.isArray(r.pos_cashiers) ? r.pos_cashiers[0] : r.pos_cashiers
    out.push({ kind: 'pickup', ref: r.receipt_no ?? '—', total: Number(r.total), at: r.sold_at, by: c?.name ?? null })
  }
  for (const r of (lp.data ?? []) as { order_number: string; total: number | string; created_at: string; source: string | null }[]) {
    out.push({ kind: 'order', ref: r.order_number, total: Number(r.total), at: r.created_at, by: r.source?.startsWith('whatsapp-') ? r.source.slice(9) : (r.source ?? null) })
  }
  return out
}

export async function GET(request: Request) {
  const auth = await requirePos()
  if (auth.forbidden) return auth.forbidden

  const q = new URL(request.url).searchParams.get('q')?.trim() ?? ''
  if (q.length < 3) return NextResponse.json([])
  const safe = q.replace(/[,()*\\]/g, ' ').trim()
  if (!safe) return NextResponse.json([])

  const phone = normalizePhone(q)
  const orParts = [`name.ilike.%${safe}%`]
  if (phone) orParts.push(`phone_norm.ilike.%${phone}%`)

  const { data, error } = await auth.supabase!
    .from('customers')
    .select('id, name, phone_norm, order_count, total_spend, is_reseller, owner_id')
    .or(orParts.join(','))
    .order('last_order_at', { ascending: false, nullsFirst: false })
    .limit(10)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const sb = auth.supabase!
  // 175: nama pemilik (akaun team) — satu query untuk semua hit
  const ownerIds = [...new Set((data ?? []).map(c => (c as { owner_id?: string | null }).owner_id).filter((v): v is string => !!v))]
  const ownerNames = new Map<string, string>()
  if (ownerIds.length) { const { data: profs } = await sb.from('profiles').select('id, full_name').in('id', ownerIds); for (const p of profs ?? []) ownerNames.set(p.id as string, (p.full_name as string | null) ?? '') }
  const hits: Hit[] = await Promise.all((data ?? []).map(async c => {
    const [l, open] = await Promise.all([lookupMember(sb, c.phone_norm), openOrdersFor(sb, c.phone_norm)])
    const ownerId = (c as { owner_id?: string | null }).owner_id ?? null
    const { owner_id: _o, ...rest } = c as typeof c & { owner_id?: string | null }; void _o
    return { ...rest, member: !!l.member, member_user_id: l.member?.userId ?? null, points: l.member?.points ?? 0, pending_points: l.pending, multiplier: l.member?.multiplier ?? 1, owner_profile_id: ownerId, owner_name: ownerId ? (ownerNames.get(ownerId) || null) : null, open_orders: open }
  }))
  if (phone && phone.length >= 10 && !hits.some(h => h.phone_norm === phone)) {
    const l = await lookupMember(sb, phone)
    if (l.member) hits.unshift({ id: `member:${l.member.userId}`, name: l.member.name, phone_norm: phone, order_count: null, total_spend: null, member: true, member_user_id: l.member.userId, points: l.member.points, pending_points: l.pending, multiplier: l.member.multiplier })
  }
  return NextResponse.json(hits)
}
