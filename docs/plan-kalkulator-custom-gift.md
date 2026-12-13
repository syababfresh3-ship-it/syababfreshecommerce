# Kalkulator Custom Gift — `/admin/kurma/kalkulator`

**Status:** DIBINA 13 Dis 2026. Keputusan pemilik: pengguna = team sales / admin (dalaman, semua admin); skop =
custom gift box (Custom kuantiti kecil 50/100/200 + Custom pukal 500/1000/2000; 9 kurma; 100g/200g/500g) +
**mod Kiraan bebas** (pemilik 13 Dis malam: "ada yg nk custom pelik2 — kotak berbeza, kacang, dried fruit"): senarai kos
seunit sendiri seperti kiraan WhatsApp team sale; harga cadangan = minimum untuk margin sasaran dibundar naik RM0.10;
komisyen team sale medan berasingan lalai 2%.

## Kenapa

Team sales kira sebut harga custom gift box di tab Google Sheet "Kalkulator Harga Giftbox" (MASTER HARGA KURMA 2027).
Tab itu satu simulasi dikongsi; kalkulator web sedia ada (Kos & Harga, editor sebut harga) tiada diskaun, komisyen,
sticker, fi, kos tetap dan tiada penjelasan cara kira. Page ini = versi web tab itu, setiap orang simulasi sendiri
(state dalam URL, boleh kongsi pautan), dengan panel "Cara kira" bernombor hidup dan terus "Buat sebut harga".

## Sumber data

- Cache Sheet `app_settings.gift_cost_sheet` (`loadGiftCostSheet`), ditarik via POST `/api/admin/settings/gift-cost-sheet`
  (dikongsi semua admin). Page hanya hantar baris kategori Custom ke pelayar (`customRows`): Ready-made/Pouch tidak.
- Parser (`parseGiftCostSheetCsv`) kini: baca konstan sticker dari baris pembukaan tab (jual 0.50 · kos 0.11 · tampal 0.20 ·
  min 100) → `GiftCostSheet.sticker?`; `fetchGiftCostSheet` langkau kategori `/pouch/i` (12 kategori Pouch ~1,700 baris
  bukan gift box; tanpa tapis cache membengkak ~7× dan dropdown kalkulator sedia ada bercampur).
- Lajur "Pelarasan kos asal" tidak dibaca parser → enjin terbitkan `pelarasan = total_cost − Σ 5 komponen`.
- `gift-pricing.ts` (LP awam) TIDAK dipakai; ia ketinggalan untuk tier 50/100/200 berbanding Sheet — susulan berasingan.

## Formula (enjin `src/lib/gift-calc-core.ts`, ujian `scripts/test-gift-calc.mjs`)

- Mod Sheet: tier = terbesar ≤ kuantiti (kecil + pukal digabung); bawah 50 → tier 50 + amaran. Mod bebas: `ManualSpec{lines}`,
  tiada tier/katalog (`harga.katalog = null`), `cadangan = ceil10(minimumMargin)`; sticker = kos sahaja (tiada +0.50);
  butang "Kurma dari master" = RM/kg (kos kurma/unit ÷ gram) × gram. URL: `mode=bebas&li=Label~RM|Label~RM`.
- Diguna per komponen = kos baharu ?? master; kurma = RM/kg × gram/1000 jika diisi; sticker = kos + tampal bila sticker.
- `kosSeunit = Σ diguna`; `C = kosSeunit × qty + kosTetap(design + penghantaran + operasi)`.
- `cadangan = katalog (+ caj sticker/unit)`; `jual = manual ?? cadangan`; `selepasDiskaun = r2(jual × (1 − d))`.
- `S = r2(selepasDiskaun × qty)`; `komisyen ejen = r2(S × k)`; `komisyen team sale = r2(S × ks)` (lalai 2%, pemilik 13 Dis);
  `fi = r2(S × f)`; `T = S + cajDelivery`; `baki = T − C − komisyen − komisyenSale − fi`; `margin = baki ÷ T`; cukup jika ≥ sasaran.
- Minimum/kotak untuk margin m: `S_min = (C − D(1−m)) ÷ (1 − k − ks − f − m)`; `P_min = ceil2(S_min ÷ ((1−d) × qty))`,
  disahkan semula & naik 0.01 jika pembundaran kurang. Contoh Sheet (Libya 100g × 1000, kos 1.90, harga 4.00, m 20%)
  → S 4000, C 1900, baki 2100, margin 52.5%, minimum 2.38 — padan.
- Andaian: sticker bawah minimum kekal kos rata seunit (seperti Sheet) + amaran.

## Fail

- Baharu: `src/lib/gift-calc-core.ts`, `scripts/test-gift-calc.mjs`, `src/app/admin/kurma/kalkulator/{page,kalkulator-client}.tsx`.
- Disentuh (additive): `admin-sidebar.tsx` (item "Kalkulator Gift", ikon Sigma), `quotation-editor.tsx` (pra-isi dari
  `sessionStorage['quotation-handoff']`, baca sekali), `lib/quotation.ts` (`QUOTATION_HANDOFF_KEY`),
  `lib/gift-cost-sheet.ts` + `gift-cost-sheet-server.ts` (sticker + tapis pouch).
- Tidak disentuh: `gift-price-calculator.tsx`, `gift-cost.ts`, `gift-pricing.ts`, `admin-access.ts`, route API.

## Selepas deploy

1. Tekan **Tarik dari Sheet** sekali (cache 21 Nov 2026 belum ada 500g kecil untuk 8 kurma; lencana sticker "lalai" → "dari Sheet").
2. Banding 2–3 senario dengan tab Sheet. Beza ≤ 0.01 pada "Minimum untuk margin" boleh diterima (pembundaran).
3. Pilihan: had super-admin = tambah `/admin/kurma/kalkulator` ke `SUPER_ONLY_PAGE_PREFIXES`.
