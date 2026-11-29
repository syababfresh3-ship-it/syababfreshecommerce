// ============================================================
// cod-block — senarai sekat COD (migration 174). Padanan: telefon (60xxxxxxxxx) ATAU hash alamat
// (huruf kecil, hanya aksara/angka, + poskod) supaya pelanggan yang tukar nombor tetapi alamat sama tetap dikesan.
// Server-only (node:crypto). Jadual tiada → tidak disekat (toleran pra-migration).
// ============================================================
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizePhone } from '@/lib/phone'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export const COD_BLOCKED_MSG = 'Kaedah Bayar Semasa Terima tidak tersedia untuk nombor atau alamat ini. Sila pilih bayaran online.'

export function addressHash(address: string | null | undefined, postcode: string | null | undefined): string | null {
  const a = String(address ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (a.length < 8) return null   // terlalu pendek untuk dipercayai (elak sekat alamat kosong/"-")
  const pc = String(postcode ?? '').replace(/\D/g, '')
  return createHash('sha1').update(`${a}|${pc}`).digest('hex')
}

export interface CodBlockHit { blocked: boolean; reason?: string | null; by?: 'phone' | 'address' }

export async function isCodBlocked(sb: SB, t: { phone?: string | null; address?: string | null; postcode?: string | null }): Promise<CodBlockHit> {
  const phone = normalizePhone(t.phone ?? null) || null
  const ah = addressHash(t.address, t.postcode)
  if (!phone && !ah) return { blocked: false }
  const ors: string[] = []
  if (phone) ors.push(`phone_norm.eq.${phone}`)
  if (ah) ors.push(`address_hash.eq.${ah}`)
  const { data, error } = await sb.from('cod_blocklist').select('phone_norm, address_hash, reason').is('unblocked_at', null).or(ors.join(',')).limit(1)
  if (error || !data?.length) return { blocked: false }
  const row = data[0] as { phone_norm: string | null; address_hash: string | null; reason: string | null }
  return { blocked: true, reason: row.reason, by: phone && row.phone_norm === phone ? 'phone' : 'address' }
}

export async function blockCod(sb: SB, p: { phone?: string | null; address?: string | null; postcode?: string | null; reason?: string | null; orderRef?: string | null; by?: string | null }): Promise<{ id: string } | { error: string }> {
  const phone = normalizePhone(p.phone ?? null) || null
  const ah = addressHash(p.address, p.postcode)
  if (!phone && !ah) return { error: 'Perlu nombor telefon sah atau alamat' }
  const { data, error } = await sb.from('cod_blocklist').insert({
    phone_norm: phone, address_hash: ah, address_text: p.address?.trim().slice(0, 300) || null,
    reason: p.reason?.trim().slice(0, 200) || 'Ditolak semasa penghantaran COD', order_ref: p.orderRef?.slice(0, 40) || null, created_by: p.by ?? null,
  }).select('id').single()
  if (error) return { error: error.message }
  return { id: data.id as string }
}

export async function unblockCod(sb: SB, id: string, by: string | null): Promise<string | null> {
  const { error } = await sb.from('cod_blocklist').update({ unblocked_at: new Date().toISOString(), unblocked_by: by }).eq('id', id).is('unblocked_at', null)
  return error ? error.message : null
}
