import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

// PATCH /api/admin/affiliates/[id] — toggle is_affiliate
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const supabase = createAdminClient()
    const { data: me } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    if (!me?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!(await isSuperAdminUser(supabase, user.id))) return NextResponse.json({ error: 'Akses super admin diperlukan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 })   // pakej stabil 17 Dis 2026

    const { is_affiliate } = await request.json()
    if (typeof is_affiliate !== 'boolean') return NextResponse.json({ error: 'is_affiliate must be boolean' }, { status: 400 })
    // Remove = sekat daftar semula di /affiliate/join (affiliate_blocked_at, migration 190) sehingga diaktifkan
    // semula di sini. Komisen pending DITANGGUH oleh RPC (bukan void). Lajur belum wujud → jatuh balik tanpa sekatan.
    let { error } = await supabase
      .from('profiles')
      .update({ is_affiliate, affiliate_blocked_at: is_affiliate ? null : new Date().toISOString() })
      .eq('id', id)
    if (error) ({ error } = await supabase.from('profiles').update({ is_affiliate }).eq('id', id))

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'Server error' }, { status: 500 })
  }
}
