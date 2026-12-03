export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { stampHeartbeat, stampHeartbeatError } from '@/lib/cron-heartbeat'
import { queueOpsAlert, rm } from '@/lib/ops-alerts'
import { notifyWholesaleNew, notifyWholesalePrices } from '@/lib/wholesale-alerts'
import { fruitRowKey, type FruitSheet } from '@/lib/borong-fruit'
import { createFruitProduct, fetchFruitSheet, listFruitProducts, loadFruitSheet, pushFruitPrices, saveFruitSheet, suggestCategoryId, suggestFruitMap } from '@/lib/borong-fruit-server'

// Harga borong BUAH automatik (pemilik 3 Dis 2026): sheet Hermes › "Harga Borong" ditarik setiap 2 jam (vercel.json) dan
// dilayan sama seperti butang di Admin › Borong — padan automatik → baris BAHARU tanpa padanan jadi produk "<nama> Borong"
// (tersembunyi dari kedai, POS sahaja) → harga tier 3–9 dihantar ke POS → grup Wholesale PRICE (Kuning, jenis ops 'wholesale')
// diberitahu HANYA bila ada harga berubah atau buah borong baharu. Idempoten: tiada perubahan = senyap.
//   • Larian pertama tanpa sheet tersimpan = garis dasar (simpan sahaja, tiada cipta/hantar).
//   • Penahan: perubahan harga > 50% berbanding harga semasa DITAHAN (tak dihantar ke POS) + amaran "semak sheet" sekali sehari.
//   • ?dry=1 → kira sahaja, tiada tulis/hantar (untuk uji). CRON_SECRET (Bearer).
const JOB = 'borong-fruit-sync'
const HOLD_PCT = 0.5

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return new Response('Unauthorized', { status: 401 })
  const sb = createAdminClient()
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  if (!dry) await sb.from('cron_heartbeats').upsert({ job: JOB, expected_minutes: 120 }, { onConflict: 'job', ignoreDuplicates: true })
  try {
    const prev = await loadFruitSheet(sb)
    const got = await fetchFruitSheet()
    if (!got.rows.length) throw new Error('Sheet Harga Borong kosong / tidak dapat dihurai — tiada tindakan')
    let products = await listFruitProducts(sb)
    const next: FruitSheet = { ...got, map: suggestFruitMap(got.rows, products, prev?.map ?? {}), pushed_at: prev?.pushed_at ?? null }

    // Garis dasar: belum pernah ditarik → simpan sahaja
    if (!prev) {
      if (!dry) await saveFruitSheet(sb, next)
      await stampHeartbeat(sb, JOB)
      return NextResponse.json({ ok: true, baseline: true, rows: next.rows.length, dry })
    }

    // 1) Baris baharu dalam sheet tanpa padanan → cipta produk borong (seperti butang "Cipta") + umum
    const prevKeys = new Set(prev.rows.map(fruitRowKey))
    const addedRows = next.rows.filter(r => !prevKeys.has(fruitRowKey(r)))
    const created: { name: string; variant: string; price: number; slug?: string }[] = []
    const createSkipped: { name: string; reason: string }[] = []
    for (const r of addedRows) {
      const k = fruitRowKey(r)
      if (next.map[k]) continue                                   // dipadankan ke produk sedia ada → harga dihantar di langkah 2
      if (r.tier1 == null || r.tier1 <= 0) { createSkipped.push({ name: r.name, reason: 'tiada harga tier 3–9' }); continue }
      if (dry) { created.push({ name: `${r.name} Borong`, variant: r.carton, price: r.tier1 }); continue }
      try {
        const made = await createFruitProduct(sb, r, await suggestCategoryId(sb, r.name))
        next.map[k] = { productId: made.productId, variantId: made.variantId }
        created.push({ name: `${r.name} Borong`, variant: r.carton, price: Math.round(r.tier1 * 100) / 100, slug: made.slug })
      } catch (e) { createSkipped.push({ name: r.name, reason: e instanceof Error ? e.message : String(e) }) }
    }
    if (created.length && !dry) products = await listFruitProducts(sb)

    // 2) Penahan lonjakan: harga sheet vs harga semasa > 50% → langkau (salinan peta cron sahaja, peta tersimpan tak diubah)
    const byId = new Map(products.map(p => [p.id, p]))
    const held: { name: string; from: number; to: number }[] = []
    const pushMap = { ...next.map }
    for (const r of next.rows) {
      const m = pushMap[fruitRowKey(r)]
      if (!m || m.skip || !m.productId || r.tier1 == null || r.tier1 <= 0) continue
      const p = byId.get(m.productId); if (!p) continue
      const cur = m.variantId ? p.variants.find(v => v.id === m.variantId)?.price ?? null : (p.listPrice ?? p.price)
      if (cur != null && cur > 0 && Math.abs(r.tier1 - cur) / cur > HOLD_PCT) { held.push({ name: r.name, from: cur, to: r.tier1 }); pushMap[fruitRowKey(r)] = { ...m, skip: true } }
    }

    // 3) Hantar harga ke POS (dry: kira perubahan sahaja tanpa tulis)
    let changed: { product: string; variant: string | null; renamedTo?: string | null; from: number | null; to: number }[] = []
    let skipped: { name: string; reason: string }[] = []
    if (dry) {
      for (const r of next.rows) {
        const m = pushMap[fruitRowKey(r)]; if (!m || m.skip || !m.productId || r.tier1 == null || r.tier1 <= 0) continue
        const p = byId.get(m.productId); if (!p) continue
        const cur = m.variantId ? p.variants.find(v => v.id === m.variantId)?.price ?? null : (p.listPrice ?? p.price)
        const to = Math.round(r.tier1 * 100) / 100
        if (cur == null || Math.abs(cur - to) >= 0.005) changed.push({ product: p.name, variant: m.variantId ? p.variants.find(v => v.id === m.variantId)?.name ?? null : null, from: cur, to })
      }
    } else {
      const r = await pushFruitPrices(sb, { ...next, map: pushMap }, products)
      changed = r.changed; skipped = r.skipped
      next.pushed_at = new Date().toISOString()
      await saveFruitSheet(sb, next)
      revalidateTag('app-settings', 'default')
    }
    const priceChanges = changed.filter(c => c.from == null || Math.abs(c.from - c.to) >= 0.005).map(c => ({ name: c.product, variant: c.renamedTo ?? c.variant, from: c.from, to: c.to }))

    // 4) Grup staf — hanya bila ada perubahan / buah baharu / ditahan
    const alerts: Record<string, string> = {}
    if (!dry) {
      if (priceChanges.length) alerts.prices = await notifyWholesalePrices(sb, priceChanges, 'buah')
      if (created.length) alerts.new = await notifyWholesaleNew(sb, created.map(c => ({ name: c.name, variant: c.variant, price: c.price })))
      if (held.length) {
        const lines = held.map(h => `- ${h.name}: ${rm(h.from)} → ${rm(h.to)}`)
        alerts.held = await queueOpsAlert('wholesale', `*Harga borong buah DITAHAN — semak sheet Hermes*\nPerubahan melebihi 50% tidak dihantar ke POS automatik. Betulkan sheet, atau tekan "Hantar ke POS" di Admin › Borong jika memang betul.\n${lines.join('\n')}`, { dedupeKey: `hold:${held.map(h => `${h.name}:${h.to}`).join('|').slice(0, 80)}`, repeatMs: 24 * 3600_000 })
      }
    }
    await stampHeartbeat(sb, JOB)
    const out = { ok: true, dry, rows: next.rows.length, added: addedRows.length, created, createSkipped, changed: priceChanges, held, skipped: skipped.length, alerts }
    if (priceChanges.length || created.length || held.length) console.info('[borong-fruit-sync]', JSON.stringify({ ...out, skipped: undefined }))
    return NextResponse.json(out)
  } catch (err) {
    await stampHeartbeatError(sb, JOB, err).catch(() => {})
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
