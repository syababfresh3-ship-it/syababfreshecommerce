# Pelan: Stok Buah — shop sebagai stok induk, dikemas kini setiap pagi

**Status:** Diluluskan 2 Dis 2026. Fasa 1 DIBINA & diuji E2E 3 Dis (migration 177 dijalankan). Fasa 2 (endpoint manage + penarik) DIBINA & diuji 3 Dis. Fasa 3 (WA pagi `stock_daily`, amaran cover, CSV, pratonton/hantar) DIBINA 3 Dis. COMMIT+PUSH 3 Dis (bc274c1, 777b882; manage a580e28). Migration 178 (baki ikut unit, tanpa penukaran) ditambah 3 Dis — perlu dijalankan.
**Skop:** storefront (`syababfresh`, Supabase) sebagai induk; `syababfresh-app` ("manage", Neon/Prisma) hanya membekalkan angka jualan harian melalui satu endpoint baharu.

## 1. Matlamat (kata pemilik, 2 Dis 2026)

> stok management, update harian; setiap pagi cek jenis buah dan berapa yang telah terjual di manage, dicampur dengan total di shop; shop menjadi main untuk stok; ada perubahan harian stok yang tinggal yang sebenarnya; stok yang keyin dalam Hermes dimasukkan dalam shop; tiap hari tolak dengan apa yang terjual dari manage.

Keputusan pemilik (2 Dis 2026, soal jawab):

| Keputusan | Pilihan |
|---|---|
| Unit stok induk | **kg / biji per jenis buah** (ikut Hermes & manage). Kiraan pek checkout web kekal berasingan, tak diubah. **3 Dis (migration 178):** tiada penukaran — setiap buah boleh ada baki kg, biji DAN pek serentak, setiap unit dengan kiraan pembukaannya sendiri ("kalau invois kg, stok by kg; delima 28 biji, customer beli biji; kiwi pack atau biji"). |
| Jualan web (SYB/LP/SF) | **Shop kira sendiri.** Dari manage hanya tarik TikTok, Shopee & manual — elak kira dua kali (order web turut dimuat naik ke manage). |
| Tarikh "terjual" manage | **Hari order dibuat (MYT), status ≠ CANCELLED** — sama dengan halaman stok/baki manage. Tarik semula 3 hari terakhir setiap pagi untuk serap pembatalan lewat. |
| Baki harian | **Kiraan sistem.** Kiraan fizikal hanya sesekali sebagai pembetulan (tetap perlu SATU kiraan pembukaan setiap buah bila mula). |

## 2. Keadaan sekarang (hasil tinjauan 2 Dis)

**Shop**
- Stok = kiraan pek integer: `inventory_batches` (produk tanpa varian) + `product_variants.stock`. Tiada lejar pergerakan. Ditolak melalui `src/lib/stock.ts` bila order dibayar/COD/LP; dipulih bila batal. POS: hanya baris `pcs` tolak stok shop, baris `kg` **tidak sentuh stok**. Stok outlet POS (migration 157) ada lejar sendiri `pos_stock_movements` (numeric, pcs|kg); HQ = stok shop.
- Cron `hermes-stock-in` (10 min) dah hurai sheet invois pembekal (`src/lib/hermes-sheet.ts` → `HermesRow`: company, invoiceNo, category, item, qty, unit, perUnit, perUnitKind kg|biji|pack, costPer, total) — **hanya hantar amaran WhatsApp, tidak tulis stok**. Dedupe baris di `app_settings.hermes_stock_in_seen` (1500 kunci terakhir).
- Pemetaan nama sheet → produk hanya regex tetap dalam `src/lib/pricing/sheet-sync.ts` (untuk kos) + peta manual `app_settings.borong_fruit.map` (harga borong POS). Tiada jadual alias buah.
- Amaran stok rendah (`ops-alerts`, ambang 5 pek) dimatikan lalai.

**Manage**
- `OrderItem.productName`/`variation` teks bebas, tiada SKU. Saluran dikenal dari id order (digit = TikTok, `SYB/LP/SF` = web, `source=SHOPEE`, `LUAR-` = manual).
- Dah ada lejar per kategori buah di `/api/stok/baki` (`lib/stockLedger.ts buildLedger`): kiraan terakhir + masuk (sheet Hermes, `lib/hermesStock.ts`) − keluar (`lib/stockUnits.ts aggregateOutflow` hurai teks → `{pieces, kg, packs, free*}` per kategori `lib/fruitCategory.ts categorizeFruit`, ~40 label) − rosak (`DamagedFruit`). Baris tak boleh dihurai (jus, combo) → `unknownUnits`, bukan 0.
- Jurang: pembatalan TikTok SOF tidak disegerak ke `CANCELLED` (angka terjual sedikit lebih); import Excel/Shopee `createdAt` = masa muat naik.
- Auth sedia ada dua hala: `x-sync-secret` (`SYNC_SECRET`) — shop → manage `/api/sync/tracking`, shop ← manage `/api/sync`. Cron manage segerak TikTok 05:45–06:35 MYT.

## 3. Reka bentuk

Prinsip: **lapisan baharu, additive.** Stok pek checkout, penolakan order, stok outlet POS, amaran Hermes, dan halaman stok/baki manage **tidak diubah**.

### 3.1 Jenis buah & pemetaan (shop)
- `fruit_types` — senarai kanonik, **diseed dari label `categorizeFruit` manage** (Harumanis, Cherry USA, Cherry Turki, Durian, Delima, Anggur, Oren, Strawberry, Blueberry, Kurma, … + "Lain-lain"): `key`, `label`, `base_unit` kg|biji, `kg_per_piece` (null = tiada nisbah sah), `match_regex` (salinan RULES manage untuk auto-padan), `is_active`, `sort`.
- `fruit_product_map` — satu baris setiap produk/varian shop: `product_id`, `variant_id`, `fruit_type_id`, `qty_per_unit` + `unit` (cth varian "2KG" = 2 kg; "6 Biji" = 6 biji; by-weight POS = 1 kg per kg), `source` auto|manual. Cadangan auto dari nama + `weight_grams` (hati-hati: banyak `weight_grams=100` placeholder — lihat memori pricing cron; cadangan ikut NAMA dahulu, berat sebagai sokongan). Admin sahkan sekali; selepas itu kekal.
- `fruit_aliases` — nama item Hermes / kategori manage yang tak kena regex → jenis buah (admin set sekali).
- Item tak terpeta **tidak hilang**: masuk baldi "Belum dipetakan" di UI + dikira dalam lajur "unit tak dipadankan".

### 3.2 Lejar pergerakan (shop)
- `fruit_stock_movements`: `day` (tarikh MYT), `fruit_type_id`, `kind` ∈ `in_hermes | out_web | out_lp | out_pos | out_manage | waste | adjust`, `qty numeric(12,3)`, `unit` kg|biji, `qty_packs` (pek tanpa berat diketahui, dipapar berasingan), `ref_kind`/`ref_id`, `dedupe_key unique`, `meta jsonb`.
  Kunci dedupe: `hermes:<rowKey>`, `web:<order_id>:<line>`, `lp:<order_id>:<i>`, `pos:<sale_item_id>`, `manage:<day>:<category>`, `waste:<id>`.
- `fruit_stock_counts`: kiraan fizikal (`day`, `fruit_type_id`, `qty`, `unit`, `pic`, `note`). Baki = kiraan terakhir + Σ pergerakan selepas hari kiraan. Wajib satu kiraan pembukaan per buah semasa mula (kalau tidak baki = "—", bukan nombor palsu).
- `fruit_stock_days` (snapshot pagi): `day`, `fruit_type_id`, `opening`, `in`, `out_web`, `out_lp`, `out_pos`, `out_manage`, `waste`, `adjust`, `closing`, `unmatched_units`, `cover_days`. Dikira cron; untuk sejarah & laporan pantas.
- View `fruit_stock_balance` (live) — **`security_invoker = on`** (peraturan AGENTS.md).

### 3.3 Aliran masuk — Hermes
- Dalam cron `hermes-stock-in` sedia ada, tambah langkah: setiap baris baharu (kategori buah) → `in_hermes` (`qty × perUnit` ikut `perUnitKind`; `pack` tanpa berat → `qty_packs`). Dedupe `hermes:<key>` berasingan dari set amaran. Mula dari `fruit_stock_start_day` (app_settings) supaya sejarah lama tak dibanjirkan.
- Nisbah `kg_per_piece` per buah dikemas kini dari baris Hermes `biji` (sama cara manage `summariseStockIn`).

### 3.4 Aliran keluar — shop (dikira sendiri)
Cron pagi kira semula D-1..D-3 (padam ikut `day`+kind, masuk semula — idempoten):
- `out_web`: `orders` + `order_items` bukan `cancelled`/`refunded`, hari `created_at` MYT, melalui `fruit_product_map`.
- `out_lp`: `lp_guest_orders.items` (product_id, variant_id, quantity) bukan batal.
- `out_pos`: `pos_sale_items` jualan HQ berstatus paid — termasuk kredit borong (bayaran 'credit' = paid, settled_at null); pickup belum diambil / CHIP belum bayar (pending) tidak dikira sehingga dibayar (sold_at ditetapkan semula hari ambil); void dikecualikan. Baris `kg` → kg terus; `pcs` → melalui peta. **DO ke outlet** (`pos_transfer_items` dikeluarkan) dikira `out_pos` pada hari keluar — stok dah tinggalkan HQ; jualan di outlet tak dikira lagi (elak dua kali).

### 3.5 Aliran keluar — manage (endpoint baharu)
- `GET /api/sync/stock-outflow?from=YYYY-MM-DD&to=YYYY-MM-DD` di manage, header `x-sync-secret`. SQL sama dengan `stok/baki` (createdAt MYT, `status <> 'CANCELLED'`) **ditapis buang saluran web** (`id` prefix `SYB|LP|SF`). Output per hari per kategori: `{pieces, kg, packs, freePieces, freeKg}` dari `aggregateOutflow` + `unknownUnits` + bilangan baris tak terpeta (nama contoh) untuk UI.
- Laluan `/api/sync/*` sudah dilepaskan `middleware.ts` (prefix) — tiada perubahan middleware perlu. Fail: `syababfresh-app/app/api/sync/stock-outflow/route.ts`; penarik shop `src/lib/fruit-stock/outflow-manage.ts` (kategori manage → alias `manage_category` → label sama → regex; "Lain-lain" manage tak dicampur, masuk senarai tak dikenali).
- Shop cron tarik D-1..D-3, tulis `out_manage` (`manage:<day>:<category>`), kategori manage → `fruit_types.key`; bahagian `free` dikira keluar juga (buah tetap keluar).

### 3.6 Cron pagi (shop) `fruit-stock-daily` — 23:00 UTC = **07:00 MYT** (selepas segerak TikTok manage 06:35)
1. Hermes masuk (pastikan terkini) → 2. kira semula keluar shop D-1..D-3 → 3. tarik manage D-1..D-3 → 4. snapshot `fruit_stock_days` D-1 → 5. ringkasan WhatsApp (3.8) → 6. heartbeat `fruit-stock-daily` (expected 1440 min, masuk amaran cron senyap sedia ada).
Vercel Pro: slot harian OK. `?day=YYYY-MM-DD&dry=1` untuk kira semula manual.

### 3.7 UI admin `/admin/stok-buah` (lebar penuh `p-4 md:p-6`, monokrom, ikon lucide)
- **Jadual utama** per jenis buah: Baki semasa (kg/biji) · Masuk 7 hari · Keluar semalam (web | LP | POS | manage) · Rosak · Purata keluar 7 hari · **Cover (hari)** = baki ÷ purata · Unit tak dipadankan · Kiraan terakhir (umur). Susun ikut cover terendah. Baris tanpa kiraan pembukaan → "Perlu kiraan".
- **Klik buah** → senarai pergerakan (hari, jenis, qty, rujukan: no invois / no order / resit POS / "manage: TikTok").
- **Tab Pemetaan**: (a) produk/varian shop belum dipetakan — pilih buah + qty/unit, cadangan auto pra-isi; (b) nama item Hermes tak dikenali; (c) kategori manage tak dikenali. Satu klik "Terima cadangan".
- **Tindakan**: "Kira stok" (sesekali) · "Rosak / buang" (qty + sebab) · "Pelarasan".
- Sidebar: entri "Stok Buah" dalam kumpulan POS/inventori. Halaman `/admin/inventory` lama kekal tersembunyi.

### 3.8 Ringkasan pagi ke grup staf
- Jenis amaran baharu `stock_daily` dalam `OPS_ALERT_KINDS` → `queueOpsAlert('stock_daily', teks, { dedupeKey: 'day:<YYYY-MM-DD>' })` → Kuning → grup Wholesale PRICE (saluran sedia ada). Teks: 10 buah cover terendah + buah tiada kiraan + unit tak dipadankan. Hidup lalai bila ciri siap (pemilik boleh matikan di kad Amaran operasi).

## 4. Fasa & anggaran

| Fasa | Kandungan | Boleh diuji tanpa fasa seterusnya? |
|---|---|---|
| **1 — Shop asas** | Migration 177 (jadual 3.1–3.2 + view), seed jenis buah, cadangan pemetaan auto, Hermes → `in_hermes`, keluar shop (3.4), halaman admin + pemetaan + kiraan + rosak, cron harian (tanpa manage), heartbeat | Ya — baki dari Hermes & jualan shop sahaja |
| **2 — Manage** | Endpoint `stock-outflow` di manage (reuse `aggregateOutflow`), shop tarik `out_manage`, lajur manage di UI | Ya |
| **3 — Operasi** | Ringkasan pagi WhatsApp, amaran "cover < N hari", eksport CSV | Ya |
| **Kemudian (tak dalam skop)** | Auto tanda habis stok web dari baki kg; kos stok RM (kos Hermes × baki); gabung DB (plan-consolidate-db) | — |

Setiap fasa: migration dijalankan pemilik dahulu (kod toleran bila jadual belum ada), commit berasingan, tsc bersih, uji di localhost terhadap DB prod (hati-hati: jangan picu hantaran WA ujian).

## 5. Risiko & langkah kawal

- **Angka manage ialah anggaran teks** — `unknownUnits` dipapar berasingan, bukan dianggap 0 (ikut konvensyen manage). Baris tak terpeta disenarai untuk ditambah alias.
- **Pembatalan TikTok tak segerak** → keluar manage sedikit lebih tinggi; tarik semula 3 hari membantu bila manage dikemas kini. Nota di UI.
- **Pek tanpa berat** (manage `packs`, Hermes `pack`) → lajur berasingan `qty_packs`; nisbah pek→kg boleh diset per buah kemudian.
- **`weight_grams` placeholder 100 g** pada banyak varian — cadangan pemetaan utamakan nama varian (1KG/2KG/6 Biji); pemilik sahkan di tab Pemetaan.
- **Dua kali kira** dielak dengan: web dikira shop sahaja + manage ditapis `SYB|LP|SF`; DO outlet dikira sekali semasa keluar HQ.
- **Baseline**: tanpa kiraan pembukaan, baki tak bermakna — UI paksa "Perlu kiraan", cron tak hantar nombor untuk buah itu.
- Sheet Hermes CSV awam & struktur lajur — pengurai sedia ada dikongsi, gagal hurai → amaran cron, bukan data separa.

## 6. Yang TIDAK disentuh
`inventory_batches`, `product_variants.stock`, RPC `deduct_*`/`restore_stock`, `src/lib/stock.ts`, aliran POS outlet/DO/konsainan, amaran `stock_in` sedia ada, cron kos `pricing-auto-apply`, semua halaman & lejar manage (`stok/baki`, `StokMasuk`, `StockCount`), skema Neon.

## 7. Soalan terbuka (tak menghalang Fasa 1)
1. Tarikh mula lejar (`fruit_stock_start_day`) — cadangan: hari kiraan pembukaan pertama dibuat.
2. Siapa buat kiraan pembukaan per buah (stor HQ)? Boleh masuk melalui tab Kiraan dalam satu sesi.
3. Perlu nilai RM stok (kos Hermes × baki) di jadual utama, atau kemudian?
