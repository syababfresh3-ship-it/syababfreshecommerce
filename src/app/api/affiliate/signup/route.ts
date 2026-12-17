import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { sendWhatsApp } from '@/lib/murpati'

// POST /api/affiliate/signup — daftar sendiri sebagai affiliate (keputusan pemilik 17 Dis 2026:
// "bagi diorang je register sendiri" — tiada kelulusan admin). Pelanggan yang log masuk terus jadi
// affiliate; kod rujukan (profiles.referral_code, 6 hex) dipastikan ada. Rekod baris
// affiliate_applications status 'approved' sebagai jejak audit. Admin boleh "Remove" di /admin/affiliates.
// Laluan lama /api/affiliate/apply (mohon → admin lulus) kekal tetapi tidak dipakai UI.

export async function POST() {
  try {
    const userClient = await createClient()
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return NextResponse.json({ error: 'login_required' }, { status: 401 })

    const sb = createAdminClient()
    const { data: profile } = await sb
      .from('profiles')
      .select('is_affiliate, full_name, referral_code, email')
      .eq('id', user.id)
      .single()
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
    if (profile.is_affiliate) return NextResponse.json({ ok: true, already: true, code: profile.referral_code })

    const { error: upErr } = await sb.from('profiles').update({ is_affiliate: true }).eq('id', user.id)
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

    // Jejak audit (best-effort) — pendaftaran sendiri dicatat sebagai permohonan yang terus diluluskan.
    await sb.from('affiliate_applications').insert({
      user_id: user.id, status: 'approved', message: 'self-signup', processed_at: new Date().toISOString(),
    }).then(() => {}, () => {})

    // Maklum admin (nombor dalaman) — best-effort, tanpa emoji.
    const adminPhone = process.env.ADMIN_WHATSAPP
    if (adminPhone) {
      const name = profile.full_name ?? profile.email ?? user.email ?? 'Pelanggan'
      sendWhatsApp(adminPhone, [
        'Affiliate baharu mendaftar sendiri',
        `${name}${code ? ` · kod ${code}` : ''}`,
        'Semak: panel admin → Affiliate',
      ].join('\n')).catch(() => {})
    }

    return NextResponse.json({ ok: true, code })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message ?? 'Server error' }, { status: 500 })
  }
}
