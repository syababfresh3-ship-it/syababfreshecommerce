'use client'

import Script from 'next/script'
import { usePathname } from 'next/navigation'

interface Props {
  metaPixelId: string
  googleAdsId: string
  googleAdsLabel: string
  /** Label conversion klik WhatsApp LP kurma (Google Ads "WhatsApp Borong Kurma") — lihat lib/kurma-track.ts fireLead. */
  googleAdsLeadLabel?: string
  gtmId: string
}

// Nilai dari app_settings → literal string JS yang selamat (Fasa 2 keselamatan, 20 Dis 2026). Dulu ID diselit mentah
// dalam '${...}' → nilai seperti `1');alert(1);//` jadi kod yang dijalankan di setiap page. JSON.stringify beri
// literal berpetik yang sah; `<` (elak `</script>` / `<!--`) dan U+2028/2029 di-escape sebagai \uXXXX.
function jsStr(v: string): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

export function PixelScripts({ metaPixelId: rawMetaPixelId, googleAdsId: rawGoogleAdsId, googleAdsLabel: rawGoogleAdsLabel, googleAdsLeadLabel = '', gtmId: rawGtmId }: Props) {
  const metaPixelId = (rawMetaPixelId ?? '').trim()
  const googleAdsId = (rawGoogleAdsId ?? '').trim()
  const googleAdsLabel = (rawGoogleAdsLabel ?? '').trim()
  const gtmId = (rawGtmId ?? '').trim()
  const leadLabel = googleAdsLeadLabel.replace(/[^A-Za-z0-9_-]/g, '')
  const pathname = usePathname()
  // POS kaunter (/pos/*) bukan storefront — jangan rekod PageView/iklan dari peranti kasyer.
  // /admin juga dilangkau (corak sama Clarity): skrip pihak ketiga tak patut jalan dalam sesi admin/super admin.
  if (pathname?.startsWith('/pos') || pathname?.startsWith('/admin')) return null
  return (
    <>
      {/* ── Meta Pixel ───────────────────────────────────────── */}
      {metaPixelId && (
        <>
          <Script
            id="meta-pixel"
            strategy="lazyOnload"
            dangerouslySetInnerHTML={{
              __html: `
                !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
                n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
                (window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
                fbq('init',${jsStr(metaPixelId)});
                fbq('track','PageView');
              `,
            }}
          />
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              src={`https://www.facebook.com/tr?id=${encodeURIComponent(metaPixelId)}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        </>
      )}

      {/* ── Google Tag Manager ───────────────────────────────── */}
      {gtmId && (
        <>
          <Script
            id="gtm"
            strategy="lazyOnload"
            dangerouslySetInnerHTML={{
              __html: `
                (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
                new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
                j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
                'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
                })(window,document,'script','dataLayer',${jsStr(gtmId)});
              `,
            }}
          />
        </>
      )}

      {/* ── Google Ads (direct gtag) ─────────────────────────── */}
      {googleAdsId && !gtmId && (
        <>
          <Script
            id="google-ads"
            strategy="lazyOnload"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleAdsId)}`}
          />
          <Script
            id="google-ads-init"
            strategy="lazyOnload"
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', ${jsStr(googleAdsId)});
                window.__SF_GA_ID = ${jsStr(googleAdsId)};
                window.__SF_GA_LABEL = ${jsStr(googleAdsLabel)};
                window.__SF_GA_LEAD_LABEL = ${jsStr(leadLabel)};
              `,
            }}
          />
        </>
      )}
    </>
  )
}
