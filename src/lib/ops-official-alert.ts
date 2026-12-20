// ============================================================
// ops-official-alert — amaran sistem kritikal melalui WhatsApp OFFICIAL (Meta Cloud API) terus ke
// telefon staf. Dibina 20 Dis 2026 selepas Hijau & Kuning putus ~2 minggu tanpa disedari: amaran
// "gateway putus" dulu dihantar ke grup staf MELALUI gateway yang sama (mati) + emel yang tak dibaca.
//
// • Templat UTILITY `syabab_amaran_sistem` (ms, param NAMED: perkara, status, masa, tindakan) —
//   wajib kerana mesej mula oleh bisnes di luar tetingkap 24 jam. Jika templat belum diluluskan,
//   cuba teks bebas (berjaya hanya jika penerima mesej nombor Official dalam 24 jam lepas).
// • Penerima: app_settings `ops_official_phones` (maks 5). Kosong → telefon semua super admin.
// • Suis: `ops_official_enabled` ('off' = mati; lalai hidup).
// Server sahaja (guna WHATSAPP_TOKEN).
// ============================================================
import { sendTemplate, sendText, formatWaPhone } from '@/lib/whatsapp-cloud'
import { klStamp } from '@/lib/ops-alerts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = any

export const OFFICIAL_ALERT_TEMPLATE = 'syabab_amaran_sistem'
export const OFFICIAL_ALERT_LANG = 'ms'
export const OFFICIAL_ALERT_KEYS = ['ops_official_enabled', 'ops_official_phones'] as const
export const OFFICIAL_ALERT_MAX_PHONES = 5

const MY_MOBILE = /^601\d{8,9}$/

/** Senarai nombor dari teks bebas (koma / baris / ruang) → E.164 tanpa '+', nombor mudah alih MY sahaja, unik. */
export function parseAlertPhones(raw: string | null | undefined): string[] {
  const out: string[] = []
  for (const part of String(raw ?? '').split(/[\s,;]+/)) {
    if (!part.replace(/\D/g, '')) continue
    const p = formatWaPhone(part)
    if (MY_MOBILE.test(p) && !out.includes(p)) out.push(p)
  }
  return out.slice(0, OFFICIAL_ALERT_MAX_PHONES)
}

export const maskPhone = (p: string) => `${p.slice(0, 4)}…${p.slice(-4)}`

export interface OfficialAlertConfig {
  enabled: boolean
  /** Nilai tersimpan (mungkin kosong). */
  savedPhones: string[]
  /** Penerima sebenar: tersimpan, atau super admin bila kosong. */
  phones: string[]
  usingDefault: boolean
}

export async function superAdminPhones(sb: SB): Promise<string[]> {
  const { data } = await sb.from('profiles').select('phone').eq('is_super_admin', true).not('phone', 'is', null)
  return parseAlertPhones(((data ?? []) as { phone: string | null }[]).map(r => r.phone ?? '').join(','))
}

export async function getOfficialAlertConfig(sb: SB): Promise<OfficialAlertConfig> {
  const { data } = await sb.from('app_settings').select('key, value').in('key', [...OFFICIAL_ALERT_KEYS])
  const s = Object.fromEntries(((data ?? []) as { key: string; value: string }[]).map(r => [r.key, r.value]))
  const savedPhones = parseAlertPhones(s.ops_official_phones)
  const usingDefault = savedPhones.length === 0
  return {
    enabled: s.ops_official_enabled !== 'off',
    savedPhones,
    phones: usingDefault ? await superAdminPhones(sb) : savedPhones,
    usingDefault,
  }
}

/** Parameter templat WhatsApp: tiada baris baru / tab / ruang berganda, ada had panjang, tidak boleh kosong. */
const tplParam = (s: string, max = 300) => (String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max) || '-')

export interface OfficialAlertInput { perkara: string; status: string; tindakan: string; at?: Date | string }
export interface OfficialAlertResult {
  skipped?: 'disabled' | 'no_recipients'
  sent: number
  failed: number
  results: { phone: string; ok: boolean; via: 'template' | 'text' | null; error?: string }[]
}

/**
 * Hantar satu amaran kepada setiap penerima. Tidak pernah throw — ralat dipulangkan & di-log.
 * `force` = abaikan suis (butang ujian). `phones` = ganti senarai penerima.
 */
export async function sendOfficialAlert(sb: SB, a: OfficialAlertInput, opts: { force?: boolean; phones?: string[] } = {}): Promise<OfficialAlertResult> {
  try {
    const cfg = await getOfficialAlertConfig(sb)
    if (!cfg.enabled && !opts.force) return { skipped: 'disabled', sent: 0, failed: 0, results: [] }
    const phones = opts.phones ?? cfg.phones
    if (!phones.length) return { skipped: 'no_recipients', sent: 0, failed: 0, results: [] }

    const params = {
      perkara: tplParam(a.perkara, 120),
      status: tplParam(a.status, 200),
      masa: tplParam(klStamp(a.at ?? new Date()), 40),
      tindakan: tplParam(a.tindakan, 300),
    }
    const text = [`*Amaran sistem SyababFresh*`, params.perkara, `Status: ${params.status}`, `Masa: ${params.masa}`, `Tindakan: ${params.tindakan}`].join('\n')

    const results = await Promise.all(phones.map(async (phone) => {
      const t = await sendTemplate(phone, OFFICIAL_ALERT_TEMPLATE, OFFICIAL_ALERT_LANG, params)
      if (t.ok) return { phone: maskPhone(phone), ok: true, via: 'template' as const }
      // Templat belum diluluskan / ditolak → teks bebas (hanya sah dalam tetingkap 24 jam penerima).
      const x = await sendText(phone, text)
      if (x.ok) return { phone: maskPhone(phone), ok: true, via: 'text' as const }
      return { phone: maskPhone(phone), ok: false, via: null, error: `templat: ${t.error ?? '-'} | teks: ${x.error ?? '-'}`.slice(0, 300) }
    }))
    const failed = results.filter(r => !r.ok)
    if (failed.length) console.error('[ops-official-alert] gagal hantar:', JSON.stringify(failed))
    return { sent: results.length - failed.length, failed: failed.length, results }
  } catch (e) {
    console.error('[ops-official-alert] ralat:', e)
    return { sent: 0, failed: 0, results: [] }
  }
}

/** Status templat di Meta (untuk kad tetapan): APPROVED / PENDING / REJECTED / PAUSED / MISSING / UNKNOWN. */
export async function officialAlertTemplateStatus(): Promise<{ status: string; reason: string | null }> {
  const token = process.env.WHATSAPP_TOKEN, waba = process.env.WHATSAPP_WABA_ID
  if (!token || !waba) return { status: 'UNKNOWN', reason: 'WHATSAPP_TOKEN / WHATSAPP_WABA_ID tiada' }
  try {
    const url = `https://graph.facebook.com/v21.0/${waba}/message_templates?name=${OFFICIAL_ALERT_TEMPLATE}&fields=name,status,language,rejected_reason`
    const j = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).then(r => r.json())
    if (j?.error) return { status: 'UNKNOWN', reason: String(j.error.message ?? 'ralat Meta') }
    const t = ((j?.data ?? []) as { name: string; status: string; language: string; rejected_reason?: string }[])
      .find(x => x.name === OFFICIAL_ALERT_TEMPLATE && x.language === OFFICIAL_ALERT_LANG)
    if (!t) return { status: 'MISSING', reason: null }
    return { status: t.status, reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null }
  } catch (e) {
    return { status: 'UNKNOWN', reason: String(e) }
  }
}
