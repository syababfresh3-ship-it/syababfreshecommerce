'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ShieldCheck, Send, Save } from 'lucide-react'

// Kad tetapan OTP COD (migration 173): hidup/mati, nama templat Authentication, bahasa, tempoh ingat, fallback gateway, ujian hantar.
interface Cfg { enabled: boolean; lpEnabled: boolean; template: string; lang: string; validDays: number; fallbackGateway: boolean }

export function CodOtpCard() {
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [verified30d, setVerified30d] = useState(0)
  const [official, setOfficial] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testPhone, setTestPhone] = useState('')
  const [testing, setTesting] = useState(false)

  useEffect(() => { fetch('/api/admin/cod-otp').then(r => r.json()).then(j => { if (j.config) setCfg(j.config); setVerified30d(j.verified30d ?? 0); setOfficial(j.official !== false) }).catch(() => toast.error('Gagal muat tetapan OTP COD')) }, [])

  const save = async () => {
    if (!cfg) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/cod-otp', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Gagal simpan')
      setCfg(j.config); toast.success('Tetapan OTP COD disimpan')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal') } finally { setSaving(false) }
  }
  const test = async () => {
    setTesting(true)
    try {
      const res = await fetch('/api/admin/cod-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: testPhone }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Gagal hantar', { duration: 8000 }); return }
      if (j.via === 'whatsapp') toast.success('Kod dihantar melalui templat WhatsApp Official')
      else toast.warning(`Templat gagal (${j.templateError ?? 'tidak diketahui'}) — kod dihantar melalui gateway sebagai fallback`, { duration: 10000 })
    } finally { setTesting(false) }
  }

  if (!cfg) return null
  const inp = 'h-10 px-3 rounded-lg border border-gray-300 text-sm bg-white'
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900 inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> OTP COD (checkout kedai)</h2>
          <p className="text-xs text-gray-500 mt-1">Pelanggan yang pilih Bayar Semasa Terima mesti sahkan nombor WhatsApp dengan kod 6 digit (templat Authentication nombor Official). Nombor sah diingati {cfg.validDays} hari. {verified30d} nombor disahkan dalam 30 hari.</p>
          {!official && <p className="text-xs text-amber-700 mt-1">WHATSAPP_PHONE_NUMBER_ID tidak ditetapkan — templat tidak boleh dihantar, hanya fallback gateway.</p>}
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          <label className="inline-flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={cfg.enabled} onChange={e => setCfg({ ...cfg, enabled: e.target.checked })} className="h-4 w-4 accent-gray-800" /> Checkout kedai</label>
          <label className="inline-flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={cfg.lpEnabled} onChange={e => setCfg({ ...cfg, lpEnabled: e.target.checked })} className="h-4 w-4 accent-gray-800" /> Landing page (LP)</label>
        </div>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block text-xs font-semibold text-gray-600">Nama templat<input value={cfg.template} onChange={e => setCfg({ ...cfg, template: e.target.value.trim() })} className={`${inp} w-full mt-1 font-mono`} placeholder="syabab_otp" /></label>
        <label className="block text-xs font-semibold text-gray-600">Bahasa templat<input value={cfg.lang} onChange={e => setCfg({ ...cfg, lang: e.target.value.trim() })} className={`${inp} w-full mt-1 font-mono`} placeholder="ms" /></label>
        <label className="block text-xs font-semibold text-gray-600">Ingat nombor (hari)<input type="number" min={1} max={365} value={cfg.validDays} onChange={e => setCfg({ ...cfg, validDays: Number(e.target.value) })} className={`${inp} w-full mt-1`} /></label>
      </div>
      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.fallbackGateway} onChange={e => setCfg({ ...cfg, fallbackGateway: e.target.checked })} className="h-4 w-4 accent-gray-800" /> Fallback ke gateway (nombor tidak rasmi) bila templat gagal — matikan selepas templat diluluskan</label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-50"><Save className="h-4 w-4" /> {saving ? 'Menyimpan…' : 'Simpan'}</button>
        <input value={testPhone} onChange={e => setTestPhone(e.target.value)} placeholder="Nombor ujian (cth 0123456789)" className={`${inp} w-56`} />
        <button type="button" onClick={test} disabled={testing || !testPhone} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg border border-gray-300 text-sm font-semibold bg-white disabled:opacity-50"><Send className="h-4 w-4" /> {testing ? 'Menghantar…' : 'Hantar ujian'}</button>
      </div>
      <p className="text-xs text-gray-400">Templat dicipta di WhatsApp Manager (docs/wa-template-otp.md). Jika templat belum diluluskan, ujian menunjukkan ralat Meta dan kod sampai melalui gateway.</p>
    </section>
  )
}
