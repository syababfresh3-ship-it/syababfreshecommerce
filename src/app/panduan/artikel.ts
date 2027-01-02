// Kandungan panduan & FAQ — SEO/AEO/GEO Fasa 3.
// Tambah artikel baru = tambah satu entry dalam ARTIKEL. Page & sitemap auto ikut.

export type Artikel = {
  slug: string
  title: string
  description: string
  updated: string // YYYY-MM
  sections: { heading: string; body: string[] }[]
  faq: { q: string; a: string }[]
}

export const ARTIKEL: Artikel[] = [
  {
    slug: 'cara-simpan-ceri',
    title: 'Cara Simpan Ceri Supaya Tahan Lama (Panduan Lengkap)',
    description:
      'Ceri cepat rosak kalau salah simpan. Panduan penuh: cara simpan dalam peti sejuk sampai 10 hari, cara bekukan sampai berbulan, dan kesilapan yang buat ceri cepat lembik.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Kenapa ceri cepat rosak?',
        body: [
          'Ceri ialah antara buah paling sensitif di dunia. Selepas dipetik, ia terus "bernafas" dan setiap jam pada suhu panas memendekkan hayatnya — sebab tu ceri import diterbangkan masuk dan dihantar dalam bungkusan sejuk. Tiga musuh utama ceri: haba, lembapan berlebihan, dan lebam.',
          'Berita baiknya: dengan cara simpan yang betul, ceri yang sampai segar boleh bertahan lebih seminggu. Kuncinya cuma tiga peraturan di bawah.',
        ],
      },
      {
        heading: 'Peraturan 1: Terus masuk peti sejuk, jangan tunggu',
        body: [
          'Sebaik ceri sampai, keluarkan dari kotak penghantaran dan terus masukkan ke dalam chiller (bahagian bawah peti sejuk, 0–4°C). Setiap jam ceri duduk atas meja pada suhu bilik Malaysia bersamaan kira-kira sehari hayat yang hilang.',
          'Jangan letak ceri di pintu peti sejuk — suhu di situ naik turun setiap kali pintu dibuka. Bahagian paling dalam dan paling bawah adalah yang paling stabil.',
        ],
      },
      {
        heading: 'Peraturan 2: Jangan basuh sampai nak makan',
        body: [
          'Ini kesilapan paling biasa. Air yang tertinggal di permukaan ceri mempercepatkan kulat dan reput. Simpan ceri dalam keadaan kering — basuh hanya bahagian yang nak dimakan, masa nak makan.',
          'Kekalkan tangkai pada buah. Tangkai yang tercabut meninggalkan luka kecil tempat bakteria masuk, dan ceri bertangkai kekal segar lebih lama.',
        ],
      },
      {
        heading: 'Peraturan 3: Bekas yang betul',
        body: [
          'Guna bekas yang ada sedikit pengudaraan — bekas asal penghantaran biasanya sudah sesuai, atau bekas bertutup yang dibuka sedikit penjurunya. Bekas kedap sepenuhnya memerangkap lembapan; bekas terbuka penuh pula membuat ceri kering dan berkedut.',
          'Petua tambahan: alas dasar bekas dengan sehelai tuala kertas. Ia menyerap lembapan berlebihan dan boleh ditukar kalau basah. Jangan tindih ceri tebal-tebal — dua tiga lapis maksimum, sebab lapisan bawah akan lebam.',
          'Dengan tiga peraturan ni, ceri tahan 5–10 hari dalam chiller. Di suhu bilik? 1–2 hari sahaja. Bezanya besar.',
        ],
      },
      {
        heading: 'Nak simpan berbulan? Bekukan',
        body: [
          'Kalau beli banyak masa promo (memang patut pun, jimat), lebihan boleh dibekukan: basuh ceri, keringkan betul-betul dengan tuala, buang biji kalau rajin (guna penyedut minuman tebal — tolak biji keluar dari arah tangkai), susun sekata atas dulang dan bekukan 2 jam, lepas tu pindahkan ke beg kedap udara.',
          'Ceri beku tahan 6–12 bulan dan paling sedap dibuat smoothie, topping aiskrim, atau dimakan sejuk-sejuk terus dari freezer — rasa macam sorbet mini.',
        ],
      },
      {
        heading: 'Macam mana nak tahu ceri dah tak elok?',
        body: [
          'Tanda-tanda ceri patut diketepikan: lembik berair bila disentuh, kulit berkedut teruk, ada tompok kulat putih/kelabu, atau berbau masam macam nak jadi cuka. Satu dua biji rosak dalam bekas — buang cepat, sebab reput merebak ke biji sebelah.',
          'Ceri yang kulitnya masih tegang dan berkilat tapi rasa kurang manis? Itu bukan rosak — itu memang karakter batch tu. Manis ceri ditentukan masa ia dipetik, ia tidak bertambah manis selepas petik. [Lihat ceri yang ada sekarang](/kategori/ceri).',
        ],
      },
    ],
    faq: [
      {
        q: 'Berapa lama ceri tahan dalam peti sejuk?',
        a: '5 hingga 10 hari dalam chiller (0–4°C) — dengan syarat tidak dibasuh, tangkai dikekalkan, dan disimpan dalam bekas yang ada sedikit pengudaraan beralas tuala kertas.',
      },
      {
        q: 'Ceri kena basuh dulu sebelum simpan ke?',
        a: 'Jangan. Air mempercepatkan kulat dan reput. Simpan kering, basuh hanya bila nak makan.',
      },
      {
        q: 'Boleh ke simpan ceri luar peti sejuk?',
        a: 'Pada suhu bilik Malaysia, ceri hanya tahan 1–2 hari. Kalau nak makan hari sama, tak apa. Selain tu, terus masuk chiller.',
      },
      {
        q: 'Ceri beku tahan berapa lama?',
        a: '6 hingga 12 bulan dalam beg kedap udara. Sesuai untuk smoothie, topping, atau dimakan terus macam sorbet.',
      },
      {
        q: 'Kenapa ceri saya cepat lembik walaupun dalam peti sejuk?',
        a: 'Kemungkinan besar sebab dibasuh sebelum simpan, bekas terlalu kedap (lembapan terperangkap), ceri bertindih terlalu tebal, atau disimpan di pintu peti sejuk yang suhunya tidak stabil.',
      },
    ],
  },
  {
    slug: 'panduan-ceri-turki',
    title: 'Panduan Ceri Turki: Cara Pilih, Simpan & Bila Musimnya',
    description:
      'Semua yang anda perlu tahu sebelum beli ceri Turki di Malaysia — musim, cara simpan supaya tahan lama, dan cara kenal ceri yang segar.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Bila musim ceri Turki?',
        body: [
          'Ceri Turki bermusim sekali setahun sahaja — biasanya dari pertengahan Jun hingga Ogos. Sebab tu ceri hanya muncul di pasaran Malaysia dalam tempoh ni, dan setiap batch yang mendarat adalah stok terhad.',
          'Di luar musim Turki, ceri yang dijual biasanya dari USA (musim lewat Mei–Julai) atau dari hemisfera selatan seperti Chile dan Australia (musim Disember–Februari). Jadi kalau nampak ceri di bulan Januari, itu bukan ceri Turki.',
        ],
      },
      {
        heading: 'Cara kenal ceri yang segar',
        body: [
          'Tengok tangkainya dulu: tangkai hijau segar bermaksud ceri baru dipetik; tangkai kering kehitaman bermaksud ceri dah lama dalam simpanan. Buahnya pula kena tegang, berkilat dan keras sedikit bila ditekan — ceri yang lembik atau berkedut sudah lepas puncak kesegarannya.',
          'Warna gelap (merah tua hingga hampir hitam) biasanya bermaksud lebih manis untuk kebanyakan varieti ceri Turki seperti Ziraat 0900.',
        ],
      },
      {
        heading: 'Cara simpan ceri supaya tahan lama',
        body: [
          'Peraturan paling penting: jangan basuh ceri sebelum simpan. Air mempercepatkan proses reput. Basuh hanya bila nak makan.',
          'Simpan dalam peti sejuk (bahagian chiller, 0–4°C) dalam bekas asal atau bekas bertutup yang ada sedikit pengudaraan. Dengan cara ni ceri boleh tahan 5–10 hari. Di suhu bilik, ceri hanya tahan 1–2 hari.',
          'Nak simpan lebih lama? Buang biji, masukkan dalam beg kedap udara dan bekukan — ceri beku tahan berbulan dan sedap dibuat smoothie. Baca juga panduan [buah import online](/buah-online) sebelum pesan.',
        ],
      },
      {
        heading: 'Kenapa harga ceri berbeza-beza?',
        body: [
          'Harga ceri bergantung pada saiz buah (dikira dalam "row" — semakin kecil nombornya semakin besar buahnya), varieti, dan kos penerbangan. Ceri adalah buah yang sangat sensitif — ia diterbangkan masuk (bukan melalui laut) dan mesti kekal dalam rantaian sejuk dari ladang sampai ke pintu rumah anda.',
          'Sebab tu ceri yang dijual murah sangat perlu diteliti — kemungkinan ia stok lama atau rantaian sejuknya terputus.',
        ],
      },
    ],
    faq: [
      {
        q: 'Berapa lama ceri Turki tahan dalam peti sejuk?',
        a: 'Sekitar 5 hingga 10 hari dalam chiller (0–4°C) jika tidak dibasuh dan disimpan dalam bekas bertutup. Basuh hanya sebelum makan.',
      },
      {
        q: 'Bila musim ceri Turki di Malaysia?',
        a: 'Pertengahan Jun hingga Ogos setiap tahun. Dalam tempoh ini ceri Turki tiba secara berkala di Malaysia melalui penerbangan, dan setiap batch adalah stok terhad.',
      },
      {
        q: 'Ceri sampai rosak, macam mana?',
        a: 'SyababFresh memberi jaminan kesegaran — jika ceri sampai dalam keadaan rosak, hantar gambar bukti dalam masa 24 jam dan kami akan ganti baru atau pulangkan wang sepenuhnya.',
      },
      {
        q: 'Ceri dihantar macam mana supaya tak rosak?',
        a: 'Setiap pesanan dibungkus dalam cooler box dengan pek ais (rantaian sejuk) dan dihantar melalui penghantaran pantas — dalam 24 jam untuk Lembah Klang, 1–3 hari bekerja untuk seluruh Semenanjung Malaysia.',
      },
    ],
  },
  {
    slug: 'panduan-harumanis',
    title: 'Panduan Mangga Harumanis Perlis: Musim, Gred & Cara Peram',
    description:
      'Kenali mangga Harumanis Perlis — bila musimnya, beza gred, cara peram dengan betul, dan kenapa ia digelar raja mangga Malaysia.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Apa istimewanya Harumanis?',
        body: [
          'Harumanis ialah varieti mangga premium yang hanya ditanam secara komersial di Perlis — tanah dan iklim negeri itu memberi rasa manis, lemak dan aroma harum yang tak dapat ditiru di tempat lain. Ia sering digelar "raja mangga Malaysia" dan menjadi buruan setiap kali musimnya tiba.',
          'Isi Harumanis berwarna oren keemasan, lembut tanpa serabut, dan manisnya datang dengan aroma wangi yang kuat — sebab tu namanya "harum" + "manis".',
        ],
      },
      {
        heading: 'Bila musim Harumanis?',
        body: [
          'Musim Harumanis sangat pendek — biasanya April hingga Jun sahaja setiap tahun. Di luar tempoh ni, Harumanis tulen memang tiada; jika ada yang menjualnya di bulan lain, berhati-hati dengan mangga varieti lain yang dilabel sebagai Harumanis.',
          'Sebab musimnya pendek, pesanan awal (pre-order) adalah perkara biasa — stok setiap gred terhad mengikut hasil ladang.',
        ],
      },
      {
        heading: 'Kenali gred Harumanis',
        body: [
          'Harumanis biasanya digredkan mengikut saiz dan kualiti kulit. Gred premium bersaiz besar (600g ke atas sebiji) dengan kulit mulus, manakala gred ekonomi lebih kecil atau ada sedikit tanda pada kulit — tetapi rasa isinya sama manis.',
          'Untuk hadiah atau tetamu, pilih gred premium. Untuk makan sendiri di rumah, gred ekonomi selalunya paling berbaloi.',
        ],
      },
      {
        heading: 'Cara peram Harumanis dengan betul',
        body: [
          'Harumanis dipetik matang tetapi belum masak — ia perlu diperam. Simpan di suhu bilik (bukan dalam peti sejuk!) selama 2–4 hari sehingga baunya harum dan isinya lembut bila ditekan perlahan.',
          'Petua: peram dalam kotak atau balut dengan kertas, jauhkan dari cahaya matahari terus. Jangan sesekali peram dalam peti sejuk — kesejukan menghentikan proses masak dan merosakkan rasa.',
          'Bila dah masak, barulah boleh simpan dalam peti sejuk untuk melambatkan proses — dan Harumanis sejuk memang sedap dimakan terus.',
        ],
      },
    ],
    faq: [
      {
        q: 'Bila musim Harumanis di Malaysia?',
        a: 'April hingga Jun setiap tahun. Musimnya pendek dan hasilnya terhad, jadi pre-order adalah perkara biasa.',
      },
      {
        q: 'Kenapa Harumanis hanya ada di Perlis?',
        a: 'Kombinasi tanah dan iklim panas kering Perlis menghasilkan rasa dan aroma Harumanis yang unik. Varieti sama yang ditanam di tempat lain tidak mencapai kualiti yang serupa.',
      },
      {
        q: 'Harumanis perlu diperam ke?',
        a: 'Ya. Peram di suhu bilik 2–4 hari sehingga aromanya kuat dan isi lembut bila ditekan. Jangan peram dalam peti sejuk — ia akan merosakkan proses masak.',
      },
      {
        q: 'Macam mana nak tahu Harumanis dah masak?',
        a: 'Baunya harum semerbak walaupun belum dipotong, dan isinya sedikit lembut bila ditekan perlahan di bahagian bawah buah. Kulit Harumanis kekal hijau walaupun masak — jangan tunggu ia bertukar kuning.',
      },
    ],
  },
  {
    slug: 'faq-penghantaran',
    title: 'FAQ Penghantaran Buah SyababFresh: Kawasan, Tempoh & Jaminan',
    description:
      'Soalan lazim tentang penghantaran buah segar SyababFresh — kawasan dihantar, berapa lama, cara bungkusan cold-chain, dan jaminan buah rosak.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Kawasan penghantaran',
        body: [
          'SyababFresh menghantar ke seluruh Semenanjung Malaysia. Untuk Lembah Klang (Klang Valley) — Kuala Lumpur, Selangor dan Putrajaya — penghantaran adalah dalam masa 24 jam selepas pesanan disahkan (rider/kurier hari sama). Untuk negeri-negeri lain, 1–3 hari bekerja melalui kurier rantaian sejuk.',
        ],
      },
      {
        heading: 'Macam mana buah dibungkus?',
        body: [
          'Buah sensitif seperti ceri, strawberi dan anggur dibungkus dalam cooler box bersama pek ais supaya suhu kekal rendah sepanjang perjalanan. Buah lain dibungkus dengan pelindung supaya tidak lebam. Kami pilih jenis bungkusan ikut jenis buah dan jarak penghantaran.',
        ],
      },
      {
        heading: 'Jaminan kesegaran',
        body: [
          'Setiap pesanan dilindungi jaminan kesegaran. Kalau buah sampai dalam keadaan rosak atau tidak memuaskan, hantar gambar bukti kepada kami dalam masa 24 jam selepas terima — kami akan hantar ganti atau pulangkan wang sepenuhnya, tanpa soal banyak.',
        ],
      },
    ],
    faq: [
      {
        q: 'SyababFresh hantar ke kawasan mana?',
        a: 'Seluruh Semenanjung Malaysia. Lembah Klang menerima penghantaran dalam 24 jam; negeri lain 1–3 hari bekerja melalui kurier rantaian sejuk.',
      },
      {
        q: 'Berapa kos penghantaran?',
        a: 'Kos dikira mengikut zon poskod dan berat pesanan, dan dipaparkan sebelum anda membuat bayaran di checkout. Sesetengah promosi menawarkan penghantaran percuma.',
      },
      {
        q: 'Boleh bayar COD (cash on delivery)?',
        a: 'COD tersedia untuk kawasan tertentu di Lembah Klang. Pilihan pembayaran lain: FPX online banking, kad kredit/debit dan e-dompet.',
      },
      {
        q: 'Buah sampai rosak — apa perlu saya buat?',
        a: 'Ambil gambar buah dan bungkusan, hantar kepada kami melalui halaman Bantuan atau WhatsApp dalam masa 24 jam. Kami akan ganti baru atau pulangkan wang penuh.',
      },
      {
        q: 'Boleh order hari ini, terima esok?',
        a: 'Boleh untuk Lembah Klang — pesanan yang disahkan akan sampai dalam masa 24 jam. Untuk luar Lembah Klang, jangkakan 1–3 hari bekerja.',
      },
    ],
  },
  {
    slug: 'jenis-kurma-malaysia',
    title: 'Jenis Kurma di Malaysia: Beza Ajwa, Safawi, Medjoul, Mariami & Sukkari',
    description:
      'Keliru nak pilih kurma mana? Panduan bandingkan lima jenis kurma paling popular di Malaysia — rasa, tekstur, harga dan yang mana sesuai untuk makan harian, hidangan tetamu atau hadiah.',
    updated: '2027-01',
    sections: [
      {
        heading: 'Kenapa kurma ada banyak jenis?',
        body: [
          'Kurma bukan satu buah dengan satu rasa. Sama seperti mangga ada Harumanis, Chokanan dan Kimling, kurma pun ada ratusan kultivar — dan setiap satu berbeza dari segi saiz, kelembapan, tahap manis dan tekstur. Yang sampai ke Malaysia biasanya datang dari Arab Saudi, Palestin, Tunisia, Mesir dan Libya.',
          'Perbezaan paling ketara antara satu jenis dengan yang lain ialah dua perkara: berapa lembap isinya, dan berapa pekat manisnya. Faham dua paksi ni sahaja, anda sudah boleh pilih dengan yakin.',
        ],
      },
      {
        heading: 'Ajwa — hitam, lembut, manis halus',
        body: [
          'Ajwa datang dari Madinah, dan inilah kurma yang paling dicari di Malaysia terutama menjelang Ramadan; gred besar selalunya habis dahulu, jadi lihat [panduan bila patut order kurma Ramadan](/panduan/bila-order-kurma-ramadan-2027) sebelum musim tiba. Warnanya hitam kelam dengan permukaan berkedut halus, teksturnya lembut, dan yang membezakannya: manisnya paling halus antara semua jenis dalam senarai ini. Ia tidak menyengat tekak walaupun dimakan beberapa biji berturut-turut.',
          'Sebab manisnya sederhana, Ajwa sesuai untuk orang yang rasa kurma lain terlalu manis. Ia juga digredkan mengikut saiz biji — A, AA, Large, Aliyah, Jumbo dan VIP — jadi harga banyak bergantung pada saiz, bukan rasa.',
          'Pilih Ajwa kalau: anda mahu kurma untuk dimakan setiap hari tanpa rasa memberat, atau untuk dihadiahkan kepada orang yang memang mencari kurma Madinah. [Lihat semua kurma Ajwa](/kategori/kurma-ajwa).',
        ],
      },
      {
        heading: 'Safawi — hitam memanjang, sedikit rasa karamel',
        body: [
          'Juga dari Madinah, tetapi bentuknya lebih panjang dan kulitnya lebih berkilat berbanding Ajwa. Isinya lembut dengan manis sederhana, dan ada sedikit nota karamel yang tidak ada pada Ajwa.',
          'Safawi sering jadi pilihan orang yang suka profil Ajwa tetapi mahukan sesuatu yang sedikit lebih manis dan lebih berpatutan. Di kedai kami ia ada dalam gred A (saiz asas) dan Jumbo.',
          'Pilih Safawi kalau: anda mahu kurma harian yang mudah diterima semua orang di rumah, termasuk kanak-kanak. [Lihat pilihan Safawi](/kategori/kurma-safawi).',
        ],
      },
      {
        heading: 'Medjoul — paling besar, paling berkaramel',
        body: [
          'Digelar raja kurma, dan sebaik anda pegang sebiji anda akan faham kenapa. Medjoul jauh lebih besar daripada kurma biasa, isinya sangat tebal dan lembap, dan rasanya paling hampir kepada karamel atau gula perang antara semua jenis.',
          'Kerana saiznya, satu biji Medjoul sudah cukup mengenyangkan sebagai snek. Ia juga kurma yang paling sesuai dibelah dan diisi dengan badam, keju atau mentega kacang — sesuatu yang sukar dibuat dengan kurma yang lebih kecil.',
          'Medjoul yang sampai ke Malaysia banyak datang dari Palestin. Ia lazimnya digredkan Large, Jumbo dan Super Jumbo, dan harganya naik mengikut saiz. Di kedai kami sekarang ia dijual sebagai Mix Large–Jumbo, dua saiz dalam satu pek.',
          'Pilih Medjoul kalau: anda mahu kurma yang terasa mewah, untuk dihidang kepada tetamu penting atau dijadikan hadiah tanpa perlu apa-apa hiasan tambahan. [Lihat pilihan Medjoul](/kategori/kurma-medjoul). Masih timbang antara dua kurma premium ini? Baca [Medjool vs Ajwa: mana satu untuk anda](/panduan/kurma-medjool-vs-ajwa).',
        ],
      },
      {
        heading: 'Mariami — lembut, kulit nipis, mesra semua orang',
        body: [
          'Mariami ialah kurma harian yang paling ramai kenal di Malaysia. Isinya lembut, kulitnya nipis, dan manisnya mesra tanpa terlalu pekat. Ia digredkan mengikut saiz biji: A, AA, AAA dan Jumbo.',
          'Kerana teksturnya lembut dan tidak melekit, Mariami senang dimakan kanak-kanak dan warga emas, dan senang juga dicincang masuk ke dalam smoothie, bubur atau kuih.',
          'Pilih Mariami kalau: anda mahu stok kurma tetap di rumah yang semua orang boleh makan, pada harga yang tidak membebankan. [Lihat pilihan Mariami](/kategori/kurma-mariami).',
        ],
      },
      {
        heading: 'Sukkari — paling manis, keemasan',
        body: [
          'Nama Sukkari berasal daripada perkataan gula dalam bahasa Arab, dan itu memang menggambarkan rasanya. Datang dari Arab Saudi, warnanya kuning keemasan — bukan hitam seperti Ajwa dan Safawi — dan manisnya paling jelas antara semua jenis di sini.',
          'Sukkari ada dalam dua bentuk. Versi kering lebih pejal, sedikit rangup pada gigitan pertama, dan senang dibawa ke mana-mana. Versi Rotab pula ialah kurma pada peringkat separuh masak yang masih lembap dan gebu — biasanya disimpan sejuk beku dan dimakan sejuk seperti pencuci mulut.',
          'Pilih Sukkari kalau: anda memang suka manis, atau mahu mencuba kurma dalam bentuk yang berbeza daripada kurma kering biasa. [Lihat pilihan Sukkari](/kategori/kurma-sukkari).',
        ],
      },
      {
        heading: 'Jenis lain yang patut anda tahu',
        body: [
          'Deglet Noor dari Tunisia — coklat keemasan, langsing, isinya lebih pejal dan manisnya bersih. Sesuai kalau anda tidak gemar tekstur yang terlalu lembut. Ia juga dijual dalam bentuk masih melekat pada tangkai, yang cantik untuk hidangan meja dan hadiah.',
          'Mabroom dari Madinah — panjang, langsing dan berkedut rapat. Teksturnya paling kenyal antara semua, memberi pengalaman mengunyah yang lebih lama. Kegemaran mereka yang bosan dengan kurma terlalu lembik. [Lihat kurma lain-lain](/kategori/kurma-lain-lain).',
          'Kurma muda dan segar seperti dari Libya — dipetik sebelum kering sepenuhnya, jadi teksturnya masih berair atau separuh kering bergantung gred. Ini pilihan bermusim yang hanya ada bila kiriman masuk. [Lihat kurma muda & segar](/kategori/kurma-muda-segar).',
        ],
      },
      {
        heading: 'Ringkasnya: mana satu untuk anda?',
        body: [
          'Untuk makan setiap hari tanpa rasa memberat — Ajwa atau Mariami.',
          'Untuk hidangan tetamu yang nampak menarik di dulang — Safawi Jumbo atau Medjoul.',
          'Untuk hadiah dan bingkisan — Medjoul, Ajwa gred besar, atau [gift box kurma siap bungkus](/kurma/ready-made) yang boleh dibeli dari 1 kotak. Kalau hadiah itu untuk staff, klien atau majlis dalam kuantiti besar, baca [panduan gift kurma & hamper korporat](/panduan/panduan-gift-kurma-hamper-korporat) untuk harga kotak custom dan timeline tempahan Ramadan.',
          'Untuk yang memang suka manis — Sukkari.',
          'Untuk yang tak suka kurma lembik — Deglet Noor Tunisia atau Mabroom.',
          'Kalau anda betul-betul tidak pasti, mula dengan pek 100g beberapa jenis berbeza. Lebih murah daripada membeli sekilo kurma yang akhirnya tidak menepati selera anda. [Lihat semua kurma](/kategori/kurma). Mahu cepat? [Beli kurma online](/kurma/shop) terus di kedai kurma kami, atau tempah [hamper dan gift kurma](/kurma) untuk hadiah.',
        ],
      },
      {
        heading: 'Cara simpan kurma supaya tidak mengeras',
        body: [
          'Musuh utama kurma ialah udara. Kurma yang dibiarkan dalam bungkusan terbuka akan hilang lembapan dan mengeras dalam masa beberapa hari. Pindahkan ke bekas kedap udara sebaik dibuka.',
          'Simpan di tempat sejuk dan gelap. Dalam cuaca Malaysia yang panas, peti sejuk adalah pilihan yang lebih selamat terutama untuk kurma lembap seperti Medjoul dan Ajwa gred besar.',
          'Untuk Rotab dan kurma muda yang masih lembap, simpanan sejuk beku adalah cara yang betul — keluarkan sedikit demi sedikit mengikut keperluan, dan elak mencairkan berulang kali.',
          'Kalau kurma anda sudah mengeras, ia masih boleh dimakan. Kukus sebentar atau simpan dalam bekas tertutup bersama sekeping roti selama sehari — kurma akan menyerap semula sedikit lembapan. Lihat cara [pesan buah segar online](/buah-online) di SyababFresh.',
        ],
      },
    ],
    faq: [
      {
        q: 'Kurma mana paling sesuai untuk makan setiap hari?',
        a: 'Ajwa dan Mariami. Kedua-duanya manis sederhana, jadi tidak memberat walaupun dimakan beberapa biji setiap hari. Mariami lebih berpatutan; Ajwa lebih halus rasanya.',
      },
      {
        q: 'Apa beza Ajwa dan Safawi?',
        a: 'Kedua-duanya kurma hitam dari Madinah. Ajwa lebih bulat dengan manis yang paling halus; Safawi lebih panjang, kulitnya lebih berkilat, dan ada sedikit nota karamel dengan manis yang sedikit lebih jelas.',
      },
      {
        q: 'Kenapa Medjoul lebih mahal?',
        a: 'Saiznya jauh lebih besar dan isinya lebih tebal, jadi bilangan biji sekilogram lebih sedikit. Gred Super Jumbo disaring pada saiz maksimum, dan itu menaikkan lagi harganya.',
      },
      {
        q: 'Apa maksud Rotab?',
        a: 'Rotab ialah kurma pada peringkat separuh masak — belum kering sepenuhnya, jadi isinya masih lembap dan gebu. Ia biasanya disimpan sejuk beku dan dimakan sejuk, teksturnya lebih hampir kepada pencuci mulut berbanding kurma kering.',
      },
      {
        q: 'Gred A, AA, AAA pada Mariami tu apa maksudnya?',
        a: 'Ia gred saiz. Antara ketiga-tiganya, AAA paling besar dan paling seragam bentuknya, diikuti AA, kemudian A. Rasa asasnya sama — yang berubah ialah saiz biji dan penampilan.',
      },
      {
        q: 'Kurma saya dah keras. Boleh selamatkan tak?',
        a: 'Boleh. Kukus sebentar, atau simpan dalam bekas tertutup bersama sekeping roti selama sehari supaya kurma menyerap semula sedikit lembapan. Ia masih selamat dimakan.',
      },
      {
        q: 'Kurma kena simpan dalam peti sejuk ke?',
        a: 'Untuk cuaca Malaysia, ya — terutama kurma lembap seperti Medjoul dan Ajwa gred besar. Yang paling penting ialah bekas kedap udara; udara terbuka yang membuat kurma mengeras.',
      },
    ],
  },
  {
    slug: 'panduan-kurma-ajwa',
    title: 'Panduan Kurma Ajwa: Beza Gred A, AA, Large, Jumbo, VIP & Cara Simpan',
    description:
      'Semua yang perlu anda tahu tentang kurma Ajwa Madinah — apa beza gred A, AA, Large, Aliyah, Jumbo dan VIP, gred mana untuk tujuan apa, ciri Ajwa yang biasa, dan cara simpan supaya kekal lembut.',
    updated: '2027-01',
    sections: [
      {
        heading: 'Apa itu kurma Ajwa?',
        body: [
          'Ajwa ialah kultivar kurma yang ditanam di sekitar Madinah, Arab Saudi. Ia mudah dikenali daripada rupanya: warna hitam kelam hampir seragam, permukaan berkedut halus, dan bentuk yang lebih bulat serta padat berbanding kurma panjang seperti Safawi atau Mabroom.',
          'Yang paling membezakan Ajwa bukan rupanya, tetapi rasanya. Antara semua kurma popular, Ajwa mempunyai manis yang paling halus — tidak menyengat tekak, tiada rasa karamel pekat seperti Medjoul. Sebab itulah ramai yang boleh makan beberapa biji berturut-turut tanpa rasa muak.',
          'Di Malaysia, Ajwa adalah antara kurma paling dicari, terutamanya menjelang Ramadan dan musim perayaan. Ia juga kurma yang paling kerap dipilih sebagai hadiah dan buah tangan. [Lihat semua gred Ajwa](/kategori/kurma-ajwa). Keliru antara Ajwa dan Medjool? Baca [perbandingan Medjool vs Ajwa](/panduan/kurma-medjool-vs-ajwa).',
        ],
      },
      {
        heading: 'Gred Ajwa: apa sebenarnya yang berbeza?',
        body: [
          'Ini soalan paling kerap ditanya, dan jawapannya lebih mudah daripada yang disangka: gred Ajwa ialah gred SAIZ, bukan gred rasa. Ajwa AA dan Ajwa VIP datang dari kultivar yang sama dengan profil rasa yang sama. Yang berbeza ialah saiz biji dan keseragaman bentuk.',
          'A ialah saiz asas — muat sekali suap dan paling menjimatkan. AA satu tingkat lebih berisi dan seragam. Large lebih padat. Aliyah pula pek saiz bercampur. Jumbo ketara lebih besar dengan isi yang lebih tebal. VIP pula disaring pada saiz paling besar dan bentuk paling seragam, jadi ia yang paling menonjol bila disusun dalam bekas atau dulang.',
          'Kerana rasa asasnya sama, memilih gred sebenarnya soal tujuan dan bajet — bukan soal mana lebih sedap.',
        ],
      },
      {
        heading: 'Gred mana untuk tujuan apa',
        body: [
          'Untuk makan harian dan bekalan berterusan — gred A. Ia memberi rasa Ajwa yang sama pada harga paling rendah, jadi anda boleh simpan stok tanpa fikir panjang.',
          'Untuk hidangan tetamu yang singgah — Large. Saiznya sudah cukup cantik untuk dihidang, tetapi masih berpatutan untuk dibeli kerap.',
          'Untuk majlis, jamuan dan dulang buka puasa — Jumbo. Saiz besar menyerlah bila disusun dalam bekas kaca atau dulang.',
          'Untuk hadiah dan bingkisan — gred VIP atau [gift box Ajwa siap bungkus](/kurma/ready-made). Kalau anda mahu sesuatu yang nampak berkelas tanpa perlu bungkusan tambahan, di sinilah tempatnya. Untuk hadiah syarikat atau agensi dalam kuantiti besar, Ajwa dalam kotak berjenama biasanya lebih praktikal — lihat panduan [hamper kurma korporat](/panduan/panduan-gift-kurma-hamper-korporat).',
          'Ada juga pilihan Aliyah Mix — saiz bercampur dalam satu pek. Sesuai bila anda mementingkan rasa berbanding keseragaman rupa. Kalau yang dicari harga paling rendah untuk agihan atau bekalan surau, gred A lebih menjimatkan.',
        ],
      },
      {
        heading: 'Ciri Ajwa yang biasa dilihat',
        body: [
          'Ajwa lazimnya berwarna hitam kelam yang agak seragam, dengan kedutan halus yang rapat di permukaan. Isinya lembut tetapi tidak berair, dan bila dibelah, warnanya coklat gelap.',
          'Ajwa juga tidak sepatutnya berkilat berminyak secara berlebihan. Permukaannya lebih kering dan matt berbanding kurma lembap seperti Medjoul.',
          'Perlu diingat: ciri-ciri ini berbeza sedikit mengikut musim, gred dan cara penyimpanan. Kurma dari batch yang sama pun boleh berbeza rupa. Cara paling selamat ialah membeli dari penjual yang anda percaya dan boleh dihubungi kalau ada masalah — bukan bergantung sepenuhnya pada pemeriksaan mata.',
        ],
      },
      {
        heading: 'Cara simpan supaya kekal lembut',
        body: [
          'Musuh utama Ajwa ialah udara. Kurma yang dibiarkan dalam bungkusan terbuka akan hilang lembapan dan mengeras dalam beberapa hari. Sebaik pek dibuka, pindahkan ke bekas kedap udara.',
          'Simpan di tempat sejuk dan gelap, jauh daripada cahaya matahari terus. Dalam cuaca panas Malaysia, peti sejuk adalah pilihan yang lebih selamat — terutama untuk gred besar yang isinya lebih tebal dan lembap.',
          'Kalau disimpan dalam peti sejuk, keluarkan sebentar sebelum dihidang. Ajwa yang dimakan terus dari peti terasa lebih keras daripada sepatutnya; beberapa minit di suhu bilik sudah memulihkan teksturnya.',
          'Ajwa yang sudah mengeras masih selamat dimakan. Kukus sebentar, atau simpan dalam bekas tertutup bersama sekeping roti selama sehari — kurma akan menyerap semula sedikit lembapan.',
        ],
      },
      {
        heading: 'Saiz pek mana yang berbaloi?',
        body: [
          'Pek 100g sesuai kalau anda belum pernah mencuba Ajwa, atau mahu membandingkan gred sebelum membeli banyak. Ia juga saiz yang senang dijadikan buah tangan ringkas.',
          'Pek 250g dan 500g adalah saiz kegunaan rumah — cukup untuk seminggu dua bagi kebanyakan keluarga tanpa risiko kurma terlalu lama terdedah.',
          'Pek 1kg ke atas hingga karton lebih berbaloi dari segi harga seunit, tetapi hanya kalau anda memang menghabiskannya — untuk keluarga besar, agihan surau dan masjid, majlis, atau jualan semula. Kalau tidak, kurma yang tersimpan terlalu lama akan mengeras walaupun disimpan dengan betul. Belum pasti Ajwa pilihan anda? [Banding dengan jenis kurma lain](/kategori/kurma). Untuk pesanan pantas, [beli kurma online](/kurma/shop); untuk hadiah korporat atau raya, lihat [hamper/gift kurma](/kurma).',
        ],
      },
      {
        heading: 'Bila masa terbaik untuk beli?',
        body: [
          'Permintaan kurma melonjak menjelang Ramadan, dan itu memberi kesan kepada dua perkara: harga dan ketersediaan gred besar. Gred Jumbo dan VIP biasanya yang paling cepat habis.',
          'Kalau anda merancang untuk majlis atau hadiah semasa Ramadan atau Aidilfitri, membeli awal memberi anda pilihan gred yang lebih luas. Membeli di luar musim pula selalunya lebih tenang dan stok lebih stabil.',
        ],
      },
    ],
    faq: [
      {
        q: 'Apa beza Ajwa A, AA, Large, Aliyah, Jumbo dan VIP?',
        a: 'Semuanya kurma Ajwa yang sama dengan rasa yang sama — yang berbeza hanya saiz biji dan keseragaman bentuk. A paling kecil dan paling menjimatkan; VIP disaring pada saiz paling besar dan paling seragam.',
      },
      {
        q: 'Ajwa gred besar lebih sedap ke?',
        a: 'Tidak semestinya. Gred ialah ukuran saiz, bukan rasa. Gred besar dipilih kerana penampilannya lebih menyerlah untuk hidangan dan hadiah, bukan kerana rasanya berbeza.',
      },
      {
        q: 'Ajwa Aliyah Mix tu apa?',
        a: 'Ia pek Ajwa Aliyah dengan saiz bercampur — ada yang sederhana, ada yang lebih besar. Sesuai bila rasa lebih penting daripada keseragaman rupa. Kalau bajet yang utama, gred A paling menjimatkan.',
      },
      {
        q: 'Kenapa Ajwa saya mengeras?',
        a: 'Hampir selalu kerana terdedah kepada udara. Pindahkan ke bekas kedap udara sebaik pek dibuka. Kalau sudah mengeras, kukus sebentar atau simpan sehari bersama sekeping roti dalam bekas tertutup.',
      },
      {
        q: 'Ajwa kena simpan dalam peti sejuk ke?',
        a: 'Dalam cuaca Malaysia, peti sejuk lebih selamat — terutama untuk gred besar. Yang paling penting tetap bekas kedap udara. Keluarkan sebentar sebelum makan supaya teksturnya kembali lembut.',
      },
      {
        q: 'Berapa pek patut saya beli?',
        a: 'Mulakan dengan 100g kalau belum pernah mencuba. Untuk kegunaan rumah, 250g hingga 500g paling praktikal. Pek 1kg ke atas berbaloi hanya kalau anda memang menghabiskannya — kurma yang terlalu lama tersimpan akan mengeras.',
      },
    ],
  },
  {
    slug: 'panduan-anggur-import',
    title: 'Panduan Anggur Import: Shine Muscat, Sweet Sapphire & Cara Simpan',
    description:
      'Beza lima jenis anggur import tanpa biji yang paling popular — Shine Muscat, Sweet Sapphire, Autumn Royal, Sweet Globe dan Crimson. Termasuk kenapa Shine Muscat mahal, cara kenal anggur segar dan cara simpan supaya kekal rangup.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Kenapa anggur import semua tanpa biji?',
        body: [
          'Hampir semua anggur meja yang dijual hari ini adalah kultivar tanpa biji — bukan kerana diproses, tetapi kerana memang dibiakkan begitu. Pembeli lebih suka anggur yang boleh terus dimakan tanpa perlu meludah biji, jadi ladang komersial menumpukan kultivar tanpa biji.',
          'Kulit anggur import juga nipis dan boleh dimakan. Tidak perlu dikupas — cuma bilas sebelum makan.',
        ],
      },
      {
        heading: 'Shine Muscat — hijau, wangi, paling manis',
        body: [
          'Shine Muscat ialah kultivar yang dibangunkan di Jepun dan kini turut ditanam di beberapa negara lain, jadi asalnya berbeza mengikut kiriman. Cirinya konsisten: butir hijau kekuningan yang besar, kulit nipis, dan aroma muscat yang wangi — bau bunga yang manis, sangat berbeza daripada anggur biasa.',
          'Manisnya antara yang paling tinggi dalam dunia anggur meja, tetapi bukan manis yang memualkan; ia diimbangi oleh keharuman itu. Teksturnya rangup dan padat, bukan lembik.',
          'Kenapa mahal? Tiga sebab: hasil per pokok lebih rendah berbanding kultivar biasa, ia memerlukan penjagaan lebih rapi di ladang, dan permintaannya tinggi. Harga juga berbeza ketara mengikut gred dan asal kiriman. [Lihat anggur yang ada](/kategori/anggur).',
        ],
      },
      {
        heading: 'Sweet Sapphire — ungu, berbentuk jari',
        body: [
          'Paling mudah dikenali antara semua: bentuknya memanjang seperti jari, bukan bulat. Warnanya ungu gelap hampir kehitaman dengan kulit nipis dan tekstur yang rangup.',
          'Rasanya manis pekat tanpa masam yang ketara. Kerana bentuknya yang unik dan senang dipegang, ia pilihan popular untuk platter buah, bekal sekolah dan hidangan majlis yang mahu nampak berbeza.',
        ],
      },
      {
        heading: 'Autumn Royal, Sweet Globe & Crimson',
        body: [
          'Autumn Royal — hitam keunguan, bujur dan besar, dengan manis sekata sehingga hujung tanpa masam yang mengganggu. Warna gelapnya menonjol atas pinggan buah.',
          'Sweet Globe — hijau cerah, bulat dan besar, dengan tekstur paling tegas antara semua. Gigitan pertama memang terasa bunyi rangupnya. Manisnya bersih tanpa aroma muscat.',
          'Crimson — merah menyala, rangup, manis dengan sedikit masam di hujung. Masam nipis itulah yang membuatkan ia tidak cepat memualkan, jadi ia pilihan harian yang baik dan biasanya paling berpatutan antara lima.',
        ],
      },
      {
        heading: 'Cara kenal anggur yang segar',
        body: [
          'Tengok tangkainya dahulu, bukan buahnya. Tangkai yang hijau dan lentur bermaksud anggur baru dipetik; tangkai yang coklat, kering dan rapuh bermaksud ia sudah lama dalam simpanan walaupun butirnya masih nampak elok.',
          'Butir anggur sepatutnya melekat kuat pada tangkai. Kalau banyak butir tercicir di dasar bekas, itu tanda ia sudah lama.',
          'Lapisan putih keabuan pada kulit anggur bukan habuk atau racun — itu bloom, lapisan lilin semula jadi yang dihasilkan oleh buah sendiri untuk melindungi daripada kehilangan air. Kehadirannya sebenarnya tanda anggur belum banyak dikendalikan. Ia hilang bila digosok.',
        ],
      },
      {
        heading: 'Cara simpan supaya kekal rangup',
        body: [
          'Jangan basuh sebelum simpan. Air yang tertinggal antara butir mempercepatkan kulat, dan ia juga membuang bloom yang melindungi buah. Basuh hanya bahagian yang hendak dimakan.',
          'Kekalkan anggur pada tangkainya. Butir yang ditanggalkan awal meninggalkan luka kecil di tempat sambungan, dan dari situlah reput bermula.',
          'Simpan dalam peti sejuk di dalam bekas yang ada sedikit pengudaraan — bukan plastik kedap sepenuhnya yang memerangkap lembapan, dan bukan juga terbuka luas yang membuat anggur kering berkedut.',
          'Anggur tidak bertambah manis selepas dipetik. Kalau satu kiriman kurang manis daripada yang sebelumnya, itu bukan kerana cara simpan — itu memang karakter kiriman tersebut. Baru nak mula? Panduan [beli buah online](/buah-online) terangkan apa perlu diperiksa sebelum pesan.',
        ],
      },
      {
        heading: 'Kalau anggur mula lembik',
        body: [
          'Butir yang mula berkedut masih selamat dimakan dan selalunya lebih manis kerana airnya berkurang. Kalau teksturnya sudah tidak menyenangkan, bekukan — anggur beku dimakan terus dari peti sejuk beku rasanya seperti sorbet mini, dan ia juga sesuai dimasukkan ke dalam smoothie.',
          'Buang butir yang sudah pecah atau berkulat dengan segera. Reput merebak cepat kepada butir bersebelahan dalam bekas yang sama.',
        ],
      },
    ],
    faq: [
      {
        q: 'Kenapa Shine Muscat mahal?',
        a: 'Hasil per pokok lebih rendah berbanding kultivar anggur biasa, penjagaan di ladang lebih rapi, dan permintaannya tinggi. Harga juga berbeza mengikut gred dan asal kiriman.',
      },
      {
        q: 'Anggur mana paling manis?',
        a: 'Shine Muscat, dan ia juga satu-satunya dengan aroma muscat yang wangi. Autumn Royal dan Sweet Globe manis tetapi tanpa keharuman itu; Crimson ada sedikit masam di hujung.',
      },
      {
        q: 'Serbuk putih pada anggur tu apa? Selamat ke?',
        a: 'Itu bloom — lapisan lilin semula jadi yang dihasilkan oleh anggur sendiri untuk mengurangkan kehilangan air. Ia selamat, dan kehadirannya tanda anggur belum banyak dikendalikan. Ia hilang bila digosok atau dibasuh.',
      },
      {
        q: 'Anggur kena basuh sebelum simpan ke?',
        a: 'Jangan. Air yang tertinggal antara butir mempercepatkan kulat dan membuang bloom yang melindungi buah. Basuh hanya sebelum makan.',
      },
      {
        q: 'Kenapa anggur saya cepat gugur dari tangkai?',
        a: 'Butir yang mudah tercicir menandakan anggur sudah agak lama selepas dipetik. Anggur segar melekat kuat pada tangkainya, dan tangkainya masih hijau serta lentur.',
      },
      {
        q: 'Anggur boleh dibekukan?',
        a: 'Boleh, dan ia cara terbaik menyelamatkan anggur yang mula berkedut. Dimakan terus dari peti sejuk beku rasanya seperti sorbet; sesuai juga untuk smoothie.',
      },
    ],
  },
  {
    slug: 'cara-simpan-buah-peti-sejuk',
    title: 'Cara Simpan Buah dalam Peti Sejuk Supaya Tahan Lama',
    description:
      'Bukan semua buah patut masuk peti sejuk. Panduan lengkap: buah mana kena sejuk, buah mana rosak kalau disejukkan, kenapa buah tak boleh disimpan bersama, dan kesilapan paling biasa yang buat buah cepat rosak.',
    updated: '2026-07',
    sections: [
      {
        heading: 'Kesilapan pertama: masukkan semua buah ke peti sejuk',
        body: [
          'Ramai menganggap peti sejuk memanjangkan hayat semua buah. Sebenarnya sebahagian buah tropika rosak apabila disejukkan sebelum masak — proses masaknya terhenti, teksturnya bertukar berkeras atau berair, dan rasanya jadi hambar. Kerosakan ini tidak boleh dipulihkan walaupun buah dikeluarkan semula.',
          'Peraturan mudahnya: buah yang perlu masak lagi, biarkan di suhu bilik dahulu. Setelah cukup masak, barulah masuk peti sejuk untuk memperlahankan proses seterusnya.',
        ],
      },
      {
        heading: 'Buah yang patut terus masuk peti sejuk',
        body: [
          'Semua beri dan buah berkulit nipis: ceri, anggur, strawberi, blueberry. Buah ini tidak akan masak lagi selepas dipetik — yang berlaku hanya penurunan kualiti, dan sejuk memperlahankannya. Setiap jam di suhu bilik Malaysia bermakna hayat yang hilang.',
          'Buah yang sudah dipotong, tanpa kecuali. Permukaan yang terdedah adalah pintu masuk bakteria. Simpan dalam bekas bertutup dan habiskan cepat.',
          'Buah yang sudah cukup masak dan anda belum sempat makan — mangga, avocado, pear yang sudah lembut. Menyejukkan pada tahap ini memberi anda beberapa hari tambahan.',
        ],
      },
      {
        heading: 'Buah yang biar di suhu bilik dahulu',
        body: [
          'Mangga, avocado, pisang, betik dan nanas yang masih keras. Buah ini terus masak selepas dipetik, dan proses itu memerlukan suhu bilik. Menyejukkannya terlalu awal menghentikan proses tersebut secara kekal — buah akan kekal keras tetapi tidak akan jadi manis.',
          'Cara uji kemasakan: tekan lembut di hujung tangkai. Kalau memberi sedikit, ia sudah sedia. Untuk mangga, tambah satu lagi petunjuk — hidu bahagian tangkai; mangga masak berbau wangi walaupun kulitnya masih hijau.',
          'Nak cepat masak? Simpan dalam beg kertas bersama sebiji pisang. Gas etilena daripada pisang mempercepatkan proses.',
        ],
      },
      {
        heading: 'Kenapa buah tidak patut disimpan bercampur',
        body: [
          'Sesetengah buah mengeluarkan gas etilena — antaranya pisang, mangga, betik dan avocado matang. Gas ini mempercepatkan kemasakan buah lain di sekelilingnya.',
          'Itu berguna kalau anda memang mahu buah cepat masak. Ia menjadi masalah apabila pisang diletakkan bersebelahan anggur atau ceri di dalam peti sejuk — buah yang sepatutnya tahan seminggu akan merosot dalam beberapa hari.',
          'Penyelesaian mudah: asingkan pisang dan mangga dari beri dan anggur. Tidak perlu bekas khas, cukup letak di rak berbeza.',
        ],
      },
      {
        heading: 'Basuh atau tidak?',
        body: [
          'Jangan basuh sebelum simpan. Ini peraturan yang paling kerap dilanggar, dan ia punca nombor satu buah cepat berkulat. Lembapan yang tertinggal di permukaan adalah tempat paling sesuai untuk kulat tumbuh.',
          'Basuh hanya bahagian yang hendak dimakan, tepat sebelum makan. Kalau anda terlanjur membasuh semuanya, keringkan betul-betul dengan tuala kertas sebelum menyimpan.',
        ],
      },
      {
        heading: 'Bekas yang betul',
        body: [
          'Bekas kedap sepenuhnya memerangkap lembapan yang dikeluarkan oleh buah, dan itu mempercepatkan reput. Bekas terbuka luas pula membiarkan buah kehilangan air sehingga berkedut.',
          'Yang paling sesuai ialah bekas dengan sedikit pengudaraan — bekas asal penghantaran selalunya sudah direka begitu. Alas dasarnya dengan tuala kertas untuk menyerap lembapan berlebihan, dan tukar bila basah.',
          'Jangan tindih terlalu tebal. Buah di lapisan bawah akan lebam oleh berat di atasnya, dan lebam adalah tempat reput bermula.',
        ],
      },
      {
        heading: 'Bahagian mana dalam peti sejuk?',
        body: [
          'Elakkan pintu. Suhu di situ naik turun setiap kali pintu dibuka, dan turun naik suhu lebih memudaratkan buah daripada suhu sejuk yang stabil.',
          'Bahagian paling dalam dan paling bawah — biasanya laci sayur — adalah yang paling stabil suhunya. Itulah tempat terbaik untuk buah yang sensitif.',
        ],
      },
      {
        heading: 'Bila buah mula merosot, jangan terus buang',
        body: [
          'Buah yang mula berkedut selalunya lebih manis kerana kandungan airnya berkurang. Ia masih sesuai untuk smoothie, jus, atau dibakar dalam kek dan muffin.',
          'Bekukan sebelum ia terlalu jauh. Anggur, ceri dan mangga semuanya sesuai dibekukan — potong, susun sekata atas dulang, bekukan, kemudian pindahkan ke beg kedap udara supaya tidak melekat menjadi satu ketul.',
          'Yang perlu dibuang: buah yang sudah berkulat, berbau masam seperti hendak menjadi cuka, atau berair apabila disentuh. Satu biji berkulat dalam bekas perlu dibuang segera kerana ia merebak kepada yang bersebelahan. [Lihat buah yang ada sekarang](/kategori/buah-import), atau baca [panduan lengkap beli buah online](/buah-online).',
        ],
      },
    ],
    faq: [
      {
        q: 'Semua buah kena masuk peti sejuk ke?',
        a: 'Tidak. Buah yang masih perlu masak — mangga, avocado, pisang, betik, nanas keras — biarkan di suhu bilik dahulu. Menyejukkannya terlalu awal menghentikan proses masak secara kekal. Setelah cukup masak, barulah masuk peti sejuk.',
      },
      {
        q: 'Kenapa buah saya cepat berkulat walaupun dalam peti sejuk?',
        a: 'Punca paling biasa ialah dibasuh sebelum disimpan. Lembapan yang tertinggal adalah tempat kulat tumbuh. Punca lain: bekas terlalu kedap, buah ditindih terlalu tebal, atau disimpan di pintu peti sejuk yang suhunya tidak stabil.',
      },
      {
        q: 'Boleh ke simpan pisang bersama buah lain?',
        a: 'Tidak digalakkan. Pisang mengeluarkan gas etilena yang mempercepatkan kemasakan buah di sekelilingnya. Asingkan pisang dan mangga daripada anggur, ceri dan beri.',
      },
      {
        q: 'Macam mana nak cepatkan mangga atau avocado masak?',
        a: 'Simpan dalam beg kertas bersama sebiji pisang. Gas etilena daripada pisang mempercepatkan proses. Periksa setiap hari — tekan lembut di hujung tangkai; kalau memberi sedikit, ia sudah sedia.',
      },
      {
        q: 'Bahagian mana dalam peti sejuk paling sesuai untuk buah?',
        a: 'Bahagian paling dalam dan paling bawah, biasanya laci sayur. Elakkan pintu kerana suhunya naik turun setiap kali pintu dibuka, dan turun naik suhu lebih memudaratkan daripada sejuk yang stabil.',
      },
      {
        q: 'Buah dah berkedut — masih boleh makan?',
        a: 'Boleh, dan selalunya lebih manis kerana airnya berkurang. Sesuai untuk smoothie, jus atau bakeri. Yang perlu dibuang hanya buah yang berkulat, berbau masam, atau berair apabila disentuh.',
      },
    ],
  },
  {
    // C1 (papan SEO KURMA, 3 Nov 2026) — sasaran "gift kurma", "hamper kurma", "gift kurma raya",
    // "hamper kurma korporat". Harga dari lib/gift-pricing (sheet 2027), deposit/lead time dari
    // lib/gift & lib/company — kemas kini artikel bila sheet berubah. Pautan /kurma* → kurmaPath (renderer).
    slug: 'panduan-gift-kurma-hamper-korporat',
    title: 'Panduan Gift Kurma & Hamper Kurma Korporat: Bila Sesuai, Jenis & Harga',
    description:
      'Bila sesuai beri gift kurma Raya, gift Ramadan atau hamper kurma korporat (staff, klien, majlis), jenis kurma yang sesuai untuk hadiah, harga sebenar gift box kurma custom dari RM4.90/kotak (min 50 kotak, ~2 minggu siap) dan timeline tempah untuk Ramadan & Raya 2027.',
    updated: '2027-01',
    sections: [
      {
        heading: 'Kenapa gift kurma jadi hadiah paling "selamat" di Malaysia',
        body: [
          'Ada hadiah yang cantik tetapi menyusahkan penerima: buah segar yang perlu dimakan dalam dua hari, kek yang perlu peti sejuk, barang hiasan yang akhirnya disimpan dalam almari. Gift kurma tidak ada masalah itu. Kurma tahan berbulan pada suhu bilik, diterima oleh semua peringkat umur, tiada isu pantang makanan yang biasa, dan saiznya kecil cukup untuk diletak di atas meja pejabat atau diagih ke seratus kakitangan tanpa perlu lori.',
          'Lebih penting, kurma ada makna. Ia buah yang paling dikaitkan dengan berbuka puasa dan bulan Ramadan, jadi hamper kurma yang sampai pada minggu pertama Ramadan terasa tepat pada masanya, bukan sekadar "hadiah korporat biasa". Sebab itu permintaan gift kurma di Malaysia memuncak setiap tahun dari pertengahan Januari hingga minggu pertama Ramadan, dan naik semula sedikit menjelang Raya.',
        ],
      },
      {
        heading: 'Bila sesuai beri gift kurma Raya, Ramadan, korporat atau majlis?',
        body: [
          'Ramadan — musim utama. Hadiah kurma dihantar sebelum atau pada minggu pertama puasa supaya sempat dinikmati waktu berbuka. Ramadan 1448H dijangka bermula sekitar 8 Februari 2027, jadi kebanyakan organisasi mahu kotak sampai pada minggu terakhir Januari atau minggu pertama Februari.',
          'Gift kurma Raya — untuk rumah terbuka, door gift tetamu, atau ucapan Selamat Hari Raya kepada klien dan rakan niaga. Aidilfitri 1448H dijangka awal Mac 2027. Kotak kurma berlogo dengan ucapan Raya ialah pilihan yang kemas berbanding bakul besar yang mahal dan sukar diagih.',
          'Hamper kurma korporat — penghargaan staff, hadiah kepada klien, agihan ke cawangan atau jabatan, dan cenderamata untuk lawatan rasmi. Untuk organisasi, nilai sebenar gift box kurma ialah logo dan mesej anda berada di atas meja penerima selama beberapa minggu.',
          'Majlis dan agihan — door gift kenduri atau walimah, kesyukuran, sambutan pulang umrah, program masjid dan surau, atau sumbangan ke rumah anak yatim dan asnaf. Kuantiti selalunya 50 hingga beberapa ratus kotak, dan di sinilah gift box kurma kecil (100g atau 200g) paling berbaloi.',
        ],
      },
      {
        heading: 'Hamper kurma korporat vs gift box kurma custom: apa bezanya?',
        body: [
          'Dua istilah ini sering bercampur, tetapi ia dua produk yang berbeza. Hamper kurma ialah bakul atau kotak besar berisi campuran — beberapa jenis kurma, kacang, buah kering, kadang-kadang madu atau air zamzam — dengan nilai seunit yang lebih tinggi dan kuantiti yang lebih kecil. Sesuai untuk beberapa penerima penting: bos, rakan kongsi, VIP.',
          'Gift box kurma custom pula ialah kotak berjenama anda (logo, warna, mesej) berisi satu jenis kurma dalam berat tetap 100g, 200g atau 500g, dibuat dalam kuantiti besar dari 50 hingga 2,000+ kotak. Kos seunit jauh lebih rendah, semua penerima dapat kotak yang sama kemas, dan ia mudah diagih. Inilah yang kami buat di [Custom Gift Box Kurma](/kurma): design percuma, kurma sudah termasuk, siap dicetak dan dihantar.',
          'Mahu hamper campuran yang lebih besar untuk beberapa penerima sahaja? Anda boleh gabungkan sendiri: [beli kurma online](/kurma/shop) mengikut jenis dan berat di kedai kurma kami, tambah kacang dan buah kering dari page yang sama, dan bungkus mengikut citarasa. Untuk 50 kotak ke atas, gift box custom hampir selalu lebih murah seunit dan lebih kemas.',
          'Perlu kurang daripada 50 kotak, atau tak perlukan logo? Ada pilihan ketiga: [gift box kurma ready made](/kurma/ready-made). Design kotaknya sudah sedia, boleh dibeli dari 1 kotak dalam saiz 100g hingga 1kg, bayar online dan dihantar seperti pesanan biasa tanpa menunggu proses design dan cetak.',
        ],
      },
      {
        heading: 'Jenis kurma yang sesuai untuk hadiah',
        body: [
          'Ajwa — pilihan paling popular untuk hamper kurma korporat kerana ia kurma Madinah yang paling dikenali dan manisnya halus, tidak memberat. Dalam gift box custom kami ada tiga gred: Ajwa AA, Ajwa Large (saiz lebih besar dan seragam) dan Ajwa VIP untuk tempahan pukal. Kalau penerima anda klien penting atau agensi kerajaan, Ajwa jarang salah. Baca lebih lanjut dalam [panduan kurma Ajwa](/panduan/panduan-kurma-ajwa).',
          'Mariami — lembut, berkulit nipis dan mesra semua orang termasuk kanak-kanak dan warga emas. Gred A paling berpatutan untuk kuantiti besar; gred AA lebih besar dan seragam. Pilihan selamat untuk agihan staff dan door gift majlis.',
          'Safawi — kurma Madinah yang lebih panjang dengan manis pekat dan sedikit nota karamel. Dari segi harga ia paling berbaloi dalam senarai kami, jadi ia pilihan utama bila bajet seunit ketat tetapi anda tetap mahu kurma Madinah di dalam kotak.',
          'Medjoul dan Sukkari tidak ada dalam sheet gift box custom, tetapi kedua-duanya sedap untuk hamper yang anda susun sendiri. Medjoul besar dan berkaramel, nampak mewah tanpa hiasan; Sukkari keemasan dan paling manis. Keliru beza lima jenis ini? Lihat [panduan jenis kurma di Malaysia](/panduan/jenis-kurma-malaysia) sebelum memilih.',
        ],
      },
      {
        heading: 'Harga gift kurma: berapa sebenarnya?',
        body: [
          'Harga di bawah ialah harga semasa sheet gift box custom kami (2027), per kotak, sudah termasuk kurma dan kotak berlogo anda, tanpa kos penghantaran. Harga seunit turun mengikut tier kuantiti, jadi angka yang anda lihat bergantung pada tiga perkara: jenis kurma, berat, dan berapa kotak.',
          'Kotak 100g: dari RM4.90 hingga RM17 sekotak. Contoh sebenar (harga 2027): Mariami A pada 50 kotak RM11 sekotak (RM550 kesemuanya); Safawi A pada 500 kotak RM6.50 sekotak (RM3,250); Libya/Tunisia pada 2,000 kotak RM4.90 sekotak. Ini saiz paling popular untuk door gift dan agihan staff.',
          'Kotak 200g: dari RM6 hingga RM24 sekotak. Contoh: Ajwa AA pada 100 kotak RM19 sekotak (RM1,900); Ajwa AA pada 500 kotak RM12 sekotak. Saiz yang paling kerap dipilih untuk hamper kurma korporat kepada klien.',
          'Kotak 500g: dari RM11 hingga RM40 sekotak (Medjoul paling tinggi); kebanyakan jenis bermula 500 kotak, Libya/Tunisia boleh dari 50 kotak. Untuk kuantiti lebih kecil pada berat ini, WhatsApp kami untuk sebut harga manual.',
          'Yang tidak dikenakan bayaran tambahan: khidmat reka bentuk dan proof design, serta pilihan finishing kotak (Matte, Gloss atau Soft Touch). Kuantiti minimum 50 kotak. Mahu angka tepat untuk kombinasi anda? [Kira harga gift kurma](/kurma/#kira) terus di kalkulator kami tanpa perlu daftar.',
        ],
      },
      {
        heading: 'Proses tempah dan timeline untuk Ramadan & Raya 2027',
        body: [
          'Prosesnya lima langkah: minta sebut harga (borang atau WhatsApp, beritahu kuantiti, tarikh perlu dan logo); terima sebut harga ikut kuantiti, berat dan jenis kurma; sahkan dan bayar deposit 50%, baki selepas kotak siap; semak proof design yang kami sediakan percuma, tiada cetakan sebelum anda setuju; kemudian produksi lebih kurang 2 minggu bekerja dan penghantaran ke satu atau berbilang alamat di seluruh Malaysia.',
          'Untuk Ramadan 2027, sahkan design dan deposit selewat-lewatnya 1 Februari 2027 supaya kotak siap sebelum hari pertama puasa. Lebih selamat tempah dari Disember atau awal Januari — ada ruang untuk pusingan semakan design, kuantiti besar, dan agihan ke banyak cawangan. Timeline penuh bulan demi bulan, termasuk tarikh akhir untuk runcit dan borong, ada dalam [timeline order kurma Ramadan 2027](/panduan/bila-order-kurma-ramadan-2027).',
          'Untuk gift kurma Raya, kira undur dua minggu bekerja dari tarikh anda mahu kotak sampai, kemudian tambah penampan seminggu untuk semakan design dan penghantaran. Organisasi yang buat kedua-duanya (Ramadan dan Raya) selalunya tempah sekali gus dengan dua design berbeza supaya proses sebut harga dan deposit dibuat sekali sahaja.',
          'Untuk syarikat, GLC dan agensi kerajaan yang perlukan sebut harga mengikut kuantiti dan proses perolehan yang kemas, mulakan di [gift box kurma korporat](/kurma/korporat). Mahu tengok hasil sebenar dulu? Lihat [portfolio kotak yang pernah kami hasilkan](/kurma/portfolio) untuk organisasi seperti Petronas, FGV, Yayasan Hasanah dan JPJ.',
        ],
      },
      {
        heading: 'Senarai semak sebelum tempah hamper kurma korporat',
        body: [
          'Kuantiti dan bajet seunit — tentukan dulu berapa penerima, kemudian pilih berat mengikut bajet: 100g untuk agihan ramai, 200g untuk klien, 500g untuk penerima terpilih. Ingat minimum 50 kotak.',
          'Tarikh perlu — kira undur 2 minggu bekerja dan tambah penampan. Musim Ramadan, lebih awal lebih baik.',
          'Logo dan mesej — sediakan logo dalam fail berkualiti tinggi (vektor paling baik) serta teks ucapan: Salam Ramadan, Selamat Hari Raya, atau mesej penghargaan. Tiada design siap? Hantar rujukan sahaja, pasukan reka bentuk kami yang sediakan.',
          'Alamat agihan — satu alamat ibu pejabat, atau senarai cawangan dan negeri. Kami boleh hantar ke berbilang alamat; sediakan senarai awal supaya kos penghantaran dapat dikira dalam sebut harga.',
          'Jenis kurma — kalau tidak pasti, Ajwa AA 200g ialah pilihan paling biasa untuk klien, Mariami A 100g untuk agihan staff dan majlis. Bandingkan jenis dalam [panduan jenis kurma](/panduan/jenis-kurma-malaysia), atau cuba dulu beberapa pek kecil dari [kedai kurma online](/kurma/shop) sebelum membuat keputusan untuk ratusan kotak.',
        ],
      },
    ],
    faq: [
      {
        q: 'Berapa kuantiti minimum untuk tempah gift kurma?',
        a: '50 kotak. Harga seunit turun mengikut tier kuantiti (50, 100, 200, 500, 1,000, 2,000 kotak), dan kami pernah hasilkan tempahan 2,000+ kotak untuk agihan organisasi besar.',
      },
      {
        q: 'Harga gift box kurma sudah termasuk kurma?',
        a: 'Ya. Harga per kotak (dari RM4.90 hingga RM40 mengikut jenis, berat dan kuantiti) sudah termasuk kurma Ajwa, Mariami, Safawi, Medjoul atau Libya/Tunisia serta kotak custom berlogo anda. Penghantaran dikira berasingan mengikut alamat.',
      },
      {
        q: 'Perlu bayar deposit? Berapa?',
        a: 'Deposit 50% selepas sebut harga dan design disahkan, baki selepas kotak siap. Tiada bayaran semasa minta sebut harga atau kira harga di web.',
      },
      {
        q: 'Berapa lama gift kurma siap?',
        a: 'Lebih kurang 2 minggu bekerja selepas design dan bayaran disahkan, bergantung pada kuantiti. Untuk Ramadan 2027, sahkan sebelum 1 Februari 2027.',
      },
      {
        q: 'Apa beza hamper kurma dengan gift box kurma custom?',
        a: 'Hamper ialah bakul campuran bernilai tinggi untuk beberapa penerima. Gift box custom ialah kotak berjenama anda berisi satu jenis kurma (100g, 200g atau 500g) dalam kuantiti besar — kos seunit lebih rendah dan semua penerima dapat kotak yang sama kemas.',
      },
      {
        q: 'Boleh letak logo syarikat dan ucapan Raya pada kotak?',
        a: 'Boleh. Khidmat reka bentuk percuma — hantar logo, warna dan mesej (Salam Ramadan, Selamat Hari Raya, ucapan penghargaan), kami sediakan proof dan anda sahkan dulu sebelum cetak.',
      },
      {
        q: 'Hantar ke seluruh Malaysia dan berbilang alamat?',
        a: 'Ya. Satu alamat atau berbilang alamat, contohnya agihan ke cawangan di beberapa negeri. Sediakan senarai alamat awal supaya kos penghantaran masuk dalam sebut harga.',
      },
    ],
  },
  {
    // C2 (4 Nov 2026) — frasa sasaran: "kurma medjool online", "kurma ajwa online malaysia", "beli kurma online".
    // Harga & gred = kedai semasa (DB products/variants, 2 Jan 2027); kemas kini bila harga atau gred yang dijual berubah.
    slug: 'kurma-medjool-vs-ajwa',
    title: 'Kurma Medjool vs Ajwa: Mana Satu Untuk Anda?',
    description:
      'Nak beli kurma online tapi keliru antara Medjool dan Ajwa? Bandingkan asal-usul (Lembah Jordan & Palestin vs Madinah), saiz, tekstur, manis, harga ikut gred, dan mana sesuai untuk makan harian, tetamu atau hadiah — sebelum anda order kurma Medjool online atau kurma Ajwa online Malaysia.',
    updated: '2027-01',
    sections: [
      {
        heading: 'Dua kurma paling dicari, dua dunia yang berbeza',
        body: [
          'Kalau anda taip "beli kurma online" dan tengok apa yang orang Malaysia paling kerap cari, dua nama ini sentiasa di atas: Medjool dan Ajwa. Kedua-duanya kurma premium, kedua-duanya kerap jadi hadiah, tetapi dari segi rasa, saiz dan harga mereka hampir bertentangan. Memilih yang salah bukan bermakna anda dapat kurma yang tak sedap — cuma anda bayar untuk sesuatu yang bukan selera anda.',
          'Panduan ini bandingkan kedua-duanya secara terus: dari mana asalnya, apa beza di mulut, berapa harga ikut gred, dan untuk tujuan apa setiap satu paling sesuai. Kalau anda mahu gambaran lebih luas tentang Safawi, Mariami dan Sukkari sekali, baca dulu [panduan jenis kurma di Malaysia](/panduan/jenis-kurma-malaysia).',
        ],
      },
      {
        heading: 'Asal-usul: Madinah lawan Lembah Jordan dan Palestin',
        body: [
          'Ajwa hanya satu tempat asalnya: Madinah, Arab Saudi. Pokoknya ditanam di sekitar kota itu sejak berabad lamanya, dan sebab itulah Ajwa membawa nilai yang lebih daripada sekadar buah — ia kurma Madinah yang disebut dalam hadis, dan ramai yang membelinya untuk sedekah, buah tangan dari umrah, atau juadah berbuka pertama. Pasaran Malaysia sangat biasa dengan Ajwa; ia jenis kurma yang paling kerap diminta menjelang Ramadan.',
          'Medjool (juga dieja Medjoul) pula ada cerita yang lebih jauh. Kultivar ini asalnya dari Tafilalet, Maghribi, kemudian dibawa dan ditanam secara besar-besaran di Lembah Jordan — merangkumi Jordan dan Palestin — serta California. Tanah dan cuaca Lembah Jordan menghasilkan Medjool yang paling besar dan paling lembap, dan inilah yang paling banyak sampai ke Malaysia. Medjool yang kami jual datang dari Palestin. [Lihat kurma Medjool Palestin](/kategori/kurma-medjoul).',
          'Jadi secara ringkas: Ajwa ialah kurma tradisi dengan satu sumber, Medjool ialah kurma moden yang dipilih kerana saiz dan kemewahannya. Perbezaan asal ini menjelaskan hampir semua perbezaan lain di bawah.',
        ],
      },
      {
        heading: 'Beza saiz, tekstur dan manis',
        body: [
          'Saiz ialah beza yang paling ketara. Sebiji Medjool gred Jumbo boleh sebesar ibu jari orang dewasa, dengan isi yang tebal dan biji yang kecil berbanding isinya. Ajwa pula bulat, padat dan jauh lebih kecil — dua hingga tiga biji Ajwa lebih kurang sama berat dengan sebiji Medjool. Kalau anda letak kedua-duanya atas satu dulang, Medjool yang akan menarik mata dahulu.',
          'Tekstur pula berbeza arah. Medjool lembap dan berisi, kadangkala hampir seperti gula-gula lembut; bila dibelah, isinya berkilat dan melekit sedikit di jari. Ajwa lembut juga, tetapi lebih kering dan lebih kenyal, dengan kulit nipis berkedut halus yang tidak melekit. Sebab itu Ajwa lebih senang dimakan sambil berjalan atau dibawa dalam beg, manakala Medjool lebih sesuai dihidang dan dinikmati perlahan-lahan.',
          'Manis ialah paksi yang paling penting untuk selera. Medjool paling hampir kepada karamel atau gula perang — pekat, kaya, dan sebiji sudah cukup untuk hilangkan rasa nak makan manis. Ajwa pula manisnya paling halus antara kurma popular; ia tidak menyengat tekak walaupun dimakan lima enam biji berturut-turut. Kalau anda rasa kebanyakan kurma terlalu manis, Ajwa ialah jawapannya. Kalau anda mahu kurma yang terasa seperti pencuci mulut, pilih Medjool.',
        ],
      },
      {
        heading: 'Harga dan gred: apa yang anda bayar sebenarnya',
        body: [
          'Kedua-dua kurma ini digredkan ikut saiz biji, bukan ikut rasa — lazimnya Large, Jumbo dan Super Jumbo untuk Medjool; A, AA, Large, Aliyah, Jumbo dan VIP untuk Ajwa. Rasa asas dalam satu kultivar lebih kurang sama; yang naik bersama gred ialah saiz, keseragaman dan rupa di atas dulang. Jadi kalau kurma itu untuk dimakan sendiri, gred rendah bukan pilihan yang salah.',
          'Di kedai kami pada Januari 2027, harga sekilo Ajwa ialah RM39 untuk gred A, RM49 AA, RM59 Large, dan RM69 untuk Aliyah, Jumbo dan VIP. Medjool Palestin dijual sebagai Mix Large–Jumbo, iaitu dua saiz dalam satu pek, pada RM79 sekilo. Untuk mencuba, Ajwa Large ada dalam pek 100g (RM5.90) dan Medjool dalam pek 250g (RM19.75). Harga boleh berubah ikut kiriman dan musim, jadi semak harga semasa pada page produk sebelum order.',
          'Dua perkara yang mengubah nilai sebenar: pertama, sekilo Medjool mengandungi lebih sedikit biji berbanding sekilo Ajwa kerana saiznya, jadi harga per biji Medjool lebih tinggi. Kedua, beza sekilo antara Ajwa gred tinggi dan Medjool hanya sekitar RM10 — pada tahap itu, pilihan anda lebih bergantung pada tujuan daripada bajet. Kalau bajet yang utama, harga Ajwa gred A kira-kira separuh harga Medjool. [Lihat semua gred Ajwa](/kategori/kurma-ajwa), dan untuk pecahan gred yang lebih terperinci baca [panduan kurma Ajwa](/panduan/panduan-kurma-ajwa).',
        ],
      },
      {
        heading: 'Untuk makan harian: Ajwa lebih mesra, Medjool lebih mengenyangkan',
        body: [
          'Untuk kurma yang anda makan setiap pagi atau setiap kali berbuka, Ajwa biasanya pilihan yang lebih praktikal. Manisnya sederhana, ia tidak memberat, senang disimpan pada suhu bilik dalam bekas kedap udara, dan gred A atau Large sudah lebih daripada cukup untuk kegunaan sendiri. Ramai yang kekalkan stok Ajwa sepanjang tahun atas sebab inilah.',
          'Medjool pula lebih sesuai sebagai snek yang berdiri sendiri. Sebiji selepas senaman, sebiji dibelah dan diisi dengan badam atau mentega kacang, atau sebiji sebagai pengganti pencuci mulut selepas makan malam. Kerana saiz dan kandungan gulanya, sebiji Medjool sudah mengenyangkan seperti dua tiga biji kurma biasa — jadi ia kurma untuk dinikmati perlahan, bukan dikunyah sedozen tanpa sedar.',
          'Untuk kanak-kanak dan warga emas, kedua-duanya boleh; cuma Medjool perlu dibelah dan dibuang biji dahulu kerana saiz dan kelekitannya, manakala Ajwa lebih senang dimakan terus.',
        ],
      },
      {
        heading: 'Untuk tetamu dan hadiah: Medjool nampak mewah, Ajwa bermakna',
        body: [
          'Bila kurma itu untuk orang lain, pertimbangannya bertukar. Di atas dulang hidangan, Medjool gred besar adalah kurma yang paling cepat menarik perhatian — besar, berkilat, dan terasa mewah walaupun tanpa hiasan. Kalau anda hidang kurma kepada tetamu penting, rakan niaga, atau pada majlis di mana rupa hidangan itu penting, Medjool jarang mengecewakan.',
          'Ajwa pula menang dari segi makna. Untuk hadiah kepada ibu bapa, guru, jiran yang baru pulang dari umrah, atau mana-mana penerima yang menghargai kurma Madinah, Ajwa gred Jumbo atau VIP dalam kotak yang kemas membawa mesej yang Medjool tidak dapat sampaikan. Sebab itu Ajwa adalah pilihan paling kerap untuk hamper kurma Ramadan dan buah tangan. Mahu yang siap berkotak? Ajwa dan Medjoul ada dalam [gift box kurma ready made](/kurma/ready-made), boleh dibeli dari 1 kotak.',
          'Untuk hadiah korporat dalam kuantiti besar — staff, klien, agensi — pilihan biasanya jatuh kepada Ajwa dalam kotak berjenama kerana kosnya lebih terkawal seunit dan maknanya lebih universal. Kalau itu yang anda cari, lihat [gift box kurma custom dengan logo anda](/kurma), yang sudah termasuk kurma, design percuma dan penghantaran seluruh Malaysia. Butiran harga, kuantiti minimum dan timeline Ramadan ada dalam [panduan gift kurma & hamper kurma korporat](/panduan/panduan-gift-kurma-hamper-korporat).',
        ],
      },
      {
        heading: 'Beli kurma online: apa perlu semak sebelum order Medjool atau Ajwa',
        body: [
          'Sama ada anda mahu kurma Medjool online atau kurma Ajwa online Malaysia, tiga perkara yang patut anda semak sebelum tekan bayar. Pertama, gred dinyatakan dengan jelas — "Ajwa" tanpa gred biasanya bermaksud gred asas (A), dan harga patut mencerminkannya. Kedua, negara asal disebut; Medjool dari Lembah Jordan atau Palestin, Ajwa dari Madinah. Ketiga, berat bersih dan tarikh pembungkusan, kerana kurma yang terlalu lama di rak akan mengeras walaupun belum tamat tempoh.',
          'Kalau anda belum pasti yang mana lebih kena dengan selera, cara paling murah ialah beli pek kecil kedua-duanya dahulu — Ajwa Large 100g dan Medjool 250g berjumlah RM25.65 (harga Januari 2027, belum termasuk penghantaran), jauh lebih jimat daripada membeli sekilo kurma yang akhirnya tidak habis. Semua pilihan Medjool, Ajwa dan kurma lain ada dalam satu page di [kedai kurma online kami](/kurma/shop); pilih saiz, tambah ke troli, bayar online dan kami pos terus ke rumah. Kalau belian ini untuk Ramadan, semak dulu [bila patut order untuk Ramadan 2027](/panduan/bila-order-kurma-ramadan-2027) supaya bungkusan sampai sebelum hari pertama puasa.',
        ],
      },
      {
        heading: 'Cara simpan Medjool dan Ajwa supaya tahan lama',
        body: [
          'Kedua-duanya tahan lama, tetapi Medjool lebih cerewet kerana kandungan airnya lebih tinggi. Dalam cuaca Malaysia, simpan Medjool dalam bekas kedap udara di dalam peti sejuk — ia kekal lembap dan berkilat berbulan-bulan, dan rasanya lebih sedap dimakan sejuk. Dibiarkan pada suhu bilik dalam bungkusan terbuka, permukaannya boleh mula bergula dan mengeras dalam beberapa minggu.',
          'Ajwa lebih stabil. Bekas kedap udara di tempat sejuk dan gelap sudah memadai untuk kegunaan harian, dan peti sejuk untuk simpanan lebih lama, terutama gred besar yang lebih lembap. Untuk kedua-duanya, elakkan membiarkan bungkusan terbuka — udara, bukan masa, yang membuat kurma mengeras. Kalau ia sudah mengeras, kukus sebentar atau simpan semalaman bersama sekeping roti dalam bekas tertutup; kurma akan menyerap semula sedikit lembapan dan masih selamat dimakan.',
        ],
      },
    ],
    faq: [
      {
        q: 'Medjool atau Ajwa, mana lebih manis?',
        a: 'Medjool. Rasanya pekat seperti karamel atau gula perang. Ajwa manisnya paling halus antara kurma popular, jadi lebih sesuai untuk orang yang rasa kurma lain terlalu manis.',
      },
      {
        q: 'Berapa harga kurma Ajwa dan Medjool sekilo?',
        a: 'Di kedai SyababFresh pada Januari 2027: Ajwa gred A RM39, AA RM49, Large RM59, dan Aliyah, Jumbo atau VIP RM69 sekilo. Medjool Palestin (Mix Large–Jumbo) RM79 sekilo. Harga belum termasuk penghantaran dan boleh berubah ikut kiriman, jadi semak page produk sebelum order.',
      },
      {
        q: 'Kenapa Medjool lebih mahal per biji berbanding Ajwa?',
        a: 'Saiznya dua hingga tiga kali lebih besar, jadi sekilo Medjool mengandungi lebih sedikit biji. Harga sekilo Medjool hanya sekitar RM10 lebih tinggi daripada Ajwa gred Jumbo atau VIP; yang jauh berbeza ialah harga per biji.',
      },
      {
        q: 'Medjool dari mana sebenarnya?',
        a: 'Kultivar Medjool berasal dari Maghribi, tetapi yang paling banyak sampai ke Malaysia ditanam di Lembah Jordan, iaitu Jordan dan Palestin. Medjool di kedai kami datang dari Palestin.',
      },
      {
        q: 'Kurma mana lebih sesuai untuk hadiah?',
        a: 'Medjool gred besar kalau anda mahu hadiah yang nampak mewah di atas dulang. Ajwa gred besar kalau penerima menghargai kurma Madinah dan maknanya. Untuk hadiah korporat kuantiti besar, Ajwa dalam kotak berjenama biasanya pilihan paling praktikal.',
      },
      {
        q: 'Boleh beli kurma Medjool online dan Ajwa online dalam satu order?',
        a: 'Boleh. Kedua-duanya ada di kedai kurma online kami di /kurma/shop bersama Safawi, Mariami dan Sukkari — pilih saiz, tambah ke troli dan bayar sekali. Pek kecil (Ajwa dari 100g, Medjool dari 250g) sesuai untuk mencuba sebelum beli sekilo.',
      },
      {
        q: 'Medjool kena simpan dalam peti sejuk ke?',
        a: 'Ya, untuk cuaca Malaysia. Medjool lebih lembap daripada Ajwa, jadi bekas kedap udara di dalam peti sejuk mengekalkan teksturnya berbulan-bulan. Ajwa boleh disimpan pada suhu bilik dalam bekas kedap udara untuk kegunaan harian.',
      },
    ],
  },
  {
    // C3 (5 Nov 2026) — frasa sasaran: "beli kurma online", "gift kurma", "hamper kurma korporat".
    // Tarikh & angka dari sumber sedia ada: Ramadan ±8 Feb 2027 & deadline gift 1 Feb 2027 (GIFT_FAQ/RAMADAN di lib/gift-copy),
    // deposit 50% (DEFAULT_DEPOSIT_PCT), lead time ~2 minggu, min 50 kotak; kurier 24j Lembah Klang / 1–3 hari bekerja & COD
    // (faq-penghantaran, SHOP_FAQ); karton borong 3–5kg (SHOP_FAQ/borong-copy). Kemas kini bila tarikh rasmi/deadline berubah.
    slug: 'bila-order-kurma-ramadan-2027',
    title: 'Bila Patut Order Kurma untuk Ramadan 2027? (Timeline Lengkap)',
    description:
      'Ramadan 1448H dijangka bermula 8 Februari 2027. Timeline lengkap bila patut beli kurma online untuk rumah, bila peniaga perlu order borong, tarikh akhir sahkan gift kurma dan hamper kurma korporat (1 Februari 2027), dan cara simpan stok supaya tahan hingga Syawal.',
    updated: '2027-01',
    sections: [
      {
        heading: 'Ramadan 2027 dijangka bermula 8 Februari: kenapa tarikh order anda penting',
        body: [
          'Ramadan 1448H dijangka bermula sekitar 8 Februari 2027, tertakluk kepada pengumuman rasmi. Bagi kebanyakan rumah di Malaysia, kurma ialah barang pertama yang dicari bila Ramadan menghampiri, dan setiap tahun corak yang sama berulang: pembeli yang order awal dapat gred dan saiz yang mereka mahu, pembeli yang order pada minggu terakhir terpaksa ambil apa yang tinggal.',
          'Sebabnya mudah. Ajwa, Medjoul dan Safawi bukan ditanam di sini; ia diimport dalam kiriman bermusim, dan gred besar yang paling dicari untuk hadiah dan tetamu selalunya habis dahulu. Pada masa sama, kurier seluruh Malaysia menerima lonjakan bungkusan pada minggu terakhir sebelum puasa, jadi tempoh penghantaran yang biasanya 1–3 hari bekerja boleh menjadi lebih lama.',
          'Artikel ini menyusun timeline undur yang praktikal untuk rumah, peniaga dan syarikat, berpandukan proses sebenar kedai kami dan tempoh kurier biasa, bukan andaian.',
        ],
      },
      {
        heading: 'Timeline undur: November hingga minggu pertama Ramadan',
        body: [
          'November hingga Disember 2026: fasa survey dan order awal. Ini masa terbaik untuk mencuba jenis kurma yang anda belum biasa; pek kecil Ajwa (dari 100g) atau Medjoul (dari 250g) cukup untuk rasa sebelum beli sekilo. Kalau anda sudah tahu apa yang anda mahu, order terus; kurma tahan berbulan-bulan dalam bekas kedap udara, jadi tiada rugi menyimpan awal.',
          'Awal hingga pertengahan Januari 2027: tetingkap paling selamat untuk order runcit dan borong. Stok Ramadan sudah masuk, pilihan masih lengkap, dan kurier belum sesak. Pesanan yang disahkan dalam tempoh ini sampai ke Lembah Klang dalam 24 jam dan ke negeri lain, termasuk Sabah dan Sarawak, dalam 1–3 hari bekerja.',
          'Akhir Januari 2027: panggilan terakhir untuk penghantaran pos dan kurier. Pesanan yang dibuat sebelum 31 Januari masih selamat sampai sebelum 8 Februari ke hampir semua alamat, dengan 1–3 hari bekerja kurier ditambah penampan musim. Selepas itu, Sabah, Sarawak dan kawasan pedalaman menjadi tidak pasti.',
          'Februari 2027: minggu-minggu terakhir, bergantung lokasi. Lembah Klang masih boleh dihantar dalam 24 jam, dan COD tersedia untuk kawasan tertentu. Untuk kawasan lain, pilihan paling selamat ialah ambil sendiri di premis kami di Bandar Baru Bangi; WhatsApp dahulu untuk sahkan stok dan masa. Jangan harapkan pos untuk pesanan yang dibuat pada minggu pertama Ramadan.',
        ],
      },
      {
        heading: 'Gift kurma dan hamper kurma korporat: sahkan sebelum 1 Februari',
        body: [
          'Gift box kurma custom mengikut jadual yang berbeza daripada beli kurma untuk rumah, kerana ada proses design, cetakan dan pembungkusan sebelum kotak boleh dihantar. Ikut proses sebenar kami: design dan deposit 50% perlu disahkan dahulu, kemudian produksi mengambil lebih kurang 2 minggu bekerja, bergantung pada kuantiti.',
          'Oleh itu tarikh akhir untuk gift kurma Ramadan 2027 ialah 1 Februari 2027. Sahkan design dan deposit selewat-lewatnya pada tarikh itu supaya kotak siap sebelum hari pertama puasa. Mula dari Disember atau awal Januari kalau kuantiti besar, perlu beberapa pusingan semakan design, atau agihan ke berbilang alamat seperti cawangan.',
          'Untuk syarikat, GLC dan agensi kerajaan, hamper kurma korporat bermula serendah 50 kotak dan boleh sehingga 2,000 kotak lebih, dengan harga sudah termasuk kurma (Ajwa, Mariami atau Safawi) dan khidmat reka bentuk percuma. Kira harga ikut kuantiti di page [gift kurma custom](/kurma), atau terus ke page [hamper kurma korporat](/kurma/korporat) untuk sebut harga rasmi. Panduan penuh harga dan proses ada dalam [panduan gift kurma & hamper korporat](/panduan/panduan-gift-kurma-hamper-korporat).',
          'Terlepas tarikh itu, atau perlukan kurang daripada 50 kotak? [Gift box kurma ready made](/kurma/ready-made) guna design kotak sedia ada: beli dari 1 kotak, tiada proses design atau deposit, dan dihantar seperti pesanan runcit biasa. Ikut tarikh kurier runcit di atas, iaitu order sebelum 31 Januari untuk kebanyakan alamat.',
        ],
      },
      {
        heading: 'Borong atau runcit: bila masing-masing patut order',
        body: [
          'Runcit sesuai untuk rumah, hadiah individu dan majlis kecil: anda pilih jenis dan saiz, bayar sekali, dan bungkusan dihantar terus ke alamat. Tetingkap terbaik ialah awal hingga pertengahan Januari, tetapi tiada halangan untuk [beli kurma online](/kurma/shop) lebih awal kalau anda mahu kunci gred yang anda suka.',
          'Borong ialah untuk peniaga: kedai runcit dan kafe, peniaga bazar Ramadan, ejen dan stokis, serta masjid, NGO dan jawatankuasa iftar. Kurma borong dijual ikut karton 3–5kg (5kg sekarton untuk kebanyakan jenis, Sukkari 3kg) dengan harga mengikut kuantiti. Peniaga bazar patut order paling awal sekali, kerana stok perlu diterima, disusun semula dan dilabel sebelum bazar mula pada hari pertama Ramadan.',
          'Cadangan kami untuk borong: mohon senarai harga dari November atau Disember, sahkan kuantiti karton dalam Januari, dan pastikan penghantaran pertama diterima sebelum akhir Januari. Pra-tempah Ramadan, bila dibuka, dipaparkan di page [kurma borong](/kurma/borong); mohon senarai harga di sana atau WhatsApp pasukan borong.',
        ],
      },
      {
        heading: 'Jenis kurma mana untuk Ramadan?',
        body: [
          'Ajwa dari Madinah ialah kurma yang paling dicari menjelang Ramadan: hitam, lembut, manis halus, dan selalu dipilih untuk berbuka dan hadiah yang bermakna. Safawi juga dari Madinah, hitam memanjang dengan sedikit nota karamel, dan lebih berpatutan untuk stok harian sebulan. Medjoul paling besar dan berisi, rasa paling berkaramel, sesuai untuk dulang tetamu dan hadiah yang nampak mewah.',
          'Mariami ialah kurma harian yang lembut berkulit nipis, mesra kanak-kanak dan warga emas, dan biasanya pilihan paling praktikal untuk keluarga besar. Sukkari dari Arab Saudi berwarna keemasan dan paling manis, ada versi kering dan Rotab yang lembut.',
          'Campuran yang praktikal: satu kurma harian (Mariami atau Safawi) untuk berbuka setiap hari dan satu kurma istimewa (Ajwa atau Medjoul) untuk tetamu. Panduan penuh setiap jenis ada dalam [jenis kurma di Malaysia](/panduan/jenis-kurma-malaysia), dan kalau pilihan anda antara dua yang paling popular, baca [Medjool vs Ajwa: mana satu untuk anda](/panduan/kurma-medjool-vs-ajwa).',
        ],
      },
      {
        heading: 'Simpan stok kurma Ramadan supaya tahan sampai Syawal',
        body: [
          'Sebab utama kurma mengeras bukan tempoh simpanan, tetapi udara. Pek yang dibiarkan terbuka hilang lembapan dalam beberapa hari. Sebaik pek dibuka, pindahkan ke bekas kedap udara dan simpan di tempat sejuk dan gelap, jauh dari cahaya matahari terus.',
          'Dalam cuaca Malaysia, peti sejuk lebih selamat untuk kurma lembap seperti Medjoul dan Ajwa gred besar; dalam bekas kedap udara, teksturnya kekal berbulan-bulan. Ajwa dan Safawi gred biasa boleh disimpan pada suhu bilik dalam bekas tertutup. Rotab dan kurma muda disimpan sejuk beku dan dikeluarkan sedikit demi sedikit.',
          'Untuk stok sebulan, bahagikan kepada bekas kecil mengikut minggu supaya bekas utama tidak kerap dibuka. Kurma yang sudah mengeras masih boleh dimakan: kukus sebentar atau simpan semalaman bersama sekeping roti dalam bekas tertutup. Dengan cara ini, kurma yang dibeli pada Januari masih elok hingga Syawal.',
        ],
      },
      {
        heading: 'Senarai semak ringkas sebelum anda order',
        body: [
          'Rumah dan hadiah individu: tetapkan jenis dan saiz pada November atau Disember, order sebelum pertengahan Januari, dan simpan dalam bekas kedap udara. Peniaga: mohon harga borong dari November, terima karton pertama sebelum akhir Januari. Syarikat dan agensi: sahkan design dan deposit gift box sebelum 1 Februari 2027, lebih awal untuk kuantiti besar atau berbilang alamat.',
          'Pengumuman rasmi tarikh Ramadan boleh berbeza sehari dua; kalau ragu, order lebih awal. Kurma tidak rosak kerana disimpan tiga minggu lebih awal, tetapi stok yang habis dan kurier yang lewat tidak boleh diundur.',
        ],
      },
    ],
    faq: [
      {
        q: 'Bila tarikh akhir order kurma supaya sampai sebelum Ramadan 2027?',
        a: 'Untuk penghantaran kurier ke seluruh Malaysia, order sebelum 31 Januari 2027 adalah selamat (1–3 hari bekerja ditambah penampan musim). Lembah Klang lebih longgar kerana penghantaran 24 jam. Untuk gift box custom, tarikh akhir sahkan design dan deposit ialah 1 Februari 2027.',
      },
      {
        q: 'Boleh pre-order kurma awal untuk Ramadan?',
        a: 'Boleh, dan digalakkan. Runcit: order di kedai kurma online kami bila-bila masa; pesanan dihantar terus dan kurma tahan berbulan-bulan dalam bekas kedap udara. Borong: pra-tempah Ramadan melalui page kurma borong atau WhatsApp. Gift box: tempah dari Disember atau awal Januari.',
      },
      {
        q: 'Berapa lama kurma tahan disimpan?',
        a: 'Dalam bekas kedap udara di tempat sejuk dan gelap, kurma kering seperti Ajwa dan Safawi tahan berbulan-bulan. Medjoul dan Ajwa gred besar paling elok dalam peti sejuk dan kekal berbulan-bulan juga. Stok yang dibeli pada Januari mudah bertahan hingga Syawal; musuhnya ialah udara dan haba, bukan masa.',
      },
      {
        q: 'Bila tarikh akhir untuk gift kurma dan hamper kurma korporat?',
        a: 'Sahkan design dan deposit 50% selewat-lewatnya 1 Februari 2027. Produksi mengambil lebih kurang 2 minggu bekerja selepas itu. Kuantiti besar atau agihan ke berbilang alamat patut dimulakan dari Disember.',
      },
      {
        q: 'Peniaga bazar patut order borong bila?',
        a: 'Mohon senarai harga dari November atau Disember, sahkan kuantiti karton dalam Januari, dan terima penghantaran pertama sebelum akhir Januari supaya ada masa untuk susun semula pek sebelum bazar mula. Kurma borong dijual ikut karton 3–5kg.',
      },
      {
        q: 'Terlepas tarikh, masih boleh dapat kurma sebelum Ramadan?',
        a: 'Bergantung lokasi. Lembah Klang masih boleh menerima penghantaran dalam 24 jam dan COD di kawasan tertentu sehingga hari-hari terakhir. Untuk kawasan lain, WhatsApp kami untuk sahkan stok dan pilihan ambil sendiri di Bandar Baru Bangi; penghantaran pos pada minggu pertama Ramadan tidak dijamin sampai sebelum puasa bermula.',
      },
    ],
  },
]

export function getArtikel(slug: string) {
  return ARTIKEL.find((a) => a.slug === slug)
}
