'use client'

// Affiliate Program join page — English, same visual language as the dashboard (monochrome,
// lucide icons, no emoji). Self-service: one click to join, no approval step.
import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, Loader2, LogIn, ShoppingBag, LayoutDashboard } from 'lucide-react'
import { AFFILIATE_TERMS_VERSION } from '@/lib/affiliate-terms'

export type JoinProduct = { slug: string; name: string; price: number; priceFrom: boolean; imageUrl: string | null; pct: number; inStock: boolean }
export type JoinTerms = { holdDays: number; windowDays: number; minWithdraw: number; clawbackDays: number }

const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
const pctOf = (p: number) => { const v = p * 100; return `${Number.isInteger(v) ? v : v.toFixed(1)}%` }
const BTN = 'w-full inline-flex items-center justify-center gap-1.5 bg-gray-900 text-white text-sm font-semibold py-3 rounded-xl hover:bg-gray-800 disabled:opacity-50'
const BTN_2 = 'w-full inline-flex items-center justify-center gap-1.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-50'
const HERE = encodeURIComponent('/affiliate/join')
const TERMS_LINK = 'font-semibold text-gray-900 underline underline-offset-2'
const BLOCKED_MSG = 'This account is not eligible for the affiliate program. If you think this is a mistake, contact support.'
const PHONE_MSG = 'Please enter a valid Malaysian mobile number'

// Nombor bimbit Malaysia untuk borang join: buang ruang/sengkang/+, mesti digit sahaja, 9–12 digit, bermula
// 01 atau 601, dan bentuk kanonik 601 + 8–9 digit — peraturan SAMA dengan /api/affiliate/signup supaya klien
// tak pernah hantar nombor yang pelayan tolak. Pulangkan null bila tak sah.
function normalizeMyMobile(raw: string): string | null {
  const s = raw.replace(/[\s\-+]/g, '')
  if (!/^\d{9,12}$/.test(s) || !/^(01|601)/.test(s)) return null
  const n = s.startsWith('0') ? `6${s}` : s
  return /^601\d{8,9}$/.test(n) ? n : null
}

export function JoinClient({ loggedIn, userName, blocked, hasPhone, products, baseRate, terms }: {
  loggedIn: boolean
  userName: string | null
  blocked: boolean                                   // profiles.affiliate_blocked_at diset → notis, tiada butang join
  hasPhone: boolean                                  // profiles.phone ada → tiada medan; false → medan nombor WhatsApp wajib
  products: JoinProduct[]
  baseRate: { pct: number; count: number } | null   // kadar asas semua produk lain (cth 1% × 110 produk)
  terms: JoinTerms
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [agreed, setAgreed] = useState(false)        // kotak semak Terms — wajib sebelum join
  const [notice, setNotice] = useState<string | null>(null)   // ralat 403 blocked dipapar inline, bukan toast sahaja
  const [phone, setPhone] = useState('')                       // nombor WhatsApp — hanya bila !hasPhone
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const maxPct = products.reduce((m, p) => Math.max(m, p.pct), baseRate?.pct ?? 0)

  async function join() {
    if (!agreed) return
    // Telefon wajib bila profil kosong — sahkan di klien dulu (mesej inline), pelayan sahkan semula.
    const phoneToSend = hasPhone ? null : normalizeMyMobile(phone)
    if (!hasPhone && !phoneToSend) { setPhoneError(PHONE_MSG); return }
    setLoading(true)
    setNotice(null)
    setPhoneError(null)
    const res = await fetch('/api/affiliate/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accept_terms: true, terms_version: AFFILIATE_TERMS_VERSION, ...(phoneToSend ? { phone: phoneToSend } : {}) }),
    })
    const data = await res.json().catch(() => ({}))
    setLoading(false)
    if (!res.ok) {
      if (data.error === 'login_required') { router.push(`/login?redirect=${HERE}`); return }
      if (res.status === 403 && data.code === 'blocked') {
        setNotice(typeof data.error === 'string' && data.error ? data.error : BLOCKED_MSG)
        return
      }
      if (res.status === 400 && (data.code === 'bad_phone' || data.code === 'phone_required')) {
        setPhoneError(typeof data.error === 'string' && data.error ? data.error : PHONE_MSG)
        return
      }
      toast.error(data.error ?? 'Could not join. Please try again.')
      return
    }
    toast.success('Welcome aboard')
    router.push('/affiliate')
    router.refresh()
  }

  return (
    <div className="bg-gray-50 min-h-screen pb-24">

      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 pt-6 pb-6">
        <div className="max-w-xl mx-auto">
          <p className="text-xs text-gray-500">SyababFresh Affiliate Program</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight mt-1">Share product links. Earn commission when people buy.</h1>
          <p className="text-sm text-gray-600 mt-2">
            Free to join. Commission follows each product&apos;s rate and is paid straight to your bank account.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {maxPct > 0 && <Chip>Up to {pctOf(maxPct)} commission</Chip>}
            <Chip>Clicks count for {terms.windowDays} days</Chip>
            <Chip>Withdraw from {rm(terms.minWithdraw)}</Chip>
          </div>
        </div>
      </div>

      <div className="max-w-xl mx-auto px-4 mt-4 space-y-4">

        {/* Call to action */}
        {blocked ? (
          <Card>
            <p className="text-base font-semibold text-gray-900">Not eligible</p>
            <p className="text-sm text-gray-600 mt-1">
              This account is not eligible for the affiliate program. If you think this is a mistake, <Link href="/info" className={TERMS_LINK}>contact support</Link>.
            </p>
          </Card>
        ) : loggedIn ? (
          <Card>
            <p className="text-base font-semibold text-gray-900">{userName ? `${userName}, you're one click away` : 'You are one click away'}</p>
            <p className="text-sm text-gray-600 mt-1">
              Join with your existing account. Your dashboard opens right away with your links, clicks, orders and commission.
            </p>
            {!hasPhone && (
              <div className="mt-4">
                <label htmlFor="affiliate-phone" className="block text-xs font-semibold text-gray-700">WhatsApp number</label>
                <input
                  id="affiliate-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  placeholder="0123456789"
                  value={phone}
                  onChange={e => { setPhone(e.target.value); if (phoneError) setPhoneError(null) }}
                  aria-invalid={phoneError ? true : undefined}
                  aria-describedby="affiliate-phone-hint"
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900"
                />
                <p id="affiliate-phone-hint" className="text-[11px] text-gray-500 mt-1">Malaysian mobile number. Required so your own purchases are not counted as commission.</p>
                {phoneError && <p role="alert" className="text-xs text-gray-700 mt-1">{phoneError}</p>}
              </div>
            )}
            <label className="mt-4 flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={agreed}
                onChange={e => setAgreed(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 accent-gray-900"
              />
              <span>I have read and agree to the <Link href="/affiliate/terms" target="_blank" rel="noopener" className={TERMS_LINK}>Affiliate Program Terms</Link></span>
            </label>
            <button onClick={join} disabled={loading || !agreed} className={`${BTN} mt-3`}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {loading ? 'Joining' : 'Join the program'}
            </button>
            {notice && (
              <p role="alert" className="mt-3 text-sm text-gray-700 border border-gray-200 bg-gray-50 rounded-xl px-3 py-2">{notice}</p>
            )}
            <p className="text-[11px] text-gray-500 mt-2">
              By joining you agree that your own purchases, and cancelled or refunded orders, do not earn commission. <Link href="/affiliate/terms" className="underline underline-offset-2 text-gray-700">Terms</Link>
            </p>
          </Card>
        ) : (
          <Card>
            <p className="text-base font-semibold text-gray-900">Start with a SyababFresh account</p>
            <p className="text-sm text-gray-600 mt-1">
              One account for shopping and for commission. Create an account, then join with one click.
            </p>
            <div className="mt-4 space-y-2">
              <Link href={`/daftar?redirect=${HERE}`} className={BTN}>Create account and join <ArrowRight className="h-4 w-4" /></Link>
              <Link href={`/login?redirect=${HERE}`} className={BTN_2}><LogIn className="h-4 w-4" /> Already have an account? Log in</Link>
            </div>
            <p className="text-[11px] text-gray-500 mt-2">
              Read the <Link href="/affiliate/terms" className="underline underline-offset-2 text-gray-700">Affiliate Program Terms</Link> before you join.
            </p>
          </Card>
        )}

        {/* How it works */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-3">How it works</p>
          <ol className="space-y-3">
            {[
              ['Join in one click', 'Free. No approval needed, your dashboard opens immediately.'],
              ['Pick a product, copy your link', 'In the dashboard: product, promo page or whole-store links, already carrying your code. Choose the channel you share on so you can see where clicks come from.'],
              ['A customer clicks and buys', `Within ${terms.windowDays} days of the click. The last click counts.`],
              ['Commission lands, withdraw to your bank', `${terms.holdDays} days after the order is delivered and paid, commission is added to your balance. Withdraw once it reaches ${rm(terms.minWithdraw)}.`],
            ].map(([title, sub], i) => (
              <li key={title} className="flex gap-3">
                <span className="h-6 w-6 rounded-full bg-gray-900 text-white text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">{title}</p>
                  <p className="text-xs text-gray-600 mt-0.5">{sub}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        {/* Products and rates */}
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900">Products and commission rates</p>
            <p className="text-[11px] text-gray-500">Rates are set per product and may change. Commission is calculated on the price after discounts, excluding delivery.</p>
          </div>
          {products.length === 0 && !baseRate ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">Commission-earning products will be listed here.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {products.map(p => (
                <div key={p.slug} className="px-4 py-2.5 flex items-center gap-3">
                  {p.imageUrl ? (
                    <Image src={p.imageUrl} alt="" width={44} height={44} className="h-11 w-11 rounded-lg object-cover bg-gray-100 shrink-0" />
                  ) : (
                    <div className="h-11 w-11 rounded-lg bg-gray-100 flex items-center justify-center shrink-0"><ShoppingBag className="h-4 w-4 text-gray-400" /></div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                    <p className="text-[11px] text-gray-500">{p.priceFrom ? 'from ' : ''}{rm(p.price)} · {pctOf(p.pct)} commission{p.inStock ? '' : ' · out of stock'}</p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-gray-900 shrink-0">{p.priceFrom ? 'from ' : ''}{rm(p.price * p.pct)}<span className="text-[11px] font-normal text-gray-500"> per unit</span></p>
                </div>
              ))}
              {baseRate && baseRate.count > 0 && (
                <div className="px-4 py-3 flex items-center justify-between gap-3 bg-gray-50">
                  <p className="text-sm text-gray-900"><span className="font-semibold">{products.some(p => p.pct > baseRate.pct) ? 'All other products' : 'All products'}</span> <span className="text-gray-500">· {baseRate.count} items</span></p>
                  <p className="text-sm font-semibold tabular-nums text-gray-900">{pctOf(baseRate.pct)} commission</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Good to know */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-2">Good to know</p>
          <ul className="list-disc list-inside space-y-1 text-sm text-gray-700">
            <li>Your own purchases (same account or same phone number) do not count.</li>
            <li>Cancelled or refunded orders do not count. Commission already credited is deducted again{terms.clawbackDays > 0 ? ` if the refund happens within ${terms.clawbackDays} days of delivery; later refunds are absorbed by SyababFresh` : ''}.</li>
            <li>One withdrawal request at a time. Processed within 1 to 3 working days.</li>
            <li>Reward points for inviting friends to sign up are handled separately on the Invite Friends page.</li>
          </ul>
        </Card>

        {/* FAQ */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-3">Questions</p>
          <div className="space-y-3">
            {[
              ['Does it cost anything?', 'No. No fees and no deposit.'],
              ['How do I know which link is working?', 'The dashboard shows clicks, orders and commission for every link, plus the channel each click came from, such as WhatsApp or Facebook, and the time of each click.'],
              ['When do I get paid?', `Commission is held for ${terms.holdDays} days after the order is delivered and paid, then added to your balance. Bank withdrawals are processed within 1 to 3 working days.`],
              ['Do I need a separate affiliate account?', 'No. Your customer account is your affiliate account. The dashboard lives under Account once you join.'],
            ].map(([q, a]) => (
              <div key={q}>
                <p className="text-sm font-semibold text-gray-900">{q}</p>
                <p className="text-sm text-gray-600 mt-0.5">{a}</p>
              </div>
            ))}
          </div>
        </Card>

        {!loggedIn && (
          <p className="text-center text-xs text-gray-500">
            Already an affiliate? <Link href={`/login?redirect=${encodeURIComponent('/affiliate')}`} className="font-semibold text-gray-900 underline underline-offset-2 inline-flex items-center gap-1"><LayoutDashboard className="h-3 w-3" /> Open your dashboard</Link>
          </p>
        )}
      </div>
    </div>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="bg-white rounded-2xl border border-gray-200 p-4">{children}</div>
}
function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center text-xs font-semibold text-gray-900 bg-gray-100 border border-gray-200 rounded-lg px-2.5 py-1">{children}</span>
}
