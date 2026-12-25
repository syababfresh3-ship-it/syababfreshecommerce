'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ShieldAlert, Loader2, Save, Send, RefreshCw } from 'lucide-react'

// Kad "Amaran sistem melalui WhatsApp Official" — saluran yang TIDAK bergantung pada gateway
// (Hijau/Kuning). Dibina 20 Dis 2026 selepas kedua-dua nombor gateway putus ~2 minggu tanpa disedari.
// API: /api/admin/ops-alerts/official (GET · PATCH simpan · POST ujian).

interface OfficialEvent { at: string; eventType: string; reference: string; status: string; summary: string }
interface Loaded {
  email: string | null
  events: OfficialEvent[]
  enabled: boolean
  phones: string
  recipients: string[]
  usingDefault: boolean
  defaultCount: number
  template: { name: string; status: string; reason: string | null }
}

const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 bg-white'

const TEMPLATE_LABEL: Record<string, string> = {
  APPROVED: 'Diluluskan Meta',
  PENDING: 'Menunggu kelulusan Meta',
  IN_APPEAL: 'Dalam rayuan',
  REJECTED: 'Ditolak Meta',
  PAUSED: 'Dijeda Meta',
  DISABLED: 'Dinyahaktif Meta',
  MISSING: 'Belum dicipta',
  UNKNOWN: 'Tidak dapat disemak',
}

export function OfficialAlertCard() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [data, setData] = useState<Loaded | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [phones, setPhones] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/ops-alerts/official', { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`)
    return j as Loaded
  }, [])
  const apply = (d: Loaded) => { setData(d); setEnabled(d.enabled); setPhones(d.phones) }
  const reload = () => load().then(apply).catch(e => toast.error(`Gagal muat amaran Official: ${e.message}`))

  useEffect(() => {
    load()
      .then(d => { setData(d); setEnabled(d.enabled); setPhones(d.phones) })
      .catch(e => toast.error(`Gagal muat amaran Official: ${e.message}`))
      .finally(() => setLoading(false))
  }, [load])

  async function save() {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/ops-alerts/official', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, phones }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error || 'Gagal simpan'); return }
      toast.success('Tetapan amaran Official disimpan')
      await reload()
    } finally { setSaving(false) }
  }

  async function sendTest() {
    setTesting(true)
    try {
      const res = await fetch('/api/admin/ops-alerts/official', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test' }),
      })
      const j = await res.json().catch(() => ({})) as { error?: string; sent?: number; failed?: number; results?: { phone: string; ok: boolean; via: string | null; error?: string }[] }
      if (j.error) { toast.error(j.error); return }
      const viaText = (j.results ?? []).some(r => r.via === 'text')
      if (j.failed) {
        toast.error(`Dihantar ${j.sent ?? 0}, gagal ${j.failed}. ${(j.results ?? []).find(r => !r.ok)?.error ?? ''}`.slice(0, 220))
      } else {
        toast.success(`Mesej ujian dihantar ke ${j.sent} nombor${viaText ? ' (teks biasa, templat belum diluluskan)' : ''}`)
      }
    } finally { setTesting(false) }
  }

  const tpl = data?.template
  const tplOk = tpl?.status === 'APPROVED'

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-gray-900 flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-gray-500" />Amaran sistem melalui WhatsApp Official</p>
          <p className="text-xs text-gray-400 mt-0.5">
            Amaran dihantar terus ke telefon di bawah melalui nombor Official, dan ke emel admin{data?.email ? ` (${data.email})` : ''}.
            Meliputi: nombor gateway putus atau dilog keluar; akaun WhatsApp Official disekat, amaran Meta, kualiti nombor jatuh,
            templat ditolak, isu keselamatan; dan Inbox gagal hantar kerana isu akaun (bayaran, token, had). Diulang setiap 6 jam selagi belum selesai.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => setEnabled(v => !v)}
          disabled={loading}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${enabled ? 'bg-gray-800' : 'bg-gray-200'} disabled:opacity-50`}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-gray-400 mt-4 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Memuatkan…</p>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-gray-600">Nombor penerima</label>
            <input
              className={`${inputCls} mt-1`}
              value={phones}
              onChange={e => setPhones(e.target.value)}
              placeholder="Kosongkan untuk guna telefon semua super admin"
              inputMode="tel"
            />
            <p className="text-[11px] text-gray-400 mt-1">
              Maksimum 5 nombor, pisahkan dengan koma.{' '}
              {data?.usingDefault
                ? `Sekarang guna telefon super admin: ${data.recipients.length ? data.recipients.join(', ') : 'tiada nombor pada profil'}.`
                : `Penerima sekarang: ${data?.recipients.join(', ') || '-'}.`}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 px-3 py-2.5 text-xs text-gray-600 flex items-start justify-between gap-3">
            <span>
              Templat <span className="font-mono">{tpl?.name}</span>:{' '}
              <span className={`font-semibold ${tplOk ? 'text-gray-900' : 'text-gray-700'}`}>{TEMPLATE_LABEL[tpl?.status ?? 'UNKNOWN'] ?? tpl?.status}</span>
              {tpl?.reason && <span className="block text-[11px] text-gray-500 mt-0.5">Sebab: {tpl.reason}</span>}
              {!tplOk && (
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  Sementara templat belum diluluskan, sistem cuba hantar teks biasa. Teks biasa hanya sampai kalau penerima ada mesej nombor Official dalam 24 jam lepas.
                </span>
              )}
            </span>
            <button type="button" onClick={() => { setLoading(true); reload().finally(() => setLoading(false)) }}
              className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 inline-flex items-center gap-1 shrink-0">
              <RefreshCw className="h-3 w-3" />Semak
            </button>
          </div>

          {data && data.events.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-1.5">Peristiwa WhatsApp Official terkini</p>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                {data.events.map((e, i) => (
                  <li key={i} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-800 truncate">{e.eventType}</span>
                      <span className="text-gray-400 shrink-0">{new Date(e.at).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <p className="text-gray-600 mt-0.5 break-words">{e.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button onClick={save} disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white rounded-xl text-sm font-bold hover:bg-gray-800 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Simpan
            </button>
            <button onClick={sendTest} disabled={testing}
              className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-800 rounded-xl text-sm font-semibold hover:bg-gray-50 disabled:opacity-40">
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Uji hantar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
