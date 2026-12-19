export const dynamic = 'force-dynamic'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { getAppSettings } from '@/lib/app-settings'
import { isSoldOut } from '@/lib/search'
import { normalizePhone } from '@/lib/phone'
import { StoreLayout } from '@/components/layout/store-layout'
import { JoinClient, type JoinProduct, type JoinTerms } from './join-client'

// Affiliate Program — public join page (English, owner's decision 17 Dec 2026). Self-service:
// a logged-in customer joins with one click (POST /api/affiliate/signup); no admin approval.
// Model: rate per product (migration 139/165), click window affiliate_window_days, hold
// affiliate_hold_days, withdraw from affiliate_min_withdraw. Existing affiliates → /affiliate.
// /jadi-ejen (old Malay slug) redirects here.

export const metadata: Metadata = {
  title: 'SyababFresh Affiliate Program',
  description: 'Share SyababFresh product links and earn commission at each product\'s rate. Free to join, paid straight to your bank.',
}

function intSetting(s: Record<string, string>, key: string, dflt: number, min: number, max: number): number {
  const n = parseInt(s[key] ?? '', 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}

async function load(): Promise<{ loggedIn: boolean; userName: string | null; blocked: boolean; hasPhone: boolean; products: JoinProduct[]; baseRate: { pct: number; count: number } | null; terms: JoinTerms }> {
  const [supabase, settings] = await Promise.all([createClient(), getAppSettings()])
  const { data: { user } } = await supabase.auth.getUser()
  const db = createAdminClient()

  const terms: JoinTerms = {
    holdDays: intSetting(settings, 'affiliate_hold_days', 7, 0, 60),
    windowDays: intSetting(settings, 'affiliate_window_days', 30, 1, 365),
    minWithdraw: Math.max(1, Number(settings['affiliate_min_withdraw'] ?? 10) || 10),
    clawbackDays: intSetting(settings, 'affiliate_clawback_days', 30, 0, 365),
  }
  // Products that pay commission (rate > 0) — same filter as the dashboard Links tab. Since 17 Dec 2026
  // every product carries a base rate (1%), so the page features only products ABOVE the base rate and
  // summarises the rest as one line ("all other products earn 1%").
  const { data: prods } = await db
    .from('products')
    .select('slug, name, price, image_url, affiliate_pct, product_variants(price, is_active, stock), product_stock(available_stock)')
    .gt('affiliate_pct', 0).eq('is_active', true).eq('show_in_storefront', true)
    .order('affiliate_pct', { ascending: false }).order('name').limit(500)
  type ProdRow = { slug: string; name: string; price: unknown; image_url: string | null; affiliate_pct: unknown
    product_variants?: { price: number; is_active?: boolean; stock?: number | null }[] | null; product_stock?: { available_stock: number | null }[] | null }
  const all: JoinProduct[] = ((prods ?? []) as unknown as ProdRow[]).map(p => {
    // Products with variants: lowest active variant price + "from" flag (the base price alone misleads when sizes differ a lot).
    const vPrices = (p.product_variants ?? []).filter(v => v.is_active !== false).map(v => Number(v.price)).filter(n => n > 0)
    return {
      slug: p.slug, name: p.name,
      price: vPrices.length ? Math.min(...vPrices) : (Number(p.price) || 0),
      priceFrom: vPrices.length > 1 && Math.min(...vPrices) !== Math.max(...vPrices),
      imageUrl: p.image_url ?? null, pct: Number(p.affiliate_pct) || 0,
      // Same "Habis stok" rule as the storefront card, so the join page never advertises an empty shelf as available.
      inStock: !isSoldOut({ price: Number(p.price) || 0, product_variants: p.product_variants ?? undefined, product_stock: p.product_stock ?? undefined }),
    }
  })
  const minPct = all.length ? Math.min(...all.map(p => p.pct)) : 0
  const atBase = all.filter(p => p.pct === minPct)
  const featured = all.filter(p => p.pct > minPct).slice(0, 12)
  // Everything at one rate → show a handful and summarise; otherwise feature the higher-rate products.
  const products = featured.length ? featured : all.slice(0, 6)
  const baseRate = all.length ? { pct: minPct, count: featured.length ? atBase.length : Math.max(0, all.length - products.length) } : null

  if (!user) return { loggedIn: false, userName: null, blocked: false, hasPhone: false, products, baseRate, terms }

  const { data: profile } = await db.from('profiles').select('full_name, is_affiliate, phone').eq('id', user.id).single()
  // Telefon WAJIB untuk join (17 Dis 2026): semakan beli-sendiri dalam lib/affiliate-stamp membandingkan
  // profiles.phone dengan telefon pembeli — profil tanpa telefon = lubang. false → klien papar medan nombor
  // WhatsApp (wajib) dan /api/affiliate/signup menyimpannya. Peraturan sama dengan route (normalisasi ≥ 9 digit).
  const hasPhone = normalizePhone(profile?.phone).length >= 9
  // Blocked accounts (profiles.affiliate_blocked_at, added by a later migration) see a notice instead of the
  // join button. Separate, tolerant query: if the column does not exist yet the query errors → treated as not
  // blocked. Checked before the is_affiliate redirect so a blocked account never lands on the dashboard from here.
  const { data: blockRow, error: blockErr } = await db.from('profiles').select('affiliate_blocked_at').eq('id', user.id).maybeSingle()
  const blockedAt = blockErr ? null : ((blockRow as { affiliate_blocked_at?: string | null } | null)?.affiliate_blocked_at ?? null)
  if (blockedAt) return { loggedIn: true, userName: profile?.full_name ?? null, blocked: true, hasPhone, products, baseRate, terms }
  if (profile?.is_affiliate) redirect('/affiliate')
  return { loggedIn: true, userName: profile?.full_name ?? null, blocked: false, hasPhone, products, baseRate, terms }
}

export default async function AffiliateJoinPage() {
  const data = await load()
  return (
    <StoreLayout>
      <JoinClient {...data} />
    </StoreLayout>
  )
}
