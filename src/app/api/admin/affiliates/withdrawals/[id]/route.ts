import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import { sendAffiliateWithdrawalEmail } from '@/lib/affiliate-email'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { sendWhatsApp } from '@/lib/murpati'
import { getAppSettings } from '@/lib/app-settings'

// PATCH /api/admin/affiliates/withdrawals/[id] — approved / rejected / paid.
// Migration 165: peralihan dikuatkuasakan dalam DB (RPC affiliate_withdrawal_set_status):
//   pending → approved | rejected | paid;  approved → paid | rejected;  paid/rejected muktamad.
// Baki ditolak masa permohonan; 'rejected' pulangkan baki (dalam transaksi yang sama).
// Dulu: rejected → paid dibenarkan (bayar duit yang sudah dipulangkan ke baki).

const RPC_ERR: Record<string, string> = {
  not_found:      'Permintaan tidak dijumpai',
  final:          'Permintaan ini sudah muktamad (dibayar/ditolak)',
  bad_status:     'Invalid status',
  bad_transition: 'Peralihan status tidak dibenarkan',
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const supabase = createAdminClient()
    const { data: me } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    if (!me?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!(await isSuperAdminUser(supabase, user.id))) return NextResponse.json({ error: 'Akses super admin diperlukan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 })   // pakej stabil 17 Dis 2026

    const { status, admin_note } = await request.json()
    if (!['approved', 'rejected', 'paid'].includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
    }

    const { error } = await supabase.rpc('affiliate_withdrawal_set_status', {
      p_id: id, p_status: status, p_note: typeof admin_note === 'string' ? admin_note : null,
      p_by: user.id,   // processed_by (migration 190) — siapa lulus/bayar
    })
    if (error) {
      const key = Object.keys(RPC_ERR).find(k => (error.message ?? '').includes(k))
      return NextResponse.json({ error: key ? RPC_ERR[key] : error.message }, { status: key ? 400 : 500 })
    }

    // Maklum affiliate bila dibayar/ditolak — EMEL sentiasa (polisi: WA pelanggan hanya tracking, emel selebihnya;
    // pakej stabil 17 Dis 2026), WA hanya jika tetapan affiliate_notify_wa dihidupkan (lalai off). Best-effort.
    if (status === 'paid' || status === 'rejected') {
      const { data } = await supabase
        .from('affiliate_withdrawals')
        .select('amount, admin_note, affiliate:profiles!affiliate_withdrawals_affiliate_id_fkey(full_name, phone, email)')
        .eq('id', id).maybeSingle()
      type WdRow = { amount: number | string; admin_note: string | null; affiliate: { full_name: string | null; phone: string | null; email: string | null } | null }
      const wd = data as unknown as WdRow | null
      const amt = Number(wd?.amount ?? 0)
      if (wd?.affiliate?.email) {
        sendAffiliateWithdrawalEmail({ to: wd.affiliate.email, name: wd.affiliate.full_name, amount: amt, status, note: wd.admin_note }).catch(() => {})
      }
      const settings = await getAppSettings().catch(() => ({} as Record<string, string>))
      if (settings['affiliate_notify_wa'] === 'on' && wd?.affiliate?.phone) {
        const msg = status === 'paid'
          ? `Your commission withdrawal of RM${amt.toFixed(2)} has been paid to your bank account.`
          : `Your withdrawal request of RM${amt.toFixed(2)} could not be processed; the amount has been returned to your affiliate balance.${wd.admin_note ? `\nNote: ${wd.admin_note}` : ''}`
        sendWhatsApp(wd.affiliate.phone, msg).catch(() => {})
      }
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
