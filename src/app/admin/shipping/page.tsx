'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import Link from 'next/link'
import {
  Package, Zap, Truck, MapPin, Loader2, Settings, Save, Eye, EyeOff,
  ChevronUp, ChevronDown, ArrowRight, Scale, Plus, Trash2, Pencil, Check, X, Store,
} from 'lucide-react'
import type { ShippingCarrier } from '@/types'

interface WeightTier {
  id: string
  carrier_id: string
  zone?: string | null   // migration 185: null = all areas; Pos Laju uses 'semenanjung' | 'sabah_sarawak'
  min_kg: number
  max_kg: number | null
  fee: number
}

// One table per carrier + zone. Ninja Cold rows have zone null (unchanged). Pos Laju (dry goods,
// migration 185) is split by zone because East Malaysia rates differ.
const TIER_CARRIERS: { key: string; carrier_id: string; zone: 'semenanjung' | 'sabah_sarawak' | null; label: string; sub: string }[] = [
  { key: 'ninja_cold', carrier_id: 'ninja_cold', zone: null,            label: 'Fresh Fruit — Outside Klang Valley (foam box + ice pack)', sub: 'Carts with any fresh item, outside KV. Weight includes the fresh packaging allowance below. Internal id stays ninja_cold.' },
  { key: 'poslaju_sem', carrier_id: 'poslaju',  zone: 'semenanjung',   label: 'Pos Laju — Semenanjung',               sub: 'Dry goods only (kurma, kismis, kacang). Weight includes the packaging allowance below.' },
  { key: 'poslaju_ss',  carrier_id: 'poslaju',  zone: 'sabah_sarawak', label: 'Pos Laju — Sabah / Sarawak / Labuan',  sub: 'Dry goods only. Postcodes 87–98.' },
]
const tierMatches = (t: WeightTier, c: { carrier_id: string; zone: string | null }) =>
  t.carrier_id === c.carrier_id && (c.zone == null ? t.zone == null : t.zone === c.zone)

const CARRIER_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  poslaju:    { icon: Package, color: 'text-red-600',    bg: 'bg-red-100'    },
  ninja_cold: { icon: Zap,     color: 'text-blue-600',   bg: 'bg-blue-100'   },
  line_clear: { icon: Truck,   color: 'text-green-600',  bg: 'bg-green-100'  },
  lalamove:   { icon: MapPin,  color: 'text-orange-600', bg: 'bg-orange-100' },
}

const CARRIER_FIELDS: Record<string, { key: string; label: string; placeholder: string; secret?: boolean }[]> = {
  poslaju: [
    { key: 'api_key',         label: 'API Key (EasyParcel / MyDHL)', placeholder: 'Enter API Key', secret: true },
    { key: 'api_secret',      label: 'API Secret',                   placeholder: 'Enter API Secret', secret: true },
    { key: 'pickup_point_id', label: 'Pickup Point ID',              placeholder: 'e.g. PP001' },
  ],
  ninja_cold: [
    { key: 'client_id',     label: 'Client ID',     placeholder: 'Ninja Van Client ID' },
    { key: 'client_secret', label: 'Client Secret', placeholder: 'Client Secret', secret: true },
  ],
  line_clear: [
    { key: 'api_key',     label: 'API Key',     placeholder: 'Line Clear API Key', secret: true },
    { key: 'branch_code', label: 'Branch Code', placeholder: 'e.g. KUL' },
  ],
  // Kunci Lalamove dibaca dari env pelayan (LALAMOVE_API_KEY/SECRET), bukan dari config ini —
  // jangan simpan rahsia di sini.
  lalamove: [],
}

export default function ShippingPage() {
  const [carriers, setCarriers] = useState<ShippingCarrier[]>([])
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [configs, setConfigs] = useState<Record<string, Record<string, string>>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({})

  // Weight tiers
  const [tiers, setTiers] = useState<WeightTier[]>([])
  const [tiersLoading, setTiersLoading] = useState(true)
  const [editingTier, setEditingTier] = useState<string | null>(null) // tier id being edited
  const [editValues, setEditValues] = useState<{ min_kg: string; max_kg: string; fee: string }>({ min_kg: '', max_kg: '', fee: '' })
  const [newTier, setNewTier] = useState<{ min_kg: string; max_kg: string; fee: string; section: string } | null>(null)
  // Jadual tier dilipat secara lalai (28–30 baris Pos Laju terlalu panjang) — klik tajuk untuk buka.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const toggleSection = (key: string) => setOpenSections(o => ({ ...o, [key]: !o[key] }))
  // Dry-goods delivery options (migration 185): master switch + Pos Laju packaging allowance
  const [dryEnabled, setDryEnabled] = useState(false)
  const [dryToggling, setDryToggling] = useState(false)
  const [packingGrams, setPackingGrams] = useState('200')
  const [coldPackingGrams, setColdPackingGrams] = useState('0')
  const [poslajuMaxKg, setPoslajuMaxKg] = useState('30')
  const [packingSaving, setPackingSaving] = useState(false)
  useEffect(() => {
    fetch('/api/settings/delivery').then(r => r.json()).then(d => {
      if (typeof d?.dry_delivery_enabled === 'boolean') setDryEnabled(d.dry_delivery_enabled)
      if (d?.poslaju_packing_grams != null) setPackingGrams(String(d.poslaju_packing_grams))
      if (d?.cold_packing_grams != null) setColdPackingGrams(String(d.cold_packing_grams))
      if (d?.poslaju_max_kg != null) setPoslajuMaxKg(String(d.poslaju_max_kg))
    }).catch(() => {})
  }, [])
  async function toggleDry() {
    setDryToggling(true)
    const next = !dryEnabled
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'dry_delivery_enabled', value: next ? 'true' : 'false' }),
    })
    if (!res.ok) toast.error('Failed to update')
    else { setDryEnabled(next); toast.success(next ? 'Dry-goods options enabled' : 'Dry-goods options disabled') }
    setDryToggling(false)
  }
  async function savePacking() {
    const dry = Number(packingGrams), cold = Number(coldPackingGrams), maxKg = Number(poslajuMaxKg)
    if (![dry, cold].every(n => Number.isFinite(n) && n >= 0 && n <= 5000)) { toast.error('Enter 0–5000 g'); return }
    if (!Number.isFinite(maxKg) || maxKg < 0 || maxKg > 1000) { toast.error('Pos Laju max: enter 0–1000 kg (0 = no limit)'); return }
    setPackingSaving(true)
    const put = (key: string, n: number) => fetch('/api/admin/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value: String(Math.round(n)) }),
    })
    const [a, b, c] = await Promise.all([put('poslaju_packing_grams', dry), put('cold_packing_grams', cold), put('poslaju_max_kg', maxKg)])
    if (!a.ok || !b.ok || !c.ok) toast.error('Failed to save'); else toast.success('Packaging allowances saved')
    setPackingSaving(false)
  }
  const [savingTier, setSavingTier] = useState(false)

  // Self-collect (pickup) — global on/off for the checkout option
  const [pickupEnabled, setPickupEnabled] = useState(true)
  const [pickupToggling, setPickupToggling] = useState(false)

  async function load() {
    const supabase = createClient()
    const { data } = await supabase
      .from('shipping_carriers')
      .select('*')
      .order('sort_order')
    const list = data ?? []
    setCarriers(list)
    const cfgs: Record<string, Record<string, string>> = {}
    for (const c of list) cfgs[c.id] = (c.config as Record<string, string>) ?? {}
    setConfigs(cfgs)
    setLoading(false)
  }

  useEffect(() => { load(); loadTiers(); loadPickup() }, [])

  async function loadPickup() {
    try {
      const res = await fetch('/api/settings/delivery')
      const json = await res.json()
      setPickupEnabled(json.pickup_enabled !== false)
    } catch { /* keep default */ }
  }

  async function togglePickup() {
    setPickupToggling(true)
    const next = !pickupEnabled
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'pickup_enabled', value: next ? 'true' : 'false' }),
    })
    if (!res.ok) {
      toast.error('Failed to update')
    } else {
      setPickupEnabled(next)
      toast.success(next ? 'Self-collect enabled' : 'Self-collect disabled')
    }
    setPickupToggling(false)
  }

  async function loadTiers() {
    setTiersLoading(true)
    const res = await fetch('/api/admin/shipping/weight-tiers')   // all carriers; filtered per section below
    const json = await res.json()
    setTiers(json.tiers ?? [])
    setTiersLoading(false)
  }

  function startEdit(tier: WeightTier) {
    setEditingTier(tier.id)
    setEditValues({ min_kg: String(tier.min_kg), max_kg: tier.max_kg != null ? String(tier.max_kg) : '', fee: String(tier.fee) })
  }

  async function saveEdit(tierId: string) {
    setSavingTier(true)
    const res = await fetch(`/api/admin/shipping/weight-tiers/${tierId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        min_kg: parseFloat(editValues.min_kg),
        max_kg: editValues.max_kg.trim() === '' ? null : parseFloat(editValues.max_kg),
        fee: parseFloat(editValues.fee),
      }),
    })
    if (!res.ok) { toast.error('Failed to save'); setSavingTier(false); return }
    toast.success('Rate updated')
    setEditingTier(null)
    await loadTiers()
    setSavingTier(false)
  }

  async function deleteTier(tierId: string) {
    if (!confirm('Delete this tier?')) return
    const res = await fetch(`/api/admin/shipping/weight-tiers/${tierId}`, { method: 'DELETE' })
    if (!res.ok) { toast.error('Failed to delete'); return }
    toast.success('Tier deleted')
    setTiers(prev => prev.filter(t => t.id !== tierId))
  }

  async function addTier() {
    if (!newTier) return
    const section = TIER_CARRIERS.find(c => c.key === newTier.section) ?? TIER_CARRIERS[0]
    setSavingTier(true)
    const res = await fetch('/api/admin/shipping/weight-tiers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        carrier_id: section.carrier_id,
        zone: section.zone,
        min_kg: parseFloat(newTier.min_kg),
        max_kg: newTier.max_kg.trim() === '' ? null : parseFloat(newTier.max_kg),
        fee: parseFloat(newTier.fee),
      }),
    })
    if (!res.ok) { const j = await res.json().catch(() => ({})); toast.error(j.error ?? 'Failed to add'); setSavingTier(false); return }
    toast.success('Tier added')
    setNewTier(null)
    await loadTiers()
    setSavingTier(false)
  }

  async function toggle(carrier: ShippingCarrier) {
    setToggling(carrier.id)
    const res = await fetch(`/api/admin/shipping/carriers/${carrier.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !carrier.is_active }),
    })
    if (!res.ok) {
      toast.error('Failed update')
    } else {
      toast.success(carrier.is_active ? `${carrier.name} disabled` : `${carrier.name} enabled`)
      setCarriers(prev => prev.map(c => c.id === carrier.id ? { ...c, is_active: !c.is_active } : c))
    }
    setToggling(null)
  }

  async function saveConfig(carrierId: string) {
    setSaving(carrierId)
    const res = await fetch(`/api/admin/shipping/carriers/${carrierId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: configs[carrierId] ?? {} }),
    })
    if (!res.ok) {
      toast.error('Failed to save configuration')
    } else {
      toast.success('Configuration saved')
      setExpanded(null)
    }
    setSaving(null)
  }

  function updateConfigField(carrierId: string, key: string, value: string) {
    setConfigs(prev => ({
      ...prev,
      [carrierId]: { ...(prev[carrierId] ?? {}), [key]: value },
    }))
  }

  function toggleSecret(carrierId: string, key: string) {
    const k = `${carrierId}.${key}`
    setShowSecrets(prev => ({ ...prev, [k]: !prev[k] }))
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Shipping & Couriers</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {carriers.filter(c => c.is_active).length} of {carriers.length} couriers active
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/admin/shipping/exports"
            className="flex items-center gap-1.5 text-xs font-medium text-indigo-600 border border-indigo-200 bg-indigo-50 px-3 py-2 rounded-xl hover:bg-indigo-100 transition-colors"
          >
            Export & AWB
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/admin/shipping/shipments"
            className="flex items-center gap-1.5 text-xs font-medium text-gray-600 border border-gray-200 px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors"
          >
            All Shipments
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Self-collect (pickup) toggle — controls the option shown at checkout */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-3 flex items-center gap-4">
        <div className="p-3 rounded-xl shrink-0 bg-purple-100">
          <Store className="h-5 w-5 text-purple-600" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 leading-tight">Self-Collect (Pickup)</p>
          <p className="text-xs text-gray-400 mt-0.5">Let customers pick up at the store — no delivery fee, no courier.</p>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${
          pickupEnabled ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-400 border-gray-200'
        }`}>
          {pickupEnabled ? 'On' : 'Off'}
        </span>
        <button
          onClick={togglePickup}
          disabled={pickupToggling}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
            pickupEnabled ? 'bg-green-500' : 'bg-gray-200'
          }`}
        >
          <span
            className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform duration-200 flex items-center justify-center ${
              pickupEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          >
            {pickupToggling && <Loader2 className="h-3 w-3 animate-spin text-gray-400" />}
          </span>
        </button>
      </div>

      {/* Dry-goods delivery options (migration 185): Pos Laju by weight + sameday Lalamove (KV) for
          carts WITHOUT fresh fruit. Carts with any fresh item keep the cold-chain fee as before. */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-3 flex items-center gap-4">
        <div className="p-3 rounded-xl shrink-0 bg-gray-100">
          <Package className="h-5 w-5 text-gray-700" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 leading-tight">Dry-Goods Delivery Options (Pos Laju / Sameday)</p>
          <p className="text-xs text-gray-400 mt-0.5">Carts with only dry items (products not marked &quot;Item sejuk&quot;) can choose Pos Laju by weight, sameday Lalamove (Klang Valley) or pickup. Any fresh item → cold-chain fee as usual. Enable only after Pos Laju rates below are correct.</p>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${
          dryEnabled ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-400 border-gray-200'
        }`}>
          {dryEnabled ? 'On' : 'Off'}
        </span>
        <button
          onClick={toggleDry}
          disabled={dryToggling}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
            dryEnabled ? 'bg-green-500' : 'bg-gray-200'
          }`}
        >
          <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform duration-200 flex items-center justify-center ${
            dryEnabled ? 'translate-x-5' : 'translate-x-0'
          }`}>
            {dryToggling && <Loader2 className="h-3 w-3 animate-spin text-gray-400" />}
          </span>
        </button>
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-3 flex items-center gap-4">
        <div className="p-3 rounded-xl shrink-0 bg-gray-100">
          <Scale className="h-5 w-5 text-gray-700" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 leading-tight">Packaging Allowances</p>
          <p className="text-xs text-gray-400 mt-0.5">Added once per parcel to the total item weight before the weight tier is chosen. Dry goods: plain box (e.g. 5000 g carton → 5200 g). Fresh fruit: foam box + ice pack, applies to the outside-KV tiers only (KV flat fee unchanged). Pos Laju max: one parcel limit — heavier dry carts are not offered Pos Laju (0 = no limit).</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="text-xs text-gray-500">Dry</label>
          <input
            type="number" min="0" max="5000" step="50"
            value={packingGrams}
            onChange={e => setPackingGrams(e.target.value)}
            className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-gray-400"
          />
          <span className="text-xs text-gray-500">g</span>
          <label className="ml-2 text-xs text-gray-500">Fresh</label>
          <input
            type="number" min="0" max="5000" step="50"
            value={coldPackingGrams}
            onChange={e => setColdPackingGrams(e.target.value)}
            className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-gray-400"
          />
          <span className="text-xs text-gray-500">g</span>
          <label className="ml-2 text-xs text-gray-500">Pos Laju max</label>
          <input
            type="number" min="0" max="1000" step="1"
            value={poslajuMaxKg}
            onChange={e => setPoslajuMaxKg(e.target.value)}
            className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-gray-400"
          />
          <span className="text-xs text-gray-500">kg</span>
          <button onClick={savePacking} disabled={packingSaving} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-xl hover:bg-gray-700 disabled:opacity-50 transition-colors">
            {packingSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-gray-300" />
        </div>
      ) : (
        <div className="space-y-3">
          {carriers.map(carrier => {
            const meta = CARRIER_META[carrier.id]
            const Icon = meta?.icon ?? Truck
            const isToggling = toggling === carrier.id
            const isExpanded = expanded === carrier.id
            const isSaving = saving === carrier.id
            const fields = CARRIER_FIELDS[carrier.id] ?? []
            const cfg = configs[carrier.id] ?? {}
            const hasConfig = Object.values(cfg).some(v => v?.trim())

            return (
              <div
                key={carrier.id}
                className={`bg-white rounded-2xl border shadow-sm transition-all ${
                  carrier.is_active ? 'border-gray-100' : 'border-gray-100 opacity-60'
                }`}
              >
                <div className="flex items-center gap-4 p-5">
                  <div className={`p-3 rounded-xl shrink-0 ${meta?.bg ?? 'bg-gray-100'}`}>
                    <Icon className={`h-5 w-5 ${meta?.color ?? 'text-gray-600'}`} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900 leading-tight">{carrier.name}</p>
                    {carrier.tracking_url_template && (
                      <p className="text-xs text-gray-400 mt-0.5 truncate">{carrier.tracking_url_template}</p>
                    )}
                  </div>

                  {hasConfig && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-blue-50 text-blue-600 border border-blue-100 shrink-0">
                      API ✓
                    </span>
                  )}

                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${
                    carrier.is_active
                      ? 'bg-green-50 text-green-700 border-green-200'
                      : 'bg-gray-50 text-gray-400 border-gray-200'
                  }`}>
                    {carrier.is_active ? 'Active' : 'Off'}
                  </span>

                  <button
                    onClick={() => setExpanded(isExpanded ? null : carrier.id)}
                    className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors shrink-0"
                    title="Settings API"
                  >
                    {isExpanded ? <ChevronUp className="h-4 w-4" /> : <Settings className="h-4 w-4" />}
                  </button>

                  <button
                    onClick={() => toggle(carrier)}
                    disabled={isToggling}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
                      carrier.is_active ? 'bg-green-500' : 'bg-gray-200'
                    }`}
                  >
                    <span
                      className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform duration-200 flex items-center justify-center ${
                        carrier.is_active ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    >
                      {isToggling && <Loader2 className="h-3 w-3 animate-spin text-gray-400" />}
                    </span>
                  </button>
                </div>

                {isExpanded && (
                  <div className="border-t border-gray-100 px-5 pb-5 pt-4 space-y-3">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">API Configuration</p>
                    {fields.length === 0 ? (
                      <p className="text-sm text-gray-400">No API configuration required for this courier.</p>
                    ) : (
                      <>
                        {fields.map(field => {
                          const secretKey = `${carrier.id}.${field.key}`
                          const isVisible = showSecrets[secretKey]
                          return (
                            <div key={field.key}>
                              <label className="block text-xs font-medium text-gray-600 mb-1">{field.label}</label>
                              <div className="relative">
                                <input
                                  type={field.secret && !isVisible ? 'password' : 'text'}
                                  value={cfg[field.key] ?? ''}
                                  onChange={e => updateConfigField(carrier.id, field.key, e.target.value)}
                                  placeholder={field.placeholder}
                                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500 pr-9"
                                />
                                {field.secret && (
                                  <button
                                    type="button"
                                    onClick={() => toggleSecret(carrier.id, field.key)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                  >
                                    {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                  </button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                        <button
                          onClick={() => saveConfig(carrier.id)}
                          disabled={isSaving}
                          className="flex items-center gap-1.5 px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-xl hover:bg-gray-800 disabled:opacity-50 transition-colors"
                        >
                          {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                          {isSaving ? 'Saving...' : 'Save Configuration'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <p className="text-xs text-gray-400 mt-6 text-center leading-relaxed">
        API configuration will be used when automatic shipping integration is enabled.
      </p>

      {/* ── Weight Tiers ── */}
      <div className="mt-8">
        <div className="flex items-center gap-2 mb-4">
          <Scale className="h-4 w-4 text-gray-500" />
          <h2 className="text-base font-bold text-gray-900">Weight-Based Shipping Rates</h2>
        </div>

        {TIER_CARRIERS.map(carrier => {
          const rows = tiers.filter(t => tierMatches(t, carrier))
          const fees = rows.map(t => Number(t.fee))
          const open = openSections[carrier.key] ?? false
          const summary = tiersLoading ? 'Loading…' : rows.length === 0 ? 'No tiers yet' : `${rows.length} tier${rows.length > 1 ? 's' : ''} · RM${Math.min(...fees).toFixed(2)} – RM${Math.max(...fees).toFixed(2)}`
          return (
          <div key={carrier.key} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden mb-4">
            <div className={`flex items-center justify-between gap-3 px-5 py-4 ${open ? 'border-b border-gray-100' : ''}`}>
              <button type="button" onClick={() => toggleSection(carrier.key)} aria-expanded={open} className="flex items-center gap-3 flex-1 min-w-0 text-left group">
                <ChevronDown className={`h-4 w-4 text-gray-400 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
                <div className="min-w-0">
                  <p className="font-bold text-gray-900 text-sm group-hover:text-gray-700">{carrier.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{open ? carrier.sub : summary}</p>
                </div>
              </button>
              <button
                onClick={() => { setOpenSections(o => ({ ...o, [carrier.key]: true })); setNewTier({ min_kg: '', max_kg: '', fee: '', section: carrier.key }) }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-xl hover:bg-gray-700 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />Add Tier
              </button>
            </div>

            {open && (tiersLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-gray-300" />
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[520px]">
                <thead>
                  <tr className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    <th className="text-left px-5 py-3">Weight (kg)</th>
                    <th className="text-left px-5 py-3">Rate (RM)</th>
                    <th className="w-20 px-5 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map(tier => (
                    <tr key={tier.id} className={editingTier === tier.id ? 'bg-blue-50' : 'hover:bg-gray-50'}>
                      <td className="px-5 py-3">
                        {editingTier === tier.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="number" step="0.01" min="0"
                              value={editValues.min_kg}
                              onChange={e => setEditValues(v => ({ ...v, min_kg: e.target.value }))}
                              className="w-20 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                            />
                            <span className="text-gray-400">–</span>
                            <input
                              type="number" step="0.01" min="0"
                              value={editValues.max_kg}
                              onChange={e => setEditValues(v => ({ ...v, max_kg: e.target.value }))}
                              placeholder="and above"
                              className="w-24 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                            />
                          </div>
                        ) : (
                          <span className="font-mono text-gray-700">
                            {tier.min_kg} – {tier.max_kg != null ? tier.max_kg : 'and above'} kg
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {editingTier === tier.id ? (
                          <input
                            type="number" step="0.01" min="0"
                            value={editValues.fee}
                            onChange={e => setEditValues(v => ({ ...v, fee: e.target.value }))}
                            className="w-24 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                        ) : (
                          <span className="font-semibold text-gray-800">RM {Number(tier.fee).toFixed(2)}</span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {editingTier === tier.id ? (
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => saveEdit(tier.id)}
                              disabled={savingTier}
                              className="p-1.5 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 transition-colors"
                            >
                              {savingTier ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              onClick={() => setEditingTier(null)}
                              className="p-1.5 rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 transition-colors"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex gap-1.5">
                            <button onClick={() => startEdit(tier)} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button onClick={() => deleteTier(tier.id)} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}

                  {/* Add new tier row */}
                  {newTier && newTier.section === carrier.key && (
                    <tr className="bg-green-50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <input
                            type="number" step="0.01" min="0"
                            value={newTier.min_kg}
                            onChange={e => setNewTier(v => v ? { ...v, min_kg: e.target.value } : v)}
                            placeholder="min"
                            className="w-20 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                          />
                          <span className="text-gray-400">–</span>
                          <input
                            type="number" step="0.01" min="0"
                            value={newTier.max_kg}
                            onChange={e => setNewTier(v => v ? { ...v, max_kg: e.target.value } : v)}
                            placeholder="max (empty = no limit)"
                            className="w-36 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                          />
                          <span className="text-xs text-gray-400">kg</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-gray-500">RM</span>
                          <input
                            type="number" step="0.01" min="0"
                            value={newTier.fee}
                            onChange={e => setNewTier(v => v ? { ...v, fee: e.target.value } : v)}
                            placeholder="0.00"
                            className="w-24 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                          />
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex gap-1.5">
                          <button
                            onClick={addTier}
                            disabled={savingTier || !newTier.min_kg || !newTier.fee}
                            className="p-1.5 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 disabled:opacity-40 transition-colors"
                          >
                            {savingTier ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </button>
                          <button onClick={() => setNewTier(null)} className="p-1.5 rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 transition-colors">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}

                  {rows.length === 0 && !(newTier && newTier.section === carrier.key) && (
                    <tr>
                      <td colSpan={3} className="px-5 py-8 text-center text-sm text-gray-400">
                        No tiers yet. Click "Add Tier" to start.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            ))}
          </div>
          )
        })}
      </div>
    </div>
  )
}
