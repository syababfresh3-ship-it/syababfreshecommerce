export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { createAdminClient } from '@/lib/supabase/admin'
import { getAppSettings } from '@/lib/app-settings'
import { stampHeartbeat, stampHeartbeatError } from '@/lib/cron-heartbeat'
import { sendAffiliatePayoutScheduledEmail } from '@/lib/affiliate-email'
import { queueOpsAlert } from '@/lib/ops-alerts'
import { setAgentStatus } from '@/lib/office'
import { SHOP_ORIGIN } from '@/lib/kurma-host'

// Payout berjadual affiliate (migration 192). Jalankan SEKALI SEHARI (cron); hanya bertindak pada hari payout.
//
// Aliran: tetapan affiliate_auto_payout = 'on' DAN hari ini (Asia/Kuala_Lumpur) = affiliate_payout_day
// (0 Ahad … 6 Sabtu; lalai 1 = Isnin) → RPC affiliate_auto_payout_run(): SATU transaksi cipta permohonan
// pengeluaran 'pending' (admin_note 'Auto payout') untuk setiap affiliate layak (baki ≥ affiliate_min_withdraw,
// butiran bank tersimpan pada profil, tiada permohonan pending/approved) dan tolak baki. Admin masih buat
// pindahan bank secara manual & tandakan 'paid' di /admin/affiliates — ini hanya mengautomasikan "minta".
//
// Selepas itu: emel setiap affiliate (best-effort) + SATU amaran operasi ke grup staf (jenis 'affiliate',
// dedupe sehari). Idempotent — panggilan kedua pada hari yang sama tidak mencipta apa-apa (semua yang layak
// sudah ada permohonan terbuka). RPC belum wujud → heartbeat ralat + { ok:false, error:'rpc_missing' } (200, tiada amaran).
// Dilindungi CRON_SECRET (Bearer).

const JOB = 'affiliate-payout'
const KL_OFFSET_MS = 8 * 3600_000

function klToday(): { weekday: number; ymd: string } {
  const kl = new Date(Date.now() + KL_OFFSET_MS)
  return { weekday: kl.getUTCDay(), ymd: kl.toISOString().slice(0, 10) }
}
const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  const admin = createAdminClient()
  await setAgentStatus(admin, { agent: 'nurul', state: 'working', task: 'Payout berjadual affiliate' })
  const done = async (task: string) => setAgentStatus(admin, { agent: 'nurul', state: 'idle', task })
  try {
    const settings = await getAppSettings()
    const today = klToday()
    const minRaw = parseFloat(settings['affiliate_min_withdraw'] ?? '')
    const minWithdraw = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : 10

    if (settings['affiliate_auto_payout'] !== 'on') {
      await stampHeartbeat(admin, JOB)
      await done('Siap: payout berjadual affiliate (mati)')
      return Response.json({ ok: true, skipped: 'off' })
    }

    const dayRaw = parseInt(settings['affiliate_payout_day'] ?? '1', 10)
    const payoutDay = Number.isInteger(dayRaw) && dayRaw >= 0 && dayRaw <= 6 ? dayRaw : 1
    if (today.weekday !== payoutDay) {
      await stampHeartbeat(admin, JOB)
      await done('Siap: payout berjadual affiliate (bukan hari payout)')
      return Response.json({ ok: true, skipped: 'not_payout_day', today: today.weekday, payout_day: payoutDay })
    }

    const { data, error } = await admin.rpc('affiliate_auto_payout_run')
    if (error) {
      const msg = error.message ?? ''
      const missing = error.code === '42883' || error.code === 'PGRST202'
        || (/affiliate_auto_payout_run/i.test(msg) && /not exist|not find|schema cache/i.test(msg))
      if (missing) {
        await stampHeartbeatError(admin, JOB, new Error('rpc_missing: affiliate_auto_payout_run (migration 192)')).catch(() => {})
        await done('Gagal: payout berjadual affiliate (RPC belum wujud)')
        return Response.json({ ok: false, error: 'rpc_missing' }, { status: 200 })
      }
      throw error
    }
    const rows = (data ?? []) as { withdrawal_id: string; affiliate_id: string; amount: number | string }[]
    const total = Math.round(rows.reduce((t, r) => t + (Number(r.amount) || 0), 0) * 100) / 100

    // Emel setiap affiliate — best-effort; permohonan DB sudah komit. Bank dari profil (nilai sama yang RPC salin).
    let emailed = 0
    if (rows.length > 0) {
      const ids = Array.from(new Set(rows.map(r => r.affiliate_id)))
      const { data: profs } = await admin.from('profiles').select('id, full_name, email, affiliate_bank_name, affiliate_bank_account').in('id', ids)
      const byId = new Map((profs ?? []).map(p => [p.id as string, p]))
      for (const r of rows) {
        const p = byId.get(r.affiliate_id)
        if (!p?.email) continue
        const ok = await sendAffiliatePayoutScheduledEmail({
          to: p.email, name: p.full_name, amount: Number(r.amount),
          bankName: p.affiliate_bank_name ?? null, last4: String(p.affiliate_bank_account ?? '').slice(-4),
        })
        if (ok) emailed++
      }

      const n = rows.length
      const text = [
        '*Affiliate: weekly payout batch*',
        `${n} request${n === 1 ? '' : 's'} · ${rm(total)} total`,
        `Transfer each one and mark as paid: ${SHOP_ORIGIN}/admin/affiliates`,
      ].join('\n')
      await queueOpsAlert('affiliate', text, { dedupeKey: `auto-payout:${today.ymd}` }).catch(() => {})
    }

    await stampHeartbeat(admin, JOB)
    await done(`Siap: payout berjadual affiliate (${rows.length} permohonan)`)
    return Response.json({ ok: true, created: rows.length, total, emailed, min_withdraw: minWithdraw, day: today.ymd })
  } catch (err) {
    await stampHeartbeatError(admin, JOB, err).catch(() => {})
    await done('Gagal: payout berjadual affiliate')
    const msg = (err as Error)?.message ?? String(err)
    return Response.json({ ok: false, error: msg }, { status: 500 })
  }
}
