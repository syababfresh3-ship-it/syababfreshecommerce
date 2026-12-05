'use client'

// Pecahan harga pada skrin "Pesanan Diterima!" — tunjuk penghantaran & diskaun supaya jumlah akhir
// sepadan dengan harga item (5 Dis 2026: pelanggan sangka diskaun flash 5% tak diberi kerana skrin
// hanya papar harga penuh + jumlah). Nilai dari respons /api/lp/[slug]/order; medan tiada → baris tak dipapar.
export interface OrderBreakdown {
  delivery_fee?: number | null
  flash_discount?: number | null
  promo_discount?: number | null
  points_discount?: number | null
}

export function LpOrderBreakdown({ b, style }: { b: OrderBreakdown | null | undefined; style?: React.CSSProperties }) {
  if (!b) return null
  const rows: { label: string; value: string }[] = []
  if (b.flash_discount && b.flash_discount > 0) rows.push({ label: 'Diskaun tawaran masa terhad', value: `−RM${b.flash_discount.toFixed(2)}` })
  if (b.promo_discount && b.promo_discount > 0) rows.push({ label: 'Diskaun kod promo', value: `−RM${b.promo_discount.toFixed(2)}` })
  if (b.points_discount && b.points_discount > 0) rows.push({ label: 'Mata ditebus', value: `−RM${b.points_discount.toFixed(2)}` })
  if (b.delivery_fee != null) rows.push({ label: 'Penghantaran', value: b.delivery_fee > 0 ? `RM${b.delivery_fee.toFixed(2)}` : 'Percuma' })
  if (rows.length === 0) return null
  return (
    <>
      {rows.map(r => (
        <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6, color: '#374151', ...style }}>
          <span>{r.label}</span>
          <span style={{ fontWeight: 700 }}>{r.value}</span>
        </div>
      ))}
    </>
  )
}
