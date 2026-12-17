// Draf borang checkout — localStorage, luput 24 jam.
//
// Masalah (cubaan E2E affiliate 17 Dis 2026): tetamu isi borang, tekan "Log masuk"
// (atau muat semula page / balik dari gateway bayaran gagal) → state React hilang,
// borang kosong semula. Draf disimpan setiap kali nilai berubah dan dipulihkan
// semasa mount; dikosongkan bila pesanan berjaya (3 laluan checkout + PendingCartClear).
// Skop sama dengan troli (zustand persist dalam localStorage) — tiada pendedahan baharu.
export const CHECKOUT_DRAFT_KEY = 'sf_checkout_draft'
const TTL_MS = 24 * 60 * 60 * 1000

export type CheckoutDraft = {
  form: {
    recipient_name: string
    phone: string
    email: string
    full_address: string
    notes: string
    payment_method: string
  }
  manualPostcode: string
  manualCity: string
  manualState: string
  deliveryMethod: 'delivery' | 'pickup'
  pickupDate: string
  shippingOption: string
}

export function readCheckoutDraft(): CheckoutDraft | null {
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_KEY)
    if (!raw) return null
    const j = JSON.parse(raw) as { savedAt?: unknown; draft?: CheckoutDraft }
    if (!j || typeof j.savedAt !== 'number' || Date.now() - j.savedAt > TTL_MS || !j.draft || typeof j.draft !== 'object') {
      localStorage.removeItem(CHECKOUT_DRAFT_KEY)
      return null
    }
    return j.draft
  } catch {
    return null
  }
}

export function writeCheckoutDraft(draft: CheckoutDraft) {
  try { localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), draft })) } catch {}
}

export function clearCheckoutDraft() {
  try { localStorage.removeItem(CHECKOUT_DRAFT_KEY) } catch {}
}
