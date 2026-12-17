// Akses admin berperingkat (migration 179, 4 Dis 2026): admin biasa (team sale) vs super admin (pemilik).
// SATU senarai di sini dipakai oleh: proxy (page), sidebar (menu), requireSuperAdmin (API). Tambah/buang page terhad = ubah senarai ini sahaja.
//
// Terhad kepada super admin: Products (pemilik tak mahu team tambah produk sesuka hati), semua page POS admin (terminal POS
// pos.syababfresh.my TIDAK terjejas — itu guna requirePos), dan Team (kalau tidak staf boleh naikkan taraf diri sendiri).
export const SUPER_ONLY_PAGE_PREFIXES = [
  '/admin/products', '/admin/pos', '/admin/team',
  // Kumpulan 2 (pemilik 4 Dis 2026): kos & untung, tetapan kritikal, data pelanggan penuh
  '/admin/pnl', '/admin/pricing', '/admin/kurma/costs',            // P&L Website, Harga & Kos, Kos & Harga (Gift Studio)
  '/admin/settings', '/admin/payments', '/admin/delivery',          // Store Settings, WA Templates (settings/whatsapp), Payment Methods, Delivery Zones
  '/admin/database', '/admin/crm/contacts',                         // Customer Database, Contacts
  '/admin/affiliates',                                              // Affiliate: nombor akaun bank + tetapan komisen (pakej stabil 17 Dis 2026)
] as const
// API: hanya yang TIDAK dikongsi dengan page jualan. Dikongsi (kekal dibuka, page sahaja dikunci): /api/admin/settings (akar — dipakai AI Chatbot,
// Shipping, Affiliate, Promos), /api/admin/settings/gift-cost[-sheet] (Enquiry Gift & kalkulator hadiah), /api/admin/settings/borong*, /api/whatsapp/contacts (Inbox).
export const SUPER_ONLY_API_PREFIXES = [
  '/api/admin/products', '/api/admin/pos', '/api/admin/team', '/api/admin/create-user',
  '/api/admin/pricing', '/api/admin/ops-alerts', '/api/admin/cod-otp', '/api/admin/delivery', '/api/admin/database',
  '/api/admin/settings/whatsapp', '/api/admin/settings/logo', '/api/admin/settings/delivery',
  '/api/admin/affiliates',
] as const
/** Laluan di bawah prefix terhad yang TETAP dibenarkan untuk semua admin (dipanggil dari page yang bukan terhad). */
export const SUPER_ONLY_API_EXEMPT = ['/api/admin/pos/price-lists/sync-borong'] as const   // butang di Admin › Borong

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)
export function isSuperOnlyPage(pathname: string): boolean {
  return SUPER_ONLY_PAGE_PREFIXES.some(p => under(pathname, p))
}
export function isSuperOnlyApi(pathname: string): boolean {
  if (SUPER_ONLY_API_EXEMPT.some(p => under(pathname, p))) return false
  return SUPER_ONLY_API_PREFIXES.some(p => under(pathname, p))
}
/** Pautan sidebar yang disorok untuk admin biasa (href dalaman sahaja; pautan luar seperti 'Open POS' kekal). */
export const hideForNonSuper = (href: string) => href.startsWith('/') && !href.startsWith('//') && isSuperOnlyPage(href.split('?')[0])
