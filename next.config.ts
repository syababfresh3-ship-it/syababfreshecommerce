

























import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Matikan butang dev indicator ("N" terapung) yang menutupi ikon bottom-nav masa dev.
  devIndicators: false,
  // Dev: benarkan 127.0.0.1 (cookie berasingan dari localhost — uji dua sesi serentak dalam satu Chrome).
  allowedDevOrigins: ["127.0.0.1"],
  // Pastikan fail SOP markdown dibundle untuk halaman /admin/sop di production
  outputFileTracingIncludes: {
    '/admin/sop': ['./docs/SOP-admin.md'],
  },
  turbopack: {
    resolveAlias: {
      '@supabase/auth-js': '@supabase/auth-js/dist/module/index.js',
    },
  },
  images: {
    // Optimize imej melalui Supabase Storage transformation (bukan Vercel) —
    // jimat kuota Image Optimization + Edge Requests Vercel.
    loader: 'custom',
    loaderFile: './src/lib/supabase-image-loader.ts',
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        port: '',
        pathname: '/storage/v1/**',
      },
    ],
  },
  // Jangan bocorkan "X-Powered-By: Next.js" kepada pengimbas.
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Header keselamatan asas untuk SEMUA laluan (§0.13 audit Sep 2026).
        //
        // CSP di sini SENGAJA minimum — hanya tiga arahan yang TIDAK menyentuh
        // skrip. Sebabnya: page LP menyuntik <script> inline dari `html_content`
        // (lihat LpHtmlScripts), dan `script-src` berasaskan nonce memerlukan
        // dynamic rendering — itu akan membunuh static/ISR dan memecahkan LP.
        // Tiga arahan ini tutup clickjacking + suntikan <base>/<object> tanpa
        // sebarang risiko kepada skrip sedia ada.
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
          // Sandaran untuk browser lama yang belum faham frame-ancestors.
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          // Berpasangan dengan sniffing magic-bytes di lib/file-guard.ts:
          // halang browser meneka semula jenis fail yang kita simpan.
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Tiada satu pun API ini dipakai storefront — matikan terus.
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          // 1 tahun. `includeSubDomains`/`preload` SENGAJA ditinggalkan buat masa
          // ini — kedua-duanya sukar dipulihkan dan menyentuh subdomain lain.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
      // POS (docs/plan-pos.md): service worker skop /pos/ (Fasa 2) + benarkan kamera untuk imbas
      // barcode pada laluan /pos/* sahaja. Entri kemudian menimpa Permissions-Policy global di atas
      // untuk laluan ini; storefront kekal camera=().
      {
        source: '/pos-sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/pos/' },
        ],
      },
      {
        source: '/pos/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
        ],
      },
      // Admin Produk POS: butang kamera untuk isi barcode (CameraScanner) — laluan /admin/pos/* sahaja.
      {
        source: '/admin/pos/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
        ],
      },
      // Dispatch admin (scan keluar AWB) guna kamera html5-qrcode juga — sebelum ini disekat oleh
      // header global camera=() di atas tanpa disedari (9 Nov 2026). `:path*` padan laluan asas juga.
      {
        source: '/admin/shipping/dispatch/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
        ],
      },
    ]
  },
  async redirects() {
    return [
      // AI support pelanggan kini di syababfresh-app (data pos/tracking ada di sana).
      // Alih sebarang lawatan ke /bantuan storefront → app. 307 (sementara) supaya
      // mudah dipulihkan kalau perlu balik ke page tempatan.
      {
        source: '/bantuan',
        destination: 'https://manage.syababfresh.my/bantuan',
        permanent: false,
      },
      // Delima digabung jadi satu produk berdimensi (Saiz × Promo, migration 136, 28 Sep 2026).
      // Pautan lama (iklan/kongsi) → produk baharu; produk lama dinyahaktif, bukan dipadam.
      { source: '/products/delima-tunisia-small', destination: '/products/delima-tunisia', permanent: true },
      { source: '/products/delima-tunisia-large', destination: '/products/delima-tunisia', permanent: true },
      // LP agensi digabung ke LP trust korporat (15 Okt 2026). Kekal (308) — iklan/pautan lama masih
      // jalan; query (UTM) dikekalkan Next secara lalai.
      { source: '/kurma/agensi', destination: '/kurma/korporat', permanent: true },
    ]
  },
};

export default nextConfig;
