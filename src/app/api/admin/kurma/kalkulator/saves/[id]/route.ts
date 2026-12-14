export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Satu simpanan Kalkulator Custom Gift:
// GET    → { save } (dengan history)
// PATCH  → { label?, items?, sheet_fetched_at?, quotation_id? } → { save }; items berubah → versi lama masuk history (maks 20)
//          quotation_id sahaja (dari editor sebut harga) = pautan, bukan kemaskini (updated_at kekal)
// DELETE → { ok }
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import type { CalcSaveHistoryEntry } from '@/lib/gift-calc-core'
import { CALC_SAVE_COLS, MAX_SAVE_HISTORY, adminDisplayName, getCalcSave, isNoTableError, isUuid, noTableResponse, parseSaveBody, rowToSave } from '@/lib/gift-calc-saves-server'

type Ctx = { params: Promise<{ id: string }> }
const notFound = () => NextResponse.json({ error: 'Simpanan tidak dijumpai' }, { status: 404 })

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const save = await getCalcSave(supabase!, id)
  if (!save) return notFound()
  return NextResponse.json({ save })
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params
  if (!isUuid(id)) return notFound()
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const parsed = parseSaveBody(await req.json().catch(() => null), false)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const v = parsed.value
  if (v.label === undefined && v.items === undefined && v.quotation_id === undefined) return NextResponse.json({ error: 'Tiada perubahan' }, { status: 400 })

  const { data: cur, error: e0 } = await supabase!.from('gift_calc_saves').select('*').eq('id', id).maybeSingle()
  if (e0) return isNoTableError(e0) ? noTableResponse() : NextResponse.json({ error: e0.message }, { status: 500 })
  if (!cur) return notFound()

  const patch: Record<string, unknown> = {}
  if (v.label !== undefined || v.items !== undefined) {
    patch.updated_by = user!.id
    patch.updated_by_name = await adminDisplayName(supabase!, user!.id, user!.email ?? null)
    patch.updated_at = new Date().toISOString()
    if (v.label !== undefined) patch.label = v.label
    if (v.items !== undefined) {
      patch.items = v.items
      if (v.sheet_fetched_at !== undefined) patch.sheet_fetched_at = v.sheet_fetched_at
      if (JSON.stringify(cur.items ?? []) !== JSON.stringify(v.items)) {
        // Versi lama → sejarah (terbaru dahulu) supaya kos/untung yang pernah dijanjikan boleh dirujuk
        const prev: CalcSaveHistoryEntry = { saved_at: String(cur.updated_at), by: cur.updated_by_name ?? cur.created_by_name ?? null, sheet_fetched_at: cur.sheet_fetched_at ?? null, items: Array.isArray(cur.items) ? cur.items : [] }
        patch.history = [prev, ...(Array.isArray(cur.history) ? cur.history : [])].slice(0, MAX_SAVE_HISTORY)
      }
    }
  }
  if (v.quotation_id !== undefined) patch.quotation_id = v.quotation_id

  const { data, error } = await supabase!.from('gift_calc_saves').update(patch).eq('id', id).select(`${CALC_SAVE_COLS},history`).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (v.items !== undefined) console.info('[gift-calc-saves] dikemaskini', { id, items: v.items.length, by: user!.email ?? null })
  return NextResponse.json({ save: rowToSave(data) })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params
  if (!isUuid(id)) return notFound()
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const { error, count } = await supabase!.from('gift_calc_saves').delete({ count: 'exact' }).eq('id', id)
  if (error) return isNoTableError(error) ? noTableResponse() : NextResponse.json({ error: error.message }, { status: 500 })
  if (!count) return notFound()
  console.info('[gift-calc-saves] dipadam', { id, by: user!.email ?? null })
  return NextResponse.json({ ok: true })
}
