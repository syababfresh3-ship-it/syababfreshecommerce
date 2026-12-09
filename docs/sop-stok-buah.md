# SOP Stok Buah (staf stor)

Halaman: `/admin/stok-buah`. Rujukan reka bentuk: `docs/plan-stok-buah.md`.

## Prinsip

Sistem kira baki sendiri. Staf tak perlu taip jualan atau invois.

Baki = kiraan fizikal terakhir + buah masuk (invois Hermes) − jualan − rosak.

## Yang automatik (jangan key-in lagi)

- **Buah masuk:** dari sheet invois Hermes, setiap 10 minit.
- **Jualan web, LP, POS dan order Agent Partner:** terus ditolak.
- **Jualan TikTok, Shopee dan manual:** ditarik dari manage pukul 7 pagi. Tiga hari terakhir dikira semula setiap pagi.
- **Buah rosak:** dicatat di manage (Buah Rosak), ditarik sekali dengan jualan manage pukul 7 pagi. Rujukan: "Buah rosak (manage): buang X kg · freezer Y kg".
- **Ringkasan pagi** masuk grup staf pukul 7:00: buah paling cepat habis dan buah yang belum ada kiraan.

## Yang staf kena buat

### 1. Kiraan pembukaan (sekali sahaja, bila mula)

- Buka `/admin/stok-buah`. Mana-mana buah yang tulis **"Perlu kiraan"**, klik dan masukkan baki fizikal.
- Isi baki **PAGI**, sebelum ada jualan hari itu.
- Satu unit satu kiraan. Contoh Oren ada kg dan biji, jadi kira dua kali.
- Isi nama pengira di ruang "Dikira oleh".
- Tanpa kiraan, baki tunjuk "—", bukan nombor.

### 2. Buah rosak atau buang

- Catat di **manage › Buah Rosak** seperti biasa (buah, kg, buang atau freezer, nama pengira).
- Jangan key-in lagi di Stok Buah. Sistem tarik sendiri pukul 7 pagi dan tolak dari baki.
- Catat **hari yang sama** buah itu rosak. Kalau lewat, baki tersasar sehingga pagi berikutnya.

Perkara perlu tahu:

- Rosak dari manage ditarik dalam **kg sahaja**. Buah yang dijejak dalam biji atau pek (contoh delima 28 biji) tak akan tolak baki biji. Untuk buah itu, guna butang **Rosak** di shop dan pilih unit biji.
- **Jangan catat dua tempat.** Satu kejadian di manage dan di shop akan tolak dua kali. Kalau tersilap, buang yang manual di shop.
- Kategori manage mesti dipetakan ke jenis buah. Kalau tidak, ia masuk senarai "kategori manage tak dikenali" di tab Pemetaan dan tak tolak apa-apa.
- Butang **Rosak** di shop kekal untuk kes yang manage tak cover. Rosak manual di shop tak dipadam oleh tarikan manage.

### 3. Kiraan fizikal (sesekali, cadangan seminggu sekali)

- Kira stok dalam stor pagi itu, kemudian klik **Kira** pada baris buah. Ini membetulkan sebarang beza.
- Kalau beza kecil dan perlu tambah atau tolak sahaja, guna **Laras** (+ tambah, − tolak) dan tulis nota sebab.

### 4. Produk baharu

- Pergi tab **Pemetaan**. Pilih jenis buah dan kuantiti per unit (contoh varian "2KG" = 2 kg).
- Klik **Terima semua cadangan** kalau cadangan nampak betul.
- Nama item Hermes yang sistem tak kenal boleh dipilih buahnya di sini. Kalau bukan buah, klik **Abaikan**.
- Produk yang belum dipetakan tidak dikira dalam baki.

## Cara baca jadual

Utamakan lajur **Cover (hari)**: baki dibahagi purata keluar 7 hari. Cover rendah bermakna kena tambah stok cepat.

## Perlu tahu

- Angka TikTok dan Shopee ialah anggaran. Order yang dibatalkan di TikTok mungkin lambat disegerak, jadi jualan nampak sedikit lebih.
- Kalau kelihatan salah, jangan edit sendiri. Maklumkan pemilik atau admin, atau buat Kiraan baharu.
- Butang **Kira semula 3 hari** boleh ditekan kalau data nampak lewat. Ia tak hantar WA.

## Belum diputuskan

- Siapa buat kiraan pembukaan di stor HQ.
- Kekerapan kiraan fizikal (seminggu sekali ialah cadangan, bukan keputusan).
