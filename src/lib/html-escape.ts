// Escape teks untuk HTML yang dibina sebagai string (tetingkap cetak admin, dsb). Audit keselamatan 20 Dis 2026:
// nama/alamat/nota pelanggan ditulis mentah ke document.write → skrip pelanggan lari dengan sesi admin.
const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export function escHtml(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => MAP[c])
}
