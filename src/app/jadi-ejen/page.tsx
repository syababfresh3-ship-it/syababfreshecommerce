export const dynamic = 'force-dynamic'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { getAppSettings } from '@/lib/app-settings'
import { StoreLayout } from '@/components/layout/store-layout'
import { JadiEjenClient, type JadiEjenProduct, type JadiEjenStatus, type JadiEjenTerms } from './jadi-ejen-client'

// Page mohon Program Affiliate (awam) — model produk-link (migration 139/165): kadar ikut produk,
// klik sah affiliate_window_days, tahan affiliate_hold_days, pengeluaran dari affiliate_min_withdraw.
// Dulu page ini baca affiliate_commission_pct (model lama seluruh order) dan janji yang tak wujud.
// Affiliate sedia ada → /affiliate. Pintu masuk: menu Akaun, footer, dan /affiliate untuk bukan-affiliate.

export const metadata: Metadata = {
  title: 'Program Affiliate SyababFresh',
  description: 'Kongsi pautan produk SyababFresh dan dapat komisen ikut kadar produk. Percuma untuk sertai, bayaran terus ke bank.',
}

function intSetting(s: Record<string, string>, key: string, dflt: number, min: number, max: number): number {
  const n = parseInt(s[key] ?? '', 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}

async function load(): Promise<{ status: JadiEjenStatus; adminNote: string | null; userName: string | null; products: JadiEjenProduct[]; terms: JadiEjenTerms }> {
  const [supabase, settings] = await Promise.all([createClient(), getAppSettings()])
  const { data: { user } } = await supabase.auth.getUser()
  const db = createAdminClient()

  const terms: JadiEjenTerms = {
    holdDays: intSetting(settings, 'affiliate_hold_days', 7, 0, 60),
    windowDays: intSetting(settings, 'affiliate_window_days', 30, 1, 365),
    minWithdraw: Math.max(1, Number(settings['affiliate_min_withdraw'] ?? 10) || 10),
  }
  // Produk yang bayar komisen (kadar > 0) — sama penapis dengan tab Pautan di dashboard.
  const { data: prods } = await db
    .from('products')
    .select('slug, name, price, image_url, affiliate_pct')
    .gt('affiliate_pct', 0).eq('is_active', true).eq('show_in_storefront', true)
    .order('affiliate_pct', { ascending: false }).order('name').limit(24)
  const products: JadiEjenProduct[] = (prods ?? []).map(p => ({
    slug: p.slug as string, name: p.name as string, price: Number(p.price) || 0,
    imageUrl: (p.image_url as string | null) ?? null, pct: Number(p.affiliate_pct) || 0,
  }))

  if (!user) return { status: 'guest', adminNote: null, userName: null, products, terms }

  const { data: profile } = await db.from('profiles').select('full_name, is_affiliate').eq('id', user.id).single()
  if (profile?.is_affiliate) redirect('/affiliate')

  const { data: application } = await db
    .from('affiliate_applications')
    .select('status, admin_note')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const st = application?.status
  return {
    status: st === 'pending' ? 'pending' : st === 'rejected' ? 'rejected' : 'none',
    adminNote: application?.admin_note ?? null,
    userName: profile?.full_name ?? null,
    products, terms,
  }
}

export default async function JadiEjenPage() {
  const data = await load()
  return (
    <StoreLayout>
      <JadiEjenClient {...data} />
    </StoreLayout>
  )
}
