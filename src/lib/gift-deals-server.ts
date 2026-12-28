// Pipeline Gift Kurma — helper server (jadual gift_deals/gift_deal_events, migration 147).
// Hook dari modul sebut harga adalah best-effort: jadual tiada / ralat → sebut harga tetap jalan.
import { INVOICE_REF_EVENT_TYPES, invoiceRefFromEvents, type Quotation, type QuotationInvoiceRef } from '@/lib/quotation'
import {
  ALL_STAGES, type DealEvent, type DealOwner, type DealQuotationInfo, type DealRow, type DealStage, type GiftDeal,
  advanceStage, balanceDue, dealAlerts, dealTitle, depositDue, r2, stageAfterBalance, stageAfterDelivered, stageAfterDeposit, stageAfterInvoice,
} from '@/lib/gift-deals'
import { isRefrensConfigured, listPayments, recordPayment, type PaymentMethod } from '@/lib/refrens'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SB = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const num = (v: unknown, d: number | null = 0) => { const n = Number(v); return Number.isFinite(n) && v !== null && v !== undefined && v !== '' ? n : d }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function rowToDeal(r: Row): GiftDeal {
  return {
    id: r.id, quotation_id: r.quotation_id ?? null, gift_order_id: r.gift_order_id ?? null, owner_id: r.owner_id ?? null, customer_id: r.customer_id ?? null, client: r.client ?? {}, title: r.title ?? null,
    packer_id: r.packer_id ?? null, packer_assigned_at: r.packer_assigned_at ?? null, packed_at: r.packed_at ?? null, pack_notes: r.pack_notes ?? null,
    stage: (ALL_STAGES.includes(r.stage) ? r.stage : 'quote') as DealStage, amount: num(r.amount) as number, accepted_at: r.accepted_at ?? null,
    deposit_pct: num(r.deposit_pct, 50) as number, deposit_paid_at: r.deposit_paid_at ?? null, deposit_amount: num(r.deposit_amount, null), deposit_source: r.deposit_source ?? null, deposit_ref: r.deposit_ref ?? null,
    balance_paid_at: r.balance_paid_at ?? null, balance_amount: num(r.balance_amount, null), balance_source: r.balance_source ?? null, balance_ref: r.balance_ref ?? null,
    po_number: r.po_number ?? null, po_file_url: r.po_file_url ?? null,
    artwork_approved_at: r.artwork_approved_at ?? null, artwork_by: r.artwork_by ?? null, artwork_file_url: r.artwork_file_url ?? null,
    production_due: r.production_due ?? null, needed_by: r.needed_by ?? null,
    delivered_at: r.delivered_at ?? null, delivery_method: r.delivery_method ?? null, tracking_no: r.tracking_no ?? null, pod_url: r.pod_url ?? null, received_by: r.received_by ?? null,
    next_action: r.next_action ?? null, next_action_at: r.next_action_at ?? null, lost_reason: r.lost_reason ?? null, notes: r.notes ?? null,
    created_at: r.created_at, updated_at: r.updated_at,
  }
}
export async function logDealEvent(sb: SB, dealId: string, type: string, meta: Record<string, unknown> = {}, actor: string | null = null) {
  try { await sb.from('gift_deal_events').insert({ deal_id: dealId, type, meta, actor }) } catch { /* best-effort */ }
}

// ── Lampirkan sebut harga + invois Refrens + amaran ────────────────────────
async function attach(sb: SB, deals: GiftDeal[]): Promise<DealRow[]> {
  const qids = deals.map(d => d.quotation_id).filter(Boolean) as string[]
  const quotes = new Map<string, DealQuotationInfo>()
  const invoices = new Map<string, QuotationInvoiceRef>()
  if (qids.length) {
    const { data: qs } = await sb.from('quotations').select('id, quote_number, status, valid_until, issued_at, share_token').in('id', qids)
    for (const q of qs ?? []) quotes.set(q.id, { quote_number: q.quote_number, status: q.status, valid_until: q.valid_until, issued_at: q.issued_at, share_token: q.share_token })
    const { data: evs } = await sb.from('quotation_events').select('quotation_id, type, meta, created_at').in('quotation_id', qids).in('type', [...INVOICE_REF_EVENT_TYPES]).order('created_at', { ascending: false })
    const byQ = new Map<string, Row[]>()
    for (const ev of evs ?? []) { const arr = byQ.get(ev.quotation_id) ?? []; arr.push(ev); byQ.set(ev.quotation_id, arr) }
    for (const [qid, arr] of byQ) { const ref = invoiceRefFromEvents(arr as never); if (ref) invoices.set(qid, ref) }
  }
  // Nama sales pemilik (profiles) + PIC pack (gift_packers — team packer, bukan admin; migration 153)
  const people = new Map<string, DealOwner>()
  const ownerIds = [...new Set(deals.map(d => d.owner_id).filter(Boolean) as string[])]
  if (ownerIds.length) {
    const { data: ps } = await sb.from('profiles').select('id, full_name, email').in('id', ownerIds)
    for (const p of ps ?? []) people.set(p.id, { id: p.id, name: (p.full_name as string) || (p.email as string) || 'Admin' })
  }
  const packers = new Map<string, DealOwner>()
  const packerIds = [...new Set(deals.map(d => d.packer_id).filter(Boolean) as string[])]
  if (packerIds.length) {
    const { data: ps } = await sb.from('gift_packers').select('id, name').in('id', packerIds)   // jadual tiada (153 belum) → null → nama kosong
    for (const p of ps ?? []) packers.set(p.id, { id: p.id, name: (p.name as string) || 'Packer' })
  }
  const now = new Date()
  return deals.map(d => {
    const q = d.quotation_id ? quotes.get(d.quotation_id) ?? null : null
    const inv = d.quotation_id ? invoices.get(d.quotation_id) ?? null : null
    return { ...d, quotation: q, invoice: inv, alerts: dealAlerts(d, q, inv, now), owner: d.owner_id ? people.get(d.owner_id) ?? null : null, packer: d.packer_id ? packers.get(d.packer_id) ?? null : null }
  })
}

// Insert/update yang toleran lajur belum wujud (migration 148/149): buang lajur yang disebut ralat, cuba lagi.
const MISSING_COL_RE = /'([a-z_]+)' column|column "?([a-z_]+)"? (?:of relation )?.*does not exist/i
async function insertTolerant(sb: SB, table: string, row: Row): Promise<{ data: Row | null; error: { code?: string; message?: string } | null }> {
  const r = { ...row }
  for (let i = 0; i < 4; i++) {
    const res = await sb.from(table).insert(r).select('*').single()
    if (!res.error) return res
    const m = MISSING_COL_RE.exec(res.error.message ?? '')
    const col = m?.[1] ?? m?.[2]
    if ((res.error.code === '42703' || res.error.code === 'PGRST204') && col && col in r) { delete r[col]; continue }
    return res
  }
  return { data: null, error: { message: 'insert gagal' } }
}

export async function listDeals(sb: SB, opts: { scope?: string; q?: string; owner?: string | null; packer?: string | null }): Promise<DealRow[]> {
  let query = sb.from('gift_deals').select('*').order('needed_by', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).limit(500)
  if (opts.owner && UUID_RE.test(opts.owner)) query = query.eq('owner_id', opts.owner)
  if (opts.packer && UUID_RE.test(opts.packer)) query = query.eq('packer_id', opts.packer)   // tugasan pack (migration 150)
  const scope = opts.scope ?? 'active'
  if (scope === 'active') query = query.not('stage', 'in', '("done","lost")')
  else if (scope === 'done' || scope === 'lost') query = query.eq('stage', scope)
  const term = (opts.q ?? '').replace(/[,()*\\%]/g, ' ').trim()
  if (term.length >= 2) query = query.or(`title.ilike.%${term}%,client->>company.ilike.%${term}%,client->>name.ilike.%${term}%,po_number.ilike.%${term}%`)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return attach(sb, (data ?? []).map(rowToDeal))
}
export async function loadDeal(sb: SB, id: string): Promise<GiftDeal | null> {
  if (!UUID_RE.test(id)) return null
  const { data } = await sb.from('gift_deals').select('*').eq('id', id).maybeSingle()
  return data ? rowToDeal(data) : null
}
export async function loadDealRow(sb: SB, id: string): Promise<(DealRow & { events: DealEvent[] }) | null> {
  const d = await loadDeal(sb, id)
  if (!d) return null
  const [row] = await attach(sb, [d])
  const { data: evs } = await sb.from('gift_deal_events').select('id, type, meta, actor, created_at').eq('deal_id', id).order('created_at', { ascending: false }).limit(100)
  return { ...row, events: (evs ?? []) as DealEvent[] }
}

// ── Hook dari sebut harga (best-effort) ───────────────────────────────────
const isMissingColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /gift_order_id/.test(e.message ?? ''))

export async function ensureDealForQuotation(sb: SB, q: Quotation, actor: string | null): Promise<string | null> {
  try {
    const { data: existing } = await sb.from('gift_deals').select('id').eq('quotation_id', q.id).maybeSingle()
    if (existing?.id) return existing.id
    let depositPct = 50
    const giftOrderId = q.source_type === 'gift_order' && q.source_id ? q.source_id : null
    if (giftOrderId) {
      const { data: o } = await sb.from('gift_orders').select('deposit_pct').eq('id', giftOrderId).maybeSingle()
      if (o && Number.isFinite(Number(o.deposit_pct))) depositPct = Number(o.deposit_pct)
      // Deal untuk tempahan web yang sama sudah wujud (deposit online) → pautkan sebut harga ini padanya.
      try {
        const { data: byOrder } = await sb.from('gift_deals').select('id, quotation_id, amount').eq('gift_order_id', giftOrderId).maybeSingle()
        if (byOrder?.id && !byOrder.quotation_id) {
          await sb.from('gift_deals').update({ quotation_id: q.id, title: dealTitle(q.client, q.items[0]?.name, q.items.length), amount: r2(q.total) || byOrder.amount, needed_by: q.needed_by ?? undefined, updated_at: new Date().toISOString() }).eq('id', byOrder.id)
          await logDealEvent(sb, byOrder.id, 'edited', { linked_quotation: q.quote_number }, actor)
          return byOrder.id
        }
      } catch { /* lajur gift_order_id belum ada (migration 148) */ }
    }
    const row: Row = {
      quotation_id: q.id, customer_id: q.customer_id, client: q.client, title: dealTitle(q.client, q.items[0]?.name, q.items.length),
      stage: 'quote', amount: r2(q.total), accepted_at: q.accepted_at, deposit_pct: depositPct, needed_by: q.needed_by ?? null,
      ...(giftOrderId ? { gift_order_id: giftOrderId } : {}),
      ...(q.created_by ? { owner_id: q.created_by, created_by: q.created_by } : {}),   // sales pemilik deal = pengeluar sebut harga
    }
    const { data, error } = await insertTolerant(sb, 'gift_deals', row)
    if (error || !data) { if (error?.code !== '23505') console.warn('[gift-deals] cipta deal gagal', error?.message); return null }
    await logDealEvent(sb, data.id, 'created', { quote_number: q.quote_number, amount: row.amount }, actor)
    return data.id as string
  } catch (e) { console.warn('[gift-deals] hook', (e as Error).message); return null }
}

/** Tempahan web (Studio) bayar deposit/baki online melalui CHIP → deal lahir/dikemas kini automatik (best-effort). */
export async function ensureDealForGiftOrderPayment(sb: SB, giftOrderId: string, kind: 'deposit' | 'balance'): Promise<void> {
  try {
    const { data: o } = await sb.from('gift_orders')
      .select('id, order_number, name, phone, email, company, address, postcode, quantity, total, deposit_pct, deposit_amount, balance, config')
      .eq('id', giftOrderId).maybeSingle()
    if (!o) return
    const now = new Date().toISOString()
    const cfg = (o.config ?? {}) as Record<string, unknown>
    const what = typeof cfg.kurma_name === 'string' ? `Custom Gift Box${cfg.weight ? ` ${cfg.weight}` : ''} — ${cfg.kurma_name} × ${o.quantity}` : `Gift Box × ${o.quantity}`
    const client = { company: o.company ?? null, name: o.name, phone: o.phone, email: o.email ?? null, address: [o.address, o.postcode].filter(Boolean).join(', ') || null }
    const payment: Row = kind === 'deposit'
      ? { deposit_paid_at: now, deposit_amount: r2(Number(o.deposit_amount) || 0), deposit_source: 'chip' }
      : { balance_paid_at: now, balance_amount: r2(Number(o.balance) || 0), balance_source: 'chip' }

    // Deal sedia ada ikut gift_order_id, atau ikut sebut harga yang dibuat dari enquiry ini.
    let deal: GiftDeal | null = null
    try { const { data } = await sb.from('gift_deals').select('*').eq('gift_order_id', o.id).maybeSingle(); if (data) deal = rowToDeal(data) } catch { /* migration 148 belum */ }
    if (!deal) {
      const { data: qs } = await sb.from('quotations').select('id').eq('source_type', 'gift_order').eq('source_id', o.id).limit(1)
      if (qs?.[0]?.id) { const { data } = await sb.from('gift_deals').select('*').eq('quotation_id', qs[0].id).maybeSingle(); if (data) deal = rowToDeal(data) }
    }
    if (deal) {
      const upd: Row = { ...payment, updated_at: now }
      if (kind === 'deposit' && deal.deposit_paid_at) delete upd.deposit_paid_at
      if (kind === 'balance' && deal.balance_paid_at) delete upd.balance_paid_at
      upd.stage = kind === 'deposit' ? stageAfterDeposit(deal) : stageAfterBalance(deal)
      if (!deal.gift_order_id) upd.gift_order_id = o.id
      let { error } = await sb.from('gift_deals').update(upd).eq('id', deal.id)
      if (error && isMissingColumn(error)) { delete upd.gift_order_id; ({ error } = await sb.from('gift_deals').update(upd).eq('id', deal.id)) }
      if (!error) await logDealEvent(sb, deal.id, 'payment', { kind, amount: payment.deposit_amount ?? payment.balance_amount, method: 'CHIP', source: 'chip', order: o.order_number }, 'system')
      return
    }
    const row: Row = {
      gift_order_id: o.id, client, title: `${what} — ${(o.company || o.name || 'Klien').trim()}`.slice(0, 160),
      stage: kind === 'deposit' ? 'deposit' : 'balance', amount: r2(Number(o.total) || 0), deposit_pct: Number(o.deposit_pct) || 50,
      needed_by: typeof cfg.needed_by === 'string' && /^\d{4}-\d{2}-\d{2}/.test(cfg.needed_by) ? cfg.needed_by.slice(0, 10) : null,
      ...payment,
    }
    const { data, error } = await insertTolerant(sb, 'gift_deals', row)
    if (error || !data) { if (error?.code !== '23505') console.warn('[gift-deals] deal dari bayaran web gagal', error?.message); return }
    await logDealEvent(sb, data.id, 'created', { from: 'gift_order', order: o.order_number, kind }, 'system')
    await logDealEvent(sb, data.id, 'payment', { kind, amount: payment.deposit_amount ?? payment.balance_amount, method: 'CHIP', source: 'chip', order: o.order_number }, 'system')
  } catch (e) { console.warn('[gift-deals] hook bayaran web', (e as Error).message) }
}
async function dealByQuotation(sb: SB, quotationId: string): Promise<GiftDeal | null> {
  try { const { data } = await sb.from('gift_deals').select('*').eq('quotation_id', quotationId).maybeSingle(); return data ? rowToDeal(data) : null } catch { return null }
}
export async function markDealAccepted(sb: SB, quotationId: string, at: string, by: string | null) {
  const d = await dealByQuotation(sb, quotationId); if (!d) return
  try {
    await sb.from('gift_deals').update({ accepted_at: at, updated_at: new Date().toISOString() }).eq('id', d.id)
    await logDealEvent(sb, d.id, 'accepted', { by }, 'client')
  } catch { /* best-effort */ }
}
export async function markDealInvoice(sb: SB, quotationId: string, invoiceNumber: string, actor: string | null) {
  const d = await dealByQuotation(sb, quotationId); if (!d) return
  const stage = stageAfterInvoice(d)
  try {
    await sb.from('gift_deals').update({ stage, updated_at: new Date().toISOString() }).eq('id', d.id)
    await logDealEvent(sb, d.id, 'stage', { to: stage, invoice: invoiceNumber }, actor)
  } catch { /* best-effort */ }
}
/** "Betulkan invois": invois Refrens diganti — amaun deal ikut jumlah baharu sahaja. Peringkat TIDAK berundur,
 *  tiada deal baharu (deal dicari ikut quotation_id). Best-effort. */
export async function markDealInvoiceReplaced(sb: SB, quotationId: string, p: { oldNumber: string; newNumber: string; newTotal: number }, actor: string | null) {
  const d = await dealByQuotation(sb, quotationId); if (!d) return
  try {
    const amount = r2(p.newTotal)
    if (Math.abs(amount - d.amount) > 0.001) await sb.from('gift_deals').update({ amount, updated_at: new Date().toISOString() }).eq('id', d.id)
    await logDealEvent(sb, d.id, 'edited', { invoice_replaced: { from: p.oldNumber, to: p.newNumber }, amount_from: d.amount, amount_to: amount }, actor)
  } catch { /* best-effort */ }
}
export async function markDealLost(sb: SB, quotationId: string, reason: string, actor: string | null) {
  const d = await dealByQuotation(sb, quotationId); if (!d || d.stage === 'done') return
  try {
    await sb.from('gift_deals').update({ stage: 'lost', lost_reason: d.lost_reason ?? reason, updated_at: new Date().toISOString() }).eq('id', d.id)
    await logDealEvent(sb, d.id, 'stage', { to: 'lost', reason }, actor)
  } catch { /* best-effort */ }
}

// ── PATCH medan manual ─────────────────────────────────────────────────────
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null
const dateOrNull = (v: unknown) => (typeof v === 'string' && DATE_RE.test(v)) ? v : null
const tsOrNull = (v: unknown) => { if (typeof v !== 'string' || !v) return null; const d = new Date(v.length === 10 ? v + 'T12:00:00' : v); return isNaN(d.getTime()) ? null : d.toISOString() }
export function parseDealPatch(body: Row): { ok: true; patch: Row; stageTouched: boolean } | { ok: false; error: string } {
  const p: Row = {}
  const has = (k: string) => body[k] !== undefined
  if (has('stage')) { if (!ALL_STAGES.includes(body.stage)) return { ok: false, error: 'Peringkat tidak sah' }; p.stage = body.stage }
  if (has('title')) p.title = str(body.title, 160)
  if (has('owner_id')) { const v = body.owner_id; if (v === null || v === '') p.owner_id = null; else if (typeof v === 'string' && UUID_RE.test(v)) p.owner_id = v; else return { ok: false, error: 'Pemilik tidak sah' } }
  if (has('packer_id')) { const v = body.packer_id; if (v === null || v === '') p.packer_id = null; else if (typeof v === 'string' && UUID_RE.test(v)) p.packer_id = v; else return { ok: false, error: 'PIC pack tidak sah' } }
  if (has('pack_notes')) p.pack_notes = str(body.pack_notes, 2000)
  if (has('packed_at')) p.packed_at = tsOrNull(body.packed_at)
  if (has('deposit_pct')) { const n = Math.round(Number(body.deposit_pct)); if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, error: 'Peratus deposit 0–100' }; p.deposit_pct = n }
  for (const k of ['po_number', 'artwork_by', 'tracking_no', 'received_by', 'next_action', 'lost_reason', 'delivery_method']) if (has(k)) p[k] = str(body[k], 200)
  for (const k of ['po_file_url', 'artwork_file_url', 'pod_url']) if (has(k)) p[k] = str(body[k], 1000)
  if (has('notes')) p.notes = str(body.notes, 4000)
  for (const k of ['production_due', 'needed_by', 'next_action_at']) if (has(k)) p[k] = dateOrNull(body[k])
  for (const k of ['artwork_approved_at', 'delivered_at']) if (has(k)) p[k] = tsOrNull(body[k])
  if (p.stage === 'lost' && !p.lost_reason && !body.lost_reason) { /* sebab digalakkan, tidak dipaksa */ }
  return { ok: true, patch: p, stageTouched: has('stage') }
}
export async function patchDeal(sb: SB, d: GiftDeal, patch: Row, stageTouched: boolean, actor: string | null): Promise<GiftDeal> {
  const upd: Row = { ...patch, updated_at: new Date().toISOString() }
  // Auto maju (hanya bila admin tak tetapkan peringkat sendiri)
  if (!stageTouched) {
    let stage = d.stage
    if (patch.artwork_approved_at && !d.artwork_approved_at) stage = advanceStage(stage, 'artwork')
    if (patch.delivered_at && !d.delivered_at) stage = stageAfterDelivered({ stage, balance_paid_at: d.balance_paid_at })
    if (stage !== d.stage) upd.stage = stage
  }
  const packerChanged = patch.packer_id !== undefined && patch.packer_id !== (d.packer_id ?? null)
  if (packerChanged) upd.packer_assigned_at = patch.packer_id ? upd.updated_at : null
  let { data, error } = await sb.from('gift_deals').update(upd).eq('id', d.id).select('*').single()
  if (error && error.code === '23503' && /packer/.test(error.message ?? '')) throw new Error('PIC pack tidak sah — pilih packer dari senarai team packer (butang Packer di Pipeline; migration 153).')
  if (error && (error.code === '42703' || error.code === 'PGRST204') && /packer_id|packer_assigned_at|packed_at|pack_notes/.test(error.message ?? '')) {
    // Migration 150 belum dijalankan: kalau tiada nilai pack sebenar diubah, buang lajur itu & teruskan; kalau ada, beritahu.
    const PACK = ['packer_id', 'packer_assigned_at', 'packed_at', 'pack_notes']
    const realChange = PACK.some(k => upd[k] !== undefined && upd[k] !== null && upd[k] !== '')
    if (realChange) throw new Error(`Lajur PIC pack belum ada — jalankan migration 150 di SQL Editor (${error.message})`)
    for (const k of PACK) delete upd[k]
    ;({ data, error } = await sb.from('gift_deals').update(upd).eq('id', d.id).select('*').single())
  }
  if (error) throw new Error(error.message)
  const nd = rowToDeal(data)
  if (nd.stage !== d.stage) await logDealEvent(sb, d.id, 'stage', { from: d.stage, to: nd.stage, reason: patch.lost_reason ?? undefined }, actor)
  if (packerChanged) await logDealEvent(sb, d.id, 'packer', { from: d.packer_id ?? null, to: nd.packer_id ?? null }, actor)   // packer bukan pengguna admin → tiada push; sales beritahu sendiri
  if (patch.packed_at && !d.packed_at) await logDealEvent(sb, d.id, 'packed', { at: patch.packed_at }, actor)
  if (patch.delivered_at && !d.delivered_at) await logDealEvent(sb, d.id, 'delivered', { at: patch.delivered_at, method: nd.delivery_method, tracking: nd.tracking_no }, actor)
  if (patch.artwork_approved_at && !d.artwork_approved_at) await logDealEvent(sb, d.id, 'artwork', { at: patch.artwork_approved_at, by: nd.artwork_by }, actor)
  if (patch.owner_id !== undefined && patch.owner_id !== d.owner_id) await logDealEvent(sb, d.id, 'owner', { from: d.owner_id, to: patch.owner_id }, actor)
  const other = Object.keys(patch).filter(k => k in upd && !['delivered_at', 'artwork_approved_at', 'stage', 'owner_id', 'packer_id', 'packed_at'].includes(k))   // k in upd: lajur yang dibuang (migration belum) tak dilog
  if (other.length) await logDealEvent(sb, d.id, 'edited', { fields: other }, actor)
  // Tarikh perlu hantar disegerakkan balik ke sebut harga (best-effort)
  if (patch.needed_by !== undefined && d.quotation_id) { try { await sb.from('quotations').update({ needed_by: patch.needed_by }).eq('id', d.quotation_id) } catch { /* abaikan */ } }
  return nd
}

// ── Bayaran: manual (± rekod juga di Refrens) ──────────────────────────────
export async function recordDealPayment(sb: SB, d: GiftDeal, inv: QuotationInvoiceRef | null, p: { kind: 'deposit' | 'balance'; amount: number; date: string; method: string; ref?: string | null; also_refrens?: boolean }, actor: string | null) {
  const at = new Date(p.date + 'T12:00:00').toISOString()
  let refrensResult: 'recorded' | 'skipped' | 'failed' = 'skipped'
  if (p.also_refrens && inv?.id && isRefrensConfigured()) {
    try {
      const method = (p.method === 'CHIP' ? 'ACCOUNT_TRANSFER' : p.method) as PaymentMethod
      await recordPayment(inv.id, { amount: p.amount, paymentDate: at, paymentMethod: method, refId: p.ref ?? null, notes: `${p.kind === 'deposit' ? 'Deposit' : 'Baki'} — direkod dari Pipeline Gift (${actor ?? '-'})` }, `deal-${d.id}-${p.kind}-${p.date}-${p.amount.toFixed(2)}`)
      refrensResult = 'recorded'
    } catch (e) { refrensResult = 'failed'; console.warn('[gift-deals] rekod bayaran Refrens gagal', (e as Error).message) }
  }
  const source = refrensResult === 'recorded' ? 'manual+refrens' : 'manual'
  const upd: Row = p.kind === 'deposit'
    ? { deposit_paid_at: at, deposit_amount: r2(p.amount), deposit_source: source, deposit_ref: p.ref ?? null, stage: stageAfterDeposit(d) }
    : { balance_paid_at: at, balance_amount: r2(p.amount), balance_source: source, balance_ref: p.ref ?? null, stage: stageAfterBalance(d) }
  upd.updated_at = new Date().toISOString()
  const { data, error } = await sb.from('gift_deals').update(upd).eq('id', d.id).select('*').single()
  if (error) throw new Error(error.message)
  await logDealEvent(sb, d.id, 'payment', { kind: p.kind, amount: r2(p.amount), method: p.method, ref: p.ref ?? null, refrens: refrensResult }, actor)
  return { deal: rowToDeal(data), refrens: refrensResult }
}

// ── Segerak bayaran dari Refrens (invois berpaut) ──────────────────────────
export async function syncDealFromRefrens(sb: SB, d: GiftDeal, inv: QuotationInvoiceRef | null, actor: string | null) {
  if (!inv?.id) return { deal: d, changed: false, paid: 0, note: 'Tiada invois Refrens berpaut' }
  if (!isRefrensConfigured()) return { deal: d, changed: false, paid: 0, note: 'Refrens belum dikonfigurasi' }
  const payments = (await listPayments(inv.id)).filter(p => !p.isRemoved)
  const paid = r2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0))
  const first = payments.map(p => p.paymentDate ?? p.createdAt).filter(Boolean).sort()[0] ?? new Date().toISOString()
  const last = payments.map(p => p.paymentDate ?? p.createdAt).filter(Boolean).sort().slice(-1)[0] ?? new Date().toISOString()
  const upd: Row = {}
  let stage = d.stage
  const dep = depositDue(d)
  if (!d.deposit_paid_at && dep > 0 && paid >= dep - 0.01) { upd.deposit_paid_at = first; upd.deposit_amount = dep; upd.deposit_source = 'refrens'; stage = stageAfterDeposit({ stage }) }
  const depositPaidAmt = (d.deposit_paid_at || upd.deposit_paid_at) ? (Number(d.deposit_amount) || dep) : 0
  if (!d.balance_paid_at && paid >= d.amount - 0.01 && d.amount > 0) { upd.balance_paid_at = last; upd.balance_amount = r2(paid - depositPaidAmt); upd.balance_source = 'refrens'; stage = stageAfterBalance({ stage, delivered_at: d.delivered_at }) }
  if (stage !== d.stage) upd.stage = stage
  if (!Object.keys(upd).length) { await logDealEvent(sb, d.id, 'synced', { paid, changed: false }, actor); return { deal: d, changed: false, paid, note: `Dibayar di Refrens ${paid.toFixed(2)}; baki perlu ${balanceDue(d).toFixed(2)}` } }
  upd.updated_at = new Date().toISOString()
  const { data, error } = await sb.from('gift_deals').update(upd).eq('id', d.id).select('*').single()
  if (error) throw new Error(error.message)
  await logDealEvent(sb, d.id, 'synced', { paid, changed: true, fields: Object.keys(upd) }, actor)
  return { deal: rowToDeal(data), changed: true, paid, note: null }
}
