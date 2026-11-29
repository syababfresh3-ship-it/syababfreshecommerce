'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { MessageCircle, ShieldCheck, Loader2 } from 'lucide-react'
import { isValidPhone } from '@/lib/phone'

// Blok pengesahan nombor WhatsApp untuk COD (migration 173). Dipaparkan di bawah pilihan COD di checkout.
// Status: ciri mati → tiada paparan & dianggap sah; nombor sudah sah (30 hari) → tanda hijau; belum → hantar kod → masukkan 6 digit.
// onStatus(required, verified) → page kunci butang "Bayar Sekarang" bila required && !verified.
export function CodOtpBlock({ phone, onStatus, scope = 'store' }: { phone: string; onStatus: (required: boolean, verified: boolean) => void; scope?: 'store' | 'lp' }) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [verified, setVerified] = useState(false)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [blocked, setBlocked] = useState(false)   // senarai sekat COD (174)
  const validPhone = isValidPhone(phone)
  const lastChecked = useRef('')

  // Semak status bila nombor sah berubah (debounce 400ms)
  useEffect(() => {
    if (!validPhone) { onStatus(enabled === true, false); return }
    const key = phone.replace(/\D/g, '')
    if (key === lastChecked.current) return
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/checkout/cod-otp?phone=${encodeURIComponent(phone)}&scope=${scope}`)
        const j = await res.json().catch(() => ({}))
        lastChecked.current = key
        setEnabled(!!j.enabled); setVerified(!!j.verified); setBlocked(!!j.blocked); setSent(false); setCode('')
        onStatus(!!j.enabled || !!j.blocked, !!j.verified && !j.blocked)
      } catch { /* abaikan — server tetap kuat kuasa */ }
    }, 400)
    return () => clearTimeout(t)
  }, [phone, validPhone, enabled, onStatus, scope])

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  if (blocked) {
    return (
      <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[12px] text-red-900">
        <p className="font-bold">Bayar Semasa Terima tidak tersedia untuk nombor ini.</p>
        <p className="mt-1">Pesanan COD sebelum ini tidak diterima semasa penghantaran. Sila pilih bayaran online, atau hubungi kami jika ini satu kesilapan.</p>
      </div>
    )
  }
  if (enabled === false || enabled === null) return null

  const send = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/checkout/cod-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, scope }) })
      const j = await res.json().catch(() => ({}))
      if (res.status === 403 && j.code === 'COD_BLOCKED') { setBlocked(true); onStatus(true, false); return }
      if (!res.ok) { toast.error(j.error ?? 'Gagal hantar kod'); return }
      if (j.verified) { setVerified(true); onStatus(true, true); return }
      setSent(true); setCooldown(60); toast.success('Kod dihantar ke WhatsApp anda')
    } finally { setBusy(false) }
  }
  const verify = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/checkout/cod-otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, code }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Kod salah'); return }
      setVerified(true); onStatus(true, true); toast.success('Nombor WhatsApp disahkan')
    } finally { setBusy(false) }
  }

  if (verified) {
    return <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-bold text-green-700"><ShieldCheck className="h-4 w-4" /> Nombor WhatsApp disahkan untuk COD</p>
  }
  return (
    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
      <p className="text-[12px] font-bold text-amber-900 inline-flex items-center gap-1.5"><MessageCircle className="h-4 w-4" /> Sahkan nombor WhatsApp anda untuk COD</p>
      {!validPhone && <p className="text-[11px] text-amber-800">Isi nombor WhatsApp yang sah di atas dahulu.</p>}
      {validPhone && !sent && (
        <button type="button" disabled={busy} onClick={send} className="h-10 px-4 rounded-xl bg-gray-900 text-white text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} Hantar kod ke {phone}
        </button>
      )}
      {validPhone && sent && (
        <div className="flex items-center gap-2 flex-wrap">
          <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6 digit" className="h-10 w-28 px-3 rounded-xl border border-gray-300 text-[15px] font-black tracking-[0.3em] text-center" />
          <button type="button" disabled={busy || code.length !== 6} onClick={verify} className="h-10 px-4 rounded-xl bg-gray-900 text-white text-[12px] font-bold disabled:opacity-50">{busy ? 'Menyemak…' : 'Sahkan'}</button>
          <button type="button" disabled={busy || cooldown > 0} onClick={send} className="h-10 px-3 rounded-xl text-[12px] font-semibold text-gray-600 underline underline-offset-2 disabled:no-underline disabled:opacity-50">{cooldown > 0 ? `Hantar semula (${cooldown}s)` : 'Hantar semula'}</button>
        </div>
      )}
      <p className="text-[11px] text-amber-800">Kami hantar kod 6 digit melalui WhatsApp rasmi SyababFresh. Sekali sahaja, diingati 30 hari.</p>
    </div>
  )
}
