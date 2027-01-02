'use client'

// Kad produk kedai kurma /shop — beli terus dari kad. 25 Dis 2026 (pemilik): harga pouch dipapar
// terus sebagai BUTANG saiz (100g / 250g / 1kg / 5kg — lib/variant-sizes) → tekan = masuk troli; saiz lain
// (500g, 2kg…) di bawah "Saiz lain". Dulu "Dari RMx" + dropdown "Pilih saiz" (pelanggan tak nampak harga saiz
// yang dia mahu tanpa klik). Produk tanpa variasi terus +/−. Troli = useCartStore kedai (addItem sama →
// checkout kedai faham item ini).
// Semua produk kurma/kering sekarang guna variasi rata (tiada dimensi TikTok) — jika ada dimensi,
// pautan "Pilih di kedai" ke page produk (hos kurma: proxy lalukan /products).
import { useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { Plus, Minus, ChevronDown, ShoppingBag, Gift } from 'lucide-react'
import { useCartStore } from '@/lib/stores/cart'
import type { Product, ProductVariant } from '@/types'
import { rm2, type ShopProduct } from '@/lib/kurma-shop'
import { firstPromoNote } from '@/lib/variant-options'
import { splitFeaturedVariants, variantSizeLabel, variantUnitNote, chipPrice, chipLabelsFit } from '@/lib/variant-sizes'

const RED = '#E11D2A'
const isOut = (v: ProductVariant) => typeof v.stock === 'number' && v.stock <= 0
// true hanya selepas hydrate di klien (server & render pertama klien = false) — troli dari localStorage
const noop = () => () => {}
const useMounted = () => useSyncExternalStore(noop, () => true, () => false)

function Stepper({ qty, onDec, onInc }: { qty: number; onDec: () => void; onInc: () => void }) {
  return (
    <div className="shrink-0 flex items-center gap-1 bg-[#FDECEC] rounded-full p-0.5">
      <button type="button" onClick={onDec} className="h-7 w-7 grid place-items-center rounded-full bg-white text-[#E11D2A]" aria-label="Kurang"><Minus className="h-3.5 w-3.5" /></button>
      <span className="text-[13px] font-extrabold text-gray-900 w-5 text-center tabular-nums">{qty}</span>
      <button type="button" onClick={onInc} className="h-7 w-7 grid place-items-center rounded-full text-white" style={{ background: RED }} aria-label="Tambah"><Plus className="h-3.5 w-3.5" /></button>
    </div>
  )
}
function AddBtn({ onClick, label = 'Tambah ke troli' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 h-8 w-8 grid place-items-center rounded-full text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-90 transition" style={{ background: RED }} aria-label={label}>
      <Plus className="h-4 w-4" />
    </button>
  )
}

export function ShopCard({ product }: { product: ShopProduct }) {
  const variants = product.product_variants
  const hasVariants = variants.length > 0
  const hasDims = Array.isArray(product.variant_options) && product.variant_options.length > 0
  const [open, setOpen] = useState(false)
  const mounted = useMounted()

  const items = useCartStore(s => s.items)
  const addItem = useCartStore(s => s.addItem)
  const updateQuantity = useCartStore(s => s.updateQuantity)

  // Objek produk tanpa senarai variasi — jimat localStorage troli (SfProductCard simpan penuh; tak perlu).
  const base = (() => { const { product_variants: _v, ...rest } = product; void _v; return rest as Product })()
  const qtyOf = (variantId: string | null) =>
    mounted ? (items.find(i => i.product.id === product.id && (i.variant?.id ?? null) === variantId)?.quantity ?? 0) : 0
  const inCart = mounted ? items.filter(i => i.product.id === product.id).reduce((n, i) => n + i.quantity, 0) : 0

  const minPrice = hasVariants ? Math.min(...variants.map(v => Number(v.price))) : Number(product.price)
  const soldOut = hasVariants ? variants.every(isOut) : false
  // Butang saiz (pouch) + "Saiz lain"
  const { featured, rest } = splitFeaturedVariants(variants)
  const chips = hasVariants && !hasDims && !soldOut && chipLabelsFit(featured)
  // Baris stepper untuk saiz butang yang sudah dalam troli (kurangkan tanpa pergi ke troli)
  const featuredInCart = chips ? featured.filter(v => qtyOf(v.id) > 0) : []
  // Badge PROMO — nota promo dalam nama varian (cth "6 biji + FREE 6 biji"); sama corak SfProductCard
  const promo = hasVariants ? firstPromoNote(variants) : ''

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
      <div className="relative aspect-square bg-[#F8F6F1] overflow-hidden">
        {product.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image_url} alt={product.name} loading="lazy" className={`h-full w-full object-cover ${soldOut ? 'opacity-50 grayscale' : ''}`} />
        ) : (
          <div className="h-full grid place-items-center text-gray-300"><ShoppingBag className="h-8 w-8" /></div>
        )}
        {soldOut
          ? <span className="absolute top-2 left-2 bg-gray-900/85 text-white text-[10px] font-bold rounded-full px-2.5 py-1">Habis stok</span>
          : promo ? <span className="absolute top-2 left-2 inline-flex items-center gap-1 text-white text-[10px] font-extrabold rounded-full px-2 py-1 shadow-[0_2px_8px_rgba(225,29,42,0.35)]" style={{ background: RED }} title={promo}><Gift className="h-3 w-3" aria-hidden /> PROMO</span> : null}
        {inCart > 0 && <span className="absolute top-2 right-2 text-white text-[10px] font-bold rounded-full px-2 py-1" style={{ background: RED }}>{inCart} dlm troli</span>}
      </div>

      <div className="p-2.5 flex flex-col flex-1">
        {/* Tinggi nama tetap 2 baris + kawalan terus di bawahnya → butang/harga kad sebaris dengan kad jiran (26 Dis 2026) */}
        <p className="text-[12.5px] font-bold text-gray-900 leading-snug line-clamp-2 min-h-[2.2rem]">{product.name}</p>

        {/* Mobile 2 lajur (~165px): harga + butang "Pilih saiz" tak muat sebaris (harga terpotong — laporan pemilik 26 Nov)
            → kad bervariasi disusun menegak: harga sebaris penuh, butang lebar penuh di bawah. Kad tanpa variasi (+/stepper) kekal sebaris. */}
        {chips ? (
          <div className="mt-2">
            {promo && <p className="text-[10px] font-bold mb-1.5 truncate" style={{ color: RED }}>+ {promo}</p>}
            {/* Butang saiz: 2 lajur pada kad sempit (~165px mobile) → 4 saiz = 2 baris */}
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={`Saiz ${product.name}`}>
              {featured.map(v => {
                const q = qtyOf(v.id)
                const out = isOut(v)
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={out}
                    onClick={() => addItem(base, 1, v)}
                    aria-label={`Tambah ${v.name} ${rm2(Number(v.price))}`}
                    className={`relative min-w-0 text-left rounded-xl border px-1 py-1.5 leading-tight active:scale-95 transition disabled:opacity-50 ${q > 0 ? 'border-[#E11D2A] bg-[#FDECEC]' : 'border-gray-200 bg-white hover:border-gray-400'}`}
                  >
                    <span className="block text-[11px] font-bold text-gray-700 truncate">{variantSizeLabel(v)}</span>
                    {/* 11.5px + tracking-tight: "RM12.25" muat ruang ~57px pada kad 165px (2 lajur mobile) */}
                    <span className="block text-[11.5px] font-extrabold tabular-nums tracking-tight truncate" style={{ color: out ? '#9CA3AF' : RED }}>{out ? 'Habis' : chipPrice(Number(v.price))}</span>
                    {!out && variantUnitNote(v) && <span className="block text-[9.5px] text-gray-400 truncate">{variantUnitNote(v)}</span>}
                    {q > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full text-white text-[10px] font-bold" style={{ background: RED }}>{q}</span>}
                  </button>
                )
              })}
            </div>
            {rest.length > 0 && (
              <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-gray-800">
                Saiz lain ({rest.map(v => variantSizeLabel(v)).join(', ')}) <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
        ) : null}

        {/* Kad tanpa butang saiz (tiada variasi / habis stok / ada dimensi) — susun atur asal */}
        {!chips && <div className={hasVariants && !soldOut ? 'flex flex-col gap-2 mt-1.5' : 'flex items-end justify-between gap-1.5 mt-1.5'}>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold leading-none whitespace-nowrap" style={{ color: RED }}>
              {hasVariants && <span className="text-[10px] font-semibold text-gray-400 mr-0.5">Dari</span>}
              {rm2(minPrice)}
            </p>
            {!hasVariants && <p className="text-[10px] text-gray-400 mt-0.5">/{product.unit}</p>}
            {hasVariants && (promo && !soldOut
              ? <p className="text-[10px] font-bold mt-0.5 truncate" style={{ color: RED }}>+ {promo}</p>
              : <p className="text-[10px] text-gray-400 mt-0.5">{variants.length} saiz</p>)}
          </div>

          {soldOut ? null : hasDims ? (
            <Link href={`/products/${product.slug}`} className="w-full sm:w-auto sm:self-end text-center text-[12px] font-bold text-gray-700 border border-gray-300 rounded-full px-3 py-2">Pilih di kedai</Link>
          ) : hasVariants ? (
            // Label saiz panjang (cth "1 karton · 24 kotak", set bundle) tak muat jadi butang saiz → buka senarai di bawah.
            // Tanpa butang ini kad tiada cara beli langsung (26 Dis – 2 Jan 2027: 10 produk kurma terjejas).
            <button
              type="button"
              onClick={() => setOpen(o => !o)}
              aria-expanded={open}
              aria-label={`${open ? 'Tutup' : 'Pilih'} saiz ${product.name}`}
              className="w-full sm:w-auto sm:self-end inline-flex items-center justify-center gap-1 h-9 px-3 rounded-full text-[12px] font-bold text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-95 transition"
              style={{ background: RED }}
            >
              {open ? 'Tutup' : 'Pilih saiz'} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          ) : qtyOf(null) === 0 ? (
            <AddBtn onClick={() => addItem(base, 1)} />
          ) : (
            <Stepper qty={qtyOf(null)} onDec={() => updateQuantity(product.id, qtyOf(null) - 1)} onInc={() => updateQuantity(product.id, qtyOf(null) + 1)} />
          )}
        </div>}

        {/* Senarai inline — satu baris per variasi: nama · harga · tambah/stepper.
            Kad berbutang: baris saiz butang yang dalam troli (untuk kurangkan) + "Saiz lain" bila dibuka. */}
        {hasVariants && !hasDims && (chips ? (featuredInCart.length > 0 || (open && rest.length > 0)) : open) && (
          <ul className="mt-2.5 border-t border-gray-100 pt-2 space-y-1.5" aria-label={`Saiz ${product.name}`}>
            {(chips ? [...featuredInCart, ...(open ? rest : [])] : variants).map(v => {
              const q = qtyOf(v.id)
              const out = isOut(v)
              return (
                <li key={v.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-[12px] font-bold leading-tight ${out ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{v.name}</p>
                    <p className="text-[12px] font-extrabold tabular-nums" style={{ color: out ? '#9CA3AF' : RED }}>
                      {rm2(Number(v.price))}
                      {v.compare_price != null && Number(v.compare_price) > Number(v.price) && (
                        <span className="ml-1 text-[10px] font-semibold text-gray-400 line-through">{rm2(Number(v.compare_price))}</span>
                      )}
                    </p>
                  </div>
                  {out ? <span className="text-[10px] font-bold text-gray-400">Habis</span>
                    : q === 0 ? <AddBtn onClick={() => addItem(base, 1, v)} label={`Tambah ${v.name}`} />
                    : <Stepper qty={q} onDec={() => updateQuantity(product.id, q - 1, v.id)} onInc={() => updateQuantity(product.id, q + 1, v.id)} />}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
