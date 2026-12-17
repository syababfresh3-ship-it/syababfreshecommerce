import { redirect } from 'next/navigation'

// Slug lama (Melayu) page mohon affiliate. Page sebenar kini /affiliate/join (Bahasa Inggeris,
// daftar sendiri tanpa kelulusan — 17 Dis 2026). Kekalkan laluan ini untuk pautan lama.
export default function JadiEjenRedirect() {
  redirect('/affiliate/join')
}
