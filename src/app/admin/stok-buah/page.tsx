import type { Metadata } from 'next'
import { StokBuahClient } from './stok-buah-client'

export const metadata: Metadata = { title: 'Stok Buah' }

// Stok Buah (migration 177, docs/plan-stok-buah.md): jadual baki per jenis buah + pemetaan → lebar penuh (AGENTS.md)
export default function AdminStokBuahPage() {
  return (
    <div className="p-4 md:p-6">
      <StokBuahClient />
    </div>
  )
}
