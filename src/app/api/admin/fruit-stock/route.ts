import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { loadBalances } from '@/lib/fruit-stock/ledger'
import { getSetting, getStartDay } from '@/lib/fruit-stock/data'

// Stok Buah (177) — GET: baki semasa per jenis buah + ringkasan item belum dipetakan + tetapan.
export const dynamic = 'force-dynamic'
const MISSING_MSG = 'Migration 177 (fruit stock) belum dijalankan'

export async function GET(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const sb = supabase!
  try {
    const bal = await loadBalances(sb)
    if (!bal) return NextResponse.json({ error: MISSING_MSG, rows: [] }, { status: 503 })
    if (new URL(request.url).searchParams.get('format') === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const head = ['buah', 'unit', 'aktif', 'baki', 'cover_hari', 'keluar_semalam_web', 'keluar_semalam_lp', 'keluar_semalam_pos', 'keluar_semalam_manage', 'rosak_semalam', 'masuk_7hari', 'purata_keluar_7hari', 'kiraan_hari', 'kiraan_qty', 'kiraan_unit', 'tak_ditukar_kg', 'tak_ditukar_biji', 'tak_ditukar_pek']
      const lines = bal.rows.map(r => [r.fruit.label, r.fruit.base_unit, r.fruit.is_active ? 1 : 0, r.balance ?? '', r.coverDays ?? '', r.yesterday.web, r.yesterday.lp, r.yesterday.pos, r.yesterday.manage, r.yesterday.waste, r.in7, r.avgOut7, r.count?.day ?? '', r.count?.qty ?? '', r.count?.unit ?? '', r.unconv.kg, r.unconv.pcs, r.unconv.packs].map(esc).join(','))
      return new Response(`\ufeff${[head.join(','), ...lines].join('\r\n')}`, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="stok-buah-${bal.today}.csv"` } })
    }
    const parse = (v: string | null) => { try { return v ? JSON.parse(v) : null } catch { return null } }
    const [hermes, sales, manage, startDay, hb] = await Promise.all([
      getSetting(sb, 'fruit_stock_unmapped_hermes').then(parse), getSetting(sb, 'fruit_stock_unmapped_sales').then(parse), getSetting(sb, 'fruit_stock_unmapped_manage').then(parse), getStartDay(sb),
      sb.from('cron_heartbeats').select('last_ok_at, last_error, last_error_at').eq('job', 'fruit-stock-daily').maybeSingle().then(r => r.data ?? null),
    ])
    return NextResponse.json({ ...bal, startDay, unmappedHermes: hermes?.items ?? [], unmappedSales: sales?.items ?? [], unmappedManage: manage?.items ?? [], manageUnknown: { units: manage?.unknownUnits ?? 0, samples: manage?.unknownSamples ?? [], updated_at: manage?.updated_at ?? null }, lastRun: hb })
  } catch (e) {
    return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 })
  }
}
