export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Simpanan Kalkulator Custom Gift (gift_calc_saves, migration 186) — semua admin, sama seperti page kalkulator.
// GET  ?q=   → { saves } (50 terkini, tanpa history)
// POST       → { label, items, sheet_fetched_at } → { save }
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { CALC_SAVE_COLS, adminDisplayName, isNoTableError, listCalcSaves, noTableResponse, parseSaveBody, rowToSave } from '@/lib/gift-calc-saves-server'

export async function GET(req: Request) {
  const { supabase, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const q = new URL(req.url).searchParams.get('q') ?? ''
  const saves = await listCalcSaves(supabase!, { q, limit: 50 })
  if (!saves) return noTableResponse()
  return NextResponse.json({ saves })
}

export async function POST(req: Request) {
  const { supabase, user, forbidden } = await requireAdmin()
  if (forbidden) return forbidden
  const parsed = parseSaveBody(await req.json().catch(() => null), true)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { label, items, sheet_fetched_at } = parsed.value
  const name = await adminDisplayName(supabase!, user!.id, user!.email ?? null)
  const { data, error } = await supabase!.from('gift_calc_saves')
    .insert({ label, items, sheet_fetched_at: sheet_fetched_at ?? null, created_by: user!.id, created_by_name: name, updated_by: user!.id, updated_by_name: name })
    .select(`${CALC_SAVE_COLS},history`).single()
  if (error) return isNoTableError(error) ? noTableResponse() : NextResponse.json({ error: error.message }, { status: 500 })
  console.info('[gift-calc-saves] dicipta', { id: data.id, items: items!.length, by: user!.email ?? null })
  return NextResponse.json({ save: rowToSave(data) }, { status: 201 })
}
