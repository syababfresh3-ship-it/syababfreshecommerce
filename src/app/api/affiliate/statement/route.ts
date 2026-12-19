import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// GET /api/affiliate/statement?month=YYYY-MM — penyata bulanan CSV untuk affiliate yang log masuk
// (sendiri sahaja). Lalai = bulan semasa waktu Malaysia. Sempadan bulan ikut Asia/Kuala_Lumpur (UTC+8, tiada DST).
//
// Seksyen 1 — baris komisen (affiliate_attributions) yang created_at ATAU credited_at ATAU reversed_at jatuh dalam bulan:
//   date, order_number, product, line_subtotal, rate_pct, amount, status, credited_at, reversed_reason
// Seksyen 2 — pengeluaran yang DIMOHON dalam bulan:
//   requested_at, amount, bank_name, bank_account_last4, status, processed_at, paid_at
// Seksyen 3 — jumlah: credited_in_month (credited_at dalam bulan), reversed_in_month (reversed_at dalam bulan),
//   paid_out_in_month (pengeluaran status paid dengan paid_at dalam bulan — jatuh balik processed_at bila lajur 190 tiada),
//   balance_now (profiles.affiliate_balance).
//
// Nama produk melalui select products berasingan ikut id (tiada embed yang boleh gagal). UTF-8 BOM + semua sel dipetik
// supaya Excel buka terus. Nombor akaun bank TIDAK dieksport penuh — 4 digit terakhir sahaja.

const KL_OFFSET_MS = 8 * 3600_000
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/

function klMonthNow(): string {
  const kl = new Date(Date.now() + KL_OFFSET_MS)
  return `${kl.getUTCFullYear()}-${String(kl.getUTCMonth() + 1).padStart(2, '0')}`
}
/** [start, end) dalam ms epoch untuk bulan YYYY-MM waktu Malaysia. */
function klMonthBounds(month: string): { start: number; end: number } {
  const [, y, m] = MONTH_RE.exec(month) as RegExpExecArray
  const yy = Number(y), mm = Number(m)
  return { start: Date.UTC(yy, mm - 1, 1) - KL_OFFSET_MS, end: Date.UTC(yy, mm, 1) - KL_OFFSET_MS }
}
const isoNoMs = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
const inRange = (iso: string | null | undefined, b: { start: number; end: number }) => {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return Number.isFinite(t) && t >= b.start && t < b.end
}

const KL_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** "YYYY-MM-DD HH:mm" waktu Malaysia; kosong bila null. */
function klStamp(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  const p = Object.fromEntries(KL_FMT.formatToParts(d).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

const money = (v: unknown) => (Number(v) || 0).toFixed(2)
/** Sel CSV — sentiasa dipetik; teks bebas dilindungi daripada suntikan formula (=, +, -, @). */
function q(v: unknown, freeText = false): string {
  let s = v == null ? '' : String(v)
  if (freeText && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}
const row = (cells: string[]) => cells.join(',')

type AttrRow = {
  id: string; order_source: string | null; order_id: string; order_number: string | null; product_id: string | null
  line_subtotal: unknown; rate: unknown; amount: unknown; status: string | null
  created_at: string; credited_at: string | null; reversed_at: string | null; reversed_reason: string | null
}
type WdRow = {
  requested_at: string; amount: unknown; bank_name: string | null; bank_account: string | null; status: string | null
  processed_at: string | null; paid_at?: string | null
}

export async function GET(req: NextRequest) {
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const monthParam = req.nextUrl.searchParams.get('month')?.trim()
    const month = monthParam ? monthParam : klMonthNow()
    if (!MONTH_RE.test(month) || Number(month.slice(0, 4)) < 2020 || Number(month.slice(0, 4)) > 2100) {
      return NextResponse.json({ error: 'month must be YYYY-MM', code: 'bad_month' }, { status: 400 })
    }
    const b = klMonthBounds(month)
    const s = isoNoMs(b.start), e = isoNoMs(b.end)

    const sb = createAdminClient()
    const first = await sb.from('profiles').select('is_affiliate, affiliate_blocked_at, affiliate_balance, full_name').eq('id', user.id).maybeSingle()
    const prof: { is_affiliate?: boolean | null; affiliate_blocked_at?: string | null; affiliate_balance?: unknown; full_name?: string | null } | null =
      first.error ? (await sb.from('profiles').select('is_affiliate, affiliate_balance, full_name').eq('id', user.id).maybeSingle()).data : first.data
    if (!prof?.is_affiliate || prof?.affiliate_blocked_at) {
      return NextResponse.json({ error: 'This account is not an affiliate', code: 'not_affiliate' }, { status: 403 })
    }

    // Seksyen 1 — mana-mana daripada tiga cap masa jatuh dalam bulan. Lajur 165 (credited/reversed) tiada → created_at sahaja.
    const ATTR_COLS = 'id, order_source, order_id, order_number, product_id, line_subtotal, rate, amount, status, created_at, credited_at, reversed_at, reversed_reason'
    const within = (col: string) => `and(${col}.gte.${s},${col}.lt.${e})`
    let attrs: AttrRow[] = []
    {
      const r1 = await sb.from('affiliate_attributions').select(ATTR_COLS).eq('affiliate_id', user.id)
        .or([within('created_at'), within('credited_at'), within('reversed_at')].join(','))
        .order('created_at', { ascending: true }).limit(5000)
      if (r1.error) {
        const r2 = await sb.from('affiliate_attributions').select('id, order_source, order_id, product_id, line_subtotal, rate, amount, status, created_at, credited_at')
          .eq('affiliate_id', user.id).gte('created_at', s).lt('created_at', e).order('created_at', { ascending: true }).limit(5000)
        if (r2.error) return NextResponse.json({ error: r2.error.message }, { status: 500 })
        attrs = (r2.data ?? []) as unknown as AttrRow[]
      } else {
        attrs = (r1.data ?? []) as unknown as AttrRow[]
      }
    }

    const productIds = Array.from(new Set(attrs.map(a => a.product_id).filter((x): x is string => !!x)))
    const productName = new Map<string, string>()
    if (productIds.length > 0) {
      const { data: prods } = await sb.from('products').select('id, name').in('id', productIds)
      for (const p of prods ?? []) productName.set(p.id as string, String(p.name ?? ''))
    }

    // Seksyen 2 — pengeluaran dimohon dalam bulan (paid_at 190 mungkin tiada → baca semula tanpanya).
    let wds: WdRow[] = []
    {
      const r1 = await sb.from('affiliate_withdrawals').select('requested_at, amount, bank_name, bank_account, status, processed_at, paid_at')
        .eq('affiliate_id', user.id).gte('requested_at', s).lt('requested_at', e).order('requested_at', { ascending: true }).limit(1000)
      if (r1.error) {
        const r2 = await sb.from('affiliate_withdrawals').select('requested_at, amount, bank_name, bank_account, status, processed_at')
          .eq('affiliate_id', user.id).gte('requested_at', s).lt('requested_at', e).order('requested_at', { ascending: true }).limit(1000)
        wds = (r2.data ?? []) as unknown as WdRow[]
      } else {
        wds = (r1.data ?? []) as unknown as WdRow[]
      }
    }

    // Seksyen 3 — dibayar dalam bulan (ikut paid_at; jatuh balik processed_at bila lajur tiada).
    let paidOut = 0
    {
      const r1 = await sb.from('affiliate_withdrawals').select('amount').eq('affiliate_id', user.id).eq('status', 'paid').gte('paid_at', s).lt('paid_at', e).limit(1000)
      const rows = r1.error
        ? (await sb.from('affiliate_withdrawals').select('amount').eq('affiliate_id', user.id).eq('status', 'paid').gte('processed_at', s).lt('processed_at', e).limit(1000)).data
        : r1.data
      paidOut = (rows ?? []).reduce((t, r) => t + (Number(r.amount) || 0), 0)
    }
    const creditedInMonth = attrs.filter(a => inRange(a.credited_at, b)).reduce((t, a) => t + (Number(a.amount) || 0), 0)
    const reversedInMonth = attrs.filter(a => a.status === 'reversed' && inRange(a.reversed_at, b)).reduce((t, a) => t + (Number(a.amount) || 0), 0)

    const lines: string[] = []
    lines.push(row([q('Affiliate statement'), q(month), q(prof.full_name ?? '', true)]))
    lines.push(row([q('Generated (MYT)'), q(klStamp(new Date().toISOString()))]))
    lines.push('')

    lines.push(row([q('Commissions')]))
    lines.push(row(['date', 'order_number', 'product', 'line_subtotal', 'rate_pct', 'amount', 'status', 'credited_at', 'reversed_reason'].map(h => q(h))))
    for (const a of attrs) {
      const orderNo = a.order_number ?? `${a.order_source ?? 'order'}:${String(a.order_id ?? '').slice(0, 8)}`
      lines.push(row([
        q(klStamp(a.created_at)),
        q(orderNo, true),
        q(a.product_id ? (productName.get(a.product_id) ?? '') : '', true),
        q(money(a.line_subtotal)),
        q(((Number(a.rate) || 0) * 100).toFixed(2)),
        q(money(a.amount)),
        q(a.status ?? ''),
        q(klStamp(a.credited_at)),
        q(a.reversed_reason ?? '', true),
      ]))
    }
    if (attrs.length === 0) lines.push(row([q('(no commission activity this month)')]))
    lines.push('')

    lines.push(row([q('Withdrawals requested')]))
    lines.push(row(['requested_at', 'amount', 'bank_name', 'bank_account_last4', 'status', 'processed_at', 'paid_at'].map(h => q(h))))
    for (const w of wds) {
      lines.push(row([
        q(klStamp(w.requested_at)),
        q(money(w.amount)),
        q(w.bank_name ?? '', true),
        q(String(w.bank_account ?? '').replace(/\D/g, '').slice(-4)),
        q(w.status ?? ''),
        q(klStamp(w.processed_at)),
        q(klStamp(w.paid_at ?? null)),
      ]))
    }
    if (wds.length === 0) lines.push(row([q('(no withdrawals requested this month)')]))
    lines.push('')

    lines.push(row([q('Totals')]))
    lines.push(row([q('credited_in_month'), q(money(creditedInMonth))]))
    lines.push(row([q('reversed_in_month'), q(money(reversedInMonth))]))
    lines.push(row([q('paid_out_in_month'), q(money(paidOut))]))
    lines.push(row([q('balance_now'), q(money(prof.affiliate_balance))]))

    const csv = '﻿' + lines.join('\r\n') + '\r\n'
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="affiliate-statement-${month}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
