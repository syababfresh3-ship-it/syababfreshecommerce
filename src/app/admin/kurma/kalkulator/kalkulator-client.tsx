'use client'

// Kalkulator Custom Gift — UI untuk enjin lib/gift-calc-core.ts (versi web tab Sheet "Kalkulator Harga Giftbox").
// Dua mod: "Ikut Sheet" (kurma × berat × tier dari cache Sheet) dan "Kiraan bebas" (senarai kos seunit sendiri untuk
// pakej pelik-pelik: kotak lain, kacang, dried fruit, bekas…; harga cadangan = minimum untuk margin sasaran, bundar naik RM0.10).
// Kiri = input (seperti sel kuning Sheet), kanan = hasil kiraan; bawah = pecahan kos, panel "Cara kira" & panduan.
// State dalam URL (replaceState) supaya pautan boleh dikongsi; "Buat sebut harga" → sessionStorage → editor pra-isi item.
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ClipboardCopy, ExternalLink, FileText, Info, Link2, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { GIFT_COST_SHEET_EDIT_URL, sheetItemName, type GiftSheetRow } from '@/lib/gift-cost-sheet'
import { QUOTATION_HANDOFF_KEY } from '@/lib/quotation'
import {
  computeGiftCalc, decodeCalcQuery, encodeCalcQuery, fmtRm, pickCustomTier, r2, summaryText, tiersFor, weightGrams,
  STICKER_DEFAULTS, type CalcMode, type CalcSource, type GiftCalcInputs, type KosBaharuKey, type StickerConfig,
} from '@/lib/gift-calc-core'

export interface KalkulatorSheet { rows: GiftSheetRow[]; fetched_at: string | null; version: string; sticker: StickerConfig | null }

const inp = 'border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm bg-white w-full focus:outline-none focus:ring-2 focus:ring-gray-900'
const lbl = 'block text-[11px] font-bold text-gray-500 mb-1'
const card = 'rounded-2xl border border-gray-200 bg-white p-4'
const btnPrimary = 'inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-bold rounded-xl hover:bg-gray-800 disabled:opacity-50'
const btnGhost = 'inline-flex items-center gap-1.5 px-3 py-2 border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50 disabled:opacity-50'
const btnTiny = 'inline-flex items-center gap-1 px-2 py-1 border border-gray-200 text-gray-700 text-xs font-semibold rounded-lg hover:bg-gray-50 disabled:opacity-50'
const fmtDT = (v: string | null | undefined) => v ? new Date(v).toLocaleString('en-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
const fmtN = (n: number) => n.toLocaleString('en-MY')

// Borang simpan teks (boleh kosong) → ditukar ke GiftCalcInputs untuk enjin
const KB_KEYS: KosBaharuKey[] = ['kotak', 'ziplock', 'upah', 'lain', 'pelarasan', 'isi_tambahan', 'rizab', 'sticker']
const KB_LABEL: Record<KosBaharuKey, string> = { kotak: 'Kotak', ziplock: 'Ziplock', upah: 'Upah', lain: 'Kos lain', pelarasan: 'Pelarasan kos sumber', isi_tambahan: 'Isi tambahan', rizab: 'Rizab / rosak', sticker: 'Sticker + tampal' }
interface Form {
  qty: string; d: string; k: string; ks: string; f: string; m: string; sticker: boolean; ss: string; dl: string; hm: string; kg: string
  kb: Record<KosBaharuKey, string>; kt: { design: string; penghantaran: string; operasi: string }
}
interface LineForm { label: string; amount: string }
const DEFAULT_LINES: LineForm[] = [{ label: 'Kotak', amount: '' }, { label: 'Isi 1 (kurma / kacang / dried fruit)', amount: '' }, { label: 'Bekas / ziplock', amount: '' }, { label: 'Upah bungkus', amount: '' }]
const s = (n: number | null | undefined) => n == null ? '' : String(n)
function formFrom(i: GiftCalcInputs): Form {
  const kb = {} as Record<KosBaharuKey, string>
  for (const k of KB_KEYS) kb[k] = s(i.kosBaharu[k])
  return { qty: s(i.qty), d: s(i.diskaunPct), k: s(i.komisyenPct), ks: s(i.komisyenSalePct), f: s(i.fiPct), m: s(i.marginSasaranPct), sticker: i.sticker, ss: s(i.stickerSell), dl: s(i.cajDelivery), hm: s(i.hargaManual), kg: s(i.kurmaRmPerKg), kb, kt: { design: i.kosTetap.design ? s(i.kosTetap.design) : '', penghantaran: i.kosTetap.penghantaran ? s(i.kosTetap.penghantaran) : '', operasi: i.kosTetap.operasi ? s(i.kosTetap.operasi) : '' } }
}
const numOr = (v: string, fb: number) => { const x = Number(v); return v.trim() !== '' && Number.isFinite(x) ? x : fb }
const numOpt = (v: string) => { const x = Number(v); return v.trim() !== '' && Number.isFinite(x) ? x : null }
function inputsFrom(f: Form): GiftCalcInputs {
  const kosBaharu: GiftCalcInputs['kosBaharu'] = {}
  for (const k of KB_KEYS) { const v = numOpt(f.kb[k]); if (v != null) kosBaharu[k] = v }
  return {
    qty: Math.max(1, Math.floor(numOr(f.qty, 100))), diskaunPct: numOr(f.d, 0), komisyenPct: numOr(f.k, 0), komisyenSalePct: numOr(f.ks, 0), fiPct: numOr(f.f, 0), marginSasaranPct: numOr(f.m, 20),
    sticker: f.sticker, stickerSell: numOr(f.ss, STICKER_DEFAULTS.sell), cajDelivery: numOr(f.dl, 0), hargaManual: numOpt(f.hm), kurmaRmPerKg: numOpt(f.kg),
    kosBaharu, kosTetap: { design: numOr(f.kt.design, 0), penghantaran: numOr(f.kt.penghantaran, 0), operasi: numOr(f.kt.operasi, 0) },
  }
}

export function KalkulatorClient({ sheet, initialQuery }: { sheet: KalkulatorSheet; initialQuery: Record<string, string | string[] | undefined> }) {
  const router = useRouter()
  const [sel, setSel] = useState(() => { const d = decodeCalcQuery(initialQuery).sel; return { kurma: d.kurma ?? '', weight: d.weight ?? '', ref: d.ref ?? '', mode: (d.mode ?? 'sheet') as CalcMode } })
  const [lines, setLines] = useState<LineForm[]>(() => { const d = decodeCalcQuery(initialQuery).sel; return d.lines?.length ? d.lines.map(l => ({ label: l.label, amount: s(l.amount) })) : DEFAULT_LINES })
  const [form, setForm] = useState<Form>(() => formFrom(decodeCalcQuery(initialQuery).inputs))
  const [helper, setHelper] = useState({ kurma: '', gram: '100' })   // pembantu baris kurma (kiraan bebas)
  const [busy, setBusy] = useState(false)
  const upd = (patch: Partial<Form>) => setForm(f => ({ ...f, ...patch }))
  const bebas = sel.mode === 'bebas'

  // Pilihan berkesan diterbitkan: kurma/berat yang tak wujud dalam cache → yang pertama (bukan setState dalam effect)
  const kurmas = useMemo(() => [...new Set(sheet.rows.map(r => r.kurma))], [sheet.rows])
  const effKurma = kurmas.includes(sel.kurma) ? sel.kurma : (kurmas[0] ?? '')
  const weights = useMemo(() => [...new Set(sheet.rows.filter(r => r.kurma === effKurma).map(r => r.weight))].sort((a, b) => weightGrams(a) - weightGrams(b)), [sheet.rows, effKurma])
  const effWeight = weights.includes(sel.weight) ? sel.weight : (weights[0] ?? '')
  const inputs = useMemo(() => inputsFrom(form), [form])
  const tiers = useMemo(() => tiersFor(sheet.rows, effKurma, effWeight), [sheet.rows, effKurma, effWeight])
  const picked = useMemo(() => pickCustomTier(sheet.rows, effKurma, effWeight, inputs.qty), [sheet.rows, effKurma, effWeight, inputs.qty])
  const stickerCfg = sheet.sticker ?? STICKER_DEFAULTS
  const manualLines = useMemo(() => lines.map(l => ({ label: l.label, amount: numOr(l.amount, 0) })), [lines])
  const source = useMemo<CalcSource | null>(() => bebas ? { lines: manualLines } : picked.row, [bebas, manualLines, picked.row])
  const result = useMemo(() => source ? computeGiftCalc(source, inputs, stickerCfg) : null, [source, inputs, stickerCfg])

  // Rujukan untuk kiraan bebas: kos kurma RM/kg (dari kos kurma/unit ÷ gram) & kos kotak master ikut berat × tier
  const rmPerKg = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of sheet.rows) { const g = weightGrams(r.weight); if (g > 0 && r.cost.kurma > 0 && !m.has(r.kurma)) m.set(r.kurma, r2(r.cost.kurma / g * 1000)) }
    return m
  }, [sheet.rows])
  const kotakRef = useMemo(() => {
    const ws = [...new Set(sheet.rows.map(r => r.weight))].sort((a, b) => weightGrams(a) - weightGrams(b))
    return ws.map(w => { const seen = new Map<number, number>(); for (const r of sheet.rows) if (r.weight === w && !seen.has(r.qty)) seen.set(r.qty, r.cost.kotak); return { w, tiers: [...seen.entries()].sort((a, b) => a[0] - b[0]) } })
  }, [sheet.rows])
  const helperKurma = rmPerKg.has(helper.kurma) ? helper.kurma : (kurmas.find(k => rmPerKg.has(k)) ?? '')

  // State → URL (kongsi pautan). replaceState diselaraskan Next 16 dengan router; tiada navigasi.
  useEffect(() => {
    const qs = encodeCalcQuery({ kurma: effKurma, weight: effWeight, ref: sel.ref, mode: sel.mode, lines: bebas ? manualLines : [] }, inputs)
    window.history.replaceState(null, '', `${window.location.pathname}?${qs}`)
  }, [effKurma, effWeight, sel.ref, sel.mode, bebas, manualLines, inputs])

  async function pull() {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/settings/gift-cost-sheet', { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Gagal tarik sheet'); return }
      const d = j.diff ?? {}
      toast.success(`Sheet ditarik: ${j.sheet?.rows?.length ?? 0} baris (${d.added ?? 0} baharu, ${d.changed ?? 0} berubah, ${d.removed ?? 0} dibuang)`)
      router.refresh()
    } finally { setBusy(false) }
  }
  async function copy(text: string, ok: string) {
    try { await navigator.clipboard.writeText(text); toast.success(ok) } catch { toast.error('Tidak dapat salin — pelayar sekat papan keratan') }
  }
  const setLine = (i: number, patch: Partial<LineForm>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l))
  const addKurmaLine = () => {
    const g = Math.max(1, Math.floor(numOr(helper.gram, 100)))
    const perKg = rmPerKg.get(helperKurma)
    if (!perKg) return
    setLines(ls => [...ls.filter(l => l.label.trim() || l.amount.trim()), { label: `${helperKurma} ${g}g`, amount: r2(perKg * g / 1000).toFixed(2) }])
  }
  const pakejName = sel.ref ? `Custom Gift Box — ${sel.ref}` : 'Custom Gift Box (pakej khas)'
  function toQuotation() {
    if (!result) return
    const qty = inputs.qty
    const name = bebas ? pakejName : sheetItemName(picked.row!) + (inputs.sticker ? ' + sticker logo' : '')
    const parts = bebas
      ? [result.kos.lines.filter(l => l.diguna > 0).map(l => l.label).join(', '), `${fmtN(qty)} kotak`, inputs.diskaunPct ? `diskaun ${inputs.diskaunPct}% termasuk` : '']
      : [`${picked.row!.kurma} ${picked.row!.weight}`, `${fmtN(qty)} kotak`, `tier ${fmtN(picked.row!.qty)}`, inputs.diskaunPct ? `diskaun ${inputs.diskaunPct}% termasuk` : '', sel.ref]
    const payload = {
      items: [{ name, description: parts.filter(Boolean).join(' · '), qty, unit: 'box', rate: result.harga.selepasDiskaun }],
      charges: result.pesanan.delivery > 0 ? [{ label: 'Caj penghantaran', amount: result.pesanan.delivery }] : [],
    }
    try { sessionStorage.setItem(QUOTATION_HANDOFF_KEY, JSON.stringify(payload)) } catch { toast.error('Pelayar sekat storan sesi — buat sebut harga secara manual'); return }
    router.push('/admin/quotations/new')
  }
  const summaryArgs = (internal: boolean) => ({ kurma: bebas ? (sel.ref || 'Pakej custom') : picked.row!.kurma, weight: bebas ? '' : picked.row!.weight, ref: sel.ref, inputs, result: result!, link: internal ? window.location.href : undefined, internal })

  const header = (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Sumber: Sheet &quot;Harga Giftbox {sheet.version}&quot; · kategori Custom sahaja</p>
          <p className="text-xs text-gray-500 mt-1">
            {sheet.rows.length ? `${sheet.rows.length} baris · ${kurmas.length} jenis kurma · ditarik ${fmtDT(sheet.fetched_at)}` : 'Cache Sheet belum ada baris Custom.'}
            {' '}· Sticker: jual {fmtRm(stickerCfg.sell)} · kos {fmtRm(stickerCfg.cost + stickerCfg.tampal)} · min {stickerCfg.min_pcs} keping
            <span className={`ml-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${sheet.sticker ? 'border-gray-200 text-gray-600' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>{sheet.sticker ? 'dari Sheet' : 'lalai — tarik Sheet untuk nilai terkini'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={GIFT_COST_SHEET_EDIT_URL} target="_blank" rel="noreferrer" className={btnGhost}><ExternalLink className="h-4 w-4" />Buka Sheet</a>
          <button type="button" onClick={pull} disabled={busy} className={btnPrimary}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Tarik dari Sheet</button>
        </div>
      </div>
    </div>
  )

  if (!sheet.rows.length && !bebas) {
    return (
      <div className="space-y-4">
        {header}
        <div className={`${card} text-sm text-gray-600 space-y-3`}>
          <p>Sheet belum ditarik atau tiada baris kategori &quot;Custom kuantiti kecil&quot; / &quot;Custom pukal&quot;. Tekan <b>Tarik dari Sheet</b> di atas, kemudian page ini akan terus boleh digunakan.</p>
          <button type="button" onClick={() => setSel(x => ({ ...x, mode: 'bebas' }))} className={btnGhost}>Guna kiraan bebas dahulu</button>
        </div>
      </div>
    )
  }

  const r = result
  const row = bebas ? null : picked.row
  const marginOk = r?.pesanan.marginCukup ?? false
  const num = (key: keyof Omit<Form, 'kb' | 'kt' | 'sticker'>, label: string, extra?: { step?: string; max?: string; hint?: string; placeholder?: string }) => (
    <div>
      <label className={lbl}>{label}</label>
      <input type="number" inputMode="decimal" min="0" max={extra?.max} step={extra?.step ?? '0.01'} value={form[key]} onChange={e => upd({ [key]: e.target.value } as Partial<Form>)} placeholder={extra?.placeholder} className={`${inp} font-mono`} />
      {extra?.hint && <p className="text-[10px] text-gray-400 mt-0.5">{extra.hint}</p>}
    </div>
  )
  const modeBtn = (m: CalcMode, label: string, hint: string) => (
    <button type="button" onClick={() => setSel(x => ({ ...x, mode: m }))} className={`flex-1 rounded-xl border px-3 py-2 text-left ${sel.mode === m ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`} aria-pressed={sel.mode === m}>
      <span className="block text-sm font-bold">{label}</span><span className={`block text-[11px] ${sel.mode === m ? 'text-gray-300' : 'text-gray-500'}`}>{hint}</span>
    </button>
  )

  return (
    <div className="space-y-4">
      {header}

      <div className="flex gap-2">
        {modeBtn('sheet', 'Ikut Sheet', 'Kurma × berat × tier kuantiti — harga katalog & kos master')}
        {modeBtn('bebas', 'Kiraan bebas', 'Pakej khas: kotak lain, kacang, dried fruit, bekas — isi kos sendiri')}
      </div>

      <div className="grid md:grid-cols-2 gap-4 items-start">
        {/* ── Kiri: input (sel kuning Sheet) ── */}
        <div className="space-y-4">
          <div className={card}>
            <p className="text-sm font-bold text-gray-900 mb-3">1 · Butiran pesanan</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2"><label className={lbl}>{bebas ? 'Nama pakej / pelanggan' : 'Pelanggan / rujukan'}</label><input value={sel.ref} onChange={e => setSel(x => ({ ...x, ref: e.target.value }))} placeholder={bebas ? 'cth. Pakej Raya ABC — kotak + 2 kurma + kacang' : 'cth. Syarikat ABC — Ramadan 2027'} className={inp} /></div>
              {!bebas && <div><label className={lbl}>Kurma</label><select value={effKurma} onChange={e => setSel(x => ({ ...x, kurma: e.target.value, weight: '' }))} className={inp}>{kurmas.map(k => <option key={k} value={k}>{k}</option>)}</select></div>}
              {!bebas && <div><label className={lbl}>Berat</label><select value={effWeight} onChange={e => setSel(x => ({ ...x, weight: e.target.value }))} className={inp}>{weights.map(w => <option key={w} value={w}>{w}</option>)}</select></div>}
              {num('qty', 'Kuantiti kotak', { step: '1', hint: bebas ? 'Kuantiti pesanan' : tiers.length ? `Tier: ${tiers.map(t => `@${fmtN(t.qty)} ${fmtRm(t.price)}`).join(' · ')}` : 'Tiada tier untuk kombinasi ini' })}
              {bebas && <div />}
            </div>

            {bebas && (
              <div className="mt-3 rounded-xl border border-dashed border-gray-300 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-2">Kos seunit (RM / kotak) <span className="font-normal normal-case tracking-normal text-gray-400">— senaraikan setiap bahan seperti kiraan WhatsApp</span></p>
                <div className="space-y-1.5">
                  {lines.map((l, i) => (
                    <div key={i} className="grid grid-cols-[minmax(0,1fr)_6.5rem_2rem] gap-1.5 items-center">
                      <input value={l.label} onChange={e => setLine(i, { label: e.target.value })} placeholder={`Bahan ${i + 1}`} className={inp} aria-label={`Bahan ${i + 1}`} />
                      <input type="number" inputMode="decimal" min="0" step="0.01" value={l.amount} onChange={e => setLine(i, { amount: e.target.value })} placeholder="0.00" className={`${inp} font-mono text-right`} aria-label={`Kos bahan ${i + 1}`} />
                      <button type="button" onClick={() => setLines(ls => ls.length > 1 ? ls.filter((_, j) => j !== i) : ls)} className="h-8 w-8 grid place-items-center rounded-lg border border-gray-200 text-gray-500 hover:text-red-600 hover:border-red-200" aria-label="Buang baris"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button type="button" onClick={() => setLines(ls => [...ls, { label: '', amount: '' }])} className={btnTiny}><Plus className="h-3.5 w-3.5" />Tambah baris</button>
                </div>
                {rmPerKg.size > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-dashed border-gray-200">
                    <span className="text-[11px] font-semibold text-gray-500">Kurma dari master:</span>
                    <select value={helperKurma} onChange={e => setHelper(h => ({ ...h, kurma: e.target.value }))} className={`${inp} w-auto py-1 text-xs`} aria-label="Kurma dari master">{kurmas.filter(k => rmPerKg.has(k)).map(k => <option key={k} value={k}>{k} · RM{rmPerKg.get(k)}/kg</option>)}</select>
                    <input type="number" inputMode="numeric" min="1" step="10" value={helper.gram} onChange={e => setHelper(h => ({ ...h, gram: e.target.value }))} className={`${inp} w-16 py-1 text-xs font-mono`} aria-label="Gram" />
                    <span className="text-xs text-gray-500">g</span>
                    <button type="button" onClick={addKurmaLine} className={btnTiny}><Plus className="h-3.5 w-3.5" />Tambah</button>
                  </div>
                )}
                {kotakRef.length > 0 && (
                  <p className="text-[10px] text-gray-400 mt-2">Rujukan kos kotak master: {kotakRef.map(k => `${k.w} ${k.tiers.map(([q, c]) => `@${fmtN(q)} ${c.toFixed(2)}`).join(' · ')}`).join(' | ')}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 mt-3">
              {num('d', 'Diskaun pelanggan (%)', { max: '100', hint: '0% = harga biasa' })}
              {num('k', 'Komisyen ejen (%)', { max: '100', hint: 'Ejen luar · atas jualan produk selepas diskaun' })}
              {num('ks', 'Komisyen team sale (%)', { max: '100', hint: 'Lalai 2% · atas jualan produk selepas diskaun' })}
              {num('f', 'Fi jualan produk (%)', { max: '100', hint: 'Platform / fi lain atas jualan bersih' })}
              {num('m', 'Margin minimum sasaran (%)', { max: '100', step: '1', hint: bebas ? 'Harga cadangan diterbit dari sasaran ini' : undefined })}
              {num('dl', 'Caj delivery pelanggan (RM)', { hint: 'Masuk jumlah bayar; tiada komisyen' })}
              <div>
                <label className={lbl}>Tambah sticker logo?</label>
                <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
                  {[false, true].map(v => <button key={String(v)} type="button" onClick={() => upd({ sticker: v })} className={`flex-1 py-1.5 font-semibold ${form.sticker === v ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{v ? 'Ya' : 'Tidak'}</button>)}
                </div>
                <p className="text-[10px] text-gray-400 mt-0.5">Minimum {stickerCfg.min_pcs} keping{bebas ? ' · kos sahaja, harga ikut margin' : ''}</p>
              </div>
              {form.sticker && !bebas && num('ss', 'Caj jual sticker / unit (RM)', { placeholder: String(stickerCfg.sell) })}
              {num('hm', 'Harga manual / kotak (RM)', { hint: 'Kosong = guna cadangan', placeholder: r ? r.harga.cadangan.toFixed(2) : undefined })}
              {!bebas && num('kg', 'Kos kurma baharu (RM/kg)', { hint: `Kosong = kos master${row ? ` ${fmtRm(row.cost.kurma)}/kotak` : ''}` })}
            </div>
          </div>

          {!bebas && (
            <details className="rounded-2xl border border-gray-200 bg-white">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700 hover:text-gray-900">Kos baharu seunit (lanjutan) <span className="text-xs font-normal text-gray-400">— kosong = ikut master</span></summary>
              <div className="px-4 pb-4 pt-1 border-t border-gray-100 grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                {KB_KEYS.map(k => {
                  const master = r?.kos.lines.find(l => l.key === k)?.master
                  return (
                    <div key={k}>
                      <label className="block text-[10px] font-semibold text-gray-600 mb-0.5 truncate" title={KB_LABEL[k]}>{KB_LABEL[k]}</label>
                      <input type="number" inputMode="decimal" min="0" step="0.01" value={form.kb[k]} onChange={e => setForm(f => ({ ...f, kb: { ...f.kb, [k]: e.target.value } }))} placeholder={master != null ? master.toFixed(2) : '0.00'} className={`${inp} font-mono text-right px-2 ${form.kb[k] ? 'border-gray-900' : ''}`} aria-label={KB_LABEL[k]} />
                    </div>
                  )
                })}
              </div>
            </details>
          )}

          <details className="rounded-2xl border border-gray-200 bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700 hover:text-gray-900">Kos tetap / pesanan (RM) <span className="text-xs font-normal text-gray-400">— sekali bagi satu pesanan</span></summary>
            <div className="px-4 pb-4 pt-1 border-t border-gray-100 grid grid-cols-3 gap-2 mt-2">
              {(['design', 'penghantaran', 'operasi'] as const).map(k => (
                <div key={k}>
                  <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">{k === 'design' ? 'Design / persediaan' : k === 'penghantaran' ? 'Kos penghantaran' : 'Operasi lain'}</label>
                  <input type="number" inputMode="decimal" min="0" step="0.01" value={form.kt[k]} onChange={e => setForm(f => ({ ...f, kt: { ...f.kt, [k]: e.target.value } }))} placeholder="0.00" className={`${inp} font-mono text-right px-2`} />
                </div>
              ))}
            </div>
          </details>
        </div>

        {/* ── Kanan: hasil ── */}
        <div className="space-y-4">
          {!r ? (
            <div className={`${card} text-sm text-gray-600 inline-flex items-start gap-2`}><Info className="h-4 w-4 mt-0.5 shrink-0" />Tiada harga master untuk <b className="mx-1">{effKurma} {effWeight}</b> — rujuk pemilik atau semak Sheet.</div>
          ) : (
            <>
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">2 · Harga cadangan / kotak</p>
                <div className="flex flex-wrap items-end justify-between gap-3 mt-1">
                  <p className="font-mono text-3xl font-black text-gray-900 tabular-nums">{fmtRm(r.harga.cadangan)}</p>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${marginOk ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                    {marginOk ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}{marginOk ? 'MARGIN MENCUKUPI' : 'MARGIN TIDAK CUKUP'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  {bebas ? <>Kos {fmtRm(r.kos.seunit)}/kotak · margin sasaran {inputs.marginSasaranPct}% · bundar naik RM0.10 · </> : null}
                  Selepas diskaun / kotak <b className="font-mono text-gray-900">{fmtRm(r.harga.selepasDiskaun)}</b>{inputs.hargaManual != null && <> · harga manual <b className="font-mono text-gray-900">{fmtRm(r.harga.jual)}</b> menimpa cadangan</>}
                </p>
              </div>

              <div className={card}>
                <dl className="text-sm divide-y divide-gray-100">
                  {([
                    bebas
                      ? ['Kos seunit (senarai anda)', fmtRm(r.kos.seunit), inputs.sticker ? 'termasuk sticker + tampal' : '']
                      : ['Harga katalog + sticker', fmtRm(r.harga.katalogSticker ?? 0), inputs.sticker ? '' : `katalog sahaja ${fmtRm(r.harga.katalog ?? 0)}`],
                    ['Cadangan jual / kotak', fmtRm(r.harga.cadangan), bebas ? `minimum ${r.harga.minimumMargin != null ? fmtRm(r.harga.minimumMargin) : '—'} → bundar naik RM0.10` : ''],
                    [`Minimum untuk margin ${inputs.marginSasaranPct}%`, r.harga.minimumMargin == null ? '—' : fmtRm(r.harga.minimumMargin), ''],
                    ['Tier kuantiti digunakan', r.tier.label, r.notes[0] ?? ''],
                    ['Jualan produk selepas diskaun', fmtRm(r.pesanan.jualan), `${fmtRm(r.harga.selepasDiskaun)} × ${fmtN(inputs.qty)}`],
                    [`Komisyen ejen ${inputs.komisyenPct}%`, fmtRm(r.pesanan.komisyen), ''],
                    [`Komisyen team sale ${inputs.komisyenSalePct}%`, fmtRm(r.pesanan.komisyenSale), ''],
                    [`Fi jualan produk ${inputs.fiPct}%`, fmtRm(r.pesanan.fi), ''],
                    ['Jumlah kos produk + operasi', fmtRm(r.kos.jumlah), `${fmtRm(r.kos.seunit)} × ${fmtN(inputs.qty)}${r.kos.tetap ? ` + tetap ${fmtRm(r.kos.tetap)}` : ''}`],
                  ] as [string, string, string][]).map(([k, v, sub]) => (
                    <div key={k} className="flex items-baseline justify-between gap-3 py-1.5">
                      <dt className="text-gray-600">{k}{sub && <span className="block text-[11px] text-gray-400">{sub}</span>}</dt>
                      <dd className="font-mono font-semibold text-gray-900 tabular-nums text-right">{v}</dd>
                    </div>
                  ))}
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-bold text-gray-900">Baki untung pesanan</dt>
                    <dd className={`font-mono font-black text-lg tabular-nums ${r.pesanan.baki < 0 ? 'text-red-700' : 'text-gray-900'}`}>{fmtRm(r.pesanan.baki)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-gray-600">Margin selepas semua input</dt>
                    <dd className={`font-mono font-bold tabular-nums ${marginOk ? 'text-green-700' : 'text-red-700'}`}>{r.pesanan.marginPct.toFixed(1)}%<span className="text-[11px] font-normal text-gray-400"> / sasaran {inputs.marginSasaranPct}%</span></dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-gray-600">Jumlah pelanggan bayar{r.pesanan.delivery ? <span className="block text-[11px] text-gray-400">termasuk delivery {fmtRm(r.pesanan.delivery)}</span> : null}</dt>
                    <dd className="font-mono font-semibold text-gray-900 tabular-nums">{fmtRm(r.pesanan.pelangganBayar)}</dd>
                  </div>
                </dl>
                {(r.warnings.length > 0 || (!bebas && picked.warning)) && (
                  <ul className="mt-3 space-y-1">
                    {[...new Set([bebas ? null : picked.warning, ...r.warnings].filter(Boolean) as string[])].map(w => <li key={w} className="flex items-start gap-1.5 text-xs text-amber-700"><AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />{w}</li>)}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={toQuotation} className={btnPrimary}><FileText className="h-4 w-4" />Buat sebut harga</button>
                <button type="button" onClick={() => copy(summaryText(summaryArgs(false)), 'Ringkasan pelanggan disalin')} className={btnGhost}><ClipboardCopy className="h-4 w-4" />Salin untuk pelanggan</button>
                <button type="button" onClick={() => copy(summaryText(summaryArgs(true)), 'Ringkasan dalaman (dengan kos) disalin')} className={btnGhost}><ClipboardCopy className="h-4 w-4" />Salin ringkasan dalaman</button>
                <button type="button" onClick={() => copy(window.location.href, 'Pautan kiraan disalin')} className={btnGhost}><Link2 className="h-4 w-4" />Salin pautan</button>
              </div>
            </>
          )}
        </div>
      </div>

      {r && (
        <>
          {/* ── Pecahan kos seunit ── */}
          <div className={card}>
            <p className="text-sm font-bold text-gray-900 mb-2">Pecahan kos / unit <span className="text-xs font-normal text-gray-500">{bebas ? '— senarai anda' : `— tier @${fmtN(r.tier.qty)} · master dari Sheet, baharu dari input anda`}</span></p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-100"><th className="text-left py-1.5 font-bold">Komponen</th><th className="text-right py-1.5 font-bold">{bebas ? 'Kos' : 'Kos master'}</th>{!bebas && <th className="text-right py-1.5 font-bold">Kos baharu</th>}<th className="text-right py-1.5 font-bold">Diguna</th></tr></thead>
                <tbody className="divide-y divide-gray-50 font-mono tabular-nums">
                  {r.kos.lines.filter(l => l.master !== 0 || l.baharu != null || (l.key === 'sticker' && inputs.sticker)).map(l => (
                    <tr key={l.key}><td className="py-1.5 font-sans text-gray-700">{l.label}</td><td className="py-1.5 text-right text-gray-500">{l.master.toFixed(2)}</td>{!bebas && <td className={`py-1.5 text-right ${l.baharu != null ? 'text-gray-900 font-semibold' : 'text-gray-300'}`}>{l.baharu != null ? l.baharu.toFixed(2) : '—'}</td>}<td className="py-1.5 text-right font-semibold text-gray-900">{l.diguna.toFixed(2)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-gray-200 font-mono tabular-nums"><td className="py-2 font-sans font-bold text-gray-900">Jumlah kos seunit</td><td className="py-2 text-right text-gray-500">{row ? row.total_cost.toFixed(2) : ''}</td>{!bebas && <td />}<td className="py-2 text-right font-black text-gray-900">{r.kos.seunit.toFixed(2)}</td></tr></tfoot>
              </table>
            </div>
          </div>

          {/* ── Cara kira ── */}
          <details className="rounded-2xl border border-gray-200 bg-white" open>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700 hover:text-gray-900">Cara kira <span className="text-xs font-normal text-gray-400">— setiap langkah dengan nombor semasa</span></summary>
            <div className="px-4 pb-4 pt-1 border-t border-gray-100">
              <ol className="divide-y divide-gray-50 text-sm">
                {r.steps.map((st, i) => (
                  <li key={st.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-2 py-2 items-baseline">
                    <span className="text-[11px] text-gray-400 font-mono">{i + 1}.</span>
                    <div><p className="text-gray-800 font-semibold">{st.label}</p><p className="text-[11px] text-gray-500 font-mono break-words">{st.formula}</p></div>
                    <span className="font-mono font-semibold text-gray-900 tabular-nums">{st.unit === 'pct' ? `${st.value.toFixed(1)}%` : fmtRm(st.value)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </details>
        </>
      )}

      {/* ── Panduan ── */}
      <details className="rounded-2xl border border-gray-200 bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700 hover:text-gray-900">Panduan kalkulator</summary>
        <div className="px-4 pb-4 pt-1 border-t border-gray-100">
          <ul className="list-disc pl-5 text-xs text-gray-600 space-y-1 mt-2">
            <li><b>Ikut Sheet</b>: tier automatik ikut kuantiti — kuantiti kecil 50 / 100 / 200 kotak, pukal 500 / 1,000 / 2,000. Kuantiti antara tier guna tier bawahnya (300 kotak → harga tier 200). Minimum 50 kotak. Harga cadangan = harga katalog tier (+ caj sticker/unit {fmtRm(stickerCfg.sell)} jika sticker).</li>
            <li><b>Kiraan bebas</b>: untuk pakej yang tiada dalam Sheet (kotak lain, kacang, dried fruit, bekas, alas). Senaraikan setiap kos seunit; harga cadangan = harga minimum untuk margin sasaran, dibundarkan naik ke RM0.10. Butang &quot;Kurma dari master&quot; kira kos kurma ikut RM/kg Sheet × gram.</li>
            <li><b>Sticker logo</b> minimum {stickerCfg.min_pcs} keping; kos {fmtRm(stickerCfg.cost)} + tampal {fmtRm(stickerCfg.tampal)} seunit.</li>
            <li><b>Diskaun</b> dibundarkan ke sen seunit; <b>komisyen ejen, komisyen team sale (lalai 2%) &amp; fi</b> dibundarkan bagi satu pesanan dan dikira atas jualan produk selepas diskaun sahaja.</li>
            <li><b>Caj delivery pelanggan</b> masuk jumlah bayar &amp; margin, tetapi tiada komisyen/fi. Kos penghantaran sebenar isi di &quot;Kos tetap / pesanan&quot;.</li>
            <li><b>Margin</b> = baki untung ÷ jumlah pelanggan bayar. &quot;Minimum untuk margin&quot; = harga/kotak terendah supaya margin ≥ sasaran selepas diskaun, komisyen, fi &amp; kos tetap.</li>
            <li>Deposit 50% untuk mula produksi; penghantaran dikira berasingan. Harga &amp; kos master ikut Sheet — ubah di Sheet, kemudian <b>Tarik dari Sheet</b>.</li>
          </ul>
        </div>
      </details>
    </div>
  )
}
