'use client'

// Tangkap pautan affiliate ?aff=KOD di MANA-MANA laluan (dipasang sekali di root layout).
// Skop ikut laluan (produk / LP / seluruh kedai) — lihat lib/affiliate-attribution.ts.
// Klik dilaporkan ke /api/affiliate/click supaya tetingkap masa & kiraan klik ikut pelayan.
// Bersama klik: saluran ?src= (dipilih affiliate masa kongsi) + hos perujuk (migration 188)
// → dashboard tunjuk dari mana klik datang.
// Guna window.location untuk query (bukan useSearchParams) → tiada keperluan Suspense.
// Migration 139 + 165 + 188.
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { captureAff, normalizeAffSource, scopeFor, setClickId } from '@/lib/affiliate-attribution'

export function AffiliateCapture() {
  const pathname = usePathname()
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const code = params.get('aff')
      if (!code) return
      const scope = scopeFor(pathname || window.location.pathname)
      const scopes = scope === '*' ? ['*'] : [scope, '*']
      const entry = captureAff(scopes, code)
      if (!entry) return

      // Satu laporan per kod+skop setiap 10 minit dari tab ini (refresh tak digandakan;
      // pelayan juga nyahgandakan ikut IP).
      const dedupeKey = `sf_aff_c:${entry.code}:${scope}`
      try {
        const last = Number(sessionStorage.getItem(dedupeKey) || 0)
        if (Date.now() - last < 10 * 60_000) return
        sessionStorage.setItem(dedupeKey, String(Date.now()))
      } catch { /* abaikan */ }

      // Hos perujuk sahaja (bukan URL penuh) — cukup untuk kenal saluran, tiada data peribadi.
      let ref: string | null = null
      try {
        const r = document.referrer
        if (r) {
          const h = new URL(r).hostname.toLowerCase().replace(/^www\./, '')
          if (h && h !== window.location.hostname.toLowerCase()) ref = h.slice(0, 100)
        }
      } catch { /* abaikan */ }

      fetch('/api/affiliate/click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: entry.code, scope, path: (pathname || window.location.pathname).slice(0, 200),
          src: normalizeAffSource(params.get('src')), ref,
        }),
        keepalive: true,
      })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (d?.id) setClickId(scopes, entry.code, String(d.id)) })
        .catch(() => {})
    } catch { /* abaikan */ }
  }, [pathname])
  return null
}
