import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdminUser } from '@/lib/supabase/require-admin'
import { createClient } from '@/lib/supabase/server'
import { revalidateStorefront } from '@/lib/revalidate-store'
import { NextResponse } from 'next/server'

async function adminCheck() {
  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return null
  const supabase = createAdminClient()
  return (await isSuperAdminUser(supabase, user.id)) ? supabase : null   // 179: super admin sahaja
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; variantId: string }> }
) {
  const { variantId } = await params
  const supabase = await adminCheck()
  if (!supabase) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json()
  const update: Record<string, unknown> = {}
  if (body.name !== undefined) update.name = body.name
  if (body.price !== undefined) update.price = Number(body.price)
  if (body.compare_price !== undefined) update.compare_price = body.compare_price ? Number(body.compare_price) : null
  if (body.weight_grams !== undefined) update.weight_grams = body.weight_grams ? Number(body.weight_grams) : null
  if (body.stock !== undefined) update.stock = Number(body.stock)
  if (body.sku !== undefined) update.sku = body.sku || null
  if (body.is_active !== undefined) update.is_active = body.is_active
  if (body.options !== undefined) update.options = body.options && typeof body.options === 'object' && !Array.isArray(body.options) ? body.options : null
  if (body.sort_order !== undefined) update.sort_order = Number(body.sort_order)
  if (body.free_shipping !== undefined) update.free_shipping = !!body.free_shipping

  const { error } = await supabase.from('product_variants').update(update).eq('id', variantId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  revalidateStorefront()
  return NextResponse.json({ ok: true })
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; variantId: string }> }
) {
  const { variantId } = await params
  const supabase = await adminCheck()
  if (!supabase) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Cuba hard-delete dulu — variasi yang belum ada order terus dibuang bersih.
  const { error } = await supabase.from('product_variants').delete().eq('id', variantId)
  if (error) {
    // 23503 = foreign_key_violation: variasi ni dirujuk order lama
    // (lp_guest_orders.variant_id NO ACTION). Hard-delete akan buang sejarah
    // P&L/kos (cascade) — jadi soft-delete: sorok tapi kekalkan sejarah.
    if (error.code === '23503') {
      const { error: softErr } = await supabase
        .from('product_variants')
        .update({ deleted_at: new Date().toISOString(), is_active: false })
        .eq('id', variantId)
      if (softErr) return NextResponse.json({ error: softErr.message }, { status: 500 })
      revalidateStorefront()
      return NextResponse.json({ ok: true, soft: true })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  revalidateStorefront()
  return NextResponse.json({ ok: true })
}
