import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sanitizeSaveItems, type CalcSave, type CalcSaveHistoryEntry, type CalcSaveItem } from './gift-calc-core'

// Simpanan Kalkulator Custom Gift — jadual gift_calc_saves (migration 186).
// Team sale simpan senarai item + snapshot kos/harga/margin masa simpan, kemaskini kemudian (versi lama → history),
// pautkan ke sebut harga (quotation_id diisi editor selepas cipta). Semua admin (sama seperti page kalkulator).
// Pembacaan TOLERAN: jadual belum wujud → null (page/API beri petunjuk "jalankan migration 186", bukan ralat 500).
export const CALC_SAVE_COLS = 'id,label,items,sheet_fetched_at,quotation_id,created_by_name,updated_by_name,created_at,updated_at,quotation:quotations(quote_number,status)'
export const MAX_SAVE_HISTORY = 20
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
/** Jadual belum wujud = migration 186 belum dijalankan: Postgres 42P01 "relation does not exist" atau PostgREST PGRST205 "Could not find the table … in the schema cache". */
export const isNoTableError = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''))
export const noTableResponse = () => NextResponse.json({ error: 'Jadual simpanan belum wujud — jalankan migration 186 (supabase/186_gift_calc_saves.sql)', code: 'NO_TABLE' }, { status: 503 })

type Sb = SupabaseClient
type Row = Record<string, unknown>
type QuotationRef = { quote_number?: string | null; status?: string | null }

export function rowToSave(r: Row): CalcSave {
  const q = r.quotation as QuotationRef | QuotationRef[] | null | undefined
  const quotation = Array.isArray(q) ? (q[0] ?? null) : (q ?? null)
  const history: CalcSaveHistoryEntry[] | undefined = Array.isArray(r.history)
    ? (r.history as Row[]).map(h => ({ saved_at: String(h.saved_at ?? ''), by: (h.by as string | null) ?? null, sheet_fetched_at: (h.sheet_fetched_at as string | null) ?? null, items: sanitizeSaveItems(h.items) ?? [] }))
    : undefined
  return {
    id: String(r.id), label: String(r.label ?? ''), items: sanitizeSaveItems(r.items) ?? [],
    sheet_fetched_at: (r.sheet_fetched_at as string | null) ?? null,
    quotation_id: (r.quotation_id as string | null) ?? null,
    quotation: quotation ? { quote_number: quotation.quote_number ?? null, status: quotation.status ?? null } : null,
    ...(history ? { history } : {}),
    created_by_name: (r.created_by_name as string | null) ?? null, updated_by_name: (r.updated_by_name as string | null) ?? null,
    created_at: String(r.created_at), updated_at: String(r.updated_at),
  }
}

/** Senarai terkini (tanpa history). null = jadual belum wujud. */
export async function listCalcSaves(sb: Sb, opts: { q?: string; limit?: number } = {}): Promise<CalcSave[] | null> {
  let query = sb.from('gift_calc_saves').select(CALC_SAVE_COLS).order('updated_at', { ascending: false }).limit(Math.min(200, opts.limit ?? 50))
  const q = (opts.q ?? '').replace(/[%,()]/g, ' ').trim()
  if (q.length >= 2) query = query.or(`label.ilike.%${q}%,created_by_name.ilike.%${q}%,updated_by_name.ilike.%${q}%`)
  const { data, error } = await query
  if (error) { if (!isNoTableError(error)) console.warn('[gift-calc-saves] senarai gagal', error.message); return null }
  return (data as Row[]).map(rowToSave)
}

/** Satu simpanan penuh (dengan history). */
export async function getCalcSave(sb: Sb, id: string): Promise<CalcSave | null> {
  if (!isUuid(id)) return null
  const { data, error } = await sb.from('gift_calc_saves').select(`${CALC_SAVE_COLS},history`).eq('id', id).maybeSingle()
  if (error || !data) return null
  return rowToSave(data as Row)
}

export async function adminDisplayName(sb: Sb, userId: string, fallback: string | null): Promise<string | null> {
  const { data } = await sb.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  const n = typeof data?.full_name === 'string' ? data.full_name.trim() : ''
  return n || fallback
}

export interface SaveBody { label?: string; items?: CalcSaveItem[]; sheet_fetched_at?: string | null; quotation_id?: string | null }
/** Sahkan muatan POST (create = label & items wajib) / PATCH (semua pilihan; quotation_id null = buang pautan). */
export function parseSaveBody(body: unknown, create: boolean): { ok: true; value: SaveBody } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Data tidak sah' }
  const b = body as Row
  const value: SaveBody = {}
  if (b.label !== undefined || create) {
    const label = typeof b.label === 'string' ? b.label.trim().slice(0, 120) : ''
    if (!label) return { ok: false, error: 'Nama simpanan diperlukan' }
    value.label = label
  }
  if (b.items !== undefined || create) {
    const items = sanitizeSaveItems(b.items)
    if (!items || !items.length) return { ok: false, error: 'Senarai item tidak sah atau kosong' }
    value.items = items
  }
  if (b.sheet_fetched_at !== undefined) {
    const v = b.sheet_fetched_at
    value.sheet_fetched_at = typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null
  }
  if (b.quotation_id !== undefined) {
    if (b.quotation_id === null) value.quotation_id = null
    else if (isUuid(b.quotation_id)) value.quotation_id = b.quotation_id
    else return { ok: false, error: 'quotation_id tidak sah' }
  }
  return { ok: true, value }
}
