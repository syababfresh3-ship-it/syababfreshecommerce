import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import { createClient } from '@/lib/supabase/server'
import { AI_MODELS } from '@/lib/ai/models'
import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Allowlist kunci app_settings (Fasa 2 keselamatan, 20 Dis 2026). Dulu endpoint ini terima SEBARANG kunci kecuali
// affiliate_* → admin biasa (team sale) boleh tulis meta_pixel_id/gtm_id yang diselit ke skrip setiap page (JS jalan
// dalam pelayar super admin), tukar cod_otp_*/ops_alert_*/wa_report_group_jid, dsb. Kini:
//   • kunci tiada dalam senarai → 400 (kunci lain ada endpoint sendiri: marketing, delivery, whatsapp, ops-alerts...)
//   • tier 'admin'  → semua admin (kandungan operasi page yang dibuka untuk team sale: AI Chatbot CRM)
//   • tier 'super'  → super admin sahaja (wang, kawalan fraud/insentif, penghantaran & yuran, skrip tracking, affiliate)
//   • nilai disemak format/julat (ikut validasi UI pemanggil) → 400 jika salah.
// Pemanggil UI: admin/crm/ai/ai-client.tsx, admin/shipping/page.tsx, admin/promos/incentive-settings.tsx,
// admin/affiliates/affiliates-client.tsx. Tambah kunci baharu = tambah satu baris di SETTINGS di bawah.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

type Tier = 'admin' | 'super'
type Check = (v: string) => boolean
interface KeySpec { tier: Tier; check: Check }

const bool: Check = v => v === 'true' || v === 'false'
const onOff: Check = v => v === 'on' || v === 'off'
const oneOf = (...opts: string[]): Check => v => opts.includes(v)
const maxLen = (n: number): Check => v => v.length <= n
/** Nombor bukan negatif (tiada notasi e/hex) dalam julat [min, max]; `int` = integer sahaja. */
const num = (min: number, max: number, int = false): Check => v => {
  if (!(int ? /^\d{1,7}$/ : /^\d{1,7}(\.\d{1,6})?$/).test(v)) return false
  const n = Number(v)
  return Number.isFinite(n) && n >= min && n <= max
}
/** ID yang diselit ke skrip pixel (pixel-scripts.tsx) — format ketat; '' dibenarkan untuk kosongkan. */
const idOrEmpty = (re: RegExp): Check => v => v === '' || re.test(v)

const SETTINGS: Record<string, KeySpec> = {
  // ── AI Chatbot & auto follow-up (/admin/crm/ai — page team sale) ──────────────────────────────────────────
  ai_chatbot_enabled:         { tier: 'admin', check: bool },
  ai_chatbot_mode:            { tier: 'admin', check: oneOf('auto', 'faq', 'draft') },
  ai_chatbot_model:           { tier: 'admin', check: v => Object.prototype.hasOwnProperty.call(AI_MODELS, v) },
  ai_chatbot_knowledge:       { tier: 'admin', check: maxLen(100_000) },
  ai_chatbot_persona:         { tier: 'admin', check: maxLen(20_000) },
  auto_followup_enabled:      { tier: 'admin', check: bool },
  auto_followup_delay_hours:  { tier: 'admin', check: num(1, 23) },           // UI min 1 max 23 (tetingkap 24j WA)
  auto_followup_message:      { tier: 'admin', check: maxLen(4096) },         // had teks WhatsApp

  // ── Penghantaran (/admin/shipping) — ubah pilihan & yuran checkout → super ─────────────────────────────────
  pickup_enabled:             { tier: 'super', check: bool },
  dry_delivery_enabled:       { tier: 'super', check: bool },
  poslaju_packing_grams:      { tier: 'super', check: num(0, 5000, true) },
  cold_packing_grams:         { tier: 'super', check: num(0, 5000, true) },
  poslaju_max_kg:             { tier: 'super', check: num(0, 1000, true) },   // 0 = tiada had

  // ── Insentif (/admin/promos) — nilai voucher RM / ganjaran = wang & sasaran fraud akaun baharu → super ──────
  welcome_voucher_enabled:    { tier: 'super', check: bool },
  welcome_voucher_value:      { tier: 'super', check: num(1, 1000) },
  welcome_voucher_min:        { tier: 'super', check: num(0, 10000) },
  kad_setia_enabled:          { tier: 'super', check: bool },
  kad_setia_target:           { tier: 'super', check: num(2, 100, true) },
  kad_setia_reward:           { tier: 'super', check: num(1, 1000) },

  // ── Affiliate (/admin/affiliates, page super-only) — julat sama validasi UI ───────────────────────────────
  affiliate_hold_days:        { tier: 'super', check: num(0, 60, true) },
  affiliate_window_days:      { tier: 'super', check: num(1, 365, true) },
  affiliate_min_withdraw:     { tier: 'super', check: num(1, 10000) },
  affiliate_notify_wa:        { tier: 'super', check: onOff },
  affiliate_clawback_days:    { tier: 'super', check: num(0, 365, true) },
  affiliate_coupon_enabled:   { tier: 'super', check: onOff },
  affiliate_coupon_pct:       { tier: 'super', check: num(1, 50, true) },
  affiliate_coupon_min_order: { tier: 'super', check: num(0, 1000) },
  affiliate_auto_payout:      { tier: 'super', check: onOff },
  affiliate_payout_day:       { tier: 'super', check: v => /^[0-6]$/.test(v) },

  // ── Skrip tracking (diselit ke setiap page oleh pixel-scripts.tsx) — super + format ketat ─────────────────
  // UI semasa tulis melalui /api/admin/marketing; di sini hanya diterima dari super admin dengan format sah.
  meta_pixel_id:              { tier: 'super', check: idOrEmpty(/^\d{6,20}$/) },
  gtm_id:                     { tier: 'super', check: idOrEmpty(/^GTM-[A-Z0-9]{4,12}$/) },
  google_ads_id:              { tier: 'super', check: idOrEmpty(/^AW-\d{6,15}$/) },
  google_ads_label:           { tier: 'super', check: v => /^[A-Za-z0-9_-]{0,64}$/.test(v) },
  google_ads_lead_label:      { tier: 'super', check: v => /^[A-Za-z0-9_-]{0,64}$/.test(v) },
}

export async function PATCH(request: Request) {
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const supabase = createAdminClient()
    const { data: me } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    if (!me?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json().catch(() => null)
    const key: unknown = body?.key
    const rawValue: unknown = body?.value
    if (typeof key !== 'string' || !key || rawValue === undefined) {
      return NextResponse.json({ error: 'key dan value diperlukan' }, { status: 400 })
    }
    // hasOwn — elak kunci prototaip seperti '__proto__' / 'constructor' lepas semakan.
    const spec = Object.prototype.hasOwnProperty.call(SETTINGS, key) ? SETTINGS[key] : undefined
    if (!spec) return NextResponse.json({ error: 'Kunci tetapan tidak dibenarkan', code: 'KEY_NOT_ALLOWED' }, { status: 400 })

    // Kunci sensitif (wang, penghantaran, insentif, affiliate, skrip tracking) — super admin sahaja.
    if (spec.tier === 'super' && !(await isSuperAdminUser(supabase, user.id))) {
      return NextResponse.json({ error: 'Akses super admin diperlukan', code: 'SUPER_ADMIN_REQUIRED' }, { status: 403 })
    }

    // Hanya nilai skalar (UI hantar string); objek/array ditolak supaya tak tersimpan "[object Object]".
    if (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean') {
      return NextResponse.json({ error: 'Nilai tidak sah', code: 'INVALID_VALUE' }, { status: 400 })
    }
    const value = String(rawValue)
    if (!spec.check(value)) {
      return NextResponse.json({ error: `Nilai tidak sah untuk ${key}`, code: 'INVALID_VALUE' }, { status: 400 })
    }

    const { error } = await supabase
      .from('app_settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    revalidateTag('app-settings', 'default')
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
