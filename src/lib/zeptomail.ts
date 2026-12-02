const ZEPTO_URL = 'https://api.zeptomail.com/v1.1/email'
const API_KEY   = process.env.ZEPTOMAIL_API_KEY ?? ''

const FROM_ORDER   = process.env.ZEPTOMAIL_FROM_ORDER   ?? 'order@mail.syababfresh.my'
const FROM_NOREPLY = process.env.ZEPTOMAIL_FROM_NOREPLY ?? 'noreply@mail.syababfresh.my'

// Nombor WhatsApp sokongan dalam footer email — ikut env yang SAMA dengan LP berjaya,
// checkout LP & /info (NEXT_PUBLIC_WHATSAPP_SUPPORT). Dulu hardcode 601156816687 (Hijau,
// nombor Murpati yang dah mati) → pelanggan hantar pengesahan pesanan ke nombor salah.
// Fallback = nombor CS Official yang dipapar di laman web (COMPANY.phoneGeneral).
const SUPPORT_WA = (process.env.NEXT_PUBLIC_WHATSAPP_SUPPORT || '601156816548').replace(/\D/g, '')

// ─── shared helpers ────────────────────────────────────────────────────────────

function esc(s: string | null | undefined): string {
  if (!s) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function layout(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="ms">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:24px 0;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">

        <!-- header -->
        <tr><td style="background:#16a34a;padding:24px 32px;">
          <p style="margin:0;font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">SyababFresh 🌿</p>
          <p style="margin:4px 0 0;font-size:12px;color:rgba(255,255,255,0.75);">Buah Segar Setiap Hari</p>
        </td></tr>

        <!-- body -->
        <tr><td style="padding:32px;">
          ${body}
        </td></tr>

        <!-- footer -->
        <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:20px 32px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">© 2026 Syabab Trading Sdn Bhd &nbsp;·&nbsp; Klang Valley, Malaysia</p>
          <p style="margin:6px 0 0;font-size:12px;color:#9ca3af;">
            Sokongan: <a href="https://wa.me/${SUPPORT_WA}" style="color:#16a34a;text-decoration:none;">WhatsApp Kami</a>
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function itemsTable(items: Array<{ name: string; quantity: number; unit_price: number; variant_name?: string | null }>) {
  const rows = items.map(i => {
    const label = i.variant_name ? `${esc(i.name)} <span style="color:#6b7280;font-size:12px;">(${esc(i.variant_name)})</span>` : esc(i.name)
    return `<tr>
      <td style="padding:10px 0;border-bottom:1px solid #f3f4f6;font-size:14px;color:#374151;">${label} × ${i.quantity}</td>
      <td style="padding:10px 0;border-bottom:1px solid #f3f4f6;font-size:14px;color:#111827;font-weight:600;text-align:right;white-space:nowrap;">
        RM${(Number(i.unit_price) * i.quantity).toFixed(2)}
      </td>
    </tr>`
  }).join('')

  return `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;">${rows}</table>`
}

function badge(text: string, color = '#16a34a') {
  return `<span style="display:inline-block;background:${color};color:#fff;font-size:11px;font-weight:700;padding:3px 10px;border-radius:99px;letter-spacing:0.5px;">${text}</span>`
}

// Pulang true bila email berjaya dihantar (penghantar lama abaikan nilai pulang —
// selamat). Broadcast guna nilai ni untuk kira sent/failed.
async function send(opts: {
  from: string
  fromName: string
  to: string
  toName: string
  subject: string
  html: string
  attachments?: { name: string; contentBase64: string; mimeType?: string }[]
}): Promise<boolean> {
  if (!API_KEY) {
    console.warn('[zeptomail] ZEPTOMAIL_API_KEY not set — skipping email')
    return false
  }

  try {
    const res = await fetch(ZEPTO_URL, {
      method: 'POST',
      headers: {
        Authorization: API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: { address: opts.from, name: opts.fromName },
        to: [{ email_address: { address: opts.to, name: opts.toName } }],
        subject: opts.subject,
        htmlbody: opts.html,
        ...(opts.attachments?.length
          ? { attachments: opts.attachments.map(a => ({ content: a.contentBase64, mime_type: a.mimeType ?? 'application/pdf', name: a.name })) }
          : {}),
      }),
    })

    if (!res.ok) {
      const text = await res.text()
      console.error(`[zeptomail] ${res.status} error:`, text)
      return false
    }
    return true
  } catch (err) {
    console.error('[zeptomail] fetch failed:', err)
    return false
  }
}

// Kotak hadiah promo LP (migration 160) — pelanggan dapat bukti bertulis apa yang dijanjikan,
// team packing pula nampak benda yang sama di admin (parsePromoNotes). Kosong → tiada apa-apa.
function giftBox(gift: string | null | undefined): string {
  if (!gift) return ''
  return `
    <div style="margin-top:12px;padding:12px 16px;background:#f0fdf4;border-radius:10px;border:1px solid #bbf7d0;">
      <p style="margin:0;font-size:13px;color:#166534;line-height:1.5;"><strong>Hadiah percuma:</strong> ${gift} — disertakan bersama pesanan anda.</p>
    </div>`
}

// ─── email 1: order confirmation (COD / bank transfer) ────────────────────────

export async function sendOrderConfirmationEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  items: Array<{ name: string; quantity: number; unit_price: number; variant_name?: string | null }>
  total: number
  deliveryAddress: string | null
  deliverySlot: string | null
  paymentMethod: string
  notes: string | null
  /** Hadiah promo LP (cth. "5 biji persimmon") — kotak hijau berasingan, bukan dalam nota. */
  gift?: string | null
}) {
  const paymentLabel: Record<string, string> = {
    fpx: 'FPX', ewallet: 'E-Wallet', cod: 'COD (Bayar Semasa Terima)',
    bank_transfer: 'Pindahan Bank',
  }

  const html = layout('Pengesahan Pesanan', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Terima kasih, <strong>${params.customerName}</strong>!</p>
    <h1 style="margin:0 0 20px;font-size:22px;font-weight:800;color:#111827;">Pesanan Anda Diterima ✅</h1>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
      <tr>
        <td style="font-size:13px;color:#6b7280;">No. Pesanan</td>
        <td style="font-size:14px;font-weight:700;color:#111827;text-align:right;">${params.orderNumber}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#6b7280;padding-top:6px;">Kaedah Bayar</td>
        <td style="font-size:14px;font-weight:700;color:#111827;text-align:right;padding-top:6px;">${paymentLabel[params.paymentMethod] ?? params.paymentMethod}</td>
      </tr>
    </table>

    <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:0.5px;">Item Pesanan</p>
    ${itemsTable(params.items)}

    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;">
      <tr>
        <td style="font-size:15px;font-weight:800;color:#111827;padding-top:8px;">Jumlah</td>
        <td style="font-size:18px;font-weight:800;color:#16a34a;text-align:right;padding-top:8px;">RM${Number(params.total).toFixed(2)}</td>
      </tr>
    </table>

    ${params.deliveryAddress ? `
    <div style="margin-top:20px;padding:14px 16px;background:#f9fafb;border-radius:10px;border-left:3px solid #16a34a;">
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Alamat Penghantaran</p>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.5;">${params.deliveryAddress}</p>
      ${params.deliverySlot ? `<p style="margin:6px 0 0;font-size:12px;color:#16a34a;font-weight:600;">🕐 Slot: ${params.deliverySlot}</p>` : ''}
    </div>` : ''}

    ${giftBox(params.gift)}
    ${params.notes ? `<p style="margin:12px 0 0;font-size:13px;color:#6b7280;">📝 Nota: ${params.notes}</p>` : ''}

    <div style="margin-top:24px;padding:14px 16px;background:#fffbeb;border-radius:10px;border:1px solid #fde68a;">
      <p style="margin:0;font-size:13px;color:#92400e;line-height:1.6;">
        ${params.paymentMethod === 'bank_transfer'
          ? `💳 Sila buat pindahan ke <strong>Maybank 562263630996</strong> (Syabab Trading Sdn Bhd) dan hantar bukti bayaran ke WhatsApp kami.`
          : `🚚 Pesanan anda sedang kami proses. Anda akan dimaklumkan bila pesanan dalam penghantaran.`
        }
      </p>
    </div>
  `)

  await send({
    from: FROM_ORDER,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `Pesanan ${params.orderNumber} Diterima — SyababFresh`,
    html,
  })
}

// ─── email 2: payment confirmed (FPX / e-wallet via Chip webhook) ──────────────

export async function sendPaymentConfirmedEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  items: Array<{ name: string; quantity: number; unit_price: number; variant_name?: string | null }>
  total: number
  deliveryAddress: string | null
  deliverySlot: string | null
  notes: string | null
  receiptUrl?: string   // optional link to the official receipt page
  /** Hadiah promo LP — lihat sendOrderConfirmationEmail. */
  gift?: string | null
}) {
  const html = layout('Pembayaran Disahkan', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai, <strong>${params.customerName}</strong>!</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:800;color:#111827;">Pembayaran Berjaya 🎉</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#6b7280;">Terima kasih! Pembayaran anda telah disahkan dan pesanan sedang diproses.</p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
      <tr>
        <td style="font-size:13px;color:#6b7280;">No. Pesanan</td>
        <td style="font-size:14px;font-weight:700;color:#111827;text-align:right;">${params.orderNumber}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#6b7280;padding-top:6px;">Status Bayaran</td>
        <td style="text-align:right;padding-top:6px;">${badge('DIBAYAR ✓')}</td>
      </tr>
    </table>

    <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:0.5px;">Item Pesanan</p>
    ${itemsTable(params.items)}

    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;">
      <tr>
        <td style="font-size:15px;font-weight:800;color:#111827;padding-top:8px;">Jumlah Dibayar</td>
        <td style="font-size:18px;font-weight:800;color:#16a34a;text-align:right;padding-top:8px;">RM${Number(params.total).toFixed(2)}</td>
      </tr>
    </table>

    ${params.deliveryAddress ? `
    <div style="margin-top:20px;padding:14px 16px;background:#f9fafb;border-radius:10px;border-left:3px solid #16a34a;">
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Alamat Penghantaran</p>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.5;">${params.deliveryAddress}</p>
      ${params.deliverySlot ? `<p style="margin:6px 0 0;font-size:12px;color:#16a34a;font-weight:600;">🕐 Slot: ${params.deliverySlot}</p>` : ''}
    </div>` : ''}

    ${giftBox(params.gift)}
    ${params.notes ? `<p style="margin:12px 0 0;font-size:13px;color:#6b7280;">📝 Nota: ${params.notes}</p>` : ''}

    ${params.receiptUrl ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 0;"><tr><td align="center">
      <a href="${params.receiptUrl}" style="display:inline-block;background:#16a34a;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;padding:12px 30px;border-radius:10px;">📄 Lihat / Muat Turun Resit Rasmi</a>
    </td></tr></table>` : ''}

    <p style="margin:24px 0 0;font-size:13px;color:#6b7280;line-height:1.6;">
      🚚 Kami akan maklumkan anda bila pesanan dalam penghantaran. Anggaran masa tiba: <strong>24 jam</strong> selepas pengesahan.
    </p>
  `)

  await send({
    from: FROM_ORDER,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `Pembayaran ${params.orderNumber} Berjaya — SyababFresh`,
    html,
  })
}

// ─── email 3: delivery status update ──────────────────────────────────────────

export async function sendDeliveryStatusEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  status: string
  orderId?: string   // optional — LP guest orders tiada halaman /orders, jadi butang disorok
  pickup?: boolean   // order ambil sendiri: delivering = "sedia diambil", delivered = "telah diambil" (POS › Pickups, 29 Nov 2026)
}) {
  type StatusConfig = { subject: string; headline: string; message: string; badgeText: string; badgeColor: string }

  const pickupConfigs: Record<string, StatusConfig> = {
    delivering: {
      subject:    `Pesanan ${params.orderNumber} Sedia Diambil`,
      headline:   'Pesanan Sedia Diambil 🛍️',
      message:    'Pesanan anda sudah dipack dan sedia untuk diambil di kedai SyababFresh, Bangi. Sila tunjukkan nombor pesanan ini di kaunter.',
      badgeText:  'SEDIA DIAMBIL',
      badgeColor: '#2563eb',
    },
    delivered: {
      subject:    `Pesanan ${params.orderNumber} Telah Diambil`,
      headline:   'Pesanan Telah Diambil ✅',
      message:    'Terima kasih! Pesanan anda telah diambil di kedai. Selamat menikmati buah segar anda.',
      badgeText:  'SELESAI',
      badgeColor: '#16a34a',
    },
  }

  const configs: Record<string, StatusConfig> = {
    preparing: {
      subject:    `Pesanan ${params.orderNumber} Sedang Disediakan`,
      headline:   'Pesanan Sedang Disediakan 🧺',
      message:    'Pasukan kami sedang memilih buah-buahan terbaik untuk anda. Pesanan akan dihantar tidak lama lagi.',
      badgeText:  'MENYEDIAKAN',
      badgeColor: '#d97706',
    },
    delivering: {
      subject:    `Pesanan ${params.orderNumber} Dalam Perjalanan!`,
      headline:   'Pesanan Dalam Perjalanan 🚚',
      message:    'Penghantar kami sedang dalam perjalanan ke rumah anda. Sila pastikan ada orang di rumah untuk menerima pesanan.',
      badgeText:  'DALAM PENGHANTARAN',
      badgeColor: '#2563eb',
    },
    delivered: {
      subject:    `Pesanan ${params.orderNumber} Telah Tiba!`,
      headline:   'Pesanan Telah Dihantar ✅',
      message:    'Pesanan anda telah berjaya dihantar. Terima kasih kerana memilih SyababFresh — selamat menikmati buah segar anda!',
      badgeText:  'SELESAI',
      badgeColor: '#16a34a',
    },
  }

  const cfg = (params.pickup ? pickupConfigs[params.status] : undefined) ?? configs[params.status]
  if (!cfg) return

  const html = layout(cfg.headline, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai, <strong>${params.customerName}</strong>!</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">${cfg.headline}</h1>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
      <tr>
        <td style="font-size:13px;color:#6b7280;">No. Pesanan</td>
        <td style="font-size:14px;font-weight:700;color:#111827;text-align:right;">${params.orderNumber}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#6b7280;padding-top:6px;">Status</td>
        <td style="text-align:right;padding-top:6px;">${badge(cfg.badgeText, cfg.badgeColor)}</td>
      </tr>
    </table>

    <p style="margin:0 0 24px;font-size:14px;color:#374151;line-height:1.7;">${cfg.message}</p>

    ${params.status === 'delivered' ? `
    <div style="background:#f0fdf4;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
      <p style="margin:0;font-size:13px;color:#166534;line-height:1.6;">
        ⭐ Puas dengan pesanan anda? <strong>Tinggalkan ulasan</strong> untuk membantu pelanggan lain memilih buah terbaik!
      </p>
    </div>` : ''}

    ${params.orderId ? `
    <a href="${process.env.NEXT_PUBLIC_APP_URL}/orders/${params.orderId}"
       style="display:inline-block;background:#16a34a;color:#ffffff;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;text-decoration:none;">
      Lihat Pesanan →
    </a>` : ''}

    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;">Ada masalah? Hubungi kami via WhatsApp dan kami akan selesaikan segera.</p>
  `)

  await send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: cfg.subject,
    html,
  })
}

// ─── email 4: tracking notification ───────────────────────────────────────────

export async function sendTrackingEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  orderId: string
  carrierName: string
  trackingNumber: string | null
  trackingUrl: string | null
  estimatedDelivery: string | null
}) {
  const trackingBlock = params.trackingUrl
    ? `<a href="${params.trackingUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;text-decoration:none;margin-bottom:16px;">
        Jejak Penghantaran →
      </a>`
    : params.trackingNumber
      ? `<table width="100%" cellpadding="0" cellspacing="0" style="background:#eff6ff;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
          <tr>
            <td style="font-size:13px;color:#1d4ed8;">No. Tracking</td>
            <td style="font-size:15px;font-weight:800;color:#1e40af;text-align:right;font-family:monospace;">${params.trackingNumber}</td>
          </tr>
          <tr>
            <td style="font-size:13px;color:#1d4ed8;padding-top:6px;">Kurier</td>
            <td style="font-size:14px;font-weight:600;color:#1e40af;text-align:right;padding-top:6px;">${params.carrierName}</td>
          </tr>
        </table>`
      : ''

  const estimatedBlock = params.estimatedDelivery
    ? `<p style="margin:0 0 20px;font-size:13px;color:#6b7280;">
        📅 Anggaran tiba: <strong style="color:#111827;">${new Date(params.estimatedDelivery).toLocaleDateString('ms-MY', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>
      </p>`
    : ''

  const html = layout('Pesanan Dalam Perjalanan 🚚', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai, <strong>${params.customerName}</strong>!</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Pesanan Dalam Perjalanan 🚚</h1>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
      <tr>
        <td style="font-size:13px;color:#6b7280;">No. Pesanan</td>
        <td style="font-size:14px;font-weight:700;color:#111827;text-align:right;">${params.orderNumber}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#6b7280;padding-top:6px;">Kurier</td>
        <td style="font-size:14px;font-weight:600;color:#111827;text-align:right;padding-top:6px;">${params.carrierName}</td>
      </tr>
    </table>

    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.7;">
      Pesanan anda sedang dalam perjalanan! Penghantar kami sedang menuju ke alamat anda.
    </p>

    ${trackingBlock}
    ${estimatedBlock}

    <a href="${process.env.NEXT_PUBLIC_APP_URL}/orders/${params.orderId}"
       style="display:inline-block;background:#16a34a;color:#ffffff;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;text-decoration:none;">
      Lihat Status Pesanan →
    </a>

    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;">Ada masalah? Hubungi kami via WhatsApp dan kami akan selesaikan segera.</p>
  `)

  await send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `Pesanan ${params.orderNumber} Dalam Perjalanan 🚚`,
    html,
  })
}

// ─── email 5: abandoned payment reminder (online order belum dibayar) ──────────
// Dihantar oleh /api/cron/payment-reminder bila order FPX/e-wallet masih unpaid
// > 1 jam. payUrl = /api/pay/[id] yang jana semula checkout Chip (tak pernah basi).

export async function sendPaymentReminderEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  total: number
  payUrl: string
}) {
  const html = layout('Selesaikan Pembayaran', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.customerName)}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Pesanan anda hampir selesai ⏳</h1>

    <p style="margin:0 0 20px;font-size:14px;color:#374151;line-height:1.6;">
      Kami perasan pesanan anda belum dibayar. Stok terhad — selesaikan pembayaran
      sekarang untuk pastikan pesanan anda dikunci.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;margin-bottom:24px;">
      <tr>
        <td style="font-size:13px;color:#92400e;">No. Pesanan</td>
        <td style="font-size:14px;font-weight:700;color:#92400e;text-align:right;">${esc(params.orderNumber)}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#92400e;padding-top:6px;">Jumlah Perlu Dibayar</td>
        <td style="font-size:16px;font-weight:800;color:#b45309;text-align:right;padding-top:6px;">RM${Number(params.total).toFixed(2)}</td>
      </tr>
    </table>

    <table width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <a href="${params.payUrl}" style="display:inline-block;background:#16a34a;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:12px;">
          💳 Bayar Sekarang
        </a>
      </td></tr>
    </table>

    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
      Sudah membayar? Abaikan email ini.<br/>
      Ada masalah pembayaran? Hubungi kami via WhatsApp.
    </p>
  `)

  await send({
    from: FROM_ORDER,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `⏳ Selesaikan pembayaran pesanan ${params.orderNumber} — SyababFresh`,
    html,
  })
}

// ─── email 6: broadcast CRM (mesej bebas admin → balut brand) ──────────────────
// Mesej ditaip admin (teks biasa, {nama} sudah digantikan oleh pemanggil). Kita
// esc + tukar newline ke <br>, balut dalam layout() berbrand. Guna FROM_NOREPLY.
// Pulang true bila berjaya supaya broadcast boleh kira sent/failed.
export async function sendBroadcastEmail(params: {
  to: string
  toName: string | null
  subject: string
  message: string
}): Promise<boolean> {
  const bodyHtml = esc(params.message).replace(/\n/g, '<br/>')
  const html = layout(params.subject, `
    <div style="font-size:14px;color:#374151;line-height:1.7;">${bodyHtml}</div>
  `)
  return send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.toName ?? 'Pelanggan',
    subject: params.subject,
    html,
  })
}

// ─── email 7: invois reseller (PDF attachment) ─────────────────────────────────
export async function sendResellerInvoiceEmail(params: {
  to: string
  toName: string | null
  invoiceNumber: string
  total: number
  pdfBase64: string
}): Promise<boolean> {
  const html = layout(`Invois ${params.invoiceNumber}`, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.toName ?? 'Reseller')}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:20px;font-weight:800;color:#111827;">Invois ${esc(params.invoiceNumber)}</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Terlampir invois borong anda. Jumlah: <strong>RM${Number(params.total).toFixed(2)}</strong>.
      Terima kasih atas pesanan anda. 🍒
    </p>
  `)
  return send({
    from: FROM_ORDER,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.toName ?? 'Reseller',
    subject: `Invois ${params.invoiceNumber} — SyababFresh`,
    html,
    attachments: [{ name: `${params.invoiceNumber}.pdf`, contentBase64: params.pdfBase64, mimeType: 'application/pdf' }],
  })
}

// Invois untuk customer biasa (bukan reseller) — teks am.
export async function sendCustomerInvoiceEmail(params: {
  to: string
  toName: string | null
  invoiceNumber: string
  total: number
  pdfBase64: string
}): Promise<boolean> {
  const html = layout(`Invois ${params.invoiceNumber}`, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.toName ?? 'Pelanggan')}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:20px;font-weight:800;color:#111827;">Invois ${esc(params.invoiceNumber)}</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Terlampir invois untuk pesanan anda. Jumlah: <strong>RM${Number(params.total).toFixed(2)}</strong>.
      Terima kasih atas pesanan anda. 🍒
    </p>
  `)
  return send({
    from: FROM_ORDER,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.toName ?? 'Pelanggan',
    subject: `Invois ${params.invoiceNumber} — SyababFresh`,
    html,
    attachments: [{ name: `${params.invoiceNumber}.pdf`, contentBase64: params.pdfBase64, mimeType: 'application/pdf' }],
  })
}

// ─── email 9: peringatan voucher hampir luput (Tier 2.2) ───────────────────────
// Voucher peribadi (welcome / kad setia) belum ditebus & luput ≤7 hari.
// Sekali sahaja per voucher (cron stamp reminder_sent_at).
export async function sendVoucherReminderEmail(params: {
  to: string
  customerName: string
  code: string
  value: number      // RM (type fixed)
  minOrder: number
  expiresAt: string  // ISO
}) {
  const tarikh = new Date(params.expiresAt).toLocaleDateString('ms-MY', { weekday: 'long', day: 'numeric', month: 'long' })
  const html = layout('Voucher Anda Hampir Luput', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.customerName)}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Voucher RM${Number(params.value).toFixed(2)} anda luput ${esc(tarikh)} ⏳</h1>

    <p style="margin:0 0 20px;font-size:14px;color:#374151;line-height:1.6;">
      Jangan biar ia terbakar — voucher ini milik anda dan boleh terus digunakan
      di checkout${params.minOrder > 0 ? ` (pembelian minimum RM${Number(params.minOrder).toFixed(2)})` : ''}.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#ecfdf5;border:2px dashed #10b981;border-radius:12px;padding:16px;margin-bottom:24px;">
      <tr><td align="center">
        <div style="font-size:12px;color:#047857;margin-bottom:4px;">Kod voucher anda</div>
        <div style="font-size:24px;font-weight:800;letter-spacing:3px;color:#065f46;">${esc(params.code)}</div>
        <div style="font-size:13px;color:#047857;margin-top:4px;">Diskaun RM${Number(params.value).toFixed(2)} · sah sehingga ${esc(tarikh)}</div>
      </td></tr>
    </table>

    <table width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <a href="${process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my'}/products" style="display:inline-block;background:#16a34a;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:12px;">
          🍒 Guna Voucher Sekarang
        </a>
      </td></tr>
    </table>

    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
      Voucher dimasukkan automatik di checkout bila anda log masuk.
    </p>
  `)

  await send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `⏳ Voucher RM${Number(params.value).toFixed(2)} anda luput ${tarikh} — jangan terlepas`,
    html,
  })
}

// ─── email 10: jemput ulasan selepas delivered (baki Tier 1.1) ─────────────────
// Member sahaja (ulasan perlukan akaun). Sekali per order
// (orders.review_request_sent_at). CTA terus ke page produk (seksyen ulasan).
export async function sendReviewRequestEmail(params: {
  to: string
  customerName: string
  orderNumber: string
  items: { name: string; slug: string | null }[]
  reviewUrl?: string   // pautan bertoken /ulasan?t=… (tanpa login) — Sprint 3D
}) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my'
  const cta = params.reviewUrl ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td align="center">
      <a href="${params.reviewUrl}" style="display:inline-block;background:#111827;color:#ffffff;font-size:15px;font-weight:800;padding:14px 28px;border-radius:12px;text-decoration:none;">Beri ulasan — 1 minit, tanpa log masuk</a>
    </td></tr></table>` : ''
  const rows = params.items.slice(0, 3).map((i) => `
    <tr><td style="padding:6px 0;">
      <a href="${base}${i.slug ? `/products/${i.slug}` : '/products'}" style="display:block;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;text-decoration:none;">
        <span style="font-size:14px;font-weight:700;color:#111827;">${esc(i.name)}</span>
        <span style="float:right;font-size:13px;font-weight:700;color:#16a34a;">Beri ulasan ⭐</span>
      </a>
    </td></tr>`).join('')

  const html = layout('Macam Mana Buah Anda?', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.customerName)}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Dah rasa? Kongsi pendapat anda 🍒</h1>

    <p style="margin:0 0 20px;font-size:14px;color:#374151;line-height:1.6;">
      Pesanan <strong>${esc(params.orderNumber)}</strong> anda dah selamat sampai.
      Ulasan ikhlas anda membantu pelanggan lain pilih buah terbaik — dan membantu
      kami kekalkan kualiti.
    </p>

    ${cta}
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;">${rows}</table>

    <p style="margin:16px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
      ${params.reviewUrl ? 'Pautan ini sah 45 hari. Ulasan anda dipaparkan dengan tanda "Pembeli disahkan".' : 'Log masuk &amp; tekan "Tulis Ulasan" di page produk.'} Terima kasih!
    </p>
  `)

  await send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.customerName,
    subject: `Macam mana buah anda? Kongsi ulasan — ${params.orderNumber}`,
    html,
  })
}

// ─── generic: email dalaman ke admin (ADMIN_EMAIL) ────────────────────────────
// Untuk laporan sistem (cth ringkasan harian). Skip senyap bila ADMIN_EMAIL tak
// diset — pulang false. `html` = badan sahaja; dibungkus layout() di sini.

export async function sendAdminEmail(params: { subject: string; html: string }): Promise<boolean> {
  const to = process.env.ADMIN_EMAIL?.trim()
  if (!to) return false
  return send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh Sistem',
    to,
    toName: 'Admin',
    subject: params.subject,
    html: layout(params.subject, params.html),
  })
}

// ─── email 11 & 12: pemulihan troli terbengkalai (Sprint 3F, EMAIL sahaja) ────
// Dihantar oleh /api/cron/abandoned-checkout (claim atomik, sekali per peringkat).
// Tiada diskaun palsu, tiada desakan rekaan — maklumat jujur sahaja. Monokrom,
// tanpa emoji. Pautan pemulihan /checkout?recover=<token> sah 7 hari.
// NOTA: send() tidak menyokong header tersuai → header List-Unsubscribe TIDAK
// ditambah; pautan nyah-langgan disertakan dalam badan email.

type AbandonedItem = { name: string; quantity: number; unit_price: number; variant_name?: string | null }

function abandonedFooter(unsubscribeUrl: string): string {
  return `
    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
      Pautan troli ini sah 7 hari. Harga &amp; stok mengikut semasa anda checkout.<br>
      <a href="${unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">Tak mahu peringatan ini</a>
    </p>`
}

function abandonedCta(recoverUrl: string): string {
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;"><tr><td align="center">
      <a href="${recoverUrl}" style="display:inline-block;background:#111827;color:#ffffff;font-size:15px;font-weight:800;padding:14px 32px;border-radius:12px;text-decoration:none;">Teruskan bayar</a>
    </td></tr></table>`
}

function abandonedTotal(subtotal: number): string {
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;">
      <tr>
        <td style="font-size:14px;font-weight:700;color:#111827;padding-top:8px;">Jumlah item</td>
        <td style="font-size:16px;font-weight:800;color:#111827;text-align:right;padding-top:8px;">RM${Number(subtotal).toFixed(2)}</td>
      </tr>
      <tr><td colspan="2" style="font-size:11px;color:#9ca3af;padding-top:2px;">Belum termasuk kos penghantaran (dikira di checkout ikut poskod).</td></tr>
    </table>`
}

// Email 1 — 1 jam selepas aktiviti terakhir di checkout.
export async function sendAbandonedCheckoutEmail1(params: {
  to: string
  customerName: string | null
  items: AbandonedItem[]
  subtotal: number
  recoverUrl: string
  unsubscribeUrl: string
}): Promise<boolean> {
  const name = (params.customerName ?? '').trim() || 'Pelanggan'
  const html = layout('Troli anda masih menunggu', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(name)}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Troli anda masih menunggu</h1>

    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Anda tinggalkan beberapa item di checkout SyababFresh. Kami simpan troli anda —
      teruskan bila-bila masa dengan butang di bawah, tak perlu pilih semula.
    </p>

    <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Item dalam troli</p>
    ${itemsTable(params.items)}
    ${abandonedTotal(params.subtotal)}

    ${abandonedCta(params.recoverUrl)}

    <p style="margin:16px 0 0;font-size:13px;color:#6b7280;line-height:1.6;text-align:center;">
      Ada soalan tentang produk atau penghantaran? Balas email ini atau WhatsApp kami.
    </p>
    ${abandonedFooter(params.unsubscribeUrl)}
  `)
  return send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: name,
    subject: 'Troli anda masih menunggu — SyababFresh',
    html,
  })
}

// Email 2 — 24 jam selepas aktiviti terakhir (hanya jika email 1 dah dihantar).
// stockNotes: stok SEBENAR semasa (hanya item ≤ 10 unit) — dipapar apa adanya.
export async function sendAbandonedCheckoutEmail2(params: {
  to: string
  customerName: string | null
  items: AbandonedItem[]
  subtotal: number
  recoverUrl: string
  unsubscribeUrl: string
  stockNotes?: { name: string; available: number }[]
}): Promise<boolean> {
  const name = (params.customerName ?? '').trim() || 'Pelanggan'
  const notes = (params.stockNotes ?? []).slice(0, 10)
  const stockBlock = notes.length ? `
    <div style="margin:16px 0 0;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Stok semasa</p>
      ${notes.map((n) => `<p style="margin:0 0 4px;font-size:13px;color:#374151;">${esc(n.name)} — ${n.available <= 0 ? 'habis stok buat masa ini' : `baki ${n.available} unit`}</p>`).join('')}
      <p style="margin:6px 0 0;font-size:11px;color:#9ca3af;">Dikira semasa email ini dihantar; boleh berubah.</p>
    </div>` : ''

  const html = layout('Masih berminat?', `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(name)}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">Masih berminat? Stok bergerak pantas</h1>

    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Troli anda masih kami simpan. Buah segar kami masuk dan keluar mengikut stok
      harian — kalau masih berminat, teruskan sebelum item habis. Ini peringatan
      terakhir daripada kami untuk troli ini.
    </p>

    <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Item dalam troli</p>
    ${itemsTable(params.items)}
    ${abandonedTotal(params.subtotal)}
    ${stockBlock}

    <div style="height:12px;"></div>
    ${abandonedCta(params.recoverUrl)}
    ${abandonedFooter(params.unsubscribeUrl)}
  `)
  return send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: name,
    subject: 'Masih berminat? Stok bergerak pantas — SyababFresh',
    html,
  })
}

// ─── email: notis restock (waitlist "Bagitahu bila ada") — Sprint 3 G ─────────
// Dipanggil lib/waitlist-restock.ts untuk entri waitlist yang ada e-mel
// (profiles/customers). `message` = teks BM yang SUDAH dirender per penerima
// ({nama} diganti); baris baru → <br/>, URL → pautan. CTA "Beli sekarang" ke
// productUrl ditambah automatik. Pulang true bila ZeptoMail terima.

export async function sendRestockEmail(params: {
  to: string
  toName: string | null
  productName: string
  productUrl: string
  imageUrl?: string | null
  message: string
}): Promise<boolean> {
  const bodyHtml = esc(params.message)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#16a34a;text-decoration:none;word-break:break-all;">$1</a>')
    .replace(/\n/g, '<br/>')
  const img = params.imageUrl
    ? `<img src="${esc(params.imageUrl)}" alt="${esc(params.productName)}" width="100%" style="display:block;width:100%;max-width:456px;border-radius:12px;margin:0 0 16px;" />`
    : ''
  const subject = `${params.productName} dah ada stok semula`

  const html = layout(subject, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Hai <strong>${esc(params.toName ?? 'Pelanggan')}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;">${esc(params.productName)} dah ada stok semula</h1>
    ${img}
    <div style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 20px;">${bodyHtml}</div>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td align="center">
      <a href="${esc(params.productUrl)}" style="display:inline-block;background:#111827;color:#ffffff;font-size:15px;font-weight:800;padding:14px 28px;border-radius:12px;text-decoration:none;">Beli sekarang</a>
    </td></tr></table>
    <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
      Anda terima e-mel ini kerana anda minta dimaklum bila produk ini ada semula. Stok terhad — pesanan ikut giliran.
    </p>
  `)

  return send({
    from: FROM_NOREPLY,
    fromName: 'SyababFresh',
    to: params.to,
    toName: params.toName ?? 'Pelanggan',
    subject,
    html,
  })
}

// ─── email: sebut harga (quotation) — modul Sebut Harga (docs/plan-sebut-harga.md) ───
// English (klien korporat). PDF dilampirkan + pautan awam /q/<token> untuk lihat & terima.
export async function sendQuotationEmail(params: {
  to: string
  toName: string | null
  quoteNumber: string
  total: number
  validUntil: string | null   // YYYY-MM-DD
  shareUrl: string
  pdfBase64: string
  message?: string | null     // mesej tambahan admin (pilihan)
}): Promise<boolean> {
  const valid = params.validUntil
    ? new Date(params.validUntil + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : null
  const html = layout(`Quotation ${params.quoteNumber}`, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Dear <strong>${esc(params.toName ?? 'Sir/Madam')}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:20px;font-weight:800;color:#111827;">Quotation ${esc(params.quoteNumber)}</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Thank you for your enquiry. Please find our quotation attached.
      Total: <strong>RM${Number(params.total).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>${valid ? `, valid until <strong>${esc(valid)}</strong>` : ''}.
    </p>
    ${params.message ? `<p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;white-space:pre-line;">${esc(params.message)}</p>` : ''}
    <p style="margin:0 0 20px;">
      <a href="${esc(params.shareUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">View &amp; accept quotation</a>
    </p>
    <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6;">
      Should you require any clarification, simply reply to this email or WhatsApp us at +60 11 5640 3601.
    </p>
  `)
  return send({
    from: FROM_ORDER,
    fromName: 'Syabab Trading Sdn Bhd',
    to: params.to,
    toName: params.toName ?? 'Sir/Madam',
    subject: `Quotation ${params.quoteNumber} — Syabab Trading Sdn Bhd`,
    html,
    attachments: [{ name: `${params.quoteNumber}.pdf`, contentBase64: params.pdfBase64, mimeType: 'application/pdf' }],
  })
}

// ── Invois (Refrens) dari sebut harga → klien: PDF dilampirkan bila dapat dimuat turun, pautan + butiran bank ──
export async function sendInvoiceEmail(params: {
  to: string
  toName: string | null
  invoiceNumber: string
  total: number | null
  depositLine?: string | null
  bank?: { name: string; accName: string; accNo: string } | null
  pdfUrl?: string | null
  link?: string | null
  pdfBase64?: string | null
  message?: string | null
}): Promise<boolean> {
  const total = params.total !== null && params.total !== undefined
    ? `RM${Number(params.total).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null
  const html = layout(`Invoice ${params.invoiceNumber}`, `
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">Dear <strong>${esc(params.toName ?? 'Sir/Madam')}</strong>,</p>
    <h1 style="margin:0 0 16px;font-size:20px;font-weight:800;color:#111827;">Invoice ${esc(params.invoiceNumber)}</h1>
    <p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">
      Please find our invoice ${params.pdfBase64 ? 'attached' : 'linked below'}.${total ? ` Total: <strong>${esc(total)}</strong>.` : ''}
    </p>
    ${params.depositLine ? `<p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">${esc(params.depositLine)}</p>` : ''}
    ${params.bank ? `<p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">Payment by bank transfer to <strong>${esc(params.bank.name)} ${esc(params.bank.accNo)}</strong> (${esc(params.bank.accName)}). Kindly share the payment slip once done.</p>` : ''}
    ${params.message ? `<p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;white-space:pre-line;">${esc(params.message)}</p>` : ''}
    ${params.link || params.pdfUrl ? `<p style="margin:0 0 20px;">
      ${params.link ? `<a href="${esc(params.link)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">View invoice</a>` : ''}
      ${params.pdfUrl ? `<a href="${esc(params.pdfUrl)}" style="display:inline-block;margin-left:8px;color:#111827;font-weight:700;font-size:14px;">Download PDF</a>` : ''}
    </p>` : ''}
    <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6;">
      Should you require any clarification, simply reply to this email or WhatsApp us at +60 11 5640 3601.
    </p>
  `)
  return send({
    from: FROM_ORDER,
    fromName: 'Syabab Trading Sdn Bhd',
    to: params.to,
    toName: params.toName ?? 'Sir/Madam',
    subject: `Invoice ${params.invoiceNumber} — Syabab Trading Sdn Bhd`,
    html,
    attachments: params.pdfBase64 ? [{ name: `${params.invoiceNumber}.pdf`, contentBase64: params.pdfBase64, mimeType: 'application/pdf' }] : undefined,
  })
}
