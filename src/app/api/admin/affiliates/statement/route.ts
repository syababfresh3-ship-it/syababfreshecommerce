import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import { fetchAll } from '@/lib/supabase/fetch-all'

// GET /api/admin/affiliates/statement?month=YYYY-MM — penyata bulanan CSV SEMUA affiliate (admin + super admin).
// Lalai = bulan semasa waktu Malaysia; sempadan bulan ikut Asia/Kuala_Lumpur.
//
// Satu baris per affiliate (termasuk yang tiada aktiviti; affiliate yang sudah dibuang tetapi ada aktiviti dalam
// bulan turut disenaraikan) + baris TOTAL di hujung:
//   affiliate, email, phone, referral_code, credited_in_month, reversed_in_month, withdrawals_paid_in_month,
//   balance_now, orders_in_month
//   • credited_in_month  = Σ amount baris credited_at dalam bulan
//   • reversed_in_month  = Σ amount baris status reversed dengan reversed_at dalam bulan
//   • withdrawals_paid_in_month = Σ pengeluaran status paid dengan paid_at dalam bulan (jatuh balik processed_at)
//   • orders_in_month    = bilangan order berbeza (order_source:order_id) dicipta dalam bulan, tidak termasuk reversed
// Julat kecil setiap bulan → query julat + agregat dalam JS (fetchAll melepasi had 1000 PostgREST).
// Konvensyen CSV sama dengan penyata affiliate: UTF-8 BOM, semua sel dipetik.

const KL_OFFSET_MS = 8 * 3600_000
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/

function klMonthNow(): string {
  const kl = new Date(Date.now() + KL_OFFSET_MS)
  return `${kl.getUTCFullYear()}-${String(kl.getUTCMonth() + 1).padStart(2, '0')}`
}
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
function klStamp(d: Date): string {
  const p = Object.fromEntries(KL_FMT.formatToParts(d).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

const money = (v: unknown) => (Number(v) || 0).toFixed(2)
function q(v: unknown, freeText = false): string {
  let s = v == null ? '' : String(v)
  if (freeText && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}
const row = (cells: string[]) => cells.join(',')

type Prof = { id: string; full_name: string | null; email: string | null; phone: string | null; referral_code: string | null; affiliate_balance: unknown; is_affiliate?: boolean | null }
type Attr = { id: string; affiliate_id: string; order_source: string | null; order_id: string; amount: unknown; status: string | null; created_at: string; credited_at: string | null; reversed_at: string | null }
type Agg = { credited: number; reversed: number; paid: number; orders: Set<string> }

export async function GET(req: NextRequest) {
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const sb = createAdminClient()
    const { data: me } = await sb.from('profiles').select('is_admin').eq('id', user.id).single()
    if (!me?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!(await isSuperAdminUser(sb, user.id))) return NextResponse.json({ error: 'Akses super admin diperlukan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 })

    const monthParam = req.nextUrl.searchParams.get('month')?.trim()
    const month = monthParam ? monthParam : klMonthNow()
    if (!MONTH_RE.test(month) || Number(month.slice(0, 4)) < 2020 || Number(month.slice(0, 4)) > 2100) {
      return NextResponse.json({ error: 'month must be YYYY-MM', code: 'bad_month' }, { status: 400 })
    }
    const b = klMonthBounds(month)
    const s = isoNoMs(b.start), e = isoNoMs(b.end)
    const within = (col: string) => `and(${col}.gte.${s},${col}.lt.${e})`

    const PROF_COLS = 'id, full_name, email, phone, referral_code, affiliate_balance, is_affiliate'
    const [affiliates, attrs] = await Promise.all([
      fetchAll<Prof>((from, to) => sb.from('profiles').select(PROF_COLS).eq('is_affiliate', true).order('id').range(from, to), 'affiliate-statement:profiles'),
      fetchAll<Attr>((from, to) => sb.from('affiliate_attributions').select('id, affiliate_id, order_source, order_id, amount, status, created_at, credited_at, reversed_at')
        .or([within('created_at'), within('credited_at'), within('reversed_at')].join(',')).order('created_at').order('id').range(from, to), 'affiliate-statement:attributions'),
    ])

    // Pengeluaran dibayar dalam bulan — paid_at (190); lajur tiada → processed_at.
    let paidRows: { affiliate_id: string; amount: unknown }[] = []
    {
      const r1 = await sb.from('affiliate_withdrawals').select('affiliate_id, amount').eq('status', 'paid').gte('paid_at', s).lt('paid_at', e).limit(5000)
      if (r1.error) {
        const r2 = await sb.from('affiliate_withdrawals').select('affiliate_id, amount').eq('status', 'paid').gte('processed_at', s).lt('processed_at', e).limit(5000)
        paidRows = (r2.data ?? []) as { affiliate_id: string; amount: unknown }[]
      } else {
        paidRows = (r1.data ?? []) as { affiliate_id: string; amount: unknown }[]
      }
    }

    const agg = new Map<string, Agg>()
    const get = (id: string): Agg => {
      let a = agg.get(id)
      if (!a) { a = { credited: 0, reversed: 0, paid: 0, orders: new Set() }; agg.set(id, a) }
      return a
    }
    for (const a of attrs) {
      const g = get(a.affiliate_id)
      const amt = Number(a.amount) || 0
      if (inRange(a.credited_at, b)) g.credited += amt
      if (a.status === 'reversed' && inRange(a.reversed_at, b)) g.reversed += amt
      if (a.status !== 'reversed' && inRange(a.created_at, b)) g.orders.add(`${a.order_source ?? 'order'}:${a.order_id}`)
    }
    for (const w of paidRows) get(w.affiliate_id).paid += Number(w.amount) || 0

    // Affiliate yang sudah dibuang (is_affiliate=false) tetapi ada aktiviti bulan ini — muat profilnya juga.
    const known = new Set(affiliates.map(p => p.id))
    const missing = Array.from(agg.keys()).filter(id => !known.has(id))
    const profiles: Prof[] = [...affiliates]
    if (missing.length > 0) {
      const { data: extra } = await sb.from('profiles').select(PROF_COLS).in('id', missing)
      for (const p of (extra ?? []) as Prof[]) profiles.push(p)
    }

    const rows = profiles.map(p => {
      const g = agg.get(p.id)
      return {
        name: (p.full_name ?? '').trim() || '(no name)',
        email: p.email ?? '', phone: p.phone ?? '', code: p.referral_code ?? '',
        credited: g?.credited ?? 0, reversed: g?.reversed ?? 0, paid: g?.paid ?? 0,
        balance: Number(p.affiliate_balance) || 0, orders: g?.orders.size ?? 0,
        removed: p.is_affiliate === false,
      }
    }).sort((x, y) => y.credited - x.credited || x.name.localeCompare(y.name))

    const lines: string[] = []
    lines.push(row([q('Affiliate monthly statement'), q(month), q(`${rows.length} affiliates`)]))
    lines.push(row([q('Generated (MYT)'), q(klStamp(new Date()))]))
    lines.push('')
    lines.push(row(['affiliate', 'email', 'phone', 'referral_code', 'credited_in_month', 'reversed_in_month', 'withdrawals_paid_in_month', 'balance_now', 'orders_in_month'].map(h => q(h))))
    const tot = { credited: 0, reversed: 0, paid: 0, balance: 0, orders: 0 }
    for (const r of rows) {
      tot.credited += r.credited; tot.reversed += r.reversed; tot.paid += r.paid; tot.balance += r.balance; tot.orders += r.orders
      lines.push(row([
        q(r.removed ? `${r.name} (removed)` : r.name, true),
        q(r.email, true), q(r.phone, true), q(r.code, true),
        q(money(r.credited)), q(money(r.reversed)), q(money(r.paid)), q(money(r.balance)), q(String(r.orders)),
      ]))
    }
    lines.push(row([q('TOTAL'), q(''), q(''), q(''), q(money(tot.credited)), q(money(tot.reversed)), q(money(tot.paid)), q(money(tot.balance)), q(String(tot.orders))]))

    const csv = '﻿' + lines.join('\r\n') + '\r\n'
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="affiliate-monthly-${month}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
