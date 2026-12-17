import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { sendWhatsApp } from '@/lib/murpati'
import { sendAffiliateJoinedEmail } from '@/lib/affiliate-email'
import { AFFILIATE_TERMS_VERSION } from '@/lib/affiliate-terms'

// POST /api/affiliate/signup — daftar sendiri sebagai affiliate (keputusan pemilik 17 Dis 2026:
// "bagi diorang je register sendiri" — tiada kelulusan admin). Pelanggan yang log masuk terus jadi
// affiliate; kod rujukan (profiles.referral_code, 6 hex) dipastikan ada. Rekod baris
// affiliate_applications status 'approved' sebagai jejak audit. Admin boleh "Remove" di /admin/affiliates.
// Laluan lama /api/affiliate/apply (mohon → admin lulus) kekal tetapi tidak dipakai UI.
//
// Pakej stabil 17 Dis 2026 (migration 190):
//   • body { accept_terms: true, terms_version } WAJIB → profiles.affiliate_terms_accepted_at/version
//   • profiles.affiliate_blocked_at (diset bila admin Remove) → 403 code 'blocked' — Remove bukan lagi
//     sekadar is_affiliate=false yang boleh dipulihkan sendiri sekelip mata
//   • emel selamat datang (kod + pautan + terma) — polisi: WA pelanggan hanya tracking, emel selebihnya
// Lajur 190 belum wujud → kod jatuh balik (tiada sekatan, tiada rekod terma).

export async function POST(request: Request) {
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'login_required' }, { status: 401 })

    const body = await request.json().catch(() => ({} as Record<string, unknown>))
    if (body?.accept_terms !== true) {
      return NextResponse.json({ error: 'Please read and accept the Affiliate Program Terms first.', code: 'terms_required' }, { status: 400 })
    }
    const termsVersion = typeof body.terms_version === 'string' && body.terms_version.trim() ? body.terms_version.trim().slice(0, 32) : AFFILIATE_TERMS_VERSION

    const sb = createAdminClient()
    const { data: profile } = await sb
      .from('profiles')
      .select('is_affiliate, full_name, referral_code, email')
      .eq('id', user.id)
      .single()
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })

    // Sekatan (Remove oleh admin). Query berasingan & toleran — lajur mungkin belum wujud.
    const { data: blk, error: blkErr } = await sb.from('profiles').select('affiliate_blocked_at').eq('id', user.id).maybeSingle()
    if (!blkErr && blk?.affiliate_blocked_at) {
      return NextResponse.json({ error: 'This account is not eligible for the affiliate program. If you think this is a mistake, contact support.', code: 'blocked' }, { status: 403 })
    }

    if (profile.is_affiliate) return NextResponse.json({ ok: true, already: true, code: profile.referral_code })

    const now = new Date().toISOString()
    let { error: upErr } = await sb.from('profiles')
      .update({ is_affiliate: true, affiliate_terms_accepted_at: now, affiliate_terms_version: termsVersion })
      .eq('id', user.id)
    if (upErr) ({ error: upErr } = await sb.from('profiles').update({ is_affiliate: true }).eq('id', user.id))   // lajur terma belum wujud
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

    // Kod rujukan biasanya diset trigger masa profil dicipta (migration 027); pastikan ada.
    let code: string | null = profile.referral_code ?? null
    if (!code) {
      const { data: gen } = await sb.rpc('generate_referral_code', { uid: user.id })
      if (typeof gen === 'string' && gen) {
        const { error: codeErr } = await sb.from('profiles').update({ referral_code: gen }).eq('id', user.id)
        if (!codeErr) code = gen
      }
    }
    if (!code) {
      // Tanpa kod, pautan affiliate tidak berfungsi — jangan biarkan senyap (audit 17 Dis 2026).
      await sb.from('profiles').update({ is_affiliate: false }).eq('id', user.id).then(() => {}, () => {})
      return NextResponse.json({ error: 'Could not create your referral code. Please try again or contact support.', code: 'no_code' }, { status: 500 })
    }

    // Jejak audit (best-effort) — pendaftaran sendiri dicatat sebagai permohonan yang terus diluluskan.
    await sb.from('affiliate_applications').insert({
      user_id: user.id, status: 'approved', message: `self-signup · terms ${termsVersion}`, processed_at: now,
    }).then(() => {}, () => {})

    const name = profile.full_name ?? profile.email ?? user.email ?? 'Affiliate'
    // Emel selamat datang (best-effort).
    const email = profile.email ?? user.email ?? null
    if (email) sendAffiliateJoinedEmail({ to: email, name: profile.full_name, code }).catch(() => {})

    // Maklum admin (nombor dalaman) — best-effort, tanpa emoji.
    const adminPhone = process.env.ADMIN_WHATSAPP
    if (adminPhone) {
      sendWhatsApp(adminPhone, [
        'Affiliate baharu mendaftar sendiri',
        `${name} · kod ${code}`,
        'Semak: panel admin → Affiliate',
      ].join('\n')).catch(() => {})
    }

    return NextResponse.json({ ok: true, code })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
