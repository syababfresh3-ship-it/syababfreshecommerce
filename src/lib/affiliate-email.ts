// Emel affiliate (pakej stabil 17 Dis 2026) — polisi: WA pelanggan hanya tracking, emel untuk selebihnya.
//
// Lima emel transaksi untuk program affiliate: (1) selamat datang + kod rujukan,
// (2) komisen dikreditkan, (3) pengeluaran dibayar / ditolak, (4) payout berjadual
// dicipta automatik (cron affiliate-payout, migration 192), (5) butiran bank payout
// ditukar (amaran keselamatan — PUT /api/affiliate/payout-details). Semua teks BI —
// keputusan pemilik: semua teks yang dihadap affiliate dalam Bahasa Inggeris.
//
// Penghantar: ZeptoMail, endpoint & env yang SAMA dengan lib/zeptomail.ts
// (ZEPTOMAIL_API_KEY, ZEPTOMAIL_FROM_NOREPLY). send()/layout() di sana tidak
// di-export, jadi versi minimum ditulis semula di sini — monokrom, tanpa emoji,
// tanpa gradien, dan dengan textbody (fallback teks biasa) yang asal tak ada.
//
// Semua fungsi best-effort: tak pernah throw, pulang true hanya bila ZeptoMail
// terima. Alamat kosong / bukan emel → skip senyap (false). Pemanggil (cron
// affiliate-credit, API withdraw/admin) tak perlu try/catch sendiri.

const ZEPTO_URL    = 'https://api.zeptomail.com/v1.1/email'
const API_KEY      = process.env.ZEPTOMAIL_API_KEY ?? ''
const FROM_NOREPLY = process.env.ZEPTOMAIL_FROM_NOREPLY ?? 'noreply@mail.syababfresh.my'
const FROM_NAME    = 'SyababFresh'

// Nombor WhatsApp sokongan dalam footer — env yang sama dengan lib/zeptomail.ts.
const SUPPORT_WA = (process.env.NEXT_PUBLIC_WHATSAPP_SUPPORT || '601156816548').replace(/\D/g, '')

function baseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'https://shop.syababfresh.my').replace(/\/+$/, '')
}

/** Pautan papan pemuka affiliate (tab Withdrawals adalah state React, bukan URL — pautan sentiasa ke /affiliate). */
export function affiliateDashboardUrl(): string {
  return `${baseUrl()}/affiliate`
}

// ─── helpers ───────────────────────────────────────────────────────────────────

function esc(s: string | null | undefined): string {
  if (!s) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function rm(n: number): string {
  const v = Number.isFinite(Number(n)) ? Number(n) : 0
  return `RM${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function isEmail(s: unknown): s is string {
  return typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())
}

function greetingName(name: string | null | undefined): string {
  const n = (name ?? '').trim()
  return n ? `Hi ${esc(n)},` : 'Hi,'
}

function greetingText(name: string | null | undefined): string {
  const n = (name ?? '').trim()
  return n ? `Hi ${n},` : 'Hi,'
}

function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:24px 0;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">

        <!-- header -->
        <tr><td style="background:#111827;padding:24px 32px;">
          <p style="margin:0;font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">SyababFresh</p>
          <p style="margin:4px 0 0;font-size:12px;color:rgba(255,255,255,0.7);">Affiliate Program</p>
        </td></tr>

        <!-- body -->
        <tr><td style="padding:32px;">
          ${body}
        </td></tr>

        <!-- footer -->
        <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:20px 32px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">&copy; 2026 Syabab Trading Sdn Bhd &nbsp;&middot;&nbsp; Klang Valley, Malaysia</p>
          <p style="margin:6px 0 0;font-size:12px;color:#9ca3af;">
            Support: <a href="https://wa.me/${SUPPORT_WA}" style="color:#374151;text-decoration:underline;">WhatsApp us</a>
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function button(href: string, label: string): string {
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;"><tr><td align="center">
      <a href="${esc(href)}" style="display:inline-block;background:#111827;color:#ffffff;font-size:15px;font-weight:800;padding:14px 28px;border-radius:12px;text-decoration:none;">${esc(label)}</a>
    </td></tr></table>`
}

function noteBox(label: string, text: string): string {
  return `
    <div style="margin:16px 0 0;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;">
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">${esc(label)}</p>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.6;white-space:pre-line;">${esc(text)}</p>
    </div>`
}

const P  = 'margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;'
const H1 = 'margin:0 0 16px;font-size:22px;font-weight:800;color:#111827;'
const HI = 'margin:0 0 4px;font-size:13px;color:#6b7280;'

// ─── sender (salinan minimum lib/zeptomail.ts send(), + textbody) ──────────────

async function send(opts: {
  to: string
  toName: string
  subject: string
  html: string
  text: string
}): Promise<boolean> {
  if (!API_KEY) {
    console.warn('[affiliate-email] ZEPTOMAIL_API_KEY not set — skipping email')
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
        from: { address: FROM_NOREPLY, name: FROM_NAME },
        to: [{ email_address: { address: opts.to.trim(), name: opts.toName } }],
        subject: opts.subject,
        htmlbody: opts.html,
        textbody: opts.text,
      }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.error(`[affiliate-email] ${res.status} error:`, body)
      return false
    }
    return true
  } catch (err) {
    console.error('[affiliate-email] fetch failed:', err)
    return false
  }
}

// ─── email 1: welcome / joined ────────────────────────────────────────────────

export async function sendAffiliateJoinedEmail({ to, name, code }: {
  to: string
  name?: string | null
  code: string
}): Promise<boolean> {
  try {
    if (!isEmail(to) || !code) return false
    const base      = baseUrl()
    const dashboard = affiliateDashboardUrl()
    const terms     = `${base}/affiliate/terms`
    const example   = `${base}/?aff=${encodeURIComponent(code)}`
    const toName    = (name ?? '').trim() || 'Affiliate'
    const subject   = 'Welcome to the SyababFresh Affiliate Program'

    const html = layout(subject, `
      <p style="${HI}">${greetingName(name)}</p>
      <h1 style="${H1}">Welcome to the SyababFresh Affiliate Program</h1>
      <p style="${P}">Your account is active. Share your code or link — every order placed through it earns you commission.</p>

      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:16px;margin:0 0 16px;">
        <tr><td align="center">
          <div style="font-size:12px;color:#6b7280;margin-bottom:4px;">Your referral code</div>
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:26px;font-weight:800;letter-spacing:3px;color:#111827;">${esc(code)}</div>
        </td></tr>
      </table>

      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">Example link</p>
      <p style="margin:0 0 8px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;color:#111827;word-break:break-all;">
        <a href="${esc(example)}" style="color:#111827;text-decoration:underline;">${esc(example)}</a>
      </p>
      <p style="${P}">Any product or promo page URL works — just add <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">?aff=${esc(code)}</span> to the end.</p>

      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;">How it works</p>
      <ul style="margin:0 0 8px;padding-left:20px;font-size:14px;color:#374151;line-height:1.7;">
        <li>Each product carries its own commission rate.</li>
        <li>Commission is credited after the order is delivered and the hold period ends.</li>
        <li>Withdraw to your bank account from the dashboard.</li>
      </ul>

      ${button(dashboard, 'Open your dashboard')}

      <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
        Program terms: <a href="${esc(terms)}" style="color:#6b7280;text-decoration:underline;">${esc(terms)}</a>
      </p>
    `)

    const text = [
      greetingText(name),
      '',
      'Welcome to the SyababFresh Affiliate Program.',
      'Your account is active. Share your code or link — every order placed through it earns you commission.',
      '',
      `Your referral code: ${code}`,
      `Example link: ${example}`,
      `Any product or promo page URL works — just add ?aff=${code} to the end.`,
      '',
      'How it works:',
      '- Each product carries its own commission rate.',
      '- Commission is credited after the order is delivered and the hold period ends.',
      '- Withdraw to your bank account from the dashboard.',
      '',
      `Open your dashboard: ${dashboard}`,
      `Program terms: ${terms}`,
    ].join('\n')

    return await send({ to, toName, subject, html, text })
  } catch (err) {
    console.error('[affiliate-email] joined failed:', err)
    return false
  }
}

// ─── email 2: commission credited ─────────────────────────────────────────────

export async function sendAffiliateCreditedEmail({ to, name, amount, count, balance }: {
  to: string
  name?: string | null
  amount: number
  count: number
  balance?: number | null
}): Promise<boolean> {
  try {
    if (!isEmail(to)) return false
    const dashboard = affiliateDashboardUrl()
    const toName    = (name ?? '').trim() || 'Affiliate'
    const n         = Math.max(1, Math.floor(Number(count) || 1))
    const countTxt  = n === 1 ? '1 commission' : `${n} commissions`
    const hasBal    = balance !== null && balance !== undefined && Number.isFinite(Number(balance))
    const subject   = `Commission credited: ${rm(amount)}`

    const html = layout(subject, `
      <p style="${HI}">${greetingName(name)}</p>
      <h1 style="${H1}">Commission credited</h1>
      <p style="${P}">${countTxt} totalling <strong style="color:#111827;">${rm(amount)}</strong> ${n === 1 ? 'was' : 'were'} added to your affiliate balance.</p>
      ${hasBal ? `<p style="${P}">Your available balance is now <strong style="color:#111827;">${rm(Number(balance))}</strong>.</p>` : ''}
      ${button(dashboard, 'View withdrawals')}
      <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
        Open the Withdrawals tab in your dashboard to request a payout.
      </p>
    `)

    const text = [
      greetingText(name),
      '',
      `${countTxt} totalling ${rm(amount)} ${n === 1 ? 'was' : 'were'} added to your affiliate balance.`,
      hasBal ? `Your available balance is now ${rm(Number(balance))}.` : '',
      '',
      `View withdrawals: ${dashboard}`,
    ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n')

    return await send({ to, toName, subject, html, text })
  } catch (err) {
    console.error('[affiliate-email] credited failed:', err)
    return false
  }
}

// ─── email 3: withdrawal paid / rejected ──────────────────────────────────────

export async function sendAffiliateWithdrawalEmail({ to, name, amount, status, note }: {
  to: string
  name?: string | null
  amount: number
  status: 'paid' | 'rejected'
  note?: string | null
}): Promise<boolean> {
  try {
    if (!isEmail(to)) return false
    if (status !== 'paid' && status !== 'rejected') return false
    const dashboard = affiliateDashboardUrl()
    const toName    = (name ?? '').trim() || 'Affiliate'
    const noteTxt   = (note ?? '').trim()

    if (status === 'paid') {
      const subject = `Withdrawal paid: ${rm(amount)}`
      const html = layout(subject, `
        <p style="${HI}">${greetingName(name)}</p>
        <h1 style="${H1}">Withdrawal paid</h1>
        <p style="${P}"><strong style="color:#111827;">${rm(amount)}</strong> has been transferred to the bank account on your withdrawal request. Please allow 1 working day for it to appear in your account.</p>
        ${noteTxt ? noteBox('Reference / note', noteTxt) : ''}
        ${button(dashboard, 'Open your dashboard')}
      `)
      const text = [
        greetingText(name),
        '',
        `${rm(amount)} has been transferred to the bank account on your withdrawal request. Please allow 1 working day for it to appear in your account.`,
        noteTxt ? `Reference / note: ${noteTxt}` : '',
        '',
        `Open your dashboard: ${dashboard}`,
      ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n')
      return await send({ to, toName, subject, html, text })
    }

    const subject = 'Withdrawal request not processed'
    const html = layout(subject, `
      <p style="${HI}">${greetingName(name)}</p>
      <h1 style="${H1}">Withdrawal request not processed</h1>
      <p style="${P}">Your withdrawal request of <strong style="color:#111827;">${rm(amount)}</strong> could not be processed. The amount has been returned to your affiliate balance.</p>
      ${noteTxt ? noteBox('Reason', noteTxt) : ''}
      <p style="margin:16px 0 0;font-size:14px;color:#374151;line-height:1.6;">You can check your bank details and submit a new request from your dashboard.</p>
      ${button(dashboard, 'Open your dashboard')}
    `)
    const text = [
      greetingText(name),
      '',
      `Your withdrawal request of ${rm(amount)} could not be processed. The amount has been returned to your affiliate balance.`,
      noteTxt ? `Reason: ${noteTxt}` : '',
      'You can check your bank details and submit a new request from your dashboard.',
      '',
      `Open your dashboard: ${dashboard}`,
    ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n')
    return await send({ to, toName, subject, html, text })
  } catch (err) {
    console.error('[affiliate-email] withdrawal failed:', err)
    return false
  }
}

// ─── helpers: bank masking ────────────────────────────────────────────────────

/** "••••1234" — hanya 4 digit terakhir; nombor penuh TIDAK pernah masuk emel (PDPA). */
function maskedAccount(last4: string | null | undefined): string {
  const d = String(last4 ?? '').replace(/\D/g, '').slice(-4)
  return d ? `••••${d}` : '••••'
}

function bankLine(bankName: string | null | undefined, last4: string | null | undefined): string {
  const b = (bankName ?? '').trim()
  return b ? `${b} ${maskedAccount(last4)}` : maskedAccount(last4)
}

// ─── email 4: scheduled (automatic) payout created ────────────────────────────

export async function sendAffiliatePayoutScheduledEmail({ to, name, amount, bankName, last4 }: {
  to: string
  name?: string | null
  amount: number
  bankName?: string | null
  last4?: string | null
}): Promise<boolean> {
  try {
    if (!isEmail(to)) return false
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) return false
    const dashboard = affiliateDashboardUrl()
    const toName    = (name ?? '').trim() || 'Affiliate'
    const bank      = bankLine(bankName, last4)
    const subject   = `Your payout is on its way: ${rm(amount)}`

    const html = layout(subject, `
      <p style="${HI}">${greetingName(name)}</p>
      <h1 style="${H1}">Your payout is on its way</h1>
      <p style="${P}">A withdrawal of <strong style="color:#111827;">${rm(amount)}</strong> was created automatically for your available balance.</p>
      <p style="${P}">It will be transferred to <strong style="color:#111827;">${esc(bank)}</strong> within 1 to 3 working days. No action is needed from you.</p>
      ${noteBox('Payout bank account', bank)}
      ${button(dashboard, 'View withdrawals')}
      <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
        Need to change the account? Update your payout details in the dashboard before the next payout day.
      </p>
    `)

    const text = [
      greetingText(name),
      '',
      `A withdrawal of ${rm(amount)} was created automatically for your available balance.`,
      `It will be transferred to ${bank} within 1 to 3 working days. No action is needed from you.`,
      '',
      `View withdrawals: ${dashboard}`,
      'Need to change the account? Update your payout details in the dashboard before the next payout day.',
    ].join('\n')

    return await send({ to, toName, subject, html, text })
  } catch (err) {
    console.error('[affiliate-email] payout scheduled failed:', err)
    return false
  }
}

// ─── email 5: payout bank details changed (security notice) ───────────────────

export async function sendAffiliateBankChangedEmail({ to, name, bankName, last4 }: {
  to: string
  name?: string | null
  bankName?: string | null
  last4?: string | null
}): Promise<boolean> {
  try {
    if (!isEmail(to)) return false
    const dashboard = affiliateDashboardUrl()
    const support   = `https://wa.me/${SUPPORT_WA}`
    const toName    = (name ?? '').trim() || 'Affiliate'
    const bank      = bankLine(bankName, last4)
    const subject   = 'Your payout bank details were updated'

    const html = layout(subject, `
      <p style="${HI}">${greetingName(name)}</p>
      <h1 style="${H1}">Your payout bank details were updated</h1>
      <p style="${P}">The bank account for your affiliate payouts was changed just now to <strong style="color:#111827;">${esc(bank)}</strong>.</p>
      <p style="${P}">If you made this change, no action is needed. Future payouts will go to this account.</p>
      <p style="${P}"><strong style="color:#111827;">If this was not you, contact support immediately</strong> so we can pause payouts and secure your account:
        <a href="${esc(support)}" style="color:#111827;text-decoration:underline;">WhatsApp support</a></p>
      ${button(dashboard, 'Review payout details')}
    `)

    const text = [
      greetingText(name),
      '',
      `The bank account for your affiliate payouts was changed just now to ${bank}.`,
      'If you made this change, no action is needed. Future payouts will go to this account.',
      `If this was not you, contact support immediately so we can pause payouts and secure your account: ${support}`,
      '',
      `Review payout details: ${dashboard}`,
    ].join('\n')

    return await send({ to, toName, subject, html, text })
  } catch (err) {
    console.error('[affiliate-email] bank changed failed:', err)
    return false
  }
}
