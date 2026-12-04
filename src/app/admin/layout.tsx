// Layout admin (SERVER) — tetapkan manifest PWA admin di peringkat server
// supaya "Add to Home Screen" guna start_url /admin (bukan storefront).
// Override manifest root ("/manifest.json") untuk semua laluan /admin/*.
import type { Metadata } from 'next'
import { AdminShell } from '@/components/admin/admin-shell'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'

export const metadata: Metadata = {
  manifest: '/admin-manifest.json',
  appleWebApp: { capable: true, title: 'SF Admin', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // 179: sidebar menyorok page terhad untuk admin biasa. Gagal baca → anggap TIDAK super (paling selamat untuk menu; proxy tetap penjaga sebenar).
  let isSuperAdmin = false
  try {
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (user) isSuperAdmin = await isSuperAdminUser(createAdminClient(), user.id)
  } catch { /* abaikan */ }
  return <AdminShell isSuperAdmin={isSuperAdmin}>{children}</AdminShell>
}
