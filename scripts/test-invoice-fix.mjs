// Ujian unit "Betulkan invois" (lib/invoice-fix-core) — MOCK sahaja, tiada panggilan Refrens (tiada sandbox; cipta/batal tulis ke akaun sebenar).
// Guna: node --test scripts/test-invoice-fix.mjs   (Node ≥ 22.18 — import .ts tulen tanpa alat tambahan)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectEInvoice, evaluateInvoiceFix, replacementSubtitle, runInvoiceFix } from '../src/lib/invoice-fix-core.ts'

const OLD = { id: '6900aaaaaaaaaaaaaaaaaaaa', number: '2600032289', status: 'UNPAID', total: 12500, pdf: 'https://r/old.pdf', link: 'https://r/old', created_at: '2026-12-20T03:00:00Z', synced_at: '2026-12-28T05:00:00Z' }
const NEW = { ...OLD, id: '6900bbbbbbbbbbbbbbbbbbbb', number: '2600032301', total: 11800, pdf: 'https://r/new.pdf', link: 'https://r/new' }
const CTX = { oldInvoice: OLD, oldTotal: 12500, newTotal: 11800 }

/** Mock deps: rekod urutan panggilan; `fail` = nama langkah yang dilontar. */
function mockDeps(opts = {}) {
  const calls = [], log = []
  const step = (name, impl) => async (...a) => { calls.push(name); if (opts.fail === name) throw new Error(`${name} gagal (mock)`); return impl ? impl(...a) : undefined }
  return {
    calls, log,
    lock: step('lock', () => opts.locked !== false),
    createInvoice: step('createInvoice', () => NEW),
    saveQuotation: step('saveQuotation'),
    updateDeal: step('updateDeal'),
    cancelOldInvoice: step('cancelOldInvoice'),
    logOldCancel: async (r, e) => { calls.push('logOldCancel'); log.push([r, e ?? null]) },
  }
}

// ── Kelayakan ──
test('1. layak: converted + UNPAID + tiada bayaran + API kata tiada e-Invois', () => {
  const r = evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'UNPAID', paid: 0, einvoice: 'none' })
  assert.equal(r.eligible, true); assert.deepEqual(r.reasons, []); assert.equal(r.needsEInvoiceConfirm, false)
})
test('2. tak layak: sudah ada bayaran (PARTIAL / paid > 0)', () => {
  assert.equal(evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'PARTIAL', paid: 5000, einvoice: 'none' }).eligible, false)
  // status masih UNPAID tetapi senarai bayaran ada rekod → tetap kunci
  const r = evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'UNPAID', paid: 100, einvoice: 'none' })
  assert.equal(r.eligible, false); assert.match(r.reasons[0], /bayaran/i)
})
test('3. tak layak: PAID / CANCELED / status tidak dikenali / bukan converted', () => {
  assert.equal(evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'PAID', paid: 0, einvoice: 'none' }).eligible, false)
  assert.match(evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'CANCELED', paid: 0, einvoice: 'none' }).reasons[0], /dibatalkan/)
  assert.equal(evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'DRAFT', paid: 0, einvoice: 'none' }).eligible, false)
  assert.equal(evaluateInvoiceFix({ quotationStatus: 'accepted', invoiceStatus: 'UNPAID', paid: 0, einvoice: 'none' }).eligible, false)
})
test('4. e-Invois: present → kunci; unknown → amaran + perlu pengesahan admin', () => {
  const p = evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'UNPAID', paid: 0, einvoice: 'present' })
  assert.equal(p.eligible, false); assert.match(p.reasons[0], /e-Invois LHDN/)
  const u = evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'UNPAID', paid: 0, einvoice: 'unknown' })
  assert.equal(u.eligible, false); assert.equal(u.needsEInvoiceConfirm, true); assert.equal(u.warnings.length, 1)
  const ok = evaluateInvoiceFix({ quotationStatus: 'converted', invoiceStatus: 'UNPAID', paid: 0, einvoice: 'unknown', confirmNoEInvoice: true })
  assert.equal(ok.eligible, true); assert.equal(ok.warnings.length, 1)   // amaran kekal dipapar walau disahkan
})
test('5. detectEInvoice: tiada medan → unknown; medan kosong → none; medan berisi → present', () => {
  assert.equal(detectEInvoice({ _id: 'x', status: 'UNPAID', finalTotal: { total: 1 } }), 'unknown')
  assert.equal(detectEInvoice({ _id: 'x', einvoice: null }), 'none')
  assert.equal(detectEInvoice({ _id: 'x', lhdn: { status: 'NOT_SUBMITTED' } }), 'none')
  assert.equal(detectEInvoice({ _id: 'x', eInvoice: { status: 'VALIDATED', uuid: 'ABC' } }), 'present')
  assert.equal(detectEInvoice({ _id: 'x', meta: { myinvoisUuid: '123' } }), 'present')   // satu aras bersarang
  assert.equal(detectEInvoice(null), 'unknown')
})
test('6. subtajuk invois ganti menyebut sebut harga & nombor lama', () => {
  assert.equal(replacementSubtitle('STSB202601548', '2600032289'), 'Ref: Quotation STSB202601548 · Replaces invoice 2600032289 (cancelled)')
  assert.equal(replacementSubtitle(null, '2600032289'), 'Replaces invoice 2600032289 (cancelled)')
})

// ── Orkestrasi ──
test('7. laluan gembira: kunci → cipta → simpan → deal → batal lama → log', async () => {
  const d = mockDeps()
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, true)
  assert.deepEqual(d.calls, ['lock', 'createInvoice', 'saveQuotation', 'updateDeal', 'cancelOldInvoice', 'logOldCancel'])
  assert.equal(r.newInvoice.number, '2600032301'); assert.equal(r.oldInvoice.number, '2600032289')
  assert.equal(r.oldCancel, 'cancelled'); assert.equal(r.warning, null)
  assert.deepEqual(d.log, [['cancelled', null]])
})
test('8. klik dua kali: kunci gagal → tiada panggilan Refrens langsung', async () => {
  const d = mockDeps({ locked: false })
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, false); assert.equal(r.stage, 'lock'); assert.equal(r.status, 409)
  assert.deepEqual(d.calls, ['lock'])
})
test('9. cipta gagal: invois lama TIDAK disentuh, tiada simpanan', async () => {
  const d = mockDeps({ fail: 'createInvoice' })
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, false); assert.equal(r.stage, 'create'); assert.equal(r.status, 502)
  assert.match(r.error, /2600032289 TIDAK diusik/)
  assert.deepEqual(d.calls, ['lock', 'createInvoice'])   // tiada saveQuotation / cancelOldInvoice
})
test('10. simpan gagal selepas cipta: pulang nombor baharu, invois lama tidak dibatalkan', async () => {
  const d = mockDeps({ fail: 'saveQuotation' })
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, false); assert.equal(r.stage, 'save'); assert.equal(r.newInvoice?.number, '2600032301')
  assert.match(r.error, /2600032301 DICIPTA/); assert.match(r.error, /2600032289 tidak dibatalkan/)
  assert.ok(!d.calls.includes('cancelOldInvoice'))
})
test('11. batal lama gagal: hasil ok + amaran jelas dengan nombor lama, dicatat', async () => {
  const d = mockDeps({ fail: 'cancelOldInvoice' })
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, true); assert.equal(r.oldCancel, 'failed')
  assert.match(r.warning, /LAMA 2600032289 GAGAL dibatalkan/); assert.match(r.warning, /2600032301 dicipta/)
  assert.deepEqual(d.log, [['failed', 'cancelOldInvoice gagal (mock)']])
})
test('12. deal gagal tidak menghalang (best-effort) — batal lama tetap dijalankan', async () => {
  const d = mockDeps({ fail: 'updateDeal' })
  const r = await runInvoiceFix(d, CTX)
  assert.equal(r.ok, true); assert.equal(r.oldCancel, 'cancelled')
  assert.ok(d.calls.includes('cancelOldInvoice'))
})
