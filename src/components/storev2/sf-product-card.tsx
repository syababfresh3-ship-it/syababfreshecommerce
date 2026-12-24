"use client";

// Redesign v2 — kad produk grid (Zus-style): imej kotak + nama + harga + add.
// 25 Dis 2026 (pemilik, selaras kad kurma /shop): produk bervariasi papar harga terus sebagai BUTANG saiz
// (kurma/kering: 100g / 250g / 1kg / 5kg; buah: 4 varian pertama ikut susunan admin — lib/variant-sizes) →
// tekan = masuk troli tanpa buka page produk; saiz lain di bawah "Saiz lain". Kekal susun atur lama
// ("Dari RM" + pautan page) bila: habis stok, ada dimensi (variant_options), atau label varian panjang
// (cth "2 ctn + Free Jus Delima 2 botol") yang tak muat butang kad 165px.
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Plus, Minus, Bell, Gift, ChevronDown } from "lucide-react";
import { useCartStore } from "@/lib/stores/cart";
import { firstPromoNote } from "@/lib/variant-options";
import { splitFeaturedVariants, variantSizeLabel, chipPrice, chipLabelsFit } from "@/lib/variant-sizes";
import type { Product, ProductVariant } from "@/types";

type CardProduct = Product & {
  product_variants?: ProductVariant[];
  product_stock?: { available_stock: number }[]; // embed view (produk tanpa variant)
};

const RED = "#E11D2A";
const isOut = (v: ProductVariant) => typeof v.stock === "number" && v.stock <= 0;
// true hanya selepas hydrate di klien (server & render pertama klien = false) — troli dari localStorage
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

function Stepper({ qty, onDec, onInc }: { qty: number; onDec: () => void; onInc: () => void }) {
  return (
    <div className="shrink-0 flex items-center gap-1 bg-[#FDECEC] rounded-full p-0.5">
      <button type="button" onClick={onDec} className="h-6 w-6 grid place-items-center rounded-full bg-white text-[#E11D2A]" aria-label="Kurang"><Minus className="h-3.5 w-3.5" /></button>
      <span className="text-[12px] font-extrabold text-gray-900 w-4 text-center tabular-nums">{qty}</span>
      <button type="button" onClick={onInc} className="h-6 w-6 grid place-items-center rounded-full bg-[#E11D2A] text-white" aria-label="Tambah"><Plus className="h-3.5 w-3.5" /></button>
    </div>
  );
}
function AddBtn({ onClick, label = "Tambah ke troli" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 h-7 w-7 grid place-items-center rounded-full bg-[#E11D2A] text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-90 transition" aria-label={label}>
      <Plus className="h-3.5 w-3.5" />
    </button>
  );
}

export function SfProductCard({ product }: { product: CardProduct }) {
  // Susunan ikut sort_order (grid tidak susun; page produk susun begini juga) → butang 1 biji · 500g · 1kg ikut admin
  const variants = (product.product_variants ?? [])
    .filter((v) => v.is_active !== false)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const hasVariants = variants.length > 0;
  const hasDims = Array.isArray(product.variant_options) && product.variant_options.length > 0;
  const [open, setOpen] = useState(false);
  const mounted = useMounted();
  const items = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);

  const qty = items.find((i) => i.product.id === product.id && !i.variant)?.quantity ?? 0;
  const qtyOf = (variantId: string) =>
    mounted ? (items.find((i) => i.product.id === product.id && i.variant?.id === variantId)?.quantity ?? 0) : 0;
  const minPrice = hasVariants ? Math.min(...variants.map((v) => v.price)) : product.price;

  // Badge "Habis" — variant: SEMUA variant aktif stok 0; tanpa variant: view
  // product_stock 0. Stok tak dijejak (undefined / tiada row) = anggap ada.
  const soldOut = hasVariants
    ? variants.every((v) => v.stock !== undefined && v.stock <= 0)
    : (product.product_stock?.length ?? 0) > 0 && (product.product_stock![0].available_stock ?? 1) <= 0;
  // Badge PROMO — mana-mana varian aktif ada nota promo dalam nama ("… + Free 1KG Gred C"); pemilik 12 Nov
  const promo = hasVariants ? firstPromoNote(variants) : "";

  // Butang saiz + "Saiz lain"
  const { featured, rest } = splitFeaturedVariants(variants);
  const chips = hasVariants && !hasDims && !soldOut && chipLabelsFit(featured);
  const featuredInCart = chips ? featured.filter((v) => qtyOf(v.id) > 0) : [];
  // Objek produk tanpa senarai variasi/stok untuk troli — jimat localStorage; checkout baca semula ikut id.
  const base = (() => { const { product_variants: _v, product_stock: _s, ...rest } = product; void _v; void _s; return rest as Product; })();

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
      <Link href={`/products/${product.slug}`} className="block">
        <div className="relative aspect-square bg-[#F4F6F5] overflow-hidden">
          {product.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.image_url} alt={product.name} className={`h-full w-full object-cover ${soldOut ? "opacity-50 grayscale" : ""}`} />
          ) : (
            <div className="h-full grid place-items-center text-3xl">🍎</div>
          )}
          {soldOut ? (
            <span className="absolute top-2 left-2 bg-gray-900/85 text-white text-[10px] font-bold rounded-full px-2.5 py-1">
              Habis stok
            </span>
          ) : promo ? (
            <span className="absolute top-2 left-2 inline-flex items-center gap-1 bg-[#E11D2A] text-white text-[10px] font-extrabold rounded-full px-2 py-1 shadow-[0_2px_8px_rgba(225,29,42,0.35)]" title={promo}>
              <Gift className="h-3 w-3" aria-hidden /> PROMO
            </span>
          ) : null}
        </div>
      </Link>

      <div className="p-2.5 flex flex-col flex-1">
        <Link href={`/products/${product.slug}`} className="flex-1">
          <p className="text-[12.5px] font-bold text-gray-900 leading-snug line-clamp-2">{product.name}</p>
        </Link>

        {chips ? (
          <div className="mt-2">
            {promo && <p className="text-[10px] font-bold mb-1.5 truncate" style={{ color: RED }}>+ {promo}</p>}
            {/* Butang saiz: 2 lajur pada kad sempit (~165px mobile) → 4 saiz = 2 baris */}
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={`Saiz ${product.name}`}>
              {featured.map((v) => {
                const q = qtyOf(v.id);
                const out = isOut(v);
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={out}
                    onClick={() => addItem(base, 1, v)}
                    aria-label={`Tambah ${v.name} ${chipPrice(Number(v.price))}`}
                    className={`relative min-w-0 text-left rounded-xl border px-1 py-1.5 leading-tight active:scale-95 transition disabled:opacity-50 ${q > 0 ? "border-[#E11D2A] bg-[#FDECEC]" : "border-gray-200 bg-white hover:border-gray-400"}`}
                  >
                    <span className="block text-[11px] font-bold text-gray-700 truncate">{variantSizeLabel(v)}</span>
                    <span className="block text-[11.5px] font-extrabold tabular-nums tracking-tight truncate" style={{ color: out ? "#9CA3AF" : RED }}>{out ? "Habis" : chipPrice(Number(v.price))}</span>
                    {q > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full text-white text-[10px] font-bold" style={{ background: RED }}>{q}</span>}
                  </button>
                );
              })}
            </div>
            {rest.length > 0 && (
              <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-gray-800">
                Saiz lain ({rest.map((v) => variantSizeLabel(v)).join(", ")}) <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-end justify-between gap-1.5 mt-1.5">
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-[#E11D2A] leading-none">
                {hasVariants && <span className="text-[10px] font-semibold text-gray-400 mr-0.5">Dari</span>}
                RM{Number(minPrice).toFixed(2)}
              </p>
              {/* Nota promo ganti label unit bila ada — customer nampak "apa yang free" tanpa buka page */}
              {promo && !soldOut
                ? <p className="text-[10px] font-bold text-[#E11D2A] mt-0.5 truncate">+ {promo}</p>
                : <p className="text-[10px] text-gray-400 mt-0.5">/{product.unit}</p>}
            </div>

            {soldOut ? null : hasVariants ? (
              <Link
                href={`/products/${product.slug}`}
                className="shrink-0 h-7 w-7 grid place-items-center rounded-full bg-[#E11D2A] text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-90 transition"
                aria-label="Pilih saiz"
              >
                <Plus className="h-3.5 w-3.5" />
              </Link>
            ) : qty === 0 ? (
              <AddBtn onClick={() => addItem(product, 1)} />
            ) : (
              <Stepper qty={qty} onDec={() => updateQuantity(product.id, qty - 1)} onInc={() => updateQuantity(product.id, qty + 1)} />
            )}
          </div>
        )}

        {/* Kad berbutang: baris saiz butang yang dalam troli (untuk kurangkan) + "Saiz lain" bila dibuka */}
        {chips && (featuredInCart.length > 0 || (open && rest.length > 0)) && (
          <ul className="mt-2.5 border-t border-gray-100 pt-2 space-y-1.5" aria-label={`Saiz ${product.name}`}>
            {[...featuredInCart, ...(open ? rest : [])].map((v) => {
              const q = qtyOf(v.id);
              const out = isOut(v);
              return (
                <li key={v.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-[12px] font-bold leading-tight ${out ? "text-gray-400 line-through" : "text-gray-800"}`}>{v.name}</p>
                    <p className="text-[12px] font-extrabold tabular-nums" style={{ color: out ? "#9CA3AF" : RED }}>
                      {chipPrice(Number(v.price))}
                      {v.compare_price != null && Number(v.compare_price) > Number(v.price) && (
                        <span className="ml-1 text-[10px] font-semibold text-gray-400 line-through">RM{Number(v.compare_price).toFixed(2)}</span>
                      )}
                    </p>
                  </div>
                  {out ? <span className="text-[10px] font-bold text-gray-400">Habis</span>
                    : q === 0 ? <AddBtn onClick={() => addItem(base, 1, v)} label={`Tambah ${v.name}`} />
                    : <Stepper qty={q} onDec={() => updateQuantity(product.id, q - 1, v.id)} onInc={() => updateQuantity(product.id, q + 1, v.id)} />}
                </li>
              );
            })}
          </ul>
        )}

        {/* Habis: butang waitlist baris penuh (elak bertindih dgn harga) */}
        {soldOut && (
          <Link
            href={`/products/${product.slug}`}
            className="mt-2 flex items-center justify-center gap-1 text-[11px] font-bold text-gray-700 border border-gray-300 rounded-full py-1.5 active:scale-[0.98] transition"
          >
            <Bell className="h-3 w-3" /> Bagitahu bila ada
          </Link>
        )}
      </div>
    </div>
  );
}

// 25 Dis 2026: butang saiz (lihat komen atas)


