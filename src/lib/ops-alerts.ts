// ============================================================
// ops-alerts — amaran operasi ke kumpulan WhatsApp STAF melalui nombor gateway
// (dipasang 23 Nov 2026: Kuning → kumpulan "Wholesale PRICE").
//
// Saluran: baris wa_outbox dengan send_session_id (migration 164) → drainer
// /api/cron/wa-outbox-drain (≈5 min) hantar melalui session yang ditetapkan,
// bukan putaran MURPATI_SESSION_IDS. Pelanggan TIDAK terlibat — ini saluran dalaman.
//
// Jenis: cod (COD menunggu kelulusan) · payment (bayaran CHIP gagal/luput)
//        · cron (cron senyap) · stock (stok rendah) · stock_in (buah baru masuk, sheet Hermes) · wholesale (harga/stok borong, 29 Nov)
//        · stock_daily (ringkasan stok buah pagi, 3 Dis — lib/fruit-stock/report) · gateway (nombor gateway putus/log keluar, 3 Dis)
//        · affiliate (withdrawal affiliate menunggu >2 hari — cron 15 min, ulang 24 jam; & permohonan baharu dari laluan API, 17 Dis)
//        · wa_official (Meta Official gagal tracking/POD dari manage, 3 Dis). Tetapan di app_settings
//        (UI: /admin/settings/whatsapp → "Amaran operasi"):
//   ops_alert_enabled     on|off (lalai off)
//   ops_alert_session_id  sess_… (nombor gateway penghantar)
//   ops_alert_group_jid   1203…@g.us
//   ops_alert_group_name  label paparan sahaja
//   ops_alert_kinds       cod,payment,cron,stock
//   ops_alert_low_stock   ambang stok rendah (lalai 5)
//   ops_alert_stock_in_cost on|off — sertakan harga/kos belian dalam mesej buah baru masuk (lalai on)
//
// Dedup: ikut order (wa_outbox.source + order_id) atau kunci masa
// (app_settings `ops_alert_last:<jenis>:<kunci>`). Best-effort — TAK PERNAH
// gagalkan aliran pemanggil (order, webhook, cron).
// ============================================================
import { createAdminClient } from '@/lib/supabase/admin'
import { getAppSettings } from '@/lib/app-settings'
import { SHOP_ORIGIN } from '@/lib/kurma-host'

export type OpsAlertKind = 'cod' | 'payment' | 'cron' | 'stock' | 'stock_in' | 'wholesale' | 'stock_daily' | 'gateway' | 'wa_official'
  | 'affiliate'

export const OPS_ALERT_KINDS: { key: OpsAlertKind; label: string; desc: string }[] = [
  { key: 'cod', label: 'COD menunggu kelulusan', desc: 'Order COD (LP / pesanan pertama ahli) yang perlu diluluskan admin' },
  { key: 'payment', label: 'Bayaran gagal / luput', desc: 'Pembayaran CHIP dibatalkan atau tamat tempoh — order dibatalkan automatik' },
  { key: 'cron', label: 'Cron senyap', desc: 'Automasi berjadual tidak berjalan melebihi 3 kali selang jangkaan' },
  { key: 'stock', label: 'Stok rendah', desc: 'Produk aktif dengan stok pada atau di bawah ambang' },
  { key: 'stock_in', label: 'Buah baru masuk (sheet Hermes)', desc: 'Baris invois pembekal baharu dalam sheet Hermes, satu mesej setiap invois, disemak setiap 10 minit' },
  { key: 'wholesale', label: 'Harga & stok borong', desc: 'Bila admin hantar harga borong ke POS (buah dari sheet Hermes / kurma), buah borong baharu dicipta, atau produk borong ditanda Habis / Jual semula' },
  { key: 'stock_daily', label: 'Stok buah pagi (ringkasan harian)', desc: 'Setiap pagi 07:00: baki & cover setiap jenis buah, buah yang akan habis, keluar semalam ikut saluran, buah belum dikira — dari Admin › Stok Buah (migration 177)' },
  { key: 'gateway', label: 'Nombor WhatsApp gateway putus / log keluar', desc: 'Hijau / Kuning (wa.syababfresh.my) putus >5 min, dilog keluar oleh WhatsApp, atau pulih — dihantar melalui nombor gateway yang masih hidup (selain emel & push)' },
  { key: 'wa_official', label: 'WhatsApp Official gagal (tracking / POD)', desc: 'Mesej tracking/POD dari app manage ditolak Meta (cth 131042 isu bayaran) — disemak setiap 15 minit, ulang 6 jam' },
  { key: 'affiliate', label: 'Affiliate', desc: 'Withdrawal request waiting more than 2 days, and new withdrawal requests' },
]
const KIND_SET = new Set<string>(OPS_ALERT_KINDS.map(k => k.key))

export interface OpsAlertConfig {
  enabled: boolean
  sessionId: string
  groupJid: string
  groupName: string
  kinds: Set<OpsAlertKind>
  lowStock: number
  /** Sertakan harga/kos belian dalam mesej buah baru masuk (lalai ya). */
  stockInCost: boolean
}

export const OPS_ALERT_KEYS = ['ops_alert_enabled', 'ops_alert_session_id', 'ops_alert_group_jid', 'ops_alert_group_name', 'ops_alert_kinds', 'ops_alert_low_stock', 'ops_alert_stock_in_cost'] as const

export function parseOpsAlertConfig(s: Record<string, string | null | undefined>): OpsAlertConfig {
  const kinds = String(s.ops_alert_kinds ?? 'cod,payment,cron,stock').split(',').map(k => k.trim()).filter(k => KIND_SET.has(k)) as OpsAlertKind[]
  const low = parseInt(String(s.ops_alert_low_stock ?? ''), 10)
  return {
    enabled: s.ops_alert_enabled === 'on',
    sessionId: String(s.ops_alert_session_id ?? '').trim(),
    groupJid: String(s.ops_alert_group_jid ?? '').trim(),
    groupName: String(s.ops_alert_group_name ?? '').trim(),
    kinds: new Set(kinds),
    lowStock: Number.isFinite(low) && low >= 0 && low <= 1000 ? low : 5,
    stockInCost: s.ops_alert_stock_in_cost !== 'off',
  }
}

export async function getOpsAlertConfig(): Promise<OpsAlertConfig> {
  return parseOpsAlertConfig(await getAppSettings())
}

const isGroupJid = (v: string) => /^[0-9-]+@g\.us$/.test(v)
const isSession = (v: string) => /^[A-Za-z0-9_-]{4,80}$/.test(v)

export type OpsQueueResult = 'queued' | 'skipped' | 'disabled' | 'error'

/**
 * Baris gilir satu amaran ke kumpulan staf. Pulang 'disabled' bila tetapan mati/tak lengkap,
 * 'skipped' bila pendua (order sama / kunci dalam tempoh ulang), 'queued' bila masuk wa_outbox.
 */
export async function queueOpsAlert(
  kind: OpsAlertKind,
  text: string,
  opts: { orderId?: string | null; dedupeKey?: string | null; repeatMs?: number } = {},
): Promise<OpsQueueResult> {
  try {
    const cfg = await getOpsAlertConfig()
    if (!cfg.enabled || !cfg.kinds.has(kind) || !isGroupJid(cfg.groupJid) || !isSession(cfg.sessionId)) return 'disabled'
    const sb = createAdminClient()
    const source = `ops:${kind}`

    if (opts.orderId) {
      const { data: dup } = await sb.from('wa_outbox').select('id').eq('source', source).eq('order_id', opts.orderId).limit(1).maybeSingle()
      if (dup) return 'skipped'
    }
    const lastKey = opts.dedupeKey ? `ops_alert_last:${kind}:${opts.dedupeKey.replace(/[^A-Za-z0-9_:.-]/g, '')}`.slice(0, 120) : null
    if (lastKey) {
      const { data: last } = await sb.from('app_settings').select('value').eq('key', lastKey).maybeSingle()
      const at = last?.value ? new Date(String(last.value)).getTime() : 0
      if (at && Date.now() - at < (opts.repeatMs ?? 6 * 3600_000)) return 'skipped'
    }

    const { error } = await sb.from('wa_outbox').insert({
      phone: cfg.groupJid,
      message: text.slice(0, 3000),
      source,
      order_id: opts.orderId ?? null,
      send_session_id: cfg.sessionId,
      scheduled_at: new Date().toISOString(),
    })
    if (error) { console.error('[ops-alerts] gagal baris gilir:', error.message); return 'error' }
    if (lastKey) await sb.from('app_settings').upsert({ key: lastKey, value: new Date().toISOString() }, { onConflict: 'key' })
    return 'queued'
  } catch (e) {
    console.error('[ops-alerts] ralat:', e)
    return 'error'
  }
}

// ── Teks mesej (Melayu, tanpa emoji; *tebal* ialah format WhatsApp) ─────────

export const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
export function klStamp(d: Date | string | number = new Date()): string {
  return new Date(d).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
}
const adminUrl = (path: string) => `${SHOP_ORIGIN}${path}`
const PAY_LABEL: Record<string, string> = { cod: 'COD', fpx: 'FPX', ewallet: 'e-Wallet', bank_transfer: 'Bank transfer', card: 'Kad' }
const payLabel = (m?: string | null) => PAY_LABEL[String(m ?? '')] ?? String(m ?? '-')

export function opsCodText(o: {
  source: 'store' | 'lp'; title?: string | null; orderId: string; orderNumber: string | null
  name?: string | null; phone?: string | null; total: number; paymentMethod?: string | null
}): string {
  const where = o.source === 'lp' ? `LP: ${o.title || '-'}` : 'Kedai (pesanan pertama ahli)'
  const who = [o.name?.trim(), o.phone?.trim()].filter(Boolean).join(' · ') || '-'
  return [
    '*COD menunggu kelulusan*',
    where,
    `No. pesanan: ${o.orderNumber ?? '-'}`,
    `Pelanggan: ${who}`,
    `Jumlah: ${rm(o.total)} · ${payLabel(o.paymentMethod)}`,
    `Luluskan: ${adminUrl(o.source === 'lp' ? '/admin/orders/lp' : `/admin/orders/${o.orderId}`)}`,
    klStamp(),
  ].join('\n')
}

export function opsPaymentText(o: {
  source: 'store' | 'lp'; orderId: string; orderNumber: string | null; total: number
  paymentMethod?: string | null; name?: string | null; phone?: string | null; reason?: string | null
}): string {
  const who = [o.name?.trim(), o.phone?.trim()].filter(Boolean).join(' · ')
  return [
    '*Bayaran gagal / luput*',
    o.source === 'lp' ? 'LP' : 'Kedai',
    `No. pesanan: ${o.orderNumber ?? '-'} · ${rm(o.total)} · ${payLabel(o.paymentMethod)}`,
    who ? `Pelanggan: ${who}` : '',
    `Sebab: ${o.reason || 'purchase dibatalkan / tamat tempoh'}. Order dibatalkan automatik.`,
    `Semak: ${adminUrl(o.source === 'lp' ? '/admin/orders/lp' : `/admin/orders/${o.orderId}`)}`,
    klStamp(),
  ].filter(Boolean).join('\n')
}

export function opsCronText(jobs: { job: string; lastOkAt: string | null; expectedMinutes: number }[]): string {
  const lines = jobs.map(j => `- ${j.job}: terakhir OK ${j.lastOkAt ? klStamp(j.lastOkAt) : 'tiada rekod'} (jangkaan setiap ${j.expectedMinutes} min)`)
  return ['*Cron senyap*', ...lines, 'Semak cron-job.org / log Vercel (docs/cron-inventory.md).', adminUrl('/admin'), klStamp()].join('\n')
}

export function opsStockText(items: { name: string; stock: number }[], threshold: number, more = 0): string {
  const lines = items.map(p => `- ${p.name}: ${p.stock}`)
  if (more > 0) lines.push(`- …dan ${more} lagi`)
  return [`*Stok rendah (≤${threshold})*`, ...lines, adminUrl('/admin/inventory'), klStamp()].join('\n')
}

/** Nombor gateway putus / log keluar / pulih (lib/wa-gateway-alerts) — dihantar melalui nombor gateway yang masih hidup. */
export function opsGatewayText(o: { who: string; state: 'down' | 'logged_out' | 'unreachable' | 'ok'; reason?: string | null; since?: string | null }): string {
  const head = o.state === 'ok' ? `*WA gateway pulih: ${o.who}*` : o.state === 'logged_out' ? `*WA gateway LOG KELUAR: ${o.who}*` : o.state === 'unreachable' ? '*WA gateway tidak dapat dihubungi*' : `*WA gateway putus: ${o.who}*`
  const act = o.state === 'logged_out' ? 'Tindakan: buka https://wa.syababfresh.my → baris nombor itu → "Pasang semula" → imbas QR dengan telefon nombor itu. Semua e-resit, amaran & laporan melalui nombor ini tertangguh selagi belum dipasang.'
    : o.state === 'down' ? 'Tindakan: pastikan telefon nombor ini hidup & ada internet. Gateway cuba sambung sendiri; >30 min tekan "Sambung semula" di laman gateway.'
    : o.state === 'unreachable' ? 'Tindakan: semak VPS & servis syabab-wa-gateway.' : ''
  return [head, o.reason ? `Sebab: ${o.reason}` : '', o.since ? `Putus sejak: ${klStamp(o.since)}` : '', act, klStamp()].filter(Boolean).join('\n')
}

/** Mesej WhatsApp Official (Meta, app manage) gagal — tracking / POD. */
export function opsWaOfficialText(o: { failed2h: number; failed24h: number; byCode: { code: string; title: string; count: number }[]; autoOfficial: boolean; pending: number; lastFailedAt?: string | null }): string {
  const lines = o.byCode.slice(0, 5).map(c => `- ${c.code}${c.title ? ` — ${c.title}` : ''}: ${c.count} mesej`)
  const hint = o.byCode.some(c => c.code === '131042') ? 'Kod 131042 = isu bayaran akaun WhatsApp Business (Meta). Semak kaedah bayaran / had kredit di Meta Business Suite, kemudian tekan "Hantar semula gagal Meta" di manage › WA Outbox.' : 'Semak sebab di manage › WA Outbox (lajur Sampai?).'
  return [`*WhatsApp Official GAGAL — tracking/POD tak sampai ke pelanggan*`, `Gagal 2 jam terakhir: ${o.failed2h} · 24 jam: ${o.failed24h}${o.pending ? ` · menunggu: ${o.pending}` : ''}`, ...lines,
    o.autoOfficial ? '' : 'Auto WA Official: OFF (manage › WA Outbox)', hint, 'https://manage.syababfresh.my/wa-outbox', klStamp()].filter(Boolean).join('\n')
}

// ── Affiliate (17 Dis 2026) — guna queueOpsAlert('affiliate', text, opts) dari cron / laluan withdrawal ──

const enDay = (d: Date | string | number) => new Date(d).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short' })

/** Cron 15 min: permohonan withdrawal affiliate (pending/approved) menunggu > 2 hari — satu mesej ringkas, ulang 24 jam. */
export function opsAffiliateWithdrawalsText(o: { count: number; oldestAt: string | Date; total: number }): string {
  const n = Math.max(0, Math.floor(o.count))
  return [
    `*Affiliate: ${n} withdrawal request${n === 1 ? '' : 's'} waiting > 2 days*`,
    `Oldest ${enDay(o.oldestAt)} · total ${rm(o.total)}`,
    `Admin › Affiliates › Withdrawals: ${adminUrl('/admin/affiliates')}`,
    klStamp(),
  ].join('\n')
}

/** Laluan API withdrawal: permohonan baharu — panggil queueOpsAlert('affiliate', opsAffiliateNewWithdrawalText(...), { dedupeKey: withdrawalId }). */
export function opsAffiliateNewWithdrawalText(o: { amount: number; name?: string | null; phone?: string | null; bankName?: string | null; bankAccount?: string | null }): string {
  const who = [o.name?.trim(), o.phone?.trim()].filter(Boolean).join(' · ')
  const bank = [o.bankName?.trim(), o.bankAccount?.trim()].filter(Boolean).join(' ')
  return [
    '*Affiliate: new withdrawal request*',
    who ? `Affiliate: ${who}` : '',
    `Amount: ${rm(o.amount)}${bank ? ` · Bank: ${bank}` : ''}`,
    `Admin › Affiliates › Withdrawals: ${adminUrl('/admin/affiliates')}`,
    klStamp(),
  ].filter(Boolean).join('\n')
}
