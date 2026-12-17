'use client'

// Sertai melalui token jemputan admin (/jadi-affiliate?token=…) → POST /api/affiliate/join.
// Logik kekal; gaya diselaraskan dengan dashboard /affiliate dan page mohon /jadi-ejen
// (monokrom, ikon lucide, tiada emoji) dan teks ikut model sebenar (kadar ikut produk).
import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { CheckCircle2, XCircle, Loader2, LogIn, Link2 } from 'lucide-react'
import Link from 'next/link'

const BTN = 'w-full inline-flex items-center justify-center gap-1.5 bg-gray-900 text-white text-sm font-semibold py-3 rounded-xl hover:bg-gray-800 disabled:opacity-50'
const BTN_2 = 'w-full inline-flex items-center justify-center gap-1.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-50'

function JoinContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token') ?? ''

  // Tiada token → terus keadaan ralat (nilai awal, bukan setState dalam effect).
  const [state, setState] = useState<'loading' | 'ready' | 'joining' | 'success' | 'error' | 'need_login'>(token ? 'loading' : 'error')
  const [errorMsg, setErrorMsg] = useState(token ? '' : 'Token tidak dijumpai dalam pautan ini.')
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    if (!token) return
    const supabase = createClient()
    supabase.auth.getUser().then((res: { data: { user: User | null } }) => {
      setUser(res.data.user)
      setState(res.data.user ? 'ready' : 'need_login')
    })
  }, [token])

  async function handleJoin() {
    setState('joining')
    const res = await fetch('/api/affiliate/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    const data: { error?: string } = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (data.error === 'login_required') { setState('need_login'); return }
      setState('error')
      setErrorMsg(data.error ?? 'Ralat tidak diketahui')
      return
    }
    setState('success')
    setTimeout(() => router.push('/affiliate'), 2000)
  }

  const back = encodeURIComponent(`/jadi-affiliate?token=${token}`)

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="h-12 w-12 rounded-2xl bg-gray-900 flex items-center justify-center mx-auto mb-3">
            <Link2 className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-xl font-bold text-gray-900">Program Affiliate</h1>
          <p className="text-sm text-gray-500 mt-0.5">SyababFresh</p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          {state === 'loading' && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="h-7 w-7 text-gray-500 animate-spin" />
              <p className="text-sm text-gray-500">Menyemak jemputan</p>
            </div>
          )}

          {state === 'need_login' && (
            <div className="space-y-4">
              <div>
                <p className="font-semibold text-gray-900">Log masuk dahulu</p>
                <p className="text-sm text-gray-600 mt-1">Akaun pelanggan yang sama digunakan untuk komisen. Log masuk atau daftar, kemudian anda kembali ke sini.</p>
              </div>
              <div className="space-y-2">
                <Link href={`/login?redirect=${back}`} className={BTN}><LogIn className="h-4 w-4" /> Log masuk</Link>
                <Link href={`/daftar?redirect=${back}`} className={BTN_2}>Daftar akaun baharu</Link>
              </div>
            </div>
          )}

          {state === 'ready' && (
            <div className="space-y-4">
              <div>
                <p className="font-semibold text-gray-900">Anda dijemput sertai program affiliate</p>
                <p className="text-sm text-gray-600 mt-1">Kongsi pautan produk SyababFresh. Bila orang beli melalui pautan anda, komisen masuk ke baki anda.</p>
              </div>
              <ul className="space-y-2">
                {[
                  ['Komisen ikut kadar setiap produk', 'Dikira atas harga selepas diskaun, masuk selepas pesanan dihantar dan dibayar'],
                  ['Keluarkan terus ke bank', 'Dari RM10, diproses dalam 1 hingga 3 hari bekerja'],
                  ['Dashboard sendiri', 'Klik, pesanan dan komisen bagi setiap pautan, serta dari mana klik datang'],
                ].map(([t, s]) => (
                  <li key={t} className="flex items-start gap-2.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
                    <CheckCircle2 className="h-4 w-4 text-gray-700 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{t}</p>
                      <p className="text-xs text-gray-600 mt-0.5">{s}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <button onClick={handleJoin} className={BTN}>Sertai sekarang</button>
              <p className="text-center text-xs text-gray-500">Log masuk sebagai <span className="font-semibold text-gray-700">{user?.email}</span></p>
            </div>
          )}

          {state === 'joining' && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="h-7 w-7 text-gray-500 animate-spin" />
              <p className="text-sm text-gray-500">Mendaftarkan anda</p>
            </div>
          )}

          {state === 'success' && (
            <div className="text-center space-y-2 py-3">
              <div className="h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto"><CheckCircle2 className="h-6 w-6 text-gray-900" /></div>
              <p className="font-semibold text-gray-900 text-lg">Selamat datang</p>
              <p className="text-sm text-gray-600">Anda kini affiliate SyababFresh. Membuka dashboard.</p>
            </div>
          )}

          {state === 'error' && (
            <div className="text-center space-y-2 py-3">
              <div className="h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto"><XCircle className="h-6 w-6 text-gray-700" /></div>
              <p className="font-semibold text-gray-900">Pautan tidak sah</p>
              <p className="text-sm text-gray-600">{errorMsg}</p>
              <Link href="/jadi-ejen" className="inline-block text-xs font-semibold text-gray-900 underline underline-offset-2 mt-1">Mohon tanpa jemputan</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function JadiAffiliatePage() {
  return (
    <Suspense>
      <JoinContent />
    </Suspense>
  )
}
