// ============================================================
// api/whatsapp/send — balas customer dari inbox CRM (admin only).
// Teks bebas (dalam window 24j) ATAU template (luar window).
// Simpan mesej keluar ke wa_messages + kemas conversation.
// ============================================================
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendText, sendTemplate, sendMedia } from "@/lib/whatsapp-cloud";
import { getSender } from "@/lib/wa-numbers";
import { isGatewayNumber, gatewaySessionId, gatewayConfigured, gatewaySendText, gatewaySendMedia } from "@/lib/wa-gateway";
import { alertOfficialSendFailure } from "@/lib/wa-official-alerts";
import { randomUUID } from "crypto";

export async function POST(req: NextRequest) {
  // Auth admin
  const userClient = await createClient();
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = createAdminClient();
  const { data: profile } = await sb.from("profiles").select("is_admin").eq("id", user.id).single();
  if (!profile?.is_admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const { conversationId, text, templateName, templateLang, templateParams, imageUrl, documentUrl, filename, caption } = body as {
    conversationId?: string;
    text?: string;
    templateName?: string;
    templateLang?: string;
    templateParams?: Record<string, string>;
    imageUrl?: string;
    documentUrl?: string; // PDF/dokumen — customer nampak `filename`
    filename?: string;
    caption?: string;
  };

  if (!conversationId) return NextResponse.json({ error: "conversationId diperlukan." }, { status: 400 });

  // Dapatkan contact (wa_id)
  const { data: conv } = await sb
    .from("wa_conversations")
    .select("id, contact_id, assigned_to, phone_number_id, wa_contacts(wa_id)")
    .eq("id", conversationId)
    .single();
  if (!conv) return NextResponse.json({ error: "Conversation tidak dijumpai." }, { status: 404 });
  const waId = (conv.wa_contacts as unknown as { wa_id: string })?.wa_id;
  if (!waId) return NextResponse.json({ error: "Contact tiada wa_id." }, { status: 400 });

  // Multi-number: hantar dari nombor yang customer hubungi (lalai = env).
  const sender = await getSender(sb, (conv as { phone_number_id?: string | null }).phone_number_id);

  // Hantar
  let result: { ok: boolean; id?: string; error?: string; code?: number | string }; // code: nombor (Meta) atau string (gateway)
  let type: string;
  let preview: string;
  const pnid = (conv as { phone_number_id?: string | null }).phone_number_id;
  if (isGatewayNumber(pnid)) {
    // Nombor gateway (tak rasmi, 'gw:<session>'): teks/media bebas, tiada template & tiada tetingkap 24j.
    if (!gatewayConfigured()) return NextResponse.json({ error: "Gateway WA belum dikonfigurasi (WA_GATEWAY_URL / WA_GATEWAY_KEY)." }, { status: 503 });
    if (templateName) return NextResponse.json({ error: "Nombor gateway tidak guna template — hantar teks biasa." }, { status: 400 });
    const sid = gatewaySessionId(pnid!);
    if (imageUrl) {
      result = await gatewaySendMedia(sid, waId, imageUrl, { caption: caption?.trim() || undefined, mediaType: "image" });
      type = "image";
      preview = caption?.trim() || "📷 Gambar";
    } else if (documentUrl) {
      result = await gatewaySendMedia(sid, waId, documentUrl, { caption: caption?.trim() || undefined, mediaType: "document", fileName: filename?.trim() || undefined });
      type = "document";
      preview = caption?.trim() || `📄 ${filename?.trim() || "Dokumen"}`;
    } else if (text && text.trim()) {
      result = await gatewaySendText(sid, waId, text.trim());
      type = "text";
      preview = text.trim();
    } else {
      return NextResponse.json({ error: "text diperlukan." }, { status: 400 });
    }
  } else if (templateName) {
    result = await sendTemplate(waId, templateName, templateLang || "ms", templateParams, undefined, sender);
    type = "template";
    preview = `[template] ${templateName}`;
  } else if (imageUrl) {
    result = await sendMedia(waId, imageUrl, caption?.trim() || undefined, "image", sender);
    type = "image";
    preview = caption?.trim() || "📷 Gambar";
  } else if (documentUrl) {
    result = await sendMedia(waId, documentUrl, caption?.trim() || undefined, "document", sender, filename?.trim() || undefined);
    type = "document";
    preview = caption?.trim() || `📄 ${filename?.trim() || "Dokumen"}`;
  } else if (text && text.trim()) {
    result = await sendText(waId, text.trim(), sender);
    type = "text";
    preview = text.trim();
  } else {
    return NextResponse.json({ error: "text atau templateName diperlukan." }, { status: 400 });
  }

  if (!result.ok) {
    // 25 Dis 2026: ralat dulu hilang (hanya dipapar sekejap di UI). Kini disimpan sebagai mesej 'failed' dalam
    // perbualan (Inbox papar merah + sebab) dan, untuk nombor Official dengan kod sistem (bayaran/akaun/token),
    // pemilik diemel + WA (lib/wa-official-alerts). Respons ke UI tidak berubah (502 + ralat).
    const errText = (result.error || "Hantar gagal.").slice(0, 500);
    const failedAt = new Date().toISOString();
    await sb.from("wa_messages").insert({
      conversation_id: conversationId,
      contact_id: conv.contact_id,
      wa_message_id: `failed:${randomUUID()}`,
      direction: "out",
      type,
      body: type === "text" ? text!.trim() : type === "image" || type === "document" ? caption?.trim() || null : null,
      media_url: type === "image" ? imageUrl : type === "document" ? documentUrl : null,
      template_name: templateName ?? null,
      status: "failed",
      error: errText,
      sent_by: user.id,
      created_at: failedAt,
    }).then(() => {}, (e: unknown) => console.error("[wa send] simpan baris gagal:", e));
    if (!isGatewayNumber(pnid)) {
      await alertOfficialSendFailure(sb, { phoneNumberId: pnid ?? process.env.WHATSAPP_PHONE_NUMBER_ID ?? null, error: errText, code: typeof result.code === "number" ? result.code : null }).catch(() => {});
    }
    return NextResponse.json({ error: errText, code: result.code ?? null }, { status: 502 });
  }

  const now = new Date().toISOString();
  // Simpan mesej keluar
  await sb.from("wa_messages").insert({
    conversation_id: conversationId,
    contact_id: conv.contact_id,
    wa_message_id: result.id,
    direction: "out",
    type,
    body: type === "text" ? text!.trim() : type === "image" || type === "document" ? caption?.trim() || null : null,
    media_url: type === "image" ? imageUrl : type === "document" ? documentUrl : null,
    template_name: templateName ?? null,
    status: "sent",
    sent_by: user.id,
    created_at: now,
  });
  // Kemas conversation + auto-assign ke admin yang balas (kalau belum ada owner)
  await sb
    .from("wa_conversations")
    .update({
      last_message_at: now,
      last_message_preview: preview,
      unread_count: 0,
      needs_reply: false, // admin dah balas
      ...(conv.assigned_to ? {} : { assigned_to: user.id }),
    })
    .eq("id", conversationId);

  return NextResponse.json({ ok: true, id: result.id });
}
