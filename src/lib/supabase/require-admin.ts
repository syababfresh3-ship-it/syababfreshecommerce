import { createAdminClient } from './admin'
import { createClient } from './server'
import { NextResponse } from 'next/server'

export async function requireAdmin() {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return { supabase: null, user: null, forbidden: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }

  const supabase = createAdminClient()
  const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
  if (!profile?.is_admin) return { supabase: null, user: null, forbidden: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }

  // `user` ditambah supaya route boleh rekod SIAPA yang buat tindakan (cth
  // approved_by pada kelulusan COD LP). Medan tambahan — pemanggil sedia ada
  // yang hanya ambil { supabase, forbidden } tidak terjejas.
  return { supabase, user, forbidden: null }
}

/** Lajur is_super_admin (179) belum wujud → semua admin dianggap super (tiada sekatan) sehingga migration dijalankan. */
export async function isSuperAdminUser(supabase: ReturnType<typeof createAdminClient>, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('profiles').select('is_admin, is_super_admin').eq('id', userId).single()
  if (error) {
    const { data: legacy } = await supabase.from('profiles').select('is_admin').eq('id', userId).single()
    return !!legacy?.is_admin
  }
  return !!data?.is_admin && !!data?.is_super_admin
}

/** requireAdmin + mesti super admin (179). Pulangan sama seperti requireAdmin. */
export async function requireSuperAdmin() {
  const r = await requireAdmin()
  if (r.forbidden) return r
  if (!(await isSuperAdminUser(r.supabase!, r.user!.id))) {
    return { supabase: null, user: null, forbidden: NextResponse.json({ error: 'Akses super admin diperlukan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 }) }
  }
  return r
}
