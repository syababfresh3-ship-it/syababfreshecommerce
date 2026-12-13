import { createAdminClient } from '@/lib/supabase/admin'
import { loadGiftCostSheet } from '@/lib/gift-cost-sheet-server'
import { customRows } from '@/lib/gift-calc-core'
import { KalkulatorClient } from './kalkulator-client'

// Kalkulator Custom Gift (Gift Studio) — versi web tab Sheet "Kalkulator Harga Giftbox" untuk team sales:
// harga & kos master dari cache Sheet (app_settings.gift_cost_sheet), hanya baris kategori Custom (kecil + pukal)
// dihantar ke pelayar — Ready-made/Pouch tidak. Terbuka kepada semua admin (keputusan pemilik 13 Dis 2026;
// kos/margin yang sama sudah dilihat dalam kalkulator editor sebut harga). State kiraan dalam URL → boleh kongsi pautan.
export const dynamic = 'force-dynamic'

export default async function GiftKalkulatorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams
  const sheet = await loadGiftCostSheet(createAdminClient())
  const rows = sheet ? customRows(sheet.rows) : []
  return (
    // Borang → max-w-4xl (AGENTS.md)
    <div className="p-4 md:p-6 max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Kalkulator Custom Gift</h1>
        <p className="text-sm text-gray-500 mt-0.5">Kira sebut harga custom gift box kurma seperti tab Sheet &quot;Kalkulator Harga Giftbox&quot;: harga katalog &amp; kos master ikut tier kuantiti, laras diskaun, komisyen ejen, sticker, kos tetap — semak margin sebelum hantar sebut harga. Setiap orang ada simulasi sendiri; salin pautan untuk kongsi.</p>
      </div>
      <KalkulatorClient
        sheet={{ rows, fetched_at: sheet?.fetched_at ?? null, version: sheet?.version ?? '2027', sticker: sheet?.sticker ?? null }}
        initialQuery={query}
      />
    </div>
  )
}
