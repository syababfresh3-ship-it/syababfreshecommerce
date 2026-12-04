import { NextResponse } from 'next/server'
import { requireSuperAdmin as requireAdmin } from '@/lib/supabase/require-admin'  // 179: super admin sahaja
import { buildCommissionReport } from '@/lib/pos/commission'
import { klDateStr, isValidYmd } from '@/lib/daily-summary'

// Laporan komisen team sale (175): ?from=YYYY-MM-DD&to=YYYY-MM-DD (lalai bulan ini) &format=csv
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const sp = new URL(request.url).searchParams
  const today = klDateStr(new Date())
  const from = isValidYmd(sp.get('from')) ? sp.get('from')! : `${today.slice(0, 7)}-01`
  const to = isValidYmd(sp.get('to')) ? sp.get('to')! : today
  try {
    const report = await buildCommissionReport(supabase!, from, to)
    if (sp.get('format') === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const head = ['salesperson', 'active', 'pos_sales', 'pos_revenue', 'pos_wholesale_revenue', 'online_orders', 'online_revenue', 'online_wholesale_revenue', 'total_revenue', 'wholesale_revenue', 'retail_revenue']
      const lines = report.rows.map(r => { const ws = r.posWholesaleRevenue + r.onlineWholesaleRevenue; return [r.name, r.active ? 'yes' : 'no', r.posCount, r.posRevenue.toFixed(2), r.posWholesaleRevenue.toFixed(2), r.onlineCount, r.onlineRevenue.toFixed(2), r.onlineWholesaleRevenue.toFixed(2), r.total.toFixed(2), ws.toFixed(2), (r.total - ws).toFixed(2)].map(esc).join(',') })
      return new Response(`\ufeff${[head.join(','), ...lines].join('\r\n')}`, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sales-commission-${from}_${to}.csv"` } })
    }
    return NextResponse.json(report)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Failed'
    return NextResponse.json({ error: msg }, { status: /Migration/.test(msg) ? 503 : 500 })
  }
}
