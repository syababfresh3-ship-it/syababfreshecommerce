'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Ban, Loader2 } from 'lucide-react'

// Butang "COD ditolak semasa hantar" pada page pesanan admin — sekat nombor + alamat pesanan ini (migration 174).
export function CodBlockButton({ phone, address, postcode, orderRef }: { phone: string | null; address: string | null; postcode: string | null; orderRef: string | null }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const block = async () => {
    if (!window.confirm(`Sekat COD untuk ${phone ?? 'alamat ini'}? Pelanggan ini tidak boleh pilih COD lagi sehingga dinyahsekat di Admin › Sekat COD.`)) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/cod-block', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, address, postcode, order_ref: orderRef, reason: `Ditolak semasa penghantaran COD${orderRef ? ` (#${orderRef})` : ''}` }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Gagal sekat'); return }
      setDone(true); toast.success('Disekat — COD tidak lagi ditawarkan untuk nombor/alamat ini')
    } finally { setBusy(false) }
  }
  if (done) return <p className="text-xs font-semibold text-gray-600 inline-flex items-center gap-1"><Ban className="h-3.5 w-3.5" /> COD disekat untuk pelanggan ini</p>
  return (
    <button type="button" onClick={block} disabled={busy} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50">
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />} COD ditolak semasa hantar — sekat
    </button>
  )
}
