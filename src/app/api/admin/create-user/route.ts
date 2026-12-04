import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'

export async function POST(request: Request) {
  // Verify caller is admin
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles')
    .select('is_admin')
    .eq('id', user.id)
    .single()

  if (!profile?.is_admin || !(await isSuperAdminUser(createAdminClient(), user.id))) {   // 179: hanya super admin boleh cipta akaun
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { full_name, email, phone, password, is_admin = false } = await request.json()

  if (!email || !full_name) {
    return NextResponse.json({ error: 'Nama dan email wajib' }, { status: 400 })
  }

  const adminClient = createAdminClient()

  // Create auth user
  const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password: password || undefined,
    email_confirm: true,
    user_metadata: { full_name },
  })

  if (createError) {
    const msg = createError.message.includes('already registered')
      ? 'Email sudah didaftarkan'
      : createError.message
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  if (newUser.user) {
    await adminClient
      .from('profiles')
      .update({ phone: phone || null, full_name, is_admin: !!is_admin })
      .eq('id', newUser.user.id)
  }

  return NextResponse.json({ success: true, userId: newUser.user?.id })
}
