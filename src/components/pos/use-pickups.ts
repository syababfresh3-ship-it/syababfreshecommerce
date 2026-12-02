'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import type { PickupRow } from '@/lib/pos/pickups'

// Pickups terbuka (tiga sumber) untuk POS — satu store kongsi antara lencana header (pos-shell), strip Sell & sheet.
// Poll ringan: muat semasa rangka POS dipasang, setiap 2 minit, bila tab kembali aktif, dan selepas tindakan (load(true)).
// Bajet IO Supabase ketat (plan Micro) — jangan kurangkan selang tanpa sebab.
const POLL_MS = 120_000

interface PickupsState {
  rows: PickupRow[]
  today: string | null
  loadedAt: number
  loading: boolean
  error: string | null
  /** Header chip ditekan dari page lain → Sell buka sheet Pickups sebaik dipasang. */
  wantOpen: boolean
  load: (force?: boolean) => Promise<void>
  setWantOpen: (v: boolean) => void
}

export const usePickups = create<PickupsState>()((set, get) => ({
  rows: [], today: null, loadedAt: 0, loading: false, error: null, wantOpen: false,
  load: async (force = false) => {
    const s = get()
    if (s.loading) return
    if (!force && Date.now() - s.loadedAt < 15_000) return   // elak hentaman berganda (strip + chip + sheet)
    set({ loading: true })
    try {
      const res = await fetch('/api/pos/pickups', { cache: 'no-store' })
      const j = await res.json().catch(() => ({})) as { rows?: PickupRow[]; today?: string | null; errors?: string[]; error?: string }
      if (!res.ok) { set({ loading: false, error: j.error ?? j.errors?.[0] ?? 'Failed to load pickups' }); return }
      set({ rows: Array.isArray(j.rows) ? j.rows : [], today: j.today ?? null, loadedAt: Date.now(), loading: false, error: j.errors?.length ? j.errors.join(' · ') : null })
    } catch {
      set({ loading: false, error: 'Offline — pickups not refreshed' })
    }
  },
  setWantOpen: (v) => set({ wantOpen: v }),
}))

/** Pasang sekali dalam rangka POS: poll berkala + segar semula bila tab kembali aktif. */
export function usePickupsPoll(enabled = true) {
  const load = usePickups(s => s.load)
  useEffect(() => {
    if (!enabled) return
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, POLL_MS)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [enabled, load])
}

/** Yang perlu tindakan sekarang: tertunggak + hari ini + tanpa tarikh (pelayan dah had 7 hari). Akan datang tak dikira. */
export const isActionable = (r: PickupRow) => r.bucket !== 'upcoming'
export const actionableCount = (rows: PickupRow[]) => rows.filter(isActionable).length
