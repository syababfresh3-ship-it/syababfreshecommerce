import { DEFAULT_DEPOSIT_PCT } from '@/lib/gift'
import { rm, sheetPriceRange } from '@/lib/gift-pricing'

// Copy variants untuk landing page gift box — satu per angle iklan FB (message match).
// Setiap angle = hero copy berbeza; galeri, calculator, FAQ, testimoni dikongsi.

// Harga "serendah RM__" ikut tier terendah sheet semasa (lib/gift-pricing.ts) — dulu hardcode RM4.50 (sheet 2026)
const FROM_PRICE = rm(sheetPriceRange().low)

export interface GiftLandingCopy {
  slug: string          // route: /kurma/<slug> (kecuali 'default' → /kurma)
  eyebrow: string
  headlineBefore: string
  headlineHighlight: string
  headlineAfter?: string
  sub: string
  metaTitle: string
  metaDesc: string
}

export const GIFT_VARIANTS: Record<string, GiftLandingCopy> = {
  default: {
    slug: 'default',
    eyebrow: 'Custom Gift Box · Ramadan 1448H',
    headlineBefore: 'Hadiah kurma yang buat jenama anda ',
    headlineHighlight: 'diingati.',
    sub: 'Gift kurma & hamper kurma premium dengan design & logo syarikat anda. Untuk korporat, agensi & individu — termasuk kurma, siap dicetak & dihantar.',
    metaTitle: 'Gift Box Kurma Custom — Hadiah Ramadan Korporat | SyababFresh',
    metaDesc: 'Gift kurma & hamper kurma premium dengan design & logo syarikat anda. Termasuk kurma, siap dicetak & dihantar. Kira harga & terus WhatsApp.',
  },
  ramadan: {
    slug: 'ramadan',
    eyebrow: 'Ramadan 1448H',
    headlineBefore: "Hantar 'Salam Ramadan' yang ",
    headlineHighlight: 'tak dilupakan.',
    sub: 'Gift box kurma custom dengan nama & logo anda — hadiah Ramadan istimewa untuk pelanggan, staff & rakan niaga. Tempah awal sebelum kehabisan slot.',
    metaTitle: 'Gift Box Kurma Ramadan Custom — Hadiah Raya Berjenama | SyababFresh',
    metaDesc: 'Gift kurma Raya & hamper kurma Ramadan custom dengan logo anda. Untuk pelanggan, staff & rakan niaga. Termasuk kurma, siap dihantar. Kira harga & WhatsApp.',
  },
  premium: {
    slug: 'premium',
    eyebrow: 'Premium Custom Box',
    headlineBefore: 'Jadikan jenama anda nampak ',
    headlineHighlight: 'premium.',
    sub: 'Gift box kurma mewah, custom penuh — reka bentuk, logo & mesej anda sendiri. Kualiti cetakan & kurma yang buat orang pandang dua kali.',
    metaTitle: 'Gift Box Kurma Premium Custom — Mewah & Berjenama | SyababFresh',
    metaDesc: 'Gift box kurma premium custom penuh — design, logo & mesej anda. Kualiti terbaik, siap dihantar. Kira harga & WhatsApp.',
  },
  jimat: {
    slug: 'jimat',
    eyebrow: 'Harga Terbaik',
    headlineBefore: 'Gift box kurma custom serendah ',
    headlineHighlight: FROM_PRICE,
    headlineAfter: ' sekotak.',
    sub: 'Termasuk kurma + kotak berjenama anda. Lagi banyak kuantiti, lagi murah seunit. Mula dari 50 kotak sahaja — kira harga anda di bawah.',
    metaTitle: `Gift Box Kurma Custom Murah — Dari ${FROM_PRICE}/Kotak | SyababFresh`,
    metaDesc: `Gift box kurma custom termasuk kurma, dari ${FROM_PRICE}/kotak. Lagi banyak lagi murah. Min 50 kotak. Kira harga & WhatsApp.`,
  },
}

export const GIFT_ANGLES = Object.keys(GIFT_VARIANTS).filter(k => k !== 'default')

// Angle 'korporat' & 'agensi' kini satu LP trust statik (/kurma/korporat; /kurma/agensi → redirect),
// 'borong' = LP kurma borong statik (/kurma/borong) — bukan varian GiftLanding (elak prerender pendua).
// Senarai ini untuk /api/kurma/lead (CAPI).
export const LEAD_ANGLES = [...GIFT_ANGLES, 'korporat', 'borong', 'shop']

// Teks WhatsApp pra-isi LP gift box (FAB, header KurmaNav, /studio, /portfolio) — satu sumber.
export const GIFT_WA_TEXT = 'Salam Syabab Dates 👋\n\nSaya berminat dengan Custom Gift Box Kurma. Boleh bantu sebut harga?\n\nHantar ke (negeri/bandar): ___\nNama syarikat / agensi: ___\nPerlu menjelang (tarikh): ___'

// Urgency: deadline tempah untuk Ramadan 1448H (~18 Feb 2027; lead time produksi ~2 minggu).
// Pemilik boleh laraskan tarikh ini. Bila lepas deadline, countdown auto-sorok.
export const RAMADAN = {
  deadline: '2027-02-01T23:59:00+08:00',
  // Sebab urgency yang BENAR (lead time produksi ~2 minggu, lihat FAQ) — bukan "slot terhad" tanpa asas.
  label: 'Tempah awal untuk Ramadan 1448H (lead time ~2 minggu) — baki masa:',
}

// Satu sumber senarai klien — dikongsi LP (gift-landing) & /portfolio supaya tak bercapah.
export const GIFT_CLIENTS = ['Petronas', 'FGV', 'Aexis', 'Hertz', 'GAINS Education', 'BPMB', 'UMPSA', 'Yayasan Hasanah', 'JPJ', 'DIVO', 'ECMS', 'Roadstone']

// `link` pilihan — UI sahaja (corak sama ShopFaq di lib/kurma-shop); faqPageSchema kekal baca q/a.
export interface GiftFaq { q: string; a: string; link?: { host: 'kurma' | 'shop'; path: string; label: string } }
export const GIFT_FAQ: GiftFaq[] = [
  { q: 'Berapa kuantiti minimum untuk tempah?', a: 'Serendah 50 kotak. Lagi banyak kuantiti, lagi murah harga seunit — boleh tempah sehingga 2,000+ kotak.',
    link: { host: 'kurma', path: '/ready-made', label: 'Kurang 50 kotak? Gift box kurma ready made, dari 1 kotak' } },
  { q: 'Harga sudah termasuk kurma?', a: 'Ya. Harga yang dipaparkan sudah termasuk kurma (Ajwa, Mariami atau Safawi) + kotak custom berjenama anda. Penghantaran dikira berasingan.',
    link: { host: 'shop', path: '/panduan/panduan-gift-kurma-hamper-korporat', label: 'Panduan gift kurma & hamper kurma korporat' } },
  { q: 'Boleh letak logo & design syarikat saya?', a: 'Boleh. Kami reka design ikut jenama anda (logo, warna, mesej) dan anda sahkan dulu sebelum cetak. Khidmat reka bentuk percuma.' },
  { q: 'Saya tiada design atau idea — boleh tempah?', a: 'Boleh! Tak perlu ada design siap. Hantar sahaja gambar rujukan, logo, atau idea anda — pasukan reka bentuk kami akan realisasikannya jadi design kotak yang kemas. Anda sahkan dulu sebelum cetak.' },
  { q: 'Berapa lama proses sehingga siap?', a: 'Biasanya lebih kurang 2 minggu bekerja selepas design & bayaran disahkan — bergantung pada kuantiti. Tempah awal untuk musim Ramadan amat digalakkan.' },
  // C5 — soalan musim Ramadan (tarikh ikut RAMADAN.deadline; deposit ikut DEFAULT_DEPOSIT_PCT di lib/gift)
  { q: 'Bila patut tempah gift kurma untuk Ramadan 2027?', a: 'Ramadan 1448H dijangka bermula sekitar 8 Februari 2027. Sahkan design & deposit selewat-lewatnya 1 Februari 2027 supaya kotak siap sebelum hari pertama puasa (lead time ~2 minggu bekerja). Tempah dari Disember atau awal Januari lebih selamat — ada ruang untuk semakan design, kuantiti besar & agihan ke berbilang alamat.',
    link: { host: 'shop', path: '/panduan/bila-order-kurma-ramadan-2027', label: 'Lihat timeline lengkap order kurma Ramadan 2027' } },
  { q: 'Perlu bayar deposit? Berapa?', a: `Deposit ${DEFAULT_DEPOSIT_PCT}% selepas sebut harga & design disahkan, baki selepas kotak siap. Tiada bayaran semasa minta sebut harga atau kira harga di web.` },
  { q: 'Hantar ke seluruh Malaysia?', a: 'Ya, kami hantar ke seluruh Malaysia. Boleh hantar ke satu alamat atau berbilang alamat (cth agihan ke cawangan).' },
  { q: 'Boleh custom saiz atau jenis kurma lain?', a: 'Boleh. Jika pilihan kurma atau saiz yang anda mahu tiada dalam senarai, WhatsApp kami — kami bantu sesuaikan.' },
]

// NOTA: testimoni ini PLACEHOLDER. Ganti dengan testimoni SEBENAR sebelum run iklan.
export const GIFT_TESTIMONIALS: { quote: string; name: string; role: string }[] = [
  { quote: '[Ganti dengan testimoni sebenar klien anda di sini.]', name: '[Nama klien]', role: '[Jawatan, Syarikat]' },
  { quote: '[Ganti dengan testimoni sebenar klien anda di sini.]', name: '[Nama klien]', role: '[Jawatan, Syarikat]' },
  { quote: '[Ganti dengan testimoni sebenar klien anda di sini.]', name: '[Nama klien]', role: '[Jawatan, Syarikat]' },
]
