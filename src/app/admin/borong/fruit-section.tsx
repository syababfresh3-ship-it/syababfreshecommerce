'use client'

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, ExternalLink, RefreshCw, Table2, Send, PackagePlus, MessageCircle } from 'lucide-react'
import { cartonLabel, fruitRowKey, suggestCategorySlug, type FruitRow, type FruitSheet } from '@/lib/borong-fruit'

// Bahagian BUAH di Admin › Borong (29 Nov 2026): tarik sheet "Hermes - Invois Syababfresh › Harga Borong", padankan baris →
// produk/varian borong POS (produk tersembunyi dari kedai), hantar harga tier 3–9 (paling mahal) ke POS. Satu tempat untuk
// semua harga borong: kurma (panel di atas) + buah (panel ini). Produk *-borong = tempat simpan, bukan tempat edit.
interface Variant { id: string; name: string; price: number }
interface Product { id: string; slug: string; name: string; price: number; active: boolean; posHidden: boolean; borong: boolean; categoryId: string | null; variants: Variant[]; listPrice: number | null }
interface Cat { id: string; name: string; slug: string }
const box = 'bg-white border border-gray-200 rounded-2xl p-4'
const inp = 'border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500'
const rm = (n: number) => `RM${n.toFixed(2)}`
const fmtDT = (v: string | null | undefined) => v ? new Date(v).toLocaleString('en-MY', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

export function BorongFruitSection() {
  const [sheet, setSheet] = useState<FruitSheet | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [cats, setCats] = useState<Cat[]>([])
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState<'' | 'fetch' | 'push' | string>('')

  useEffect(() => {
    let alive = true
    fetch('/api/admin/borong/fruit').then(r => r.ok ? r.json() : null).then(j => { if (!alive || !j) return; setSheet(j.sheet ?? null); setProducts(j.products ?? []); setCats(j.categories ?? []); setSource(j.source ?? '') }).catch(() => {})
    return () => { alive = false }
  }, [])

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/admin/borong/fruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error ?? 'Gagal')
    return j
  }
  const pull = async () => {
    setBusy('fetch')
    try { const j = await post({ action: 'fetch' }); setSheet(j.sheet); setProducts(j.products ?? products); toast.success(`${j.sheet.rows.length} baris ditarik${j.added ? ` · ${j.added} baharu` : ''}`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal tarik sheet') } finally { setBusy('') }
  }
  const setMap = async (r: FruitRow, value: string) => {
    const key = fruitRowKey(r)
    setBusy(key)
    try {
      const body = value === 'skip' ? { action: 'map', name: r.name, skip: true } : value === '' ? { action: 'map', name: r.name, productId: null } : (() => { const [productId, variantId] = value.split('|'); return { action: 'map', name: r.name, productId, variantId: variantId || null } })()
      const j = await post(body); setSheet(s => s ? { ...s, map: j.map } : s)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal simpan padanan') } finally { setBusy('') }
  }
  const push = async () => {
    if (!confirm(`Hantar ke POS untuk ${pending.length} baris yang berubah? Harga tier 3–9 dan nama varian karton (ikut kolum Saiz karton) akan ditimpa.`)) return
    setBusy('push')
    try {
      const j = await post({ action: 'push' }); setProducts(j.products ?? products); setSheet(s => s ? { ...s, pushed_at: j.pushed_at } : s)
      const renamed = (j.changed ?? []).filter((c: { renamedTo?: string | null }) => c.renamedTo).length
      toast.success(`${j.changed.length} baris dikemas kini${renamed ? ` (${renamed} nama karton)` : ''}${j.skipped?.length ? ` · ${j.skipped.length} dilangkau` : ''}`, { duration: 6000 })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal hantar') } finally { setBusy('') }
  }
  const create = async (r: FruitRow) => {
    const slug = suggestCategorySlug(r.name); const cat = cats.find(c => c.slug === slug)
    if (!confirm(`Cipta produk "${r.name.replace(/\([^)]*\)/g, '').replace(/\b\d+(\.\d+)?\s*(biji|kg)\b/gi, '').replace(/\s+/g, ' ').trim()} Borong" (tersembunyi dari kedai, varian karton ${r.carton || '—'} pada ${r.tier1 != null ? rm(r.tier1) : '—'}, kategori ${cat?.name ?? 'Buah Import'})? Kategori boleh ditukar di Catalog kemudian.`)) return
    setBusy(fruitRowKey(r))
    try { const j = await post({ action: 'create', name: r.name, categoryId: cat?.id ?? null }); setProducts(j.products ?? products); setSheet(s => s ? { ...s, map: j.map } : s); toast.success('Produk dicipta & dipadankan') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal cipta produk') } finally { setBusy('') }
  }

  // Suis Jual / Habis: sorok produk dari POS bila stok habis (pos_product_settings.is_hidden); harga & padanan kekal
  const toggle = async (p: Product) => {
    setBusy('toggle:' + p.id)
    try { const j = await post({ action: 'toggle', productId: p.id, hidden: !p.posHidden }); setProducts(j.products ?? products); toast.success(p.posHidden ? `${p.name}: dijual semula di POS` : `${p.name}: ditanda habis, disorok dari POS`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal') } finally { setBusy('') }
  }
  // Senarai penuh ke grup staf (Kuning → Wholesale PRICE): pratonton dulu, kemudian hantar
  const [preview, setPreview] = useState<string | null>(null)
  const openPreview = async () => {
    setBusy('preview')
    try { const j = await post({ action: 'preview' }); setPreview(j.preview ?? '') } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal') } finally { setBusy('') }
  }
  const broadcast = async () => {
    setBusy('broadcast')
    try { const j = await post({ action: 'broadcast' }); toast.success(`Senarai penuh (${j.count} baris) dihantar ke grup staf`, { duration: 6000 }); setPreview(null) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal hantar') } finally { setBusy('') }
  }
  const options = useMemo(() => products.flatMap(p => { const tag = p.active ? '' : ' (tidak aktif)'; return p.variants.length ? p.variants.map(v => ({ value: `${p.id}|${v.id}`, label: `${p.name} · ${v.name}${tag}` })) : [{ value: `${p.id}|`, label: `${p.name}${tag}` }] }), [products])
  const current = (r: FruitRow): { price: number | null; label: string | null } => {
    const m = sheet?.map[fruitRowKey(r)]; if (!m?.productId) return { price: null, label: null }
    const p = products.find(x => x.id === m.productId); if (!p) return { price: null, label: 'produk hilang' }
    if (m.variantId) { const v = p.variants.find(x => x.id === m.variantId); return v ? { price: v.price, label: `${p.name} · ${v.name}` } : { price: null, label: 'varian hilang' } }
    return { price: p.listPrice ?? p.price, label: p.name }
  }
  const status = (r: FruitRow) => {
    const m = sheet?.map[fruitRowKey(r)]
    if (m?.skip) return { kind: 'skip' as const, text: 'Langkau' }
    if (r.tier1 == null) return { kind: 'none' as const, text: 'Tiada harga' }
    if (!m?.productId) return { kind: 'new' as const, text: 'Tiada produk' }
    const c = current(r); if (c.price == null) return { kind: 'none' as const, text: c.label ?? '—' }
    const p = products.find(x => x.id === m.productId); const inactive = p?.active === false ? ' · produk tidak aktif' : ''
    const v = m.variantId ? p?.variants.find(x => x.id === m.variantId) : null
    const nameDiff = !!(v && p?.borong && v.name !== cartonLabel(r.carton))   // nama varian ikut sheet penuh
    const priceDiff = Math.abs(c.price - r.tier1) >= 0.005
    if (!priceDiff && !nameDiff) return { kind: 'same' as const, text: `Sama${inactive}` }
    return { kind: 'diff' as const, text: `${priceDiff ? `${rm(c.price)} → ${rm(r.tier1)}` : ''}${priceDiff && nameDiff ? ' · ' : ''}${nameDiff ? `nama → ${cartonLabel(r.carton)}` : ''}${inactive}` }
  }
  const pending = (sheet?.rows ?? []).filter(r => status(r).kind === 'diff')
  const chip: Record<string, string> = { same: 'bg-gray-100 text-gray-600', diff: 'bg-amber-100 text-amber-900', new: 'bg-red-50 text-red-700', skip: 'bg-gray-50 text-gray-400', none: 'bg-gray-50 text-gray-400' }

  return (
    <div className={box}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 inline-flex items-center gap-1.5"><Table2 className="h-3.5 w-3.5" />Buah — sheet &quot;Hermes › Harga Borong&quot;</p>
          <p className="text-xs text-gray-500 mt-1">{sheet ? `${sheet.rows.length} baris · ditarik ${fmtDT(sheet.fetched_at)} · dihantar ke POS ${fmtDT(sheet.pushed_at)}.` : 'Belum ditarik. Tekan butang untuk ambil harga borong buah terkini dari sheet invois.'} POS guna tier <b>3–9 karton</b> (paling mahal) sebagai harga tetap; kasyer boleh diskaun sekarton ikut had POS.</p>
        </div>
        <div className="flex items-center gap-2">
          {source && <a href={source} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50"><ExternalLink className="h-4 w-4" /> Buka sheet</a>}
          <button type="button" onClick={pull} disabled={busy !== ''} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-bold rounded-xl hover:bg-gray-800 disabled:opacity-50">{busy === 'fetch' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Tarik dari Sheet</button>
          <button type="button" onClick={openPreview} disabled={busy !== ''} title="Pratonton & hantar senarai penuh harga borong semasa (Buah + Kurma) ke grup WhatsApp staf" className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50 disabled:opacity-40">{busy === 'preview' ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} Senarai penuh ke grup</button>
          {sheet && <button type="button" onClick={push} disabled={busy !== '' || pending.length === 0} className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-gray-900 text-gray-900 text-sm font-bold rounded-xl hover:bg-gray-50 disabled:opacity-40">{busy === 'push' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Hantar ke POS{pending.length ? ` (${pending.length})` : ''}</button>}
        </div>
      </div>
      {preview !== null && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <p className="text-[11px] font-bold text-gray-500 mb-2">Pratonton mesej WhatsApp ke grup staf (dari Kuning). Senarai ikut tab Wholesale POS sekarang; item Habis / tidak aktif tidak disenaraikan.</p>
          <pre className="whitespace-pre-wrap text-xs text-gray-800 font-sans max-h-72 overflow-y-auto">{preview}</pre>
          <div className="flex gap-2 mt-2">
            <button type="button" onClick={broadcast} disabled={busy !== ''} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-bold rounded-xl disabled:opacity-50">{busy === 'broadcast' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Hantar ke grup sekarang</button>
            <button type="button" onClick={() => setPreview(null)} className="px-3.5 py-2 border border-gray-200 text-sm font-semibold rounded-xl">Tutup</button>
          </div>
        </div>
      )}
      {sheet && (
        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs min-w-[840px]">
            <thead className="text-gray-500"><tr><th className="text-left font-semibold py-1 pr-2">Buah (sheet)</th><th className="text-left font-semibold py-1 pr-2">Karton</th><th className="text-right font-semibold py-1 pr-2">Kos</th><th className="text-right font-semibold py-1 pr-2">3–9 ktn</th><th className="text-right font-semibold py-1 pr-2">10–29</th><th className="text-right font-semibold py-1 pr-2">30+</th><th className="text-left font-semibold py-1 pr-2">Produk POS</th><th className="text-right font-semibold py-1 pr-2">Harga POS</th><th className="text-left font-semibold py-1 pr-2">Status</th><th className="text-left font-semibold py-1">POS</th></tr></thead>
            <tbody>
              {sheet.rows.map(r => {
                const k = fruitRowKey(r), m = sheet.map[k], st = status(r), cur = current(r)
                const sel = m?.skip ? 'skip' : m?.productId ? `${m.productId}|${m.variantId ?? ''}` : ''
                const prod = m?.productId ? products.find(p => p.id === m.productId) ?? null : null
                return (
                  <tr key={k} className={`border-t border-gray-50 ${m?.skip ? 'opacity-50' : ''}`}>
                    <td className="py-1.5 pr-2 font-semibold text-gray-800 whitespace-nowrap">{r.name}{r.check && <div className="text-[10px] font-normal text-gray-400">{r.check}{r.supplier ? ` · ${r.supplier.split(' ').slice(0, 2).join(' ')}` : ''}</div>}</td>
                    <td className="py-1.5 pr-2 text-gray-600 whitespace-nowrap">{r.carton || '—'}</td>
                    <td className="py-1.5 pr-2 text-right font-mono text-gray-500">{r.costCtn != null ? rm(r.costCtn) : '—'}</td>
                    <td className="py-1.5 pr-2 text-right font-mono font-bold text-gray-900">{r.tier1 != null ? rm(r.tier1) : '—'}</td>
                    <td className="py-1.5 pr-2 text-right font-mono text-gray-400">{r.tier2 != null ? rm(r.tier2) : '—'}</td>
                    <td className="py-1.5 pr-2 text-right font-mono text-gray-400">{r.tier3 != null ? rm(r.tier3) : '—'}</td>
                    <td className="py-1.5 pr-2">
                      <select value={sel} disabled={busy === k} onChange={e => setMap(r, e.target.value)} className={`${inp} py-1 text-xs min-w-[220px]`} aria-label={`Produk POS untuk ${r.name}`}>
                        <option value="">— belum dipadankan —</option>
                        <option value="skip">Langkau (tak dijual)</option>
                        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{cur.price != null ? rm(cur.price) : '—'}</td>
                    <td className="py-1.5 pr-2 whitespace-nowrap">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${chip[st.kind]}`}>{st.text}</span>
                      {st.kind === 'new' && <button type="button" disabled={busy !== ''} onClick={() => create(r)} className="ml-2 inline-flex items-center gap-1 text-[11px] font-bold text-gray-900 underline disabled:opacity-40"><PackagePlus className="h-3 w-3" /> Cipta produk</button>}
                    </td>
                    <td className="py-1.5 whitespace-nowrap">
                      {prod && !m?.skip && (prod.active
                        ? <button type="button" disabled={busy !== ''} onClick={() => toggle(prod)} title={prod.posHidden ? 'Disorok dari POS — tekan untuk jual semula' : 'Dijual di POS — tekan bila stok habis'}
                            className={`inline-flex items-center h-7 rounded-full px-2.5 text-[11px] font-bold border ${prod.posHidden ? 'bg-white text-gray-500 border-gray-300' : 'bg-gray-900 text-white border-gray-900'} disabled:opacity-40`}>
                            {busy === 'toggle:' + prod.id ? <Loader2 className="h-3 w-3 animate-spin" /> : prod.posHidden ? 'Habis' : 'Jual'}
                          </button>
                        : <span className="text-[11px] text-gray-400">tidak aktif</span>)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-400 mt-2">Suis <b>Jual / Habis</b> = tunjuk / sorok produk di POS sahaja (tab Wholesale); harga dan padanan kekal, tekan semula bila stok masuk. Padanan disimpan; baris baharu dalam sheet dipadankan automatik ikut nama bila boleh. &ldquo;Cipta produk&rdquo; = produk &ldquo;&hellip; Borong&rdquo; tersembunyi dari kedai dengan satu varian karton; ia muncul di POS hanya pada tiket Wholesale. Tier 10–29 / 30+ dipapar untuk rujukan sahaja.</p>
        </div>
      )}
    </div>
  )
}
