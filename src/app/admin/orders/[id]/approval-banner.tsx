'use client'

// Kelulusan pesanan COD / bank transfer PERTAMA pelanggan kedai (orders.needs_approval) terus dari
// page detail pesanan. Dulu butang Lulus hanya ada di /admin/fulfillment (disorok dari sidebar) dan
// dropdown status memintas kelulusan. PATCH /api/admin/orders/[id] { action } → lib/order-approval.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, ShieldCheck } from 'lucide-react'

export function ApprovalBanner({ orderId, paymentMethod, total }: { orderId: string; paymentMethod: string; total: number }) {
  const router = useRouter()
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)

  async function decide(action: 'approve' | 'reject') {
    if (action === 'reject' && !window.confirm('Reject and cancel this order?')) return
    setBusy(action)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Failed'); return }
      if (action === 'reject') toast.success('Order rejected and cancelled')
      else if (j.stock === 'oversold') toast.error('Approved, but stock is insufficient. Contact the customer.')
      else toast.success('Order approved. Stock deducted, confirmation email sent.')
      router.refresh()
    } finally { setBusy(null) }
  }

  return (
    <div className="mb-4 bg-white rounded-xl border border-gray-300 shadow-sm p-4 flex flex-wrap items-center gap-3">
      <ShieldCheck className="h-5 w-5 text-gray-700 shrink-0" />
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm font-semibold text-gray-900">
          First {paymentMethod === 'bank_transfer' ? 'bank transfer' : 'COD'} order from this customer — approval needed
        </p>
        <p className="text-xs text-gray-500 mt-0.5">
          Stock is deducted and the confirmation email is sent only when you approve. Reject cancels the order.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={!!busy} onClick={() => decide('reject')}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50">
          {busy === 'reject' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Reject
        </button>
        <button type="button" disabled={!!busy} onClick={() => decide('approve')}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-50">
          {busy === 'approve' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Approve RM{total.toFixed(2)}
        </button>
      </div>
    </div>
  )
}
