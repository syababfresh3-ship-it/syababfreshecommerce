import { createServerClient } from '@supabase/ssr'
import { isSuperOnlyPage } from '@/lib/admin-access'
import { NextResponse, type NextRequest } from 'next/server'
import { AFF_COOKIE, AFF_COOKIE_MAX_AGE_S, buildAffCookieValue, normalizeAffCode, normalizeAffSource } from '@/lib/affiliate-attribution'

// Subdomain LP kurma (kurma.syababfresh.my) — aktif bila env NEXT_PUBLIC_KURMA_HOST diset.
//   kurma.<domain>/            → rewrite /kurma           (LP gift box)
//   kurma.<domain>/korporat    → rewrite /kurma/korporat  (begitu juga /borong, /portfolio, /studio, /berjaya/X)
//   kurma.<domain>/kurma/x     → 308 /x (laluan pendek = kanonik; aset opengraph-image dilalukan terus)
//   kurma.<domain>/agensi      → 308 /korporat
//   kurma.<domain>/sitemap.xml → rewrite /kurma/sitemap.xml · /robots.txt → /api/kurma/robots
//   shop.<domain>/kurma/x      → 308 https://kurma.<domain>/x (pautan/iklan lama kekal jalan)
//   kurma.<domain>/lp/<slug>   → dilalukan terus ke /lp/<slug> (LP builder admin dengan host='kurma',
//                                migration 145; page sendiri set canonical ikut hos — tiada DB di proxy)
//   kurma.<domain>/shop        → rewrite /kurma/shop (kedai kurma satu page, 23 Okt 2026); flow beli
//                                (/cart, /checkout, /orders, /resit, /products, /login, /daftar, /auth)
//                                dilalukan terus pada hos kurma + X-Robots-Tag noindex (kanonik = hos kedai)
//                                supaya troli (localStorage ikut origin) & checkout di hos yang sama.
// API, _next, ikon & fail statik dilalukan terus pada kedua-dua hos. Tiada auth diperlukan di subdomain.
const KURMA_HOST = process.env.NEXT_PUBLIC_KURMA_HOST ?? ''
const META_ASSET = /\/(opengraph|twitter)-image(\/|$|\?)/
// Laluan kedai yang perlu wujud di hos kurma untuk beli dari /shop (bukan page funnel)
const STORE_FLOW = /^\/(cart|checkout|orders|resit|products|login|daftar|auth|reset-password)(\/|$)/
const isPassThrough = (p: string) => p.startsWith('/_next') || p.startsWith('/api/') || p.startsWith('/icons/') || (/\.[a-z0-9]{2,5}$/i.test(p) && p !== '/robots.txt' && p !== '/sitemap.xml')

// Hos POS (pos.syababfresh.my) — aktif bila env NEXT_PUBLIC_POS_HOST diset (docs/plan-pos.md).
// Berbeza dengan kurma: laluan /pos/* DIKEKALKAN (tiada rewrite) supaya URL stabil untuk PWA offline,
// dan cabang ini TIDAK return awal untuk /pos/* — ia jatuh ke aliran sesi di bawah (gate login +
// is_admin/pos_staff). Hos POS: '/' & laluan bukan-POS → 308 /pos/sell; /login → /pos/login.
// Hos lain: /pos/* → 308 ke hos POS. Dev tanpa env: /pos/* berfungsi di localhost seperti biasa.
const POS_HOST = process.env.NEXT_PUBLIC_POS_HOST ?? ''
const POS_PUBLIC_FILES = new Set(['/pos-manifest.json', '/pos-sw.js'])
const isPosPath = (p: string) => p === '/pos' || p.startsWith('/pos/')

function posHostRouting(request: NextRequest): NextResponse | null {
  if (!POS_HOST) return null
  const host = (request.headers.get('host') ?? '').split(':')[0].toLowerCase()
  const url = request.nextUrl
  const p = url.pathname
  if (host === POS_HOST) {
    if (p === '/robots.txt') { const u = url.clone(); u.pathname = '/api/pos/robots'; return NextResponse.rewrite(u) }
    if (isPassThrough(p) || POS_PUBLIC_FILES.has(p)) return NextResponse.next()
    if (p === '/login') { const u = url.clone(); u.pathname = '/pos/login'; return NextResponse.redirect(u, 308) }
    if (isPosPath(p) || p.startsWith('/auth') || p === '/reset-password') return null
    const u = url.clone(); u.pathname = '/pos/sell'; u.search = ''
    return NextResponse.redirect(u, 308)
  }
  if (isPosPath(p)) return NextResponse.redirect(new URL(`https://${POS_HOST}${p}${url.search}`), 308)
  return null
}

function kurmaHostRouting(request: NextRequest): NextResponse | null {
  if (!KURMA_HOST) return null
  const host = (request.headers.get('host') ?? '').split(':')[0].toLowerCase()
  const url = request.nextUrl
  const p = url.pathname
  if (host === KURMA_HOST) {
    if (isPassThrough(p)) return NextResponse.next()
    if (p === '/lp' || p.startsWith('/lp/')) return NextResponse.next()
    if (STORE_FLOW.test(p)) { const res = NextResponse.next(); res.headers.set('X-Robots-Tag', 'noindex, follow'); return res }
    if (p === '/robots.txt') { const u = url.clone(); u.pathname = '/api/kurma/robots'; return NextResponse.rewrite(u) }
    if (p === '/sitemap.xml') { const u = url.clone(); u.pathname = '/kurma/sitemap.xml'; return NextResponse.rewrite(u) }
    if (p === '/agensi') { const u = url.clone(); u.pathname = '/korporat'; return NextResponse.redirect(u, 308) }
    if (p === '/kurma' || p.startsWith('/kurma/')) {
      if (META_ASSET.test(p) || p === '/kurma/sitemap.xml') return NextResponse.next()
      const u = url.clone(); u.pathname = p.replace(/^\/kurma/, '') || '/'; return NextResponse.redirect(u, 308)
    }
    const u = url.clone(); u.pathname = p === '/' ? '/kurma' : `/kurma${p}`
    return NextResponse.rewrite(u)
  }
  // Hos lain (kedai) → alihkan page kurma ke subdomain; aset metadata & sitemap kekal boleh dicapai
  if ((p === '/kurma' || p.startsWith('/kurma/')) && !META_ASSET.test(p) && p !== '/kurma/sitemap.xml') {
    const target = new URL(`https://${KURMA_HOST}${p.replace(/^\/kurma/, '') || '/'}${url.search}`)
    return NextResponse.redirect(target, 308)
  }
  return null
}

async function routeRequest(request: NextRequest): Promise<NextResponse> {
  const hostRouted = kurmaHostRouting(request)
  if (hostRouted) return hostRouted
  const posRouted = posHostRouting(request)
  if (posRouted) return posRouted

  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  const pathname = request.nextUrl.pathname

  // Auth callback & reset-password must never be blocked
  if (pathname.startsWith('/auth') || pathname === '/reset-password') {
    return supabaseResponse
  }

  // ── POS /pos/* — login + (is_admin ATAU pos_staff aktif). Semua respons noindex.
  // /pos/login & resit awam /pos/resit/<token> dibenarkan tanpa login. API /api/pos/* semak sendiri
  // via requirePos() (sama seperti amaran /api/admin di bawah).
  if (isPosPath(pathname)) {
    const noindex = (res: NextResponse) => { res.headers.set('X-Robots-Tag', 'noindex, nofollow'); return res }
    if (pathname === '/pos/login' || pathname.startsWith('/pos/resit/')) return noindex(supabaseResponse)
    if (!user) {
      const url = request.nextUrl.clone()
      url.pathname = '/pos/login'
      url.search = ''
      url.searchParams.set('redirect', pathname)
      return NextResponse.redirect(url)
    }
    const { data: posProfile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).maybeSingle()
    let posOk = !!posProfile?.is_admin
    if (!posOk) {
      const { data: staff } = await supabase.from('pos_staff').select('is_active').eq('profile_id', user.id).maybeSingle()
      posOk = !!staff?.is_active
    }
    if (!posOk) {
      const url = request.nextUrl.clone()
      url.pathname = '/pos/login'
      url.search = ''
      url.searchParams.set('error', 'no_access')
      return NextResponse.redirect(url)
    }
    return noindex(supabaseResponse)
  }

  // Logged-in users shouldn't see login/daftar
  if (user && (pathname === '/login' || pathname === '/daftar')) {
    return NextResponse.redirect(new URL('/', request.url))
  }

  // Protected routes — redirect to login if not authenticated.
  // NOTA: /checkout SENGAJA tidak dilindungi — guest checkout dibenarkan (page
  // checkout sendiri bercabang guest vs member). /orders kekal dilindungi (sejarah
  // order member); guest guna pautan resit /resit/[id].
  // /orders + /profile SENGAJA tak dilindungi — guest boleh tengok view guest (CTA
  // login + jejak pesanan ikut telefon). /orders/[id] self-gate di page; alamat kekal gated.
  const protectedPaths = ['/profile/addresses', '/loyalty', '/wishlist', '/notifications', '/vouchers', '/tetapan']
  const isProtected = protectedPaths.some(path => pathname.startsWith(path))

  if (isProtected && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  // ⚠️ AMARAN: middleware ini hanya lindungi PAGE (/admin/*). API di /api/admin/*
  // TIDAK dilindungi di sini (path mula dengan /api). Setiap route /api/admin/*
  // WAJIB panggil requireAdmin() sendiri — kalau tertinggal, route jadi PUBLIC.
  // Admin routes — must be logged in AND is_admin.
  // Kecuali /admin-manifest.json (fail PWA awam — browser fetch tanpa auth).
  if (pathname.startsWith('/admin') && pathname !== '/admin-manifest.json') {
    if (!user) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.searchParams.set('redirect', pathname)
      return NextResponse.redirect(url)
    }

    // 179: is_super_admin dipilih sekali; lajur belum wujud (error) → jatuh ke is_admin sahaja & semua dianggap super.
    let profile: { is_admin?: boolean | null; is_super_admin?: boolean | null } | null = null
    const full = await supabase.from('profiles').select('is_admin, is_super_admin').eq('id', user.id).single()
    if (full.error) {
      const legacy = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
      profile = legacy.data ? { is_admin: legacy.data.is_admin, is_super_admin: true } : null
    } else profile = full.data

    if (!profile?.is_admin) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    // Page terhad (lib/admin-access): admin biasa dihantar ke dashboard dengan petunjuk.
    if (!profile.is_super_admin && isSuperOnlyPage(pathname)) {
      const url = request.nextUrl.clone()
      url.pathname = '/admin'
      url.search = '?akses=terhad'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

// ── Kuki attribution affiliate merentas subdomain ────────────────────────────
// Klik pautan ?aff=KOD di kurma.syababfresh.my, beli di shop.syababfresh.my → localStorage
// BERASINGAN per origin, jadi klien di hos kedai tak nampak klik itu. Proxy set kuki
// first-party `sf_aff` = `KOD.<ms>[.<src>]` pada domain induk `.syababfresh.my` (httpOnly=false
// supaya klien baca; adoptAffCookie di lib/affiliate-attribution salin ke skop '*' tanpa POST
// klik baharu). Di localhost/127.0.0.1 tiada atribut domain. Dipasang pada APA JUGA respons
// yang dipulangkan di atas (next/rewrite/redirect) supaya redirect pun bawa kuki. Best-effort.
function setAffCookie(request: NextRequest, res: NextResponse) {
  try {
    const p = request.nextUrl.pathname
    if (p.startsWith('/_next') || p.startsWith('/api/')) return
    const code = normalizeAffCode(request.nextUrl.searchParams.get('aff'))
    if (!code) return
    const src = normalizeAffSource(request.nextUrl.searchParams.get('src'))
    const host = (request.headers.get('host') ?? request.nextUrl.hostname).split(':')[0].toLowerCase()
    const onMainDomain = host === 'syababfresh.my' || host.endsWith('.syababfresh.my')
    const secure = request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https'
    res.cookies.set({
      name: AFF_COOKIE,
      value: buildAffCookieValue(code, Date.now(), src),
      path: '/',
      maxAge: AFF_COOKIE_MAX_AGE_S,
      sameSite: 'lax',
      secure,
      httpOnly: false,
      ...(onMainDomain ? { domain: '.syababfresh.my' } : {}),
    })
  } catch { /* kuki gagal tak boleh patahkan routing */ }
}

export async function proxy(request: NextRequest) {
  const res = await routeRequest(request)
  setAffCookie(request, res)
  return res
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
