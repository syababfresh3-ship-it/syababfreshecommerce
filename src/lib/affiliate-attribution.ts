// Affiliate produk-link — tangkap/baca attribution last-click (KLIEN).
//
// Pautan affiliate: mana-mana URL kedai dengan ?aff=KOD —
//   /products/<slug>?aff=KOD   → skop produk itu + seluruh kedai
//   /lp/<slug>?aff=KOD         → skop LP itu + seluruh kedai
//   /?aff=KOD, /shop?aff=KOD … → skop seluruh kedai ('*')
// Klik disimpan dalam localStorage {code, ts, click} ikut skop (last-click menang) dan
// dilaporkan ke /api/affiliate/click → id klik PELAYAN. Masa add-to-cart / checkout,
// kod + id klik dicap pada item/order. PELAYAN yang sahkan: affiliate wujud, tetingkap
// masa ikut masa klik di pelayan (bukan nilai di sini), kadar dari DB, bukan beli sendiri.
// Migration 139 + 165 · lihat src/lib/affiliate-stamp.ts.
//
// Merentas subdomain (19 Dis 2026): localStorage berasingan per origin, jadi klik di
// kurma.syababfresh.my tak nampak di shop.syababfresh.my. proxy.ts set kuki first-party
// `sf_aff` pada domain induk; klien (adoptAffCookie) salin ke skop '*' tanpa POST klik baharu.
// NOTA: fail ini diimport oleh proxy.ts — jangan sentuh window/document di peringkat modul.

const KEY = 'sf_aff'
const PRUNE_MS = 90 * 24 * 60 * 60 * 1000   // housekeeping; tetingkap sebenar dikuatkuasa pelayan
const CODE_RE = /^[A-Z0-9]{4,16}$/

/** Nama kuki merentas subdomain (ditetapkan proxy.ts, dibaca klien). Nilai: `KOD.<ms>[.<src>]`. */
export const AFF_COOKIE = 'sf_aff'
/** Hayat kuki & tetingkap "masih sah" untuk entri kuki di klien — 30 hari (selaras lalai pelayan). */
export const AFF_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60
const AFF_WINDOW_MS = AFF_COOKIE_MAX_AGE_S * 1000

export type AffEntry = { code: string; ts: number; click?: string | null; src?: string | null }
/** Apa yang dihantar ke pelayan bersama item/order. */
export type AffPayload = { code: string; at: number; click: string | null }
/** Kandungan kuki sf_aff yang telah disahkan. */
export type AffCookie = { code: string; ts: number; src: string | null }

function readMap(): Record<string, AffEntry> {
  if (typeof window === 'undefined') return {}
  try { return JSON.parse(window.localStorage.getItem(KEY) || '{}') || {} } catch { return {} }
}
function writeMap(m: Record<string, AffEntry>) {
  try { window.localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* abaikan (private mode) */ }
}
function toPayload(e: AffEntry | undefined): AffPayload | null {
  return e?.code ? { code: e.code, at: e.ts, click: e.click ?? null } : null
}

/** Normalisasi kod dari URL; null jika bukan bentuk kod yang sah. */
export function normalizeAffCode(code: string | null | undefined): string | null {
  if (!code) return null
  const c = String(code).trim().toUpperCase().slice(0, 16)
  return CODE_RE.test(c) ? c : null
}

/** Skop attribution ikut laluan: '/products/x' → 'x', '/lp/x' → 'lp:x', lain → '*'. */
export function scopeFor(pathname: string | null | undefined): string {
  const p = (pathname ?? '').split('?')[0]
  let m = p.match(/^\/products\/([a-z0-9-]+)\/?$/i)
  if (m) return m[1].toLowerCase()
  m = p.match(/^\/lp\/([a-z0-9-]+)\/?$/i)
  if (m) return `lp:${m[1].toLowerCase()}`
  return '*'
}

/** Rekod klik pautan affiliate untuk beberapa skop (last-click menang). */
export function captureAff(scopes: string[], code: string | null | undefined): AffEntry | null {
  if (typeof window === 'undefined') return null
  const c = normalizeAffCode(code)
  if (!c || scopes.length === 0) return null
  const m = readMap(); const now = Date.now()
  for (const k of Object.keys(m)) if (now - (m[k]?.ts || 0) > PRUNE_MS) delete m[k]
  const entry: AffEntry = { code: c, ts: now, click: null }
  // Kod sama diklik semula (refresh dalam 10 min → capture tak POST lagi): kekalkan id klik
  // pelayan yang sedia ada supaya ia tak hilang; kod berbeza → id klik lama tak relevan.
  for (const s of scopes) m[s] = { ...entry, click: m[s]?.code === c ? (m[s]?.click ?? null) : null }
  writeMap(m)
  return entry
}

/** Simpan id klik pelayan pada entri yang masih memegang kod yang sama. id null/kosong = tiada apa. */
export function setClickId(scopes: string[], code: string, clickId: string | null | undefined) {
  if (typeof window === 'undefined' || !clickId) return
  const m = readMap()
  for (const s of scopes) if (m[s]?.code === code) m[s] = { ...m[s], click: clickId }
  writeMap(m)
}

/** Attribution untuk satu produk: skop produk dahulu, kemudian seluruh kedai. */
export function readAff(slug: string): AffPayload | null {
  const m = readMap()
  return toPayload(m[slug]) ?? toPayload(m['*'])
}

/** Attribution untuk satu LP: skop LP dahulu, kemudian seluruh kedai. */
export function readLpAff(slug: string): AffPayload | null {
  const m = readMap()
  return toPayload(m[`lp:${slug}`]) ?? toPayload(m['*'])
}

// ── Kuki merentas subdomain (proxy.ts ↔ klien) ──────────────────────────────

/** Bina nilai kuki `KOD.<ms>[.<src>]` — dipanggil proxy.ts. Aksara: [A-Z0-9a-z._-] sahaja. */
export function buildAffCookieValue(code: string, ts: number, src?: string | null): string {
  return src ? `${code}.${ts}.${src}` : `${code}.${ts}`
}

/** Urai nilai kuki; null jika bentuk tak sah. Tulen (tiada DOM) — boleh diuji di mana-mana. */
export function parseAffCookie(value: string | null | undefined): AffCookie | null {
  if (!value) return null
  const [c, t, s] = String(value).split('.')
  const code = normalizeAffCode(c)
  const ts = Number(t)
  if (!code || !Number.isFinite(ts) || ts <= 0) return null
  return { code, ts, src: normalizeAffSource(s) }
}

/** Baca kuki sf_aff dari document.cookie (SSR-selamat → null). */
export function readAffCookie(): AffCookie | null {
  if (typeof document === 'undefined') return null
  try {
    const raw = document.cookie.split(';').map(s => s.trim()).find(s => s.startsWith(AFF_COOKIE + '='))
    if (!raw) return null
    return parseAffCookie(decodeURIComponent(raw.slice(AFF_COOKIE.length + 1)))
  } catch { return null }
}

/**
 * Salin kuki sf_aff (klik di hos lain) ke skop '*' localStorage origin ini — TANPA POST klik
 * (klik asal dah direkod di hos asal; id klik = null → pelayan guna aff_at sebagai fallback).
 * Ditulis hanya bila entri '*' tiada / basi (> 30 hari) / kuki ialah klik LEBIH BAHARU dengan
 * kod berbeza (last-click menang merentas hos). Kod sama → entri sedia ada (mungkin ada id klik) kekal.
 */
export function adoptAffCookie(): AffEntry | null {
  if (typeof window === 'undefined') return null
  const ck = readAffCookie()
  if (!ck) return null
  const now = Date.now()
  if (now - ck.ts > AFF_WINDOW_MS || ck.ts > now + 5 * 60_000) return null
  const m = readMap()
  const cur = m['*']
  const curFresh = !!cur?.code && now - (cur.ts || 0) <= AFF_WINDOW_MS
  if (curFresh && (cur.code === ck.code || cur.ts >= ck.ts)) return null
  const entry: AffEntry = { code: ck.code, ts: ck.ts, click: null, src: ck.src }
  m['*'] = entry
  writeMap(m)
  return entry
}

// ── Sumber klik (migration 188) ──────────────────────────────────────────────
// Affiliate pilih saluran masa kongsi → pautan dapat ?src=<key>; capture hantar ke
// /api/affiliate/click bersama hos perujuk. Dashboard tunjuk "dari mana klik datang".
export const AFF_SOURCES: { key: string; label: string }[] = [
  { key: 'wa', label: 'WhatsApp' },
  { key: 'fb', label: 'Facebook' },
  { key: 'ig', label: 'Instagram' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'tg', label: 'Telegram' },
  { key: 'x', label: 'X' },
  { key: 'lain', label: 'Other' },
]
const SOURCE_RE = /^[a-z0-9_-]{1,20}$/
// Label dashboard dalam Bahasa Inggeris (keputusan pemilik 17 Dis 2026).
const OTHER_SOURCE_LABEL: Record<string, string> = {
  direct: 'Direct / no referrer', google: 'Google', youtube: 'YouTube', web: 'Other websites',
}

/** Normalisasi ?src= dari URL / badan permintaan; null jika bukan bentuk yang sah. */
export function normalizeAffSource(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase().slice(0, 20)
  return SOURCE_RE.test(s) ? s : null
}

/** Saluran klik: ?src= diutamakan; tanpa itu teka dari hos perujuk; tiada perujuk = 'direct'. */
export function inferClickSource(source: string | null | undefined, referrer: string | null | undefined): string {
  if (source) return source
  const h = (referrer ?? '').toLowerCase()
  if (!h) return 'direct'
  if (/facebook\.com|fb\.com|messenger\.com/.test(h)) return 'fb'
  if (/instagram\.com/.test(h)) return 'ig'
  if (/tiktok\.com/.test(h)) return 'tiktok'
  if (/whatsapp\.com|wa\.me/.test(h)) return 'wa'
  if (/(^|\.)t\.me$|telegram/.test(h)) return 'tg'
  if (/twitter\.com|(^|\.)x\.com$|(^|\.)t\.co$/.test(h)) return 'x'
  if (/google\./.test(h)) return 'google'
  if (/youtube\.com|youtu\.be/.test(h)) return 'youtube'
  return 'web'
}

export function affSourceLabel(key: string): string {
  return AFF_SOURCES.find(s => s.key === key)?.label ?? OTHER_SOURCE_LABEL[key] ?? key
}
