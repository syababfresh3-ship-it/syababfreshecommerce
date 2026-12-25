import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import {
  OFFICIAL_ALERT_TEMPLATE, OFFICIAL_ALERT_MAX_PHONES, getOfficialAlertConfig, maskPhone,
  officialAlertTemplateStatus, parseAlertPhones, sendOfficialAlert, superAdminPhones,
} from '@/lib/ops-official-alert'
import { recentOfficialEvents } from '@/lib/wa-official-alerts'

// Tetapan amaran sistem melalui WhatsApp Official (lib/ops-official-alert) — UI: /admin/settings/whatsapp.
// GET  : suis, nombor tersimpan, penerima sebenar (bertopeng), status templat di Meta
// PATCH: { enabled, phones } simpan app_settings ops_official_*
// POST : { action:'test' } hantar satu amaran ujian kepada penerima sebenar
// Super admin sahaja (prefix /api/admin/ops-alerts juga dikunci di proxy).

async function requireSuper() {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  return (await isSuperAdminUser(admin, user.id)) ? admin : null
}

export async function GET() {
  const admin = await requireSuper()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const [cfg, defaults, tpl, events] = await Promise.all([getOfficialAlertConfig(admin), superAdminPhones(admin), officialAlertTemplateStatus(), recentOfficialEvents(admin, 8)])
  const email = (process.env.ADMIN_EMAIL ?? '').trim()
  return NextResponse.json({
    email: email ? email.replace(/^(.{2})[^@]*(@.*)$/, '$1…$2') : null,
    events,
    enabled: cfg.enabled,
    phones: cfg.savedPhones.join(', '),
    recipients: cfg.phones.map(maskPhone),
    usingDefault: cfg.usingDefault,
    defaultCount: defaults.length,
    template: { name: OFFICIAL_ALERT_TEMPLATE, ...tpl },
  })
}

export async function PATCH(req: Request) {
  const admin = await requireSuper()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({})) as { enabled?: boolean; phones?: string }
  const raw = String(body.phones ?? '').slice(0, 500)
  const phones = parseAlertPhones(raw)
  const tokens = raw.split(/[\s,;]+/).filter(t => t.replace(/\D/g, ''))
  if (tokens.length > OFFICIAL_ALERT_MAX_PHONES) {
    return NextResponse.json({ error: `Maksimum ${OFFICIAL_ALERT_MAX_PHONES} nombor.` }, { status: 400 })
  }
  if (tokens.length !== phones.length) {
    return NextResponse.json({ error: 'Ada nombor yang tidak sah. Guna nombor telefon bimbit Malaysia, cth 0123456789.' }, { status: 400 })
  }
  const now = new Date().toISOString()
  const { error } = await admin.from('app_settings').upsert([
    { key: 'ops_official_enabled', value: body.enabled === false ? 'off' : 'on', updated_at: now },
    { key: 'ops_official_phones', value: phones.join(','), updated_at: now },
  ], { onConflict: 'key' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function POST(req: Request) {
  const admin = await requireSuper()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({})) as { action?: string }
  if (body.action !== 'test') return NextResponse.json({ error: 'Tindakan tidak dikenali' }, { status: 400 })
  const r = await sendOfficialAlert(admin, {
    perkara: 'ujian amaran sistem',
    status: 'mesej ujian dari Tetapan WhatsApp admin',
    tindakan: 'Tiada tindakan diperlukan. Ini mesej ujian.',
  }, { force: true })
  if (r.skipped === 'no_recipients') return NextResponse.json({ error: 'Tiada penerima. Masukkan nombor atau tambah telefon pada profil super admin.' }, { status: 400 })
  return NextResponse.json({ ok: r.failed === 0 && r.sent > 0, ...r }, { status: r.sent > 0 ? 200 : 502 })
}
