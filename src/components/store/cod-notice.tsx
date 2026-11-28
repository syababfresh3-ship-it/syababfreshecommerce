import { MessageCircle, PackageCheck, AlertTriangle } from 'lucide-react'

// Notis khas pesanan COD pada skrin "Pesanan Berjaya" (kedai & LP) — permintaan team sale 29 Nov 2026:
// pelanggan faham pesanan WAJIB diterima & dibayar semasa kurier tiba, cara batal (CS + no. pesanan) sebelum
// dibungkus, peringatan agama tentang janji, dan akibat tegas (buah ditolak = rosak, COD ditarik untuk nombor itu).
// Tiada hook — boleh dipakai dalam server component (berjaya) dan client component (checkout LP).
const CS = (process.env.NEXT_PUBLIC_WHATSAPP_SUPPORT || '601156816548').replace(/\D/g, '')
const csDisplay = (() => { const d = CS.startsWith('60') ? '0' + CS.slice(2) : CS; return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)} ${d.slice(7)}` : d })()

export function CodNotice({ orderNumber, name, phone, compact = false }: { orderNumber: string; name?: string | null; phone?: string | null; compact?: boolean }) {
  const cancelText = `Salam SyababFresh, saya ingin MEMBATALKAN pesanan COD #${orderNumber}.\nNama: ${name ?? '-'}\nTelefon: ${phone ?? '-'}\nSebab: `
  const cancelHref = `https://wa.me/${CS}?text=${encodeURIComponent(cancelText)}`
  return (
    <div className={`rounded-2xl border border-amber-200 bg-amber-50 text-left ${compact ? 'p-4' : 'p-5'} space-y-3 text-[13px] leading-relaxed text-gray-800`}>
      <p className="font-black text-[15px] text-gray-900 inline-flex items-center gap-2"><PackageCheck className="h-5 w-5 text-amber-700 shrink-0" /> Pesanan COD: terima &amp; bayar semasa barang tiba</p>
      <p>Dengan memilih Bayar Semasa Terima, anda bersetuju untuk <b>menerima dan membayar pesanan #{orderNumber}</b> apabila kurier tiba. Sila pastikan ada orang di alamat dan wang tunai disediakan.</p>
      <p>Perlu batal? <b>Hubungi kami sebelum pesanan dibungkus.</b> Selepas pesanan dihantar, pembatalan tidak lagi boleh dibuat.</p>
      <a href={cancelHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-xl border border-gray-300 bg-white font-bold text-gray-900">
        <MessageCircle className="h-4 w-4" /> Batal pesanan #{orderNumber} · WhatsApp CS {csDisplay}
      </a>
      <blockquote className="border-l-4 border-amber-300 pl-3 text-gray-700 italic space-y-2">
        <p>&ldquo;…dan sempurnakanlah janji, sesungguhnya janji itu pasti akan ditanya.&rdquo; <span className="not-italic text-[12px] text-gray-500">(Surah al-Isra&rsquo; 17:34)</span></p>
        <p>&ldquo;Tanda orang munafik ada tiga: apabila bercakap ia berdusta, apabila berjanji ia mungkir, dan apabila diamanahkan ia khianat.&rdquo; <span className="not-italic text-[12px] text-gray-500">(Riwayat al-Bukhari &amp; Muslim)</span></p>
      </blockquote>
      <p className="inline-flex items-start gap-2 text-amber-900"><AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /><span><b>Buah segar yang ditolak akan rosak dalam perjalanan pulang dan tidak boleh dijual semula.</b> Pesanan COD yang ditolak tanpa pembatalan awal direkodkan. Nombor telefon dan alamat berkenaan tidak lagi layak untuk COD, dan pesanan akan datang perlu dibayar dahulu.</span></p>
    </div>
  )
}
