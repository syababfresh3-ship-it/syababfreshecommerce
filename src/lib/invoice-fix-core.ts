// "Betulkan invois" — teras TULEN untuk sebut harga yang sudah jadi invois Refrens (status `converted`).
// Tiada import '@/…' supaya boleh diuji terus dengan `node --test scripts/test-invoice-fix.mjs` (tiada sandbox Refrens;
// ujian guna mock sahaja). Route /api/admin/quotations/[id]/invoice/fix menyambungkan `deps` kepada Refrens & Supabase.
//
// Urutan yang DIJAMIN oleh runInvoiceFix:
//   1. kunci (atomik — elak invois berganda bila butang ditekan dua kali)
//   2. cipta invois BARU di Refrens            → gagal: tiada apa disimpan, invois lama tidak diusik
//   3. simpan rujukan + kandungan baharu di website (event 'invoice_replaced' DULU — bukti invois wujud walau langkah lain gagal)
//   4. kemas kini deal Pipeline (amaun sahaja; peringkat tidak berundur, tiada deal baharu)
//   5. batalkan invois LAMA (best-effort) → gagal: amaran jelas dengan nombor invois lama; event 'invoice_old_cancel_failed'
import type { QuotationInvoiceRef } from './quotation'

export type EInvoiceState = 'present' | 'none' | 'unknown'

/** Kesan tanda e-Invois LHDN pada JSON invois Refrens. API Refrens tidak mendokumenkan medan ini —
 *  kunci yang sepadan /einvoice|lhdn|irbm|myinvois/ disemak pada aras atas & satu aras bersarang.
 *  'unknown' = tiada medan langsung → UI minta admin sahkan sendiri di Refrens. */
export function detectEInvoice(raw: unknown): EInvoiceState {
  if (!raw || typeof raw !== 'object') return 'unknown'
  const KEY = /e[-_]?invoic|lhdn|irbm|myinvois/i
  const filled = (v: unknown): boolean => {
    if (v === null || v === undefined || v === false || v === '' || v === 0) return false
    if (Array.isArray(v)) return v.length > 0
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>
      // Objek status kosong / belum dihantar dianggap tiada e-Invois
      const st = String(o.status ?? o.state ?? '').toUpperCase()
      if (st && /NOT|NONE|PENDING|DRAFT|FAILED|REJECT|CANCEL/.test(st) && !o.uuid && !o.longId && !o.submissionUid) return false
      return Object.values(o).some(filled)
    }
    return true
  }
  let seen = false
  const scan = (o: Record<string, unknown>, depth: number): boolean => {
    for (const [k, v] of Object.entries(o)) {
      if (KEY.test(k)) { seen = true; if (filled(v)) return true; continue }
      if (depth < 1 && v && typeof v === 'object' && !Array.isArray(v) && scan(v as Record<string, unknown>, depth + 1)) return true
    }
    return false
  }
  if (scan(raw as Record<string, unknown>, 0)) return 'present'
  return seen ? 'none' : 'unknown'
}

export interface FixEligibilityInput {
  quotationStatus: string
  invoiceStatus: string          // status Refrens terkini (UNPAID | PARTIAL | PAID | CANCELED | …)
  paid: number                   // jumlah bayaran direkod di Refrens (tidak termasuk yang isRemoved)
  einvoice: EInvoiceState
  confirmNoEInvoice?: boolean    // admin sahkan sendiri di Refrens bila API tak tunjuk (einvoice 'unknown')
}
export interface FixEligibility { eligible: boolean; reasons: string[]; warnings: string[]; needsEInvoiceConfirm: boolean }

/** Syarat butang "Betulkan invois": converted + invois Refrens UNPAID + tiada bayaran + tiada e-Invois LHDN. */
export function evaluateInvoiceFix(i: FixEligibilityInput): FixEligibility {
  const reasons: string[] = [], warnings: string[] = []
  if (i.quotationStatus !== 'converted') reasons.push('Sebut harga ini belum jadi invois')
  const st = (i.invoiceStatus || '').toUpperCase()
  if (st === 'CANCELED' || st === 'CANCELLED') reasons.push('Invois Refrens sudah dibatalkan — buat sebut harga baharu (Duplicate) dan convert semula')
  else if (st === 'PAID' || st === 'PARTIAL') reasons.push(`Invois Refrens berstatus ${st} — sudah ada bayaran, tidak boleh dibetulkan dari website`)
  else if (st !== 'UNPAID') reasons.push(`Status invois Refrens "${i.invoiceStatus || '—'}" tidak dikenali — semak di Refrens`)
  if (i.paid > 0) { const msg = `Sudah ada bayaran direkod di Refrens (RM ${i.paid.toFixed(2)})`; if (!reasons.includes(msg)) reasons.push(msg) }
  if (i.einvoice === 'present') reasons.push('Invois ini sudah ada e-Invois LHDN — pembetulan mesti melalui nota kredit di Refrens')
  const needsEInvoiceConfirm = i.einvoice === 'unknown'
  if (needsEInvoiceConfirm) {
    warnings.push('API Refrens tidak menunjukkan status e-Invois LHDN. Sahkan di Refrens bahawa invois lama BELUM dihantar ke LHDN sebelum teruskan.')
    if (!i.confirmNoEInvoice) reasons.push('Sahkan dahulu invois lama tiada e-Invois LHDN')
  }
  return { eligible: reasons.length === 0, reasons, warnings, needsEInvoiceConfirm }
}

/** Subtajuk invois ganti di Refrens — jejak audit pada dokumen itu sendiri. */
export const replacementSubtitle = (quoteNumber: string | null, oldInvoiceNumber: string) =>
  `${quoteNumber ? `Ref: Quotation ${quoteNumber} · ` : ''}Replaces invoice ${oldInvoiceNumber} (cancelled)`

// ── Orkestrasi dengan kebergantungan disuntik ───────────────────────────────
export interface InvoiceFixDeps {
  /** Kunci atomik: pulang true jika baris sebut harga berjaya dikunci (tiada permintaan lain mendahului). */
  lock(): Promise<boolean>
  /** Cipta invois baharu di Refrens; lontar jika gagal. */
  createInvoice(): Promise<QuotationInvoiceRef>
  /** Simpan kandungan baharu sebut harga + event 'invoice_replaced'. Lontar jika gagal. */
  saveQuotation(newInvoice: QuotationInvoiceRef): Promise<void>
  /** Deal Pipeline (best-effort, amaun sahaja). */
  updateDeal(newInvoice: QuotationInvoiceRef): Promise<void>
  /** Batalkan invois lama di Refrens; lontar jika gagal. */
  cancelOldInvoice(): Promise<void>
  /** Catat kegagalan/kejayaan batal lama (best-effort). */
  logOldCancel(result: 'cancelled' | 'failed', error?: string): Promise<void>
}
export interface InvoiceFixContext { oldInvoice: QuotationInvoiceRef; oldTotal: number; newTotal: number }
export type InvoiceFixResult =
  | { ok: true; newInvoice: QuotationInvoiceRef; oldInvoice: QuotationInvoiceRef; oldTotal: number; newTotal: number; oldCancel: 'cancelled' | 'failed'; warning: string | null }
  | { ok: false; stage: 'lock' | 'create' | 'save' ; error: string; status: number; newInvoice?: QuotationInvoiceRef }

export async function runInvoiceFix(deps: InvoiceFixDeps, ctx: InvoiceFixContext): Promise<InvoiceFixResult> {
  if (!(await deps.lock())) return { ok: false, stage: 'lock', status: 409, error: 'Sebut harga ini sedang/baru sahaja diproses oleh permintaan lain — muat semula dan semak invois sebelum cuba lagi.' }

  let newInvoice: QuotationInvoiceRef
  try { newInvoice = await deps.createInvoice() }
  catch (e) { return { ok: false, stage: 'create', status: 502, error: `Gagal cipta invois baharu di Refrens — invois lama ${ctx.oldInvoice.number} TIDAK diusik, tiada perubahan disimpan. ${(e as Error).message}` } }

  try { await deps.saveQuotation(newInvoice) }
  catch (e) {
    // Invois baharu SUDAH wujud di Refrens — jangan sentuh invois lama; admin perlu selesaikan manual.
    return { ok: false, stage: 'save', status: 500, newInvoice, error: `Invois baharu ${newInvoice.number} DICIPTA di Refrens tetapi gagal disimpan di website: ${(e as Error).message}. Invois lama ${ctx.oldInvoice.number} tidak dibatalkan. Semak di Refrens — jangan tekan sekali lagi.` }
  }

  try { await deps.updateDeal(newInvoice) } catch { /* best-effort */ }

  let oldCancel: 'cancelled' | 'failed' = 'cancelled', warning: string | null = null
  try { await deps.cancelOldInvoice(); await deps.logOldCancel('cancelled') }
  catch (e) {
    oldCancel = 'failed'
    warning = `Invois baharu ${newInvoice.number} dicipta, tetapi invois LAMA ${ctx.oldInvoice.number} GAGAL dibatalkan di Refrens (${(e as Error).message}). Batalkan ${ctx.oldInvoice.number} secara manual di Refrens supaya tiada invois berganda.`
    await deps.logOldCancel('failed', (e as Error).message).catch(() => {})
  }
  return { ok: true, newInvoice, oldInvoice: ctx.oldInvoice, oldTotal: ctx.oldTotal, newTotal: ctx.newTotal, oldCancel, warning }
}
