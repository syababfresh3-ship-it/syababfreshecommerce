'use client'

import { useState } from 'react'
import { AdminSidebar } from '@/components/admin/admin-sidebar'
import { AdminHeader } from '@/components/admin/admin-header'
import { AdminPwa } from '@/components/admin/admin-pwa'

// Bekas admin (client) — sidebar drawer + header. Dipisah dari layout supaya
// layout boleh jadi server component & tetapkan manifest admin (PWA).
export function AdminShell({ children, isSuperAdmin = true }: { children: React.ReactNode; isSuperAdmin?: boolean }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="flex min-h-screen bg-gray-100">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <AdminSidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} isSuperAdmin={isSuperAdmin} />

      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <AdminHeader onMenuToggle={() => setSidebarOpen((p) => !p)} />
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
      <AdminPwa />
    </div>
  )
}
