// ============================================================
// wa-official-alerts — pemantauan WhatsApp OFFICIAL (Meta Cloud API) untuk pemilik. 25 Dis 2026, selepas akaun
// "Syabab Fresh ll" ditanda "restricted" (tahanan sementara kad gagal) tanpa sesiapa sedar & ralat hantar Inbox
// hilang begitu sahaja (tak disimpan).
//
// Tiga punca isyarat:
//   1) Hantar dari Inbox gagal (api/whatsapp/send) → baris wa_messages status 'failed' + ralat Meta; kod sistem
//      (bayaran 131042, akaun dikunci, token, had kadar) → amaran; kod sebelah pelanggan (luar tetingkap 24j,
//      nombor tak boleh dihantar) → tidak.
//   2) Peristiwa webhook Meta selain mesej (account_update, account_alerts, account_review_update,
//      phone_number_quality_update, template status/quality, phone_number_name_update, security) — app sudah
//      melanggan medan ini; dulu diabaikan webhook.
//   3) Tinjauan kesihatan setiap 15 min (cron ops-alerts): status/kualiti/boleh-hantar setiap nombor + semakan WABA.
// Saluran: emel ADMIN_EMAIL (sendAdminEmail) + WhatsApp Official ke super admin (lib/ops-official-alert, dari nombor
// lalai HQ). Dedup app_settings `wa_official_alert:<kunci>`; log peristiwa ke webhook_logs (source 'wa-official')
// untuk kad Admin › Tetapan WhatsApp.
// ============================================================
import { sendAdminEmail } from '@/lib/zeptomail'
import { sendOfficialAlert } from '@/lib/ops-official-alert'
import { klStamp } from '@/lib/ops-alerts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = any

const GRAPH = 'https://graph.facebook.com/v21.0'
const REPEAT_MS = 6 * 3600_000
const EVENT_REPEAT_MS = 30 * 60_000
const SIP_CODES = new Set([138024, 138025])   // panggilan SIP tidak dikonfigurasi — bukan isu mesej
const keyFor = (k: string) => `wa_official_alert:${k.replace(/[^A-Za-z0-9_:.-]/g, '')}`.slice(0, 120)
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

export type OfficialSeverity = 'info' | 'warn' | 'critical'
export interface OfficialIssue {
  /** Kunci dedup (cth `send:<phone_id>:131042`). */
  key: string
  title: string
  summary: string
  lines?: string[]
  action?: string
  severity?: OfficialSeverity
  repeatMs?: number
}

// ── Log peristiwa (webhook_logs, source 'wa-official') ────────────────────────
export async function logOfficialEvent(sb: SB, e: { eventType: string; reference?: string | null; status?: string | null; summary: string; raw?: unknown }): Promise<void> {
  try {
    await sb.from('webhook_logs').insert({
      source: 'wa-official', event_type: e.eventType.slice(0, 80), reference: (e.reference ?? '-').slice(0, 120),
      status: (e.status ?? '-').slice(0, 60), verified: true, raw: { summary: e.summary.slice(0, 600), data: e.raw ?? null },
    })
  } catch (err) { console.error('[wa-official-alerts] log gagal', err) }
}

export interface OfficialEventRow { at: string; eventType: string; reference: string; status: string; summary: string }
export async function recentOfficialEvents(sb: SB, limit = 8): Promise<OfficialEventRow[]> {
  const { data } = await sb.from('webhook_logs').select('created_at, event_type, reference, status, raw').eq('source', 'wa-official').order('created_at', { ascending: false }).limit(limit)
  return ((data ?? []) as { created_at: string; event_type: string; reference: string; status: string; raw: { summary?: string } | null }[])
    .map(r => ({ at: r.created_at, eventType: r.event_type, reference: r.reference, status: r.status, summary: r.raw?.summary ?? '' }))
}

// ── Hantar amaran (emel + WA Official) dengan dedup ──────────────────────────
export async function notifyOfficialIssue(sb: SB, issue: OfficialIssue): Promise<'sent' | 'skipped' | 'error'> {
  try {
    const k = keyFor(issue.key)
    const { data } = await sb.from('app_settings').select('value').eq('key', k).maybeSingle()
    const at = data?.value ? Date.parse(String(data.value)) : 0
    if (at && Date.now() - at < (issue.repeatMs ?? REPEAT_MS)) return 'skipped'
    await sb.from('app_settings').upsert({ key: k, value: new Date().toISOString() }, { onConflict: 'key' })

    const sev = issue.severity ?? 'warn'
    const badge = sev === 'critical' ? 'KRITIKAL' : sev === 'warn' ? 'AMARAN' : 'MAKLUMAN'
    const html = [
      `<p style="margin:0 0 8px"><b>[${badge}] ${esc(issue.title)}</b></p>`,
      `<p style="margin:0 0 8px">${esc(issue.summary)}</p>`,
      issue.lines?.length ? `<ul style="margin:0 0 8px;padding-left:18px">${issue.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '',
      issue.action ? `<p style="margin:0 0 8px"><b>Tindakan:</b> ${esc(issue.action)}</p>` : '',
      `<p style="margin:0 0 8px">Pautan: <a href="https://business.facebook.com/latest/whatsapp_manager/overview">WhatsApp Manager</a> · <a href="https://business.facebook.com/latest/billing_hub/accounts">Billing hub</a> · <a href="https://shop.syababfresh.my/admin/settings/whatsapp">Tetapan WhatsApp admin</a></p>`,
      `<p style="color:#6b7280;font-size:12px;margin:0">${esc(klStamp())} · pemantau WhatsApp Official SyababFresh</p>`,
    ].join('')
    await Promise.allSettled([
      sendAdminEmail({ subject: `[WhatsApp Official] ${issue.title}`, html }),
      sendOfficialAlert(sb, { perkara: `WhatsApp Official, ${issue.title}`, status: issue.summary, tindakan: issue.action ?? 'Semak emel admin untuk butiran.' }),
    ])
    return 'sent'
  } catch (e) {
    console.error('[wa-official-alerts] notify gagal', e)
    return 'error'
  }
}

// ── 1) Ralat hantar dari Inbox ───────────────────────────────────────────────
/** Kod yang berpunca dari pelanggan / kandungan — bukan isu akaun, tidak perlu amaran. */
const CUSTOMER_SIDE = new Set([
  100, 131047, 131026, 131021, 131030, 131051, 131052, 131053, 130472, 131008, 131009,
  132000, 132001, 132005, 132007, 132012, 132015, 132016, 132068, 132069,
])
export function metaErrorCode(error: string | null | undefined, code?: number | null): number | null {
  if (typeof code === 'number') return code
  const m = String(error ?? '').match(/\(#(\d{2,7})\)/) || String(error ?? '').match(/\b(1[23]\d{4}|190|368|10|200)\b/)
  return m ? Number(m[1]) : null
}
export function metaErrorAction(code: number | null): string {
  switch (code) {
    case 131042: return 'Masalah bayaran Meta (tahanan sementara kad gagal atau kad ditolak). Buka Meta Billing hub › Accounts › akaun WhatsApp ini, jadikan kad lain sebagai lalai dan tekan "Update payment method".'
    case 131031: case 368: return 'Akaun dikunci atau disekat Meta. Semak WhatsApp Manager › Account tools dan Business Support Home, kemudian failkan rayuan jika perlu.'
    case 131048: case 131056: case 131049: case 130429: case 80007: return 'Had kadar atau isyarat spam. Kurangkan blast, jarakkan penghantaran dan pastikan kualiti nombor kekal hijau.'
    case 190: case 10: case 200: case 131005: return 'Token akses atau kebenaran bermasalah. Jana token System User baharu di Meta Business, kemas kini WHATSAPP_TOKEN di Vercel dan redeploy.'
    case 133010: return 'Nombor belum didaftar pada Cloud API. Daftar semula nombor di WhatsApp Manager.'
    default: return 'Semak WhatsApp Manager dan cuba hantar semula. Jika berulang, hubungi sokongan Meta.'
  }
}
export function isCustomerSideError(code: number | null): boolean { return code !== null && CUSTOMER_SIDE.has(code) }

async function numberLabel(sb: SB, phoneNumberId: string | null | undefined): Promise<string> {
  if (!phoneNumberId) return 'nombor lalai'
  const { data } = await sb.from('wa_numbers').select('display_name').eq('phone_number_id', phoneNumberId).maybeSingle()
  return data?.display_name ? `${data.display_name} (${phoneNumberId})` : phoneNumberId
}

/** Dipanggil api/whatsapp/send bila Meta menolak. Pulang 'ignored' untuk kod sebelah pelanggan. */
export async function alertOfficialSendFailure(sb: SB, p: { phoneNumberId: string | null | undefined; error: string; code?: number | null }): Promise<'sent' | 'skipped' | 'ignored' | 'error'> {
  const code = metaErrorCode(p.error, p.code)
  if (isCustomerSideError(code)) return 'ignored'
  const who = await numberLabel(sb, p.phoneNumberId)
  await logOfficialEvent(sb, { eventType: 'send_failed', reference: p.phoneNumberId ?? 'default', status: code ? String(code) : 'ralat', summary: `${who}: ${p.error}` })
  const critical = code === 131042 || code === 131031 || code === 368 || code === 190
  return notifyOfficialIssue(sb, {
    key: `send:${p.phoneNumberId ?? 'default'}:${code ?? 'x'}`,
    title: `Inbox gagal hantar dari ${who}`,
    summary: `Meta menolak mesej dari Inbox CRM: ${p.error}`.slice(0, 400),
    action: metaErrorAction(code),
    severity: critical ? 'critical' : 'warn',
    repeatMs: critical ? 2 * 3600_000 : REPEAT_MS,
  })
}

// ── 2) Peristiwa webhook selain mesej ────────────────────────────────────────
type V = Record<string, unknown>
const s = (v: unknown) => (v == null ? '' : String(v))
export async function handleOfficialWebhookEvent(sb: SB, field: string, value: V, wabaId?: string | null): Promise<void> {
  const ref = wabaId ? `WABA ${wabaId}` : 'WABA'
  const notify = (p: { key: string; title: string; summary: string; lines?: string[]; action?: string; severity?: OfficialSeverity }) =>
    notifyOfficialIssue(sb, { ...p, repeatMs: EVENT_REPEAT_MS })
  try {
    switch (field) {
      case 'account_update': {
        const ev = s(value.event) || 'ACCOUNT_UPDATE'
        const restr = Array.isArray(value.restriction_info) ? (value.restriction_info as V[]).map(r => `${s(r.restriction_type)}${r.expiration ? ` (sehingga ${s(r.expiration)})` : ''}`) : []
        const ban = value.ban_info as V | undefined, vio = value.violation_info as V | undefined
        const lines = [
          ...restr.map(r => `Sekatan: ${r}`),
          ban ? `Status ban: ${s(ban.waba_ban_state)} ${s(ban.waba_ban_date)}` : '',
          vio ? `Pelanggaran: ${s(vio.violation_type)}` : '',
          value.phone_number ? `Nombor: ${s(value.phone_number)}` : '',
        ].filter(Boolean)
        const summary = `Meta hantar peristiwa akaun ${ev} untuk ${ref}.`
        await logOfficialEvent(sb, { eventType: `account_update:${ev}`, reference: wabaId, status: restr[0] ?? s(ban?.waba_ban_state) ?? '-', summary: [summary, ...lines].join(' '), raw: value })
        const critical = /RESTRICTION|DISABLED|VIOLATION|DELETED|BAN/i.test(ev) || restr.length > 0
        await notify({ key: `account_update:${wabaId}:${ev}`, title: `Akaun WhatsApp: ${ev.replace(/_/g, ' ').toLowerCase()}`, summary, lines,
          action: critical ? 'Buka WhatsApp Manager › Account tools › Account status. Jika sekatan berkaitan bayaran, kemas kini kad di Billing hub.' : 'Tiada tindakan segera. Semak jika perubahan ini tidak dijangka.',
          severity: critical ? 'critical' : 'info' })
        return
      }
      case 'account_alerts': {
        const summary = `${s(value.alert_type)} (${s(value.alert_severity)}, ${s(value.alert_status)}) pada ${s(value.entity_type)} ${s(value.entity_id)}: ${s(value.alert_description)}`.trim()
        await logOfficialEvent(sb, { eventType: `account_alerts:${s(value.alert_type)}`, reference: s(value.entity_id) || wabaId, status: s(value.alert_severity), summary, raw: value })
        await notify({ key: `account_alerts:${s(value.entity_id)}:${s(value.alert_type)}:${s(value.alert_status)}`, title: `Amaran akaun Meta: ${s(value.alert_type)}`, summary, severity: /critical|high/i.test(s(value.alert_severity)) ? 'critical' : 'warn', action: 'Buka WhatsApp Manager untuk butiran amaran.' })
        return
      }
      case 'account_review_update': {
        const d = s(value.decision)
        await logOfficialEvent(sb, { eventType: 'account_review_update', reference: wabaId, status: d, summary: `Semakan akaun ${ref}: ${d}`, raw: value })
        await notify({ key: `review:${wabaId}:${d}`, title: `Semakan akaun WhatsApp: ${d}`, summary: `Keputusan semakan akaun ${ref}: ${d}.`, severity: d === 'APPROVED' ? 'info' : 'critical', action: d === 'APPROVED' ? 'Tiada tindakan.' : 'Semak sebab di WhatsApp Manager dan failkan rayuan.' })
        return
      }
      case 'phone_number_quality_update': {
        const ev = s(value.event), num = s(value.display_phone_number)
        const summary = `Kualiti/had nombor ${num}: ${ev}${value.current_limit ? `, had semasa ${s(value.current_limit)}` : ''}${value.old_limit ? ` (sebelum ${s(value.old_limit)})` : ''}.`
        await logOfficialEvent(sb, { eventType: `quality:${ev}`, reference: num || wabaId, status: s(value.current_limit) || ev, summary, raw: value })
        const bad = /FLAGGED|DOWNGRADE/i.test(ev)
        await notify({ key: `quality:${num}:${ev}`, title: `Kualiti nombor ${num}: ${ev}`, summary, severity: bad ? 'critical' : 'info', action: bad ? 'Kualiti jatuh: hentikan blast sementara, semak templat yang dilapor pelanggan, hantar hanya kepada pelanggan yang beri kebenaran.' : 'Tiada tindakan.' })
        return
      }
      case 'message_template_status_update': {
        const ev = s(value.event), name = s(value.message_template_name), reason = s(value.reason)
        const summary = `Templat "${name}" (${s(value.message_template_language)}): ${ev}${reason && reason !== 'NONE' ? `, sebab ${reason}` : ''}.`
        await logOfficialEvent(sb, { eventType: `template:${ev}`, reference: name, status: reason || ev, summary, raw: value })
        if (/REJECTED|PAUSED|DISABLED|PENDING_DELETION|FLAGGED/i.test(ev)) {
          await notify({ key: `template:${name}:${ev}`, title: `Templat ${name}: ${ev}`, summary, severity: 'warn', action: 'Buka WhatsApp Manager › Message templates, baca sebab, sunting dan hantar semula untuk kelulusan.' })
        }
        return
      }
      case 'message_template_quality_update': {
        const name = s(value.message_template_name), prev = s(value.previous_quality_score), next = s(value.new_quality_score)
        const summary = `Kualiti templat "${name}": ${prev || '?'} → ${next}.`
        await logOfficialEvent(sb, { eventType: 'template_quality', reference: name, status: next, summary, raw: value })
        if (/RED|YELLOW/i.test(next)) await notify({ key: `tplq:${name}:${next}`, title: `Kualiti templat ${name} jatuh ke ${next}`, summary, severity: /RED/i.test(next) ? 'critical' : 'warn', action: 'Templat kualiti rendah boleh dijeda Meta. Kurangkan penghantaran templat ini dan semak kandungannya.' })
        return
      }
      case 'phone_number_name_update': {
        const d = s(value.decision), name = s(value.requested_verified_name)
        const summary = `Nama paparan "${name}" untuk ${s(value.display_phone_number)}: ${d}${value.rejection_reason ? `, sebab ${s(value.rejection_reason)}` : ''}.`
        await logOfficialEvent(sb, { eventType: `name:${d}`, reference: s(value.display_phone_number) || wabaId, status: d, summary, raw: value })
        if (!/APPROVED/i.test(d)) await notify({ key: `name:${name}:${d}`, title: `Nama paparan WhatsApp: ${d}`, summary, severity: 'warn', action: 'Semak garis panduan nama paparan Meta dan mohon semula.' })
        return
      }
      case 'security': {
        const ev = s(value.event)
        const summary = `Peristiwa keselamatan WhatsApp ${ref}: ${ev}${value.requester ? ` oleh ${s(value.requester)}` : ''}.`
        await logOfficialEvent(sb, { eventType: `security:${ev}`, reference: wabaId, status: ev, summary, raw: value })
        await notify({ key: `security:${wabaId}:${ev}`, title: `Keselamatan WhatsApp: ${ev}`, summary, severity: 'warn', action: 'Jika anda tidak membuat perubahan ini, tukar PIN dua langkah dan semak pengguna Business Manager segera.' })
        return
      }
      case 'calls': return
      default: {
        await logOfficialEvent(sb, { eventType: field, reference: wabaId, status: '-', summary: `Peristiwa ${field} diterima.`, raw: value })
      }
    }
  } catch (e) {
    console.error('[wa-official-alerts] webhook event gagal', field, e)
  }
}

// ── 3) Tinjauan kesihatan (cron) ─────────────────────────────────────────────
interface HealthState { state: 'ok' | 'bad'; problems: string[]; at: string; notified_at?: string }
const healthKey = (id: string) => `wa_official_health:${id}`

async function graph(path: string, token: string): Promise<V> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12_000)
  try { return await (await fetch(`${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal, cache: 'no-store' })).json() as V }
  catch (e) { return { error: { message: String(e) } } }
  finally { clearTimeout(t) }
}

/** Semak setiap nombor Official aktif; amaran bila berubah ke bermasalah, ulang 6 jam, satu notis pulih. */
export async function pollOfficialHealth(sb: SB): Promise<Record<string, { problems: string[]; alert?: string }>> {
  const out: Record<string, { problems: string[]; alert?: string }> = {}
  const { data: nums } = await sb.from('wa_numbers').select('phone_number_id, display_name, waba_id, token, is_active').eq('is_active', true).not('phone_number_id', 'like', 'gw:%')
  const now = new Date()
  for (const n of (nums ?? []) as { phone_number_id: string; display_name: string | null; waba_id: string | null; token: string | null }[]) {
    const token = n.token || process.env.WHATSAPP_TOKEN || ''
    if (!token) continue
    const problems: string[] = []
    const ph = await graph(`${n.phone_number_id}?fields=display_phone_number,verified_name,quality_rating,status,health_status`, token)
    const phErr = ph.error as V | undefined
    if (phErr) problems.push(`API nombor: ${s(phErr.message)}`.slice(0, 160))
    else {
      if (ph.status && ph.status !== 'CONNECTED') problems.push(`status nombor ${s(ph.status)}`)
      if (/RED|YELLOW/i.test(s(ph.quality_rating))) problems.push(`kualiti ${s(ph.quality_rating)}`)
      const hs = ph.health_status as V | undefined
      for (const e of (hs?.entities as V[] | undefined) ?? []) {
        const errs = ((e.errors as V[] | undefined) ?? []).filter(x => !SIP_CODES.has(Number(x.error_code)))
        if (e.can_send_message !== 'AVAILABLE' || errs.length) {
          problems.push(`${s(e.entity_type)} ${s(e.can_send_message)}${errs.length ? `: ${errs.map(x => `${s(x.error_code)} ${s(x.error_description)}`).join('; ')}` : ''}`.slice(0, 200))
        }
      }
    }
    if (n.waba_id) {
      const w = await graph(`${n.waba_id}?fields=account_review_status`, token)
      if (!w.error && w.account_review_status && w.account_review_status !== 'APPROVED') problems.push(`semakan WABA ${s(w.account_review_status)}`)
    }
    const label = `${n.display_name ?? 'Nombor'} ${s(ph.display_phone_number) || n.phone_number_id}`
    const { data: st } = await sb.from('app_settings').select('value').eq('key', healthKey(n.phone_number_id)).maybeSingle()
    let prev: HealthState | null = null
    try { prev = st?.value ? JSON.parse(String(st.value)) as HealthState : null } catch { prev = null }
    const state: HealthState['state'] = problems.length ? 'bad' : 'ok'
    const changed = !prev || prev.state !== state
    const repeatDue = prev?.state === 'bad' && state === 'bad' && (!prev.notified_at || now.getTime() - Date.parse(prev.notified_at) >= REPEAT_MS)
    out[n.phone_number_id] = { problems }
    if (state === 'ok' && (!prev || prev.state === 'ok')) {
      if (!prev) await sb.from('app_settings').upsert({ key: healthKey(n.phone_number_id), value: JSON.stringify({ state, problems, at: now.toISOString() }) }, { onConflict: 'key' })
      continue
    }
    if (!changed && !repeatDue) continue
    await logOfficialEvent(sb, { eventType: state === 'ok' ? 'health_recovered' : 'health_problem', reference: n.phone_number_id, status: state, summary: `${label}: ${state === 'ok' ? 'pulih' : problems.join(' | ')}` })
    const r = await notifyOfficialIssue(sb, {
      key: `health:${n.phone_number_id}:${state}`,
      title: state === 'ok' ? `${label} pulih` : `${label} bermasalah`,
      summary: state === 'ok' ? 'Semakan kesihatan Meta kembali normal: nombor bersambung dan boleh hantar.' : `Semakan kesihatan Meta menemui: ${problems.join('; ')}`.slice(0, 400),
      lines: state === 'ok' ? [] : problems,
      action: state === 'ok' ? 'Tiada tindakan.' : metaErrorAction(problems.some(p => /131042|payment|bayaran/i.test(p)) ? 131042 : null),
      severity: state === 'ok' ? 'info' : 'critical',
      repeatMs: 60_000,   // dedup sebenar diurus oleh keadaan di bawah (ubah / ulang 6 jam)
    })
    out[n.phone_number_id].alert = r
    await sb.from('app_settings').upsert({ key: healthKey(n.phone_number_id), value: JSON.stringify({ state, problems, at: changed ? now.toISOString() : (prev?.at ?? now.toISOString()), notified_at: now.toISOString() } satisfies HealthState) }, { onConflict: 'key' })
  }
  return out
}
