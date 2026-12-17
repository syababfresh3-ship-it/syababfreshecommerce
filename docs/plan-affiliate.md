# Program Affiliate — produk-link, klik pelayan, tahan 7 hari

Status: **LIVE 23 Nov 2026** — commit `85ca09b`, migration 165 dijalankan pemilik 23 Nov 2026 (disahkan: jadual, lajur, tetapan, 5 RPC wujud).
Keputusan pemilik (23 Nov): kadar komisen ikut produk · tempoh tahan 7 hari · pautan LP ditangkap.

## Model

| Perkara | Nilai | Di mana |
|---|---|---|
| Kadar komisen | per produk, `products.affiliate_pct` (0..1) | Admin → Products → "Komisen Affiliate (%)" |
| Pautan | `?aff=KOD` pada mana-mana laluan: `/products/<slug>`, `/lp/<slug>`, `/` | `components/affiliate/affiliate-capture.tsx` (root layout) |
| Klik | direkod pelayan → `affiliate_clicks` (id klik disimpan di localStorage `sf_aff`) | `POST /api/affiliate/click` |
| Tetingkap | 30 hari dari masa klik **di pelayan** (`affiliate_window_days`) | `lib/affiliate-stamp.ts` |
| Attribution | last-click; skop produk → LP → seluruh kedai (`*`) | `lib/affiliate-attribution.ts` |
| Asas komisen | harga baris **bersih** diskaun promo/flash/mata, tanpa penghantaran (`line_subtotal`; kasar di `line_gross`) | `lib/affiliate-stamp.ts` |
| Beli sendiri | akaun sama ATAU telefon sama (guest/LP) → tidak dikira | `lib/affiliate-stamp.ts` |
| Tahan | delivered+dibayar → `credit_after = now + affiliate_hold_days` (7) | `order-delivered.ts` → RPC `affiliate_schedule_credit` |
| Kredit | cron setiap jam (`vercel.json`, minit 20) → RPC `affiliate_credit_due` (semak semula order & affiliate; void yang batal) | `/api/cron/affiliate-credit` |
| Reversal | refund/batal → RPC `affiliate_reverse_order` (credited → tolak baki; pending → batal) | admin orders & LP orders PATCH |
| Pengeluaran | RPC atomik `affiliate_request_withdrawal`; mesin keadaan `affiliate_withdrawal_set_status` | `/api/affiliate/withdraw`, `/api/admin/affiliates/withdrawals/[id]` |
| Minimum keluar | `affiliate_min_withdraw` (10) | Admin → Affiliate → Tetapan |
| WA kepada affiliate | `affiliate_notify_wa` on/off (lalai **off**) | cron kredit, bayar/tolak pengeluaran |

## Keselamatan yang ditampal (migration 165)

1. `profiles`: trigger `trg_protect_profile_cols` — ahli tak boleh ubah `is_admin`, `is_affiliate`, `affiliate_balance`, `referral_code` sendiri (nilai lama dikekalkan senyap; admin & service role bebas).
2. `affiliate_withdrawals`: polisi INSERT terbuka dibuang.
3. `affiliate_invites`: polisi SELECT umum dibuang.
4. RPC `increment_affiliate_balance`, `increment_points`, `increment_spend`: EXECUTE ditarik daripada anon/authenticated (dulu sesiapa yang log masuk boleh naikkan mata/baki sendiri via PostgREST). Semua pemanggil memang service role.
5. `affiliate_applications`: unik hanya untuk `pending` (boleh mohon semula selepas ditolak).
6. `products.affiliate_pct` check 0..1 + dihadkan di API admin.

## Fail

- Migration: `supabase/165_affiliate_hardening.sql` (idempoten; diuji 2× pada Neon dengan stub skema — T1–T9 lulus).
- Klien: `lib/affiliate-attribution.ts`, `components/affiliate/affiliate-capture.tsx` (root layout), `stores/cart.ts` (`affClick`), `checkout/page.tsx`, 3 borang LP (`lp-cart-bar`, `lp-multi-checkout`, `lp-inline-checkout` hantar `aff`).
- Pelayan: `lib/affiliate-stamp.ts`, `api/orders`, `api/store/guest-order`, `api/lp/[slug]/order` (cap attribution), `lib/order-delivered.ts` (jadual/reversal), `api/cron/affiliate-credit`, `api/affiliate/click`, `api/affiliate/withdraw`, `api/admin/affiliates/withdrawals/[id]`, `api/admin/products` (clamp).
- UI: `/affiliate` (page + `affiliate-dashboard.tsx`, Melayu, monokrom), `/admin/affiliates` (page + client), nav admin MARKETING → Affiliate.

## Langkah pemilik

1. ~~Jalankan `supabase/165_affiliate_hardening.sql`~~ — SIAP 23 Nov 2026.
2. ~~`commit dan push`~~ — SIAP (85ca09b); cron `affiliate-credit` didaftar dari `vercel.json`.
3. Set kadar pada produk yang mahu dipromosi (5 produk sudah ada kadar > 0).
4. Ujian: buka `/products/<slug>?aff=<KOD>` → semak baris `affiliate_clicks`; buat order ujian → baris `affiliate_attributions` pending; tanda delivered → `credit_after` terisi; cron/RPC kredit selepas 7 hari (untuk ujian, set `affiliate_hold_days` = 0 sementara).

## Belum / susulan

- `/jadi-affiliate` (halaman jemputan) masih gaya lama (ungu) — belum disentuh.
- Penyata bulanan / eksport untuk affiliate; notifikasi dalam app.

## Audit & pembetulan aliran kredit — 17 Dis 2026 (migration 187)

Audit penuh 17 Dis 2026: tangkapan `?aff=` (pelayan + pelayar), cron `affiliate-credit`, RLS, had kadar,
pengeluaran dan dashboard disahkan berfungsi. Data: 0 klik sejak 23 Nov (pautan belum dikongsi),
3/191 produk aktif ada kadar (5%), 1 attribution lama (reversed). Tiga lubang logik aliran kredit ditutup:

| # | Lubang | Pembetulan |
|---|--------|------------|
| 1 | Order ditanda delivered semasa belum bayar (webhook CHIP terlepas), kemudian "Mark Sebagai Paid" → hook delivered tak jalan semula → komisen kekal pending tanpa jadual | `handleOrderPaid` / `handleLpGuestPaid` (`lib/order-delivered.ts`) dipanggil dari PATCH admin orders & LP orders bila `payment_status → paid` tanpa tukar status; jalankan semula kesan delivered (idempotent, termasuk mata loyalty). Jaring kedua: RPC `affiliate_credit_due` jadualkan sendiri baris pending tanpa `credit_after` yang ordernya delivered+settled |
| 2 | Order CHIP dibatalkan automatik → pending direverse `order_cancelled`; pelanggan bayar lewat → cron reconcile hidupkan semula order → baris kekal reversed | `affiliate_schedule_credit` & sapuan cron hidupkan semula baris reversed yang **tak pernah dikredit** (`credited_at` null, sebab `order_cancelled`/`cancelled`) bila order kini delivered+settled. Sebab lain (`refunded`, `order_not_delivered`, `affiliate_inactive`) tidak dihidupkan — elak gelung |
| 3 | `payment_status = refunded` sahaja (status order tak diubah) tak tarik balik komisen yang dah credited | PATCH admin orders & LP: `payment_status → refunded` tanpa tukar status → `reverseAffiliateAttributions` + reverse mata. Jaring kedua: sapuan cron credited → reversed `order_refunded` + tolak baki bila order refunded/cancelled |

Juga: gate kredit dalam RPC kini semak **settled** (paid atau cod/bank_transfer), bukan sekadar delivered;
tempoh tahan dibaca dari `app_settings.affiliate_hold_days` dalam SQL (`affiliate_hold_days()`, lalai 7, had 0..60);
label sebab `order_refunded` di admin & dashboard ahli. Migration diuji pada Postgres tempatan (7 senario, idempoten).

Baki audit (belum dibaiki, menunggu keputusan pemilik): page mohon `/jadi-ejen` & `/jadi-affiliate` masih model
lama (kadar global 1%, "komisyen setiap order", gaya ungu); bukan-affiliate di `/affiliate` dialihkan ke loyalty;
tiada pautan program di laman; senarai admin profiles & CSV terhad 1000; `aff_at` klien pintas tetingkap 30 hari
tanpa id klik; semakan beli-sendiri ikut telefon sahaja; baki negatif tak dipaparkan; WA pemohon abaikan
`affiliate_notify_wa` + emoji; pautan jemputan guna `NEXT_PUBLIC_APP_URL`; penebusan token jemputan tak atomik;
`/admin/affiliates` terbuka kepada semua admin sedangkan kadar diset di Products (super sahaja).

## Pintu masuk, page mohon & sumber klik — 17 Dis 2026 (migration 188)

Pemilik: "perlu login khusus & page untuk monitor order dan pautan mana orang masuk?" → login berasingan TIDAK perlu
(akaun pelanggan sama; dashboard `/affiliate` sudah ada tab Pesanan/Pautan/Pengeluaran/Panduan). Yang ditambah:

- **Pintu masuk**: menu Akaun (`/profile`) tunjuk "Program Affiliate" → `/jadi-ejen` untuk bukan-affiliate (affiliate kekal
  "Dashboard Affiliate"); footer kedai (sf-shell) pautan "Program Affiliate"; `/affiliate` bukan-affiliate → `/jadi-ejen`
  (dulu `/loyalty`); tajuk header `/jadi-ejen`.
- **Page mohon `/jadi-ejen`** ditulis semula ikut model sebenar: kadar ikut produk (senarai produk berkomisen + anggaran RM seunit),
  klik sah `affiliate_window_days`, tahan `affiliate_hold_days`, keluarkan dari `affiliate_min_withdraw`; keadaan guest / mohon /
  dalam semakan / ditolak (hantar semula); gaya sama dengan dashboard (monokrom, lucide). Tidak lagi baca `affiliate_commission_pct`.
  `/jadi-affiliate` (token jemputan) digayakan semula, logik sama.
- **Sumber klik** (`supabase/188_affiliate_click_source.sql`: `affiliate_clicks.source/referrer/device`): dashboard tab Pautan ada
  pemilih "Kongsi di" (WhatsApp/Facebook/Instagram/TikTok/Telegram/X/Lain) → pautan dapat `&src=`; butang Kongsi ke WhatsApp
  tanda `src=wa`; capture hantar `src` + hos perujuk; API simpan + peranti (mobile/desktop). Kad "Dari mana klik datang" (30 hari,
  teka dari perujuk bila tiada `src`: fb/ig/tiktok/wa/tg/x/google/youtube, tiada perujuk = "Terus") + "Klik terkini" (20, sasaran ·
  saluran · peranti · masa). Kod tahan sebelum migration 188 (insert/select jatuh balik tanpa lajur baharu).
