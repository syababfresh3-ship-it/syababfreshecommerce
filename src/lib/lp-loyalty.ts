import type { SupabaseClient } from '@supabase/supabase-js'
import { addStamp } from './kad-setia'
import { isMissingColumnError } from './promo-rules'

const MAX_POINTS_PER_ORDER = 5000

// Award loyalty points + spend for an LP guest order IF the buyer's phone matches a
// registered profile. Idempotent: the `loyalty_awarded` flag is claimed atomically so
// the points are granted at most once across the webhook / verify / delivered paths.
//
// Pass a service-role client (createAdminClient) so the loyalty RPCs run.
export async function awardLpLoyalty(
  supabase: SupabaseClient,
  lp: {
    id: string; order_number: string; phone: string; total: number | string
    payment_method?: string | null; payment_status?: string | null; user_id?: string | null
    source?: string | null; email?: string | null
  }
): Promise<{ awarded: boolean; userId?: string; points?: number }> {
  // Order borong (reseller) = B2B, bukan retail → tiada mata loyalty.
  if (lp.source === 'reseller') return { awarded: false }

  // Payment guard: online (fpx/ewallet) must be paid; COD/bank settle on delivery.
  // Don't reward an unpaid online order even if it was marked delivered.
  const settled = lp.payment_status === 'paid'
    || lp.payment_method === 'cod' || lp.payment_method === 'bank_transfer'
  if (!settled) return { awarded: false }

  // Identify the customer: prefer the linked account (logged-in LP order),
  // else match a registered profile by phone (normalized — last 9 digits) — hanya telefon DISAHKAN (migration 194).
  let profile: { id: string; multiplier?: number | null } | null = null
  if (lp.user_id) {
    const { data } = await supabase.from('profiles').select('id, loyalty_tiers(multiplier)').eq('id', lp.user_id).single()
    if (data) profile = { id: data.id, multiplier: (data.loyalty_tiers as any)?.multiplier ?? 1 }
  } else {
    // Padan ikut telefon (normalize 9 digit) dahulu — hanya profil yang nombornya disahkan OTP (migration 194).
    profile = await findVerifiedProfileByPhone(supabase, lp.phone)
    // Fallback ikut email — perlu untuk login Google (tiada telefon). Order guest
    // storefront simpan email; padan ke profil berdaftar yang emailnya sama.
    if (!profile?.id) {
      let mEmail = (lp.email ?? '').trim().toLowerCase()
      if (!mEmail) {
        const { data: row } = await supabase.from('lp_guest_orders').select('email').eq('id', lp.id).single()
        mEmail = (row?.email ?? '').trim().toLowerCase()
      }
      if (mEmail) {
        const { data: byEmail } = await supabase
          .from('profiles')
          .select('id, loyalty_tiers(multiplier)')
          .ilike('email', mEmail)
          .limit(1)
          .maybeSingle()
        if (byEmail) profile = { id: byEmail.id, multiplier: (byEmail.loyalty_tiers as any)?.multiplier ?? 1 }
      }
    }
  }
  if (!profile?.id) return { awarded: false }

  // Claim the award — only the first caller flips the flag from false → true
  const { data: claimed } = await supabase
    .from('lp_guest_orders')
    .update({ loyalty_awarded: true })
    .eq('id', lp.id)
    .eq('loyalty_awarded', false)
    .select('id')
    .maybeSingle()
  if (!claimed) return { awarded: false } // already awarded

  const multiplier = Number(profile.multiplier ?? 1)
  const total = Number(lp.total)
  const points = Math.min(Math.floor(total * multiplier), MAX_POINTS_PER_ORDER)

  await supabase.from('loyalty_transactions').insert({
    user_id: profile.id,
    order_id: null, // LP order id is not in public.orders (FK) — keep null
    points,
    type: 'earn',
    description: `Pembelian LP ${lp.order_number}`,
  })
  await Promise.all([
    supabase.rpc('increment_points', { uid: profile.id, pts: points }),
    supabase.rpc('increment_spend', { uid: profile.id, amount: total }),
  ])
  await addStamp(supabase, profile.id) // Kad Setia: 1 stamp/pembelian

  return { awarded: true, userId: profile.id, points }
}

// ── Telefon disahkan (migration 194) ──────────────────────────────────────────────────────────────────────────────
// profiles.phone_verified_at: null = belum disahkan OTP WhatsApp. Pesanan LP tetamu, tuntutan retro & senarai
// pesanan ikut telefon hanya untuk nombor DISAHKAN — dulu sesiapa yang daftar dengan nombor orang lain terus menerima
// mata / melihat pesanan LP mereka. Migration 194 mungkin belum dijalankan semasa deploy: lajur tiada (42703/PGRST204)
// → anggap semua nombor disahkan (kelakuan lama).

export type ProfilePhoneStatus = { phone: string | null; verified: boolean; hasColumn: boolean }

// Telefon profil + status disahkan. null = profil tiada / ralat baca. Klien pengguna (RLS) atau service role.
export async function getProfilePhoneStatus(supabase: SupabaseClient, userId: string): Promise<ProfilePhoneStatus | null> {
  const { data, error } = await supabase.from('profiles').select('phone, phone_verified_at').eq('id', userId).maybeSingle()
  if (!error) {
    if (!data) return null
    const row = data as { phone: string | null; phone_verified_at: string | null }
    return { phone: row.phone ?? null, verified: !!row.phone_verified_at, hasColumn: true }
  }
  if (!isMissingColumnError(error)) return null
  const { data: old } = await supabase.from('profiles').select('phone').eq('id', userId).maybeSingle()
  if (!old) return null
  return { phone: (old as { phone: string | null }).phone ?? null, verified: true, hasColumn: false }
}

type TierJoin = { multiplier?: number | null } | { multiplier?: number | null }[] | null

// Profil berdaftar yang telefonnya disahkan & 9 digit terakhir sama. RPC find_profile_by_phone pulangkan SATU profil
// sahaja (limit 1, tanpa susunan) — kalau yang dipulangkan belum disahkan (cth. akaun baharu guna nombor orang lain),
// cari pemilik yang disahkan secara terus supaya mata tidak tercicir daripada pemilik sebenar.
async function findVerifiedProfileByPhone(
  supabase: SupabaseClient,
  phone: string
): Promise<{ id: string; multiplier?: number | null } | null> {
  const { data: match } = await supabase.rpc('find_profile_by_phone', { p_phone: phone })
  const first = (Array.isArray(match) ? match[0] : match) as { id: string; multiplier?: number | null } | null
  if (!first?.id) return null

  const { data: row, error } = await supabase.from('profiles').select('phone_verified_at').eq('id', first.id).maybeSingle()
  if (error) return isMissingColumnError(error) ? first : null // lajur belum wujud → kelakuan lama
  if ((row as { phone_verified_at: string | null } | null)?.phone_verified_at) return first

  const tail = String(phone ?? '').replace(/\D/g, '').slice(-9)
  if (tail.length < 9) return null
  // Corak "%0%1%2…" padan nombor dengan apa-apa pemisah (cth. 012-345 6789); disaring tepat di bawah.
  const { data: cands } = await supabase
    .from('profiles')
    .select('id, phone, loyalty_tiers(multiplier)')
    .not('phone_verified_at', 'is', null)
    .like('phone', `%${tail.split('').join('%')}`)
    .limit(50)
  const rows = (cands ?? []) as { id: string; phone: string | null; loyalty_tiers: TierJoin }[]
  const hit = rows.find((p) => String(p.phone ?? '').replace(/\D/g, '').slice(-9) === tail)
  if (!hit) return null
  const tier = Array.isArray(hit.loyalty_tiers) ? hit.loyalty_tiers[0] : hit.loyalty_tiers
  return { id: hit.id, multiplier: tier?.multiplier ?? 1 }
}
