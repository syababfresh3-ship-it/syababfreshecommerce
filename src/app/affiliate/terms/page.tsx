export const dynamic = 'force-dynamic'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, ChevronLeft, LayoutDashboard } from 'lucide-react'
import { getAppSettings } from '@/lib/app-settings'
import { StoreLayout } from '@/components/layout/store-layout'
import { COMPANY } from '@/lib/company'
import { AFFILIATE_TERMS_VERSION } from '@/lib/affiliate-terms'

// Affiliate Program Terms — public page (English, same shell and visual language as /affiliate/join).
// Every number (click window, hold, minimum withdrawal, clawback window) is read from app_settings so
// the terms never disagree with the join page or the dashboard. Accepted on the join page by checkbox;
// AFFILIATE_TERMS_VERSION is stamped on the signup request and shown in the footer here.

export const metadata: Metadata = {
  title: 'Affiliate Program Terms',
  description: 'Terms of the SyababFresh Affiliate Program: eligibility, link tracking, commission, holding period, refunds, withdrawals and conduct.',
}

// Same helper as /affiliate/join/page.tsx (a page file cannot export it).
function intSetting(s: Record<string, string>, key: string, dflt: number, min: number, max: number): number {
  const n = parseInt(s[key] ?? '', 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}

const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`
// Same support number as checkout/COD notices (NEXT_PUBLIC_WHATSAPP_SUPPORT, Official number fallback).
const SUPPORT_WA = (process.env.NEXT_PUBLIC_WHATSAPP_SUPPORT || COMPANY.phoneGeneral.e164).replace(/\D/g, '')
const LINK = 'font-semibold text-gray-900 underline underline-offset-2'

type Section = { title: string; items: React.ReactNode[] }

export default async function AffiliateTermsPage() {
  const s = await getAppSettings()
  const holdDays = intSetting(s, 'affiliate_hold_days', 7, 0, 60)
  const windowDays = intSetting(s, 'affiliate_window_days', 30, 1, 365)
  const minWithdraw = Math.max(1, Number(s['affiliate_min_withdraw'] ?? 10) || 10)
  const clawbackDays = intSetting(s, 'affiliate_clawback_days', 30, 0, 365)   // 0 = no time limit

  const sections: Section[] = [
    { title: 'Eligibility', items: [
      'You need a SyababFresh customer account. Your customer account is your affiliate account.',
      'You must be 18 or older.',
      'One affiliate account per person. Duplicate accounts are removed and their commission is forfeited.',
      'Payouts are made by bank transfer to a Malaysian bank account in your name.',
    ] },
    { title: 'Links and tracking', items: [
      <>Your links carry your code (<span className="font-mono">?aff=CODE</span>). Copy them from the dashboard; a link without your code earns nothing.</>,
      `A click counts for ${days(windowDays)}. If the customer buys within that window, the order is attributed to you.`,
      'If a customer clicks more than one affiliate link for the same product or page, the last click wins.',
      'Tracking relies on the customer\'s browser. If they open your link in one browser (including an in-app browser such as WhatsApp, Facebook or Instagram) and buy in another, the order may not carry over to you.',
    ] },
    { title: 'Commission', items: [
      'Each product has its own rate, shown in the dashboard. Products at 0% earn nothing.',
      'Commission is calculated on the product price after discounts. Delivery fees, taxes and other charges are excluded.',
      'Rates may change at any time. A change applies to future orders only.',
    ] },
    { title: 'Self-purchases and prohibited conduct', items: [
      'Your own purchases do not earn commission: same account, same phone number, same email or same household.',
      'Not allowed: bidding on SyababFresh brand keywords in paid search; spam or unsolicited messages; misleading claims about products, prices or delivery; posting your code on coupon or deal sites without our written consent; fake, test or self-funded orders.',
      'Breaking these rules forfeits the related commission and may end your participation (see section 9).',
    ] },
    { title: 'Holding period and crediting', items: [
      holdDays > 0
        ? `Commission is credited to your balance ${days(holdDays)} after the order is delivered and paid.`
        : 'Commission is credited to your balance as soon as the order is delivered and paid.',
      'Orders that are cancelled, fail payment or are refunded before crediting are not paid.',
    ] },
    { title: 'Refunds and clawback', items: clawbackDays > 0 ? [
      `If an order is refunded within ${days(clawbackDays)} of delivery, the commission credited for it is deducted from your balance, even if it has already been paid out.`,
      'Your balance can go below zero. Future commission offsets the negative amount first.',
      `Refunds later than ${days(clawbackDays)} after delivery are absorbed by SyababFresh.`,
    ] : [
      'There is no time limit: if an order is refunded, the commission credited for it is deducted from your balance, even if it has already been paid out.',
      'Your balance can go below zero. Future commission offsets the negative amount first.',
    ] },
    { title: 'Withdrawals', items: [
      `Withdraw once your balance reaches ${rm(minWithdraw)}.`,
      'Payouts are by bank transfer, processed within 1 to 3 working days.',
      'One withdrawal request at a time.',
      'You are responsible for entering correct bank details. A transfer made to the details you supplied cannot be reversed.',
    ] },
    { title: 'Taxes', items: [
      'Commission is income. You are responsible for declaring it and paying any tax due.',
      'SyababFresh may issue an annual statement of commission paid where required by law.',
    ] },
    { title: 'Suspension and termination', items: [
      'SyababFresh may suspend or remove an affiliate who breaches these terms.',
      'Pending commission is held while a case is reviewed.',
      'Commission from fraud or prohibited conduct is forfeited.',
      'You can stop participating at any time by contacting support (section 12).',
    ] },
    { title: 'Personal data', items: [
      'Your name, phone number, email and bank details are used only to run the program and pay you.',
      <>See our <Link href="/privacy" className={LINK}>Privacy Policy</Link> for how data is stored and your rights.</>,
    ] },
    { title: 'Changes', items: [
      'These terms may change. The current version is shown at the bottom of this page.',
      'Continued participation after a change means you accept the new terms.',
    ] },
    { title: 'Contact', items: [
      <>WhatsApp: <a href={`https://wa.me/${SUPPORT_WA}`} target="_blank" rel="noopener" className={LINK}>{COMPANY.phoneGeneral.display}</a></>,
      <>Email: <a href={`mailto:${COMPANY.email}`} className={LINK}>{COMPANY.email}</a></>,
      `${COMPANY.legalName} (${COMPANY.regNo}), operating as ${COMPANY.brand}.`,
    ] },
  ]

  return (
    <StoreLayout>
      <div className="bg-gray-50 min-h-screen pb-24">

        {/* Header */}
        <div className="bg-white border-b border-gray-200 px-4 pt-6 pb-6">
          <div className="max-w-xl mx-auto">
            <Link href="/affiliate/join" className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900">
              <ChevronLeft className="h-3.5 w-3.5" /> Affiliate Program
            </Link>
            <h1 className="text-2xl font-bold text-gray-900 leading-tight mt-2">Affiliate Program Terms</h1>
            <p className="text-sm text-gray-600 mt-2">
              Plain-English rules of the SyababFresh Affiliate Program. You accept them when you join; they apply for as long as you take part.
            </p>
          </div>
        </div>

        <div className="max-w-xl mx-auto px-4 mt-4 space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
            {sections.map((sec, i) => (
              <section key={sec.title} className="p-4">
                <h2 className="flex items-center gap-2.5 text-sm font-semibold text-gray-900">
                  <span className="h-6 w-6 rounded-full bg-gray-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                  {sec.title}
                </h2>
                <ul className="list-disc list-inside space-y-1 text-sm text-gray-700 mt-2">
                  {sec.items.map((item, j) => <li key={j}>{item}</li>)}
                </ul>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-gray-500">
            <p>Version {AFFILIATE_TERMS_VERSION}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <Link href="/affiliate/join" className={`${LINK} inline-flex items-center gap-1`}><ArrowRight className="h-3 w-3" /> Join the program</Link>
              <Link href="/affiliate" className={`${LINK} inline-flex items-center gap-1`}><LayoutDashboard className="h-3 w-3" /> Affiliate dashboard</Link>
            </div>
          </div>
        </div>
      </div>
    </StoreLayout>
  )
}
