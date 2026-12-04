import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'

async function assertAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  return (await isSuperAdminUser(createAdminClient(), user.id)) ? user : null   // 179: super admin sahaja
}

export async function GET() {
  const caller = await assertAdmin()
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  let res = await admin.from('profiles').select('id, full_name, phone, email, is_admin, is_super_admin, created_at').eq('is_admin', true).order('created_at')
  let superReady = true
  if (res.error?.code === '42703') {   // 179 belum jalan → semua dianggap super
    superReady = false
    res = await admin.from('profiles').select('id, full_name, phone, email, is_admin, created_at').eq('is_admin', true).order('created_at') as typeof res
  }
  if (res.error) return NextResponse.json({ error: res.error.message }, { status: 500 })
  return NextResponse.json({ staff: (res.data ?? []).map(r => ({ ...r, is_super_admin: superReady ? !!(r as { is_super_admin?: boolean }).is_super_admin : true })), superReady, me: caller.id })
}
