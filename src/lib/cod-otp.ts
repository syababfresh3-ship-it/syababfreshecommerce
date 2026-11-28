// ============================================================
// cod-otp — pengesahan nombor WhatsApp untuk pesanan COD (migration 173).
// Kod OTP: lib/support/otp (support_otps, HMAC terikat nombor, 5 min, 5 cubaan, had kadar).
// Hantar: templat kategori AUTHENTICATION di WhatsApp Official (body {{1}} = kod + butang "Copy code").
// Fallback bila templat belum diluluskan / gagal: teks melalui gateway (lib/murpati) supaya ujian boleh jalan —
// dicatat `via` supaya admin nampak. Nombor sah diingati cod_otp_valid_days hari (lalai 30).
// ============================================================
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendWhatsApp } from '@/lib/murpati'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export const COD_OTP_KEYS = ['cod_otp_enabled', 'cod_otp_lp_enabled', 'cod_otp_template', 'cod_otp_lang', 'cod_otp_valid_days', 'cod_otp_fallback_gateway'] as const
/** enabled = checkout kedai; lpEnabled = LP (/api/lp/[slug]/order) — suis berasingan supaya boleh dihidupkan berperingkat. */
export interface CodOtpConfig { enabled: boolean; lpEnabled: boolean; template: string; lang: string; validDays: number; fallbackGateway: boolean }
export const COD_OTP_DEFAULTS: CodOtpConfig = { enabled: false, lpEnabled: false, template: 'syabab_otp', lang: 'ms', validDays: 30, fallbackGateway: true }
export type CodOtpScope = 'store' | 'lp'
export const codOtpOn = (cfg: CodOtpConfig, scope: CodOtpScope) => (scope === 'lp' ? cfg.lpEnabled : cfg.enabled)
const TEMPLATE_RE = /^[a-z0-9_]{1,512}$/
const LANG_RE = /^[a-z]{2}(_[A-Z]{2})?$/

export function parseCodOtpConfig(rows: { key: string; value: string | null }[] | null | undefined): CodOtpConfig {
  const m = new Map((rows ?? []).map(r => [r.key, r.value ?? '']))
  const days = Number(m.get('cod_otp_valid_days'))
  return {
    enabled: m.get('cod_otp_enabled') === 'on',
    lpEnabled: m.get('cod_otp_lp_enabled') === 'on',
    template: TEMPLATE_RE.test(m.get('cod_otp_template') ?? '') ? (m.get('cod_otp_template') as string) : COD_OTP_DEFAULTS.template,
    lang: LANG_RE.test(m.get('cod_otp_lang') ?? '') ? (m.get('cod_otp_lang') as string) : COD_OTP_DEFAULTS.lang,
    validDays: Number.isFinite(days) && days >= 1 && days <= 365 ? Math.floor(days) : COD_OTP_DEFAULTS.validDays,
    fallbackGateway: m.get('cod_otp_fallback_gateway') !== 'off',
  }
}

export async function getCodOtpConfig(sb: SB): Promise<CodOtpConfig> {
  const { data } = await sb.from('app_settings').select('key, value').in('key', [...COD_OTP_KEYS])
  return parseCodOtpConfig(data as { key: string; value: string | null }[] | null)
}

/** Nombor ini disahkan dalam tempoh sah? (jadual tiada → false, bukan ralat) */
export async function isCodVerified(sb: SB, phoneNorm: string, cfg: CodOtpConfig): Promise<boolean> {
  const { data, error } = await sb.from('cod_verified_phones').select('verified_at').eq('phone_norm', phoneNorm).maybeSingle()
  if (error || !data) return false
  return Date.now() - new Date(data.verified_at as string).getTime() < cfg.validDays * 86_400_000
}

export async function markCodVerified(sb: SB, phoneNorm: string, via: 'whatsapp' | 'gateway', ip: string | null): Promise<void> {
  const { error } = await sb.from('cod_verified_phones').upsert({ phone_norm: phoneNorm, verified_at: new Date().toISOString(), via, ip }, { onConflict: 'phone_norm' })
  if (error) throw new Error(error.message)
}

/** Hantar templat Authentication (Meta): body {{1}} = kod, butang URL index 0 = kod (Copy code). */
async function sendAuthTemplate(to: string, code: string, template: string, lang: string): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.WHATSAPP_TOKEN
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneId) return { ok: false, error: 'WhatsApp Official tidak dikonfigurasi' }
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to, type: 'template',
        template: {
          name: template, language: { code: lang },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
          ],
        },
      }),
    })
    const j = await res.json().catch(() => ({})) as { error?: { message?: string } }
    if (!res.ok || j.error) return { ok: false, error: j.error?.message || `HTTP ${res.status}` }
    return { ok: true }
  } catch (e) { return { ok: false, error: String(e) } }
}

/** Hantar kod: templat Official (bahasa tetapan → 'en') → fallback gateway teks (jika dibenarkan). */
export async function sendCodOtp(phoneNorm: string, code: string, cfg: CodOtpConfig): Promise<{ ok: boolean; via: 'whatsapp' | 'gateway' | null; error?: string }> {
  const first = await sendAuthTemplate(phoneNorm, code, cfg.template, cfg.lang)
  if (first.ok) return { ok: true, via: 'whatsapp' }
  let lastError = first.error
  if (cfg.lang !== 'en') {
    const second = await sendAuthTemplate(phoneNorm, code, cfg.template, 'en')
    if (second.ok) return { ok: true, via: 'whatsapp' }
    lastError = second.error
  }
  if (cfg.fallbackGateway) {
    const r = await sendWhatsApp(phoneNorm, `Kod pengesahan SyababFresh anda: ${code}\nSah 5 minit. Jangan kongsi kod ini.`).catch(() => ({ success: false })) as { success?: boolean }
    if (r?.success) return { ok: true, via: 'gateway', error: lastError }
  }
  return { ok: false, via: null, error: lastError }
}
