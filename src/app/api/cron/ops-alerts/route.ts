export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stampHeartbeat, stampHeartbeatError } from '@/lib/cron-heartbeat'
import { getOpsAlertConfig, queueOpsAlert, opsCronText, opsStockText, opsWaOfficialText, opsAffiliateWithdrawalsText } from '@/lib/ops-alerts'
import { setAgentStatus } from '@/lib/office'
import { pollOfficialHealth } from '@/lib/wa-official-alerts'

// Pemeriksa amaran operasi (lib/ops-alerts) — Vercel cron setiap 15 min (vercel.json).
//  1) Cron senyap: peraturan sama dengan dashboard admin & laporan harian (senyap > 3× selang
//     jangkaan); satu mesej untuk semua job yang baru/masih senyap, ulang setiap 6 jam per job.
//  2) Stok rendah: produk aktif (batch belum luput + variant aktif) ≤ ambang; ulang 24 jam per produk.
//  3) WhatsApp Official gagal (3 Dis 2026): tanya app manage GET /api/sync/wa-health (x-sync-secret) — mesej tracking/POD yang Meta
//     tolak (deliveryState failed, cth 131042 isu bayaran) ≥ 3 dalam 2 jam atau ≥ 10 dalam 24 jam → satu mesej, ulang 6 jam.
//  4) Affiliate (17 Dis 2026): affiliate_withdrawals status pending/approved dengan requested_at > 48 jam lalu → satu mesej
//     ringkas (bilangan, tertua, jumlah), ulang 24 jam (kunci ops_alert_last:affiliate:withdrawals:aging). Permohonan baharu
//     dihantar terus dari laluan API withdrawal (queueOpsAlert('affiliate', …)), bukan di sini.
// COD menunggu kelulusan & bayaran gagal dihantar terus dari laluan order/webhook, bukan di sini.
// Dilindungi CRON_SECRET (Bearer). Idempoten.
const JOB = 'ops-alerts'
const CRON_REPEAT_MS = 6 * 3600_000
const STOCK_REPEAT_MS = 24 * 3600_000
const AFFILIATE_AGE_MS = 48 * 3600_000
const AFFILIATE_REPEAT_MS = 24 * 3600_000
const MAX_LINES = 15

type Heartbeat = { job: string; last_ok_at: string | null; expected_minutes: number }

async function lastAlertMap(admin: ReturnType<typeof createAdminClient>, keys: string[]): Promise<Map<string, number>> {
  if (!keys.length) return new Map()
  const { data } = await admin.from('app_settings').select('key, value').in('key', keys)
  return new Map(((data ?? []) as { key: string; value: string }[]).map(r => [r.key, new Date(r.value).getTime() || 0]))
}

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  const admin = createAdminClient()
  // Pejabat AI: Nurul sedang menjalankan tugasan ini (lib/office) — best-effort.
  await setAgentStatus(admin, { agent: 'nurul', state: 'working', task: 'Amaran operasi: semak cron senyap & stok rendah' })
  // Seed baris heartbeat dengan selang 15 min (stampHeartbeat tidak mengubah expected_minutes).
  await admin.from('cron_heartbeats').upsert({ job: JOB, expected_minutes: 15 }, { onConflict: 'job', ignoreDuplicates: true })

  try {
    const cfg = await getOpsAlertConfig()
    const out = { enabled: cfg.enabled, cronJobs: [] as string[], stockItems: [] as string[], stockTotal: 0 }
    if (!cfg.enabled) {
      await stampHeartbeat(admin, JOB)
    await setAgentStatus(admin, { agent: 'nurul', state: 'idle', task: 'Siap: Amaran operasi: semak cron senyap & stok rendah' })
      return NextResponse.json({ ok: true, ...out })
    }
    const now = Date.now()
    const stampedNow = new Date(now).toISOString()

    // ── 1) Cron senyap ──
    if (cfg.kinds.has('cron')) {
      const { data: hb } = await admin.from('cron_heartbeats').select('job, last_ok_at, expected_minutes')
      const stale = ((hb ?? []) as Heartbeat[])
        .filter(h => h.job !== JOB)
        .filter(h => !h.last_ok_at || now - new Date(h.last_ok_at).getTime() > h.expected_minutes * 3 * 60_000)
        .sort((a, b) => a.job.localeCompare(b.job))
      if (stale.length) {
        const keyOf = (job: string) => `ops_alert_last:cron:${job}`
        const last = await lastAlertMap(admin, stale.map(h => keyOf(h.job)))
        const fresh = stale.filter(h => now - (last.get(keyOf(h.job)) ?? 0) >= CRON_REPEAT_MS)
        if (fresh.length) {
          const r = await queueOpsAlert('cron', opsCronText(fresh.map(h => ({ job: h.job, lastOkAt: h.last_ok_at, expectedMinutes: h.expected_minutes }))))
          if (r === 'queued') {
            await admin.from('app_settings').upsert(fresh.map(h => ({ key: keyOf(h.job), value: stampedNow })), { onConflict: 'key' })
            out.cronJobs = fresh.map(h => h.job)
          }
        }
      }
    }

    // ── 2) Stok rendah (kiraan sama dengan lib/daily-summary) ──
    if (cfg.kinds.has('stock')) {
      const [products, stock, variants] = await Promise.all([
        admin.from('products').select('id, name').eq('is_active', true),
        admin.from('product_stock').select('product_id, available_stock'),
        admin.from('product_variants').select('product_id, stock').eq('is_active', true),
      ])
      const batch = new Map<string, number>()
      for (const r of (stock.data ?? []) as { product_id: string; available_stock: number }[]) batch.set(r.product_id, Number(r.available_stock) || 0)
      const vs = new Map<string, number>()
      for (const r of (variants.data ?? []) as { product_id: string; stock: number }[]) vs.set(r.product_id, (vs.get(r.product_id) ?? 0) + (Number(r.stock) || 0))
      const low = ((products.data ?? []) as { id: string; name: string }[])
        .map(p => ({ id: p.id, name: p.name, stock: (batch.get(p.id) ?? 0) + (vs.get(p.id) ?? 0) }))
        .filter(p => p.stock <= cfg.lowStock)
        .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name))
      if (low.length) {
        const keyOf = (id: string) => `ops_alert_last:stock:${id}`
        const last = await lastAlertMap(admin, low.map(p => keyOf(p.id)))
        const fresh = low.filter(p => now - (last.get(keyOf(p.id)) ?? 0) >= STOCK_REPEAT_MS)
        if (fresh.length) {
          const shown = fresh.slice(0, MAX_LINES)
          const r = await queueOpsAlert('stock', opsStockText(shown, cfg.lowStock, fresh.length - shown.length))
          if (r === 'queued') {
            await admin.from('app_settings').upsert(fresh.map(p => ({ key: keyOf(p.id), value: stampedNow })), { onConflict: 'key' })
            out.stockItems = shown.map(p => p.name)
            out.stockTotal = fresh.length
          }
        }
      }
    }

    // ── 3) WhatsApp Official gagal (manage) ──
    if (cfg.kinds.has('wa_official')) {
      try {
        const h = await fetchManageWaHealth()
        if (h && (h.failed2h >= 3 || h.failed24h >= 10)) {
          const topCode = h.byCode[0]?.code ?? 'x'
          const r = await queueOpsAlert('wa_official', opsWaOfficialText(h), { dedupeKey: `code:${topCode}`, repeatMs: CRON_REPEAT_MS })
          Object.assign(out, { waOfficial: { failed2h: h.failed2h, failed24h: h.failed24h, alert: r } })
        } else if (h) Object.assign(out, { waOfficial: { failed2h: h.failed2h, failed24h: h.failed24h } })
      } catch (e) { console.error('[ops-alerts] wa-health manage gagal', e instanceof Error ? e.message : e) }
    }

    // ── 3b) Kesihatan WhatsApp Official (API Meta: status, kualiti, boleh hantar, semakan WABA) → emel + WA pemilik ──
    try { Object.assign(out, { waOfficialHealth: await pollOfficialHealth(admin) }) }
    catch (e) { console.error('[ops-alerts] tinjauan kesihatan WA Official gagal', e instanceof Error ? e.message : e) }

    // ── 4) Affiliate: permohonan withdrawal menunggu > 2 hari (jadual affiliate_withdrawals, lajur requested_at) ──
    if (cfg.kinds.has('affiliate')) {
      try {
        const cutoff = new Date(now - AFFILIATE_AGE_MS).toISOString()
        const { data: wds, error } = await admin.from('affiliate_withdrawals')
          .select('id, amount, requested_at')
          .in('status', ['pending', 'approved'])
          .lt('requested_at', cutoff)
          .order('requested_at', { ascending: true })
        if (error) {
          console.error('[ops-alerts] affiliate_withdrawals gagal', error.message)
        } else {
          const rows = (wds ?? []) as { id: string; amount: number | string; requested_at: string }[]
          if (rows.length) {
            const total = rows.reduce((sum, w) => sum + (Number(w.amount) || 0), 0)
            const r = await queueOpsAlert('affiliate', opsAffiliateWithdrawalsText({ count: rows.length, oldestAt: rows[0].requested_at, total }), { dedupeKey: 'withdrawals:aging', repeatMs: AFFILIATE_REPEAT_MS })
            Object.assign(out, { affiliate: { aging: rows.length, total, alert: r } })
          } else Object.assign(out, { affiliate: { aging: 0 } })
        }
      } catch (e) { console.error('[ops-alerts] affiliate withdrawals gagal', e instanceof Error ? e.message : e) }
    }

    await stampHeartbeat(admin, JOB)
    await setAgentStatus(admin, { agent: 'nurul', state: 'idle', task: 'Siap: Amaran operasi: semak cron senyap & stok rendah' })
    return NextResponse.json({ ok: true, ...out })
  } catch (e) {
    await stampHeartbeatError(admin, JOB, e)
    await setAgentStatus(admin, { agent: 'nurul', state: 'idle', task: 'Gagal: Amaran operasi: semak cron senyap & stok rendah' })
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 })
  }
}

/** GET manage /api/sync/wa-health (x-sync-secret) — null bila tidak dikonfigurasi / gagal. */
async function fetchManageWaHealth(): Promise<{ failed2h: number; failed24h: number; pending: number; autoOfficial: boolean; byCode: { code: string; title: string; count: number }[]; lastFailedAt: string | null } | null> {
  const secret = process.env.SYNC_SECRET ?? ''
  if (!secret) return null
  const base = (process.env.OPS_APP_URL ?? 'https://manage.syababfresh.my').replace(/\/$/, '')
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15_000)
  try {
    const res = await fetch(`${base}/api/sync/wa-health`, { headers: { 'x-sync-secret': secret }, signal: ctl.signal, cache: 'no-store' })
    if (!res.ok) return null
    const j = await res.json() as { ok?: boolean; failed2h?: number; failed24h?: number; pending?: number; autoOfficial?: boolean; byCode?: { code: string; title: string; count: number }[]; lastFailedAt?: string | null }
    if (!j.ok) return null
    return { failed2h: j.failed2h ?? 0, failed24h: j.failed24h ?? 0, pending: j.pending ?? 0, autoOfficial: !!j.autoOfficial, byCode: j.byCode ?? [], lastFailedAt: j.lastFailedAt ?? null }
  } finally { clearTimeout(t) }
}
