import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { sendAffiliateBankChangedEmail } from '@/lib/affiliate-email'

// /api/affiliate/payout-details — butiran bank TETAP untuk payout berjadual (migration 192:
// profiles.affiliate_bank_name / affiliate_bank_account / affiliate_account_name / affiliate_bank_updated_at).
// RPC affiliate_auto_payout_run() (cron /api/cron/affiliate-payout) hanya memproses affiliate yang
// ketiga-tiga medan ini terisi. Peraturan pengesahan SAMA dengan /api/affiliate/withdraw.
//
//   GET → { bank_name, bank_account, account_name, updated_at }   (null bila belum diisi)
//   PUT { bank_name, bank_account, account_name } → simpan + affiliate_bank_updated_at = now();
//        butiran BERUBAH → emel amaran keselamatan (best-effort, 4 digit terakhir sahaja).
//
// Migration 192 belum jalan → 503 { error: 'Feature not available yet', code: 'not_ready' }.

const COLS = 'affiliate_bank_name, affiliate_bank_account, affiliate_account_name, affiliate_bank_updated_at'

function isNotReady(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  const c = err?.code ?? ''
  if (c === '42703' || c === 'PGRST204') return true
  return /affiliate_bank|affiliate_account_name/i.test(err?.message ?? '') && /column|schema cache/i.test(err?.message ?? '')
}
const notReady = () => NextResponse.json({ error: 'Feature not available yet', code: 'not_ready' }, { status: 503 })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function shape(row: any) {
  return {
    bank_name: (row?.affiliate_bank_name as string | null) ?? null,
    bank_account: (row?.affiliate_bank_account as string | null) ?? null,
    account_name: (row?.affiliate_account_name as string | null) ?? null,
    updated_at: (row?.affiliate_bank_updated_at as string | null) ?? null,
  }
}

async function requireAffiliate() {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return { user: null, sb: null, deny: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const sb = createAdminClient()
  const first = await sb.from('profiles').select('is_affiliate, affiliate_blocked_at').eq('id', user.id).maybeSingle()
  const prof: { is_affiliate?: boolean | null; affiliate_blocked_at?: string | null } | null =
    first.error ? (await sb.from('profiles').select('is_affiliate').eq('id', user.id).maybeSingle()).data : first.data
  if (!prof?.is_affiliate || prof?.affiliate_blocked_at) {
    return { user: null, sb: null, deny: NextResponse.json({ error: 'This account is not an affiliate', code: 'not_affiliate' }, { status: 403 }) }
  }
  return { user, sb, deny: null }
}

export async function GET() {
  try {
    const { user, sb, deny } = await requireAffiliate()
    if (deny) return deny
    const { data, error } = await sb!.from('profiles').select(COLS).eq('id', user!.id).maybeSingle()
    if (error) return isNotReady(error) ? notReady() : NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json(shape(data))
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const { user, sb, deny } = await requireAffiliate()
    if (deny) return deny

    const body = await request.json().catch(() => ({} as Record<string, unknown>))
    const { bank_name, bank_account, account_name } = body
    if (!bank_name || typeof bank_name !== 'string' || bank_name.trim().length < 2) return NextResponse.json({ error: 'Invalid bank name' }, { status: 400 })
    if (!bank_account || typeof bank_account !== 'string' || !/^\d{6,20}$/.test(bank_account.trim())) return NextResponse.json({ error: 'Invalid bank account number' }, { status: 400 })
    if (!account_name || typeof account_name !== 'string' || account_name.trim().length < 3) return NextResponse.json({ error: 'Account holder name is incomplete' }, { status: 400 })

    const next = { bank: bank_name.trim().slice(0, 80), account: bank_account.trim(), holder: account_name.trim().slice(0, 120) }

    // Nilai lama — untuk kesan perubahan (emel amaran hanya bila berubah, bukan setiap kali simpan).
    const { data: prev, error: prevErr } = await sb!.from('profiles').select(`${COLS}, email, full_name`).eq('id', user!.id).maybeSingle()
    if (prevErr) return isNotReady(prevErr) ? notReady() : NextResponse.json({ error: prevErr.message }, { status: 500 })
    const old = shape(prev)
    const changed = (old.bank_name ?? '').trim() !== next.bank
      || (old.bank_account ?? '').trim() !== next.account
      || (old.account_name ?? '').trim() !== next.holder

    const now = new Date().toISOString()
    const { data: saved, error: upErr } = await sb!.from('profiles').update({
      affiliate_bank_name: next.bank,
      affiliate_bank_account: next.account,
      affiliate_account_name: next.holder,
      affiliate_bank_updated_at: now,
    }).eq('id', user!.id).select(COLS).maybeSingle()
    if (upErr) return isNotReady(upErr) ? notReady() : NextResponse.json({ error: upErr.message }, { status: 500 })

    if (changed) {
      const email = (prev?.email as string | null) ?? user!.email ?? null
      if (email) sendAffiliateBankChangedEmail({ to: email, name: prev?.full_name ?? null, bankName: next.bank, last4: next.account.slice(-4) }).catch(() => {})
    }

    return NextResponse.json({ ok: true, changed, ...shape(saved ?? { affiliate_bank_name: next.bank, affiliate_bank_account: next.account, affiliate_account_name: next.holder, affiliate_bank_updated_at: now }) })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
