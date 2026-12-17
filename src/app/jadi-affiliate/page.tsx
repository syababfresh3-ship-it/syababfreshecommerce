'use client'

// Join via an admin invite token (/jadi-affiliate?token=…) → POST /api/affiliate/join.
// Logic unchanged; English and the same visual language as the dashboard and /affiliate/join.
// Open self-registration also exists at /affiliate/join — this page stays for links already sent.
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

  // No token → error state from the start (initial value, not setState inside an effect).
  const [state, setState] = useState<'loading' | 'ready' | 'joining' | 'success' | 'error' | 'need_login'>(token ? 'loading' : 'error')
  const [errorMsg, setErrorMsg] = useState(token ? '' : 'No invite token found in this link.')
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
      setErrorMsg(data.error ?? 'Unknown error')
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
          <h1 className="text-xl font-bold text-gray-900">Affiliate Program</h1>
          <p className="text-sm text-gray-500 mt-0.5">SyababFresh</p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          {state === 'loading' && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="h-7 w-7 text-gray-500 animate-spin" />
              <p className="text-sm text-gray-500">Checking your invite</p>
            </div>
          )}

          {state === 'need_login' && (
            <div className="space-y-4">
              <div>
                <p className="font-semibold text-gray-900">Log in first</p>
                <p className="text-sm text-gray-600 mt-1">Your customer account is used for commission. Log in or sign up and you will come back here.</p>
              </div>
              <div className="space-y-2">
                <Link href={`/login?redirect=${back}`} className={BTN}><LogIn className="h-4 w-4" /> Log in</Link>
                <Link href={`/daftar?redirect=${back}`} className={BTN_2}>Create a new account</Link>
              </div>
            </div>
          )}

          {state === 'ready' && (
            <div className="space-y-4">
              <div>
                <p className="font-semibold text-gray-900">You are invited to the affiliate program</p>
                <p className="text-sm text-gray-600 mt-1">Share SyababFresh product links. When people buy through your link, commission is added to your balance.</p>
              </div>
              <ul className="space-y-2">
                {[
                  ['Commission at each product\'s rate', 'Calculated on the price after discounts, credited once the order is delivered and paid'],
                  ['Withdraw straight to your bank', 'From RM10, processed within 1 to 3 working days'],
                  ['Your own dashboard', 'Clicks, orders and commission per link, plus where your clicks come from'],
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
              <button onClick={handleJoin} className={BTN}>Join now</button>
              <p className="text-center text-xs text-gray-500">Logged in as <span className="font-semibold text-gray-700">{user?.email}</span></p>
            </div>
          )}

          {state === 'joining' && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="h-7 w-7 text-gray-500 animate-spin" />
              <p className="text-sm text-gray-500">Setting you up</p>
            </div>
          )}

          {state === 'success' && (
            <div className="text-center space-y-2 py-3">
              <div className="h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto"><CheckCircle2 className="h-6 w-6 text-gray-900" /></div>
              <p className="font-semibold text-gray-900 text-lg">Welcome</p>
              <p className="text-sm text-gray-600">You are now a SyababFresh affiliate. Opening your dashboard.</p>
            </div>
          )}

          {state === 'error' && (
            <div className="text-center space-y-2 py-3">
              <div className="h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto"><XCircle className="h-6 w-6 text-gray-700" /></div>
              <p className="font-semibold text-gray-900">This link is not valid</p>
              <p className="text-sm text-gray-600">{errorMsg}</p>
              <Link href="/affiliate/join" className="inline-block text-xs font-semibold text-gray-900 underline underline-offset-2 mt-1">Join without an invite</Link>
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
