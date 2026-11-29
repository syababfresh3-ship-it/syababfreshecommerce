import { BANKS } from '@/lib/seller'

// Pautan awam + mesej WhatsApp (wa.me pra-isi, dibuka di peranti staf) untuk pesanan penghantaran POS (29 Nov 2026).
// Host production SENTIASA (bukan localhost) — pelanggan buka pautan ini; pesanan wujud di DB yang sama.
// Teks untuk PELANGGAN → Bahasa Melayu, tanpa jargon dalaman.
export const PUBLIC_BASE = 'https://shop.syababfresh.my'
export const QR_URL = `${PUBLIC_BASE}/duitnow-qr-syabab.jpg`
export const invoiceUrl = (orderId: string) => `${PUBLIC_BASE}/invois/${orderId}`
export const payUrl = (orderId: string) => `${PUBLIC_BASE}/api/pay/${orderId}`

export interface WaOrderRef { id: string; orderNo: string; total: number; name?: string | null; phone: string; paid: boolean; cod: boolean }
const hi = (name?: string | null) => `Salam${name?.trim() ? ` ${name.trim().split(' ')[0]}` : ''},`
const wa = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
const b = BANKS.maybank

/** Butiran bayaran penuh: invois + bayar online + pindahan bank + QR (untuk pesanan belum bayar, bukan COD). */
export function paymentDetailsText(o: WaOrderRef): string {
  return [
    `${hi(o.name)} terima kasih atas pesanan #${o.orderNo}.`,
    `Jumlah: RM${o.total.toFixed(2)}`,
    `Invois: ${invoiceUrl(o.id)}`,
    '',
    'Cara bayar:',
    `1) Bayar online (FPX / kad / e-wallet): ${payUrl(o.id)}`,
    `2) Pindahan bank: ${b.name} · ${b.accName} · ${b.accNo} (rujukan: ${o.orderNo})`,
    `3) DuitNow QR: ${QR_URL}`,
    '',
    'Sila hantar slip di sini selepas bayar. Pesanan dihantar selepas bayaran disahkan.',
  ].join('\n')
}
export const paymentDetailsLink = (o: WaOrderRef) => wa(o.phone, paymentDetailsText(o))

/** Invois sahaja (+ pautan bayar online jika belum bayar & bukan COD). */
export function invoiceText(o: WaOrderRef): string {
  const lines = [`${hi(o.name)} ini invois pesanan #${o.orderNo} (RM${o.total.toFixed(2)}):`, invoiceUrl(o.id)]
  if (!o.paid && !o.cod) lines.push('', `Bayar online: ${payUrl(o.id)}`)
  if (o.paid) lines.push('', 'Terima kasih, pembayaran telah diterima.')
  return lines.join('\n')
}
export const invoiceLink = (o: WaOrderRef) => wa(o.phone, invoiceText(o))

/** Pengesahan pesanan (COD / sudah bayar). */
export function confirmText(o: WaOrderRef): string {
  const lines = [`${hi(o.name)} pesanan #${o.orderNo} (RM${o.total.toFixed(2)}) telah direkodkan dan akan dihantar.`, `Invois: ${invoiceUrl(o.id)}`]
  if (o.cod && !o.paid) lines.push('', `Sila sediakan RM${o.total.toFixed(2)} tunai untuk rider semasa penghantaran.`)
  lines.push('', 'Terima kasih!')
  return lines.join('\n')
}
export const orderConfirmLink = (o: WaOrderRef) => wa(o.phone, confirmText(o))
