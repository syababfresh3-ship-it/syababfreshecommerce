"use client";

// Panel saiz dari bawah skrin untuk kad katalog kedai (26 Dis 2026, keputusan pemilik): kad kekal kompak
// (gambar + nama + harga + butang tambah), tekan tambah pada produk bervariasi → panel ini. Pelanggan pilih saiz
// & masuk troli tanpa buka page produk. Butang saiz (label pendek) atau baris penuh (label panjang) — kedua-dua
// dari lib/variant-sizes supaya susunan sama dengan kad kurma /shop.
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Plus, Minus, X, ChevronRight } from "lucide-react";
import { useCartStore } from "@/lib/stores/cart";
import { splitFeaturedVariants, variantSizeLabel, variantUnitNote, chipPrice, chipLabelsFit } from "@/lib/variant-sizes";
import type { Product, ProductVariant } from "@/types";

const RED = "#E11D2A";
const isOut = (v: ProductVariant) => typeof v.stock === "number" && v.stock <= 0;
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

function Stepper({ qty, onDec, onInc }: { qty: number; onDec: () => void; onInc: () => void }) {
  return (
    <div className="shrink-0 flex items-center gap-1 bg-[#FDECEC] rounded-full p-0.5">
      <button type="button" onClick={onDec} className="h-8 w-8 grid place-items-center rounded-full bg-white text-[#E11D2A]" aria-label="Kurang"><Minus className="h-4 w-4" /></button>
      <span className="text-[14px] font-extrabold text-gray-900 w-6 text-center tabular-nums">{qty}</span>
      <button type="button" onClick={onInc} className="h-8 w-8 grid place-items-center rounded-full text-white" style={{ background: RED }} aria-label="Tambah"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function SfVariantSheet({ product, variants, onClose }: { product: Product; variants: ProductVariant[]; onClose: () => void }) {
  const mounted = useMounted();
  const items = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const qtyOf = (variantId: string) =>
    mounted ? (items.find((i) => i.product.id === product.id && i.variant?.id === variantId)?.quantity ?? 0) : 0;
  const inCart = mounted ? items.filter((i) => i.product.id === product.id).reduce((n, i) => n + i.quantity, 0) : 0;

  // Susunan sama seperti kad kurma: saiz pouch dahulu / berat menaik, selebihnya ikut susunan admin.
  const { featured, rest } = splitFeaturedVariants(variants);
  const ordered = [...featured, ...rest];
  const asChips = chipLabelsFit(ordered);

  // Portal ke <body>: kad duduk dalam bekas ber-transform (animasi katalog) → `fixed` diukur dari bekas itu, panel
  // terkurung di kawasan grid & ditindih bar kategori (laporan pemilik 26 Dis, iPhone). Melalui body ia tutup seluruh skrin.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={`Pilih saiz ${product.name}`}>
      <button type="button" aria-label="Tutup" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[85vh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-start gap-3 p-4 pb-3 border-b border-gray-100">
          {product.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.image_url} alt="" className="h-14 w-14 rounded-xl object-cover bg-[#F4F6F5] shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-gray-900 leading-snug line-clamp-2">{product.name}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">Pilih saiz untuk masuk troli{inCart > 0 ? ` · ${inCart} dalam troli` : ""}</p>
          </div>
          <button type="button" onClick={onClose} className="h-8 w-8 grid place-items-center rounded-full text-gray-500 hover:bg-gray-100" aria-label="Tutup"><X className="h-4 w-4" /></button>
        </div>

        <div className="p-4 overflow-y-auto">
          {asChips ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-label={`Saiz ${product.name}`}>
              {ordered.map((v) => {
                const q = qtyOf(v.id);
                const out = isOut(v);
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={out}
                    onClick={() => addItem(product, 1, v)}
                    aria-label={`Tambah ${v.name} ${chipPrice(Number(v.price))}`}
                    className={`relative min-w-0 text-left rounded-xl border px-3 py-2.5 leading-tight active:scale-95 transition disabled:opacity-50 ${q > 0 ? "border-[#E11D2A] bg-[#FDECEC]" : "border-gray-200 bg-white hover:border-gray-400"}`}
                  >
                    <span className="block text-[12px] font-bold text-gray-700 truncate">{variantSizeLabel(v)}</span>
                    <span className="block text-[14px] font-extrabold tabular-nums tracking-tight truncate" style={{ color: out ? "#9CA3AF" : RED }}>{out ? "Habis" : chipPrice(Number(v.price))}</span>
                    {!out && variantUnitNote(v) && <span className="block text-[10px] text-gray-400 truncate">{variantUnitNote(v)}</span>}
                    {q > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full text-white text-[10px] font-bold" style={{ background: RED }}>{q}</span>}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Baris penuh: label panjang (promo "2 ctn + Free …"), atau saiz butang yang sudah dalam troli (untuk kurangkan) */}
          {(() => {
            const rows = asChips ? ordered.filter((v) => qtyOf(v.id) > 0) : ordered;
            if (!rows.length) return null;
            return (
              <ul className={`${asChips ? "mt-3 border-t border-gray-100 pt-3" : ""} space-y-2`} aria-label={asChips ? "Dalam troli" : `Saiz ${product.name}`}>
                {rows.map((v) => {
                  const q = qtyOf(v.id);
                  const out = isOut(v);
                  return (
                    <li key={v.id} className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className={`text-[13px] font-bold leading-tight ${out ? "text-gray-400 line-through" : "text-gray-800"}`}>{v.name}</p>
                        <p className="text-[13px] font-extrabold tabular-nums" style={{ color: out ? "#9CA3AF" : RED }}>
                          {chipPrice(Number(v.price))}
                          {v.compare_price != null && Number(v.compare_price) > Number(v.price) && (
                            <span className="ml-1 text-[11px] font-semibold text-gray-400 line-through">RM{Number(v.compare_price).toFixed(2)}</span>
                          )}
                        </p>
                      </div>
                      {out ? <span className="text-[11px] font-bold text-gray-400">Habis</span>
                        : q === 0 ? (
                          <button type="button" onClick={() => addItem(product, 1, v)} className="shrink-0 h-9 w-9 grid place-items-center rounded-full text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-90 transition" style={{ background: RED }} aria-label={`Tambah ${v.name}`}><Plus className="h-4 w-4" /></button>
                        ) : <Stepper qty={q} onDec={() => updateQuantity(product.id, q - 1, v.id)} onInc={() => updateQuantity(product.id, q + 1, v.id)} />}
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </div>

        <div className="p-3 border-t border-gray-100 flex items-center justify-between gap-2">
          <Link href={`/products/${product.slug}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-600 hover:text-gray-900">
            Butiran produk <ChevronRight className="h-3.5 w-3.5" />
          </Link>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-full text-[13px] font-bold text-white" style={{ background: RED }}>
            {inCart > 0 ? "Selesai" : "Tutup"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
