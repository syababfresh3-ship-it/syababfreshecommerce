// Sasaran redirect selepas log masuk / daftar / OAuth (Fasa 2 keselamatan, 20 Dis 2026). Dulu `?redirect=` dan
// `?next=` diterima mentah → `/login?redirect=https://evil.com` atau `/\evil.com` hantar pengguna ke laman lain
// selepas log masuk. Hanya laluan relatif dalam origin sendiri diterima; selain itu `fallback`.
// Selamat untuk klien & pelayan (tiada import).
export function safeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback
  const v = raw.trim()
  if (!v.startsWith('/') || v.startsWith('//')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(v)) return fallback
  try {
    const base = 'https://x.invalid'
    const u = new URL(v, base)
    if (u.origin !== base) return fallback
    return u.pathname + u.search + u.hash
  } catch {
    return fallback
  }
}
