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

**Bahasa dashboard — 17 Dis 2026:** pemilik "dashboard tu semua kena in english, lebih mudah faham" → `/affiliate`
(affiliate-dashboard.tsx) sepenuhnya Bahasa Inggeris, termasuk label sumber klik (lib), sasaran klik (page.tsx),
mesej ralat `/api/affiliate/withdraw`, tajuk header "Affiliate Dashboard" dan menu Akaun. Page mohon `/jadi-ejen`,
`/jadi-affiliate` dan admin kekal Melayu.

**Daftar sendiri + admin BI — 17 Dis 2026 petang:** pemilik: "page admin pun jadikan english; pelanggan affiliate tu tak perlu
ada, bagi diorang register sendiri". → (1) Page sertai awam kini `/affiliate/join` (BI, daftar sendiri satu klik via
POST `/api/affiliate/signup`: set `is_affiliate`, pastikan `referral_code`, rekod `affiliate_applications` status approved
sebagai audit, WA admin tanpa emoji); `/jadi-ejen` → redirect; `/jadi-affiliate` (token) BI. (2) Admin `/admin/affiliates`
BI; seksyen "Jadikan pelanggan affiliate" + tab Permohonan + kad "Permohonan baharu" DIBUANG; senarai affiliate ada carian &
tarikh sertai; profiles ditapis `is_affiliate=true` (tiada lagi had 1000). API lama apply/applications kekal (tidak dipakai UI).
Pautan jemputan admin kekal. Menu Akaun/footer → "Affiliate Program" /affiliate/join; sitemap & FAQ borong dikemas kini.

## Cubaan hujung-ke-hujung (17 Dis 2026, local :3006 → DB prod, data ujian dipadam)

Laluan diuji sebagai pengguna sebenar dalam Chrome (akaun affiliate di `127.0.0.1:3006`, sesi admin pemilik di `localhost:3006` — cookie berasingan; `allowedDevOrigins: ['127.0.0.1']` ditambah dalam `next.config.ts`):

1. `/affiliate/join` → "Create account and join" → `/daftar?redirect=/affiliate/join` → daftar.
2. Log masuk → "Join the program" → dashboard (kod BEC2E9), pilih Jus Delima, saluran WhatsApp → pautan `?aff=KOD&src=wa`.
3. Sebagai tetamu klik pautan → `affiliate_clicks` (source `wa`, device `desktop`) + `localStorage sf_aff`.
4. Pilih varian 24 botol RM259 → troli (item bawa `affCode/affAt/affClick`) → log masuk pembeli → checkout COD → `affiliate_attributions` pending RM12.95 (5%).
5. Admin lulus pesanan COD pertama (Fulfillment) → stok varian ditolak sekali → status Delivered → `credit_after` = +7 hari, mata loyalty 259.
6. Tempoh tahan disimulasi (credit_after ← now) → cron `/api/cron/affiliate-credit` → credited, baki RM12.95.
7. Dashboard → Withdraw RM12.95 (Maybank, nama) → `affiliate_withdrawals` pending, baki 0 → Admin › Affiliate › Withdrawals: Approve → Mark as paid (nota rujukan) → dashboard tunjuk "Paid".

**Pepijat ditemui & dibaiki:** `PATCH /api/admin/orders/[id]` (action approve/reject) dan `GET` embed `profiles(...)` dari `orders` — tiada FK orders→profiles dalam cache skema PostgREST, query gagal → **kelulusan COD kedai sentiasa 400** ("Pesanan tidak memerlukan kelulusan"); GET sentiasa 404. Profil kini dibaca berasingan.

**Lopong yang dibaiki (17 Dis 2026 malam, belum commit):**
- Kelulusan COD/bank pertama kedai dipusatkan dalam `lib/order-approval.ts` (`approveStorefrontOrder`): tuntut `finalized_at` sekali (atomik; cancel kemudian pulangkan stok — dulu stok hilang), tolak stok, **tolak mata ditebus & kira guna promo** (dulu terlepas sebab checkout tak panggil `/finalize` untuk pesanan kelulusan), sahkan status, emel pengesahan. Dipanggil oleh `action:'approve'` DAN bila dropdown status pindah pesanan menunggu kelulusan ke confirmed/preparing/delivering/delivered (dulu dropdown pintas). Cancelled/refunded melalui dropdown = tolak (`needs_approval=false`). Tolak juga reverse komisen affiliate pending (dulu tergantung "Awaiting delivery").
- Butang Approve/Reject untuk pesanan kedai dalam senarai Orders (mobile + desktop; label "Approve COD") dan banner di detail pesanan `/admin/orders/[id]` — tidak lagi perlu `/admin/fulfillment` yang disorok. `sfCols` senarai tambah `needs_approval`.
- Detail pesanan admin: kad **Affiliate** (siapa rujuk + kod, produk · kadar · asas, komisen, status tahan/kredit/reversed, jumlah). Profil affiliate dibaca berasingan (tiada FK dalam cache skema).
- `/daftar`: `emailRedirectTo` → `/auth/callback?next=<destinasi>&ref=<kod>` (pautan pengesahan bawa balik ke `/affiliate/join`, bukan root); tiada sesi selepas signUp → kad "Sahkan emel anda" dengan alamat + pautan log masuk (dulu toast berjaya + redirect ke page yang perlukan log masuk). `/login?error=invalid_link` tunjuk notis (pautan luput / peranti lain).
- Borang `/daftar` & `/login` (log masuk + reset) `method="post"` — submit asli tanpa JS tidak letak kata laluan dalam URL/log.
- Dashboard affiliate: Withdraw scroll ke borang (`useRef` + `scrollIntoView`); selepas hantar permintaan `router.refresh()` (tab kekal Withdrawals; dulu `location.reload()` → Orders). Admin › Affiliate: `router.refresh()` selepas Approve/Reject/Paid/Remove (tab kekal). Nota harga tab Links & page sertai: produk bervarian tunjuk harga varian terendah + "from" (dulu harga asas RM15 walhal 24 botol RM259).

**Keputusan pemilik 17 Dis 2026 malam:**
- Minimum keluar KEKAL RM10 (kadar 1% am + 5% produk pilihan).
- Baki negatif selepas refund: komisen yang sudah dibayar keluar KEKAL ditolak (clawback, norma Shopee/TikTok/Amazon), ditampung komisen baharu, tiada kutipan manual. Kini dipaparkan — dashboard kotak "Balance owed" + bullet Guide; admin label "owed · refund after payout" bawah baki merah. **Had tempoh clawback DIPUTUSKAN (pemilik, malam yang sama): refund >30 hari selepas delivered ditanggung syarikat** → `supabase/189_affiliate_clawback_window.sql` (MENUNGGU pemilik jalankan; kod app tahan tanpa ia — hanya tetapan & teks): fungsi `affiliate_clawback_days()` (app_settings `affiliate_clawback_days`, kosong = 30, `0` = tiada had, 1..365); `affiliate_reverse_order` & `affiliate_credit_due` langkah C hanya tarik balik baris credited yang anchor (credit_after − tahan semasa, jatuh balik credited_at/created_at) ≥ now − N hari; pending sentiasa dibatalkan; lewat → kekal credited, baki tak disentuh. DIUJI Postgres 18 tempatan (stub): lalai/45/kosong/0/999 → 30/45/30/null/365; sapuan C 30 hari (dalam → reversed order_refunded, luar → kekal), idempoten, had 0 → semua ditarik, RPC hook n=1 (recent reversed, old kekal, pending reversed), sempadan tepat 30 hari masih ditarik. UI: Admin › Settings medan "Clawback window (days)" (grid 2 lajur), dashboard kotak owed + Guide sebut N hari, page sertai "Good to know", detail pesanan admin label "kept, refund outside clawback window".
- Checkout: draf borang DISIMPAN (`lib/checkout-draft.ts`, localStorage 24 jam: nama/telefon/emel/alamat/nota/kaedah bayaran, poskod/bandar/negeri manual, kaedah terima, tarikh ambil, pilihan kurier) — pulih selepas Log masuk / muat semula / balik dari gateway gagal; dikosongkan bila pesanan berjaya (3 laluan + `PendingCartClear`). Draf menang ke atas `sf_mode` troli & `sf_postcode`; kaedah bayaran yang tidak lagi aktif jatuh ke pilihan pertama; slot penghantaran tidak dipulihkan. OTP COD memang kekal 30 hari di pelayan (`cod_verified_phones`), bukan punca.

## Audit akhir sebelum jemput affiliate — 17 Dis 2026 malam (3 agen + semakan manual, dapatan disahkan dalam kod)

Pokok komit 56a704a lulus tsc dalam worktree bersih; migration 189 DISAHKAN sudah di prod (`affiliate_clawback_days()` → 30); cron affiliate-credit OK 13:20 UTC; data prod: 4 affiliate, 0 klik, 0 pending, 0 pengeluaran.
Tidak sah (dibuang): "189 belum di prod", "heartbeat affiliate 1440 min" (prod expected_minutes=60).

**MESTI sebelum jemput (wang / keselamatan)**
1. Insider: polisi `profiles: admin full access` (003) tiada with check + trigger 165 kecualikan admin → mana-mana admin team sale boleh PATCH `affiliate_balance` / `is_super_admin` sendiri via PostgREST lalu withdraw & Mark as paid (withdrawals bukan super-only). Fix: trigger lindungi `affiliate_balance`, `is_super_admin`, `is_admin`, `is_affiliate`, `referral_code` untuk SEMUA JWT (service_role sahaja boleh ubah); `before insert or update`; polisi insert 018 tambah semakan lajur; `processed_by` pada withdrawals; Withdrawals/Settings super-only.
2. `bank_transfer` dikira settled tanpa `payment_status=paid` (`isOrderSettled`, RPC B/D) → komisen (dan mata) untuk order pindahan bank yang tak pernah dibayar tetapi ditanda delivered. Fix: hanya `cod` dikecualikan; bank_transfer perlu paid (TS + RPC).
3. Bayaran lewat CHIP/reconcile pada order yang SUDAH delivered: `confirmStorefrontOrder` tulis `status='confirmed'` (undur) tanpa `handleOrderPaid`; LP `confirmLpGuestOrder` hanya `status='pending'` → unpaid selamanya. Fix: flip payment sahaja bila status bukan pending + panggil handleOrderPaid / handleLpGuestPaid.
4. Kedai: `readAff` dipanggil masa addItem sahaja (cart.ts) → klik affiliate SELEPAS tambah ke troli tak dikira; last-click antara affiliate tak dihormati. LP betul (baca masa submit). Fix: selesaikan readAff masa submit checkout.
5. Remove affiliate = `is_affiliate=false` sahaja → boleh join semula serta-merta di /affiliate/join; pending rows di-void `affiliate_inactive` kekal walau diaktifkan semula. Fix: `affiliate_blocked_at` + signup tolak; RPC D langkau (bukan void) bila tak aktif.
6. `/admin/affiliates` bukan super-only: semua admin nampak nombor akaun bank penuh & boleh ubah hold/min/clawback via `/api/admin/settings` (tiada allowlist). Fix: super-only tab Withdrawals+Settings (atau page), allowlist kunci affiliate_* kepada super.
7. Notifikasi: affiliate tiada apa-apa (WA off lalai, tiada emel); WA admin best-effort tanpa retry/outbox; tiada amaran pengeluaran tertunggak. Fix: emel ZeptoMail kepada affiliate (join/credited/paid/rejected), notis admin via wa_outbox atau ops-alerts jenis `affiliate` (pending >2 hari).
8. Tiada page terma affiliate & rekod persetujuan (versi + tarikh). Fix: `/affiliate/terms` + `terms_accepted_at`.

**PATUT sebelum skala**
9. Modul Refunds (separa) tak sentuh komisen; refund keseluruhan reverse semua baris. → RPC reverse ikut product_id.
10. Beli-sendiri: telefon tak wajib masa join, emel tak dibanding; `aff_at` klien diterima bila tiada click id (pintas tetingkap). → banding emel, wajib telefon, wajib click id.
11. Promo free_shipping & mata LP mengurangkan asas komisen (under-pay kecil). → diskaun barang sahaja.
12. Had senyap: admin 1000 attributions/300 withdrawals/20000 klik; dashboard 300 attributions/5000 klik — jumlah dikira dalam JS. → agregat SQL + pagination pelayan.
13. Jejak audit payout: `processed_by`, `paid_at`, `transfer_ref` wajib bila Paid, CSV Withdrawals (CP58 >RM5k/tahun).
14. WA admin bawa nombor akaun bank penuh → hantar nama + amaun + pautan sahaja.
15. Klik: skop `lp:`/produk tak disahkan, dedupe ikut skop mudah dipintas, tiada retention. → sahkan skop, dedupe (affiliate, ip) 10 min, padam >180 hari.
16. referral_code = 6 hex pertama uuid, UNIQUE, tiada handling collision (semua signup pelanggan; ~1% pada 20k pengguna) → jana rawak + retry dalam trigger.
17. Anchor clawback guna hold SEMASA → simpan `settled_at` masa jadual.
18. In-app browser TikTok/IG & silang subdomain kurma→shop: klik direkod tetapi order tiada kod (localStorage per origin) → tulis dalam Guide; cookie `.syababfresh.my` dari proxy.
19. Dedah `stockQty` kepada affiliate (cukup inStock); `/jadi-affiliate` dalam sitemap; API apply/applications lama (emoji, abaikan suis WA) → 410; invite URL guna NEXT_PUBLIC_APP_URL.

**Reka bentuk, bukan pepijat**: last-click dalam skop sahaja (skop produk/LP menang ke atas `*`); baris pending tanpa FK order kekal bila order dipadam; kadar & tetingkap dinilai masa order; concurrency cron+hook selamat; kebenaran RPC & RLS affiliate_* kukuh; asas komisen bersih diskaun & kecuali penghantaran.

## Pakej stabil — 17 Dis 2026 malam (pemilik "buat pakej stabil"; 8 item MESTI audit akhir)

**Migration `supabase/190_affiliate_stable_pack.sql` (MENUNGGU pemilik jalankan di SQL Editor; kod app tahan tanpa ia):**
trigger `trg_fn_protect_profile_cols` kini lindungi `is_admin/is_super_admin/is_affiliate/affiliate_balance/referral_code/affiliate_blocked_at/terma` untuk SEMUA JWT termasuk admin (service_role sahaja boleh ubah), BEFORE INSERT OR UPDATE (insert dipaksa lalai; kod dijana semula oleh trigger 027 yang jalan selepasnya); `affiliate_credit_due` langkah B/D: settled = paid ATAU cod (bank_transfer perlu paid), affiliate tak aktif → baris due TIDAK dipilih (ditangguh, bukan void `affiliate_inactive`); lajur `profiles.affiliate_blocked_at`, `affiliate_terms_accepted_at/version`; `affiliate_withdrawals.processed_by/paid_at`; `affiliate_withdrawal_set_status(p_id,p_status,p_note,p_by)` — versi 3-hujah DIPADAM (elak overload PostgREST). DIUJI Postgres 18 tempatan (stub + auth.uid() simulasi): JWT biasa/admin tak boleh ubah baki/super, insert jahat → lalai, service role bebas, p_by/paid_at direkod, bank_transfer unpaid tak dijadualkan, inactive ditangguh → credited selepas aktif semula.

**App:** `isOrderSettled` hanya cod (mata loyalty ikut sama); `order-confirm.ts` bayaran lewat: kedai flip payment sahaja + status 'confirmed' hanya dari pending/cancelled, delivered → `handleOrderPaid`; LP: status bukan pending & unpaid → flip payment, delivered → `handleLpGuestPaid`; checkout `readAff(slug)` masa SUBMIT (klik selepas tambah troli dikira); `/admin/affiliates` + `/api/admin/affiliates` SUPER-ONLY (page via proxy, 4 route via `isSuperAdminUser`), `/api/admin/settings` kunci `affiliate_*` super sahaja; Remove = `affiliate_blocked_at` + `/api/affiliate/signup` 403 `blocked` (page sertai tunjuk "Not eligible"); signup WAJIB `{accept_terms:true, terms_version}` → rekod terma, emel selamat datang, tanpa kod → gagal jelas (bukan senyap); `lib/affiliate-email.ts` (ZeptoMail, BI, monokrom): joined / credited (cron, sentiasa) / withdrawal paid-rejected (sentiasa); WA affiliate kekal ikut suis `affiliate_notify_wa` (teks BI); WA admin pengeluaran TANPA nombor akaun; ops-alerts jenis `affiliate` (permohonan baharu serta-merta + tertunggak >48j, ulang 24j) — pemilik perlu TICK "Affiliate" di Admin › Settings › WhatsApp › Amaran operasi; beli-sendiri kini banding emel juga (`buyerEmail` dari 3 laluan order); page `/affiliate/terms` (12 seksyen, versi `AFFILIATE_TERMS_VERSION` 2026-12-17) + checkbox wajib di page sertai + pautan Guide.

**Belum (PATUT, selepas jemput):** refund separa (modul Refunds), had 1000/300 agregat SQL, retention/validasi klik, collision kod rujukan, `settled_at`, cookie `.syababfresh.my`, telefon wajib masa join, CSV Withdrawals/CP58.

## Susulan audit — 19 Dis 2026 (pemilik: "selesaikan dulu yang belum"; Affiliate jadi kumpulan menu sendiri, super admin sahaja)

**Migration `supabase/191_affiliate_followups.sql` (MENUNGGU pemilik jalankan; kod app jatuh balik ke kelakuan lama bila RPC/lajur tiada):**
`affiliate_attributions.settled_at` (anchor clawback sebenar; diset schedule_credit & sapuan B; backfill credit_after − hold) + `refund_adjust`; trigger kod rujukan tanpa pertembungan (derivasi uuid → rawak 6 hex, maks 20 cubaan); RPC `affiliate_reverse_lines(source, order_id, lines jsonb, reason)` untuk refund separa (fraction ≥1 penuh, <1 berkadar, credited hanya dalam tetingkap); RPC agregat `affiliate_admin_summary()`, `affiliate_my_summary(p)`, `affiliate_my_products(p)`, `affiliate_my_sources(p, days)` (bulan ikut Asia/Kuala_Lumpur); `affiliate_clicks_prune(days)` + indeks created_at; `refunds.affiliate_reversed_at`. DIUJI Postgres 18 tempatan: kod berlanggar → rawak; settled_at diset; reverse_lines separa 0.5 (amount 10→5, baki 10→5) & penuh & luar tetingkap (0); agregat; prune.

**App:** modul Refunds `selesai` → `lib/affiliate-refund.ts` peta refund_items → produk (order_items / lp items) → pecahan nilai → RPC (sekali per refund); cron affiliate-credit panggil prune 180 hari; sidebar kumpulan **AFFILIATE** sendiri (dibuang dari MARKETING; page super-only → kumpulan hilang untuk admin biasa); admin: stat & lajur per-affiliate dari RPC (fallback JS), senarai Removed + Reactivate, CSV Withdrawals, "Processed by"/"Paid", kapsyen had 1000/300; dashboard: jumlah/bulan/prestasi produk/sumber dari RPC (fallback JS), stok tanpa angka (`inStock`/`lowStock`), "Approved · transfer in progress", bullet 1–3 hari bekerja, kapsyen 300; klik: skop lp/produk disahkan, had 20/jam per (affiliate, ip), kod tak wujud → 200 id null; kuki `sf_aff=CODE.ts[.src]` dari proxy pada `.syababfresh.my` (tanpa domain di localhost) → `adoptAffCookie()` skop `*` tanpa POST (klik di kurma dikira bila beli di shop); join: telefon WAJIB bila profil tiada (normalizePhone, `^601\d{8,9}$`); asas komisen: free_shipping = 0 diskaun barang, diskaun dihadkan subtotal (3 laluan); LP reject → reverse komisen serta-merta; `/jadi-affiliate` keluar sitemap; invite URL fallback; laluan apply/applications lama → 410; "On hold until" ikut MYT.

**Masih belum (rendah):** `aff_at` klien tanpa click id masih diterima (ad-blocker); had tempoh pending tanpa order (tiada FK); alat rekonsiliasi baki mingguan; penyata bulanan affiliate; penyimpanan butiran bank tetap.

## Status ujian sebenar & jurang berbanding amalan syarikat besar — 19 Dis 2026

**Apa yang DIUJI sebenar:** (a) E2E penuh dalam Chrome 17 Dis petang (sebelum pakej stabil): join → pautan ?aff&src → klik tetamu → COD + OTP → attribution pending → Lulus → Delivered → kredit (credit_after disimulasi) → Withdraw → Approve → Paid; akaun & data ujian dipadam. (b) Draf borang checkout dalam Chrome (Log masuk → kembali; Ambil Sendiri + muat semula). (c) Migration 189/190/191: suite senario di Postgres 18 tempatan (stub + simulasi auth.uid()). (d) Smoke: page sertai/terma 200, tab Settings admin render, endpoint klik kod tak wujud → 200 id null, kuki proxy Set-Cookie, tsc pokok komit dalam worktree bersih, lint = HEAD.
**BELUM diuji sebenar (diubah selepas E2E):** daftar baharu (terma + telefon + sekatan + emel selamat datang), penghantaran emel ZeptoMail (joined/credited/paid), kuki silang hos dalam pelayar sebenar (kurma → shop), readAff masa submit checkout, bayaran lewat CHIP pada order delivered, hook refund separa melalui UI Refunds, laluan RPC admin/dashboard (perlu migration 191 di prod), amaran ops jenis affiliate, alihan super-only untuk admin biasa (tiada akaun ujian), Removed/Reactivate & CSV, Reset kata laluan. Migration 190 & 191 BELUM di prod → kod jalan dalam mod fallback.
**Cadangan E2E #2 (selepas 190+191 dijalankan; perlu kebenaran pemilik cipta 2 akaun ujian + 1 order COD ujian, semua dipadam selepas):** daftar → join dengan terma+telefon → emel masuk → pautan dari kurma host, beli di shop host (kuki) → order COD → Lulus di Orders → Delivered → cron → emel kredit → Withdraw → amaran grup staf → Paid → emel; Refund separa 1 item → amount berkadar; Remove → cuba join semula → "Not eligible" → Reactivate; log masuk admin biasa → Affiliate hilang dari sidebar & /admin/affiliates → /admin?akses=terhad.

**Jurang berbanding Shopee/Lazada/TikTok Shop Affiliate, Amazon Associates, Impact/Refersion (keutamaan untuk kedai buah dengan affiliate WA/TikTok/IG):**
P1 — (1) Kod kupon affiliate (atribusi ikut kod, bukan pautan): pelanggan taip kod affiliate di checkout → diskaun + komisen; penyelesaian sebenar untuk pelayar dalam-app TikTok/IG & silang peranti; standard program kreator. Perlu promo_codes.affiliate_id + stamp bila kod digunakan (tiada pautan). (2) Atribusi silang peranti melalui akaun: klik semasa log masuk → simpan pada profil (last_aff_code/at) → order ahli di peranti lain dalam tetingkap dikira. (3) Kitaran payout berjadual + penyata: auto-lulus/bayar pada hari tetap (cth. setiap Isnin / 1hb) bila baki ≥ minimum, penyata bulanan CSV/PDF per affiliate (juga untuk CP58). Sekarang: manual atas permintaan.
P2 — (4) Pemantauan penipuan: kadar refund/batal per affiliate di admin + bendera >20%, barisan semakan (pending_review) bila IP klik = IP order / alamat sama / velocity luar biasa. (5) Kadar bonus bermasa (kempen: produk X 10% 2 minggu) + "produk pilihan" di dashboard. (6) Kit kreatif: gambar produk muat turun, kapsyen siap salin per produk, kod QR pautan (bazar/kedai fizikal). (7) Emel ringkasan mingguan (klik, order, komisen) + borang "lapor komisen hilang".
P3 — (8) EPC & carta harian, leaderboard/peraduan; (9) KYC sebelum payout pertama (IC/bukti bank) & butiran bank tetap; (10) payout e-wallet/DuitNow; (11) pautan pendek/UTM automatik; (12) halaman program awam dengan bukti sosial/FAQ lanjut.
Tidak relevan: sub-affiliate/MLM, multi-mata wang, API/webhook affiliate.

## Tiga item nilai tinggi — 19 Dis 2026 (pemilik: "kita terus bina tiga item nilai yg membantu")

**Migration `supabase/192_affiliate_coupon_account_payout.sql` (MENUNGGU pemilik; kod jatuh balik/503 `not_ready` bila tiada):**
`promo_codes.affiliate_id` + indeks unik separa (satu kupon per affiliate); `affiliate_attributions.via` ('link'|'code'|'account'); `profiles.aff_code/aff_at/aff_click/aff_src` (klik semasa log masuk); `profiles.affiliate_bank_name/_bank_account/_account_name/_bank_updated_at`; RPC `affiliate_auto_payout_run()` (cipta permohonan 'Auto payout' untuk affiliate layak: baki ≥ min, bank tersimpan, tiada permohonan terbuka, tidak disekat; baki ditolak atomik; service_role). DIUJI PG18 tempatan: unik per affiliate, check `via`, kelayakan payout (5 kes), larian kedua kosong.

**1. Kod kupon affiliate (atribusi ikut kod).** `POST/GET/PATCH /api/affiliate/coupon` (A-Z0-9 4–12, senarai terpelihara, satu per affiliate, `per_user_limit` 100 supaya pelanggan ulang boleh guna; kadar `affiliate_coupon_pct` lalai 5%, `affiliate_coupon_min_order`, suis `affiliate_coupon_enabled`). `lib/affiliate-stamp.ts`: `opts.promoCodeId` → `promo_codes.affiliate_id` → SEMUA baris kepada affiliate kupon; keutamaan **kupon > pautan peranti > akaun**; baris direkod `via`. Tiga laluan order hantar `promoCodeId`. Dashboard › Links kad "Your coupon code" (cipta, salin, Active/Paused, snippet kongsi); Admin lajur Coupon + tetapan. Nota: diskaun kupon mengurangkan asas komisen secara berkadar (seperti promo lain); syarikat tanggung diskaun.
**2. Atribusi ikut akaun (silang peranti).** `/api/affiliate/click`: pelanggan log masuk → `profiles.aff_*` dikemas kini (bukan diri sendiri). Stamp: order ahli tanpa pautan peranti → fallback profil dalam tetingkap (click id pelayan diutamakan). Guide: "logged in when they click → tracked across devices".
**3. Payout berjadual + penyata.** Butiran bank tetap (`GET/PUT /api/affiliate/payout-details`, emel amaran bila berubah; prefill borang pengeluaran). Cron `/api/cron/affiliate-payout` harian 01:00 UTC (09:00 MYT; vercel.json) — jalan hanya bila `affiliate_auto_payout=on` & hari MYT = `affiliate_payout_day` (lalai Isnin) → RPC → emel "payout on its way" setiap affiliate + SATU amaran ops `affiliate` (dedupe harian) → admin pindah & Mark as paid (chip "Auto"). Penyata: `GET /api/affiliate/statement?month=` (CSV sendiri: baris komisen, pengeluaran, jumlah) + `GET /api/admin/affiliates/statement?month=` (super: semua affiliate — credited/reversed/paid/balance/orders, baris TOTAL; untuk akaun/CP58); dashboard › Withdrawals "Statements" 6 bulan; admin › Commissions "Monthly statement CSV".
**Emel baharu:** `sendAffiliatePayoutScheduledEmail`, `sendAffiliateBankChangedEmail`.
**Ujian:** tsc bersih; lint = HEAD; laluan baharu 401 tanpa sesi; cron payout dengan secret → `skipped: off` (tiada tulisan). Belum E2E sebenar (perlu 190–192 di prod + kebenaran akaun/order ujian).
**Tetapan pemilik selepas deploy:** jalankan 190, 191, 192; semak Admin › Affiliate › Settings (kupon % & min, auto payout + hari); tick 'Affiliate' di Amaran operasi.
