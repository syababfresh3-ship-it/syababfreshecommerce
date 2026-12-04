import type { Metadata, Viewport } from "next";
import { Geist_Mono, Nunito } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import Script from "next/script";
import { PixelScripts } from "@/components/analytics/pixel-scripts";
import { Clarity } from "@/components/analytics/clarity";
import { Analytics } from "@vercel/analytics/next";
import { PWAInstallBanner } from "@/components/store/pwa-install-banner";
import { AffiliateCapture } from "@/components/affiliate/affiliate-capture";
import { getAppSettings } from "@/lib/app-settings";
import { JsonLd, organizationSchema, websiteSchema, localBusinessSchema } from "@/components/seo/json-ld";
import "./globals.css";

// Redesign v2 — Nunito (dipetakan ke --font-geist-sans supaya font-sans guna ia).
const geistSans = Nunito({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// JANGAN fallback localhost — NEXT_PUBLIC_SITE_URL tak diset di Vercel dan
// og:url production pernah jadi localhost:3005 (rosakkan indexing Google).
const BASE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.NEXT_PUBLIC_APP_URL ??
  'https://shop.syababfresh.my'

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  // Canonical kendiri untuk SEMUA page (relatif → resolve ikut laluan semasa).
  // Buang variasi query (?ref=, ?utm=) dari mata Google — fix
  // "Duplicate without user-selected canonical".
  alternates: { canonical: './' },
  other: {
    'facebook-domain-verification': 'm2ub8z949x2rsq9bnbw89391g5phc1',
  },
  title: {
    default: "SyababFresh — Buah Segar Online",
    template: "%s | SyababFresh",
  },
  description:
    "Beli kurma online & buah online di SyababFresh — kurma Ajwa, Safawi, Medjoul, ceri & anggur dihantar sejuk dalam 24 jam ke Lembah Klang, 1–3 hari Semenanjung.",
  keywords: ["buah segar", "delivery buah", "online buah", "klang valley", "syababfresh", "durian delivery"],
  authors: [{ name: "SyababFresh" }],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "SyababFresh",
  },
  formatDetection: { telephone: true },
  openGraph: {
    type: "website",
    locale: "ms_MY",
    url: BASE_URL,
    siteName: "SyababFresh",
    title: "SyababFresh — Buah Segar Online",
    description: "Beli kurma online & buah online — kurma Ajwa, Safawi, Medjoul, ceri import & anggur dihantar sejuk dalam 24 jam. Jaminan kesegaran 100%.",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "SyababFresh" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "SyababFresh — Buah Segar Online",
    description: "Beli kurma online & buah online — kurma Ajwa, ceri import & buah segar dihantar sejuk dalam 24 jam. Jaminan kesegaran 100%.",
    images: ["/og-image.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  // Google Search Console — bukti pemilikan domain
  verification: {
    google: "HESUxsbOYPFwqW-5TYmx7m2ITjVBKRGDFnLl5jHWtec",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#DC2626",
  viewportFit: "cover",
};

async function getPixelConfig() {
  try {
    const map = await getAppSettings()
    return {
      metaPixelId: map['meta_pixel_id'] ?? '',
      googleAdsId: map['google_ads_id'] ?? '',
      googleAdsLabel: map['google_ads_label'] ?? '',
      googleAdsLeadLabel: map['google_ads_lead_label'] ?? '',
      gtmId: map['gtm_id'] ?? '',
    }
  } catch (err) {
    if (process.env.NODE_ENV === 'development') console.error('[layout] Pixel config load failed:', err)
    return { metaPixelId: '', googleAdsId: '', googleAdsLabel: '', googleAdsLeadLabel: '', gtmId: '' }
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pixels = await getPixelConfig()
  // Origin Supabase Storage (sumber semua imej produk) — preconnect supaya browser
  // buka sambungan awal → imej (calon LCP) mula download lebih cepat.
  const supabaseOrigin = (() => {
    try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin } catch { return null }
  })()
  return (
    <html lang="ms" suppressHydrationWarning>
      <head>
        {/* Preconnect ke CDN imej Supabase (tanpa crossorigin — padan fetch <img> no-CORS) */}
        {supabaseOrigin && (
          <>
            <link rel="preconnect" href={supabaseOrigin} />
            <link rel="dns-prefetch" href={supabaseOrigin} />
          </>
        )}

        {/* Structured data — SEO/AEO/GEO: kenalkan organisasi & website pada Google/AI */}
        <JsonLd data={organizationSchema()} />
        <JsonLd data={websiteSchema()} />
        {/* Kedai fizikal Bangi — carian tempatan "kedai buah bangi" / Maps */}
        <JsonLd data={localBusinessSchema()} />

        {/* PWA Icons */}
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/icon-192x192.png" />
        <link rel="icon" type="image/png" sizes="32x32" href="/icons/icon-96x96.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/icons/icon-72x72.png" />

        {/* Service Worker — daftar di PRODUCTION sahaja. Dalam dev, unregister +
            buang cache supaya tiada lagi masalah HTML/JS stale masa develop. */}
        {process.env.NODE_ENV === "production" ? (
          <Script
            id="register-sw"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                if ('serviceWorker' in navigator && !location.pathname.startsWith('/pos')) {
                  window.addEventListener('load', () => {
                    navigator.serviceWorker.register('/sw.js');
                  });
                }
              `,
            }}
          />
        ) : (
          <Script
            id="unregister-sw"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                if ('serviceWorker' in navigator) {
                  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister()));
                }
                if (window.caches) { caches.keys().then(ks => ks.forEach(k => caches.delete(k))); }
              `,
            }}
          />
        )}
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}
      >
        {/* Main app content */}
        <div className="min-h-screen flex flex-col">
          {children}
        </div>

        {/* Pixel tracking scripts */}
        <PixelScripts {...pixels} />

        {/* Vercel Web Analytics — page view & pelawat (dashboard Vercel) */}
        <Analytics />

        {/* Microsoft Clarity — rakam sesi + heatmap (storefront sahaja, bukan admin) */}
        <Clarity />

        {/* PWA Install Banner */}
        <PWAInstallBanner />

        {/* Pautan affiliate ?aff=KOD di mana-mana laluan (produk/LP/kedai) — migration 139/165 */}
        <AffiliateCapture />

        {/* Toast notifications */}
        <Toaster
          position="top-center"
          richColors
          closeButton
          toastOptions={{
            duration: 3000,
          }}
        />
      </body>
    </html>
  );
}
