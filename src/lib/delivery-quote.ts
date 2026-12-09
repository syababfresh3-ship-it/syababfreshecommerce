// ============================================================
// delivery-quote.ts — pembalut PELAYAN untuk lib/delivery-quote-core (migration 185).
// Muat produk (is_cold, berat), varian (berat, free_shipping), zon poskod, tier berat & tetapan,
// kemudian panggil computeQuote. Dipanggil oleh /api/delivery/quote (paparan) dan route pesanan
// (kos muktamad + pengesahan pilihan). Toleran: jadual/lajur migration 185 belum ada → kelakuan lama.
// ============================================================
import type { SupabaseClient } from '@supabase/supabase-js'
import { getAppSettings } from '@/lib/app-settings'
import { computeQuote, type Quote, type QuoteItem, type WeightTier, type ZoneRow } from '@/lib/delivery-quote-core'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export interface QuoteLine { product_id: string; variant_id?: string | null; quantity: number }
export type DeliveryQuote = Quote & { subtotal: number }

function num(v: unknown, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

export async function quoteDelivery(
  sb: SB,
  args: { items: QuoteLine[]; postcode: string | null | undefined; subtotal?: number },
): Promise<DeliveryQuote> {
  const lines = args.items.filter(i => i && typeof i.product_id === 'string' && Number(i.quantity) > 0)
  const productIds = [...new Set(lines.map(i => i.product_id))]
  const variantIds = [...new Set(lines.map(i => i.variant_id).filter((v): v is string => typeof v === 'string' && v.length > 0))]
  const pc = typeof args.postcode === 'string' && /^\d{5}$/.test(args.postcode.trim()) ? args.postcode.trim() : null

  const [productsRes, variantsRes, zoneRes, tiersRes, settings] = await Promise.all([
    productIds.length ? sb.from('products').select('id, is_cold, weight_grams, price').in('id', productIds) : Promise.resolve({ data: [] as unknown[] }),
    variantIds.length ? sb.from('product_variants').select('id, product_id, weight_grams, free_shipping, price').in('id', variantIds) : Promise.resolve({ data: [] as unknown[] }),
    pc ? sb.from('delivery_zones').select('state, delivery_fee, is_active, courier_override').eq('postcode', pc).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('shipping_weight_tiers').select('*'),
    getAppSettings(),
  ])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const products = new Map<string, any>(((productsRes.data ?? []) as any[]).map(p => [p.id, p]))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const variants = new Map<string, any>(((variantsRes.data ?? []) as any[]).map(v => [v.id, v]))

  let subtotal = 0
  const items: QuoteItem[] = lines.map(l => {
    const p = products.get(l.product_id)
    const v = l.variant_id ? variants.get(l.variant_id) : null
    const qty = Math.max(1, Math.floor(Number(l.quantity)))
    subtotal += num(v?.price ?? p?.price, 0) * qty
    return {
      product_id: l.product_id,
      variant_id: l.variant_id ?? null,
      quantity: qty,
      is_cold: p ? p.is_cold !== false : true,      // produk tak dijumpai → sejuk (selamat)
      weight_grams: v?.weight_grams ?? p?.weight_grams ?? null,
      free_shipping: !!v?.free_shipping,
    }
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tiers: WeightTier[] = ((tiersRes.data ?? []) as any[]).map(t => ({
    carrier_id: String(t.carrier_id), zone: t.zone ?? null,
    min_kg: Number(t.min_kg), max_kg: t.max_kg == null ? null : Number(t.max_kg), fee: Number(t.fee),
  }))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const z = zoneRes.data as any
  const zone: ZoneRow | null = z
    ? { state: z.state ?? null, delivery_fee: z.delivery_fee == null ? null : Number(z.delivery_fee), is_active: z.is_active ?? true, courier_override: z.courier_override ?? null }
    : null

  const packingRaw = num(settings['poslaju_packing_grams'], 200)
  const coldPackingRaw = num(settings['cold_packing_grams'], 0)
  const poslajuMaxRaw = num(settings['poslaju_max_kg'], 30)
  const quote = computeQuote({
    items,
    subtotal: args.subtotal ?? subtotal,
    postcode: pc,
    zone,
    tiers,
    settings: {
      freeMin: num(settings['free_delivery_min'], 80),
      defaultFee: num(settings['default_delivery_fee'], 15),
      pickupEnabled: settings['pickup_enabled'] !== 'false',
      dryEnabled: settings['dry_delivery_enabled'] === 'true',
      poslajuPackingGrams: packingRaw >= 0 && packingRaw <= 5000 ? packingRaw : 200,
      coldPackingGrams: coldPackingRaw >= 0 && coldPackingRaw <= 5000 ? coldPackingRaw : 0,
      poslajuMaxKg: poslajuMaxRaw >= 0 && poslajuMaxRaw <= 1000 ? poslajuMaxRaw : 30,
    },
  })
  return { ...quote, subtotal: args.subtotal ?? subtotal }
}
