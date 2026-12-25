"use client";

// Redesign v2 — kad produk grid (Zus-style): imej kotak + nama + harga + add.
// 26 Dis 2026 (pemilik, selepas banding dua rupa): kad katalog KEKAL KOMPAK & SERAGAM untuk semua produk —
// "Dari RM" + unit + satu butang tambah. Produk bervariasi: butang tambah buka panel saiz (sf-variant-sheet)
// dengan butang saiz yang sama seperti kad kurma /shop, tanpa perlu ke page produk. Produk berdimensi
// (variant_options) kekal ke page produk (pemilih dimensi ada di sana). Nama tetap 2 baris supaya harga &
// butang sebaris dengan kad jiran.
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Plus, Minus, Bell, Gift } from "lucide-react";
import { useCartStore } from "@/lib/stores/cart";
import { firstPromoNote } from "@/lib/variant-options";
import { SfVariantSheet } from "./sf-variant-sheet";
import type { Product, ProductVariant } from "@/types";

type CardProduct = Product & {
  product_variants?: ProductVariant[];
  product_stock?: { available_stock: number }[]; // embed view (produk tanpa variant)
};

const RED = "#E11D2A";
// true hanya selepas hydrate di klien (server & render pertama klien = false) — troli dari localStorage
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

export function SfProductCard({ product }: { product: CardProduct }) {
  const variants = (product.product_variants ?? [])
    .filter((v) => v.is_active !== false)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const hasVariants = variants.length > 0;
  const hasDims = Array.isArray(product.variant_options) && product.variant_options.length > 0;
  const [sheet, setSheet] = useState(false);
  const mounted = useMounted();
  const items = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);

  const qty = mounted ? (items.find((i) => i.product.id === product.id && !i.variant)?.quantity ?? 0) : 0;
  const inCart = mounted ? items.filter((i) => i.product.id === product.id).reduce((n, i) => n + i.quantity, 0) : 0;
  const minPrice = hasVariants ? Math.min(...variants.map((v) => v.price)) : product.price;

  // Badge "Habis" — variant: SEMUA variant aktif stok 0; tanpa variant: view
  // product_stock 0. Stok tak dijejak (undefined / tiada row) = anggap ada.
  const soldOut = hasVariants
    ? variants.every((v) => v.stock !== undefined && v.stock <= 0)
    : (product.product_stock?.length ?? 0) > 0 && (product.product_stock![0].available_stock ?? 1) <= 0;
  // Badge PROMO — mana-mana varian aktif ada nota promo dalam nama ("… + Free 1KG Gred C"); pemilik 12 Nov
  const promo = hasVariants ? firstPromoNote(variants) : "";
  // Objek produk tanpa senarai variasi/stok untuk troli — jimat localStorage; checkout baca semula ikut id.
  const base = (() => { const { product_variants: _v, product_stock: _s, ...rest } = product; void _v; void _s; return rest as Product; })();

  const addBtnCls = "shrink-0 h-7 w-7 grid place-items-center rounded-full bg-[#E11D2A] text-white shadow-[0_4px_12px_rgba(225,29,42,0.32)] active:scale-90 transition";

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
          {hasVariants && inCart > 0 && (
            <span className="absolute top-2 right-2 text-white text-[10px] font-bold rounded-full px-2 py-1" style={{ background: RED }}>{inCart} dlm troli</span>
          )}
        </div>
      </Link>

      <div className="p-2.5 flex flex-col flex-1">
        {/* Tinggi nama tetap 2 baris → harga & butang kad sebaris dengan kad jiran */}
        <Link href={`/products/${product.slug}`} className="block">
          <p className="text-[12.5px] font-bold text-gray-900 leading-snug line-clamp-2 min-h-[2.2rem]">{product.name}</p>
        </Link>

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

          {soldOut ? null : hasDims ? (
            <Link href={`/products/${product.slug}`} className={addBtnCls} aria-label="Pilih saiz">
              <Plus className="h-3.5 w-3.5" />
            </Link>
          ) : hasVariants ? (
            <button type="button" onClick={() => setSheet(true)} className={`${addBtnCls} relative`} aria-label={`Pilih saiz ${product.name}`} aria-haspopup="dialog">
              <Plus className="h-3.5 w-3.5" />
              {inCart > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 grid place-items-center rounded-full bg-gray-900 text-white text-[9px] font-bold">{inCart}</span>}
            </button>
          ) : qty === 0 ? (
            <button type="button" onClick={() => addItem(product, 1)} className={addBtnCls} aria-label="Tambah ke troli">
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : (
            <div className="shrink-0 flex items-center gap-1 bg-[#FDECEC] rounded-full p-0.5">
              <button type="button" onClick={() => updateQuantity(product.id, qty - 1)} className="h-6 w-6 grid place-items-center rounded-full bg-white text-[#E11D2A]" aria-label="Kurang">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="text-[12px] font-extrabold text-gray-900 w-4 text-center tabular-nums">{qty}</span>
              <button type="button" onClick={() => updateQuantity(product.id, qty + 1)} className="h-6 w-6 grid place-items-center rounded-full bg-[#E11D2A] text-white" aria-label="Tambah">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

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

      {sheet && hasVariants && !hasDims && (
        <SfVariantSheet product={base} variants={variants} onClose={() => setSheet(false)} />
      )}
    </div>
  );
}
