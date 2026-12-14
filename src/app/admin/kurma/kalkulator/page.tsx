import { createAdminClient } from '@/lib/supabase/admin'
import { loadGiftCostSheet } from '@/lib/gift-cost-sheet-server'
import { customRows } from '@/lib/gift-calc-core'
import { getCalcSave, listCalcSaves } from '@/lib/gift-calc-saves-server'
import { KalkulatorClient } from './kalkulator-client'

// Kalkulator Custom Gift (Gift Studio) — versi web tab Sheet "Kalkulator Harga Giftbox" untuk team sales:
// harga & kos master dari cache Sheet (app_settings.gift_cost_sheet), hanya baris kategori Custom (kecil + pukal)
// dihantar ke pelayar — Ready-made/Pouch tidak. Terbuka kepada semua admin (keputusan pemilik 13 Dis 2026;
// kos/margin yang sama sudah dilihat dalam kalkulator editor sebut harga). State kiraan dalam URL → boleh kongsi pautan.
// ?save=<id> → buka simpanan (gift_calc_saves, migration 186): senarai item + snapshot kos/untung masa simpan.
export const dynamic = 'force-dynamic'

export default async function GiftKalkulatorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams
  const sb = createAdminClient()
  const saveId = typeof query.save === 'string' ? query.save : null
  const [sheet, recent, current] = await Promise.all([
    loadGiftCostSheet(sb),
    listCalcSaves(sb, { limit: 50 }),           // null = jadual belum wujud (migration 186 belum dijalankan)
    saveId ? getCalcSave(sb, saveId) : Promise.resolve(null),
  ])
  const rows = sheet ? customRows(sheet.rows) : []
  return (
    // Borang → max-w-4xl (AGENTS.md)
    <div className="p-4 md:p-6 max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Kalkulator Custom Gift</h1>
        <p className="text-sm text-gray-500 mt-0.5">Kira sebut harga custom gift box kurma seperti tab Sheet &quot;Kalkulator Harga Giftbox&quot;: harga katalog &amp; kos master ikut tier kuantiti, laras diskaun, komisyen ejen, sticker, kos tetap — semak margin sebelum hantar sebut harga. Kumpul beberapa jenis dalam senarai item untuk satu sebut harga; simpan untuk rujukan kos &amp; untung kemudian.</p>
      </div>
      {/* key: buka simpanan lain → komponen dimuat semula dengan senarai item simpanan itu */}
      <KalkulatorClient
        key={current?.id ?? 'new'}
        sheet={{ rows, fetched_at: sheet?.fetched_at ?? null, version: sheet?.version ?? '2027', sticker: sheet?.sticker ?? null }}
        initialQuery={query}
        saves={{ available: recent !== null, recent: recent ?? [], current, missing: !!saveId && !current }}
      />
    </div>
  )
}
