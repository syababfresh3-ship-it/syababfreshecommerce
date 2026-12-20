'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Loader2, CheckCircle2 } from 'lucide-react'
import { normalizePhone, isValidMyMobile } from '@/lib/phone'
import type { Profile } from '@/types'

// Nombor telefon kini ditukar melalui OTP WhatsApp (/api/profile/phone, migration 193) — lajur profiles.phone
// dikunci untuk JWT. Nama & pilihan promosi masih disimpan terus.
// Migration 194: status "Disahkan" ikut profiles.phone_verified_at. Nombor semasa yang belum disahkan boleh disahkan
// dengan aliran OTP yang sama (butang "Sahkan nombor"). Lajur belum wujud (undefined) → dianggap disahkan.
export function ProfileForm({ profile }: { profile: Profile }) {
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const [form, setForm] = useState({
    full_name: profile.full_name ?? '',
    phone: profile.phone ?? '',
    whatsapp_optin: profile.whatsapp_optin ?? true,
  })
  const [otp, setOtp] = useState<{ phone: string; code: string } | null>(null)
  const [otpBusy, setOtpBusy] = useState(false)

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))
  }

  const phoneChanged = normalizePhone(form.phone) !== normalizePhone(profile.phone)
  const phoneVerified = profile.phone_verified_at !== null

  async function sendCode(phone: string) {
    setOtpBusy(true)
    const res = await fetch('/api/profile/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'send', phone }) })
    const j = await res.json().catch(() => ({})) as { ok?: boolean; unchanged?: boolean; error?: string }
    setOtpBusy(false)
    if (!res.ok) { toast.error(j.error ?? 'Gagal hantar kod'); return false }
    if (j.unchanged) return false
    setOtp({ phone, code: '' })
    toast.success('Kod dihantar ke WhatsApp ' + phone)
    return true
  }

  async function verifyCode() {
    if (!otp) return
    setOtpBusy(true)
    const res = await fetch('/api/profile/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'verify', phone: otp.phone, code: otp.code }) })
    const j = await res.json().catch(() => ({})) as { ok?: boolean; error?: string }
    setOtpBusy(false)
    if (!res.ok) { toast.error(j.error ?? 'Kod tidak sah'); return }
    const sameAsSaved = normalizePhone(otp.phone) === normalizePhone(profile.phone)
    setOtp(null)
    toast.success(sameAsSaved ? 'Nombor telefon disahkan' : 'Nombor telefon dikemaskini')
    router.refresh()
  }

  // Sahkan nombor SEMASA (belum disahkan) — guna aliran OTP yang sama seperti tukar nombor.
  async function verifyCurrentPhone() {
    if (!profile.phone) return
    const started = await sendCode(profile.phone)
    if (!started) router.refresh()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (phoneChanged && !isValidMyMobile(form.phone)) { toast.error('Masukkan nombor telefon bimbit Malaysia yang sah.'); return }
    setLoading(true)
    const supabase = createClient()

    // Get current auth user to sync email
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      toast.error('Sesi tamat. Sila log masuk semula.')
      setLoading(false)
      return
    }

    // Upsert — handles edge case where profile row was never created. Telefon TIDAK dihantar di sini (dikunci).
    const { error } = await supabase
      .from('profiles')
      .upsert({
        id: user.id,
        email: user.email ?? null,
        full_name: form.full_name,
        whatsapp_optin: form.whatsapp_optin,
      })

    setLoading(false)
    if (error) { toast.error('Gagal kemaskini profil: ' + error.message); return }
    if (phoneChanged) {
      const started = await sendCode(form.phone)
      if (!started) router.refresh()
      return
    }
    toast.success('Profil dikemaskini')
    router.refresh()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Nama Penuh</label>
        <input
          name="full_name"
          value={form.full_name}
          onChange={handleChange}
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-red-400"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">
          No. Telefon <span className="text-brand-red-500">*</span>
        </label>
        <input
          name="phone"
          type="tel"
          value={form.phone}
          onChange={(e) => { handleChange(e); setOtp(null) }}
          required
          className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-red-400 ${
            !form.phone ? 'border-yellow-300 bg-yellow-50' : 'border-gray-200'
          }`}
          placeholder="011-1234 5678"
        />
        {!form.phone && (
          <p className="text-xs text-yellow-600 mt-1">Wajib untuk notifikasi WhatsApp</p>
        )}
        {phoneChanged && !otp && form.phone && (
          <p className="text-xs text-gray-500 mt-1">Nombor baharu perlu disahkan dengan kod WhatsApp selepas anda tekan Simpan.</p>
        )}
        {!phoneChanged && !!profile.phone && (
          phoneVerified ? (
            <p className="flex items-center gap-1 text-xs text-gray-500 mt-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-gray-400" />
              Disahkan
            </p>
          ) : (
            <p className="text-xs text-gray-500 mt-1">
              Belum disahkan
              {!otp && (
                <>
                  {' · '}
                  <button type="button" onClick={verifyCurrentPhone} disabled={otpBusy}
                    className="font-semibold text-gray-700 underline underline-offset-2 disabled:opacity-50">
                    {otpBusy ? 'Menghantar kod...' : 'Sahkan nombor'}
                  </button>
                </>
              )}
            </p>
          )
        )}
      </div>
      {otp && (
        <div className="border border-gray-200 rounded-xl px-3 py-3 space-y-2">
          <p className="text-xs text-gray-600">Masukkan kod 6 digit yang dihantar ke WhatsApp <span className="font-semibold text-gray-900">{otp.phone}</span>.</p>
          <div className="flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp.code}
              onChange={(e) => setOtp((o) => (o ? { ...o, code: e.target.value.replace(/\D/g, '') } : o))}
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-brand-red-400"
              placeholder="123456"
            />
            <button type="button" onClick={verifyCode} disabled={otpBusy || otp.code.length !== 6}
              className="px-4 rounded-xl bg-gray-900 text-white text-sm font-semibold disabled:opacity-50">
              {otpBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Sahkan'}
            </button>
          </div>
          <button type="button" onClick={() => sendCode(otp.phone)} disabled={otpBusy} className="text-xs text-gray-600 underline underline-offset-2 disabled:opacity-50">
            Hantar semula kod
          </button>
        </div>
      )}
      <div className="flex items-center justify-between bg-green-50 border border-green-200 rounded-xl px-3 py-3">
        <div>
          <p className="text-sm font-semibold text-gray-800">Promosi WhatsApp</p>
          <p className="text-xs text-gray-500 mt-0.5">Terima tawaran eksklusif & diskaun via WhatsApp</p>
        </div>
        <button
          type="button"
          onClick={() => setForm(p => ({ ...p, whatsapp_optin: !p.whatsapp_optin }))}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.whatsapp_optin ? 'bg-green-500' : 'bg-gray-300'}`}
        >
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.whatsapp_optin ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      <button
        type="submit"
        disabled={loading || otpBusy}
        className="w-full flex items-center justify-center gap-2 bg-brand-red-600 text-white font-semibold py-2.5 rounded-xl hover:bg-brand-red-600 disabled:opacity-60 transition-colors text-sm"
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {loading ? 'Menyimpan...' : 'Simpan'}
      </button>
    </form>
  )
}
