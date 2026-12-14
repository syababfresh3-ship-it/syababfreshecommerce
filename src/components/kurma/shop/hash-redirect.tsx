'use client'

import { useEffect } from 'react'

// Pautan lama /shop#gift-box (menu "Ready Made" sebelum 14 Dis 2026, dikongsi dalam WhatsApp/iklan) → page /ready-made.
// Hash tidak sampai ke pelayan (proxy tak nampak), jadi alihan dibuat di pelayar: semasa muat DAN bila hash berubah
// dalam dokumen yang sama (pautan dalam page / tukar URL tanpa muat semula).
export function HashRedirect({ hash, to }: { hash: string; to: string }) {
  useEffect(() => {
    const check = () => { if (window.location.hash === hash) window.location.replace(to) }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [hash, to])
  return null
}
