'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Ban, LayoutDashboard, Package, ShoppingBag, Users, Tag, BarChart2, Image, MapPin, FolderOpen, LogOut, RotateCcw, ChevronRight, ChevronDown, CreditCard, Truck, Megaphone, MessageSquare, MessageCircle, Settings2, Globe, Shield, BookOpen, Store, Inbox, Bot, Calculator, TrendingUp, BellRing, Star, Database, PanelTop, Gift, Box, ExternalLink, Link2, FileText, Receipt, Kanban, ClipboardList, Handshake, Share2, Boxes, Sigma } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useCartStore } from '@/lib/stores/cart'
import { kurmaPath } from '@/lib/kurma-host'
import { POS_HOST } from '@/lib/pos/host'
import { hideForNonSuper } from '@/lib/admin-access'
import { ScanBarcode as PosScanIcon, Wallet as PosWalletIcon } from 'lucide-react'

type NavEntry = { href: string; label: string; icon: React.ElementType; badge?: keyof Counts; external?: boolean }
type Section = { label: string; items: NavEntry[] }

// Setiap kumpulan ialah dropdown (keputusan pemilik 14 Nov 2026 — sidebar dah terlalu panjang: 8 kumpulan, ~45 item).
// Lalai: hanya kumpulan yang mengandungi page semasa terbuka; klik tajuk untuk buka/tutup. Pilihan disimpan dalam
// localStorage (sf-admin-nav-open) supaya kekal selepas muat semula; kumpulan page aktif sentiasa dibuka semula bila
// laluan bertukar ke dalamnya. Tajuk kumpulan yang tertutup papar jumlah lencana (cth Refund pending) supaya tak terlepas.
//
// Stor pilihan = useSyncExternalStore atas localStorage (bukan setState dalam effect — ditolak lint react-hooks):
// snapshot server = {} (semua ikut `inside`), snapshot klien = pilihan tersimpan; React tukar selepas hydration tanpa
// mismatch. Storan tersekat/privat → kekal dalam memori untuk sesi ini.
const NAV_OPEN_KEY = 'sf-admin-nav-open'
type OpenMap = Record<string, boolean>
const EMPTY_OPEN: OpenMap = {}
let navOpenState: OpenMap | null = null
const navOpenListeners = new Set<() => void>()
function readNavOpen(): OpenMap {
  if (navOpenState === null) {
    try { navOpenState = JSON.parse(localStorage.getItem(NAV_OPEN_KEY) || '{}') as OpenMap } catch { navOpenState = {} }
  }
  return navOpenState
}
function writeNavOpen(next: OpenMap) {
  navOpenState = next
  try { localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(next)) } catch {}
  navOpenListeners.forEach((l) => l())
}
function subscribeNavOpen(l: () => void) {
  navOpenListeners.add(l)
  const onStorage = (e: StorageEvent) => { if (e.key === NAV_OPEN_KEY) { navOpenState = null; l() } }   // tab lain ubah → baca semula
  window.addEventListener('storage', onStorage)
  return () => { navOpenListeners.delete(l); window.removeEventListener('storage', onStorage) }
}

// Disorok dari nav 2026-09-23 (page masih wujud — boleh dibuka terus via URL).
// Bukti: tarikh tulis terakhir jadual DB di belakang setiap page.
//   /admin/customers          Customers          → ahli berdaftar sahaja; Customer Database cover semua
//   /admin/contacts           All Contacts       → jadual customers + Broadcast Murpati (0 hantaran)
//   /admin/broadcast          Broadcast WA       → Murpati, 0 hantaran direkod; guna Blast (Rasmi)
//   /admin/wa-blast           WA Blast (ReplyLa) → tracking WA kini dihantar dari syababfresh-app
//   /admin/shipping/dispatch  Scan Keluar        → 1 scan sahaja (8 Jun); dispatch di syababfresh-app
//   /admin/notifications      Notifications      → push, 13 pelanggan langgan, terakhir 18 Ogos
//   /admin/referrals          Referrals          → 1 rekod (Jul)
//   /admin/affiliates         Affiliate          → 0 komisen, 0 pengeluaran (DIPULIHKAN 23 Nov 2026, lihat MARKETING)
//   /admin/support            Support AI         → 3 aduan, terakhir 5 Jun
//   /admin/inventory          Inventory          → batch stok terakhir 7 Mei
// Untuk pulihkan: tambah semula ke kumpulan berkaitan + import ikon lucide
// (Bell, Boxes, DollarSign, Gift, Headset, Rocket, ScanLine).
const allSections: Section[] = [
  {
    label: 'CRM',
    items: [
      { href: '/admin/crm/inbox',     label: 'Inbox WhatsApp',    icon: Inbox },
      { href: '/admin/crm/contacts',  label: 'Contacts',          icon: Users },
      { href: '/admin/database',      label: 'Customer Database', icon: Database },
      { href: '/admin/crm/blast',     label: 'Blast',             icon: Megaphone },   // dulu "Blast (Rasmi)" — Murpati broadcast dah disorok, tiada lagi kekeliruan
      { href: '/admin/crm/templates', label: 'Templates',         icon: MessageCircle },
      { href: '/admin/crm/ai',        label: 'AI Chatbot',        icon: Bot },
    ],
  },
  {
    label: 'OPERATIONS',
    items: [
      // Disorok 2026-06-17: team tak guna Fulfillment (urus order di Orders / syababfresh-app).
      // Page masih wujud — untuk pulihkan: nyahkomen baris bawah + tambah balik `ClipboardList` ke import lucide.
      // { href: '/admin/fulfillment',        label: 'Fulfillment',      icon: ClipboardList, badge: 'fulfillment' },
      { href: '/admin/quick-order', label: 'Quick Order', icon: MessageSquare },
      { href: '/admin/orders',      label: 'Orders',      icon: ShoppingBag },
      { href: '/admin/sales-report', label: 'Jualan Sales & Borong', icon: BarChart2 },   // laporan ikut staf sales & pelanggan borong
      { href: '/admin/stok-buah',   label: 'Stok Buah',   icon: Boxes },   // stok induk per jenis buah (migration 177, docs/plan-stok-buah.md)
      { href: '/admin/shipping',    label: 'Shipping',    icon: Truck },
      { href: '/admin/refunds',     label: 'Refund',      icon: RotateCcw, badge: 'refunds' },
      { href: '/admin/cod-block',   label: 'Sekat COD',   icon: Ban },   // senarai sekat COD (migration 174)
      // Disorok 2026-11-18: WA tracking semua guna nombor Official (ops), outbox tak dipakai staf.
      // Page & cron drain masih wujud — untuk pulihkan: nyahkomen baris bawah + tambah balik `Send` ke import lucide.
      // { href: '/admin/wa-outbox',   label: 'WA Outbox',   icon: Send },
      // Disorok 2026-06-12: semua dispatch (Lalamove/Poslaju/Ninja) kini diuruskan di
      // syababfresh-app via raw export (/api/admin/orders-export). Page masih wujud —
      // untuk pulihkan: nyahkomen baris bawah + tambah balik `Route` ke import lucide.
      // { href: '/admin/lalamove-grouping',  label: 'Lalamove Groups',  icon: Route },
    ],
  },
  {
    // POS kaunter/bazar (docs/plan-pos.md, Nov 2026) — pos.syababfresh.my; jadual pos_* (migration 155)
    label: 'POS',
    items: [
      { href: '/admin/pos',          label: 'POS Dashboard',     icon: PosWalletIcon },
      { href: '/admin/pos/sales',    label: 'POS Sales',         icon: Receipt },
      { href: '/admin/pos/shifts',   label: 'Shifts (Open/Close)', icon: ClipboardList },
      { href: '/admin/pos/products', label: 'POS Products',      icon: PosScanIcon },
      { href: '/admin/pos/outlets',  label: 'Outlets & Stock',    icon: Store },
      { href: '/admin/pos/transfers', label: 'Delivery Orders',   icon: Truck },
      { href: '/admin/pos/consignment', label: 'Consignment',     icon: Handshake },
      { href: '/admin/pos/cashiers', label: 'Cashiers & Access', icon: Users },
      { href: '/admin/pos/settings', label: 'POS Settings',      icon: Settings2 },
      { href: POS_HOST ? `https://${POS_HOST}/pos/sell` : '/pos/sell', label: 'Open POS', icon: ExternalLink, external: true },
    ],
  },
  {
    label: 'CATALOG',
    items: [
      { href: '/admin/products',      label: 'Products',      icon: Package },
      { href: '/admin/categories',    label: 'Categories',    icon: FolderOpen },
      { href: '/admin/reviews',       label: 'Reviews',       icon: Star },
      { href: '/admin/media',         label: 'Media Library', icon: Image },
      { href: '/admin/landing-pages', label: 'Landing Pages', icon: Globe },
      { href: '/admin/banners',       label: 'Banner',        icon: PanelTop },
    ],
  },
  {
    label: 'MARKETING',
    items: [
      { href: '/admin/promos',       label: 'Promotions',     icon: Tag },
      { href: '/admin/promos/usage', label: 'Kupon & Points', icon: BarChart2 },
      { href: '/admin/waitlist',     label: 'Waitlist',       icon: BellRing },
      // Dibuka semula 24 Sep 2026: spend Meta kini ditarik automatik (cron meta-ad-spend)
      { href: '/admin/marketing/ads', label: 'Ad Spend & ROAS', icon: TrendingUp },
    ],
  },
  {
    // Pemilik 17 Dis 2026: Affiliate jadi kumpulan sendiri (dulu bawah MARKETING). Page super-only (lib/admin-access) →
    // kumpulan ini hilang terus untuk admin biasa (kumpulan kosong disorok).
    label: 'AFFILIATE',
    items: [
      { href: '/admin/affiliates',    label: 'Affiliates',      icon: Share2 },
    ],
  },
  {
    label: 'GIFT STUDIO',
    items: [
      { href: '/admin/gift-pipeline', label: 'Pipeline Gift', icon: Kanban },   // CRM deal gift kurma (migration 147)
      { href: '/admin/kurma',         label: 'Enquiry Gift', icon: Gift },   // peti enquiry web (Studio/LP); deal diurus di Pipeline Gift
      { href: '/admin/kurma/catalog', label: 'Gift Catalog', icon: Box },
      { href: '/admin/kurma/costs',   label: 'Kos & Harga',  icon: Calculator },
      { href: '/admin/kurma/kalkulator', label: 'Kalkulator Gift', icon: Sigma },   // sebut harga custom gift box ikut Sheet (semua admin / team sales)
      { href: '/admin/borong',        label: 'Kurma Borong', icon: Package },
      // LP awam kurma (kurma.syababfresh.my di production; /kurma di dev) — buka tab baharu, bukan page admin.
      { href: kurmaPath('/'),         label: 'Buka LP Kurma', icon: Link2, external: true },
    ],
  },
  {
    label: 'KEWANGAN',
    items: [
      { href: '/admin/quotations', label: 'Sebut Harga', icon: FileText },   // modul Sebut Harga (migration 146)
      { href: '/admin/invoices',   label: 'Invois Refrens', icon: Receipt }, // baca sahaja dari API Refrens (fasa 2)
      { href: '/admin/pricing',   label: 'Harga & Kos', icon: Calculator },
      { href: '/admin/pnl',       label: 'P&L Website', icon: TrendingUp },
      { href: '/admin/analytics', label: 'Analytics',   icon: BarChart2 },
    ],
  },
  {
    label: 'SETTINGS',
    items: [
      { href: '/admin/settings',          label: 'Store Settings',   icon: Settings2 },
      { href: '/admin/payments',          label: 'Payment Methods',  icon: CreditCard },
      { href: '/admin/delivery',          label: 'Delivery Zones',   icon: MapPin },
      { href: '/admin/team',              label: 'Pengguna Admin',   icon: Shield },
      { href: '/admin/sop',               label: 'Panduan SOP',      icon: BookOpen },
      { href: '/admin/marketing',         label: 'Ad Tracking',      icon: Megaphone },
      { href: '/admin/settings/whatsapp', label: 'WA Templates',     icon: MessageCircle },
      { href: '/admin/resellers',         label: 'Borong', icon: Store },
      { href: '/admin/tiktok-sync',       label: 'TikTok Customers', icon: ShoppingBag },
    ],
  },
]

type Counts = { fulfillment: number; refunds: number }

export function AdminSidebar({ isOpen, onClose, isSuperAdmin = true }: { isOpen: boolean; onClose: () => void; isSuperAdmin?: boolean }) {
  const pathname = usePathname()
  const router = useRouter()
  const clearCart = useCartStore((s) => s.clearCart)
  const [counts, setCounts] = useState<Counts>({ fulfillment: 0, refunds: 0 })
  // Kumpulan yang pengguna buka/tutup sendiri; tiada rekod → ikut `inside` (kumpulan page semasa terbuka)
  const openGroups = useSyncExternalStore(subscribeNavOpen, readNavOpen, () => EMPTY_OPEN)
  const setGroupOpen = (label: string, open: boolean) => writeNavOpen({ ...readNavOpen(), [label]: open })

  // 179: admin biasa tak nampak page terhad (Products, POS admin, Team); kumpulan yang jadi kosong turut disorok.
  const sections = isSuperAdmin ? allSections : allSections
    .map((sec) => ({ ...sec, items: sec.items.filter((i) => !hideForNonSuper(i.href)) }))
    .filter((sec) => sec.items.length > 0)

  // Satu item sahaja aktif: padanan href paling panjang (dulu '/admin/settings' dan
  // '/admin/settings/whatsapp' menyala serentak sebab startsWith).
  const activeHref = sections
    .flatMap((s) => s.items.map((i) => i.href))
    .filter((h) => pathname === h || pathname.startsWith(h + '/'))
    .sort((a, b) => b.length - a.length)[0]
  const activeSection = sections.find((s) => s.items.some((i) => i.href === activeHref))?.label ?? null

  // Close drawer when navigating on mobile
  useEffect(() => { onClose() }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  // Masuk ke page dalam kumpulan yang pernah ditutup → buka semula supaya item aktif sentiasa kelihatan
  useEffect(() => {
    if (activeSection && readNavOpen()[activeSection] === false) writeNavOpen({ ...readNavOpen(), [activeSection]: true })
  }, [activeSection])

  useEffect(() => {
    const supabase = createClient()

    async function fetchCounts() {
      // Jangan poll bila tab tak aktif (admin selalu biar tab terbuka di latar) —
      // jimat beban DB (query count ni dulu 52% masa DB sebab poll terlalu kerap).
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const [ful, ref] = await Promise.all([
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .in('status', ['pending', 'confirmed', 'preparing', 'delivering']),
        supabase
          .from('refunds')
          .select('id', { count: 'exact', head: true })
          .in('status', ['pending', 'processing']),
      ])
      setCounts({ fulfillment: ful.count ?? 0, refunds: ref.count ?? 0 })
    }

    fetchCounts()
    const iv = setInterval(fetchCounts, 120_000) // 2 min (dulu 30s)
    const onVis = () => { if (document.visibilityState === 'visible') fetchCounts() } // segar semula bila balik ke tab
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  async function handleLogout() {
    const supabase = createClient()
    await supabase.auth.signOut()
    clearCart()
    router.push('/login')
  }

  function getBadge(key?: keyof Counts) {
    if (!key) return 0
    return counts[key] ?? 0
  }

  return (
    <aside className={`
      fixed inset-y-0 left-0 z-50 w-72 flex flex-col bg-gray-950
      transform transition-transform duration-200 ease-in-out
      ${isOpen ? 'translate-x-0' : '-translate-x-full'}
      md:relative md:translate-x-0 md:w-56 md:min-h-screen md:shrink-0
    `.trim()}>
      {/* Logo */}
      <Link href="/admin" className="px-5 py-4 border-b border-gray-800/60 block hover:bg-gray-900 transition-colors">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-brand-red-600 flex items-center justify-center shrink-0">
            <span className="text-white text-xs font-black">S</span>
          </div>
          <div>
            <span className="text-white font-bold text-sm leading-none block">SyababFresh</span>
            <span className="text-gray-500 text-[10px] mt-0.5 block">Admin Panel</span>
          </div>
        </div>
      </Link>

      {/* Nav Sections */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto space-y-2">
        {/* Dashboard — standalone */}
        <NavItem
          href="/admin"
          label="Dashboard"
          icon={LayoutDashboard}
          active={pathname === '/admin'}
        />

        {sections.map((section) => {
          const inside = section.label === activeSection
          const open = openGroups[section.label] ?? inside
          // Lencana kumpulan (jumlah item) — dipapar pada tajuk hanya bila tertutup
          const groupBadge = section.items.reduce((s, i) => s + getBadge(i.badge), 0)
          return (
            <div key={section.label}>
              <button
                type="button"
                onClick={() => setGroupOpen(section.label, !open)}
                aria-expanded={open}
                // Tajuk kumpulan kini baris menu yang diklik → saiz hampir item (13px), bukan label kecil 10px (pemilik 14 Nov)
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-semibold tracking-wide uppercase transition-colors ${
                  open ? 'text-gray-400 hover:text-gray-200' : inside ? 'text-gray-200 hover:text-white hover:bg-gray-900' : 'text-gray-500 hover:text-gray-200 hover:bg-gray-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  {section.label}
                  {!open && groupBadge > 0 && (
                    <span className="tracking-normal text-[10px] font-bold px-1.5 py-px rounded-full bg-brand-red-600 text-white">{groupBadge > 99 ? '99+' : groupBadge}</span>
                  )}
                </span>
                <ChevronDown className={`h-4 w-4 transition-transform ${open ? '' : '-rotate-90'}`} />
              </button>
              {open && (
                <div className="space-y-0.5 mt-0.5">
                  {section.items.map((item) => (
                    <NavItem
                      key={item.href}
                      href={item.href}
                      label={item.label}
                      icon={item.icon}
                      active={item.href === activeHref}
                      badge={getBadge(item.badge)}
                      external={item.external}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* Logout */}
      <div className="px-3 pb-4 pt-2 border-t border-gray-800/60">
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-800 hover:text-gray-300 transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Log Keluar
        </button>
      </div>
    </aside>
  )
}

function NavItem({
  href, label, icon: Icon, active, badge, external,
}: {
  href: string; label: string; icon: React.ElementType
  active: boolean; badge?: number; external?: boolean
}) {
  const className = `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors group ${
    active
      ? 'bg-brand-red-600 text-white'
      : 'text-gray-400 hover:bg-gray-800 hover:text-white'
  }`
  // Pautan luar (cth LP kurma): tab baharu, tiada keadaan aktif/badge.
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        <Icon className="h-4 w-4 shrink-0" />
        <span className="flex-1 truncate">{label}</span>
        <ExternalLink className="h-3 w-3 opacity-50" />
      </a>
    )
  }
  return (
    <Link
      href={href}
      className={className}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {badge && badge > 0 ? (
        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center ${
          active ? 'bg-white/20 text-white' : 'bg-brand-red-600 text-white'
        }`}>
          {badge > 99 ? '99+' : badge}
        </span>
      ) : active ? (
        <ChevronRight className="h-3 w-3 opacity-60" />
      ) : null}
    </Link>
  )
}
