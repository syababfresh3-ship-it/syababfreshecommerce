import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { blockCod, unblockCod } from '@/lib/cod-block'

// Senarai sekat COD (migration 174): GET senarai (aktif + 30 hari dinyahsekat), POST sekat, DELETE ?id= nyahsekat.
export const dynamic = 'force-dynamic'

export async function GET() {
  const { user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  void user
  const admin = createAdminClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await admin.from('cod_blocklist').select('id, phone_norm, address_text, reason, order_ref, created_at, unblocked_at')
    .or(`unblocked_at.is.null,unblocked_at.gte.${since}`).order('created_at', { ascending: false }).limit(500)
  if (error) return NextResponse.json({ rows: [], error: error.code === '42P01' ? 'Migration 174 (cod_blocklist) has not been run' : error.message }, { status: error.code === '42P01' ? 200 : 500 })
  return NextResponse.json({ rows: data ?? [] })
}

export async function POST(request: Request) {
  const { user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const b = await request.json().catch(() => ({})) as { phone?: unknown; address?: unknown; postcode?: unknown; reason?: unknown; order_ref?: unknown }
  const s = (v: unknown) => (typeof v === 'string' ? v : null)
  const r = await blockCod(createAdminClient(), { phone: s(b.phone), address: s(b.address), postcode: s(b.postcode), reason: s(b.reason), orderRef: s(b.order_ref), by: user?.id ?? null })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: /telefon|alamat/.test(r.error) ? 400 : 500 })
  return NextResponse.json({ ok: true, id: r.id })
}

export async function DELETE(request: Request) {
  const { user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'id tidak sah' }, { status: 400 })
  const err = await unblockCod(createAdminClient(), id, user?.id ?? null)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  return NextResponse.json({ ok: true })
}
