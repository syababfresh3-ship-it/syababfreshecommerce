import type { SupabaseClient } from '@supabase/supabase-js'
import { reverseOrderLoyalty, reverseLpLoyalty } from '@/lib/loyalty-reverse'

// Tempahan atomik mata & guna promo semasa pesanan DIBUAT (Fasa 2 keselamatan, migration 194).
// Dulu ditolak lewat (finalize dicetus pelayar / bayaran / kelulusan) → baki mata sama boleh dibelanja pada
// beberapa pesanan serentak, dan kod max_uses=1 boleh diguna banyak kali sebelum mana-mana disahkan.
//
// Kontrak:
//  • reservePoints → tolak baki secara atomik (RPC reserve_points). Pemanggil MESTI kemudian rekod lejar 'redeem'
//    dalam format yang dikenali reverseOrderLoyalty / reverseLpLoyalty, dan set points_reserved_at pada pesanan:
//      kedai : loyalty_transactions { order_id: <orders.id>, type: 'redeem', points: -N, description: `Redeem N mata untuk <order_number>` }
//      LP    : loyalty_transactions { order_id: null, type: 'redeem', points: -N, description: `Redeem N mata untuk LP <order_number>` }
//  • claimPromo → tambah uses_count secara atomik jika belum capai max_uses (RPC claim_promo_use). Pemanggil set
//    promo_claimed_at pada pesanan.
//  • Laluan lama (finalize, order-confirm, order-approval, LP COD) MESTI langkau tolak mata / tambah guna promo bila
//    points_reserved_at / promo_claimed_at sudah diset.
//  • releaseOrderHolds → panggil pada SETIAP pembatalan pesanan yang belum selesai (pelanggan batal, admin batal/tolak,
//    luput tidak dibayar, stok tak cukup semasa finalize, bayaran gagal). Idempoten.
// 'unsupported' = migration 194 belum dijalankan → pemanggil teruskan kelakuan lama (tiada bendera).

type SB = SupabaseClient
const isMissing = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42703' || e.code === 'PGRST204' || /does not exist|Could not find/i.test(e.message ?? ''))

export async function reservePoints(sb: SB, userId: string, points: number): Promise<'ok' | 'insufficient' | 'unsupported'> {
  if (!(points > 0)) return 'ok'
  const { data, error } = await sb.rpc('reserve_points', { p_user: userId, p_points: Math.floor(points) })
  if (error) return isMissing(error) ? 'unsupported' : 'insufficient'
  return data === true ? 'ok' : 'insufficient'
}

export async function claimPromo(sb: SB, promoId: string): Promise<'ok' | 'exhausted' | 'unsupported'> {
  const { data, error } = await sb.rpc('claim_promo_use', { p_promo: promoId })
  if (error) return isMissing(error) ? 'unsupported' : 'exhausted'
  return data === true ? 'ok' : 'exhausted'
}

/** Pulangkan mata yang ditempah & guna promo yang dituntut untuk pesanan yang dibatalkan sebelum selesai. Idempoten, toleran. */
export async function releaseOrderHolds(sb: SB, source: 'order' | 'lp_guest', orderId: string): Promise<void> {
  try {
    const table = source === 'order' ? 'orders' : 'lp_guest_orders'
    const { data: o, error } = await sb.from(table)
      .select('id, order_number, user_id, total, points_used, points_reserved_at, promo_code_id, promo_claimed_at, promo_released_at')
      .eq('id', orderId).maybeSingle()
    if (error || !o) return
    const row = o as { id: string; order_number: string; user_id: string | null; total: number; points_used: number | null; points_reserved_at: string | null; promo_code_id: string | null; promo_claimed_at: string | null; promo_released_at: string | null }
    if (row.points_reserved_at && Number(row.points_used ?? 0) > 0 && row.user_id) {
      if (source === 'order') await reverseOrderLoyalty(sb, { id: row.id, order_number: row.order_number, user_id: row.user_id, total: row.total })
      else await reverseLpLoyalty(sb, { id: row.id, order_number: row.order_number, total: row.total })
    }
    if (row.promo_code_id && row.promo_claimed_at && !row.promo_released_at) {
      const { data: marked } = await sb.from(table).update({ promo_released_at: new Date().toISOString() })
        .eq('id', row.id).is('promo_released_at', null).select('id')
      if (marked && marked.length) await sb.rpc('release_promo_use', { p_promo: row.promo_code_id })
    }
  } catch (err) {
    console.error('[order-holds] release gagal:', (err as Error)?.message)
  }
}
