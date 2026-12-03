'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ChevronDown, ChevronRight, Loader2, RefreshCw, Check, EyeOff, Download, MessageSquare } from 'lucide-react'
import type { BalanceRow, UnitBalance } from '@/lib/fruit-stock/ledger'
import type { MapCandidate } from '@/lib/fruit-stock/mapping'
import { FRUIT_UNITS, KIND_LABEL, type FruitType, type FruitUnit, type MovementKind } from '@/lib/fruit-stock/types'

// Stok Buah — shop sebagai stok induk per jenis buah. 178: setiap buah boleh ada baki kg, biji dan pek BERASINGAN (tiada penukaran;
// kiraan pembukaan per unit). Tab Baki (lejar), Pemetaan (produk/varian & nama Hermes/manage → jenis buah), Jenis buah.
// Kiraan fizikal = baki PAGI hari itu. Bahasa Melayu (staf stor). Monokrom, ikon lucide.

interface Overview { rows: BalanceRow[]; today: string; yesterday: string; startDay: string; unmappedManage: { category: string; kg: number; pieces: number; packs: number; days: number }[]; manageUnknown: { units: number; samples: string[]; updated_at: string | null }; unmappedHermes: { item: string; category: string; count: number; last: string }[]; unmappedSales: { product_id: string; variant_id: string | null; name: string; lines: number; qty: number; kinds: string[] }[]; lastRun: { last_ok_at: string | null; last_error: string | null; last_error_at: string | null } | null }
interface Movement { id: string; day: string; kind: MovementKind; qty_kg: number | string; qty_pcs: number | string; qty_packs: number | string; ref_kind: string | null; ref_id: string | null; meta: Record<string, unknown> | null; created_at: string }
interface CountRow { id: string; day: string; qty: number | string; unit: FruitUnit; pic: string | null; note: string | null; created_at: string }

async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) { const e = new Error(j.error ?? 'Gagal') as Error & { status?: number }; e.status = res.status; throw e }
  return j
}
const n = (v: unknown) => Number(v) || 0
const fmt = (v: number | null | undefined, unit: FruitUnit) => v == null ? '—' : unit === 'kg' ? `${(Math.round(v * 100) / 100).toLocaleString('en-MY')} kg` : `${Math.round(v).toLocaleString('en-MY')} ${unit}`
const fmtDay = (d: string) => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y.slice(2)}` }
const fmtQty3 = (m: Movement) => [n(m.qty_kg) ? `${n(m.qty_kg)} kg` : '', n(m.qty_pcs) ? `${n(m.qty_pcs)} biji` : '', n(m.qty_packs) ? `${n(m.qty_packs)} pek` : ''].filter(Boolean).join(' · ') || '0'
const btn = 'h-8 px-3 rounded-md border border-gray-200 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50'
const btnDark = 'h-8 px-3 rounded-md bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50'
const inp = 'h-8 rounded-md border border-gray-300 px-2 text-sm'

export function StokBuahClient() {
  const [tab, setTab] = useState<'baki' | 'pemetaan' | 'jenis'>('baki')
  const [ov, setOv] = useState<Overview | null>(null)
  const [missing, setMissing] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ text: string; sent?: string } | null>(null)
  const [sending, setSending] = useState(false)

  const previewWa = async () => {
    try { const r = await api('/api/admin/fruit-stock/report', { method: 'POST', body: JSON.stringify({ action: 'preview' }) }); setPreview({ text: r.text }) }
    catch (e) { toast.error((e as Error).message) }
  }
  const sendWa = async () => {
    setSending(true)
    try {
      const r = await api('/api/admin/fruit-stock/report', { method: 'POST', body: JSON.stringify({ action: 'send' }) })
      const msg = r.result === 'queued' ? 'Dihantar ke grup staf (dalam barisan WhatsApp)' : r.result === 'skipped' ? 'Dah dihantar hari ini — tidak diulang' : r.result === 'disabled' ? 'Amaran operasi dimatikan atau jenis "Stok buah pagi" belum ditanda (Settings › WhatsApp)' : `Gagal: ${r.result}`
      if (r.result === 'queued') toast.success(msg); else toast.message(msg)
      setPreview(p => p ? { ...p, sent: msg } : p)
    } catch (e) { toast.error((e as Error).message) } finally { setSending(false) }
  }

  const load = useCallback(() => api('/api/admin/fruit-stock')
    .then(j => { setOv(j); setMissing(false); setErr(null) })
    .catch((e: Error & { status?: number }) => { if (e.status === 503) setMissing(true); else setErr(e.message) }), [])
  useEffect(() => { void load() }, [load])

  const rebuild = async () => {
    setBusy(true)
    try { const r = await api('/api/admin/fruit-stock/rebuild', { method: 'POST', body: JSON.stringify({ lookback: 3 }) }); toast.success(`Dikira semula ${r.days?.length ?? 0} hari · Hermes ${r.hermes?.attempted ?? 0} baris · keluar shop ${r.shop?.rows ?? 0} baris`); await load() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Stok Buah</h1>
          <p className="text-sm text-gray-500">Stok induk per jenis buah. Masuk dari sheet Hermes, keluar dari jualan web, LP, POS{ov?.lastRun?.last_ok_at ? ` · tugas pagi terakhir ${new Date(ov.lastRun.last_ok_at).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}` : ''}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/admin/fruit-stock?format=csv" className={`${btn} inline-flex items-center`} title="Muat turun baki semasa sebagai CSV"><Download className="h-3.5 w-3.5" /><span className="ml-1.5">CSV</span></a>
          <button type="button" onClick={previewWa} disabled={missing} className={btn} title="Lihat teks ringkasan pagi yang dihantar ke grup staf 07:00"><MessageSquare className="h-3.5 w-3.5" /><span className="ml-1.5">WA pagi</span></button>
          <button type="button" onClick={rebuild} disabled={busy || missing} className={btn} title="Hermes masuk + keluar shop & manage 3 hari terakhir + snapshot (tanpa WA)">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}<span className="ml-1.5">Kira semula 3 hari</span></button>
        </div>
      </div>

      {preview && (
        <div className="rounded-lg border border-gray-900 bg-white p-3">
          <div className="mb-2 flex items-center justify-between gap-2"><div className="text-sm font-semibold text-gray-900">Ringkasan pagi ke grup staf (pratonton)</div><div className="flex items-center gap-2"><button type="button" onClick={sendWa} disabled={sending} className={btnDark}>{sending ? 'Menghantar…' : 'Hantar ke grup sekarang'}</button><button type="button" onClick={() => setPreview(null)} className="text-xs text-gray-500 hover:text-gray-900">Tutup</button></div></div>
          <pre className="whitespace-pre-wrap rounded border border-gray-200 bg-gray-50 p-3 text-xs text-gray-800">{preview.text}</pre>
          <p className="mt-2 text-xs text-gray-500">{preview.sent ?? 'Dihantar automatik setiap pagi 07:00 (sekali sehari) melalui Kuning ke grup Wholesale PRICE. Boleh dimatikan di Settings › WhatsApp › Amaran operasi › "Stok buah pagi".'}</p>
        </div>
      )}
      {missing && <div className="rounded-lg border border-gray-300 bg-gray-50 p-4 text-sm text-gray-700">Migration <code>supabase/177_fruit_stock.sql</code> belum dijalankan di Supabase. Jalankan dahulu, kemudian muat semula halaman ini.</div>}
      {err && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {ov?.lastRun?.last_error && (!ov.lastRun.last_ok_at || (ov.lastRun.last_error_at ?? '') > ov.lastRun.last_ok_at) && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Tugas pagi terakhir gagal: {ov.lastRun.last_error}</div>}

      <div className="flex gap-1 border-b border-gray-200 text-sm">
        {([['baki', 'Baki'], ['pemetaan', `Pemetaan${ov ? ` (${ov.unmappedHermes.length + ov.unmappedSales.length + (ov.unmappedManage?.length ?? 0)})` : ''}`], ['jenis', 'Jenis buah']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 -mb-px border-b-2 ${tab === k ? 'border-gray-900 font-semibold text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{l}</button>
        ))}
      </div>

      {tab === 'baki' && ov && <BakiTab ov={ov} reload={load} />}
      {tab === 'pemetaan' && <PemetaanTab ov={ov} reload={load} />}
      {tab === 'jenis' && <JenisTab reload={load} />}
      {!ov && !missing && !err && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat…</div>}
    </div>
  )
}

// ── Tab Baki ─────────────────────────────────────────────────────────────────
function BakiTab({ ov, reload }: { ov: Overview; reload: () => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<{ movements: Movement[]; counts: CountRow[] } | null>(null)
  const [action, setAction] = useState<{ kind: 'count' | 'waste' | 'adjust'; fruit: BalanceRow; unit: FruitUnit } | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  const rows = ov.rows.filter(r => showInactive || r.fruit.is_active)
  const needCount = rows.filter(r => r.fruit.is_active && r.needCount).length
  const low = rows.filter(r => r.minCover != null && r.minCover < 3).length

  const toggle = async (id: string) => {
    if (open === id) { setOpen(null); return }
    setOpen(id); setDetail(null)
    try { setDetail(await api(`/api/admin/fruit-stock/movements?fruit=${id}`)) } catch (e) { toast.error((e as Error).message) }
  }
  const defaultUnit = (r: BalanceRow): FruitUnit => r.units.find(u => u.needCount)?.unit ?? r.units[0]?.unit ?? r.fruit.base_unit
  const yText = (u: UnitBalance) => { const y = u.yesterday; return [y.web + y.lp ? `web ${Math.round((y.web + y.lp) * 100) / 100}` : '', y.pos ? `POS ${Math.round(y.pos * 100) / 100}` : '', y.manage ? `manage ${Math.round(y.manage * 100) / 100}` : '', y.waste ? `rosak ${y.waste}` : ''].filter(Boolean).join(' · ') }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
        <span className="rounded-full border border-gray-200 px-2.5 py-1">{rows.filter(r => r.fruit.is_active).length} buah aktif</span>
        <span className={`rounded-full border px-2.5 py-1 ${needCount ? 'border-gray-900 text-gray-900' : 'border-gray-200'}`}>{needCount} perlu kiraan pembukaan</span>
        <span className={`rounded-full border px-2.5 py-1 ${low ? 'border-red-300 text-red-700' : 'border-gray-200'}`}>{low} cover &lt; 3 hari</span>
        <span className="rounded-full border border-gray-200 px-2.5 py-1">Hermes dari {fmtDay(ov.startDay)}</span>
        <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Tunjuk tidak aktif</label>
      </div>

      {action && <ActionPanel action={action} today={ov.today} onClose={() => setAction(null)} onDone={async () => { setAction(null); await reload(); if (open) setDetail(await api(`/api/admin/fruit-stock/movements?fruit=${open}`).catch(() => null)) }} />}

      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-500">
            <tr>
              <th className="px-3 py-2">Buah</th>
              <th className="px-3 py-2 text-right">Baki</th>
              <th className="px-3 py-2 text-right">Cover</th>
              <th className="px-3 py-2 text-right" title="Keluar semalam: web+LP · POS/DO · manage · rosak">Keluar semalam</th>
              <th className="px-3 py-2 text-right">Masuk 7 hari</th>
              <th className="px-3 py-2 text-right">Rosak 7 hari</th>
              <th className="px-3 py-2 text-right">Purata keluar/hari</th>
              <th className="px-3 py-2">Kiraan terakhir</th>
              <th className="px-3 py-2 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(r => {
              const units = r.units.length ? r.units : []
              const cell = (render: (u: UnitBalance) => React.ReactNode) => units.length ? <div className="space-y-0.5">{units.map(u => <div key={u.unit}>{render(u)}</div>)}</div> : <span className="text-gray-400">—</span>
              return (
                <FragmentRow key={r.fruit.id}>
                  <tr className={!r.fruit.is_active ? 'text-gray-400' : !r.active ? 'text-gray-500' : ''}>
                    <td className="px-3 py-2 align-top">
                      <button type="button" onClick={() => toggle(r.fruit.id)} className="flex items-center gap-1.5 font-semibold text-gray-900">{open === r.fruit.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{r.fruit.label}</button>
                      <div className="text-xs text-gray-500">{units.length ? units.map(u => u.unit).join(' · ') : 'tiada pergerakan lagi'}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums align-top">{cell(u => u.balance != null ? fmt(u.balance, u.unit) : u.needCount ? <button type="button" onClick={() => setAction({ kind: 'count', fruit: r, unit: u.unit })} className="rounded border border-gray-900 px-1.5 py-0.5 text-[11px] font-semibold">Perlu kiraan {u.unit}</button> : <span className="font-normal text-gray-400">— {u.unit}</span>)}</td>
                    <td className="px-3 py-2 text-right tabular-nums align-top">{cell(u => <span className={u.coverDays != null && u.coverDays < 3 ? 'font-semibold text-red-700' : ''}>{u.coverDays == null ? '—' : `${u.coverDays} hari`}</span>)}</td>
                    <td className="px-3 py-2 text-right tabular-nums align-top">{cell(u => { const y = u.yesterday; const t = y.web + y.lp + y.pos + y.manage + y.waste; return <span title={yText(u)}>{fmt(t, u.unit)}{t ? <span className="block text-[11px] text-gray-500">{yText(u)}</span> : null}</span> })}</td>
                    <td className="px-3 py-2 text-right tabular-nums align-top">{cell(u => fmt(u.in7, u.unit))}</td>
                    <td className="px-3 py-2 text-right tabular-nums align-top">{cell(u => <span className={u.waste7 ? 'text-red-700' : 'text-gray-400'}>{fmt(u.waste7, u.unit)}</span>)}</td>
                    <td className="px-3 py-2 text-right tabular-nums align-top">{cell(u => fmt(u.avgOut7, u.unit))}</td>
                    <td className="px-3 py-2 text-xs text-gray-600 whitespace-nowrap align-top">{cell(u => u.count ? <>{fmtDay(u.count.day)} · {fmt(u.count.qty, u.unit)}{u.count.pic ? ` · ${u.count.pic}` : ''}</> : <span className="text-gray-400">—</span>)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap align-top">
                      <button type="button" onClick={() => setAction({ kind: 'count', fruit: r, unit: defaultUnit(r) })} className={btn}>Kira</button>
                      <button type="button" onClick={() => setAction({ kind: 'waste', fruit: r, unit: defaultUnit(r) })} className={`${btn} ml-1 text-red-700`}>Rosak</button>
                      <button type="button" onClick={() => setAction({ kind: 'adjust', fruit: r, unit: defaultUnit(r) })} className={`${btn} ml-1`}>Laras</button>
                    </td>
                  </tr>
                  {open === r.fruit.id && (
                    <tr><td colSpan={9} className="bg-gray-50 px-3 py-3">
                      {!detail ? <div className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat pergerakan…</div> : (
                        <div className="grid gap-4 md:grid-cols-[1fr_300px]">
                          <div>
                            <div className="mb-1 text-xs font-semibold text-gray-700">Pergerakan terkini</div>
                            <div className="max-h-72 overflow-y-auto rounded border border-gray-200 bg-white">
                              <table className="w-full text-xs"><tbody className="divide-y divide-gray-100">
                                {detail.movements.map(m => (
                                  <tr key={m.id}><td className="px-2 py-1 whitespace-nowrap text-gray-500">{fmtDay(m.day)}</td><td className="px-2 py-1">{KIND_LABEL[m.kind] ?? m.kind}</td>
                                    <td className={`px-2 py-1 text-right tabular-nums whitespace-nowrap ${m.kind === 'in_hermes' ? 'text-gray-900' : 'text-gray-600'}`}>{m.kind === 'in_hermes' || m.kind === 'adjust' ? '+' : '−'}{fmtQty3(m)}</td>
                                    <td className="px-2 py-1 text-gray-500 max-w-[420px]" title={refText(m)}>{refText(m)}</td></tr>
                                ))}
                                {detail.movements.length === 0 && <tr><td className="px-2 py-4 text-center text-gray-400">Tiada pergerakan lagi.</td></tr>}
                              </tbody></table>
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs font-semibold text-gray-700">Kiraan fizikal (setiap unit)</div>
                            <div className="rounded border border-gray-200 bg-white text-xs">
                              {detail.counts.map(c => <div key={c.id} className="flex justify-between gap-2 border-b border-gray-100 px-2 py-1 last:border-0"><span className="text-gray-500">{fmtDay(c.day)}{c.pic ? ` · ${c.pic}` : ''}</span><span className="font-semibold tabular-nums">{fmt(n(c.qty), c.unit)}</span></div>)}
                              {detail.counts.length === 0 && <div className="px-2 py-4 text-center text-gray-400">Belum ada kiraan — tekan Kira untuk tetapkan baki pembukaan unit itu.</div>}
                            </div>
                          </div>
                        </div>
                      )}
                    </td></tr>
                  )}
                </FragmentRow>
              )
            })}
            {rows.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-gray-400">Tiada jenis buah.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">Setiap unit dijejak berasingan tanpa penukaran: kg ikut kg, biji ikut biji, pek ikut pek. Baki unit = kiraan fizikal terakhir unit itu (baki pagi hari kiraan) + masuk Hermes − keluar sejak hari kiraan. Cover = baki ÷ purata keluar 7 hari. Keluar manage = order TikTok/Shopee/manual dari app manage (hari order dibuat, bukan CANCELLED; order web dikecualikan di sana).</p>
    </div>
  )
}
function FragmentRow({ children }: { children: React.ReactNode }) { return <>{children}</> }
function refText(m: Movement): string {
  const meta = m.meta ?? {}
  if (m.kind === 'in_hermes') return `${meta.company ?? ''} ${meta.invoice_no ? `· ${meta.invoice_no}` : ''} · ${meta.item ?? ''} (${meta.qty ?? ''} ${meta.unit ?? ''})`.trim()
  if (m.kind === 'out_web' || m.kind === 'out_lp' || m.kind === 'out_pos') return `${meta.orders ?? 0} order · ${meta.lines ?? 0} baris`
  if (m.kind === 'out_manage') return `manage · ${meta.category ?? ''}`
  if (m.kind === 'waste' && Array.isArray(meta.items) && meta.items.length) return (meta.items as { id: number; fruit: string; kg: number; disposition: string; pic: string; notes: string | null }[]).map(i => `#${i.id} ${i.fruit} ${i.kg} kg ${i.disposition === 'FREEZER' ? 'freezer' : 'buang'} · ${i.pic}${i.notes ? ` · ${i.notes}` : ''}`).join(' | ')
  return String(meta.note ?? '') || (m.ref_kind ?? '')
}

function ActionPanel({ action, today, onClose, onDone }: { action: { kind: 'count' | 'waste' | 'adjust'; fruit: BalanceRow; unit: FruitUnit }; today: string; onClose: () => void; onDone: () => Promise<void> }) {
  const f = action.fruit
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState<FruitUnit>(action.unit)
  const [day, setDay] = useState(today)
  const [note, setNote] = useState('')
  const [pic, setPic] = useState('')
  const [saving, setSaving] = useState(false)
  const title = action.kind === 'count' ? `Kira stok — ${f.fruit.label}` : action.kind === 'waste' ? `Rosak / buang — ${f.fruit.label}` : `Pelarasan — ${f.fruit.label}`
  const submit = async () => {
    const q = Number(qty)
    if (!Number.isFinite(q)) { toast.error('Masukkan kuantiti'); return }
    setSaving(true)
    try {
      if (action.kind === 'count') await api('/api/admin/fruit-stock/counts', { method: 'POST', body: JSON.stringify({ fruit_type_id: f.fruit.id, qty: q, unit, day, pic, note }) })
      else await api('/api/admin/fruit-stock/movements', { method: 'POST', body: JSON.stringify({ fruit_type_id: f.fruit.id, kind: action.kind, qty: q, unit, day, note }) })
      toast.success('Disimpan'); await onDone()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }
  return (
    <div className="rounded-lg border border-gray-900 bg-white p-3">
      <div className="mb-2 flex items-center justify-between"><div className="text-sm font-semibold text-gray-900">{title}</div><button type="button" onClick={onClose} className="text-xs text-gray-500 hover:text-gray-900">Tutup</button></div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-gray-600">{action.kind === 'count' ? 'Baki pagi' : action.kind === 'waste' ? 'Kuantiti rosak' : 'Kuantiti (+ tambah / − tolak)'}<br /><input value={qty} onChange={e => setQty(e.target.value)} inputMode="decimal" className={`${inp} w-32`} placeholder="0" autoFocus /></label>
        <label className="text-xs text-gray-600">Unit<br /><select value={unit} onChange={e => setUnit(e.target.value as FruitUnit)} className={inp}>{FRUIT_UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select></label>
        <label className="text-xs text-gray-600">Tarikh<br /><input type="date" value={day} max={today} onChange={e => setDay(e.target.value)} className={inp} /></label>
        {action.kind === 'count' && <label className="text-xs text-gray-600">Dikira oleh<br /><input value={pic} onChange={e => setPic(e.target.value)} className={`${inp} w-32`} placeholder="nama" /></label>}
        <label className="text-xs text-gray-600 grow">Nota<br /><input value={note} onChange={e => setNote(e.target.value)} className={`${inp} w-full`} placeholder={action.kind === 'waste' ? 'sebab (busuk, lebam…)' : 'pilihan'} /></label>
        <button type="button" onClick={submit} disabled={saving} className={btnDark}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
      </div>
      {action.kind === 'count' && <p className="mt-2 text-xs text-gray-500">Kiraan = baki pada PAGI tarikh itu untuk unit yang dipilih, sebelum jualan hari tersebut. Buah yang ada dua unit (cth Oren: kg dan biji) perlu dua kiraan berasingan.</p>}
    </div>
  )
}

// ── Tab Pemetaan ─────────────────────────────────────────────────────────────
function PemetaanTab({ ov, reload }: { ov: Overview | null; reload: () => Promise<void> }) {
  const [state, setState] = useState<{ items: MapCandidate[]; types: FruitType[] } | null>(null)
  const [filter, setFilter] = useState<'unmapped' | 'all' | 'ignored'>('unmapped')
  const [edit, setEdit] = useState<Record<string, { fruit: string; qty: string; unit: FruitUnit }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const load = useCallback(() => api('/api/admin/fruit-stock/mapping').then(j => setState(j)).catch((e: Error) => toast.error(e.message)), [])
  useEffect(() => { void load() }, [load])
  const types = useMemo(() => (state?.types ?? []).filter(t => t.is_active || true).sort((a, b) => a.sort - b.sort), [state])
  const key = (it: MapCandidate) => `${it.product_id}:${it.variant_id ?? ''}`
  const items = useMemo(() => (state?.items ?? []).filter(it => {
    if (filter === 'unmapped') return !it.map
    if (filter === 'ignored') return it.map?.source === 'ignored'
    return true
  }).filter(it => !q || `${it.product_name} ${it.variant_name ?? ''}`.toLowerCase().includes(q.toLowerCase())), [state, filter, q])
  const val = (it: MapCandidate) => edit[key(it)] ?? { fruit: it.map?.fruit_type_id ?? it.suggestion.fruit_type_id ?? '', qty: String(it.map && it.map.source !== 'ignored' ? it.map.qty_per_unit : it.suggestion.qty ?? ''), unit: (it.map?.unit ?? it.suggestion.unit ?? 'kg') as FruitUnit }
  const save = async (it: MapCandidate, source: 'manual' | 'ignored') => {
    const v = val(it); setBusy(key(it))
    try {
      await api('/api/admin/fruit-stock/mapping', { method: 'PATCH', body: JSON.stringify({ product_id: it.product_id, variant_id: it.variant_id, fruit_type_id: v.fruit || null, qty_per_unit: Number(v.qty), unit: v.unit, source }) })
      toast.success(source === 'ignored' ? 'Diabaikan (bukan buah)' : 'Pemetaan disimpan'); await load()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  const acceptAll = async () => {
    setBusy('all')
    try { const r = await api('/api/admin/fruit-stock/mapping', { method: 'POST', body: JSON.stringify({ action: 'accept_all' }) }); toast.success(`${r.inserted} dipetakan automatik · ${r.skipped} perlu manual`); await load(); await reload() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  const alias = async (kind: 'hermes_item' | 'manage_category', name: string, fruit: string | null) => {
    try { await api('/api/admin/fruit-stock/aliases', { method: 'POST', body: JSON.stringify({ kind, name, fruit_type_id: fruit }) }); toast.success(fruit ? 'Alias disimpan — kesan pada larian seterusnya (Kira semula)' : 'Nama diabaikan'); }
    catch (e) { toast.error((e as Error).message) }
  }
  if (!state) return <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat…</div>
  const unmappedCount = state.items.filter(i => !i.map).length
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-gray-900">Produk & varian shop</h2>
          <span className="text-xs text-gray-500">{unmappedCount} belum dipetakan daripada {state.items.length}</span>
          <div className="ml-auto flex items-center gap-2">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="cari produk…" className={`${inp} w-44`} />
            <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} className={inp}><option value="unmapped">Belum dipetakan</option><option value="all">Semua</option><option value="ignored">Diabaikan</option></select>
            <button type="button" onClick={acceptAll} disabled={busy === 'all'} className={btnDark} title="Simpan semua cadangan yang lengkap (jenis buah + kuantiti)">Terima semua cadangan</button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-500"><tr><th className="px-3 py-2">Produk · varian</th><th className="px-3 py-2">Jenis buah</th><th className="px-3 py-2">Setiap unit jualan</th><th className="px-3 py-2">Cadangan</th><th className="px-3 py-2 text-right">Simpan</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {items.map(it => { const v = val(it); const k = key(it); return (
                <tr key={k} className={it.map?.source === 'ignored' ? 'text-gray-400' : ''}>
                  <td className="px-3 py-2"><div className="font-medium text-gray-900">{it.product_name}</div><div className="text-xs text-gray-500">{it.variant_name ?? (it.product_unit === 'kg' ? 'ikut berat' : 'tiada varian')}{it.weight_grams ? ` · ${it.weight_grams} g` : ''}{!it.show_in_storefront ? ' · LP sahaja' : ''}{it.map ? ` · ${it.map.source}` : ''}</div></td>
                  <td className="px-3 py-2"><select value={v.fruit} onChange={e => setEdit(s => ({ ...s, [k]: { ...v, fruit: e.target.value } }))} className={`${inp} w-44`}><option value="">— pilih —</option>{types.map(t => <option key={t.id} value={t.id}>{t.label}{t.is_active ? '' : ' (tidak aktif)'}</option>)}</select></td>
                  <td className="px-3 py-2 whitespace-nowrap"><input value={v.qty} onChange={e => setEdit(s => ({ ...s, [k]: { ...v, qty: e.target.value } }))} inputMode="decimal" className={`${inp} w-20`} /> <select value={v.unit} onChange={e => setEdit(s => ({ ...s, [k]: { ...v, unit: e.target.value as FruitUnit } }))} className={inp}>{FRUIT_UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select></td>
                  <td className="px-3 py-2 text-xs text-gray-500">{it.suggestion.ignore ? 'abaikan (bukan buah segar)' : it.suggestion.fruit_type_id || it.suggestion.qty != null ? `${types.find(t => t.id === it.suggestion.fruit_type_id)?.label ?? '?'} · ${it.suggestion.qty ?? '?'} ${it.suggestion.unit ?? ''}${it.suggestion.how ? ` (${it.suggestion.how === 'name' ? 'nama' : it.suggestion.how === 'product_unit' ? 'unit produk' : 'berat'})` : ''}` : 'tiada'}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button type="button" onClick={() => save(it, 'manual')} disabled={busy === k} className={btnDark}><Check className="inline h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => save(it, 'ignored')} disabled={busy === k} className={`${btn} ml-1`} title="Bukan buah — keluarkan dari senarai"><EyeOff className="inline h-3.5 w-3.5" /></button>
                  </td>
                </tr>) })}
              {items.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-gray-400">{filter === 'unmapped' ? 'Semua produk aktif sudah dipetakan.' : 'Tiada.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-gray-900">Nama item Hermes tak dikenali <span className="font-normal text-gray-500">({ov?.unmappedHermes.length ?? 0})</span></h2>
        <p className="text-xs text-gray-500">Baris invois yang regex jenis buah tak kena. Pilih jenis buah untuk simpan sebagai alias, atau abaikan (bukan buah). Baris lama masuk lejar pada &quot;Kira semula&quot; seterusnya.</p>
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
            {(ov?.unmappedHermes ?? []).map(u => <HermesAliasRow key={`${u.item}|${u.category}`} u={u} types={types} onSet={alias} />)}
            {(ov?.unmappedHermes.length ?? 0) === 0 && <tr><td className="px-3 py-4 text-center text-gray-400">Semua item Hermes dikenali.</td></tr>}
          </tbody></table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-gray-900">Kategori manage (TikTok/Shopee) tak dikenali <span className="font-normal text-gray-500">({ov?.unmappedManage?.length ?? 0})</span></h2>
        <p className="text-xs text-gray-500">Kategori buah dari app manage yang tiada padanan jenis buah di sini. Pilih jenis buah untuk simpan alias, atau abaikan.{ov?.manageUnknown?.units ? ` Baris manage tanpa isyarat unit (jus, combo): ${ov.manageUnknown.units} unit${ov.manageUnknown.samples.length ? ` — cth ${ov.manageUnknown.samples.slice(0, 3).join('; ')}` : ''}.` : ''}</p>
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
            {(ov?.unmappedManage ?? []).map(u => <HermesAliasRow key={`m:${u.category}`} u={{ item: u.category, category: `manage · ${u.kg ? `${u.kg} kg` : ''}${u.pieces ? ` ${u.pieces} biji` : ''}${u.packs ? ` ${u.packs} pek` : ''}`, count: u.days, last: ov?.yesterday ?? '' }} types={types} onSet={(_k, name, fruit) => alias('manage_category', name, fruit)} />)}
            {(ov?.unmappedManage?.length ?? 0) === 0 && <tr><td className="px-3 py-4 text-center text-gray-400">Semua kategori manage dikenali.</td></tr>}
          </tbody></table>
        </div>
      </section>

      {!!ov?.unmappedSales.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-gray-900">Jualan 3 hari terakhir yang tak dikira <span className="font-normal text-gray-500">({ov.unmappedSales.length})</span></h2>
          <div className="overflow-x-auto rounded-lg border border-gray-200"><table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
            {ov.unmappedSales.map(u => <tr key={`${u.product_id}:${u.variant_id}`}><td className="px-3 py-1.5">{u.name || u.product_id}</td><td className="px-3 py-1.5 text-xs text-gray-500">{u.kinds.map(k => KIND_LABEL[k as MovementKind] ?? k).join(', ')}</td><td className="px-3 py-1.5 text-right tabular-nums">{u.lines} baris · {u.qty} unit</td></tr>)}
          </tbody></table></div>
          <p className="text-xs text-gray-500">Petakan produk di atas (tapis &quot;Belum dipetakan&quot;), kemudian tekan &quot;Kira semula 3 hari&quot;.</p>
        </section>
      )}
    </div>
  )
}
function HermesAliasRow({ u, types, onSet }: { u: { item: string; category: string; count: number; last: string }; types: FruitType[]; onSet: (kind: 'hermes_item', name: string, fruit: string | null) => Promise<void> }) {
  const [fruit, setFruit] = useState('')
  const [done, setDone] = useState(false)
  if (done) return null
  return (
    <tr>
      <td className="px-3 py-1.5"><div className="font-medium text-gray-900">{u.item}</div><div className="text-xs text-gray-500">{u.category} · {u.count} {u.category.startsWith('manage') ? 'hari' : 'baris'}{u.last ? ` · terakhir ${fmtDay(u.last)}` : ''}</div></td>
      <td className="px-3 py-1.5"><select value={fruit} onChange={e => setFruit(e.target.value)} className={`${inp} w-44`}><option value="">— jenis buah —</option>{types.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></td>
      <td className="px-3 py-1.5 text-right whitespace-nowrap">
        <button type="button" disabled={!fruit} onClick={async () => { await onSet('hermes_item', u.item, fruit); setDone(true) }} className={btnDark}>Simpan</button>
        <button type="button" onClick={async () => { await onSet('hermes_item', u.item, null); setDone(true) }} className={`${btn} ml-1`}>Abaikan</button>
      </td>
    </tr>
  )
}

// ── Tab Jenis buah ───────────────────────────────────────────────────────────
function JenisTab({ reload }: { reload: () => Promise<void> }) {
  const [types, setTypes] = useState<FruitType[] | null>(null)
  const [edit, setEdit] = useState<Record<string, { unit: FruitUnit; active: boolean }>>({})
  const [add, setAdd] = useState({ label: '', unit: 'kg' as FruitUnit, regex: '' })
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => api('/api/admin/fruit-stock/mapping').then(j => setTypes(j.types)).catch((e: Error) => toast.error(e.message)), [])
  useEffect(() => { void load() }, [load])
  const val = (t: FruitType) => edit[t.id] ?? { unit: t.base_unit, active: t.is_active }
  const save = async (t: FruitType) => {
    const v = val(t); setBusy(t.id)
    try { await api('/api/admin/fruit-stock/types', { method: 'PATCH', body: JSON.stringify({ id: t.id, base_unit: v.unit !== t.base_unit ? v.unit : undefined, is_active: v.active }) }); toast.success('Disimpan'); await load(); await reload() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  const create = async () => {
    if (!add.label.trim()) return
    setBusy('add')
    try { await api('/api/admin/fruit-stock/types', { method: 'POST', body: JSON.stringify({ label: add.label, base_unit: add.unit, match_regex: add.regex || undefined }) }); setAdd({ label: '', unit: 'kg', regex: '' }); toast.success('Jenis buah ditambah'); await load(); await reload() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  if (!types) return <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat…</div>
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-500"><tr><th className="px-3 py-2">Jenis buah</th><th className="px-3 py-2" title="Untuk susunan & paparan sahaja — setiap unit (kg/biji/pek) dijejak berasingan">Unit utama</th><th className="px-3 py-2">Aktif</th><th className="px-3 py-2">Regex padanan nama</th><th className="px-3 py-2 text-right">Simpan</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {types.map(t => { const v = val(t); return (
              <tr key={t.id} className={t.is_active ? '' : 'text-gray-400'}>
                <td className="px-3 py-2 font-medium text-gray-900">{t.label}<div className="text-xs font-normal text-gray-500">{t.key}</div></td>
                <td className="px-3 py-2"><select value={v.unit} onChange={e => setEdit(s => ({ ...s, [t.id]: { ...v, unit: e.target.value as FruitUnit } }))} className={inp}>{FRUIT_UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select></td>
                <td className="px-3 py-2"><input type="checkbox" checked={v.active} onChange={e => setEdit(s => ({ ...s, [t.id]: { ...v, active: e.target.checked } }))} /></td>
                <td className="px-3 py-2 text-xs text-gray-500 font-mono truncate max-w-[320px]" title={t.match_regex ?? ''}>{t.match_regex ?? '—'}</td>
                <td className="px-3 py-2 text-right"><button type="button" onClick={() => save(t)} disabled={busy === t.id} className={btn}>Simpan</button></td>
              </tr>) })}
          </tbody>
        </table>
      </div>
      <div className="rounded-lg border border-gray-200 p-3">
        <div className="mb-2 text-sm font-semibold text-gray-900">Tambah jenis buah</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-gray-600">Nama<br /><input value={add.label} onChange={e => setAdd(a => ({ ...a, label: e.target.value }))} className={`${inp} w-44`} placeholder="cth. Longan Thailand" /></label>
          <label className="text-xs text-gray-600">Unit utama<br /><select value={add.unit} onChange={e => setAdd(a => ({ ...a, unit: e.target.value as FruitUnit }))} className={inp}>{FRUIT_UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select></label>
          <label className="text-xs text-gray-600 grow">Regex padanan nama (pilihan)<br /><input value={add.regex} onChange={e => setAdd(a => ({ ...a, regex: e.target.value }))} className={`${inp} w-full font-mono`} placeholder="longan.*thai" /></label>
          <button type="button" onClick={create} disabled={busy === 'add' || !add.label.trim()} className={btnDark}>Tambah</button>
        </div>
        <p className="mt-2 text-xs text-gray-500">Senarai asal ikut kategori buah dalam app manage supaya angka TikTok/Shopee sepadan. Setiap unit (kg, biji, pek) dijejak berasingan; unit utama hanya untuk susunan.</p>
      </div>
    </div>
  )
}
