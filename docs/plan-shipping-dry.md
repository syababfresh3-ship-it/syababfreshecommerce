# Postage barang kering — Pos Laju / Sameday Lalamove / Pickup (migration 185)

**Status:** DIBINA 9 Dis 2026, belum commit. Migration 185 BELUM dijalankan. Suis `dry_delivery_enabled` lalai MATI → tiada perubahan kepada pelanggan sehingga dihidupkan.

## Masalah
Checkout kedai caj RM15 rata (zon LK) / tier Ninja Cold luar LK untuk semua order. Kurma & barang kering ringan boleh pergi Pos Laju jauh lebih murah; musim kurma buat RM15 nampak mahal.

## Peraturan (keputusan pemilik 9 Dis 2026)
- Penentu segar/kering = `products.is_cold` per produk (bukan kategori — `kurma-sejuk-beku`, `rotab`, `rotab-sukkari`, `kurma-muda-segar`, `libya-fresh-*` sejuk walau dalam kategori kurma).
- Troli ada **mana-mana** item sejuk → jalur lama, numerik sama (RM15 LK / tier Ninja / lalai). Troli campur tak dapat Pos Laju.
- Troli kering sahaja (+ suis hidup) → pelanggan pilih **Pos Laju** (tier berat × zon `semenanjung` | `sabah_sarawak`, berat = item + **berat kotak 200 g sekali per bungkusan**), **hari sama Lalamove** (LK sahaja, kos = zon RM15, bukan poskod `courier_override='pos'`), **pickup**.
- Operasi sebenar (pemilik, 9 Dis): kebanyakan order memang dipos Pos Laju — buah segar dalam **foam box + ice pack**. Jadi tier luar LK untuk buah segar kini dikira **item + `cold_packing_grams` (300 g)**; zon LK (kos rata) tak terjejas. Teks pelanggan tidak menyebut kurier/lori: "Dibungkus sejuk dengan ice pack · 1–3 hari bekerja". Eksport ops TIDAK ditag (staf tahu kurma = pos biasa); `?kaedah=1` kekal pilihan.
- Had Pos Laju (pemilik, 9 Dis malam): **satu bungkusan maksimum 30 kg** → `poslaju_max_kg` (lalai 30, 0 = tiada had; input "Pos Laju max" di kad Packaging Allowances). Berat kena caj (item + kotak) melebihi had → Pos Laju tak ditawarkan dengan sebab "Melebihi had Pos Laju 30 kg sebungkusan"; LK masih ada hari sama/pickup, luar LK jatuh balik ke formula lama (tier Ninja).
- Kadar Pos Laju sebenar (pemilik, 9 Dis malam, WhatsApp): **Semenanjung** 3 kg pertama RM5 + RM1 setiap kg seterusnya; **Sabah/Sarawak** 1 kg pertama RM12 + RM10 setiap kg; kedua-dua + 6% SST, kemudian **+RM2 setiap tier** (markup kedai). Dijana ke `shipping_weight_tiers` dengan `scripts/poslaju-tiers-from-formula.mjs --apply` (langkah 1 kg, 28 + 30 tier, tier terakhir 29 kg terbuka supaya 30.0 kg tepat masih dicaj; had `poslaju_max_kg` sekat >30). Contoh caj: 1 kg → 1.2 kg RM7.30; karton 5 kg → 5.2 kg RM10.48; KK 5 kg RM67.72. Bila Pos Laju naik harga: ubah DEFAULTS dalam skrip atau flag `--first-fee/--per-kg`, jalankan semula.
- **Pelancaran 9 Dis 2026 malam:** suis `dry_delivery_enabled` dihidupkan pemilik. Trial prod: 36 sebut harga (21 poskod), 10 pesanan tetamu API + 4 penolakan, 3 belian pelayar (ahli campur, ahli Pos Laju, tetamu hari sama dari kurma.syababfresh.my/shop) — semua lulus, semua data ujian dipadam, stok dipulihkan. Nota ujian: checkout prod tiada bank transfer (payment_methods) dan COD perlu OTP → belian pelayar guna FPX sehingga halaman CHIP; senarai Admin › Orders menyorok pesanan online belum bayar (buka /admin/orders/<id> terus).
- **Sabah / Sarawak / Labuan (pemilik, 9 Dis malam): buah segar TIDAK dihantar ke sana langsung.** Enjin: `cold` tak tersedia bila poskod 87–98; `Quote.blockedReason` diisi ("Buah segar tidak dapat dihantar ke Sabah, Sarawak & Labuan"); troli kering ke sana hanya Pos Laju (melebihi had 30 kg → tiada kurier, sebab had dipapar). Route pesanan → 400 `DELIVERY_UNAVAILABLE` walau klien lama tanpa pilihan. UI: nota merah di checkout/troli/anggaran produk, butang Bayar dikunci kecuali Ambil Sendiri. Suis mati → troli kering ke sana kekal formula lama (tiada perubahan sebelum pelancaran).
- Pos Laju buka ke Sabah/Sarawak/Labuan (awalan 87–98) dengan kadar berasingan.

## Komponen
- `src/lib/delivery-quote-core.ts` — peraturan tulen (ujian: `node --test scripts/test-delivery-quote.mjs`, 16 kes).
- `src/lib/delivery-quote.ts` — pembalut pelayan (produk/varian/zon/tier/tetapan → `computeQuote`).
- `POST /api/delivery/quote` — sebut harga untuk troli/checkout/anggaran PDP (had 60/min/IP). Kos dipapar = kos dicaj.
- `/api/orders` & `/api/store/guest-order` — guna helper; `shipping_option` dari klien hanya diterima jika TERSEDIA (lain → 400 `SHIPPING_OPTION_UNAVAILABLE`); tanpa pilihan → formula lama. Insert cuba semula tanpa lajur bila migration belum jalan.
- Checkout: senarai "Kaedah Penghantaran" (hari sama / Pos Laju / ambil sendiri) hanya dalam mod kering; mod sejuk = toggle dua butang sedia ada. Troli & PDP papar nombor sebenar luar LK (dulu "Ikut berat").
- Admin › Shipping: 3 jadual tier (Buah segar luar LK [id dalaman `ninja_cold`] · Pos Laju Semenanjung · Pos Laju Sabah/Sarawak), suis "Dry-Goods Delivery Options", input "Packaging Allowances" (Dry 200 g · Fresh 300 g).
- Admin produk: bug kotak "Item sejuk" tak disimpan DIBETULKAN (`api/admin/products` create & update).
- Lencana POS LAJU / HARI SAMA di senarai pesanan admin; label di halaman pesanan pelanggan & berjaya; eksport ops lalai tak berubah (`?kaedah=1` tambah lajur Kaedah).
- Skrip: `scripts/is-cold-proposal.mjs` (dry-run / `--apply`), `scripts/requote-recent-orders.mjs` (regresi kos lama, baca sahaja).

## Urutan pelancaran
1. Deploy kod. Tiada kesan pelanggan (semua produk masih `is_cold=true`, suis mati).
2. Jalankan `supabase/185_dry_shipping_options.sql`.
3. Isi kadar Pos Laju sebenar (2 zon) + sahkan berat kotak (Dry 200 g, Fresh 300 g) di `/admin/shipping`. Seed hanya placeholder. NOTA: selepas 185, order buah segar luar LK dekat sempadan tier boleh naik satu tier kerana +300 g (keputusan pemilik).
4. `node scripts/is-cold-proposal.mjs` → semak → `--apply` (46 produk: 33 aktif + 13 tidak aktif; 4 set bundle tidak aktif ada varian tanpa berat).
5. Hidupkan suis "Dry-Goods Delivery Options".
6. Uji checkout `/kurma/shop` → LK (3 pilihan), JB (Pos Laju + pickup), KK (Pos Laju kadar Sabah); troli segar serupa dulu.

## Tidak disentuh
LP route, Quick Order, partner, POS, CHECK `delivery_method`, `/api/delivery/check`, `calcDeliveryFee` (fallback), promo/mata/CHIP, tier `ninja_cold`, `is_shippable`.

## Kemudian
- `poslaju_packing_grams_per_item` kalau setiap karton 5 kg perlu kotak sendiri (2 × 5 kg kini = 10.2 kg, bukan 10.4).
- LP kurma & Quick Order guna helper sama (Fasa 2).
- Sekatan Sabah/Sarawak untuk troli segar (kini diterima RM15 lalai seperti dulu) — `isEastMalaysia` sudah ada dalam sebut harga.
