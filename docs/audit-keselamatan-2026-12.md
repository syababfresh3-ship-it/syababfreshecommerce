# Audit Keselamatan shop.syababfresh.my — 20 Dis 2026

Kaedah: 4 semakan kod statik (kebenaran API & IDOR, pembayaran & penyalahgunaan, XSS/muat naik/SSRF/redirect, RLS & fungsi DB) + ujian langsung ke production yang tidak menulis data (header, imbasan kunci anon ke 126 jadual, GET tanpa log masuk ke 173 laluan admin, senarai storan, akaun probe sementara yang menulis nilai sama lalu dipadam). Dapatan bertanda **[LIVE]** disahkan di production; **[KOD]** disahkan dalam kod; selebihnya dari semakan statik.

## KRITIKAL — boleh dieksploitasi sekarang
1. **Pelanggan ubah mata loyalty sendiri → pesanan percuma [LIVE].** Polisi `profiles: user can update own` (003_rls.sql:66) hanya kunci `is_admin`; trigger 190 tidak lindungi `total_points`, `total_spend`, `tier_id`, `phone`, `aff_*`. `PATCH /rest/v1/profiles {total_points:99999999}` → checkout guna mata → RM0 (kedai, LP, POS). Fix: tambah lajur ke `trg_fn_protect_profile_cols` atau column-level GRANT UPDATE.
2. **Pelanggan insert `orders`/`order_items` terus melalui PostgREST [LIVE].** Polisi 003_rls.sql:88 & :106 tak pernah dibuang (122 buang UPDATE sahaja). Order `payment_status='paid'` muncul di admin; tambah item harga 0 ke order sebenar; order `delivering` lama → auto-deliver beri mata. Fix: drop kedua-dua polisi (app sudah guna service role).
3. **XSS dalam tetingkap cetak admin [KOD].** `admin/lalamove-grouping/grouping-client.tsx:374-389`, `admin/shipping/exports/exports-client.tsx:300-370,490-502` tulis nama/telefon/alamat/nota pelanggan terus ke `document.write`. Nama pesanan `<img onerror=...>` → skrip lari dengan sesi admin/super admin masa staf cetak AWB. Kuki sesi Supabase `httpOnly:false` + tiada CSP script-src. Fix: escape (`esc()` dari zeptomail.ts) atau `textContent`.
4. **Fail pelanggan boleh disenaraikan awam [LIVE].** Bucket `brand-assets` (031:23-25 SELECT untuk semua): kunci anon senaraikan `wa-media/` (1000+ media WhatsApp pelanggan), `support/`, `refunds/`, `gift-uploads/`. Fix: drop polisi SELECT (URL awam tetap berfungsi); pindah media pelanggan ke bucket peribadi + signed URL.

## TINGGI
5. **PII pesanan dikumpul ikut nombor berturutan [KOD].** `/checkout/berjaya?pesanan=`, `/lp/[slug]/berjaya?pesanan=` (cari ikut `order_number` sahaja, nombor `LP-YYYYMMDD-NNNN`) papar nama, telefon, item; UUID bocor → `/invois/[id]` papar alamat. Juga makan penanda pixel Purchase. `/api/store/track-orders` beri UUID ikut telefon tanpa OTP. Fix: token HMAC/UUID, sorok telefon, `/invois` perlu token.
6. **Telefon profil tak disahkan tapi dipercayai [KOD].** Tukar telefon → nampak pesanan LP orang lain (`orders/page.tsx:43-66`), trigger `loyalty_claim_pending_fn` (169) tuntut mata POS pending orang lain, `auth/callback` kreditkan pesanan LP mereka. Fix: tukar telefon melalui OTP, `phone_verified_at`.
7. **Mata & voucher sekali guna boleh diguna berulang [KOD].** Mata ditolak lewat (finalize dicetus pelayar `checkout/page.tsx:846`; skip = tak pernah ditolak) dan tidak ditempah atomik; `max_uses` disemak masa order, `increment_promo_uses` tanpa syarat. Fix: tempah atomik semasa order dibuat; finalize di pelayan.
8. **Admin biasa boleh lari JavaScript di semua page termasuk /admin [KOD].** `/api/admin/settings` terima sebarang kunci (kecuali `affiliate_*`); `meta_pixel_id`/`gtm_id`/`google_ads_id` diselit mentah ke skrip (`pixel-scripts.tsx`), skrip juga di /admin; HTML LP boleh diedit admin biasa & dijalankan (`LpHtmlScripts`). `settings/pos` (QR DuitNow di invois awam) hanya `requireAdmin`. Fix: allowlist kunci + validasi format, pixel tiada di /admin, LP & settings/pos super-only.
9. **RPC `queue_wa_report` boleh dipanggil pelanggan [statik].** 163:50-51 grant ke authenticated, tiada semakan admin → mesej sebarang ke grup WhatsApp staf. Fix: revoke dari authenticated (tugasan berjadual guna postgres).
10. **Ahli bayar online dicaj harga penuh [LIVE data].** `/api/checkout/chip` & `/api/pay/[id]` bina amaun dari `order_items` + penghantaran, abaikan `discount`/`points_discount`. 73 pesanan dibayar terjejas, RM355.64 terlebih caj (39 / RM190.75 sejak 1 Sep 2026). Fix: satu baris = `orders.total`; pertimbang pulangan kepada pelanggan.

## SEDERHANA
- Open redirect: `/login?redirect=`, `/daftar`, `/auth/callback?next=` (`/\evil.com` lepas).
- Promo awam boleh disenaraikan (182:11-13); baucar refund `RF-` tiada `user_id` (kini 0 aktif); kupon affiliate turut tersenarai.
- `product_reviews`: `phone_norm`/`guest_name`/`order_ref` dibaca awam (kini 0 ada telefon); sesiapa boleh tulis ulasan "pembeli disahkan".
- Kaedah bayaran dimatikan tidak dikuatkuasa di pelayan (`bank_transfer` off tapi diterima); COD tetamu kedai tiada kelulusan; stok dikunci oleh pesanan bank/COD tak dibayar yang tak luput.
- Produk tersembunyi (`*-bangi`, `show_in_storefront=false`) boleh dibeli di kedai pada harga promo; LP terima produk luar LP + diskaun flash/free shipping.
- Gift: `?kind=balance` bayar baki sahaja → paid penuh; `deposit_pct` dipilih klien.
- Pengesahan bayaran tidak semak amaun & rujukan pembelian CHIP.
- OTP: tiada CAPTCHA; fallback ke gateway tidak rasmi (risiko ban); `/api/support/identify` tiada had IP; kaunter cubaan tak atomik.
- SSRF: `/api/whatsapp/send` (imageUrl/documentUrl → gateway VPS ikut redirect), `/api/lp-og/[slug]`, PDF sebut harga.
- Muat naik: `/api/admin/media` pilih bucket bebas (termasuk `partner-slips`), SVG dibenarkan; `/api/kurma/upload` awam boleh dijadikan hosting.
- CSRF bergantung SameSite=Lax sahaja; subdomain adik-beradik (kurma, pos, manage, wa) boleh POST.
- Semua 23 cron gagal-terbuka jika `CRON_SECRET` hilang; perbandingan bukan masa-tetap.
- RLS admin di DB tak bezakan super admin (admin biasa ubah harga/POS staff via PostgREST); `isSuperOnlyApi` tiada pemanggil (penguatkuasaan per laluan).
- `cancel_order` RPC (authenticated) langkau pemulihan stok.

## RENDAH
JSON-LD tidak escape `<`; push subscribe terima sebarang endpoint; rahsia Lalamove dalam query string; CSV/xlsx formula injection; `product_stock` view tanpa `security_invoker`; fungsi definer tanpa `search_path` (`is_admin`); three.js tanpa SRI; `xlsx` 0.18.5 terdedah (tiada pembetulan npm); npm audit: 4 high (source-map-js, ws, xlsx, zod) + 1 moderate; HSTS tanpa includeSubDomains (disengajakan); referral 50 mata boleh dituntut akaun lama; welcome voucher boleh di-farm; `notify-order` tiada had.

## Yang kukuh
297/299 method API admin semak admin sebelum kerja (2 baki: stub 410 & GET statik); GET tanpa log masuk ke 173 laluan admin → semua ditolak kecuali GET statik `landing-pages/generate`. Webhook CHIP (RSA) & Meta (HMAC masa-tetap) disahkan. Harga, penghantaran, flash dikira di pelayan. POS (`requirePos`, PIN pengurus), partner (skop `partner_id`), affiliate (sesi) selamat. RPC wang/mata/stok dikunci service_role. Pelanggan tak boleh baca profil/pesanan orang lain (probe). app_settings awam hanya 18 kunci bukan rahsia. Header: HSTS, X-Frame-Options, nosniff, frame-ancestors, Referrer/Permissions-Policy. Tiada source map awam, tiada rahsia dalam kod/git, NEXT_PUBLIC_* tiada rahsia. Next.js 16.4.6.

## Pelan pembetulan
**Fasa 1 (segera, kecil):** migration 193 (protect `total_points/total_spend/tier_id/phone/aff_*`; drop insert `orders`/`order_items`; drop SELECT `brand-assets`; revoke `queue_wa_report`), escape tetingkap cetak, amaun CHIP = `orders.total`.
**Fasa 2 (minggu ini):** token page berjaya/invois + track-orders OTP; tukar telefon melalui OTP; tempahan atomik mata & promo + finalize di pelayan; allowlist settings + LP/settings-pos super-only + pixel bukan di /admin; open redirect; semak amaun/rujukan CHIP; kuatkuasa kaedah bayaran & `show_in_storefront` di pelayan; gift balance.
**Fasa 3:** CAPTCHA OTP & matikan fallback gateway; `safeFetch` SSRF; semakan Origin untuk POST API; `requireCron()`; RLS admin super; media pelanggan ke bucket peribadi; muat naik guard; npm audit fix & ganti xlsx; lain-lain rendah.
**Keputusan pemilik:** pulangkan RM355.64 kepada 73 pelanggan yang terlebih caj?

## Status Fasa 1 — 20 Dis 2026 (dibina, BELUM commit/push, migration 193 BELUM dijalankan)
- `supabase/193_security_fasa1.sql`: trigger pelindung profil kini kunci `total_points`, `total_spend`, `tier_id`, `phone`, `aff_*`, `affiliate_bank_*` untuk semua JWT (INSERT dipaksa lalai); drop polisi insert `orders` & `order_items`; senarai `brand-assets` hanya admin (URL awam kekal); `queue_wa_report` tolak JWT bukan admin (tugasan SQL tidak terjejas). Diuji Postgres 18 tempatan: 7 senario lulus.
- Slip cetak admin (`lalamove-grouping`, `shipping/exports` AWB + pick list): semua medan pelanggan/produk melalui `escHtml` (`src/lib/html-escape.ts`).
- CHIP (`/api/checkout/chip`, `/api/pay/[id]`): amaun = `orders.total` (satu baris "Pesanan SYB-…"); jumlah RM0 → sahkan terus. **Ditemui semasa membaiki:** `payment_ref` pesanan ahli tidak pernah disimpan sejak polisi kemas kini pelanggan dibuang (0/100 pesanan Okt–Dis) — kini disimpan dengan klien pelayan.
- Telefon profil: `/api/profile/phone` (send/verify OTP WhatsApp, had per pengguna/IP/nombor) + borang profil (nama disimpan terus; nombor baharu → kod → Sahkan). Disimpan dalam bentuk `60…`.
- Belum dalam Fasa 1 (Fasa 2): telefon tidak disahkan masih boleh masuk melalui daftar (metadata) dan backfill pesanan pertama → `phone_verified_at` + tuntutan mata hanya untuk nombor disahkan.
- Urutan deploy: push kod dahulu, kemudian jalankan 193, kemudian probe semula (tulis nilai sama / insert gagal kekangan).
- **20 Dis 2026: migration 193 DIJALANKAN pemilik; probe semula LIVE lulus** — kemas kini profil oleh pelanggan (mata 999999, tier tertinggi, telefon, aff_code, bank) dikekalkan nilai lama (nama sahaja berubah); insert `orders` → 42501; senarai `brand-assets/wa-media` anon & pelanggan → 0 fail; URL awam logo → 200; `queue_wa_report` pelanggan → "tidak dibenarkan". Pampasan 35,363 mata kepada 64 pelanggan (72 pesanan) dimasukkan & kekal.

## Status Fasa 2 — 20 Dis 2026 (dibina, BELUM commit/push, migration 194 BELUM dijalankan; kod toleran tanpa 194)
- **Migration 194:** `profiles.phone_verified_at` (grandfather profil lama bertelefon; trigger tarik status bila nombor berubah tanpa OTP; dilindungi untuk JWT), tuntutan mata kaunter hanya nombor disahkan; tempahan atomik `reserve_points`, `claim_promo_use`, `release_promo_use` + bendera `points_reserved_at/promo_claimed_at/promo_released_at` pada orders & lp_guest_orders. Diuji Postgres 18 tempatan.
- **Token pautan pesanan** (`lib/order-link-token.ts`): page berjaya kedai/LP/kurma papar butiran hanya dengan `?k=` sah; tanpa token → status sahaja (tiada nama/telefon/item/UUID/pixel). `track-orders` tidak lagi pulangkan UUID. Diuji dev: tanpa/palsu → telefon disorok, sah → dipapar.
- **Tempahan atomik** (`lib/order-holds.ts`): promo dituntut & mata ditempah semasa pesanan dibuat (kedai ahli, tetamu, LP) dengan rollback; laluan lama (finalize, order-confirm, order-approval, kelulusan LP) langkau bila bendera diset; `releaseOrderHolds` pada semua pembatalan sebelum selesai (pelanggan, admin batal/tolak, LP, luput, stok tak cukup, CHIP gagal/luput). `reverseOrderLoyalty` kini hanya kenal penanda 'Refund %' (baris pampasan tidak lagi menghalang).
- **Pengesahan bayaran:** webhook, reconcile, verify-payment, pay-link semak `reference = order.id` dan amaun dibayar ≥ jumlah (lebih dibenarkan) sebelum sahkan. Gift: `kind=balance` hanya selepas deposit; webhook tidak tanda paid penuh tanpa deposit.
- **Telefon disahkan:** `/api/profile/phone` set `phone_verified_at` (termasuk sahkan nombor semasa), OTP COD tandakan profil sepadan, `lp-loyalty` padan hanya profil disahkan, `auth/callback` tuntutan LP retro hanya disahkan, /orders senarai LP ikut telefon hanya disahkan; borang profil papar Disahkan / Sahkan nombor.
- **Admin:** `/api/admin/settings` allowlist + tier (AI chatbot & auto-followup = semua admin; penghantaran, insentif, affiliate, ID penjejakan = super admin; lain ditolak); `/api/admin/marketing` ID penjejakan super-only + format; pixel-scripts guna JSON.stringify & tidak dirender di /admin; `settings/pos` (QR DuitNow) super-only; borang insentif papar ralat bila ditolak.
- **Open redirect:** login, daftar, auth/callback guna `safeRedirectPath`.
- **Tidak dibuat (keputusan/perlu peraturan):** sekat produk tersembunyi di checkout kedai (90 pesanan sah 60 hari mengandunginya — borong/Bangi); LP HTML kekal boleh disunting admin biasa (team sale tulis LP); `deposit_pct` gift dipilih pelanggan 10–100%.
- **Urutan:** push kod → jalankan 194 → E2E (akaun ujian bermata + promo max_uses=1, batal, luput).
