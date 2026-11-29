import { NextResponse } from 'next/server'
import { requirePos } from '@/lib/pos/require-pos'

// 175: tetapkan / tukar pemilik pelanggan (customers.owner_id = akaun team) dari POS — manager atau admin sahaja.
export const dynamic = 'force-dynamic'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(request: Request) {
  const auth = await requirePos({ cashier: true })
  if (auth.forbidden) return auth.forbidden
  if (!auth.isAdmin && auth.cashier?.role !== 'manager') return NextResponse.json({ error: 'Manager PIN required to change the customer owner', code: 'MANAGER_REQUIRED' }, { status: 403 })
  const b = await request.json().catch(() => ({})) as { customer_id?: unknown; owner_profile_id?: unknown }
  if (!UUID_RE.test(String(b.customer_id ?? ''))) return NextResponse.json({ error: 'customer_id required' }, { status: 400 })
  const owner = b.owner_profile_id === null ? null : UUID_RE.test(String(b.owner_profile_id ?? '')) ? String(b.owner_profile_id) : undefined
  if (owner === undefined) return NextResponse.json({ error: 'owner_profile_id must be a uuid or null' }, { status: 400 })
  const { error } = await auth.supabase!.from('customers').update({ owner_id: owner, owner_assigned_at: owner ? new Date().toISOString() : null }).eq('id', String(b.customer_id))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
