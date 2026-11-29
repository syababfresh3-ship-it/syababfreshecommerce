'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Ban, RotateCcw, Plus, RefreshCw } from 'lucide-react'

// Admin › Sekat COD — senarai nombor/alamat yang disekat daripada COD (migration 174), tambah manual, nyahsekat.
interface Row { id: string; phone_norm: string | null; address_text: string | null; reason: string; order_ref: string | null; created_at: string; unblocked_at: string | null }
const fmt = (iso: string) => new Date(iso).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' })

export function CodBlockClient() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [warn, setWarn] = useState<string | null>(null)
  const [form, setForm] = useState({ phone: '', address: '', postcode: '', reason: '' })
  const [saving, setSaving] = useState(false)

  const [tick, setTick] = useState(0)
  const load = useCallback(() => { setLoading(true); setTick(t => t + 1) }, [])   // butang muat semula
  // Muat senarai — setState dalam .then (bukan segerak dalam badan effect); `alive` elak set selepas unmount
  useEffect(() => {
    let alive = true
    fetch('/api/admin/cod-block').then(async res => {
      const j = await res.json().catch(() => ({}))
      if (!alive) return
      setRows(j.rows ?? []); setWarn(j.error ?? null); setLoading(false)
    }).catch(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [tick])

  const add = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/cod-block', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(j.error ?? 'Gagal'); return }
      toast.success('Disekat'); setForm({ phone: '', address: '', postcode: '', reason: '' }); load()
    } finally { setSaving(false) }
  }
  const unblock = async (r: Row) => {
    if (!window.confirm(`Nyahsekat ${r.phone_norm ?? r.address_text ?? 'rekod ini'}? Pelanggan boleh pilih COD semula.`)) return
    const res = await fetch(`/api/admin/cod-block?id=${r.id}`, { method: 'DELETE' }); const j = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error(j.error ?? 'Gagal'); return }
    toast.success('Dinyahsekat'); load()
  }

  const active = rows.filter(r => !r.unblocked_at), past = rows.filter(r => r.unblocked_at)
  const inp = 'h-10 px-3 rounded-lg border border-gray-300 text-sm bg-white w-full'
  return (
    <div className="p-4 md:p-6">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 inline-flex items-center gap-2"><Ban className="h-5 w-5" /> Sekat COD</h1>
          <p className="text-sm text-gray-500 mt-1">Nombor telefon dan alamat di sini tidak boleh memilih Bayar Semasa Terima di kedai dan LP. Sekat dari page pesanan (&ldquo;COD ditolak semasa hantar&rdquo;) atau tambah manual. Nyahsekat bila pelanggan menjelaskan.</p>
          {warn && <p className="text-sm text-amber-700 mt-1">{warn}</p>}
        </div>
        <button type="button" onClick={load} className="h-10 w-10 grid place-items-center rounded-lg border border-gray-300 bg-white" aria-label="Muat semula"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white p-4 mb-4">
        <h2 className="font-semibold text-gray-900 mb-3">Tambah sekatan manual</h2>
        <div className="grid sm:grid-cols-4 gap-2">
          <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="No. telefon (0123456789)" className={inp} />
          <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Alamat (pilihan)" className={`${inp} sm:col-span-2`} />
          <input value={form.postcode} onChange={e => setForm({ ...form, postcode: e.target.value.replace(/\D/g, '').slice(0, 5) })} placeholder="Poskod" className={inp} />
          <input value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="Sebab (lalai: Ditolak semasa penghantaran COD)" className={`${inp} sm:col-span-3`} />
          <button type="button" onClick={add} disabled={saving || (!form.phone && !form.address)} className="h-10 px-4 rounded-lg bg-gray-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"><Plus className="h-4 w-4" /> Sekat</button>
        </div>
      </section>

      <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold text-gray-900">Aktif ({active.length})</div>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-500"><tr><th className="px-4 py-2">Telefon</th><th className="px-4 py-2">Alamat</th><th className="px-4 py-2">Sebab · pesanan</th><th className="px-4 py-2">Disekat</th><th className="px-4 py-2 text-right">Tindakan</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {!loading && active.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">Tiada sekatan aktif.</td></tr>}
            {active.map(r => (
              <tr key={r.id}>
                <td className="px-4 py-2 font-mono text-gray-900">{r.phone_norm ?? '—'}</td>
                <td className="px-4 py-2 text-gray-600 max-w-[320px] truncate" title={r.address_text ?? ''}>{r.address_text ?? '—'}</td>
                <td className="px-4 py-2 text-gray-600">{r.reason}{r.order_ref ? ` · #${r.order_ref}` : ''}</td>
                <td className="px-4 py-2 text-gray-500 whitespace-nowrap">{fmt(r.created_at)}</td>
                <td className="px-4 py-2 text-right"><button type="button" onClick={() => void unblock(r)} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-gray-300 text-xs font-semibold"><RotateCcw className="h-3.5 w-3.5" /> Nyahsekat</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {past.length > 0 && (
          <>
            <div className="px-4 py-3 border-t border-b border-gray-100 font-semibold text-gray-700 text-xs uppercase tracking-wide">Dinyahsekat 30 hari terakhir ({past.length})</div>
            <ul className="divide-y divide-gray-100 text-sm">
              {past.map(r => <li key={r.id} className="px-4 py-2 text-gray-500"><span className="font-mono text-gray-700">{r.phone_norm ?? r.address_text ?? '—'}</span> · {r.reason} · dinyahsekat {fmt(r.unblocked_at!)}</li>)}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
