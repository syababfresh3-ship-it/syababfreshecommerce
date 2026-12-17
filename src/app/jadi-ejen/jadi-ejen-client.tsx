'use client'

// Page mohon Program Affiliate — teks ikut model sebenar (kadar ikut produk, klik sah N hari,
// tahan N hari, keluarkan dari RM N). Gaya sama dengan dashboard /affiliate: monokrom, ikon
// lucide, tiada emoji. Teks pelanggan tanpa jargon dalaman. Satu tindakan utama setiap keadaan.
import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, Loader2, LogIn, Clock, XCircle, ShoppingBag, LayoutDashboard } from 'lucide-react'

export type JadiEjenProduct = { slug: string; name: string; price: number; imageUrl: string | null; pct: number }
export type JadiEjenTerms = { holdDays: number; windowDays: number; minWithdraw: number }
export type JadiEjenStatus = 'guest' | 'none' | 'pending' | 'rejected'

const rm = (n: number) => `RM${(Number(n) || 0).toFixed(2)}`
const pctOf = (p: number) => { const v = p * 100; return `${Number.isInteger(v) ? v : v.toFixed(1)}%` }
const BTN = 'w-full inline-flex items-center justify-center gap-1.5 bg-gray-900 text-white text-sm font-semibold py-3 rounded-xl hover:bg-gray-800 disabled:opacity-50'
const BTN_2 = 'w-full inline-flex items-center justify-center gap-1.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold py-2.5 rounded-xl hover:bg-gray-50'
const TA = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none placeholder:text-gray-400'

export function JadiEjenClient({ status, adminNote, userName, products, terms }: {
  status: JadiEjenStatus
  adminNote: string | null
  userName: string | null
  products: JadiEjenProduct[]
  terms: JadiEjenTerms
}) {
  const router = useRouter()
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const maxPct = products.reduce((m, p) => Math.max(m, p.pct), 0)
  const here = encodeURIComponent('/jadi-ejen')

  async function apply() {
    setLoading(true)
    const res = await fetch('/api/affiliate/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.trim() || undefined }),
    })
    const data = await res.json().catch(() => ({}))
    setLoading(false)
    if (!res.ok) {
      if (data.error === 'login_required') { router.push(`/login?redirect=${here}`); return }
      toast.error(data.error ?? 'Gagal hantar permohonan')
      return
    }
    toast.success('Permohonan dihantar')
    router.refresh()
  }

  return (
    <div className="bg-gray-50 min-h-screen pb-24">

      {/* Kepala */}
      <div className="bg-white border-b border-gray-200 px-4 pt-6 pb-6">
        <div className="max-w-xl mx-auto">
          <p className="text-xs text-gray-500">Program Affiliate SyababFresh</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight mt-1">Kongsi pautan produk. Dapat komisen bila orang beli.</h1>
          <p className="text-sm text-gray-600 mt-2">
            Percuma untuk sertai. Komisen ikut kadar setiap produk, dibayar terus ke akaun bank anda.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {maxPct > 0 && <Chip>Komisen sehingga {pctOf(maxPct)}</Chip>}
            <Chip>Klik sah {terms.windowDays} hari</Chip>
            <Chip>Keluarkan dari {rm(terms.minWithdraw)}</Chip>
          </div>
        </div>
      </div>

      <div className="max-w-xl mx-auto px-4 mt-4 space-y-4">

        {/* Keadaan / tindakan */}
        {status === 'guest' && (
          <Card>
            <p className="text-base font-semibold text-gray-900">Mula dengan akaun SyababFresh</p>
            <p className="text-sm text-gray-600 mt-1">
              Akaun yang sama untuk membeli dan untuk komisen. Daftar, kemudian hantar permohonan. Kami semak dalam 1 hari bekerja.
            </p>
            <div className="mt-4 space-y-2">
              <Link href={`/daftar?redirect=${here}`} className={BTN}>Daftar dan mohon <ArrowRight className="h-4 w-4" /></Link>
              <Link href={`/login?redirect=${here}`} className={BTN_2}><LogIn className="h-4 w-4" /> Sudah ada akaun? Log masuk</Link>
            </div>
          </Card>
        )}

        {status === 'none' && (
          <Card>
            <p className="text-base font-semibold text-gray-900">{userName ? `${userName}, satu langkah lagi` : 'Satu langkah lagi'}</p>
            <p className="text-sm text-gray-600 mt-1">
              Hantar permohonan. Selepas diluluskan, menu Dashboard Affiliate muncul di halaman Akaun anda.
            </p>
            <label className="block text-xs font-medium text-gray-600 mt-4 mb-1">
              Ceritakan sedikit tentang anda <span className="font-normal text-gray-400">(pilihan)</span>
            </label>
            <textarea rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} className={TA}
              placeholder="Contoh: Saya ada kumpulan WhatsApp taman perumahan 200 ahli dan selalu beli buah di sini." />
            <button onClick={apply} disabled={loading} className={`${BTN} mt-3`}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {loading ? 'Menghantar' : 'Hantar permohonan'}
            </button>
          </Card>
        )}

        {status === 'pending' && (
          <Card>
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-gray-100 flex items-center justify-center shrink-0"><Clock className="h-5 w-5 text-gray-700" /></div>
              <div>
                <p className="text-base font-semibold text-gray-900">Permohonan dalam semakan</p>
                <p className="text-sm text-gray-600 mt-1">
                  Kami semak dalam 1 hari bekerja. Bila diluluskan, menu Dashboard Affiliate muncul di halaman Akaun anda dan pautan boleh terus dikongsi.
                </p>
              </div>
            </div>
          </Card>
        )}

        {status === 'rejected' && (
          <Card>
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-gray-100 flex items-center justify-center shrink-0"><XCircle className="h-5 w-5 text-gray-700" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-gray-900">Permohonan tidak diluluskan</p>
                {adminNote && <p className="text-sm text-gray-700 mt-2 border border-gray-200 bg-gray-50 rounded-lg px-3 py-2">{adminNote}</p>}
                <p className="text-sm text-gray-600 mt-2">Anda boleh hantar semula dengan maklumat tambahan.</p>
              </div>
            </div>
            <textarea rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} className={`${TA} mt-3`}
              placeholder="Di mana anda akan kongsi pautan, dan kepada siapa?" />
            <button onClick={apply} disabled={loading} className={`${BTN} mt-3`}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {loading ? 'Menghantar' : 'Hantar semula'}
            </button>
          </Card>
        )}

        {/* Cara ia berfungsi */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-3">Cara ia berfungsi</p>
          <ol className="space-y-3">
            {[
              ['Mohon dan dapat kelulusan', 'Percuma. Semakan dalam 1 hari bekerja.'],
              ['Pilih produk, salin pautan anda', 'Di dashboard: pautan produk, halaman promo atau seluruh kedai, siap dengan kod anda. Pilih saluran kongsian supaya anda nampak dari mana klik datang.'],
              ['Pelanggan klik dan beli', `Dalam ${terms.windowDays} hari selepas klik. Klik terakhir yang dikira.`],
              ['Komisen masuk, keluarkan ke bank', `${terms.holdDays} hari selepas pesanan dihantar dan dibayar, komisen masuk ke baki. Keluarkan bila baki ${rm(terms.minWithdraw)} ke atas.`],
            ].map(([title, sub], i) => (
              <li key={title} className="flex gap-3">
                <span className="h-6 w-6 rounded-full bg-gray-900 text-white text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">{title}</p>
                  <p className="text-xs text-gray-600 mt-0.5">{sub}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        {/* Produk dan kadar */}
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900">Produk dan kadar komisen</p>
            <p className="text-[11px] text-gray-500">Kadar ditetapkan ikut produk dan boleh berubah. Komisen dikira atas harga selepas diskaun, tanpa caj penghantaran.</p>
          </div>
          {products.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">Senarai produk berkomisen akan dipaparkan di sini.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {products.map(p => (
                <div key={p.slug} className="px-4 py-2.5 flex items-center gap-3">
                  {p.imageUrl ? (
                    <Image src={p.imageUrl} alt="" width={44} height={44} className="h-11 w-11 rounded-lg object-cover bg-gray-100 shrink-0" />
                  ) : (
                    <div className="h-11 w-11 rounded-lg bg-gray-100 flex items-center justify-center shrink-0"><ShoppingBag className="h-4 w-4 text-gray-400" /></div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                    <p className="text-[11px] text-gray-500">{rm(p.price)} · komisen {pctOf(p.pct)}</p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-gray-900 shrink-0">{rm(p.price * p.pct)}<span className="text-[11px] font-normal text-gray-500"> seunit</span></p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Perlu tahu */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-2">Perlu tahu</p>
          <ul className="list-disc list-inside space-y-1 text-sm text-gray-700">
            <li>Pembelian sendiri (akaun atau nombor telefon yang sama) tidak dikira.</li>
            <li>Pesanan yang dibatalkan atau refund tidak dikira. Komisen yang sudah masuk ditolak semula.</li>
            <li>Satu permintaan pengeluaran pada satu masa. Diproses dalam 1 hingga 3 hari bekerja.</li>
            <li>Mata ganjaran untuk jemput kawan mendaftar diurus berasingan di halaman Jemput Kawan.</li>
          </ul>
        </Card>

        {/* Soalan */}
        <Card>
          <p className="text-sm font-semibold text-gray-900 mb-3">Soalan lazim</p>
          <div className="space-y-3">
            {[
              ['Kena bayar apa-apa?', 'Tidak. Tiada yuran dan tiada deposit.'],
              ['Macam mana saya tahu pautan mana yang berhasil?', 'Dashboard tunjuk klik, pesanan dan komisen bagi setiap pautan, serta saluran kongsian seperti WhatsApp atau Facebook dan masa setiap klik.'],
              ['Bila duit masuk?', `Komisen tertahan ${terms.holdDays} hari selepas pesanan dihantar dan dibayar, kemudian masuk ke baki. Pengeluaran ke bank diproses dalam 1 hingga 3 hari bekerja.`],
              ['Perlu akaun lain untuk affiliate?', 'Tidak. Akaun pelanggan anda yang sama. Dashboard affiliate ada di halaman Akaun selepas diluluskan.'],
            ].map(([q, a]) => (
              <div key={q}>
                <p className="text-sm font-semibold text-gray-900">{q}</p>
                <p className="text-sm text-gray-600 mt-0.5">{a}</p>
              </div>
            ))}
          </div>
        </Card>

        {status === 'guest' && (
          <p className="text-center text-xs text-gray-500">
            Sudah affiliate? <Link href={`/login?redirect=${encodeURIComponent('/affiliate')}`} className="font-semibold text-gray-900 underline underline-offset-2 inline-flex items-center gap-1"><LayoutDashboard className="h-3 w-3" /> Buka dashboard</Link>
          </p>
        )}
      </div>
    </div>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="bg-white rounded-2xl border border-gray-200 p-4">{children}</div>
}
function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center text-xs font-semibold text-gray-900 bg-gray-100 border border-gray-200 rounded-lg px-2.5 py-1">{children}</span>
}
