import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronRight, Gift, ShoppingBag } from 'lucide-react'
import { KurmaNav } from '@/components/kurma/kurma-nav'
import { KurmaFooter } from '@/components/kurma/kurma-footer'
import { TrustBar } from '@/components/kurma/korporat/trust-bar'
import { ShopCard } from '@/components/kurma/shop/shop-card'
import { ShopCartBar } from '@/components/kurma/shop/shop-cart-bar'
import { JsonLd, breadcrumbSchema, itemListSchema, faqPageSchema } from '@/components/seo/json-ld'
import { READY_MADE_META, READY_MADE_WA_TEXT, READY_MADE_FAQ, readyMadeGroups } from '@/lib/kurma-shop'
import { getKurmaReadyMade } from '@/lib/kurma-shop-data'
import { kurmaAbs, kurmaPath, shopPath } from '@/lib/kurma-host'

// Gift Box Ready Made — kurma.syababfresh.my/ready-made (proxy rewrite am hos kurma → /kurma/ready-made).
// Diasingkan dari /shop pada 14 Dis 2026 (keputusan pemilik): pembeli hadiah ≠ pembeli runcit, menu "Ready Made"
// jadi tab sebenar, URL SEO sendiri. Kad produk, troli & checkout SAMA seperti /shop (useCartStore → /cart → /checkout).
export const revalidate = 300

const RED = '#E11D2A'

export const metadata: Metadata = {
  title: { absolute: READY_MADE_META.title },
  description: READY_MADE_META.description,
  alternates: { canonical: kurmaPath('/ready-made') },
  openGraph: { title: READY_MADE_META.title, description: READY_MADE_META.description, type: 'website', url: kurmaPath('/ready-made'), images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'SyababFresh' }] },
  twitter: { card: 'summary_large_image', title: READY_MADE_META.title, description: READY_MADE_META.description },
}

export default async function KurmaReadyMadePage() {
  const { products, total } = await getKurmaReadyMade()
  const groups = readyMadeGroups(products)
  const url = kurmaAbs('/ready-made')

  return (
    <>
      <JsonLd data={breadcrumbSchema([{ name: 'SyababFresh', path: '/' }, { name: 'Gift Box Kurma', url: kurmaAbs('/') }, { name: 'Gift Box Ready Made', url }])} />
      <JsonLd data={itemListSchema('Gift Box Kurma Ready Made', products.map(p => ({ name: p.name, slug: p.slug })))} />

      <KurmaNav current="readymade" wa={{ angle: 'shop', label: 'readymade-header', text: READY_MADE_WA_TEXT }} cta={{ href: '#katalog', label: 'Lihat kotak' }} />

      {/* pb-28: ruang untuk bar troli melekat (ShopCartBar) */}
      <main className="min-h-screen bg-white pb-28">
        <section className="max-w-5xl mx-auto px-4 pt-7 pb-6 lg:pt-10">
          <div className="inline-flex items-center text-[11px] font-bold uppercase tracking-wide text-[#E11D2A] bg-[#FDECEC] px-3 py-1 rounded-full mb-3">Gift box siap hantar</div>
          <h1 className="text-[26px] sm:text-4xl font-black text-gray-900 leading-[1.1] tracking-tight text-balance">
            Gift box kurma ready made — pilih kotak, bayar, kami hantar
          </h1>
          <p className="text-gray-500 mt-3 text-[15px] sm:text-lg max-w-2xl">
            Gift kurma dalam kotak hadiah siap bungkus, saiz 100g hingga 1kg. Beli dari 1 kotak untuk hadiah peribadi atau ratusan kotak untuk pejabat — harga ikut kuantiti, dihantar ke seluruh Malaysia.
          </p>
          {/* Chip saiz — anchor dalam page */}
          {groups.length > 0 && (
            <nav className="mt-5 flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Saiz kotak">
              {groups.map(g => (
                <a key={g.slug} href={`#saiz-${g.slug}`} className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-gray-200 bg-white text-[13px] font-bold text-gray-800 hover:border-gray-400">
                  {g.label} <span className="text-[11px] font-semibold text-gray-400 tabular-nums">{g.products.length}</span>
                </a>
              ))}
            </nav>
          )}
        </section>

        <TrustBar />

        {/* Katalog ikut saiz kotak */}
        <section id="katalog" className="max-w-5xl mx-auto px-4 pt-6 scroll-mt-16 md:scroll-mt-24">
          <p className="text-[12px] text-gray-400">{total} produk · harga termasuk kotak &amp; bungkusan · kos penghantaran dikira di checkout ikut poskod</p>
          {groups.length === 0 ? (
            <p className="mt-8 text-center text-[13px] text-gray-400">Tiada gift box ready made buat masa ini. <Link href={kurmaPath('/')} className="underline">Lihat custom gift box</Link></p>
          ) : groups.map(g => (
            <div key={g.slug} id={`saiz-${g.slug}`} className="pt-7 scroll-mt-16 md:scroll-mt-24">
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h2 className="text-[19px] font-black text-gray-900">{g.label}</h2>
                <span className="text-[12px] text-gray-400 tabular-nums">{g.products.length} produk</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {g.products.map(p => <ShopCard key={p.id} product={p} />)}
              </div>
            </div>
          ))}
        </section>

        {/* Pautan silang — custom berjenama & kedai runcit */}
        <section className="max-w-5xl mx-auto px-4 pt-12">
          <div className="grid sm:grid-cols-2 gap-3">
            <Link href={kurmaPath('/')} className="group rounded-2xl border border-gray-200 p-4 flex items-start gap-3 hover:border-gray-400">
              <span className="h-10 w-10 shrink-0 grid place-items-center rounded-xl bg-[#FDECEC]" style={{ color: RED }}><Gift className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-[14px] font-black text-gray-900">Nak logo syarikat atas kotak?</span>
                <span className="block text-[12.5px] text-gray-500 mt-0.5">Custom gift box dengan design anda — minimum 50 kotak, kira harga &amp; WhatsApp.</span>
                <span className="inline-flex items-center gap-0.5 text-[12px] font-bold mt-1.5" style={{ color: RED }}>Custom Gift Box <ChevronRight className="h-3.5 w-3.5" /></span>
              </span>
            </Link>
            <Link href={kurmaPath('/shop')} className="group rounded-2xl border border-gray-200 p-4 flex items-start gap-3 hover:border-gray-400">
              <span className="h-10 w-10 shrink-0 grid place-items-center rounded-xl bg-[#FDECEC]" style={{ color: RED }}><ShoppingBag className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-[14px] font-black text-gray-900">Nak kurma untuk makan sendiri?</span>
                <span className="block text-[12.5px] text-gray-500 mt-0.5">Kurma pilihan, serunding, buah kering, kismis &amp; kacang di kedai runcit kami.</span>
                <span className="inline-flex items-center gap-0.5 text-[12px] font-bold mt-1.5" style={{ color: RED }}>Shop — Beli Kurma Online <ChevronRight className="h-3.5 w-3.5" /></span>
              </span>
            </Link>
          </div>
        </section>

        {/* FAQ — teks nampak + FAQPage JSON-LD */}
        <section className="max-w-3xl mx-auto px-4 pt-12">
          <JsonLd data={faqPageSchema(READY_MADE_FAQ)} />
          <h2 className="text-2xl font-black text-gray-900 text-center mb-6">Soalan lazim gift box ready made</h2>
          <div className="space-y-2.5">
            {READY_MADE_FAQ.map((f, i) => (
              <details key={i} className="group rounded-2xl border border-gray-200 bg-white px-4 py-3.5 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex items-center justify-between gap-3 cursor-pointer list-none font-bold text-gray-900 text-[15px]">
                  {f.q}
                  <ChevronRight className="h-5 w-5 text-gray-400 transition-transform group-open:rotate-90 shrink-0" />
                </summary>
                <p className="text-sm text-gray-500 mt-2.5 leading-relaxed">{f.a}</p>
                {f.link && (
                  <Link href={f.link.host === 'shop' ? shopPath(f.link.path) : kurmaPath(f.link.path)} className="inline-flex items-center gap-0.5 text-[13px] font-bold mt-2" style={{ color: RED }}>
                    {f.link.label} <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </details>
            ))}
          </div>
        </section>
      </main>

      <KurmaFooter phoneNote="(gift box, kedai kurma & borong)" />
      <ShopCartBar />
    </>
  )
}
