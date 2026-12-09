'use client'

// Hook klien: sebut harga penghantaran dari /api/delivery/quote (migration 185).
// Debounce 300 ms + AbortController; hasil disimpan bersama kuncinya supaya sebut harga lama
// (item/poskod berbeza) tak pernah dipapar. Ralat → quote null supaya pemanggil jatuh balik ke
// calcDeliveryFee (kelakuan lama). Dikongsi troli, checkout & anggaran halaman produk.
import { useEffect, useRef, useState } from 'react'
import type { Quote, ShippingOptionId } from '@/lib/delivery-quote-core'

export type { Quote, ShippingOptionId }
export type QuoteLine = { product_id: string; variant_id: string | null; quantity: number }

export function useDeliveryQuote(lines: QuoteLine[], postcode: string | null, enabled = true) {
  const [result, setResult] = useState<{ key: string; quote: Quote | null } | null>(null)
  const [loading, setLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  // Kunci stabil: senarai item + poskod — elak panggilan berulang bila objek troli dicipta semula.
  const key = JSON.stringify([lines.map(l => [l.product_id, l.variant_id ?? null, l.quantity]), postcode])
  const active = enabled && lines.length > 0

  useEffect(() => {
    if (!active) return
    const t = setTimeout(async () => {
      abortRef.current?.abort()
      const ctrl = new AbortController()
      abortRef.current = ctrl
      setLoading(true)
      try {
        const res = await fetch('/api/delivery/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: lines, postcode }),
          signal: ctrl.signal,
        })
        if (!res.ok) throw new Error(String(res.status))
        const data = (await res.json()) as Quote
        if (!ctrl.signal.aborted) setResult({ key, quote: data })
      } catch {
        if (!ctrl.signal.aborted) setResult({ key, quote: null })
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 300)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active])

  const quote = active && result?.key === key ? result.quote : null
  return { quote, loading: active && loading }
}
