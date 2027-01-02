# 🌴 Papan Pencapaian SEO / AEO / GEO — SyababFresh KURMA
> Fail ini "save file" kita. Task berjadual baca ini setiap pagi untuk tahu setakat mana kita.
> Bila sesuatu disiapkan, tick kotaknya, tambah mata, kemas kini streak, dan commit.
> **Reset 18 Okt 2026** — fokus bertukar dari "buah online" ke KURMA atas arahan pemilik.
> Aset "buah online" (pillar, artikel, schema) KEKAL dalam kod — jangan buang, bina kurma di atasnya.

## 🏆 SASARAN AKHIR (Boss Level)
**"kurma online" DAN "gift kurma" muncul di PAGE 1 (Top 10) Google Malaysia SEBELUM Ramadan 2027.**
- Ramadan 2027 dijangka bermula ±8 Feb 2027 → **deadline kerja besar: akhir Januari 2027.**
- Ukur guna Google Search Console, Domain property `syababfresh.my` (Performance → Queries → Average position ≤ 10).
- Strategi tangga: menang long-tail dulu → naik "beli kurma online" / "kedai kurma online" → akhirnya "kurma online" + "gift kurma".
- URL sasaran kurma: subdomain **kurma.syababfresh.my** (canonical; pautan dari shop.syababfresh.my = "backlink" dalaman).

## 📊 Skor Semasa
- **Mata:** 1270
- **Level:** 4 — Juara Carian 🏆 *(naik 4 Nov 2026)*
- **Streak:** 1 hari *(putus 28 Okt–1 Nov; sambung 2–5 Nov = 4 hari; putus 6–7 Nov → reset 0; 8 Nov = 1; putus 9 Nov → reset 0; mula semula 10 Nov = 1; putus 11–16 Nov → reset 0; 17 Nov = 1; putus 18–25 Nov → reset 0; 26 Nov = 1; putus 27 Nov–1 Jan → reset 0; 2 Jan = 1 — rekod jujur)*
- **Pencapaian dibuka:** 14 / 20
- **Kemaskini terakhir:** 2 Jan 2027

> Level: 0–200 mata = Lv1 Baru Bermula · 201–500 = Lv2 Membina · 501–1000 = Lv3 Naik Carta · 1001+ = Lv4 Juara Carian
> Nota skor: 720 mata dibawa dari papan "buah online" (sejarah penuh dalam Log Harian di bawah) + 30 (A5 GSC) + 80 (D1 Merchant Center), kedua-dua 2 Nov + 40 (B3) + 40 (A4) + 30 (C5) + 60 (C1), keempat-empat 3 Nov + 60 (C2) + 40 (C4) + 30 (B4), ketiga-tiga 4 Nov + 60 (C3) 5 Nov + 10 bonus luar senarai (feed MC kategori Google) 10 Nov + 20 bonus luar senarai (pautan funnel kurma → artikel) 17 Nov + 20 bonus luar senarai (pautan kontekstual kategori kurma → artikel & funnel) 26 Nov + 20 bonus luar senarai (pautan dalaman → /ready-made) 2 Jan + 10 bonus luar senarai (harga & gred artikel dipadankan dengan kedai) 2 Jan. **Trek A SIAP 5/5. Trek C SIAP 5/5. NAIK LEVEL 4 🏆 pada 4 Nov (1060 mata), kini 1270.** Seterusnya: B2 (sahkan produk gift set DB dengan pemilik), D2–D3 manual pemilik, Trek E ukur via GSC.

## 📅 Fasa Runway Ramadan 2027
| Fasa | Tempoh | Fokus |
|---|---|---|
| 1 · Asas Kurma | Okt–Nov | Trek A siap, funnel gift ber-schema |
| 2 · Kandungan | Nov–Dis | Trek C — artikel ditulis Nov/Dis inilah yang ranking menjelang Ramadan (indexing 4–8 minggu) |
| 3 · Tolakan | Jan | Trek D penuh + pautan/pembaikan akhir; deadline akhir Jan |
| 4 · Musim | Feb–Mac | STOP SEO besar — konversi, stok, kandungan ringan sahaja |

---

## ✅ GARIS PERMULAAN (siap sebelum reset 18 Okt — tiada mata, ini bukan pencapaian baharu)
- Asas teknikal penuh kedai utama: robots, sitemap dinamik (120+ URL), canonical, OG, JSON-LD 8 jenis, 94 description produk, 24 page kategori, pillar /buah-online, 8 artikel (2 kurma: `jenis-kurma-malaysia`, `panduan-kurma-ajwa`), llms.txt, GSC + GBP aktif
- Funnel kurma sedia wujud: `/kurma` (gift landing + FAQPage), `/kurma/shop` (kedai kering: Ajwa, Safawi, Medjoul, Mariami, Sukkari, serunding, buah kering, kismis, kacang + ItemList), `/kurma/korporat`, `/kurma/borong`, `/kurma/portfolio`, sitemap kurma sendiri
- Kategori DB jenis kurma: `kurma-ajwa`, `kurma-safawi`, `kurma-medjoul`, `kurma-mariami`, `kurma-sukkari` → page `/kategori/[slug]`
- Feed Merchant Center `/merchant-feed.xml` — kod siap DAN sudah didaftar di MC sebagai feed File (URL) "PRODUCTS SOURCE 4", fetch harian (rupanya aktif sebelum reset; direkod rasmi sebagai D1 pada 2 Nov)

---

## 🅰️ TREK A — ASAS KURMA (5 pencapaian)
- [x] **A1 · Frasa "kurma online" dalam metadata root** — `src/app/layout.tsx` (description + OG + Twitter) (+10) ✔ 23 Okt (7d084c3)
- [x] **A2 · llms.txt kluster kurma** — 3 Key pages (/kurma/shop · /kurma · /kurma/korporat) + ayat pengenalan sebut kurma/gift box (+20) ✔ 27 Okt (490b8a5)
- [x] **A3 · Pautan dalaman kedai utama → kurma** — homepage, /buah-online, 2 artikel kurma, footer; semua via `kurmaPath()` (+40) ✔ 27 Okt (3ef8f69)
- [x] **A4 · FAQ + FAQPage schema pada /kurma/shop** — 6 soalan pembeli (beza 5 jenis, tempoh pos, simpanan, gift → /kurma, Ramadan 2027, borong → /kurma/borong) dipapar dalam UI + `faqPageSchema`; data `SHOP_FAQ` di lib/kurma-shop.ts (+40) ✔ 3 Nov (ba9bbf6) — **Trek A SIAP**
- [x] **A5 · GSC Domain property `syababfresh.my` + submit sitemap kurma** — kurma.syababfresh.my kini dijejak; sitemap kurma Success, 5 pages discovered (+30) ✔ 2 Nov (manual pemilik)

## 🅱️ TREK B — GIFT / HAMPER KURMA (4 pencapaian)
- [x] **B1 · JSON-LD funnel gift** — BreadcrumbList /kurma, /korporat, /borong (URL ikut subdomain via `kurmaAbs`) + Service "Gift Box Kurma Custom" RM4.50–RM27/kotak min 50 (+40) ✔ 23 Okt (76b09c4)
- [ ] **B2 · Produk gift set dalam kedai / feed** — produk gift set yang pemilik sedang bina masuk DB & papar di storefront/feed (status DB — sahkan dengan pemilik, jangan anggap dari kod) (+40)
  - *Semakan 2 Jan 2027 (belum tick, tunggu pemilik sahkan):* page `kurma.syababfresh.my/ready-made` hidup dengan 40 produk aktif dalam kategori `gift-box` (DB & page sepadan); item `Gift Box Kurma …` dan `The Royal`/`Sultan` sudah muncul dalam `/merchant-feed.xml` sebagai "Food Gift Baskets". Status kelulusan dalam Merchant Center belum disemak.
- [x] **B3 · Frasa tepat "gift kurma" dalam H1/metadata funnel gift** — frasa literal "gift kurma" & "hamper kurma" kini dalam metaDesc + sub hero /kurma (varian default), metaDesc /kurma/ramadan ("gift kurma Raya & hamper kurma Ramadan") dan KORPORAT_META.description ("hamper kurma korporat"); H1 & metaTitle tidak diubah (+40) ✔ 3 Nov (383ab63)
- [x] **B4 · Portfolio gift ber-schema** — /kurma/portfolio kini ada BreadcrumbList (corak B1, URL kurmaAbs) + CollectionPage → ImageGallery → 73 ImageObject (contentUrl Supabase, thumbnailUrl derivatif 400px, name/caption berkata-kunci, representativeOfPage pada foto pertama; helper `imageGallerySchema` di seo/json-ld.tsx); alt grid PhotoGallery dari generik "Gift box kurma N" → 6 varian berpusing via `giftPhotoAlt()` di lib/gift.ts ("Gift box kurma custom korporat", "Hamper kurma untuk cenderahati", "Kotak hadiah kurma dengan jenama syarikat", …) — alt = name ImageObject; UI/reka bentuk tak diubah. Review schema TIDAK ditambah (testimoni gift-copy masih placeholder — tambah bila ada ulasan sebenar) (+30) ✔ 4 Nov (904552b)

## 🅲 TREK C — KANDUNGAN (5 pencapaian)
- [x] **C1 · Artikel "Panduan Gift Kurma & Hamper Kurma Korporat"** — `/panduan/panduan-gift-kurma-hamper-korporat` (~1,100 patah, 7 seksyen + 7 FAQ, Article + FAQPage schema auto); 4 frasa sasaran dalam title/description/subheading; harga dari sheet gift-pricing (RM4.50–RM27, min 50, deposit 50%, ~2 minggu, design & finishing percuma); paut /kurma, /kurma/#kira, /kurma/korporat, /kurma/shop, /kurma/portfolio + artikel jenis-kurma & kurma-ajwa; renderer artikel kini hantar pautan /kurma* melalui `kurmaPath` (terus ke subdomain); sitemap auto; llms.txt 8→9 artikel (+60) ✔ 3 Nov (0628b8a)
- [x] **C2 · Artikel "Kurma Medjool vs Ajwa: Mana Satu Untuk Anda?"** — `/panduan/kurma-medjool-vs-ajwa` (~1,250 patah badan, 8 seksyen + 6 FAQ, Article + FAQPage schema auto); 3 frasa sasaran ("kurma medjool online", "kurma ajwa online malaysia", "beli kurma online") dalam description + subheading; asal (Madinah vs Lembah Jordan/Palestin), saiz/tekstur/manis, harga sebenar ikut gred dari DB kedai (Ajwa RM12/100g Medium → RM89/kg Super Jumbo; Medjoul Palestin RM79–RM99/kg), harian vs tetamu vs hadiah, cara simpan; paut /kategori/kurma-medjoul, /kategori/kurma-ajwa, /kurma/shop, /kurma (gift) + artikel jenis-kurma & kurma-ajwa; sitemap & senarai /panduan auto; llms.txt 9→10 artikel (+60) ✔ 4 Nov (05fc234) — **NAIK LEVEL 4**
- [x] **C3 · Artikel "Bila Patut Order Kurma untuk Ramadan 2027? (Timeline Lengkap)"** — `/panduan/bila-order-kurma-ramadan-2027` (~1,070 patah badan, 7 seksyen + 6 FAQ, Article + FAQPage schema auto); 3 frasa sasaran ("beli kurma online" · "gift kurma" · "hamper kurma korporat") dalam description & badan; timeline undur Nov–Dis / awal–pertengahan Jan / akhir Jan (last call kurier) / Feb (24j Lembah Klang, COD kawasan tertentu, ambil sendiri Bangi); gift: design + deposit 50% sebelum 1 Feb 2027, lead time ~2 minggu (fakta GIFT_FAQ, tiada angka baharu); borong vs runcit (karton 3–5kg); jenis kurma ringkas; simpanan hingga Syawal; 7 pautan dalaman (/kurma/shop, /kurma, /kurma/korporat, /kurma/borong, 2 artikel kurma + artikel gift C1); llms.txt 10→11 artikel; 3 pautan balik ke artikel ini dari C1 (ayat deadline 1 Feb), C2 (seksyen beli kurma online) & jenis-kurma-malaysia (seksyen Ajwa), anchor berbeza — **TREK C SIAP 5/5** (+60) ✔ 5 Nov (d0fe660)
- [x] **C4 · Pautan dua hala artikel kurma ↔ funnel** — semua 4 artikel kurma paut /kurma/shop & /kurma (anchor: "beli kurma online" · "kedai kurma online kami" · "hamper/gift kurma" · "gift box kurma custom" · "Custom Gift Box"); artikel lama paut artikel baharu: jenis-kurma-malaysia → gift ("panduan gift kurma & hamper korporat") + C2 ("Medjool vs Ajwa"); panduan-kurma-ajwa → gift ("hamper kurma korporat") + C2 ("perbandingan Medjool vs Ajwa"); C2 → gift ("panduan gift kurma & hamper kurma korporat"); gift sudah paut 2 artikel lama (tak diubah). Semua via renderer [slug]/page.tsx (kurmaPath untuk /kurma*) (+40) ✔ 4 Nov (6dcb9e1)
- [x] **C5 · FAQ Ramadan pada funnel gift** — GIFT_FAQ kini 9 soalan: +"Bila patut tempah gift kurma untuk Ramadan 2027?" (Ramadan ±8 Feb 2027, sahkan design & deposit sebelum 1 Feb, lead time ~2 minggu) + "Perlu bayar deposit? Berapa?" (50% ikut `DEFAULT_DEPOSIT_PCT`); kuantiti minimum & ~2 minggu sedia ada; auto masuk FAQPage /kurma, /kurma/ramadan & /kurma/korporat (soalan deposit pendua di korporat dibuang) (+30) ✔ 3 Nov (fdfe7f1)

## 🅳 TREK D — JUALAN SEGERA (3 pencapaian — MANUAL pemilik)
- [x] **D1 · Merchant Center** — feed File (URL) "PRODUCTS SOURCE 4" aktif di MC: 310 produk, fetch harian (kemas kini terakhir 2 Nov 00:00), 308 approved, 212 klik/28 hari; produk kurma muncul percuma di tab Shopping; sumber Content API lama (36 produk gla_ dari plugin WooCommerce, termasuk produk sampel & domain tak padan) dipadam 2 Nov (+80) ✔ 2 Nov (disahkan pemilik — feed sudah aktif, pembersihan sumber lama kerja 2 Nov)
- [ ] **D2 · Google Business Profile** — tambah produk kurma/gift box + 1 post kurma di GBP (+40)
- [ ] **D3 · Saluran segera ketiga** — katalog WhatsApp Business kurma ATAU feed produk ke Meta/TikTok shop (+30)

## 🅴 TREK E — RANKING (3 pencapaian — ukur via GSC Domain property)
- [ ] **E1 🌱 · 5 terma kurma long-tail dapat impressions** ("kurma ajwa online malaysia", "kurma medjool online", "gift kurma raya", "hamper kurma korporat", "beli kurma online") (+50)
- [ ] **E2 🥉 · Top 10 untuk 3 terma long-tail kurma** (+150)
- [ ] **E3 🏆 · "kurma online" + "gift kurma" PAGE 1 / Top 10 — BOSS LEVEL** (+500)

---

## 🪜 Tangga Kata Kunci Sasaran
1. "kurma ajwa online malaysia" · "kurma medjool online" · "gift kurma raya" · "hamper kurma korporat" *(mudah — mula sini)*
2. "beli kurma online" · "kedai kurma online" *(sederhana)*
3. **"kurma online" + "gift kurma"** *(sasaran akhir — sebelum Ramadan 2027)*

## 🔥 Streak & Log Harian
> Setiap hari ada penambahbaikan di-commit = streak +1. Terlepas sehari = streak reset ke 0.
> Format: `Tarikh — apa disiapkan — mata — streak`

| Tarikh | Disiapkan | Mata | Streak |
|--------|-----------|------|--------|
| 21 Jul 2026 | BreadcrumbList produk · H1 homepage · H1 katalog · pautan panduan dari homepage | +140 | 1 |
| 21 Jul 2026 | 2 artikel panduan baharu (jenis kurma Malaysia · panduan kurma Ajwa) | +60 | 1 |
| 21 Jul 2026 | Pautan dalaman artikel → page kategori (11 pautan) | +0 | 1 |
| 21 Jul 2026 | FAQ + FAQPage schema pada katalog — **naik Level 2** | +40 | 1 |
| 21 Jul 2026 | Halaman kluster /buah-online (pillar page) | +80 | 1 |
| 21 Jul 2026 | 2 artikel panduan lagi (anggur import · cara simpan buah) — 8 artikel | +60 | 1 |
| 22 Jul 2026 | Core Web Vitals diaudit (homepage LCP 1.7s · /products 2.1s) — lulus | +50 | 2 |
| 22 Jul 2026 | Pautan dua hala kluster buah-online (4 artikel + indeks → pillar) | +40 | 2 |
| 23 Jul 2026 | Footer 4-lajur (nama syarikat + SSM) · halaman refund & privasi · email kontak — E-E-A-T/trust | +0 | — |
| 27 Jul 2026 | FAQ + FAQPage pillar /buah-online (+40) · varian Klang Valley (+30) — **naik Level 3** | +70 | 1 |
| 27 Jul 2026 | Pautan produk → panduan (94 page, +40) · llms.txt kemas kini kluster (+20) | +60 | 1 |
| 13 Ogos 2026 | Frasa tepat "buah online" dalam metadata homepage — bonus luar senarai | +10 | 1 |
| 23 Okt 2026 | **A1** Frasa "kurma online" dalam metadata root (7d084c3) | +10 | 1 |
| 23 Okt 2026 | **B1** JSON-LD funnel gift — Breadcrumb + Service gift box (76b09c4) | +40 | 1 |
| 27 Okt 2026 | **A2** llms.txt kluster kurma (490b8a5) | +20 | 1 |
| 27 Okt 2026 | **A3** Pautan dalaman kedai utama → kurma (3ef8f69) | +40 | 1 |
| 2 Nov 2026 | **A5** GSC Domain property syababfresh.my + submit sitemap kurma (manual pemilik) · papan KURMA menggantikan papan buah-online | +30 | 1 |
| 2 Nov 2026 | **D1** Merchant Center rupanya sudah aktif — feed "PRODUCTS SOURCE 4", 310 produk, 308 approved, 212 klik/28 hari; sumber Content API lama (36 produk gla_ WooCommerce) dipadam (disahkan pemilik) | +80 | 1 |
| 3 Nov 2026 | **B3** Frasa literal "gift kurma" & "hamper kurma" dalam metaDesc + sub hero /kurma, metaDesc /kurma/ramadan, description /kurma/korporat (gift-copy.ts · korporat-copy.ts) (383ab63) | +40 | 2 |
| 3 Nov 2026 | **A4** FAQ 6 soalan + FAQPage JSON-LD pada /kurma/shop (SHOP_FAQ, pautan ke /kurma & /kurma/borong) — **Trek A SIAP 5/5** (ba9bbf6) | +40 | 2 |
| 3 Nov 2026 | **C5** FAQ Ramadan pada funnel gift — 2 soalan musim (timeline tempah Ramadan 2027 · deposit 50%) dalam GIFT_FAQ → FAQPage /kurma, /ramadan, /korporat (fdfe7f1) | +30 | 2 |
| 3 Nov 2026 | **C1** Artikel panduan gift kurma & hamper kurma korporat (/panduan/panduan-gift-kurma-hamper-korporat) — harga sheet sebenar, timeline Ramadan/Raya 2027, pautan ke funnel kurma via kurmaPath — **1000 mata** (0628b8a) | +60 | 2 |
| 4 Nov 2026 | **C2** Artikel "Kurma Medjool vs Ajwa: Mana Satu Untuk Anda?" (/panduan/kurma-medjool-vs-ajwa) — asal, saiz/tekstur/manis, harga ikut gred dari DB, harian/tetamu/hadiah, simpanan; 6 pautan dalaman ke kategori, /kurma/shop, /kurma & 2 artikel kurma; llms.txt 9→10 — **1060 mata · NAIK LEVEL 4 🏆** (05fc234) | +60 | 3 |
| 4 Nov 2026 | **C4** Pautan dua hala artikel kurma ↔ funnel — 5 pautan kontekstual baharu dalam artikel.ts (jenis-kurma & panduan-ajwa → artikel gift + C2; C2 → artikel gift); semua 4 artikel kurma kini paut /kurma/shop & /kurma — **1100 mata** (6dcb9e1) | +40 | 3 |
| 4 Nov 2026 | **B4** Portfolio gift ber-schema — /kurma/portfolio: BreadcrumbList + CollectionPage/ImageGallery dengan 73 ImageObject (name/caption berkata-kunci) + alt grid 6 varian berpusing (lib/gift.ts giftPhotoAlt, seo/json-ld.tsx imageGallerySchema); UI tak diubah — **1130 mata** | +30 | 3 |
| 5 Nov 2026 | **C3** Artikel "Bila Patut Order Kurma untuk Ramadan 2027? (Timeline Lengkap)" (/panduan/bila-order-kurma-ramadan-2027) — timeline undur Nov→Feb, gift deadline 1 Feb 2027, borong vs runcit, jenis kurma, simpanan hingga Syawal; 7 pautan dalaman; llms.txt 11 artikel — **Trek C SIAP 5/5 · 1190 mata** | +60 | 4 |
| 8 Nov 2026 | Housekeeping papan — hash C3 (d0fe660) diisi; streak 4 putus 6–7 Nov → reset ke 0, commit ini jadi streak 1. Deploy production disahkan: /panduan/bila-order-kurma-ramadan-2027 HTTP 200, pautan balik & sitemap live | +0 | 1 |
| 10 Nov 2026 | Feed MC: google_product_category ikut kategori (Dried Fruits + Food Gift Baskets) — merchant-feed.xml join `categories(slug)`; 25 produk aktif `kurma-*` → "… Fruits & Vegetables > Dried Fruits", `kurma-muda-segar` (2) & buah segar kekal, `kurma-set-bundle`/`gift-box*` → "Food, Beverages & Tobacco > Food Gift Baskets" (sedia untuk B2). Bonus luar senarai (preseden 13 Ogos); streak putus 9 Nov → reset, commit ini streak 1 — **1200 mata** | +10 | 1 |
| 17 Nov 2026 | Pautan funnel kurma → artikel (bonus luar senarai) — GIFT_FAQ dapat medan `link` (corak ShopFaq) + render pautan dalam FAQ gift-landing: soalan Ramadan 2027 → /panduan/bila-order-kurma-ramadan-2027, soalan "Harga sudah termasuk kurma?" → /panduan/panduan-gift-kurma-hamper-korporat; SHOP_FAQ (/kurma/shop): soalan Ramadan → /panduan/bila-order-kurma-ramadan-2027, soalan simpan kurma (Medjoul/Ajwa) → /panduan/kurma-medjool-vs-ajwa (soalan "Apa beza…" kekal ke jenis-kurma-malaysia). Teks jawapan & FAQPage schema tak berubah. Streak putus 11–16 Nov → reset, commit ini streak 1 — **1220 mata** | +20 | 1 |
| 26 Nov 2026 | Pautan kontekstual kategori kurma → artikel & funnel (bonus luar senarai) — `/kategori/[slug]` dapat blok "Baca juga" di bawah intro, HANYA slug `kurma`/`kurma-*`: kurma-ajwa → panduan-kurma-ajwa + kurma-medjool-vs-ajwa; kurma-medjoul → kurma-medjool-vs-ajwa + jenis-kurma-malaysia; kurma-safawi/mariami/sukkari → jenis-kurma-malaysia + bila-order-kurma-ramadan-2027; semua kategori kurma + 1 pautan kedai kurma (/kurma/shop via kurmaPath → subdomain) + 1 gift landing (/kurma, anchor "gift box kurma custom"). Anchor berkata kunci; slug artikel disemak terhadap ARTIKEL; UI lain & kategori bukan kurma tak disentuh. Streak putus 18–25 Nov → reset, commit ini streak 1 — **1240 mata** | +20 | 1 |
| 10–14 Dis 2026 | *(direkod lewat pada 2 Jan)* Gift Box Ready Made: seksyen & menu di /kurma/shop + skrip setup produk (734c46f, 10 Dis) → satu produk per jenis × saiz dengan tier kuantiti (a61d73f, 11 Dis) → page sendiri `/kurma/ready-made` (cb2100d, 14 Dis): metadata, H1, BreadcrumbList + ItemList + FAQPage, sitemap kurma, nav & footer, teaser di /kurma/shop, alihan pautan lama #gift-box. Berkait B2 (mata ikut B2 bila pemilik sahkan) | +0 | — |
| 2 Jan 2027 | Pautan dalaman → /ready-made (bonus luar senarai) — 5 artikel kurma (gift hamper korporat · bila order Ramadan · jenis kurma · kurma Ajwa · Medjool vs Ajwa), GIFT_FAQ soalan kuantiti minimum, footer kedai, `/kategori/kurma*` dan `/kategori/gift-box`; semua via kurmaPath, anchor berbeza. llms.txt: entri Ready Made + harga custom RM4.50 → RM4.90 (sheet 2027). /ready-made: kumpulan "The Royal & Sultan" (dulu jatuh ke "Lain-lain" selepas nama produk ditukar), frasa "gift kurma" dalam meta description & intro, FAQ dikemas kini. Streak putus 27 Nov–1 Jan → reset, commit ini streak 1 — **1260 mata** (a3bf7d0) | +20 | 1 |
| 2 Jan 2027 | Harga & gred dalam 4 artikel kurma dipadankan dengan kedai (bonus luar senarai) — Medjool vs Ajwa: harga Nov 2026 (Ajwa Large RM72 · Jumbo RM83 · VIP RM99; Medjool Large/Jumbo/Super Jumbo) → harga semasa Ajwa RM39–RM69/kg & Medjool Mix Large–Jumbo RM79/kg, +1 FAQ "Berapa harga kurma Ajwa dan Medjool sekilo?" (masuk FAQPage). Gred "Medium", pek 300g & Medjool 100g yang tidak dijual lagi dibuang dari jenis-kurma-malaysia, panduan-kurma-ajwa (tajuk ikut nama gred kedai) & bila-order-kurma-ramadan-2027. Belum dibetulkan: teks kategori di DB (`kurma-ajwa`, `kurma-safawi`, `kurma-medjoul`) masih sebut gred lama — perlu keputusan pemilik. Kerja kedua hari ini, streak kekal 1 — **1270 mata** (3eeb11a) | +10 | 1 |

---

### Cara guna (untuk Claude Code)
Bila anda siapkan mana-mana item di atas:
1. Tukar `[ ]` kepada `[x]` pada item tu, tambah tarikh & hash commit.
2. Tambah mata ke "Skor Semasa", kemas kini "Pencapaian dibuka" & Level jika lepas ambang.
3. Streak +1 (kalau ini penambahbaikan pertama hari ini), kemas kini tarikh.
4. Tambah satu baris dalam jadual Log Harian.
5. Commit: `chore(seo): unlock [kod item] [nama pencapaian] +[mata] mata`
Trek D ialah kerja manual pemilik — tick hanya bila pemilik sahkan siap.
Trek E diukur di GSC sahaja — tick hanya bila pemilik tunjuk data GSC.
